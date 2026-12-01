"use strict";

const { randomInt, randomUUID } = require("node:crypto");
const { getPool } = require("../../config/database");
const AppError = require("../../shared/errors/AppError");

const TOTAL_TILES = 25;
const HOUSE_EDGE_RTP = 0.99;
const THREE_MINE_MULTIPLIERS = Object.freeze({
  1: 1.08,
  2: 1.23,
  3: 1.42,
  4: 1.64,
  5: 1.92,
  6: 2.25,
  7: 2.68,
});

/**
 * Calculates the Mines payout multiplier for a 5x5 (25-tile) board.
 */
function calculateMinesMultiplier(minesCount, revealedCount) {
  const mines = Number(minesCount);
  const revealed = Number(revealedCount);
  if (!Number.isInteger(mines) || mines < 1 || mines >= TOTAL_TILES) {
    throw new AppError(400, "VALIDATION_ERROR", "minesCount must be between 1 and 24.");
  }
  if (!Number.isInteger(revealed) || revealed <= 0) {
    return 1;
  }
  if (revealed > TOTAL_TILES - mines) {
    throw new AppError(400, "VALIDATION_ERROR", "revealedCount exceeds safe tiles.");
  }
  if (mines === 3 && THREE_MINE_MULTIPLIERS[revealed]) {
    return THREE_MINE_MULTIPLIERS[revealed];
  }

  let probability = 1;
  for (let i = 0; i < revealed; i += 1) {
    probability *= (TOTAL_TILES - mines - i) / (TOTAL_TILES - i);
  }
  const rawMultiplier = HOUSE_EDGE_RTP / probability;
  return Number(rawMultiplier.toFixed(4));
}

/**
 * Generates `minesCount` unique mine positions in [0, 24] using Fisher-Yates + crypto.randomInt.
 */
function generateMinePositions(minesCount) {
  const indices = Array.from({ length: TOTAL_TILES }, (_, idx) => idx);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return indices.slice(0, minesCount).sort((a, b) => a - b);
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(Number) : [];
  } catch (_) {
    return [];
  }
}

class MinesNewService {
  constructor(poolProvider = getPool) {
    this.poolProvider = poolProvider;
    this.tableInitialized = false;
    this.adminTableInitialized = false;
  }

