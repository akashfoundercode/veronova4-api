"use strict";

const { getPool } = require("../../config/database");
const { AndarBaharService } = require("./andarBahar.service");

const NAMESPACE = "/andar-bahar";
const ROOM = "andar_bahar";
const EVENT_NAME = "andar_bahar_state";

const PLACE_BETS_SEC = 15;
const BETS_STOPPED_SEC = 5;
const RESULT_POPUP_SEC = 3;
const NEXT_WAIT_SEC = 2;
const CARD_DEAL_SEC = 1; // har card deal hone ka time (seconds me)
const MIN_ANIMATION_SEC = 2;
const MAX_ANIMATION_SEC = 15;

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
    timeRemainingSec: PLACE_BETS_SEC,
    betTimeRemaining: PLACE_BETS_SEC,
    canPlaceBet: true,
    canCancelBet: true,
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
    durations: {
      placeBets: PLACE_BETS_SEC,
      betsStopped: BETS_STOPPED_SEC,
      resultPopup: RESULT_POPUP_SEC,
      nextWait: NEXT_WAIT_SEC,
    },
  };

  poolProvider().execute(
    "SELECT games_no FROM betlogs WHERE game_id = 13 ORDER BY id ASC LIMIT 1",
  ).then(([rows]) => {
    if (rows[0]?.games_no) {
      state.roundId = String(rows[0].games_no);
      broadcast();
    }
  }).catch((err) => console.error("[AndarBaharSocket] round init skipped:", err.message));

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
    state.timeRemainingSec = PLACE_BETS_SEC;
    state.canPlaceBet = true;
    state.canCancelBet = true;
    state.joker = null;
    state.winner = null;
    state.winnerLabel = null;
    state.andarCards = [];
    state.baharCards = [];
    state.dealOrder = [];
    state.revealedCount = 0;
    state.totalCardsDealt = 0;
    state.animationDurationSec = 0;
  }

  async function tick() {
    if (state.phase === "ANIMATION") {
      state.revealedCount += 1;
      state.timeRemainingSec = Math.max(0, state.animationDurationSec - state.revealedCount);
      broadcast();

      // Match milte hi (ya animation duration complete hote hi) turant RESULT_POPUP pe jao
      if (state.revealedCount >= state.dealOrder.length || state.timeRemainingSec <= 0) {
        state.phase = "RESULT_POPUP";
        state.timeRemainingSec = RESULT_POPUP_SEC;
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
      state.timeRemainingSec = BETS_STOPPED_SEC;
      state.canPlaceBet = false;
      state.canCancelBet = false;
    } else if (state.phase === "BETS_STOPPED") {
      const dealt = generateRoundCards();
      state.phase = "ANIMATION";
      state.joker = dealt.joker;
      state.winner = dealt.winner;
      state.winnerLabel = dealt.winnerLabel;
      state.andarCards = dealt.andarCards;
      state.baharCards = dealt.baharCards;
      state.dealOrder = dealt.dealOrder;
      state.revealedCount = 0;
      state.totalCardsDealt = dealt.totalCardsDealt;
      state.animationDurationSec = dealt.animationDurationSec;
      state.timeRemainingSec = dealt.animationDurationSec;
    } else if (state.phase === "RESULT_POPUP") {
      state.phase = "NEXT_WAIT";
      state.timeRemainingSec = NEXT_WAIT_SEC;
    } else if (state.phase === "NEXT_WAIT") {
      startNewRound();
    }

    broadcast();
  }

  nsp.on("connection", (socket) => {
    socket.join(ROOM);
    socket.emit(EVENT_NAME, getPayload());
  });

  if (autoStart) {
    timer = setInterval(() => {
      tick().catch((err) => console.error("[AndarBaharSocket] tick error:", err.message));
    }, 1000);
  }

  activeInstance = {
    getState: getPayload,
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
  createAndarBaharSocket,
  getAndarBaharSocket,
};