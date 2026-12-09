"use strict";

const {
  SEVEN_UP_DOWN_GAME_ID,
  SevenUpDownService,
  makeDiceResult,
  rollTwoRandomDice,
  normalizeSelection,
  selectionOutcome,
} = require("./sevenUpDown.service");

const EVENT_NAME = "seven_up_down:state";
const FORCE_WINNER_EVENT = "seven_up_down:force_winner";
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
  let forcedWinnerNumber = null;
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
      forced_winner: forcedWinnerNumber ? selectionOutcome(forcedWinnerNumber) : null,
      forced_winner_number: forcedWinnerNumber,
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

  function fallbackRollOrForced(forced) {
    if (forced && [1, 2, 3].includes(Number(forced))) {
      const diceRes = makeDiceResult(Number(forced));
      return {
        dice: diceRes.dice,
        dice_1: diceRes.dice[0],
        dice_2: diceRes.dice[1],
        total: diceRes.total,
        resultNumber: Number(forced),
        outcome: selectionOutcome(Number(forced)),
        images: diceRes.images,
      };
    }
    const rolled = rollTwoRandomDice();
    return {
      dice: rolled.dice,
      dice_1: rolled.dice_1,
      dice_2: rolled.dice_2,
      total: rolled.total,
      resultNumber: rolled.resultNumber,
      outcome: rolled.outcome,
      images: rolled.images,
    };
  }

  function parseSocketPayload(input) {
    if (typeof input === "string") {
      const trimmed = input.trim();
      if (trimmed.startsWith("{")) {
        try {
          return JSON.parse(trimmed);
        } catch {
          return input;
        }
      }
    }
    return input;
  }

  async function setForcedWinner(rawWinner) {
    const parsed = parseSocketPayload(rawWinner);
    const extracted =
      parsed && typeof parsed === "object"
        ? parsed.winner ?? parsed.force_winner ?? parsed.result ?? parsed.choice ?? parsed.number ?? parsed.card_number
        : parsed;
    const num = normalizeSelection(extracted);
    if (!num) {
      return {
        success: false,
        message: "Invalid winner. Use 7down (1), 7lucky (2), or 7up (3).",
      };
    }
    forcedWinnerNumber = num;
    try {
      if (typeof service.addAdminResult === "function") {
        await service.addAdminResult({
          gameid: SEVEN_UP_DOWN_GAME_ID,
          period_num: String(currentRoundNo),
          card_number: num,
        });
      }
    } catch {
      // In-memory forcedWinnerNumber still guarantees winner on settle
    }
    emitState();
    return {
      success: true,
      message: `Forced winner set to ${selectionOutcome(num)}`,
      games_no: String(currentRoundNo),
      result_number: num,
      forced_winner: selectionOutcome(num),
    };
  }

  async function settleCurrentRound() {
    if (settlingPromise) return settlingPromise;
    const forcedForRound = forcedWinnerNumber;
    forcedWinnerNumber = null;
    settlingPromise = (async () => {
      try {
        const settleOptions = forcedForRound ? { forcedResult: forcedForRound } : {};
        const settled = await service.settleRound(SEVEN_UP_DOWN_GAME_ID, settleOptions);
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
        lastResult = fallbackRollOrForced(forcedForRound);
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
          lastResult = fallbackRollOrForced(forcedWinnerNumber);
          forcedWinnerNumber = null;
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

      const handleForceWinner = async (data, cb) => {
        const result = await setForcedWinner(data);
        if (typeof cb === "function") cb(result);
        socket.emit(FORCE_WINNER_EVENT, result);
      };

      socket.on(FORCE_WINNER_EVENT, handleForceWinner);

      socket.on(EVENT_NAME, async (data, cb) => {
        const parsed = parseSocketPayload(data);
        if (parsed && typeof parsed === "object" && (parsed.action === "force_winner" || parsed.winner !== undefined || parsed.force_winner !== undefined)) {
          const res = await setForcedWinner(parsed);
          if (typeof cb === "function") cb(res);
          return;
        }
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
    FORCE_WINNER_EVENT,
    ROOM_NAME,
    getState: buildStatePayload,
    setForcedWinner,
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
  FORCE_WINNER_EVENT,
  ROOM_NAME,
  PLACE_BETS_SEC,
  BETS_CLOSED_SEC,
  RESULT_SEC,
  CYCLE_SEC,
  createSevenUpDownSocket,
  getSevenUpDownSocketState,
};
