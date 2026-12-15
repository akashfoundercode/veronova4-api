"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  JhandiMundaService,
  normalizeSymbol,
  rollSixDice,
} = require("../src/modules/jhandiMunda/jhandiMunda.service");
const {
  EVENT_NAME,
  PLACE_BETS_SEC,
  ANIMATION_SEC,
  WAIT_SEC,
  CYCLE_SEC,
  createJhandiMundaSocket,
} = require("../src/modules/jhandiMunda/jhandiMunda.socket");

test("rollSixDice returns 6 dice (1..6), symbol counts, and winning_symbols with matches >= 2", () => {
  const rolled = rollSixDice();
  assert.equal(rolled.dice.length, 6);
  for (const d of rolled.dice) {
    assert.ok(d >= 1 && d <= 6);
  }
  const forced = rollSixDice("heart");
  assert.ok(forced.counts[4] >= 2);
  assert.ok(forced.winning_symbols.some((w) => w.symbol === "heart" && w.matches >= 2));
});

test("normalizeSymbol maps symbol names and 1..6 numbers", () => {
  assert.equal(normalizeSymbol("spade"), 1);
  assert.equal(normalizeSymbol("club"), 2);
  assert.equal(normalizeSymbol("diamond"), 3);
  assert.equal(normalizeSymbol("heart"), 4);
  assert.equal(normalizeSymbol("crown"), 5);
  assert.equal(normalizeSymbol("flag"), 6);
  assert.equal(normalizeSymbol("jhandi"), 6);
  assert.equal(normalizeSymbol("munda"), 5);
});

test("JhandiMundaSocket runs 22s cycle (15s PLACE_BETS -> 5s ANIMATION -> 2s RESULT_WAIT -> PLACE_BETS) on 1 single event", async () => {
  assert.equal(PLACE_BETS_SEC, 15);
  assert.equal(ANIMATION_SEC, 5);
  assert.equal(WAIT_SEC, 2);
  assert.equal(CYCLE_SEC, 22);

  const emitted = [];
  const fakeIo = {
    on() {},
    of() { return { on() {} }; },
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  };
  const fakeService = {
    async settleRound({ games_no }) {
      return {
        game_id: 29,
        games_no,
        dice: [4, 4, 1, 2, 5, 6],
        counts: { 1: 1, 2: 1, 3: 0, 4: 2, 5: 1, 6: 1 },
        winning_symbols: [{ number: 4, symbol: "heart", matches: 2, multiplier: 2 }],
      };
    },
  };

  const sock = createJhandiMundaSocket(fakeIo, { service: fakeService, autoStart: false });
  assert.equal(sock.getState().phase, "PLACE_BETS");
  assert.equal(sock.getState().timeRemainingSec, 15);

  for (let i = 0; i < 15; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "ANIMATION");
  assert.equal(sock.getState().timeRemainingSec, 5);
  assert.deepEqual(sock.getState().dice, [4, 4, 1, 2, 5, 6]);

  for (let i = 0; i < 5; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "RESULT_WAIT");
  assert.equal(sock.getState().timeRemainingSec, 2);

  for (let i = 0; i < 2; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "PLACE_BETS");
  assert.equal(sock.getState().timeRemainingSec, 15);

  assert.ok(emitted.every((e) => e.event === EVENT_NAME));
  sock.stop();
});

test("JhandiMundaService places, cancels, and fetches history from dedicated tables", async () => {
  const queries = [];
  const mockPool = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("FROM jhandi_munda_bets b")) {
        return [[{ id: 1, userid: 29, number: 4, bet_choice: "heart", amount: 100, res_dice_json: "[4,4,1,2,3,6]" }], []];
      }
      if (sql.includes("COUNT(*) AS total FROM jhandi_munda_bets")) {
        return [[{ total: 1 }], []];
      }
      return [[], []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async execute(sql, params = []) {
          queries.push({ sql, params });
          if (sql.includes("SELECT id, wallet, recharge FROM users")) return [[{ id: 29, wallet: 500, recharge: 100 }], []];
          if (sql.includes("INSERT INTO jhandi_munda_bets")) return [{ insertId: 12 }, []];
          if (sql.includes("FROM jhandi_munda_bets WHERE")) return [[{ id: 12, amount: 100, games_no: "3001" }], []];
          return [[], []];
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };

  const svc = new JhandiMundaService(() => mockPool);
  const placed = await svc.placeBet({ userid: 29, games_no: "3001", choice: "heart", amount: 100 });
  assert.equal(placed.status, 200);
  assert.equal(placed.data[0].bet_choice, "heart");

  const cancelled = await svc.cancelBet({ userid: 29 });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.refunded_amount, 100);

  const hist = await svc.getBetHistory({ userid: 29 });
  assert.equal(hist.rows.length, 1);
  assert.deepEqual(hist.rows[0].dice, [4, 4, 1, 2, 3, 6]);
});