  async ensureAdminConfigTable(pool = this.poolProvider()) {
    if (this.adminTableInitialized) return;
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS mines_admin_config (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        mines_count INT NOT NULL,
        forced_multiplier DECIMAL(18, 4) NULL,
        step_multipliers_json TEXT NULL,
        max_payout DECIMAL(18, 4) NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        notes VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_mines_count (mines_count)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    this.adminTableInitialized = true;
  }

  parseStepMultipliers(raw) {
    if (!raw) return null;
    let obj = raw;
    if (typeof raw === "string") {
      try {
        obj = JSON.parse(raw);
      } catch (_) {
        return null;
      }
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const normalized = {};
    for (const [key, val] of Object.entries(obj)) {
      const step = Number(key);
      const mult = Number(val);
      if (Number.isInteger(step) && step >= 1 && step < TOTAL_TILES && Number.isFinite(mult) && mult > 0) {
        normalized[String(step)] = Number(mult.toFixed(4));
      }
    }
    return Object.keys(normalized).length > 0 ? normalized : null;
  }

  async getAdminConfigRow(pool, minesCount) {
    try {
      await this.ensureAdminConfigTable(pool);
      const [rows] = await pool.execute(
        "SELECT forced_multiplier, step_multipliers_json, max_payout FROM mines_admin_config WHERE mines_count = ? AND enabled = 1 LIMIT 1",
        [minesCount],
      );
      return rows?.[0] || null;
    } catch (_) {
      return null;
    }
  }

  resolveMultiplierFromConfig(configRow, minesCount, revealedCount) {
    const formulaMultiplier = calculateMinesMultiplier(minesCount, revealedCount);
    if (!configRow) {
      return { multiplier: formulaMultiplier, maxPayout: null };
    }
    const maxPayout = configRow.max_payout !== null && configRow.max_payout !== undefined
      ? Number(configRow.max_payout)
      : null;

    const steps = this.parseStepMultipliers(configRow.step_multipliers_json);
    if (steps && steps[String(revealedCount)] !== undefined) {
      return { multiplier: steps[String(revealedCount)], maxPayout };
    }
    if (configRow.forced_multiplier !== null && configRow.forced_multiplier !== undefined) {
      return { multiplier: Number(configRow.forced_multiplier), maxPayout };
    }
    return { multiplier: formulaMultiplier, maxPayout };
  }

  async getAdminMultiplier(pool, minesCount, revealedCount) {
    const configRow = await this.getAdminConfigRow(pool, minesCount);
    return this.resolveMultiplierFromConfig(configRow, minesCount, revealedCount);
  }

  applyPayoutCap(rawPayout, maxPayout) {
    const payout = Number(rawPayout.toFixed(4));
    if (maxPayout !== null && maxPayout > 0) {
      return Number(Math.min(payout, maxPayout).toFixed(4));
    }
    return payout;
  }

  async adminGetConfig() {
    const pool = this.poolProvider();
    await this.ensureAdminConfigTable(pool);
    const [rows] = await pool.execute(
      "SELECT id, mines_count, forced_multiplier, step_multipliers_json, max_payout, enabled, notes, created_at, updated_at FROM mines_admin_config ORDER BY mines_count ASC",
    );
    return {
      status: 200,
      message: "Mines admin config fetched successfully.",
      data: rows.map((r) => ({
        id: r.id,
        minesCount: Number(r.mines_count),
        forcedMultiplier: r.forced_multiplier !== null && r.forced_multiplier !== undefined ? Number(r.forced_multiplier) : null,
        stepMultipliers: this.parseStepMultipliers(r.step_multipliers_json),
        maxPayout: r.max_payout !== null && r.max_payout !== undefined ? Number(r.max_payout) : null,
        enabled: Number(r.enabled) === 1,
        notes: r.notes || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    };
  }

  async adminSetConfig({ mines_count, forced_multiplier, step_multipliers, max_payout, enabled, notes }) {
    const mc = Number(mines_count);
    if (!Number.isInteger(mc) || mc < 1 || mc >= TOTAL_TILES) {
      throw new AppError(400, "VALIDATION_ERROR", "mines_count must be an integer between 1 and 24.");
    }
    if (forced_multiplier !== undefined && forced_multiplier !== null) {
      const fm = Number(forced_multiplier);
      if (!Number.isFinite(fm) || fm <= 0) {
        throw new AppError(400, "VALIDATION_ERROR", "forced_multiplier must be greater than 0.");
      }
    }
    if (max_payout !== undefined && max_payout !== null) {
      const mp = Number(max_payout);
      if (!Number.isFinite(mp) || mp <= 0) {
        throw new AppError(400, "VALIDATION_ERROR", "max_payout must be greater than 0.");
      }
    }

    const parsedSteps = step_multipliers !== undefined && step_multipliers !== null
      ? this.parseStepMultipliers(step_multipliers)
      : null;
    if (step_multipliers !== undefined && step_multipliers !== null && !parsedSteps) {
      throw new AppError(400, "VALIDATION_ERROR", "step_multipliers must map gem counts (1..24) to positive numbers.");
    }

    const pool = this.poolProvider();
    await this.ensureAdminConfigTable(pool);

    const fm = forced_multiplier !== undefined && forced_multiplier !== null
      ? Number(Number(forced_multiplier).toFixed(4))
      : null;
    const stepsJson = parsedSteps ? JSON.stringify(parsedSteps) : null;
    const mp = max_payout !== undefined && max_payout !== null
      ? Number(Number(max_payout).toFixed(4))
      : null;
    const en = enabled !== undefined ? (enabled ? 1 : 0) : 1;
    const nt = notes !== undefined && notes !== null ? String(notes).slice(0, 255) : null;

    await pool.execute(
      `INSERT INTO mines_admin_config (mines_count, forced_multiplier, step_multipliers_json, max_payout, enabled, notes)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         forced_multiplier = VALUES(forced_multiplier),
         step_multipliers_json = VALUES(step_multipliers_json),
         max_payout = VALUES(max_payout),
         enabled = VALUES(enabled),
         notes = VALUES(notes),
         updated_at = CURRENT_TIMESTAMP`,
      [mc, fm, stepsJson, mp, en, nt],
    );

    return {
      status: 200,
      message: `Mines multiplier config for mines_count=${mc} saved successfully.`,
      data: {
        minesCount: mc,
        forcedMultiplier: fm,
        stepMultipliers: parsedSteps,
        maxPayout: mp,
        enabled: Boolean(en),
        notes: nt,
      },
    };
  }

  async adminDeleteConfig(mines_count) {
    const mc = Number(mines_count);
    if (!Number.isInteger(mc) || mc < 1 || mc >= TOTAL_TILES) {
      throw new AppError(400, "VALIDATION_ERROR", "mines_count must be an integer between 1 and 24.");
    }
    const pool = this.poolProvider();
    await this.ensureAdminConfigTable(pool);
    const [result] = await pool.execute("DELETE FROM mines_admin_config WHERE mines_count = ?", [mc]);
    if (result.affectedRows === 0) {
      throw new AppError(404, "NOT_FOUND", `No config found for mines_count=${mc}.`);
    }
    return {
      status: 200,
      message: `Mines multiplier config for mines_count=${mc} deleted successfully.`,
    };
  }

  async adminGetBets({ status = "all", minesCount = null, userId = null, search = "", limit = 50, page = 1 } = {}) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const safePage = Math.max(1, Number(page) || 1);
    const safeOffset = (safePage - 1) * safeLimit;
    const normStatus = String(status || "all").trim().toLowerCase();

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const conditions = [];
    const params = [];

    if (normStatus === "playing" || normStatus === "won" || normStatus === "lost") {
      conditions.push("r.status = ?");
      params.push(normStatus);
    }
    if (minesCount !== null && minesCount !== undefined && minesCount !== "" && minesCount !== "all") {
      const mc = Number(minesCount);
      if (Number.isInteger(mc) && mc >= 1 && mc < TOTAL_TILES) {
        conditions.push("r.mines_count = ?");
        params.push(mc);
      }
    }
    if (userId !== null && userId !== undefined && userId !== "") {
      const uid = Number(userId);
      if (Number.isInteger(uid) && uid > 0) {
        conditions.push("r.user_id = ?");
        params.push(uid);
      }
    }
    const q = String(search || "").trim();
    if (q) {
      conditions.push("(r.round_id LIKE ? OR u.username LIKE ? OR u.mobile LIKE ? OR CAST(r.user_id AS CHAR) LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [[summaryRows], [countRows], [rows]] = await Promise.all([
      pool.execute(
        `SELECT
           COUNT(*) AS total_bets,
           SUM(CASE WHEN status = 'playing' THEN 1 ELSE 0 END) AS active_bets,
           SUM(CASE WHEN status = 'won' THEN 1 ELSE 0 END) AS total_wins,
           SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS total_losses,
           COALESCE(SUM(bet_amount), 0) AS total_bet_amount,
           COALESCE(SUM(payout), 0) AS total_payout
         FROM mines_new_rounds`,
      ),
      pool.execute(
        `SELECT COUNT(*) AS total
         FROM mines_new_rounds r
         LEFT JOIN users u ON u.id = r.user_id
         ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT r.id, r.round_id, r.user_id, r.bet_amount, r.mines_count, r.mines_json, r.revealed_json,
                r.multiplier, r.payout, r.profit, r.status, r.created_at, r.updated_at,
                COALESCE(u.username, CONCAT('Player_', r.user_id)) AS username,
                u.u_id, u.mobile
         FROM mines_new_rounds r
         LEFT JOIN users u ON u.id = r.user_id
         ${whereClause}
         ORDER BY r.id DESC
         LIMIT ? OFFSET ?`,
        [...params, safeLimit, safeOffset],
      ),
    ]);

    const s = summaryRows?.[0] || {};
    const totalBetAmount = Number(Number(s.total_bet_amount || 0).toFixed(2));
    const totalPayout = Number(Number(s.total_payout || 0).toFixed(2));
    const netAdminPnl = Number((totalBetAmount - totalPayout).toFixed(2));

    return {
      status: 200,
      message: "Mines admin bets fetched successfully.",
      page: safePage,
      limit: safeLimit,
      total: Number(countRows?.[0]?.total || 0),
      summary: {
        totalBets: Number(s.total_bets || 0),
        activeBets: Number(s.active_bets || 0),
        totalWins: Number(s.total_wins || 0),
        totalLosses: Number(s.total_losses || 0),
        totalBetAmount,
        totalPayout,
        adminProfit: netAdminPnl >= 0 ? netAdminPnl : 0,
        adminLoss: netAdminPnl < 0 ? Math.abs(netAdminPnl) : 0,
      },
      data: rows.map((row) => {
        const revealedTiles = parseJsonArray(row.revealed_json);
        return {
          id: row.id,
          roundId: row.round_id,
          userId: Number(row.user_id),
          uId: row.u_id || null,
          username: row.username,
          mobile: row.mobile || null,
          betAmount: Number(row.bet_amount),
          minesCount: Number(row.mines_count),
          revealedCount: revealedTiles.length,
          revealedTiles,
          mines: parseJsonArray(row.mines_json),
          multiplier: Number(row.multiplier),
          payout: Number(row.payout),
          profit: Number(row.profit),
          status: row.status,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      }),
    };
  }

  async ensureTable(pool = this.poolProvider()) {
    if (this.tableInitialized) return;
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS mines_new_rounds (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        round_id VARCHAR(64) NOT NULL UNIQUE,
        user_id BIGINT UNSIGNED NOT NULL,
        bet_amount DECIMAL(18, 4) NOT NULL,
        mines_count INT NOT NULL,
        mines_json TEXT NOT NULL,
        revealed_json TEXT NOT NULL,
        multiplier DECIMAL(18, 4) NOT NULL DEFAULT 1.0000,
        payout DECIMAL(18, 4) NOT NULL DEFAULT 0.0000,
        profit DECIMAL(18, 4) NOT NULL DEFAULT 0.0000,
        status VARCHAR(20) NOT NULL DEFAULT 'playing',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_status (user_id, status),
        INDEX idx_status_payout (status, payout)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    this.tableInitialized = true;
  }

  async startRound({ userId, betAmount, minesCount }) {
    const uid = Number(userId);
    const bet = Number(betAmount);
    const minesNum = Number(minesCount);

    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    if (!Number.isFinite(bet) || bet < 1) {
      throw new AppError(400, "VALIDATION_ERROR", "betAmount must be at least 1.");
    }
    if (!Number.isInteger(minesNum) || minesNum < 1 || minesNum > 24) {
      throw new AppError(400, "VALIDATION_ERROR", "minesCount must be an integer between 1 and 24.");
    }

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const [users] = await connection.execute(
        "SELECT id, wallet, status FROM users WHERE id = ? FOR UPDATE",
        [uid],
      );
      const user = users[0];
      if (!user) {
        throw new AppError(404, "USER_NOT_FOUND", "User not found.");
      }
      if (Number(user.status) !== 1) {
        throw new AppError(403, "USER_BLOCKED", "User account is inactive.");
      }

      const [activeRounds] = await connection.execute(
        "SELECT round_id FROM mines_new_rounds WHERE user_id = ? AND status = 'playing' LIMIT 1 FOR UPDATE",
        [uid],
      );
      if (activeRounds.length > 0) {
        throw new AppError(409, "ACTIVE_ROUND_EXISTS", "An active round is already in progress.");
      }

      const currentWallet = Number(user.wallet || 0);
      if (currentWallet < bet) {
        throw new AppError(400, "INSUFFICIENT_FUNDS", "Insufficient balance.");
      }

      const roundId = `mines_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const mines = generateMinePositions(minesNum);

      await connection.execute(
        "UPDATE users SET wallet = wallet - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [bet, uid],
      );
      await connection.execute(
        `INSERT INTO mines_new_rounds
          (round_id, user_id, bet_amount, mines_count, mines_json, revealed_json, multiplier, payout, profit, status)
         VALUES (?, ?, ?, ?, ?, '[]', 1.0000, 0.0000, 0.0000, 'playing')`,
        [roundId, uid, bet, minesNum, JSON.stringify(mines)],
      );

      await connection.commit();
      txStarted = false;

      const updatedBalance = Number((currentWallet - bet).toFixed(4));
      return {
        roundId,
        balance: updatedBalance,
        betAmount: bet,
        minesCount: minesNum,
        status: "playing",
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async revealTile({ userId, roundId, tileIndex }) {
    const uid = Number(userId);
    const tile = Number(tileIndex);

    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    if (!roundId || typeof roundId !== "string") {
      throw new AppError(400, "VALIDATION_ERROR", "roundId is required.");
    }
    if (!Number.isInteger(tile) || tile < 0 || tile >= TOTAL_TILES) {
      throw new AppError(400, "VALIDATION_ERROR", "tileIndex must be an integer between 0 and 24.");
    }

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const [rounds] = await connection.execute(
        "SELECT * FROM mines_new_rounds WHERE round_id = ? AND user_id = ? LIMIT 1 FOR UPDATE",
        [roundId.trim(), uid],
      );
      const round = rounds[0];
      if (!round) {
        throw new AppError(404, "ROUND_NOT_FOUND", "Game round not found.");
      }
      if (round.status !== "playing") {
        throw new AppError(400, "ROUND_ALREADY_SETTLED", "This round is already finished.");
      }

      const mines = parseJsonArray(round.mines_json);
      const revealedTiles = parseJsonArray(round.revealed_json);
      if (revealedTiles.includes(tile)) {
        throw new AppError(400, "TILE_ALREADY_REVEALED", "This tile has already been revealed.");
      }

      const nextRevealed = [...revealedTiles, tile];
      const betAmount = Number(round.bet_amount);
      const minesCount = Number(round.mines_count);

      // 1. Hit a Mine -> Lost
      if (mines.includes(tile)) {
        const lossProfit = Number((-betAmount).toFixed(4));
        await connection.execute(
          `UPDATE mines_new_rounds
           SET revealed_json = ?, multiplier = 0.0000, payout = 0.0000, profit = ?, status = 'lost'
           WHERE id = ?`,
          [JSON.stringify(nextRevealed), lossProfit, round.id],
        );

        const [users] = await connection.execute("SELECT wallet FROM users WHERE id = ? LIMIT 1", [uid]);
        await connection.commit();
        txStarted = false;

        return {
          roundId: round.round_id,
          tileIndex: tile,
          isMine: true,
          status: "lost",
          revealedTiles: nextRevealed,
          mines,
          multiplier: 0,
          payout: 0,
          profit: lossProfit,
          balance: Number(users[0]?.wallet || 0),
        };
      }

      // 2. Gem revealed
      const { multiplier, maxPayout } = await this.getAdminMultiplier(connection, minesCount, nextRevealed.length);
      const potentialWin = this.applyPayoutCap(betAmount * multiplier, maxPayout);
      const safeTilesTotal = TOTAL_TILES - minesCount;

      // Auto-win if all safe gems are revealed
      if (nextRevealed.length >= safeTilesTotal) {
        const profit = Number((potentialWin - betAmount).toFixed(4));
        const [users] = await connection.execute(
          "SELECT wallet FROM users WHERE id = ? FOR UPDATE",
          [uid],
        );
        const updatedBalance = Number((Number(users[0]?.wallet || 0) + potentialWin).toFixed(4));

        await connection.execute(
          "UPDATE users SET wallet = wallet + ?, winning_wallet = COALESCE(winning_wallet, 0) + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [potentialWin, potentialWin, uid],
        );
        await connection.execute(
          `UPDATE mines_new_rounds
           SET revealed_json = ?, multiplier = ?, payout = ?, profit = ?, status = 'won'
           WHERE id = ?`,
          [JSON.stringify(nextRevealed), multiplier, potentialWin, profit, round.id],
        );

        await connection.commit();
        txStarted = false;

        return {
          roundId: round.round_id,
          tileIndex: tile,
          isMine: false,
          autoWin: true,
          status: "won",
          revealedTiles: nextRevealed,
          mines,
          multiplier,
          payout: potentialWin,
          profit,
          balance: updatedBalance,
        };
      }

      // Still playing
      await connection.execute(
        "UPDATE mines_new_rounds SET revealed_json = ?, multiplier = ? WHERE id = ?",
        [JSON.stringify(nextRevealed), multiplier, round.id],
      );

      await connection.commit();
      txStarted = false;

      return {
        roundId: round.round_id,
        tileIndex: tile,
        isMine: false,
        status: "playing",
        revealedTiles: nextRevealed,
        multiplier,
        potentialWin,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async cashout({ userId, roundId }) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    if (!roundId || typeof roundId !== "string") {
      throw new AppError(400, "VALIDATION_ERROR", "roundId is required.");
    }

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const [rounds] = await connection.execute(
        "SELECT * FROM mines_new_rounds WHERE round_id = ? AND user_id = ? LIMIT 1 FOR UPDATE",
        [roundId.trim(), uid],
      );
      const round = rounds[0];
      if (!round) {
        throw new AppError(404, "ROUND_NOT_FOUND", "Game round not found.");
      }
      if (round.status !== "playing") {
        throw new AppError(400, "ROUND_ALREADY_SETTLED", "This round is already finished.");
      }

      const mines = parseJsonArray(round.mines_json);
      const revealedTiles = parseJsonArray(round.revealed_json);
      if (revealedTiles.length < 1) {
        throw new AppError(400, "NO_TILES_REVEALED", "Reveal at least 1 gem before cashing out.");
      }

      const betAmount = Number(round.bet_amount);
      const minesCount = Number(round.mines_count);
      const { multiplier, maxPayout } = await this.getAdminMultiplier(connection, minesCount, revealedTiles.length);
      const payout = this.applyPayoutCap(betAmount * multiplier, maxPayout);
      const profit = Number((payout - betAmount).toFixed(4));

      const [users] = await connection.execute(
        "SELECT wallet FROM users WHERE id = ? FOR UPDATE",
        [uid],
      );
      const updatedBalance = Number((Number(users[0]?.wallet || 0) + payout).toFixed(4));

      await connection.execute(
        "UPDATE users SET wallet = wallet + ?, winning_wallet = COALESCE(winning_wallet, 0) + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [payout, payout, uid],
      );
      await connection.execute(
        `UPDATE mines_new_rounds
         SET multiplier = ?, payout = ?, profit = ?, status = 'won'
         WHERE id = ?`,
        [multiplier, payout, profit, round.id],
      );

      await connection.commit();
      txStarted = false;

      return {
        roundId: round.round_id,
        status: "won",
        payout,
        multiplier,
        profit,
        balance: updatedBalance,
        mines,
        revealedTiles,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getActiveRound(userId) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const [[rounds], [users]] = await Promise.all([
      pool.execute(
        "SELECT round_id, bet_amount, mines_count, revealed_json, multiplier, status FROM mines_new_rounds WHERE user_id = ? AND status = 'playing' ORDER BY id DESC LIMIT 1",
        [uid],
      ),
      pool.execute("SELECT wallet FROM users WHERE id = ? LIMIT 1", [uid]),
    ]);

    const balance = Number(users[0]?.wallet || 0);
    const round = rounds[0];
    if (!round) {
      return {
        active: false,
        round: null,
        balance,
      };
    }

    const revealedTiles = parseJsonArray(round.revealed_json);
    const betAmount = Number(round.bet_amount);
    const minesCount = Number(round.mines_count);
    const resolved = revealedTiles.length > 0
      ? await this.getAdminMultiplier(pool, minesCount, revealedTiles.length)
      : { multiplier: 1, maxPayout: null };
    const multiplier = resolved.multiplier;
    const potentialWin = this.applyPayoutCap(betAmount * multiplier, resolved.maxPayout);

    return {
      active: true,
      roundId: round.round_id,
      betAmount,
      minesCount,
      revealedTiles,
      multiplier,
      potentialWin,
      status: "playing",
      balance,
    };
  }

  async getWalletBalance(userId) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    const pool = this.poolProvider();
    const [users] = await pool.execute(
      "SELECT id, username, u_id, mobile, email, userimage, wallet, winning_wallet, bonus FROM users WHERE id = ? LIMIT 1",
      [uid],
    );
    const user = users[0];
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found.");
    }
    return {
      status: 200,
      balance: Number(user.wallet || 0),
      winningWallet: Number(user.winning_wallet || 0),
      bonus: Number(user.bonus || 0),
      profile: {
        id: user.id,
        username: user.username,
        u_id: user.u_id,
        mobile: user.mobile,
        email: user.email,
        userimage: user.userimage,
      },
    };
  }

  async addFunds({ userId, amount }) {
    const uid = Number(userId);
    const addAmount = Number(amount);
    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    if (!Number.isFinite(addAmount) || addAmount <= 0 || addAmount > 1000000) {
      throw new AppError(400, "VALIDATION_ERROR", "amount must be between 1 and 1000000.");
    }

    const pool = this.poolProvider();
    const connection = await pool.getConnection();
    let txStarted = false;
    try {
      await connection.beginTransaction();
      txStarted = true;

      const [users] = await connection.execute(
        "SELECT id, wallet FROM users WHERE id = ? FOR UPDATE",
        [uid],
      );
      if (!users[0]) {
        throw new AppError(404, "USER_NOT_FOUND", "User not found.");
      }

      const updatedBalance = Number((Number(users[0].wallet || 0) + addAmount).toFixed(4));
      await connection.execute(
        "UPDATE users SET wallet = wallet + ?, recharge = COALESCE(recharge, 0) + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [addAmount, addAmount, uid],
      );
      try {
        await connection.execute(
          "INSERT INTO wallet_history (userid, amount, subtypeid, created_at, updated_at) VALUES (?, ?, 1, NOW(), NOW())",
          [uid, addAmount],
        );
      } catch (_) {}

      await connection.commit();
      txStarted = false;

      return {
        status: 200,
        message: "Funds added successfully.",
        addedAmount: addAmount,
        balance: updatedBalance,
      };
    } catch (error) {
      if (txStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async getMultipliers({ minesCount = 3, betAmount = 0 } = {}) {
    const mines = Number(minesCount);
    const bet = Number(betAmount);
    if (!Number.isInteger(mines) || mines < 1 || mines >= TOTAL_TILES) {
      throw new AppError(400, "VALIDATION_ERROR", "minesCount must be an integer between 1 and 24.");
    }
    if (!Number.isFinite(bet) || bet < 0) {
      throw new AppError(400, "VALIDATION_ERROR", "betAmount must be zero or a positive number.");
    }

    const pool = this.poolProvider();
    const configRow = await this.getAdminConfigRow(pool, mines);
    const data = [];
    for (let revealedCount = 1; revealedCount <= TOTAL_TILES - mines; revealedCount += 1) {
      const { multiplier, maxPayout } = this.resolveMultiplierFromConfig(configRow, mines, revealedCount);
      const payout = bet > 0 ? this.applyPayoutCap(bet * multiplier, maxPayout) : 0;
      data.push({
        gemsRevealed: revealedCount,
        multiplier,
        payout,
        profit: bet > 0 ? Number((payout - bet).toFixed(4)) : 0,
      });
    }
    return {
      status: 200,
      minesCount: mines,
      betAmount: bet,
      data,
    };
  }

  async getLeaderboard(limit = 20) {
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const [rows] = await pool.execute(
      `SELECT r.round_id, r.bet_amount, r.mines_count, r.multiplier, r.payout, r.profit, r.created_at,
              COALESCE(u.username, CONCAT('Player_', r.user_id)) AS username, u.userimage
       FROM mines_new_rounds r
       LEFT JOIN users u ON u.id = r.user_id
       WHERE r.status = 'won'
       ORDER BY r.payout DESC, r.multiplier DESC
       LIMIT ?`,
      [safeLimit],
    );

    return {
      status: 200,
      data: rows.map((row, idx) => ({
        rank: idx + 1,
        roundId: row.round_id,
        username: row.username,
        userimage: row.userimage || null,
        betAmount: Number(row.bet_amount),
        minesCount: Number(row.mines_count),
        multiplier: Number(row.multiplier),
        payout: Number(row.payout),
        profit: Number(row.profit),
        createdAt: row.created_at,
      })),
    };
  }

  async getHistory({ userId, limit = 50, page = 1, offset = null, status = "all" }) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid < 1) {
      throw new AppError(401, "UNAUTHENTICATED", "Valid authenticated user is required.");
    }
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    const safePage = Math.max(1, Number(page) || 1);
    const safeOffset = offset !== null && offset !== undefined ? Math.max(0, Number(offset) || 0) : (safePage - 1) * safeLimit;
    const normStatus = String(status || "all").trim().toLowerCase();
    const statusFilter = normStatus === "won" || normStatus === "lost" ? [normStatus] : ["won", "lost"];

    const pool = this.poolProvider();
    await this.ensureTable(pool);

    const placeholders = statusFilter.map(() => "?").join(", ");
    const [rows] = await pool.execute(
      `SELECT round_id, bet_amount, mines_count, mines_json, revealed_json, multiplier, payout, profit, status, created_at
       FROM mines_new_rounds
       WHERE user_id = ? AND status IN (${placeholders})
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
      [uid, ...statusFilter, safeLimit, safeOffset],
    );

    const data = rows.map((row) => {
      const revealedTiles = parseJsonArray(row.revealed_json);
      return {
        roundId: row.round_id,
        betAmount: Number(row.bet_amount),
        minesCount: Number(row.mines_count),
        revealedCount: revealedTiles.length,
        revealedTiles,
        mines: parseJsonArray(row.mines_json),
        multiplier: Number(row.multiplier),
        payout: Number(row.payout),
        profit: Number(row.profit),
        status: row.status,
        createdAt: row.created_at,
      };
    });

    const summary = data.reduce(
      (acc, item) => {
        acc.totalBets += 1;
        acc.totalBetAmount = Number((acc.totalBetAmount + item.betAmount).toFixed(4));
        acc.totalPayout = Number((acc.totalPayout + item.payout).toFixed(4));
        acc.netProfit = Number((acc.netProfit + item.profit).toFixed(4));
        if (item.status === "won") acc.totalWins += 1;
        else acc.totalLosses += 1;
        return acc;
      },
      { totalBets: 0, totalWins: 0, totalLosses: 0, totalBetAmount: 0, totalPayout: 0, netProfit: 0 },
    );

    return {
      status: 200,
      message: "Mines bet history fetched successfully",
      page: safePage,
      limit: safeLimit,
      summary,
      data,
    };
  }
}

module.exports = {
  MinesNewService,
  calculateMinesMultiplier,
  generateMinePositions,
};
