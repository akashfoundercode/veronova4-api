"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SevenUpDownService,
  makeDiceResult,
  rollTwoRandomDice,
  normalizeSelection,
} = require("../src/modules/sevenUpDown/sevenUpDown.service");
const {
  EVENT_NAME,
  PLACE_BETS_SEC,
  BETS_CLOSED_SEC,
  RESULT_SEC,
  CYCLE_SEC,
  createSevenUpDownSocket,
} = require("../src/modules/sevenUpDown/sevenUpDown.socket");

test("rollTwoRandomDice returns two 1..6 dice, calculated sum, and matching 7down/7lucky/7up outcome", () => {
  for (let i = 0; i < 30; i += 1) {
    const rolled = rollTwoRandomDice();
    assert.equal(rolled.dice.length, 2);
    assert.ok(rolled.dice_1 >= 1 && rolled.dice_1 <= 6);
    assert.ok(rolled.dice_2 >= 1 && rolled.dice_2 <= 6);
    assert.equal(rolled.total, rolled.dice_1 + rolled.dice_2);
    if (rolled.total < 7) {
      assert.equal(rolled.resultNumber, 1);
      assert.equal(rolled.outcome, "7down");
    } else if (rolled.total === 7) {
      assert.equal(rolled.resultNumber, 2);
      assert.equal(rolled.outcome, "7lucky");
    } else {
      assert.equal(rolled.resultNumber, 3);
      assert.equal(rolled.outcome, "7up");
    }
  }
});

test("normalizeSelection maps 7down, 7lucky, 7luck, 7up and 1, 2, 3 correctly", () => {
  assert.equal(normalizeSelection("7down"), 1);
  assert.equal(normalizeSelection("7lucky"), 2);
  assert.equal(normalizeSelection("7luck"), 2);
  assert.equal(normalizeSelection("7up"), 3);
  assert.equal(normalizeSelection(1), 1);
  assert.equal(normalizeSelection(2), 2);
  assert.equal(normalizeSelection(3), 3);
});

test("makeDiceResult always produces valid 1..6 dice within 2-6 (7down), 7 (7luck), and 8-12 (7up)", () => {
  for (let i = 0; i < 40; i += 1) {
    const r1 = makeDiceResult(1);
    assert.ok(r1.dice[0] >= 1 && r1.dice[0] <= 6 && r1.dice[1] >= 1 && r1.dice[1] <= 6);
    assert.ok(r1.total >= 2 && r1.total <= 6);

    const r2 = makeDiceResult(2);
    assert.ok(r2.dice[0] >= 1 && r2.dice[0] <= 6 && r2.dice[1] >= 1 && r2.dice[1] <= 6);
    assert.equal(r2.total, 7);

    const r3 = makeDiceResult(3);
    assert.ok(r3.dice[0] >= 1 && r3.dice[0] <= 6 && r3.dice[1] >= 1 && r3.dice[1] <= 6);
    assert.ok(r3.total >= 8 && r3.total <= 12);
  }
});

test("SevenUpDownSocket runs 30s cycle (20s PLACE_BETS -> 5s BETS_CLOSED -> 5s RESULT) on 1 single event", async () => {
  assert.equal(CYCLE_SEC, 30);
  assert.equal(PLACE_BETS_SEC, 20);
  assert.equal(BETS_CLOSED_SEC, 5);
  assert.equal(RESULT_SEC, 5);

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
    async settleRound() {
      return {
        gameId: 15,
        gameNo: "1001",
        resultNumber: 3,
        resultOutcome: "7up",
        dice: [4, 5],
        dice_1: 4,
        dice_2: 5,
        diceTotal: 9,
        images: ["4.png", "5.png"],
      };
    },
    async getWinningPercentages() {
      return { seven_down: 40, seven_lucky: 20, seven_up: 40, sample_size: 10 };
    },
  };

  const sock = createSevenUpDownSocket(fakeIo, { service: fakeService, autoStart: false });
  assert.equal(sock.getState().phase, "PLACE_BETS");
  assert.equal(sock.getState().timeRemainingSec, 20);

  for (let i = 0; i < 20; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "BETS_CLOSED");
  assert.equal(sock.getState().timeRemainingSec, 5);

  for (let i = 0; i < 5; i += 1) await sock.tick();
  const resState = sock.getState();
  assert.equal(resState.phase, "RESULT");
  assert.equal(resState.timeRemainingSec, 5);
  assert.deepEqual(resState.dice, [4, 5]);
  assert.equal(resState.dice_total, 9);
  assert.equal(resState.result_outcome, "7up");
  assert.deepEqual(resState.percentages, { seven_down: 40, seven_lucky: 20, seven_up: 40, sample_size: 10 });

  assert.ok(emitted.every((e) => e.event === EVENT_NAME), "Must emit only 1 single event name");
  sock.stop();
});

