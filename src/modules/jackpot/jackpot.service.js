"use strict";

const { getPool } = require("../../config/database");
const { randomInt } = require("node:crypto");
const AppError = require("../../shared/errors/AppError");

const pool = () => getPool();
const n = (v, f, min = 1) => {
  const x = Number(v);
  if (!Number.isInteger(x) || x < min) throw new AppError(400, "VALIDATION_ERROR", `The ${f} field is invalid.`);
  return x;
};

class JackpotService {
  constructor() {
    this.tablesReady = false;
  }

  async ensureTables(db = pool()) {
    if (this.tablesReady) return;
    try {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS jackpot_bets (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          userid BIGINT NOT NULL,
          amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          trade_amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          number VARCHAR(200) NOT NULL,
          win_amount DOUBLE(20,2) NOT NULL DEFAULT 0.00,
          win_number INT NULL DEFAULT 0,
          games_no VARCHAR(64) NOT NULL,
          game_id INT NOT NULL,
          status TINYINT NOT NULL DEFAULT 0,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jackpot_user (userid, game_id),
          INDEX idx_jackpot_round (games_no, game_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await db.execute(`
        CREATE TABLE IF NOT EXISTS jackpot_results (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          number INT NOT NULL,
          games_no VARCHAR(64) NOT NULL,
          game_id INT NOT NULL,
          status TINYINT NOT NULL DEFAULT 1,
          json TEXT NULL,
          random_card INT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jackpot_res (game_id, games_no)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      this.tablesReady = true;
    } catch {
      // Allow mock pools
    }
  }

  async bet(b = {}) {
    const uid = n(b.userid, "userid");
    const gid = n(b.game_id, "game_id");
    if (!Array.isArray(b.json)) throw new AppError(400, "VALIDATION_ERROR", "The json field must be an array");
    const db = pool();
    await this.ensureTables(db);
    const c = await db.getConnection();
    try {
      await c.beginTransaction();
      const [[p]] = await c.execute("SELECT games_no FROM betlogs WHERE game_id=? LIMIT 1 FOR UPDATE", [gid]);
      const [[u]] = await c.execute("SELECT wallet FROM users WHERE id=? FOR UPDATE", [uid]);
      if (!p) throw new AppError(400, "INVALID_GAME", "Invalid game ID");
      if (!u) throw new AppError(400, "INVALID_USER", "Invalid User ID");
      let balance = Number(u.wallet);
      for (const item of b.json) {
        const amount = Number(item.amount);
        const number = n(item.number, "number", 0);
        if (!Number.isFinite(amount) || amount < 0.1) continue;
        if (balance < amount) throw new AppError(400, "INSUFFICIENT_FUNDS", "Insufficient balance");
        await c.execute(
          "INSERT INTO jackpot_bets (amount,number,games_no,game_id,userid,status,created_at,updated_at) VALUES (?,?,?,?,?,0,NOW(),NOW())",
          [amount, number, p.games_no, gid, uid],
        );
        const [options] = await c.execute(
          "SELECT actual_number,multiplier FROM virtual_games WHERE number=? AND game_id=?",
          [number, gid],
        );
        for (const o of options) {
          await c.execute(
            "UPDATE betlogs SET amount=amount+? WHERE game_id=? AND number=?",
            [amount * Number(o.multiplier), gid, o.actual_number],
          );
        }
        await c.execute("UPDATE users SET wallet=wallet-? WHERE id=?", [amount, uid]);
        balance -= amount;
      }
      await c.commit();
      return { status: 200, message: "Bet Successfully" };
    } catch (e) {
      await c.rollback();
      throw e;
    } finally {
      c.release();
    }
  }

  async settle(gidV) {
    const gid = n(gidV, "game_id");
    const db = pool();
    await this.ensureTables(db);
    const c = await db.getConnection();
    try {
      await c.beginTransaction();
      const [[s]] = await c.execute("SELECT winning_percentage FROM game_settings WHERE id=?", [gid]);
      const [[p]] = await c.execute("SELECT games_no FROM betlogs WHERE game_id=? LIMIT 1 FOR UPDATE", [gid]);
      if (!s || !p) throw new AppError(400, "ROUND_NOT_FOUND", "Invalid game or no active period");
      if (![20, 21, 22, 23, 25, 28].includes(gid)) throw new AppError(400, "INVALID_GAME", "Unsupported Jackpot game_id");
      const period = p.games_no;
      const [[exists]] = await c.execute("SELECT id FROM jackpot_results WHERE game_id=? AND games_no=? LIMIT 1", [gid, period]);
      if (exists) {
        await c.commit();
        return { status: 200, message: "Round already settled", games_no: period };
      }
      const [[sum]] = await c.execute("SELECT COALESCE(SUM(amount),0) total FROM jackpot_bets WHERE game_id=? AND games_no=?", [gid, period]);
      const [logs] = await c.execute("SELECT number,amount FROM betlogs WHERE game_id=?", [gid]);
      const [[admin]] = await c.execute("SELECT number FROM admin_winner_results WHERE gamesno=? AND gameId=? ORDER BY id DESC LIMIT 1", [period, gid]);
      const min = Math.min(...logs.map((x) => Number(x.number)));
      const max = Math.max(...logs.map((x) => Number(x.number)));
      let result;
      if (admin) result = Number(admin.number);
      else if (Number(sum.total) < 450) result = randomInt(min, max + 1);
      else {
        const threshold = Number(sum.total) * Number(s.winning_percentage) / 100;
        const candidates = logs.filter((x) => Number(x.amount) <= threshold).sort((a, b) => Number(a.amount) - Number(b.amount));
        result = Number((candidates[0] ?? logs.slice().sort((a, b) => Number(a.amount) - Number(b.amount))[0]).number);
      }
      let json = "[]";
      if (gid === 25) {
        const [cards] = await c.execute("SELECT image FROM cards ORDER BY RAND() LIMIT 3");
        json = JSON.stringify(cards.map((x) => x.image));
      } else {
        const [[card]] = await c.execute("SELECT image FROM cards WHERE card=? ORDER BY RAND() LIMIT 1", [result]);
        if (card) json = card.image;
      }
      await c.execute(
        "INSERT INTO jackpot_results (number,games_no,game_id,status,json,random_card) VALUES (?,?,?,1,?,?)",
        [result, period, gid, json, result],
      );
      const [bets] = await c.execute("SELECT * FROM jackpot_bets WHERE game_id=? AND games_no=? FOR UPDATE", [gid, period]);
      for (const b of bets) {
        const [[v]] = await c.execute("SELECT multiplier FROM virtual_games WHERE game_id=? AND actual_number=? LIMIT 1", [gid, result]);
        const won = Number(b.number) === result;
        const win = won ? Number(b.amount) * Number(v?.multiplier ?? 1) : 0;
        await c.execute(
          "UPDATE jackpot_bets SET status=?,win_amount=?,trade_amount=?,win_number=?,updated_at=NOW() WHERE id=?",
          [won ? 1 : 2, win, v?.multiplier ?? 0, result, b.id],
        );
        if (win) await c.execute("UPDATE users SET wallet=wallet+? WHERE id=?", [win, b.userid]);
      }
      await c.execute("UPDATE betlogs SET amount=0,games_no=games_no+1 WHERE game_id=?", [gid]);
      await c.commit();
      return { status: 200, message: "Result generated successfully", games_no: period, number: result };
    } catch (e) {
      await c.rollback();
      throw e;
    } finally {
      c.release();
    }
  }

  async results(q = {}, five = false) {
    const gid = n(q.game_id, "game_id");
    const limit = five ? n(q.limit, "limit") : null;
    const offset = n(q.offset ?? 0, "offset", 0);
    const params = [gid];
    const db = pool();
    await this.ensureTables(db);
    let where = "game_id=?";
    if (q.from_date) { where += " AND created_at>=?"; params.push(q.from_date); }
    if (q.to_date) { where += " AND created_at<=?"; params.push(q.to_date); }
    if (q.status) { where += " AND status=?"; params.push(q.status); }
    const [data] = await db.execute(
      `SELECT * FROM jackpot_results WHERE ${where} ORDER BY id DESC${five ? " LIMIT ? OFFSET ?" : ""}`,
      [...params, ...(five ? [limit, offset] : [])],
    );
    if (five) return { status: 200, message: "Data found", data };
    const [[c]] = await db.execute("SELECT COUNT(*) total_result FROM jackpot_results WHERE game_id=?", [gid]);
    return { status: 200, message: "Data found", total_result: Number(c.total_result), data };
  }

  async history(q = {}) {
    const uid = n(q.userid, "userid");
    const gid = n(q.game_id, "game_id");
    const p = [gid, uid];
    const db = pool();
    await this.ensureTables(db);
    let where = "b.game_id=? AND b.userid=?";
    if (q.from_date) { where += " AND b.created_at>=?"; p.push(q.from_date); }
    if (q.to_date) { where += " AND b.created_at<=?"; p.push(q.to_date); }
    const [data] = await db.execute(
      `SELECT b.*,gs.name game_name,vg.name virtual_game_name FROM jackpot_bets b LEFT JOIN game_settings gs ON gs.id=b.game_id LEFT JOIN virtual_games vg ON vg.game_id=b.game_id AND vg.number=b.number WHERE ${where} ORDER BY b.id DESC`,
      p,
    );
    const [[c]] = await db.execute("SELECT COUNT(*) total_bets FROM jackpot_bets WHERE userid=? AND game_id=?", [uid, gid]);
    return { status: 200, message: data.length ? "Data found" : "No Data found", total_bets: Number(c.total_bets), data };
  }

  async win(q = {}) {
    const uid = n(q.userid, "userid");
    const gid = n(q.game_id, "game_id");
    const period = n(q.games_no, "games_no");
    const db = pool();
    await this.ensureTables(db);
    const [[r]] = await db.execute(
      "SELECT SUM(win_amount) total_amount,games_no,game_id game_id,win_number number FROM jackpot_bets WHERE games_no=? AND game_id=? AND userid=? GROUP BY games_no,game_id,win_number LIMIT 1",
      [period, gid, uid],
    );
    return r
      ? { status: 200, win: r.total_amount, games_no: r.games_no, result: Number(r.total_amount) === 0 ? "lose" : "win", gameid: r.game_id, number: r.number }
      : { success: 400, message: "User not found..!" };
  }
}

module.exports = { JackpotService };
