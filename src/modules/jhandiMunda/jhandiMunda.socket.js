"use strict";

const crypto = require("node:crypto");
const { AuthService } = require("../auth/auth.service");
const {
  JHANDI_MUNDA_GAME_ID,
  COIN_AMOUNTS,
  SYMBOLS,
  JhandiMundaService,
  normalizeSymbol,
  symbolName,
  rollSixDice,
} = require("./jhandiMunda.service");

const EVENT_NAME = "jhandi_munda:state";
const LIVE_BETS_EVENT = "jhandi_munda:live_bets";
const FORCE_WINNER_EVENT = "jhandi_munda:force_winner";
const FORCE_WINNER_UPDATED_EVENT = "jhandi_munda:force_winner_updated";
const ROOM_NAME = "jhandi_munda";

const PLACE_BETS_SEC = 15;
const BETS_CLOSED_SEC = 5;
const ANIMATION_SEC = 7;
const WAIT_SEC = 2;
const CYCLE_SEC = PLACE_BETS_SEC + BETS_CLOSED_SEC + ANIMATION_SEC + WAIT_SEC; // 29s

let activeInstance = null;

function createEmptyBetPool(gamesNo) {
  const shapes = {};
  const by_number = {};
  for (let i = 1; i <= 6; i += 1) {
    const sym = SYMBOLS[i];
    const entry = { number: i, symbol: sym, amount: 0, bet_count: 0 };
    shapes[sym] = entry;
    by_number[i] = entry;
  }
  return {
    games_no: gamesNo ? String(gamesNo) : null,
    total_amount: 0,
    total_bets: 0,
    shapes,
    by_number,
  };
}

