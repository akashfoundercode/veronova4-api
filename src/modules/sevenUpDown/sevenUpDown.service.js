"use strict";

const { randomInt } = require("node:crypto");
const { getPool } = require("../../config/database");
const { WingoService } = require("../wingo/wingo.service");
const AppError = require("../../shared/errors/AppError");

const SEVEN_UP_DOWN_GAME_ID = 15;
const BETS_TABLE = "seven_up_down_bets";
const RESULTS_TABLE = "seven_up_down_results";
const DICE_IMAGE_BASE = "https://magicwinner.motug.com/public/uploads/7up";

const PAYOUT_MULTIPLIERS = Object.freeze({
  1: 2, // 7down (2-6) => 2x
  2: 5, // 7lucky (7) => 5x
  3: 2, // 7up (8-12) => 2x
});

function normalizeSelection(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim().toLowerCase();
  if (["1", "7down", "7_down", "down"].includes(raw)) return 1;
  if (["2", "7lucky", "7luck", "7_lucky", "7_luck", "lucky", "luck", "7"].includes(raw)) return 2;
  if (["3", "7up", "7_up", "up"].includes(raw)) return 3;
  return null;
}

function selectionOutcome(resultNumber) {
  const num = Number(resultNumber);
  if (num === 1) return "7down";
  if (num === 2) return "7lucky";
  if (num === 3) return "7up";
  return null;
}

function rollTwoRandomDice() {
  const dice1 = randomInt(1, 7);
  const dice2 = randomInt(1, 7);
  const total = dice1 + dice2;
  const resultNumber = total < 7 ? 1 : total === 7 ? 2 : 3;
  return {
    dice: [dice1, dice2],
    dice_1: dice1,
    dice_2: dice2,
    total,
    resultNumber,
    outcome: selectionOutcome(resultNumber),
    images: [
      `${DICE_IMAGE_BASE}/${dice1}.png`,
      `${DICE_IMAGE_BASE}/${dice2}.png`,
    ],
  };
}

function extractDiceFromJson(jsonVal, winNumber) {
  let parsed = jsonVal;
  if (typeof jsonVal === "string") {
    try {
      parsed = JSON.parse(jsonVal);
    } catch {
      parsed = null;
    }
  }
  const dice = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const m = String(item).match(/(\d+)\.png/i);
      if (m) dice.push(Number(m[1]));
      else if (Number.isInteger(Number(item))) dice.push(Number(item));
    }
  }
  if (dice.length >= 2) {
    return { dice_1: dice[0], dice_2: dice[1], dice: [dice[0], dice[1]], dice_total: dice[0] + dice[1] };
  }
  const total = Number(winNumber);
  if (Number.isInteger(total) && total >= 2 && total <= 12) {
    const d1 = Math.min(6, Math.max(1, Math.floor(total / 2)));
    const d2 = total - d1;
    return { dice_1: d1, dice_2: d2, dice: [d1, d2], dice_total: total };
  }
  return { dice_1: null, dice_2: null, dice: [], dice_total: null };
}

function makeDiceResult(result) {
  let firstDie;
  let secondDie;
  if (Number(result) === 1) {
    // 7down: sum in 2..6
    const total = randomInt(2, 7);
    firstDie = randomInt(1, total);
    secondDie = total - firstDie;
  } else if (Number(result) === 2) {
    // 7lucky: sum = 7
    firstDie = randomInt(1, 7);
    secondDie = 7 - firstDie;
  } else {
    // 7up: sum in 8..12
    const total = randomInt(8, 13);
    firstDie = randomInt(total - 6, 7);
    secondDie = total - firstDie;
  }
  return {
    dice: [firstDie, secondDie],
    total: firstDie + secondDie,
    images: [
      `${DICE_IMAGE_BASE}/${firstDie}.png`,
      `${DICE_IMAGE_BASE}/${secondDie}.png`,
    ],
  };
}

function assertSevenUpDownGameId(gameId) {
  if (Number(gameId) !== SEVEN_UP_DOWN_GAME_ID) {
    throw new AppError(400, "INVALID_GAME_ID", "Invalid 7 Up Down game_id");
  }
}

class SevenUpDownService {
  constructor(poolProvider = getPool) {
    this.poolProvider = poolProvider;
    this.resultService = new WingoService(poolProvider);
    this.tablesReady = false;
  }

