"use strict";

const express = require("express");
const { getPool } = require("../../config/database");
const { getAndarBaharSocket } = require("./andarBahar.socket");

const router = express.Router();

// Static / Random players leaderboard list
const STATIC_PLAYERS = [
  { name: "Rohan_K", avatar: "/images/avatars/1.png", baseWin: 48200, rounds: 142 },
  { name: "Vikram99", avatar: "/images/avatars/2.png", baseWin: 41950, rounds: 128 },
  { name: "Priya_S", avatar: "/images/avatars/3.png", baseWin: 36400, rounds: 115 },
  { name: "Aman_Pro", avatar: "/images/avatars/4.png", baseWin: 29800, rounds: 96 },
  { name: "Karan_X", avatar: "/images/avatars/5.png", baseWin: 24500, rounds: 84 },
  { name: "Neha_G", avatar: "/images/avatars/6.png", baseWin: 19300, rounds: 71 },
  { name: "Sahil_77", avatar: "/images/avatars/7.png", baseWin: 15200, rounds: 59 },
  { name: "Deepak_M", avatar: "/images/avatars/8.png", baseWin: 11800, rounds: 43 },
];

function normalizeSide(input) {
  const val = String(input ?? "").trim().toLowerCase();
  if (val === "1" || val === "a" || val === "andar") {
    return { number: 1, side: "A", label: "Andar" };
  }
  if (val === "2" || val === "b" || val === "bahar") {
    return { number: 2, side: "B", label: "Bahar" };
  }
  return null;
}

// 1. Ranking API: GET /api/andar-bahar/ranking
router.get("/andar-bahar/ranking", (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 10, 50);

  const ranked = STATIC_PLAYERS
    .map((p) => ({
      name: p.name,
      avatar: p.avatar,
      total_win: p.baseWin + Math.floor(Math.random() * 1500),
      rounds_played: p.rounds + Math.floor(Math.random() * 5),
    }))
    .sort((a, b) => b.total_win - a.total_win)
    .slice(0, limit)
    .map((p, index) => ({
      rank: index + 1,
      ...p,
    }));

  res.status(200).json({
    status: 200,
    success: true,
    data: ranked,
  });
});

// 2. Current Timer / State API (fallback): GET /api/andar-bahar/state
router.get("/andar-bahar/state", (_req, res) => {
  const sock = getAndarBaharSocket();
  if (!sock) {
    return res.status(503).json({
      status: 503,
      success: false,
      message: "Andar Bahar socket not initialized",
    });
  }
  return res.status(200).json({ status: 200, success: true, data: sock.getState() });
});

// 3. Dedicated Place Bet API (single ya multiple): POST /api/andar-bahar/bet
router.post("/andar-bahar/bet", async (req, res, next) => {
  try {
    const sock = getAndarBaharSocket();
    const currentState = sock ? sock.getState() : null;

    if (!currentState || !currentState.can_place_bet) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "Betting is closed for this round.",
      });
    }

    const userid = Number(req.body.userid || req.body.user_id || req.user?.id);
    if (!userid) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "The userid field is required.",
      });
    }

    const rawBets = Array.isArray(req.body.bets)
      ? req.body.bets
      : Array.isArray(req.body.json)
        ? req.body.json
        : [{ number: req.body.number ?? req.body.side, amount: req.body.amount }];

    const parsedBets = [];
    let totalAmount = 0;

    for (const item of rawBets) {
      const normalized = normalizeSide(item.number ?? item.side);
      const amount = Number(item.amount);
      if (!normalized) {
        return res.status(400).json({
          status: 400,
          success: false,
          message: "Invalid side/number. Use 1/A/andar or 2/B/bahar.",
        });
      }
      if (!Number.isFinite(amount) || amount < 1) {
        return res.status(400).json({
          status: 400,
          success: false,
          message: "Bet amount must be at least 1.",
        });
      }
      parsedBets.push({ ...normalized, amount });
      totalAmount += amount;
    }

    const roundId = String(req.body.round_id || req.body.games_no || currentState.round_id);
    const pool = getPool();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const [userRows] = await conn.execute(
        "SELECT id, wallet, recharge, status FROM users WHERE id = ? FOR UPDATE",
        [userid],
      );
      if (!userRows.length) {
        await conn.rollback();
        return res.status(404).json({
          status: 404,
          success: false,
          message: "User not found.",
        });
      }

      const user = userRows[0];
      if (Number(user.status) === 0) {
        await conn.rollback();
        return res.status(403).json({
          status: 403,
          success: false,
          message: "Account is suspended.",
        });
      }
      if (Number(user.wallet) < totalAmount) {
        await conn.rollback();
        return res.status(400).json({
          status: 400,
          success: false,
          message: "Insufficient funds!",
        });
      }

      await conn.execute(
        "UPDATE users SET wallet = wallet - ?, recharge = GREATEST(0, recharge - ?) WHERE id = ?",
        [totalAmount, totalAmount, userid],
      );

      const placed = [];
      for (const bet of parsedBets) {
        const [result] = await conn.execute(
          `INSERT INTO bets (userid, amount, commission, trade_amount, number, game_id, games_no, status, created_at)
           VALUES (?, ?, 0, ?, ?, 13, ?, 0, NOW())`,
          [userid, bet.amount, bet.amount, bet.number, roundId],
        );
        placed.push({
          id: result.insertId,
          side: bet.side,
          side_label: bet.label,
          number: bet.number,
          amount: bet.amount,
        });
      }

      await conn.commit();

      return res.status(200).json({
        status: 200,
        success: true,
        message: "Bet placed successfully.",
        round_id: roundId,
        total_amount: totalAmount,
        balance: Number((Number(user.wallet) - totalAmount).toFixed(2)),
        bets: placed,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    next(err);
  }
});

