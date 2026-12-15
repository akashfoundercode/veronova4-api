"use strict";

const { randomInt } = require("node:crypto");
const { getPool } = require("../../config/database");
const AppError = require("../../shared/errors/AppError");

const JHANDI_MUNDA_GAME_ID = 29;
const BETS_TABLE = "jhandi_munda_bets";
const RESULTS_TABLE = "jhandi_munda_results";

const SYMBOLS = Object.freeze({
  1: "spade",
  2: "club",
  3: "diamond",
  4: "heart",
  5: "crown",
  6: "flag",
});

function normalizeSymbol(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim().toLowerCase();
  if (["1", "spade", "hukum"].includes(raw)) return 1;
  if (["2", "club", "chidi"].includes(raw)) return 2;
  if (["3", "diamond", "eent"].includes(raw)) return 3;
  if (["4", "heart", "paan"].includes(raw)) return 4;
  if (["5", "crown", "munda"].includes(raw)) return 5;
  if (["6", "flag", "jhandi"].includes(raw)) return 6;
  return null;
}

function symbolName(num) {
  return SYMBOLS[Number(num)] || null;
}

function rollSixDice(forcedSymbol = null) {
  const dice = Array.from({ length: 6 }, () => randomInt(1, 7));
  const forcedNum = normalizeSymbol(forcedSymbol);
  if (forcedNum) {
    // Ensure the forced symbol appears at least 2 times
    let currentMatches = dice.filter((d) => d === forcedNum).length;
    let idx = 0;
    while (currentMatches < 2 && idx < dice.length) {
      if (dice[idx] !== forcedNum) {
        dice[idx] = forcedNum;
        currentMatches += 1;
      }
      idx += 1;
    }
  }

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const d of dice) {
    counts[d] += 1;
  }

  const winningSymbols = [];
  for (let i = 1; i <= 6; i += 1) {
    if (counts[i] >= 2) {
      winningSymbols.push({
        number: i,
        symbol: SYMBOLS[i],
        matches: counts[i],
        multiplier: counts[i],
      });
    }
  }

  winningSymbols.sort((a, b) => b.matches - a.matches);
  const topWinner = winningSymbols[0] || null;

  return {
    dice,
    dice_symbols: dice.map((d) => SYMBOLS[d]),
    counts,
    winning_symbols: winningSymbols,
    winning_symbol: topWinner ? topWinner.symbol : null,
    winning_symbol_number: topWinner ? topWinner.number : null,
    winning_symbol_names: winningSymbols.map((w) => w.symbol),
  };
}

class JhandiMundaService {
  constructor(poolProvider = getPool) {
    this.poolProvider = poolProvider;
    this.tablesReady = false;
  }

  async ensureTables(pool = this.poolProvider()) {
    if (this.tablesReady) return;
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS ${BETS_TABLE} (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          userid BIGINT NOT NULL,
          game_id INT NOT NULL DEFAULT ${JHANDI_MUNDA_GAME_ID},
          games_no VARCHAR(64) NOT NULL,
          number TINYINT NOT NULL,
          bet_choice VARCHAR(20) NOT NULL,
          amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          win_amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          matches TINYINT NOT NULL DEFAULT 0,
          dice_json TEXT NULL,
          status TINYINT NOT NULL DEFAULT 0,
          order_id VARCHAR(100) NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jm_bets_user (userid),
          INDEX idx_jm_bets_round (games_no, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS ${RESULTS_TABLE} (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          game_id INT NOT NULL DEFAULT ${JHANDI_MUNDA_GAME_ID},
          games_no VARCHAR(64) NOT NULL,
          dice_json TEXT NOT NULL,
          counts_json TEXT NOT NULL,
          winning_symbols TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_jm_round (games_no),
          INDEX idx_jm_res_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      this.tablesReady = true;
    } catch {
      // Allow mock pools without DDL support
    }
  }

  async placeBet({ userid, games_no, bets, number, choice, amount }) {
    const uid = Number(userid);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new AppError(400, "VALIDATION_ERROR", "The userid field is required.");
    }

    const rawBets = Array.isArray(bets) && bets.length > 0
      ? bets
      : [{ number: number ?? choice, amount }];

    const normalizedBets = rawBets.map((b) => {
      const num = normalizeSymbol(b.number ?? b.choice ?? b.symbol);
      const amt = Number(b.amount);
      if (!num) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Symbol must be 1 (spade), 2 (club), 3 (diamond), 4 (heart), 5 (crown), or 6 (flag).",
        );
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new AppError(400, "VALIDATION_ERROR", "Bet amount must be greater than 0.");
      }
      return {
        number: num,
        bet_choice: symbolName(num),
        amount: Number(amt.toFixed(2)),
      };
    });