  async ensureTables(pool = this.poolProvider()) {
    if (this.tablesReady) return;
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS ${BETS_TABLE} (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          userid BIGINT NOT NULL,
          game_id INT NOT NULL DEFAULT ${SEVEN_UP_DOWN_GAME_ID},
          games_no VARCHAR(64) NOT NULL,
          number TINYINT NOT NULL,
          bet_choice VARCHAR(20) NOT NULL,
          amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          commission DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          trade_amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          win_amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          win_number INT NULL,
          dice_1 TINYINT NULL,
          dice_2 TINYINT NULL,
          status TINYINT NOT NULL DEFAULT 0,
          order_id VARCHAR(100) NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_7up_bets_user (userid),
          INDEX idx_7up_bets_round (games_no, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS ${RESULTS_TABLE} (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          game_id INT NOT NULL DEFAULT ${SEVEN_UP_DOWN_GAME_ID},
          games_no VARCHAR(64) NOT NULL,
          number TINYINT NOT NULL,
          result_outcome VARCHAR(20) NOT NULL,
          dice_1 TINYINT NOT NULL,
          dice_2 TINYINT NOT NULL,
          dice_total TINYINT NOT NULL,
          json TEXT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_7up_round (games_no),
          INDEX idx_7up_res_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      this.tablesReady = true;
    } catch {
      // Allow mock pools without DDL support
    }
  }

  async placeBets(options = {}) {
    assertSevenUpDownGameId(options.game_id ?? SEVEN_UP_DOWN_GAME_ID);
    const uid = Number(options.userid);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new AppError(400, "VALIDATION_ERROR", "The userid field is required.");
    }

    const rawBets = Array.isArray(options.bets) ? options.bets : [];
    if (rawBets.length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "At least one bet is required.");
    }

    const normalizedBets = rawBets.map((b) => {
      const num = normalizeSelection(b.number ?? b.choice ?? b.type);
      const amt = Number(b.amount);
      if (!num) {
        throw new AppError(400, "VALIDATION_ERROR", "Bet selection must be 7down (1), 7lucky (2), or 7up (3).");
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new AppError(400, "VALIDATION_ERROR", "Bet amount must be greater than 0.");
      }
      return {
        number: num,
        bet_choice: selectionOutcome(num),
        amount: Number(amt.toFixed(2)),
      };
    });

    const totalBetAmount = Number(
      normalizedBets.reduce((sum, b) => sum + b.amount, 0).toFixed(2),
    );
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const [users] = await connection.execute(
        "SELECT id, wallet, recharge FROM users WHERE id = ? FOR UPDATE",
        [uid],
      );
      if (!users.length) {
        throw new AppError(404, "USER_NOT_FOUND", "User not found.");
      }
      const user = users[0];
      const wallet = Number(user.wallet ?? 0);
      const recharge = Number(user.recharge ?? 0);
      if (wallet < totalBetAmount) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", "Insufficient balance.");
      }

      const period = String(options.games_no || options.period_no || Date.now());
      const spentRecharge = Math.min(recharge, totalBetAmount);
      await connection.execute(
        `UPDATE users
         SET wallet = wallet - ?,
             recharge = GREATEST(0, recharge - ?),
             today_turnover = COALESCE(today_turnover, 0) + ?
         WHERE id = ?`,
        [totalBetAmount, spentRecharge, totalBetAmount, uid],
      );