// 4. Cancel Bet (sirf PLACE_BETS phase me allowed): POST /api/andar-bahar/cancel-bet
router.post("/andar-bahar/cancel-bet", async (req, res, next) => {
  try {
    const sock = getAndarBaharSocket();
    if (!sock || !sock.getState().can_cancel_bet) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "Bet cancel time is over.",
      });
    }

    const userid = Number(req.body.userid || req.body.user_id || req.user?.id);
    const gamesNo = String(req.body.round_id || req.body.games_no || sock.getState().round_id);
    if (!userid) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "The userid field is required.",
      });
    }

    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute(
        "SELECT id, amount FROM bets WHERE userid = ? AND game_id = 13 AND games_no = ? AND status = 0 FOR UPDATE",
        [userid, gamesNo],
      );
      if (!rows.length) {
        await conn.rollback();
        return res.status(404).json({
          status: 404,
          success: false,
          message: "No active bet found to cancel.",
        });
      }

      const refundAmount = rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
      await conn.execute(
        "DELETE FROM bets WHERE userid = ? AND game_id = 13 AND games_no = ? AND status = 0",
        [userid, gamesNo],
      );
      await conn.execute(
        "UPDATE users SET wallet = wallet + ?, recharge = recharge + ? WHERE id = ?",
        [refundAmount, refundAmount, userid],
      );
      await conn.commit();

      return res.status(200).json({
        status: 200,
        success: true,
        message: "Bet cancelled successfully.",
        refunded_amount: refundAmount,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    next(err);
  }
});

// 5. Bet History API: GET /api/andar-bahar/bet-history?userid=13&limit=20
router.all("/andar-bahar/bet-history", async (req, res, next) => {
  try {
    const userid = Number(req.query.userid || req.body?.userid || req.user?.id);
    const limit = Math.min(Number(req.query.limit || req.body?.limit) || 20, 100);
    const pool = getPool();

    if (!userid) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "The userid field is required.",
      });
    }

    const [rows] = await pool.execute(
      `SELECT
         b.games_no AS round_id,
         br.random_card AS joker,
         br.number AS win_number,
         b.amount AS bet_amount,
         COALESCE(b.win_amount, 0) AS payouts
       FROM bets b
       LEFT JOIN bet_results br ON br.game_id = b.game_id AND br.games_no = b.games_no
       WHERE b.userid = ? AND b.game_id = 13
       ORDER BY b.id DESC
       LIMIT ?`,
      [userid, limit],
    );

    const [[countRow]] = await pool.execute(
      "SELECT COUNT(*) AS total_rounds FROM bets WHERE userid = ? AND game_id = 13",
      [userid],
    );

    const [lastFiveRows] = await pool.execute(
      "SELECT number FROM bet_results WHERE game_id = 13 ORDER BY id DESC LIMIT 5",
    );

    const last5Results = lastFiveRows.map((r) => (Number(r.number) === 1 ? "A" : "B"));

    const history = rows.map((row) => ({
      round_id: row.round_id,
      joker: row.joker || null,
      winner: Number(row.win_number) === 1 ? "A" : Number(row.win_number) === 2 ? "B" : null,
      winner_label: Number(row.win_number) === 1 ? "Andar" : Number(row.win_number) === 2 ? "Bahar" : null,
      bet_amount: Number(row.bet_amount || 0),
      payouts: Number(row.payouts || 0),
    }));

    return res.status(200).json({
      status: 200,
      success: true,
      total_rounds: Number(countRow?.total_rounds || 0),
      last_5_results: last5Results,
      last_5_results_text: last5Results.join(","),
      data: history,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;