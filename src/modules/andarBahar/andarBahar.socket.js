"use strict";

const { getPool } = require("../../config/database");
const { AndarBaharService } = require("./andarBahar.service");

const NAMESPACE = "/andar-bahar";
const ROOM = "andar_bahar";
const EVENT_NAME = "andar_bahar_state";
const LIVE_BETS_EVENT = "andar_bahar:live_bets";
const FORCE_WINNER_EVENT = "andar_bahar:force_winner";

const DEFAULT_PLACE_BETS_SEC = 15;
const DEFAULT_BETS_STOPPED_SEC = 5;
const DEFAULT_JOKER_REVEAL_SEC = 3;
const DEFAULT_RESULT_POPUP_SEC = 3;
const DEFAULT_NEXT_WAIT_SEC = 2;
const CARD_DEAL_SEC = 1; // har card deal hone ka time (seconds me)
const MIN_ANIMATION_SEC = 2;
const MAX_ANIMATION_SEC = 15;

function normalizeWinnerInput(input) {
  let raw = input;
  if (raw && typeof raw === "object") {
    raw = raw.winner ?? raw.side ?? raw.number ?? raw.choice ?? raw.result;
  }
  if (raw === null || raw === undefined || String(raw).trim() === "" || String(raw).trim().toLowerCase() === "none" || String(raw).trim().toLowerCase() === "clear") {
    return null;
  }
  const val = String(raw).trim().toLowerCase();
  if (val === "1" || val === "a" || val === "andar") return "A";
  if (val === "2" || val === "b" || val === "bahar") return "B";
  return undefined;
}

function createEmptyBetPool(roundId) {
  return {
    round_id: roundId ? String(roundId) : null,
    total_amount: 0,
    total_bets: 0,
    andar: { number: 1, side: "A", label: "Andar", amount: 0, bet_count: 0 },
    bahar: { number: 2, side: "B", label: "Bahar", amount: 0, bet_count: 0 },
  };
}

const SUITS = ["spades", "hearts", "clubs", "diamonds"];
const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit, code: `${rank}_${suit}` });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/**
 * Joker draw karta hai aur Andar (A) / Bahar (B) alternate cards deal karta hai
 * jab tak matching rank na mil jaye.
 */
function generateRoundCards(forcedWinner = null) {
  const deck = createDeck();
  const joker = deck.pop();
  const matchingIndex = deck.findIndex((c) => c.rank === joker.rank);
  const matchingCard = deck.splice(matchingIndex, 1)[0];

  const andarCards = [];
  const baharCards = [];
  const dealOrder = []; // frontend ko exact sequence me animate karne ke liye

  // Agar admin forced winner hai to uske hisaab se match position set karo
  const winner = forcedWinner === "A" || forcedWinner === "B"
    ? forcedWinner
    : (Math.random() < 0.5 ? "A" : "B");

  // Randomly 2 se 12 cards deal karke match karao (kabhi jaldi, kabhi lamba)
  const totalBeforeMatch = 1 + Math.floor(Math.random() * 10);
  let turn = "A"; // pehla card hamesha Andar (A)

  for (let i = 0; i < totalBeforeMatch; i += 1) {
    const card = deck.pop();
    if (turn === "A") {
      andarCards.push(card);
      dealOrder.push({ side: "A", card, isMatch: false });
      turn = "B";
    } else {
      baharCards.push(card);
      dealOrder.push({ side: "B", card, isMatch: false });
      turn = "A";
    }
  }

  // Ensure matching card lands on the chosen winner side
  if (turn !== winner) {
    const filler = deck.pop();
    if (turn === "A") {
      andarCards.push(filler);
      dealOrder.push({ side: "A", card: filler, isMatch: false });
    } else {
      baharCards.push(filler);
      dealOrder.push({ side: "B", card: filler, isMatch: false });
    }
  }

  if (winner === "A") {
    andarCards.push(matchingCard);
    dealOrder.push({ side: "A", card: matchingCard, isMatch: true });
  } else {
    baharCards.push(matchingCard);
    dealOrder.push({ side: "B", card: matchingCard, isMatch: true });
  }

  const animationDurationSec = Math.min(
    MAX_ANIMATION_SEC,
    Math.max(MIN_ANIMATION_SEC, dealOrder.length * CARD_DEAL_SEC),
  );

  return {
    joker,
    winner, // "A" (Andar) or "B" (Bahar)
    winnerLabel: winner === "A" ? "Andar" : "Bahar",
    andarCards,
    baharCards,
    dealOrder,
    totalCardsDealt: dealOrder.length,
    animationDurationSec,
  };
}