      const inserted = [];
      for (const bet of normalizedBets) {
        const orderId = `7UP${Date.now()}${randomInt(1000, 9999)}`;
        const [ins] = await connection.execute(
          `INSERT INTO ${BETS_TABLE}
            (userid, game_id, games_no, number, bet_choice, amount, commission, trade_amount, status, order_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [uid, SEVEN_UP_DOWN_GAME_ID, period, bet.number, bet.bet_choice, bet.amount, bet.amount, orderId],
        );
        inserted.push({
          id: ins.insertId,
          userid: uid,
          game_id: SEVEN_UP_DOWN_GAME_ID,
          games_no: period,
          number: bet.number,
          bet_choice: bet.bet_choice,
          amount: bet.amount,
          order_id: orderId,
        });
      }

      await connection.commit();
      txStarted = false;
      return {
        status: 200,
        message: "Bet placed successfully",
        games_no: period,
        total_amount: totalBetAmount,
        wallet: Number((wallet - totalBetAmount).toFixed(2)),
        data: inserted,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async cancelBet({ userid, games_no, bet_id }) {
    const uid = Number(userid);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new AppError(400, "VALIDATION_ERROR", "The userid field is required.");
    }
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const where = ["userid = ?", "status = 0"];
      const params = [uid];
      if (bet_id) {
        where.push("id = ?");
        params.push(Number(bet_id));
      } else if (games_no) {
        where.push("games_no = ?");
        params.push(String(games_no));
      }

      const [pendingBets] = await connection.execute(
        `SELECT id, amount, games_no, number FROM ${BETS_TABLE} WHERE ${where.join(" AND ")} FOR UPDATE`,
        params,
      );
      if (!pendingBets.length) {
        throw new AppError(404, "BET_NOT_FOUND", "No pending 7 Up Down bet found to cancel.");
      }

      const refundAmount = pendingBets.reduce((sum, b) => sum + Number(b.amount || 0), 0);
      const ids = pendingBets.map((b) => b.id);
      const placeholders = ids.map(() => "?").join(",");

      await connection.execute(
        `DELETE FROM ${BETS_TABLE} WHERE id IN (${placeholders})`,
        ids,
      );
      await connection.execute(
        "UPDATE users SET wallet = wallet + ?, recharge = recharge + ? WHERE id = ?",
        [refundAmount, refundAmount, uid],
      );

      await connection.commit();
      txStarted = false;
      return {
        status: 200,
        message: "Bet cancelled successfully",
        refunded_amount: Number(refundAmount.toFixed(2)),
        cancelled_count: pendingBets.length,
        games_no: pendingBets[0].games_no,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getBetHistory(options = {}) {
    assertSevenUpDownGameId(options.game_id ?? SEVEN_UP_DOWN_GAME_ID);
    const uid = Number(options.userid);
    const limit = Number(options.limit ?? 10000);
    const offset = Number(options.offset ?? 0);
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const where = ["b.userid = ?"];
    const params = [uid];
    if (options.from_date) {
      where.push("b.created_at >= ?");
      params.push(options.from_date);
    }
    if (options.to_date) {
      where.push("b.created_at <= ?");
      params.push(options.to_date);
    }
    const whereSql = where.join(" AND ");

    const [rows] = await pool.execute(
      `SELECT b.*,
              r.number AS result_number,
              r.result_outcome AS res_outcome,
              r.dice_1 AS res_dice_1,
              r.dice_2 AS res_dice_2,
              r.dice_total AS res_dice_total,
              r.json AS result_json
       FROM ${BETS_TABLE} b
       LEFT JOIN ${RESULTS_TABLE} r
         ON r.games_no = b.games_no
       WHERE ${whereSql}
       ORDER BY b.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM ${BETS_TABLE} b WHERE ${whereSql}`,
      params,
    );

    const formatted = rows.map((r) => {
      const d1 = r.res_dice_1 ?? r.dice_1 ?? null;
      const d2 = r.res_dice_2 ?? r.dice_2 ?? null;
      const fallbackDice = d1 && d2
        ? { dice_1: Number(d1), dice_2: Number(d2), dice: [Number(d1), Number(d2)], dice_total: Number(r.res_dice_total ?? (Number(d1) + Number(d2))) }
        : extractDiceFromJson(r.result_json, r.win_number);
      const resNum = r.result_number != null ? Number(r.result_number) : null;
      return {
        ...r,
        bet_choice: r.bet_choice || selectionOutcome(r.number),
        dice_1: fallbackDice.dice_1,
        dice_2: fallbackDice.dice_2,
        dice: fallbackDice.dice,
        dice_total: fallbackDice.dice_total,
        result_number: resNum,
        result_outcome: r.res_outcome || (resNum ? selectionOutcome(resNum) : null),
      };
    });

    return {
      rows: formatted,
      totalBets: Number(countRows?.[0]?.total ?? formatted.length),
    };
  }

  async getWinningPercentages() {
    const pool = this.poolProvider();
    await this.ensureTables(pool);
    try {
      const [rows] = await pool.execute(
        `SELECT number, COUNT(*) AS cnt
         FROM (SELECT number FROM ${RESULTS_TABLE} ORDER BY id DESC LIMIT 100) recent
         GROUP BY number`,
      );
      const counts = { 1: 0, 2: 0, 3: 0 };
      let total = 0;
      for (const r of rows) {
        const n = Number(r.number);
        if (counts[n] !== undefined) {
          counts[n] = Number(r.cnt || 0);
          total += counts[n];
        }
      }
      if (total > 0) {
        return {
          seven_down: Number(((counts[1] / total) * 100).toFixed(2)),
          seven_lucky: Number(((counts[2] / total) * 100).toFixed(2)),
          seven_up: Number(((counts[3] / total) * 100).toFixed(2)),
          sample_size: total,
        };
      }
    } catch {
      // Fallback to theoretical 2-dice probabilities
    }
    return {
      seven_down: 41.67,
      seven_lucky: 16.67,
      seven_up: 41.67,
      sample_size: 0,
    };
  }

  async addAdminResult(options) {
    assertSevenUpDownGameId(options.gameid ?? SEVEN_UP_DOWN_GAME_ID);
    const cardNum = normalizeSelection(options.card_number ?? options.number);
    if (!cardNum) {
      throw new AppError(400, "INVALID_RESULT_NUMBER", "7 Up Down result must be 1 (7down), 2 (7lucky), or 3 (7up).");
    }
    const pool = this.poolProvider();
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS admin_winner_results (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          gamesno VARCHAR(100) NOT NULL,
          gameId INT NOT NULL,
          number VARCHAR(100) NULL,
          status VARCHAR(100) NOT NULL DEFAULT '1',
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    } catch (_) {}

    const [existing] = await pool.execute(
      "SELECT id FROM admin_winner_results WHERE gamesno = ? AND gameId = ? LIMIT 1",
      [String(options.period_num), SEVEN_UP_DOWN_GAME_ID],
    );
    if (existing.length > 0) {
      await pool.execute(
        "UPDATE admin_winner_results SET number = ?, status = '1', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [String(cardNum), existing[0].id],
      );
      return true;
    }

    await pool.execute(
      "INSERT INTO admin_winner_results (gamesno, number, gameId, status) VALUES (?, ?, ?, '1')",
      [String(options.period_num), String(cardNum), SEVEN_UP_DOWN_GAME_ID],
    );
    return true;
  }

  async getAdminHistory(gameId) {
    assertSevenUpDownGameId(gameId);
    return this.getResults({ game_id: gameId, limit: 50, offset: 0 });
  }

  async getAdminSetResults(gameId) {
    assertSevenUpDownGameId(gameId);
    return this.resultService.getAdminSetResults(gameId);
  }

  async getResults({ game_id = SEVEN_UP_DOWN_GAME_ID, limit = 20, offset = 0 } = {}) {
    assertSevenUpDownGameId(game_id);
    const pool = this.poolProvider();
    await this.ensureTables(pool);
    const [rows] = await pool.execute(
      `SELECT * FROM ${RESULTS_TABLE} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [Number(limit || 20), Number(offset || 0)],
    );
    return { status: 200, data: rows };
  }

