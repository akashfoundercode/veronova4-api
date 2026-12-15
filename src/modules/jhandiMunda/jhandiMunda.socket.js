"use strict";

const {
  JHANDI_MUNDA_GAME_ID,
  SYMBOLS,
  JhandiMundaService,
  normalizeSymbol,
  symbolName,
  rollSixDice,
} = require("./jhandiMunda.service");

const EVENT_NAME = "jhandi_munda:state";
const ROOM_NAME = "jhandi_munda";

const PLACE_BETS_SEC = 15;
const ANIMATION_SEC = 7;
const WAIT_SEC = 2;
const CYCLE_SEC = PLACE_BETS_SEC + ANIMATION_SEC + WAIT_SEC; // 24s

let activeInstance = null;

function createJhandiMundaSocket(io, { service = new JhandiMundaService(), autoStart = true } = {}) {
  let timer = null;
  let stopped = false;
  let elapsedInCycle = 0;
  let currentRoundNo = Date.now();
  let lastResult = rollSixDice();
  let settledThisCycle = false;
  let forcedWinnerSymbol = null;
  let settlingPromise = null;
  let nextTickAtMs = Date.now() + 1000;
  const clients = new Set();

  function getPhaseAndRemaining(sec) {
    if (sec < PLACE_BETS_SEC) {
      return {
        phase: "PLACE_BETS",
        timeRemainingSec: PLACE_BETS_SEC - sec,
      };
    }
    if (sec < PLACE_BETS_SEC + ANIMATION_SEC) {
      return {
        phase: "ANIMATION",
        timeRemainingSec: PLACE_BETS_SEC + ANIMATION_SEC - sec,
      };
    }
    return {
      phase: "RESULT_WAIT",
      timeRemainingSec: CYCLE_SEC - sec,
    };
  }

  function buildStatePayload() {
    const { phase, timeRemainingSec } = getPhaseAndRemaining(elapsedInCycle);
    return {
      game_id: JHANDI_MUNDA_GAME_ID,
      games_no: String(currentRoundNo),
      phase,
      timeRemainingSec,
      cycleSeconds: CYCLE_SEC,
      durations: {
        placeBets: PLACE_BETS_SEC,
        animation: ANIMATION_SEC,
        wait: WAIT_SEC,
      },
      symbols: SYMBOLS,
      dice: lastResult.dice,
      dice_symbols: lastResult.dice_symbols || (lastResult.dice || []).map((d) => SYMBOLS[d]),
      counts: lastResult.counts,
      winning_symbols: lastResult.winning_symbols,
      winning_symbol: lastResult.winning_symbol ?? lastResult.winning_symbols?.[0]?.symbol ?? null,
      winning_symbol_number: lastResult.winning_symbol_number ?? lastResult.winning_symbols?.[0]?.number ?? null,
      winning_symbol_names: lastResult.winning_symbol_names ?? (lastResult.winning_symbols || []).map((w) => w.symbol),
      forced_winner: forcedWinnerSymbol ? symbolName(forcedWinnerSymbol) : null,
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

  function parsePayload(input) {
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

  function setForcedWinner(rawWinner) {
    const parsed = parsePayload(rawWinner);
    const extracted =
      parsed && typeof parsed === "object"
        ? parsed.winner ?? parsed.force_winner ?? parsed.symbol ?? parsed.number
        : parsed;
    const num = normalizeSymbol(extracted);
    if (!num) {
      return {
        success: false,
        message: "Invalid symbol. Use 1 (spade), 2 (club), 3 (diamond), 4 (heart), 5 (crown), or 6 (flag).",
      };
    }
    forcedWinnerSymbol = num;
    emitState();
    return {
      success: true,
      message: `Forced winner set to ${symbolName(num)}`,
      games_no: String(currentRoundNo),
      forced_winner: symbolName(num),
      result_number: num,
    };
  }

  async function settleCurrentRound() {
    if (settlingPromise) return settlingPromise;
    const forced = forcedWinnerSymbol;
    forcedWinnerSymbol = null;
    settlingPromise = (async () => {
      try {
        const settled = await service.settleRound({
          games_no: String(currentRoundNo),
          forcedSymbol: forced,
        });
        lastResult = {
          dice: settled.dice,
          dice_symbols: settled.dice_symbols || (settled.dice || []).map((d) => SYMBOLS[d]),
          counts: settled.counts,
          winning_symbols: settled.winning_symbols,
          winning_symbol: settled.winning_symbol ?? settled.winning_symbols?.[0]?.symbol ?? null,
          winning_symbol_number: settled.winning_symbol_number ?? settled.winning_symbols?.[0]?.number ?? null,
          winning_symbol_names: settled.winning_symbol_names ?? (settled.winning_symbols || []).map((w) => w.symbol),
        };
      } catch {
        lastResult = rollSixDice(forced);
      } finally {
        settlingPromise = null;
      }
    })();
    return settlingPromise;
  }

  async function tick() {
    elapsedInCycle = (elapsedInCycle + 1) % CYCLE_SEC;
    if (elapsedInCycle === 0) {
      settledThisCycle = false;
      currentRoundNo = Number(currentRoundNo) + 1;
    } else if (autoStart && elapsedInCycle === PLACE_BETS_SEC - 1 && !settledThisCycle) {
      // Pre-settle non-blocking 1s before ANIMATION starts so dice are ready with 0ms lag
      settledThisCycle = true;
      settleCurrentRound().catch(() => { });
    } else if (elapsedInCycle === PLACE_BETS_SEC && !settledThisCycle) {
      settledThisCycle = true;
      if (autoStart) {
        if (!settlingPromise) settleCurrentRound().catch(() => { });
        lastResult = rollSixDice(forcedWinnerSymbol);
        forcedWinnerSymbol = null;
      } else {
        await settleCurrentRound();
      }
    }
    emitState();
  }

  function scheduleNextTick() {
    if (stopped) return;
    const now = Date.now();
    if (nextTickAtMs < now - 2000) {
      nextTickAtMs = now + 1000;
    }
    const delay = Math.max(10, nextTickAtMs - now);
    timer = setTimeout(() => {
      if (stopped) return;
      nextTickAtMs += 1000;
      tick()
        .catch((err) => {
          console.error("[JhandiMundaSocket] Tick error:", err.message);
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

      socket.on(EVENT_NAME, (data, cb) => {
        const parsed = parsePayload(data);
        if (parsed && typeof parsed === "object" && (parsed.action === "force_winner" || parsed.winner !== undefined || parsed.force_winner !== undefined)) {
          const res = setForcedWinner(parsed);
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
      bindNamespace(io.of("/jhandi-munda"));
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

function getJhandiMundaSocketState() {
  return activeInstance ? activeInstance.getState() : null;
}

module.exports = {
  EVENT_NAME,
  ROOM_NAME,
  PLACE_BETS_SEC,
  ANIMATION_SEC,
  WAIT_SEC,
  CYCLE_SEC,
  createJhandiMundaSocket,
  getJhandiMundaSocketState,
};
