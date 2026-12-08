"use strict";

const {
  SEVEN_UP_DOWN_GAME_ID,
  SevenUpDownService,
  rollTwoRandomDice,
  selectionOutcome,
} = require("./sevenUpDown.service");

const EVENT_NAME = "seven_up_down:state";
const ROOM_NAME = "seven_up_down";

const PLACE_BETS_SEC = 20;
const BETS_CLOSED_SEC = 5;
const RESULT_SEC = 5;
const CYCLE_SEC = PLACE_BETS_SEC + BETS_CLOSED_SEC + RESULT_SEC; // 30s

let activeInstance = null;

function createSevenUpDownSocket(io, { service = new SevenUpDownService(), autoStart = true } = {}) {
  let timer = null;
  let stopped = false;
  let elapsedInCycle = 0;
  let currentRoundNo = Date.now();
  let lastResult = null;
  let settlingPromise = null;
  let nextTickAtMs = Date.now() + 1000;
  let percentages = {
    seven_down: 41.67,
    seven_lucky: 16.67,
    seven_up: 41.67,
    sample_size: 0,
  };
  const clients = new Set();

  function getPhaseAndRemaining(sec) {
    if (sec < PLACE_BETS_SEC) {
      return {
        phase: "PLACE_BETS",
        timeRemainingSec: PLACE_BETS_SEC - sec,
      };
    }
    if (sec < PLACE_BETS_SEC + BETS_CLOSED_SEC) {
      return {
        phase: "BETS_CLOSED",
        timeRemainingSec: PLACE_BETS_SEC + BETS_CLOSED_SEC - sec,
      };
    }
    return {
      phase: "RESULT",
      timeRemainingSec: CYCLE_SEC - sec,
    };
  }

  function buildStatePayload() {
    const { phase, timeRemainingSec } = getPhaseAndRemaining(elapsedInCycle);
    const showResult = phase === "RESULT" && lastResult;
    return {
      game_id: SEVEN_UP_DOWN_GAME_ID,
      games_no: String(currentRoundNo),
      phase,
      timeRemainingSec,
      cycleSeconds: CYCLE_SEC,
      durations: {
        placeBets: PLACE_BETS_SEC,
        betsClosed: BETS_CLOSED_SEC,
        result: RESULT_SEC,
      },
      dice: showResult ? lastResult.dice : null,
      dice_1: showResult ? lastResult.dice_1 : null,
      dice_2: showResult ? lastResult.dice_2 : null,
      dice_total: showResult ? lastResult.total : null,
      result: showResult ? lastResult.resultNumber : null,
      result_outcome: showResult ? lastResult.outcome : null,
      images: showResult ? lastResult.images : [],
      multipliers: { seven_down: 2, seven_lucky: 5, seven_up: 2 },
      percentages,
      activePlayers: clients.size,
      serverTimeMs: Date.now(),
      timestamp: new Date().toISOString(),
    };
  }

  function emitState(targetSocket = null) {
    const payload = buildStatePayload();
    if (targetSocket) {
      targetSocket.emit(EVENT_NAME, payload);
      return payload;
    }
    if (io) {
      io.to(ROOM_NAME).emit(EVENT_NAME, payload);
    }
    return payload;
  }

  async function settleCurrentRound() {
    if (settlingPromise) return settlingPromise;
    settlingPromise = (async () => {
      try {
        const settled = await service.settleRound(SEVEN_UP_DOWN_GAME_ID);
        lastResult = {
          dice: settled.dice,
          dice_1: settled.dice_1,
          dice_2: settled.dice_2,
          total: settled.diceTotal,
          resultNumber: settled.resultNumber,
          outcome: settled.resultOutcome || selectionOutcome(settled.resultNumber),
          images: settled.images || [],
        };
        if (settled.gameNo) currentRoundNo = settled.gameNo;
        percentages = await service.getWinningPercentages();
      } catch {
        const rolled = rollTwoRandomDice();
        lastResult = {
          dice: rolled.dice,
          dice_1: rolled.dice_1,
          dice_2: rolled.dice_2,
          total: rolled.total,
          resultNumber: rolled.resultNumber,
          outcome: rolled.outcome,
          images: rolled.images,
        };
      } finally {
        settlingPromise = null;
      }
    })();
    return settlingPromise;
  }

  async function tick() {
    elapsedInCycle = (elapsedInCycle + 1) % CYCLE_SEC;
    if (elapsedInCycle === 0) {
      lastResult = null;
      currentRoundNo = Number(currentRoundNo) + 1;
    } else if (autoStart && elapsedInCycle === PLACE_BETS_SEC + BETS_CLOSED_SEC - 1 && !lastResult) {
      // Pre-settle non-blocking 1s before RESULT so the RESULT tick emits with zero DB lag
      settleCurrentRound().catch(() => {});
    } else if (elapsedInCycle === PLACE_BETS_SEC + BETS_CLOSED_SEC && !lastResult) {
      if (autoStart) {
        if (!settlingPromise) settleCurrentRound().catch(() => {});
        if (!lastResult) {
          const rolled = rollTwoRandomDice();
          lastResult = {
            dice: rolled.dice,
            dice_1: rolled.dice_1,
            dice_2: rolled.dice_2,
            total: rolled.total,
            resultNumber: rolled.resultNumber,
            outcome: rolled.outcome,
            images: rolled.images,
          };
        }
      } else {
        await settleCurrentRound();
      }
    }
    emitState();
  }

  function scheduleNextTick() {
    if (stopped) return;
    const now = Date.now();
    // Keep 1s cadence locked to wall-clock without drift
    if (nextTickAtMs < now - 2000) {
      nextTickAtMs = now + 1000;
    }
    const delay = Math.max(10, nextTickAtMs - now);
    timer = setTimeout(() => {
      if (stopped) return;
      nextTickAtMs += 1000;
      tick()
        .catch((err) => {
          console.error("[SevenUpDownSocket] Tick error:", err.message);
        })
        .finally(() => {
          scheduleNextTick();
        });
    }, delay);
    if (typeof timer.unref === "function") timer.unref();
  }

  function bindNamespace(nsp) {
    if (!nsp) return;
    nsp.on("connection", (socket) => {
      clients.add(socket.id);
      if (typeof socket.join === "function") socket.join(ROOM_NAME);
      emitState(socket);

      socket.on(EVENT_NAME, (_data, cb) => {
        const state = emitState(socket);
        if (typeof cb === "function") cb(state);
      });

      socket.on("disconnect", () => {
        clients.delete(socket.id);
      });
    });
  }

  if (io) {
    bindNamespace(io);
    if (typeof io.of === "function") {
      bindNamespace(io.of("/seven-up-down"));
    }
  }

  if (autoStart) {
    nextTickAtMs = Date.now() + 1000;
    scheduleNextTick();
  }

  const instance = {
    EVENT_NAME,
    ROOM_NAME,
    getState: buildStatePayload,
    tick,
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
  activeInstance = instance;
  return instance;
}

function getSevenUpDownSocketState() {
  return activeInstance ? activeInstance.getState() : null;
}

module.exports = {
  EVENT_NAME,
  ROOM_NAME,
  PLACE_BETS_SEC,
  BETS_CLOSED_SEC,
  RESULT_SEC,
  CYCLE_SEC,
  createSevenUpDownSocket,
  getSevenUpDownSocketState,
};
