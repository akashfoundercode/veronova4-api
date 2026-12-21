"use strict";

const express = require("express");
const { getPool } = require("../../config/database");
const { getAndarBaharSocket } = require("./andarBahar.socket");
const authenticate = require("../../middleware/authenticate");
const AppError = require("../../shared/errors/AppError");
const { AndarBaharService } = require("./andarBahar.service");

const router = express.Router();
const service = new AndarBaharService();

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
router.post("/andar-bahar/bet", authenticate, async (req, res, next) => {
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

    const userid = Number(req.user?.id);
    if (!userid) {
      return res.status(401).json({
        status: 401,
        success: false,
        message: "Authentication is required.",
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

    const result = await service.placeBets({
      userid,
      game_id: 13,
      bets: parsedBets.map((bet) => ({ number: bet.number, amount: bet.amount })),
    });

    const placed = result.bets.map((bet) => {
      const normalized = normalizeSide(bet.number);
      return {
        ...bet,
        side: normalized?.side,
        side_label: normalized?.label,
      };
    });

    if (sock?.notifyBetChanged) {
      await sock.notifyBetChanged();
    }

    return res.status(200).json({
      status: 200,
      success: true,
      message: "Bet placed successfully.",
      round_id: result.period,
      total_amount: result.total_amount,
      balance: result.balance,
      bets: placed,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        status: err.statusCode,
        success: false,
        message: err.message,
      });
    }
    next(err);
  }
});

// 4. Cancel Bet (sirf PLACE_BETS phase me allowed): POST /api/andar-bahar/cancel-bet
router.post("/andar-bahar/cancel-bet", authenticate, async (req, res, next) => {
  try {
    const sock = getAndarBaharSocket();
    if (!sock || !sock.getState().can_cancel_bet) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: "Bet cancel time is over.",
      });
    }

    const userid = Number(req.user?.id);
    if (!userid) {
      return res.status(401).json({
        status: 401,
        success: false,
        message: "Authentication is required.",
      });
    }
    const gamesNo = String(req.body.round_id || req.body.games_no || sock.getState().round_id);
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute(
        "SELECT id, amount FROM andar_bahar_bets WHERE userid = ? AND game_id = 13 AND games_no = ? AND status = 0 FOR UPDATE",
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
        "DELETE FROM andar_bahar_bets WHERE userid = ? AND game_id = 13 AND games_no = ? AND status = 0",
        [userid, gamesNo],
      );
      await conn.execute(
        "UPDATE users SET wallet = wallet + ?, recharge = recharge + ? WHERE id = ?",
        [refundAmount, refundAmount, userid],
      );
      await conn.commit();

      if (sock?.notifyBetChanged) {
        await sock.notifyBetChanged();
      }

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
router.all("/andar-bahar/bet-history", authenticate, async (req, res, next) => {
  try {
    const userid = Number(req.user?.id);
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
       FROM andar_bahar_bets b
       LEFT JOIN bet_results br ON br.game_id = b.game_id AND br.games_no = b.games_no
       WHERE b.userid = ? AND b.game_id = 13
       ORDER BY b.id DESC
       LIMIT ?`,
      [userid, limit],
    );

    const [[countRow]] = await pool.execute(
      "SELECT COUNT(*) AS total_rounds FROM andar_bahar_bets WHERE userid = ? AND game_id = 13",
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

// 6. Live Bets Pool API: GET /api/andar-bahar/live-bets (or /api/andar_bahar/live-bets)
router.get(["/andar-bahar/live-bets", "/andar_bahar/live-bets"], (_req, res) => {
  const sock = getAndarBaharSocket();
  if (!sock) {
    return res.status(503).json({
      status: 503,
      success: false,
      message: "Andar Bahar socket not initialized",
    });
  }
  return res.status(200).json({
    status: 200,
    success: true,
    data: sock.getLiveBets(),
  });
});

// 7. Force Winner API: POST /api/andar-bahar/force-winner (or /api/andar_bahar/force-winner)
router.post(["/andar-bahar/force-winner", "/andar_bahar/force-winner"], async (req, res, next) => {
  try {
    const sock = getAndarBaharSocket();
    if (!sock) {
      return res.status(503).json({
        status: 503,
        success: false,
        message: "Andar Bahar socket not initialized",
      });
    }

    const input = req.body?.winner ?? req.body?.side ?? req.body?.number ?? req.body?.choice ?? req.body?.result;
    const outcome = sock.setForcedWinner(input);
    if (!outcome.success) {
      return res.status(400).json({
        status: 400,
        success: false,
        message: outcome.message,
      });
    }

    // Persist in admin_winner_results as well so any DB-level result/settle flow stays consistent
    if (outcome.forced_winner) {
      try {
        const number = outcome.forced_winner === "A" ? 1 : 2;
        await service.addAdminResult({
          gameid: 13,
          gamesno: outcome.round_id,
          number,
        });
      } catch (err) {
        console.error("[AndarBaharRoutes] admin_winner_results save skipped:", err.message);
      }
    }

    return res.status(200).json({
      status: 200,
      success: true,
      message: outcome.forced_winner
        ? `Forced winner set to ${outcome.forced_winner_label} (${outcome.forced_winner})`
        : "Forced winner cleared",
      ...outcome,
    });
  } catch (err) {
    next(err);
  }
});

// 8. Get / Update Phase Timers API: GET & POST/PUT/PATCH /api/andar-bahar/timer (or /api/andar_bahar/timer)
router.get(["/andar-bahar/timer", "/andar_bahar/timer"], (_req, res) => {
  const sock = getAndarBaharSocket();
  if (!sock) {
    return res.status(503).json({
      status: 503,
      success: false,
      message: "Andar Bahar socket not initialized",
    });
  }
  const current = sock.getState();
  return res.status(200).json({
    status: 200,
    success: true,
    phase: current.phase,
    time_remaining_sec: current.time_remaining_sec,
    durations: current.durations,
  });
});

router.route(["/andar-bahar/timer", "/andar_bahar/timer"]).post(handleUpdateTimer).put(handleUpdateTimer).patch(handleUpdateTimer);

function handleUpdateTimer(req, res) {
  const sock = getAndarBaharSocket();
  if (!sock) {
    return res.status(503).json({
      status: 503,
      success: false,
      message: "Andar Bahar socket not initialized",
    });
  }

  const outcome = sock.setDurations(req.body ?? {});
  if (!outcome.success) {
    return res.status(400).json({
      status: 400,
      success: false,
      message: outcome.message,
    });
  }

  return res.status(200).json({
    status: 200,
    success: true,
    message: "Andar Bahar timers updated successfully.",
    ...outcome,
  });
}

module.exports = router;