test("SevenUpDownService uses dedicated seven_up_down_bets and seven_up_down_results tables for place, cancel, settle, and history", async () => {
  const queries = [];
  const mockPool = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("FROM seven_up_down_bets b")) {
        return [[
          {
            id: 77,
            userid: 29,
            game_id: 15,
            games_no: "1001",
            number: 3,
            bet_choice: "7up",
            amount: 100,
            status: 1,
            result_number: 3,
            res_outcome: "7up",
            res_dice_1: 4,
            res_dice_2: 6,
            res_dice_total: 10,
          },
        ], []];
      }
      if (sql.includes("COUNT(*) AS total FROM seven_up_down_bets")) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes("GROUP BY number")) {
        return [[{ number: 1, cnt: 4 }, { number: 2, cnt: 2 }, { number: 3, cnt: 4 }], []];
      }
      return [[], []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async execute(sql, params = []) {
          queries.push({ sql, params });
          if (sql.includes("SELECT id, wallet, recharge FROM users")) {
            return [[{ id: 29, wallet: 500, recharge: 100 }], []];
          }
          if (sql.includes("INSERT INTO seven_up_down_bets")) {
            return [{ insertId: 91 }, []];
          }
          if (sql.includes("FROM seven_up_down_bets WHERE")) {
            return [[{ id: 88, amount: 150, games_no: "1001", number: 1 }], []];
          }
          return [[], []];
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };

  const svc = new SevenUpDownService(() => mockPool);
  const placed = await svc.placeBets({
    userid: 29,
    game_id: 15,
    games_no: "1001",
    bets: [{ number: "7up", amount: 100 }],
  });
  assert.equal(placed.status, 200);
  assert.equal(placed.data[0].bet_choice, "7up");
  assert.ok(queries.some((q) => q.sql.includes("INSERT INTO seven_up_down_bets")));

  const cancelRes = await svc.cancelBet({ userid: 29 });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.refunded_amount, 150);
  assert.ok(queries.some((q) => q.sql.includes("DELETE FROM seven_up_down_bets")));
  assert.ok(queries.some((q) => q.sql.includes("UPDATE users SET wallet = wallet + ?")));

  const histRes = await svc.getBetHistory({ userid: 29, game_id: 15 });
  assert.equal(histRes.rows.length, 1);
  assert.deepEqual(histRes.rows[0].dice, [4, 6]);
  assert.equal(histRes.rows[0].dice_total, 10);
  assert.equal(histRes.rows[0].result_outcome, "7up");

  const pct = await svc.getWinningPercentages();
  assert.deepEqual(pct, { seven_down: 40, seven_lucky: 20, seven_up: 40, sample_size: 10 });
});

test("SevenUpDownSocket force winner guarantees 7down, 7lucky, or 7up wins on settle", async () => {
  const fakeIo = {
    on() {},
    of() { return { on() {} }; },
    to() { return { emit() {} }; },
  };
  let capturedForced = null;
  const fakeService = {
    async addAdminResult(opts) {
      capturedForced = opts.card_number;
      return true;
    },
    async settleRound(_gid, opts = {}) {
      const resNum = opts.forcedResult;
      const diceRes = makeDiceResult(resNum);
      return {
        gameId: 15,
        gameNo: "2001",
        resultNumber: resNum,
        resultOutcome: resNum === 1 ? "7down" : resNum === 2 ? "7lucky" : "7up",
        dice: diceRes.dice,
        dice_1: diceRes.dice[0],
        dice_2: diceRes.dice[1],
        diceTotal: diceRes.total,
        images: diceRes.images,
      };
    },
    async getWinningPercentages() {
      return { seven_down: 40, seven_lucky: 20, seven_up: 40, sample_size: 10 };
    },
  };

  const sock = createSevenUpDownSocket(fakeIo, { service: fakeService, autoStart: false });
  const forcedRes = await sock.setForcedWinner("7lucky");
  assert.equal(forcedRes.success, true);
  assert.equal(forcedRes.result_number, 2);
  assert.equal(capturedForced, 2);

  for (let i = 0; i < 25; i += 1) await sock.tick();
  const state = sock.getState();
  assert.equal(state.phase, "RESULT");
  assert.equal(state.result, 2);
  assert.equal(state.result_outcome, "7lucky");
  assert.equal(state.dice_total, 7);
  sock.stop();
});