  async getLastResult(gameId = SEVEN_UP_DOWN_GAME_ID) {
    assertSevenUpDownGameId(gameId);
    const pool = this.poolProvider();
    await this.ensureTables(pool);
    const [rows] = await pool.execute(
      `SELECT * FROM ${RESULTS_TABLE} ORDER BY id DESC LIMIT 1`,
    );
    return rows[0] ?? null;
  }

  async getWinAmount({ userid, game_id = SEVEN_UP_DOWN_GAME_ID, games_no }) {
    assertSevenUpDownGameId(game_id);
    const pool = this.poolProvider();
    await this.ensureTables(pool);
    const [rows] = await pool.execute(
      `SELECT SUM(win_amount) AS total_amount, games_no, game_id AS gameid, win_number AS number,
              CASE WHEN SUM(win_amount) = 0 THEN 'lose' ELSE 'win' END AS result
       FROM ${BETS_TABLE}
       WHERE games_no = ? AND userid = ?
       GROUP BY games_no, win_number
       LIMIT 1`,
      [String(games_no), Number(userid)],
    );
    return rows[0] ?? null;
  }

  async settleRound(gameId = SEVEN_UP_DOWN_GAME_ID, { forcedResult, periodOverride } = {}) {
    assertSevenUpDownGameId(gameId);
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const connection = await pool.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;

      const gameNo = String(periodOverride ?? Date.now());
      const [existing] = await connection.execute(
        `SELECT * FROM ${RESULTS_TABLE} WHERE games_no = ? LIMIT 1`,
        [gameNo],
      );
      if (existing.length > 0) {
        const row = existing[0];
        await connection.commit();
        transactionStarted = false;
        return {
          gameId: SEVEN_UP_DOWN_GAME_ID,
          gameNo,
          resultNumber: Number(row.number),
          resultOutcome: row.result_outcome,
          dice: [Number(row.dice_1), Number(row.dice_2)],
          dice_1: Number(row.dice_1),
          dice_2: Number(row.dice_2),
          diceTotal: Number(row.dice_total),
          images: row.json ? JSON.parse(row.json) : [],
          message: "7 Up Down round already settled",
        };
      }

      let adminRows = [];
      if (forcedResult === undefined) {
        try {
          [adminRows] = await connection.execute(
            "SELECT number FROM admin_winner_results WHERE gamesno = ? AND gameId = ? AND status = '1' ORDER BY id DESC LIMIT 1",
            [gameNo, SEVEN_UP_DOWN_GAME_ID],
          );
        } catch {
          adminRows = [];
        }
      }

      let finalDice;
      let finalResultNumber;
      if (forcedResult !== undefined) {
        finalResultNumber = normalizeSelection(forcedResult);
        if (!finalResultNumber) {
          throw new AppError(422, "INVALID_RESULT_NUMBER", "7 Up Down result must be 1, 2, or 3.");
        }
        finalDice = makeDiceResult(finalResultNumber);
      } else if (adminRows.length > 0) {
        finalResultNumber = normalizeSelection(adminRows[0].number) || 1;
        finalDice = makeDiceResult(finalResultNumber);
      } else {
        finalDice = rollTwoRandomDice();
        finalResultNumber = finalDice.resultNumber;
      }

      const outcome = selectionOutcome(finalResultNumber);
      await connection.execute(
        `INSERT INTO ${RESULTS_TABLE}
          (game_id, games_no, number, result_outcome, dice_1, dice_2, dice_total, json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          SEVEN_UP_DOWN_GAME_ID,
          gameNo,
          finalResultNumber,
          outcome,
          finalDice.dice[0],
          finalDice.dice[1],
          finalDice.total,
          JSON.stringify(finalDice.images),
        ],
      );

      const [bets] = await connection.execute(
        `SELECT id, userid, amount, number FROM ${BETS_TABLE} WHERE games_no = ? AND status = 0 FOR UPDATE`,
        [gameNo],
      );

      const winningAmounts = new Map();
      const multiplier = PAYOUT_MULTIPLIERS[finalResultNumber] || 2;
      for (const bet of bets) {
        const won = Number(bet.number) === finalResultNumber;
        const winAmount = won ? Number((Number(bet.amount) * multiplier).toFixed(2)) : 0;
        await connection.execute(
          `UPDATE ${BETS_TABLE}
           SET status = ?, win_amount = ?, win_number = ?, dice_1 = ?, dice_2 = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [won ? 1 : 2, winAmount, finalDice.total, finalDice.dice[0], finalDice.dice[1], bet.id],
        );
        if (won && winAmount > 0) {
          winningAmounts.set(
            Number(bet.userid),
            Number(((winningAmounts.get(Number(bet.userid)) ?? 0) + winAmount).toFixed(2)),
          );
        }
      }