function createJhandiMundaSocket(io, {
  service = new JhandiMundaService(),
  authService = new AuthService(),
  autoStart = true,
} = {}) {
  let timer = null;
  let stopped = false;
  let placeBetsSec = PLACE_BETS_SEC;
  let animationSec = ANIMATION_SEC;
  let waitSec = WAIT_SEC;
  let elapsedInCycle = 0;
  let currentRoundNo = Date.now();
  let lastResult = rollSixDice();
  let currentBetPool = createEmptyBetPool(currentRoundNo);
  let settledThisCycle = false;
  let forcedWinnerInput = null;
  let forcedPreview = null;
  let settlingPromise = null;
  let nextTickAtMs = Date.now() + 1000;
  const clients = new Set();
  const namespaces = io ? [io] : [];
  if (io && typeof io.of === "function") {
    namespaces.push(io.of("/jhandi-munda"));
  }

  function getCycleSec() {
    return placeBetsSec + BETS_CLOSED_SEC + animationSec + waitSec;
  }

  function getPhaseAndRemaining(sec) {
    if (sec < placeBetsSec) {
      return {
        phase: "PLACE_BETS",
        timeRemainingSec: placeBetsSec - sec,
      };
    }
    if (sec < placeBetsSec + BETS_CLOSED_SEC) {
      return {
        phase: "BETS_CLOSED",
        timeRemainingSec: placeBetsSec + BETS_CLOSED_SEC - sec,
      };
    }
    if (sec < placeBetsSec + BETS_CLOSED_SEC + animationSec) {
      return {
        phase: "ANIMATION",
        timeRemainingSec: placeBetsSec + BETS_CLOSED_SEC + animationSec - sec,
      };
    }
    return {
      phase: "RESULT_WAIT",
      timeRemainingSec: getCycleSec() - sec,
    };
  }

  function formatForcedLabel(forced) {
    if (!forced) return null;
    if (Array.isArray(forced)) {
      return forced.map((n) => symbolName(n)).filter(Boolean);
    }
    return symbolName(forced);
  }

  function buildStatePayload() {
    const { phase, timeRemainingSec } = getPhaseAndRemaining(elapsedInCycle);
    return {
      game_id: JHANDI_MUNDA_GAME_ID,
      games_no: String(currentRoundNo),
      phase,
      timeRemainingSec,
      cycleSeconds: getCycleSec(),
      durations: {
        placeBets: placeBetsSec,
        betsClosed: BETS_CLOSED_SEC,
        animation: animationSec,
        wait: waitSec,
      },
      symbols: SYMBOLS,
      coins: COIN_AMOUNTS,
      dice: lastResult.dice,
      dice_symbols: lastResult.dice_symbols || (lastResult.dice || []).map((d) => SYMBOLS[d]),
      counts: lastResult.counts,
      winning_symbols: lastResult.winning_symbols,
      winning_symbol: lastResult.winning_symbol ?? lastResult.winning_symbols?.[0]?.symbol ?? null,
      winning_symbol_number: lastResult.winning_symbol_number ?? lastResult.winning_symbols?.[0]?.number ?? null,
      winning_symbol_names: lastResult.winning_symbol_names ?? (lastResult.winning_symbols || []).map((w) => w.symbol),
      forced_winner: formatForcedLabel(forcedWinnerInput),
      forced_dice: forcedPreview?.dice ?? null,
      forced_dice_symbols: forcedPreview?.dice_symbols ?? null,
      forced_winning_symbols: forcedPreview?.winning_symbols ?? [],
      forced_winning_symbol: forcedPreview?.winning_symbol ?? null,
      forced_winning_symbol_number: forcedPreview?.winning_symbol_number ?? null,
      bet_pool: currentBetPool,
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

  function buildLiveBetsPayload() {
    const { phase, timeRemainingSec } = getPhaseAndRemaining(elapsedInCycle);
    return {
      game_id: JHANDI_MUNDA_GAME_ID,
      games_no: String(currentRoundNo),
      phase,
      timeRemainingSec,
      bet_pool: currentBetPool,
      timestamp: new Date().toISOString(),
    };
  }

  function emitLiveBets(targetSocket = null) {
    const payload = buildLiveBetsPayload();
    if (targetSocket) {
      targetSocket.emit(LIVE_BETS_EVENT, payload);
      return payload;
    }
    for (const namespace of namespaces) {
      if (typeof namespace.to === "function") {
        namespace.to(ROOM_NAME).emit(LIVE_BETS_EVENT, payload);
      }
    }
    return payload;
  }

  function parsePayload(input) {
    if (typeof input === "string") {
      const trimmed = input.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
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
    if (getPhaseAndRemaining(elapsedInCycle).phase !== "PLACE_BETS" || settledThisCycle || settlingPromise) {
      return {
        success: false,
        message: "A forced result can only be set before betting closes.",
        games_no: String(currentRoundNo),
      };
    }

    const parsed = parsePayload(rawWinner);
    const rawShapes =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed.shapes ?? parsed.dice ?? parsed.winners
        : Array.isArray(parsed)
          ? parsed
          : null;

    if (Array.isArray(rawShapes) && rawShapes.length > 0) {
      const nums = rawShapes.map(normalizeSymbol).filter(Boolean);
      if (nums.length !== rawShapes.length || nums.length !== 3) {
        return {
          success: false,
          message: "Invalid shapes. Send exactly 3 values, using 1 (spade), 2 (club), 3 (diamond), 4 (heart), 5 (crown), or 6 (flag).",
        };
      }
      forcedWinnerInput = nums;
      const preview = rollSixDice(forcedWinnerInput);
      forcedPreview = preview;
      emitState();
      return {
        success: true,
        message: `Forced 3 shapes set to ${forcedWinnerInput.map(symbolName).join(", ")}`,
        games_no: String(currentRoundNo),
        forced_winner: forcedWinnerInput.map(symbolName),
        forced_numbers: forcedWinnerInput,
        dice: preview.dice,
        dice_symbols: preview.dice_symbols,
        counts: preview.counts,
        winning_symbols: preview.winning_symbols,
        winning_symbol: preview.winning_symbol,
        winning_symbol_number: preview.winning_symbol_number,
        winner: preview.winning_symbol,
        forced_winning_symbol: preview.winning_symbol,
      };
    }

    const extracted =
      parsed && typeof parsed === "object"
        ? parsed.winner ?? parsed.force_winner ?? parsed.symbol ?? parsed.number
        : parsed;
    const num = normalizeSymbol(extracted);
    if (!num) {
      return {
        success: false,
        message: "Invalid symbol. Use 1 (spade), 2 (club), 3 (diamond), 4 (heart), 5 (crown), or 6 (flag), or pass shapes: [...].",
      };
    }
    forcedWinnerInput = num;
    const preview = rollSixDice(forcedWinnerInput);
    forcedPreview = preview;
    emitState();
    return {
      success: true,
      message: `Forced winner set to ${symbolName(num)}`,
      games_no: String(currentRoundNo),
      forced_winner: symbolName(num),
      result_number: num,
      dice: preview.dice,
      dice_symbols: preview.dice_symbols,
      counts: preview.counts,
      winning_symbols: preview.winning_symbols,
      winning_symbol: preview.winning_symbol,
      winning_symbol_number: preview.winning_symbol_number,
      winner: preview.winning_symbol,
      forced_winning_symbol: preview.winning_symbol,
    };
  }

  async function getAdminSocketUser(socket) {
    const rawToken =
      socket.handshake?.auth?.token ??
      socket.handshake?.auth?.authorization ??
      socket.handshake?.headers?.authorization;
    if (typeof rawToken !== "string") return null;

    const token = rawToken.replace(/^Bearer\s+/i, "").trim();
    const match = /^([1-9]\d*)\|([a-fA-F0-9]{80})$/.exec(token);
    if (!match) return null;

    const tokenHash = crypto.createHash("sha256").update(match[2]).digest("hex");
    const user = await authService.getUserForToken(Number(match[1]), tokenHash);
    const isAdmin =
      user?.is_admin === true ||
      user?.role === "admin" ||
      user?.role === "super_admin" ||
      (Number(user?.id) === 1 &&
        (user?.role_id === undefined || Number(user.role_id) === 1) &&
        (user?.verification === undefined || Number(user.verification) === 2));
    return isAdmin ? user : null;
  }

  function bindForceWinnerEvent(socket) {
    socket.on(FORCE_WINNER_EVENT, async (data, callback) => {
      let response;
      try {
        const admin = await getAdminSocketUser(socket);
        if (!admin) {
          response = { success: false, message: "Administrator authentication is required." };
        } else {
          const parsed = parsePayload(data);
          const action = String(parsed?.action ?? "").trim().toLowerCase();
          response = action === "auto" || action === "clear"
            ? clearForcedWinner()
            : setForcedWinner(data);
          if (response.success || action === "auto" || action === "clear") {
            socket.emit(FORCE_WINNER_UPDATED_EVENT, response);
          }
        }
      } catch (error) {
        console.error("[JhandiMundaSocket] Force authorization failed:", error.message);
        response = { success: false, message: "Could not verify administrator access." };
      }

      if (typeof callback === "function") callback(response);
    });
  }

  function setTimerConfig({ place_bet_time, animation_time, wait_time } = {}) {
    if (Number.isInteger(Number(place_bet_time)) && Number(place_bet_time) >= 5) {
      placeBetsSec = Number(place_bet_time);
    }
    if (Number.isInteger(Number(animation_time)) && Number(animation_time) >= 1) {
      animationSec = Number(animation_time);
    }
    if (Number.isInteger(Number(wait_time)) && Number(wait_time) >= 1) {
      waitSec = Number(wait_time);
    }
    if (elapsedInCycle >= getCycleSec()) {
      elapsedInCycle = 0;
    }
    emitState();
    return {
      place_bet_time: placeBetsSec,
      animation_time: animationSec,
      wait_time: waitSec,
      cycleSeconds: getCycleSec(),
    };
  }

  function clearForcedWinner() {
    forcedWinnerInput = null;
    forcedPreview = null;
    emitState();
    return {
      success: true,
      message: "Forced result cleared. Random result will be used.",
      games_no: String(currentRoundNo),
      forced_winner: null,
    };
  }

  async function refreshBetPool(emit = true) {
    if (typeof service.getBetPool === "function") {
      try {
        currentBetPool = await service.getBetPool(String(currentRoundNo));
      } catch {
        // Keep current pool on transient error
      }
    }
    if (emit) {
      emitLiveBets();
      emitState();
    }
    return currentBetPool;
  }

  async function settleCurrentRound() {
    if (settlingPromise) return settlingPromise;
    const forced = forcedPreview?.dice ?? forcedWinnerInput;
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
    const cycle = getCycleSec();
    elapsedInCycle = (elapsedInCycle + 1) % cycle;
    if (elapsedInCycle === 0) {
      settledThisCycle = false;
      currentRoundNo = Number(currentRoundNo) + 1;
      currentBetPool = createEmptyBetPool(currentRoundNo);
      forcedWinnerInput = null;
      forcedPreview = null;
    } else if (autoStart && elapsedInCycle === placeBetsSec - 1 && !settledThisCycle) {
      // Pre-settle non-blocking 1s before ANIMATION starts so dice are ready with 0ms lag
      settledThisCycle = true;
      settleCurrentRound().catch(() => {});
    } else if (elapsedInCycle < placeBetsSec) {
      await refreshBetPool(false);
    } else if (elapsedInCycle === placeBetsSec && !settledThisCycle) {
      settledThisCycle = true;
      if (autoStart) {
        if (!settlingPromise) settleCurrentRound().catch(() => {});
        lastResult = forcedPreview ?? rollSixDice();
      } else {
        await settleCurrentRound();
      }
    }
    emitState();
    emitLiveBets();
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
      emitLiveBets(socket);

      socket.on(EVENT_NAME, (data, cb) => {
        const state = emitState(socket);
        if (typeof cb === "function") cb(state);
      });
      bindForceWinnerEvent(socket);

      socket.on("disconnect", () => {
        clients.delete(socket.id);
      });
    });
  }

  if (io) {
    bindNamespace(io);
    if (namespaces.length > 1) bindNamespace(namespaces[1]);
  }

  if (autoStart) {
    if (typeof service.getTimerConfig === "function") {
      service.getTimerConfig().then((cfg) => {
        if (cfg) setTimerConfig(cfg);
      }).catch(() => {});
    }
    nextTickAtMs = Date.now() + 1000;
    scheduleNextTick();
  }

  const instance = {
    EVENT_NAME,
    LIVE_BETS_EVENT,
    FORCE_WINNER_EVENT,
    FORCE_WINNER_UPDATED_EVENT,
    ROOM_NAME,
    getState: buildStatePayload,
    setForcedWinner,
    clearForcedWinner,
    setTimerConfig,
    refreshBetPool,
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

function refreshJhandiMundaBetPool() {
  return activeInstance ? activeInstance.refreshBetPool() : Promise.resolve(null);
}

function updateJhandiMundaTimerConfig(cfg) {
  return activeInstance ? activeInstance.setTimerConfig(cfg) : null;
}

function setJhandiMundaForcedWinner(rawWinner) {
  return activeInstance ? activeInstance.setForcedWinner(rawWinner) : {
    success: false,
    message: "Jhandi Munda socket is not running.",
  };
}

function clearJhandiMundaForcedWinner() {
  return activeInstance ? activeInstance.clearForcedWinner() : {
    success: false,
    message: "Jhandi Munda socket is not running.",
  };
}

module.exports = {
  EVENT_NAME,
  LIVE_BETS_EVENT,
  FORCE_WINNER_EVENT,
  FORCE_WINNER_UPDATED_EVENT,
  ROOM_NAME,
  PLACE_BETS_SEC,
  BETS_CLOSED_SEC,
  ANIMATION_SEC,
  WAIT_SEC,
  CYCLE_SEC,
  createJhandiMundaSocket,
  getJhandiMundaSocketState,
  refreshJhandiMundaBetPool,
  updateJhandiMundaTimerConfig,
  setJhandiMundaForcedWinner,
  clearJhandiMundaForcedWinner,
};
