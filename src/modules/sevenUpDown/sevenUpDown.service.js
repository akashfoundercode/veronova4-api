"use strict";

const { randomInt } = require("node:crypto");
const { getPool } = require("../../config/database");
const { WingoService, chooseWinningNumber } = require("../wingo/wingo.service");
const { DragonTigerService } = require("../dragonTiger/dragonTiger.service");
const AppError = require("../../shared/errors/AppError");

const SEVEN_UP_DOWN_GAME_ID = 15;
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
    this.betService = new DragonTigerService(poolProvider);
    this.resultService = new WingoService(poolProvider);
  }

  async placeBets(options) {
    assertSevenUpDownGameId(options.game_id ?? SEVEN_UP_DOWN_GAME_ID);
    const normalizedBets = Array.isArray(options.bets)
      ? options.bets.map((b) => ({
          ...b,
          number: normalizeSelection(b.number ?? b.choice ?? b.type) ?? b.number,
        }))
      : options.bets;
    return this.betService.placeBets({
      ...options,
      bets: normalizedBets,
      game_id: SEVEN_UP_DOWN_GAME_ID,
    });
  }

  async cancelBet({ userid, games_no, bet_id }) {
    const uid = Number(userid);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new AppError(400, "VALIDATION_ERROR", "The userid field is required.");
    }
    const connection = await this.poolProvider().getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      let targetPeriod = games_no ? String(games_no) : null;
      if (!targetPeriod && !bet_id) {
        const [logs] = await connection.execute(
          "SELECT games_no FROM betlogs WHERE game_id = ? LIMIT 1",
          [SEVEN_UP_DOWN_GAME_ID],
        );
        targetPeriod = logs[0]?.games_no ? String(logs[0].games_no) : null;
      }

      const where = ["userid = ?", "game_id = ?", "status = 0"];
      const params = [uid, SEVEN_UP_DOWN_GAME_ID];
      if (bet_id) {
        where.push("id = ?");
        params.push(Number(bet_id));
      } else if (targetPeriod) {
        where.push("games_no = ?");
        params.push(targetPeriod);
      }

      const [pendingBets] = await connection.execute(
        `SELECT id, amount, games_no, number FROM bets WHERE ${where.join(" AND ")} FOR UPDATE`,
        params,
      );
      if (!pendingBets.length) {
        throw new AppError(404, "BET_NOT_FOUND", "No pending 7 Up Down bet found to cancel.");
      }

      const refundAmount = pendingBets.reduce((sum, b) => sum + Number(b.amount || 0), 0);
      const ids = pendingBets.map((b) => b.id);
      const placeholders = ids.map(() => "?").join(",");

      await connection.execute(
        `DELETE FROM bets WHERE id IN (${placeholders})`,
        ids,
      );
      await connection.execute(
        "UPDATE users SET wallet = wallet + ?, recharge = recharge + ? WHERE id = ?",
        [refundAmount, refundAmount, uid],
      );

      for (const b of pendingBets) {
        await connection.execute(
          "UPDATE betlogs SET amount = GREATEST(0, amount - ?) WHERE game_id = ? AND number = ?",
          [Number(b.amount || 0), SEVEN_UP_DOWN_GAME_ID, Number(b.number)],
        );
      }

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

  async getBetHistory(options) {
    assertSevenUpDownGameId(options.game_id ?? SEVEN_UP_DOWN_GAME_ID);
    const uid = Number(options.userid);
    const limit = Number(options.limit ?? 10000);
    const offset = Number(options.offset ?? 0);
    const pool = this.poolProvider();

    const buildQuery = (useBothUserCols) => {
      const where = [useBothUserCols ? "(b.userid = ? OR b.user_id = ?)" : "b.userid = ?", "b.game_id = ?"];
      const params = useBothUserCols ? [uid, uid, SEVEN_UP_DOWN_GAME_ID] : [uid, SEVEN_UP_DOWN_GAME_ID];
      if (options.from_date) {
        where.push("b.created_at >= ?");
        params.push(options.from_date);
      }
      if (options.to_date) {
        where.push("b.created_at <= ?");
        params.push(options.to_date);
      }
      return { whereSql: where.join(" AND "), params };
    };

    let rows;
    let countRows;
    try {
      const q = buildQuery(true);
      [rows] = await pool.execute(
        `SELECT b.*,
                br.number AS result_number,
                br.json AS result_json,
                br.random_card AS result_total
         FROM bets b
         LEFT JOIN bet_results br
           ON br.game_id = b.game_id AND br.games_no = b.games_no
         WHERE ${q.whereSql}
         ORDER BY b.id DESC
         LIMIT ? OFFSET ?`,
        [...q.params, limit, offset],
      );
      [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM bets b WHERE ${q.whereSql}`,
        q.params,
      );
    } catch {
      const q = buildQuery(false);
      [rows] = await pool.execute(
        `SELECT b.*,
                br.number AS result_number,
                br.json AS result_json,
                br.random_card AS result_total
         FROM bets b
         LEFT JOIN bet_results br
           ON br.game_id = b.game_id AND br.games_no = b.games_no
         WHERE ${q.whereSql}
         ORDER BY b.id DESC
         LIMIT ? OFFSET ?`,
        [...q.params, limit, offset],
      );
      [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM bets b WHERE ${q.whereSql}`,
        q.params,
      );
    }

    const formatted = rows.map((r) => {
      const diceInfo = extractDiceFromJson(r.result_json, r.result_total ?? r.win_number);
      const resNum = r.result_number != null ? Number(r.result_number) : null;
      return {
        ...r,
        bet_choice: selectionOutcome(r.number),
        dice_1: diceInfo.dice_1,
        dice_2: diceInfo.dice_2,
        dice: diceInfo.dice,
        dice_total: diceInfo.dice_total,
        result_number: resNum,
        result_outcome: resNum ? selectionOutcome(resNum) : null,
      };
    });

    return {
      rows: formatted,
      totalBets: Number(countRows?.[0]?.total ?? formatted.length),
    };
  }

  async getWinningPercentages() {
    const pool = this.poolProvider();
    try {
      const [rows] = await pool.execute(
        `SELECT number, COUNT(*) AS cnt
         FROM (SELECT number FROM bet_results WHERE game_id = ? ORDER BY id DESC LIMIT 100) recent
         GROUP BY number`,
        [SEVEN_UP_DOWN_GAME_ID],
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

  async getWinAmount(options) {
    assertSevenUpDownGameId(options.game_id);
    return this.resultService.getWinAmount(options);
  }

  async addAdminResult(options) {
    assertSevenUpDownGameId(options.gameid);
    if (![1, 2, 3].includes(Number(options.card_number))) {
      throw new AppError(400, "INVALID_RESULT_NUMBER", "7 Up Down result must be 1, 2, or 3.");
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
      [options.period_num, SEVEN_UP_DOWN_GAME_ID],
    );
    if (existing.length > 0) {
      await pool.execute(
        "UPDATE admin_winner_results SET number = ?, status = '1', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [String(options.card_number), existing[0].id],
      );
      return true;
    }

    const executeInsert = async (explicitId = null) => {
      if (explicitId !== null) {
        return pool.execute(
          "INSERT INTO admin_winner_results (id, gamesno, number, gameId, status) VALUES (?, ?, ?, ?, '1')",
          [explicitId, options.period_num, String(options.card_number), SEVEN_UP_DOWN_GAME_ID],
        );
      }
      return pool.execute(
        "INSERT INTO admin_winner_results (gamesno, number, gameId, status) VALUES (?, ?, ?, '1')",
        [options.period_num, String(options.card_number), SEVEN_UP_DOWN_GAME_ID],
      );
    };

    try {
      await executeInsert();
    } catch (insertErr) {
      const isDuplicateKey =
        insertErr &&
        (insertErr.code === "ER_DUP_ENTRY" ||
          String(insertErr.message || "").includes("Duplicate entry"));
      const errMsg = String(insertErr?.message || insertErr?.sqlMessage || "").toLowerCase();

      if (isDuplicateKey && (errMsg.includes("primary") || errMsg.includes("'0' for key"))) {
        try {
          await pool.execute(
            "UPDATE admin_winner_results SET id = (SELECT next_id FROM (SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM admin_winner_results) t) WHERE id = 0",
          );
        } catch (_) {}

        const [maxRows] = await pool.execute(
          "SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM admin_winner_results",
        );
        const nextId = Number(maxRows[0]?.next_id || 1);
        await executeInsert(nextId);

        try {
          await pool.execute(
            "ALTER TABLE admin_winner_results MODIFY id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT",
          );
        } catch (_) {}
      } else if (isDuplicateKey) {
        await pool.execute(
          "UPDATE admin_winner_results SET number = ?, status = '1', updated_at = CURRENT_TIMESTAMP WHERE gamesno = ? AND gameId = ?",
          [String(options.card_number), options.period_num, SEVEN_UP_DOWN_GAME_ID],
        );
      } else {
        throw insertErr;
      }
    }
    return true;
  }

  async getAdminHistory(gameId) {
    assertSevenUpDownGameId(gameId);
    return this.resultService.getAdminHistory(gameId);
  }

  async getAdminSetResults(gameId) {
    assertSevenUpDownGameId(gameId);
    return this.resultService.getAdminSetResults(gameId);
  }

  async getResults(options) {
    assertSevenUpDownGameId(options.game_id);
    return this.resultService.getResults(options);
  }

  async getLastResult(gameId) {
    assertSevenUpDownGameId(gameId);
    return this.resultService.getLastResult(gameId);
  }

  async settleRound(gameId, { forcedResult, periodOverride } = {}) {
    assertSevenUpDownGameId(gameId);
    const connection = await this.poolProvider().getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [settings] = await connection.execute(
        "SELECT winning_percentage FROM game_settings WHERE id = ?",
        [SEVEN_UP_DOWN_GAME_ID],
      );
      if (settings.length === 0) {
        throw new AppError(404, "GAME_NOT_FOUND", "No winning percentage found for game_id: 15");
      }
      const [logs] = await connection.execute(
        "SELECT id, games_no, number, amount FROM betlogs WHERE game_id = ? ORDER BY id FOR UPDATE",
        [SEVEN_UP_DOWN_GAME_ID],
      );
      if (logs.length === 0) {
        throw new AppError(409, "ROUND_NOT_FOUND", "No current game number found");
      }
      const gameNo = String(periodOverride ?? logs[0].games_no);
      const [existing] = await connection.execute(
        "SELECT id FROM bet_results WHERE game_id = ? AND games_no = ? LIMIT 1",
        [SEVEN_UP_DOWN_GAME_ID, gameNo],
      );
      if (existing.length > 0) {
        await connection.commit();
        transactionStarted = false;
        return { message: "7 Up Down round already settled", games_no: gameNo };
      }

      const [adminResults] = forcedResult === undefined
        ? await connection.execute(
            "SELECT number FROM admin_winner_results WHERE gamesno = ? AND gameId = ? ORDER BY id DESC LIMIT 1",
            [gameNo, SEVEN_UP_DOWN_GAME_ID],
          )
        : [[]];
      let resultNumber;
      if (forcedResult !== undefined) {
        resultNumber = Number(forcedResult);
      } else if (adminResults.length > 0) {
        resultNumber = Number(adminResults[0].number);
      } else {
        const [amountRows] = await connection.execute(
          `SELECT number, SUM(amount) AS total_amt
           FROM betlogs WHERE game_id = ? AND games_no = ? GROUP BY number`,
          [SEVEN_UP_DOWN_GAME_ID, gameNo],
        );
        const categoryRows = amountRows.filter(({ number }) =>
          [1, 2, 3].includes(Number(number)),
        );
        resultNumber = chooseWinningNumber({
          logNumbers: [1, 2, 3],
          totalBet: categoryRows.reduce((total, row) => total + Number(row.total_amt), 0),
          amountRows: categoryRows,
        });
      }
      if (![1, 2, 3].includes(resultNumber)) {
        throw new AppError(422, "INVALID_RESULT_NUMBER", "7 Up Down result must be 1, 2, or 3.");
      }

      const diceInfo = rollTwoRandomDice();
      const total = diceInfo.total;
      const images = diceInfo.images;
      const finalResultNumber =
        forcedResult !== undefined || adminResults.length > 0
          ? resultNumber
          : diceInfo.resultNumber;
      const finalDice =
        forcedResult !== undefined || adminResults.length > 0
          ? makeDiceResult(finalResultNumber)
          : diceInfo;
      try {
        await connection.execute(
          `INSERT INTO bet_results
            (number, games_no, game_id, status, json, random_card, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [finalResultNumber, gameNo, SEVEN_UP_DOWN_GAME_ID, JSON.stringify(finalDice.images), finalDice.total],
        );
      } catch (insertErr) {
        if (insertErr && insertErr.code === "ER_DUP_ENTRY") {
          const [maxRows] = await connection.execute(
            "SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM bet_results FOR UPDATE",
          );
          const nextId = Number(maxRows?.[0]?.next_id || 1);
          await connection.execute(
            `INSERT INTO bet_results
              (id, number, games_no, game_id, status, json, random_card, created_at, updated_at)
             VALUES (?, ?, ?, ?, 1, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [nextId, finalResultNumber, gameNo, SEVEN_UP_DOWN_GAME_ID, JSON.stringify(finalDice.images), finalDice.total],
          );
        } else {
          throw insertErr;
        }
      }
      const [bets] = await connection.execute(
        "SELECT id, userid, amount, number FROM bets WHERE games_no = ? AND game_id = ?",
        [gameNo, SEVEN_UP_DOWN_GAME_ID],
      );
      const winningAmounts = new Map();
      for (const bet of bets) {
        const won = Number(bet.number) === finalResultNumber;
        const multiplier = PAYOUT_MULTIPLIERS[finalResultNumber] || 2;
        const winAmount = won ? Number((Number(bet.amount) * multiplier).toFixed(2)) : 0;
        await connection.execute(
          `UPDATE bets
           SET status = ?, win_amount = ?, win_number = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [won ? 1 : 2, winAmount, finalDice.total, bet.id],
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
      await connection.execute(
        "UPDATE betlogs SET amount = 0, games_no = games_no + 1 WHERE game_id = ?",
        [SEVEN_UP_DOWN_GAME_ID],
      );
      await connection.commit();
      transactionStarted = false;
      return {
        gameId: SEVEN_UP_DOWN_GAME_ID,
        gameNo,
        resultNumber: finalResultNumber,
        resultOutcome: selectionOutcome(finalResultNumber),
        dice: finalDice.dice,
        dice_1: finalDice.dice[0],
        dice_2: finalDice.dice[1],
        diceTotal: finalDice.total,
        images: finalDice.images,
        message: `✅ Result generated for Game ID: 15 | Game No: ${gameNo} | Result: ${finalResultNumber}`,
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