      for (const [userId, amount] of winningAmounts) {
        await connection.execute(
          "UPDATE users SET wallet = wallet + ? WHERE id = ?",
          [amount, userId],
        );
      }

      try {
        await connection.execute(
          "UPDATE admin_winner_results SET status = '0' WHERE gamesno = ? AND gameId = ?",
          [gameNo, SEVEN_UP_DOWN_GAME_ID],
        );
      } catch {}

      await connection.commit();
      transactionStarted = false;
      return {
        gameId: SEVEN_UP_DOWN_GAME_ID,
        gameNo,
        resultNumber: finalResultNumber,
        resultOutcome: outcome,
        dice: finalDice.dice,
        dice_1: finalDice.dice[0],
        dice_2: finalDice.dice[1],
        diceTotal: finalDice.total,
        images: finalDice.images,
        message: `✅ Result generated for Game ID: 15 | Game No: ${gameNo} | Result: ${outcome}`,
      };
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = {
  BETS_TABLE,
  RESULTS_TABLE,
  DICE_IMAGE_BASE,
  SEVEN_UP_DOWN_GAME_ID,
  PAYOUT_MULTIPLIERS,
  SevenUpDownService,
  makeDiceResult,
  rollTwoRandomDice,
  normalizeSelection,
  selectionOutcome,
  extractDiceFromJson,
};