let activeInstance = null;

function createAndarBaharSocket(io, { autoStart = true, poolProvider = getPool } = {}) {
  const nsp = io.of(NAMESPACE);
  const service = new AndarBaharService(poolProvider);
  let timer = null;

  const state = {
    gameId: 13,
    roundId: `${Date.now()}`,
    phase: "PLACE_BETS", // PLACE_BETS | BETS_STOPPED | ANIMATION | RESULT_POPUP | NEXT_WAIT
    timeRemainingSec: DEFAULT_PLACE_BETS_SEC,
    betTimeRemaining: DEFAULT_PLACE_BETS_SEC,
    canPlaceBet: true,
    canCancelBet: true,
    forcedWinner: null, // "A" | "B" | null
    joker: null,
    winner: null,
    winnerLabel: null,
    andarCards: [],
    baharCards: [],
    dealOrder: [],
    revealedCount: 0,
    totalCardsDealt: 0,
    animationDurationSec: 0,
    last5Results: [], // e.g. ["A", "B", "A", "A", "B"]
    betPool: createEmptyBetPool(null),
    durations: {
      placeBets: DEFAULT_PLACE_BETS_SEC,
      betsStopped: DEFAULT_BETS_STOPPED_SEC,
      jokerReveal: DEFAULT_JOKER_REVEAL_SEC,
      resultPopup: DEFAULT_RESULT_POPUP_SEC,
      nextWait: DEFAULT_NEXT_WAIT_SEC,
    },
  };

  state.betPool = createEmptyBetPool(state.roundId);

  poolProvider().execute(
    "SELECT games_no FROM betlogs WHERE game_id = 13 ORDER BY id ASC LIMIT 1",
  ).then(([rows]) => {
    if (rows[0]?.games_no) {
      state.roundId = String(rows[0].games_no);
      refreshBetPool().then(() => {
        broadcast();
        broadcastLiveBets();
      }).catch(() => {});
    }
  }).catch((err) => console.error("[AndarBaharSocket] round init skipped:", err.message));

  async function refreshBetPool() {
    try {
      const pool = poolProvider();
      const [rows] = await pool.execute(
        `SELECT number, COALESCE(SUM(amount), 0) AS total_amount, COUNT(*) AS bet_count
         FROM andar_bahar_bets
         WHERE game_id = 13 AND games_no = ? AND status = 0
         GROUP BY number`,
        [String(state.roundId)],
      );
      const nextPool = createEmptyBetPool(state.roundId);
      for (const row of rows) {
        const num = Number(row.number);
        const amt = Number(row.total_amount || 0);
        const cnt = Number(row.bet_count || 0);
        if (num === 1) {
          nextPool.andar.amount = amt;
          nextPool.andar.bet_count = cnt;
        } else if (num === 2) {
          nextPool.bahar.amount = amt;
          nextPool.bahar.bet_count = cnt;
        }
        nextPool.total_amount += amt;
        nextPool.total_bets += cnt;
      }
      state.betPool = nextPool;
    } catch (err) {
      console.error("[AndarBaharSocket] bet pool refresh skipped:", err.message);
    }
    return state.betPool;
  }

  function getLiveBetsPayload() {
    return {
      game_id: state.gameId,
      round_id: state.roundId,
      phase: state.phase,
      time_remaining_sec: state.timeRemainingSec,
      andar_amount: state.betPool.andar.amount,
      andar_bet_count: state.betPool.andar.bet_count,
      bahar_amount: state.betPool.bahar.amount,
      bahar_bet_count: state.betPool.bahar.bet_count,
      total_amount: state.betPool.total_amount,
      total_bets: state.betPool.total_bets,
      bet_pool: state.betPool,
      timestamp: new Date().toISOString(),
    };
  }

  function broadcastLiveBets(targetSocket = null) {
    const payload = getLiveBetsPayload();
    if (targetSocket) {
      targetSocket.emit(LIVE_BETS_EVENT, payload);
      return payload;
    }
    nsp.to(ROOM).emit(LIVE_BETS_EVENT, payload);
    return payload;
  }

  function getPayload() {
    return {
      game_id: state.gameId,
      round_id: state.roundId,
      phase: state.phase,
      time_remaining_sec: state.timeRemainingSec,
      bet_time_remaining: state.phase === "PLACE_BETS" ? state.timeRemainingSec : 0,
      can_place_bet: state.phase === "PLACE_BETS",
      can_cancel_bet: state.phase === "PLACE_BETS",
      joker: state.joker,
      forced_winner: state.forcedWinner,
      forced_winner_label: state.forcedWinner === "A" ? "Andar" : state.forcedWinner === "B" ? "Bahar" : null,
      winner: state.phase === "RESULT_POPUP" || state.phase === "NEXT_WAIT" ? state.winner : null,
      winner_label: state.phase === "RESULT_POPUP" || state.phase === "NEXT_WAIT" ? state.winnerLabel : null,
      total_cards_dealt: state.totalCardsDealt,
      animation_duration_sec: state.animationDurationSec,
      dealt_so_far: state.phase === "ANIMATION" || state.phase === "RESULT_POPUP"
        ? state.dealOrder.slice(0, state.revealedCount)
        : [],
      andar_cards: state.phase === "RESULT_POPUP" || state.phase === "NEXT_WAIT"
        ? state.andarCards
        : state.dealOrder.slice(0, state.revealedCount).filter((d) => d.side === "A").map((d) => d.card),
      bahar_cards: state.phase === "RESULT_POPUP" || state.phase === "NEXT_WAIT"
        ? state.baharCards
        : state.dealOrder.slice(0, state.revealedCount).filter((d) => d.side === "B").map((d) => d.card),
      last_5_results: state.last5Results,
      last_5_results_text: state.last5Results.join(","),
      bet_pool: state.betPool,
      durations: state.durations,
    };
  }

  function broadcast() {
    nsp.to(ROOM).emit(EVENT_NAME, getPayload());
  }

  async function persistRoundSummary(roundData) {
    try {
      const pool = poolProvider();
      await pool.execute(
        `INSERT INTO bet_results (number, games_no, game_id, json, random_card, created_at)
         VALUES (?, ?, 13, ?, ?, NOW())`,
        [
          roundData.winner === "A" ? 1 : 2,
          roundData.roundId,
          JSON.stringify(roundData.dealOrder.map((d) => d.card.code)),
          roundData.joker.code,
        ],
      );
      await service.settleRound(13, {
        forcedResult: roundData.winner === "A" ? 1 : 2,
        periodOverride: roundData.roundId,
      });
    } catch (err) {
      console.error("[AndarBaharSocket] DB save skipped:", err.message);
    }
  }

  function startNewRound() {
    const currentRound = BigInt(state.roundId);
    state.roundId = String(currentRound + 1n);
    poolProvider().execute(
      "UPDATE betlogs SET games_no = ? WHERE game_id = 13",
      [state.roundId],
    ).catch((err) => console.error("[AndarBaharSocket] round sync skipped:", err.message));
    state.phase = "PLACE_BETS";
    state.timeRemainingSec = state.durations.placeBets;
    state.canPlaceBet = true;
    state.canCancelBet = true;
    state.forcedWinner = null;
    state.joker = null;
    state.winner = null;
    state.winnerLabel = null;
    state.andarCards = [];
    state.baharCards = [];
    state.dealOrder = [];
    state.revealedCount = 0;
    state.totalCardsDealt = 0;
    state.animationDurationSec = 0;
    state.betPool = createEmptyBetPool(state.roundId);
    broadcastLiveBets();
  }

  async function resolveForcedWinnerForRound() {
    if (state.forcedWinner === "A" || state.forcedWinner === "B") {
      return state.forcedWinner;
    }
    try {
      const [rows] = await poolProvider().execute(
        "SELECT number FROM admin_winner_results WHERE gamesno = ? AND gameId = 13 ORDER BY id DESC LIMIT 1",
        [String(state.roundId)],
      );
      if (rows.length > 0) {
        const num = Number(rows[0].number);
        if (num === 1) return "A";
        if (num === 2) return "B";
      }
    } catch (err) {
      console.error("[AndarBaharSocket] admin winner check skipped:", err.message);
    }
    return null;
  }

  async function tick() {
    if (state.phase === "ANIMATION") {
      state.revealedCount += 1;
      state.timeRemainingSec = Math.max(0, state.animationDurationSec - state.revealedCount);
      broadcast();

      // Match milte hi (ya animation duration complete hote hi) turant RESULT_POPUP pe jao
      if (state.revealedCount >= state.dealOrder.length || state.timeRemainingSec <= 0) {
        state.phase = "RESULT_POPUP";
        state.timeRemainingSec = state.durations.resultPopup;
        state.last5Results = [state.winner, ...state.last5Results].slice(0, 5);
        await persistRoundSummary(state);
        broadcast();
      }
      return;
    }

    state.timeRemainingSec -= 1;

    if (state.timeRemainingSec > 0) {
      broadcast();
      return;
    }

    if (state.phase === "PLACE_BETS") {
      state.phase = "BETS_STOPPED";
      state.timeRemainingSec = state.durations.betsStopped;
      state.canPlaceBet = false;
      state.canCancelBet = false;
    } else if (state.phase === "BETS_STOPPED") {
      const forced = await resolveForcedWinnerForRound();
      const dealt = generateRoundCards(forced);
      state.phase = "JOKER_REVEAL";
      state.joker = dealt.joker;
      state.winner = dealt.winner;
      state.winnerLabel = dealt.winnerLabel;
      state.andarCards = dealt.andarCards;
      state.baharCards = dealt.baharCards;
      state.dealOrder = dealt.dealOrder;
      state.revealedCount = 0;
      state.totalCardsDealt = dealt.totalCardsDealt;
      state.animationDurationSec = dealt.animationDurationSec;
      state.timeRemainingSec = state.durations.jokerReveal;
    } else if (state.phase === "JOKER_REVEAL") {
      state.phase = "ANIMATION";
      state.revealedCount = 0;
      state.timeRemainingSec = state.animationDurationSec;
    } else if (state.phase === "RESULT_POPUP") {
      state.phase = "NEXT_WAIT";
      state.timeRemainingSec = state.durations.nextWait;
    } else if (state.phase === "NEXT_WAIT") {
      startNewRound();
    }

    broadcast();
  }

  function setForcedWinner(input) {
    const normalized = normalizeWinnerInput(input);
    if (normalized === undefined) {
      return {
        success: false,
        message: "Invalid winner. Use 'andar' ('A' / 1), 'bahar' ('B' / 2), or null to clear.",
      };
    }
    state.forcedWinner = normalized;
    broadcast();
    return {
      success: true,
      round_id: state.roundId,
      forced_winner: state.forcedWinner,
      forced_winner_label: state.forcedWinner === "A" ? "Andar" : state.forcedWinner === "B" ? "Bahar" : null,
    };
  }

  function setDurations(input = {}) {
    const next = { ...state.durations };
    const placeBets = input.placeBets ?? input.place_bets_sec ?? input.place_bets;
    const betsStopped = input.betsStopped ?? input.bets_stopped_sec ?? input.bets_stopped ?? input.bet_closed_sec ?? input.betClosed;
    const jokerReveal = input.jokerReveal ?? input.joker_reveal_sec ?? input.joker_reveal ?? input.machine_sec ?? input.card_machine_sec;
    const resultPopup = input.resultPopup ?? input.result_popup_sec ?? input.result_popup;
    const nextWait = input.nextWait ?? input.next_wait_sec ?? input.next_wait;

    if (placeBets !== undefined) {
      const val = Number(placeBets);
      if (!Number.isInteger(val) || val < 3 || val > 300) {
        return { success: false, message: "placeBets must be an integer between 3 and 300 seconds." };
      }
      next.placeBets = val;
    }
    if (betsStopped !== undefined) {
      const val = Number(betsStopped);
      if (!Number.isInteger(val) || val < 1 || val > 120) {
        return { success: false, message: "betsStopped must be an integer between 1 and 120 seconds." };
      }
      next.betsStopped = val;
    }
    if (jokerReveal !== undefined) {
      const val = Number(jokerReveal);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        return { success: false, message: "jokerReveal must be an integer between 1 and 60 seconds." };
      }
      next.jokerReveal = val;
    }
    if (resultPopup !== undefined) {
      const val = Number(resultPopup);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        return { success: false, message: "resultPopup must be an integer between 1 and 60 seconds." };
      }
      next.resultPopup = val;
    }
    if (nextWait !== undefined) {
      const val = Number(nextWait);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        return { success: false, message: "nextWait must be an integer between 1 and 60 seconds." };
      }
      next.nextWait = val;
    }

    state.durations = next;
    const applyNow = Boolean(input.applyNow ?? input.apply_now);
    if (applyNow) {
      if (state.phase === "PLACE_BETS") state.timeRemainingSec = next.placeBets;
      else if (state.phase === "BETS_STOPPED") state.timeRemainingSec = next.betsStopped;
      else if (state.phase === "JOKER_REVEAL") state.timeRemainingSec = next.jokerReveal;
      else if (state.phase === "RESULT_POPUP") state.timeRemainingSec = next.resultPopup;
      else if (state.phase === "NEXT_WAIT") state.timeRemainingSec = next.nextWait;
    }
    broadcast();
    return {
      success: true,
      durations: state.durations,
      phase: state.phase,
      time_remaining_sec: state.timeRemainingSec,
    };
  }

  async function notifyBetChanged() {
    await refreshBetPool();
    broadcastLiveBets();
    broadcast();
    return getLiveBetsPayload();
  }

  nsp.on("connection", (socket) => {
    socket.join(ROOM);
    socket.emit(EVENT_NAME, getPayload());
    socket.emit(LIVE_BETS_EVENT, getLiveBetsPayload());

    socket.on(FORCE_WINNER_EVENT, (payload, ack) => {
      const result = setForcedWinner(payload);
      if (typeof ack === "function") ack(result);
    });
  });

  if (autoStart) {
    timer = setInterval(() => {
      tick().catch((err) => console.error("[AndarBaharSocket] tick error:", err.message));
    }, 1000);
  }

  activeInstance = {
    getState: getPayload,
    getLiveBets: getLiveBetsPayload,
    notifyBetChanged,
    setForcedWinner,
    setDurations,
    tick,
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };

  return activeInstance;
}

function getAndarBaharSocket() {
  return activeInstance;
}

module.exports = {
  NAMESPACE,
  EVENT_NAME,
  LIVE_BETS_EVENT,
  FORCE_WINNER_EVENT,
  createAndarBaharSocket,
  getAndarBaharSocket,
};