    const totalAmount = Number(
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
      const wallet = Number(users[0].wallet ?? 0);
      const recharge = Number(users[0].recharge ?? 0);
      if (wallet < totalAmount) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", "Insufficient balance.");
      }

      const period = String(games_no || Date.now());
      const spentRecharge = Math.min(recharge, totalAmount);
      await connection.execute(
        `UPDATE users
         SET wallet = wallet - ?,
             recharge = GREATEST(0, recharge - ?),
             today_turnover = COALESCE(today_turnover, 0) + ?
         WHERE id = ?`,
        [totalAmount, spentRecharge, totalAmount, uid],
      );

      const inserted = [];
      for (const bet of normalizedBets) {
        const orderId = `JM${Date.now()}${randomInt(1000, 9999)}`;
        const [ins] = await connection.execute(
          `INSERT INTO ${BETS_TABLE}
            (userid, game_id, games_no, number, bet_choice, amount, status, order_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [uid, JHANDI_MUNDA_GAME_ID, period, bet.number, bet.bet_choice, bet.amount, orderId],
        );
        inserted.push({
          id: ins.insertId,
          userid: uid,
          game_id: JHANDI_MUNDA_GAME_ID,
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
        total_amount: totalAmount,
        wallet: Number((wallet - totalAmount).toFixed(2)),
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

      const [pending] = await connection.execute(
        `SELECT id, amount, games_no FROM ${BETS_TABLE} WHERE ${where.join(" AND ")} FOR UPDATE`,
        params,
      );
      if (!pending.length) {
        throw new AppError(404, "BET_NOT_FOUND", "No pending Jhandi Munda bet found to cancel.");
      }

      const refundAmount = pending.reduce((sum, b) => sum + Number(b.amount || 0), 0);
      const ids = pending.map((b) => b.id);
      await connection.execute(
        `DELETE FROM ${BETS_TABLE} WHERE id IN (${ids.map(() => "?").join(",")})`,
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
        cancelled_count: pending.length,
        games_no: pending[0].games_no,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async settleRound({ games_no, forcedSymbol = null } = {}) {
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const gameNo = String(games_no || Date.now());
      const [existing] = await connection.execute(
        `SELECT * FROM ${RESULTS_TABLE} WHERE games_no = ? LIMIT 1`,
        [gameNo],
      );
      if (existing.length > 0) {
        const row = existing[0];
        await connection.commit();
        txStarted = false;
        return {
          game_id: JHANDI_MUNDA_GAME_ID,
          games_no: gameNo,
          dice: JSON.parse(row.dice_json),
          counts: JSON.parse(row.counts_json),
          winning_symbols: JSON.parse(row.winning_symbols),
        };
      }

      const rolled = rollSixDice(forcedSymbol);
      await connection.execute(
        `INSERT INTO ${RESULTS_TABLE}
          (game_id, games_no, dice_json, counts_json, winning_symbols, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          JHANDI_MUNDA_GAME_ID,
          gameNo,
          JSON.stringify(rolled.dice),
          JSON.stringify(rolled.counts),
          JSON.stringify(rolled.winning_symbols),
        ],
      );

      const [bets] = await connection.execute(
        `SELECT id, userid, amount, number FROM ${BETS_TABLE} WHERE games_no = ? AND status = 0 FOR UPDATE`,
        [gameNo],
      );

      const payouts = new Map();
      for (const bet of bets) {
        const matchCount = Number(rolled.counts[Number(bet.number)] || 0);
        const won = matchCount >= 2;
        const winAmount = won ? Number((Number(bet.amount) * matchCount).toFixed(2)) : 0;
        await connection.execute(
          `UPDATE ${BETS_TABLE}
           SET status = ?, win_amount = ?, matches = ?, dice_json = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [won ? 1 : 2, winAmount, matchCount, JSON.stringify(rolled.dice), bet.id],
        );
        if (won && winAmount > 0) {
          payouts.set(
            Number(bet.userid),
            Number(((payouts.get(Number(bet.userid)) ?? 0) + winAmount).toFixed(2)),
          );
        }
      }

      for (const [userId, amt] of payouts) {
        await connection.execute(
          "UPDATE users SET wallet = wallet + ? WHERE id = ?",
          [amt, userId],
        );
      }

      await connection.commit();
      txStarted = false;
      return {
        game_id: JHANDI_MUNDA_GAME_ID,
        games_no: gameNo,
        ...rolled,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getBetHistory({ userid, limit = 100, offset = 0 } = {}) {
    const uid = Number(userid);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new AppError(400, "VALIDATION_ERROR", "The userid field is required.");
    }
    const pool = this.poolProvider();
    await this.ensureTables(pool);

    const [rows] = await pool.execute(
      `SELECT b.*, r.dice_json AS res_dice_json, r.winning_symbols AS res_winning_symbols
       FROM ${BETS_TABLE} b
       LEFT JOIN ${RESULTS_TABLE} r ON r.games_no = b.games_no
       WHERE b.userid = ?
       ORDER BY b.id DESC
       LIMIT ? OFFSET ?`,
      [uid, Number(limit || 100), Number(offset || 0)],
    );
    const [counts] = await pool.execute(
      `SELECT COUNT(*) AS total FROM ${BETS_TABLE} WHERE userid = ?`,
      [uid],
    );

    const data = rows.map((r) => {
      let dice = [];
      let winningSymbols = [];
      try { dice = JSON.parse(r.res_dice_json || r.dice_json || "[]"); } catch { }
      try { winningSymbols = JSON.parse(r.res_winning_symbols || "[]"); } catch { }
      const topWin = winningSymbols[0] || null;
      return {
        ...r,
        bet_choice: r.bet_choice || symbolName(r.number),
        dice,
        dice_symbols: dice.map((d) => SYMBOLS[Number(d)]).filter(Boolean),
        winning_symbols: winningSymbols,
        winning_symbol: topWin ? topWin.symbol : null,
        winning_symbol_names: winningSymbols.map((w) => w.symbol),
      };
    });

    return {
      rows: data,
      totalBets: Number(counts?.[0]?.total ?? data.length),
    };
  }

  async getResults({ limit = 20, offset = 0 } = {}) {
    const pool = this.poolProvider();
    await this.ensureTables(pool);
    const [rows] = await pool.execute(
      `SELECT * FROM ${RESULTS_TABLE} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [Number(limit || 20), Number(offset || 0)],
    );
    const data = rows.map((r) => {
      const dice = JSON.parse(r.dice_json || "[]");
      const winningSymbols = JSON.parse(r.winning_symbols || "[]");
      const topWin = winningSymbols[0] || null;
      return {
        ...r,
        dice,
        dice_symbols: dice.map((d) => SYMBOLS[Number(d)]).filter(Boolean),
        counts: JSON.parse(r.counts_json || "{}"),
        winning_symbols: winningSymbols,
        winning_symbol: topWin ? topWin.symbol : null,
        winning_symbol_names: winningSymbols.map((w) => w.symbol),
      };
    });
    return { status: 200, data };
  }
}

module.exports = {
  JHANDI_MUNDA_GAME_ID,
  BETS_TABLE,
  RESULTS_TABLE,
  SYMBOLS,
  JhandiMundaService,
  normalizeSymbol,
  symbolName,
  rollSixDice,
};
