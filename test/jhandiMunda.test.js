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
  LIVE_BETS_EVENT,
  FORCE_WINNER_EVENT,
  FORCE_WINNER_UPDATED_EVENT,
  PLACE_BETS_SEC,
  BETS_CLOSED_SEC,
  ANIMATION_SEC,
  WAIT_SEC,
  CYCLE_SEC,
  createJhandiMundaSocket,
} = require("../src/modules/jhandiMunda/jhandiMunda.socket");

test("rollSixDice returns 3 dice (1..6), symbol counts, and winning_symbols with matches >= 2", () => {
  const rolled = rollSixDice();
  assert.equal(rolled.dice.length, 3);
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

test("JhandiMundaSocket accepts exactly 3 forced dice shapes and can clear the force", () => {
  const fakeIo = {
    on() {},
    of() { return { on() {} }; },
    to() {
      return { emit() {} };
    },
  };
  const sock = createJhandiMundaSocket(fakeIo, { autoStart: false });

  const result = sock.setForcedWinner({ shapes: ["spade", "heart", "flag"] });
  assert.equal(result.success, true);
  assert.deepEqual(result.forced_numbers, [1, 4, 6]);
  assert.equal(result.winner, null);
  assert.deepEqual(sock.getState().forced_dice, [1, 4, 6]);

  const invalid = sock.setForcedWinner({ shapes: ["spade"] });
  assert.equal(invalid.success, false);

  const cleared = sock.clearForcedWinner();
  assert.equal(cleared.success, true);
  assert.equal(sock.getState().forced_winner, null);
  sock.stop();
});

test("JhandiMundaSocket broadcasts the live bet pool on its dedicated event", async () => {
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
  const sock = createJhandiMundaSocket(fakeIo, {
    autoStart: false,
    service: {
      async getBetPool(gamesNo) {
        return {
          games_no: gamesNo,
          total_amount: 125,
          total_bets: 2,
          shapes: { heart: { number: 4, symbol: "heart", amount: 125, bet_count: 2 } },
        };
      },
    },
  });

  await sock.refreshBetPool();

  const liveEvent = emitted.find((entry) => entry.event === LIVE_BETS_EVENT);
  assert.ok(liveEvent);
  assert.equal(liveEvent.room, "jhandi_munda");
  assert.equal(liveEvent.payload.bet_pool.total_amount, 125);
  assert.equal(liveEvent.payload.bet_pool.shapes.heart.bet_count, 2);
  sock.stop();
});

test("JhandiMunda force socket event requires admin token and returns the forced winner", async () => {
  const namespaceHandlers = {};
  const socketHandlers = {};
  const socketEvents = [];
  let settleOptions;
  const namespace = {
    on(event, handler) {
      namespaceHandlers[event] = handler;
    },
  };
  const fakeIo = {
    on() {},
    of() { return namespace; },
    to() { return { emit() {} }; },
  };
  const socket = {
    id: "admin-socket",
    handshake: { auth: { token: `23|${"a".repeat(80)}` } },
    on(event, handler) {
      socketHandlers[event] = handler;
    },
    emit(event, payload) {
      socketEvents.push({ event, payload });
    },
    join() {},
  };
  const sock = createJhandiMundaSocket(fakeIo, {
    autoStart: true,
    service: {
      async settleRound(options) {
        settleOptions = options;
        const rolled = rollSixDice(options.forcedSymbol);
        return { ...rolled };
      },
    },
    authService: {
      async getUserForToken() {
        return { id: 1, role_id: 1, verification: 2 };
      },
    },
  });
  namespaceHandlers.connection(socket);

  let acknowledgement;
  await socketHandlers[FORCE_WINNER_EVENT](
    { shapes: ["heart", "heart", "spade"] },
    (response) => { acknowledgement = response; },
  );

  assert.equal(acknowledgement.success, true);
  assert.equal(acknowledgement.winner, "heart");
  assert.deepEqual(acknowledgement.dice, [4, 4, 1]);
  assert.ok(socketEvents.some((event) =>
    event.event === FORCE_WINNER_UPDATED_EVENT && event.payload.winner === "heart"));
  assert.equal(sock.getState().forced_winning_symbol, "heart");
  for (let second = 0; second < 14; second += 1) await sock.tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(settleOptions.forcedSymbol, [4, 4, 1]);
  sock.stop();
});

test("JhandiMundaSocket runs a 29s cycle with a 5s BETS_CLOSED phase", async () => {
  assert.equal(PLACE_BETS_SEC, 15);
  assert.equal(BETS_CLOSED_SEC, 5);
  assert.equal(ANIMATION_SEC, 7);
  assert.equal(WAIT_SEC, 2);
  assert.equal(CYCLE_SEC, 29);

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
        dice: [4, 4, 1],
        counts: { 1: 1, 2: 1, 3: 0, 4: 2, 5: 1, 6: 1 },
        winning_symbols: [{ number: 4, symbol: "heart", matches: 2, multiplier: 2 }],
      };
    },
  };

  const sock = createJhandiMundaSocket(fakeIo, { service: fakeService, autoStart: false });
  assert.equal(sock.getState().phase, "PLACE_BETS");
  assert.equal(sock.getState().timeRemainingSec, 15);

  for (let i = 0; i < 15; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "BETS_CLOSED");
  assert.equal(sock.getState().timeRemainingSec, BETS_CLOSED_SEC);
  assert.equal(sock.getState().durations.betsClosed, BETS_CLOSED_SEC);

  for (let i = 0; i < BETS_CLOSED_SEC; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "ANIMATION");
  assert.equal(sock.getState().timeRemainingSec, 7);
  assert.deepEqual(sock.getState().dice, [4, 4, 1]);

  for (let i = 0; i < 7; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "RESULT_WAIT");
  assert.equal(sock.getState().timeRemainingSec, 2);

  for (let i = 0; i < 2; i += 1) await sock.tick();
  assert.equal(sock.getState().phase, "PLACE_BETS");
  assert.equal(sock.getState().timeRemainingSec, 15);

  assert.ok(emitted.every((e) => [EVENT_NAME, LIVE_BETS_EVENT].includes(e.event)));
  assert.ok(emitted.some((e) => e.event === LIVE_BETS_EVENT));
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

test("JhandiMundaService recent results include all dice names and the winning multiplier", async () => {
  const svc = new JhandiMundaService(() => ({
    async execute() {
      return [[{
        id: 8,
        games_no: "3002",
        dice_json: "[4,4,1]",
        counts_json: "{\"1\":1,\"2\":0,\"3\":0,\"4\":2,\"5\":0,\"6\":0}",
        winning_symbols: "[{\"number\":4,\"symbol\":\"heart\",\"matches\":2,\"multiplier\":2}]",
      }], []];
    },
  }));

  const results = await svc.getResults();
  const [result] = results.data;
  assert.deepEqual(result.dice, [4, 4, 1]);
  assert.deepEqual(result.dice_details, [
    { number: 4, name: "heart" },
    { number: 4, name: "heart" },
    { number: 1, name: "spade" },
  ]);
  assert.equal(result.winning_symbol_name, "heart");
  assert.equal(result.multiplier, 2);
  assert.equal(result.multiplier_text, "2x");
});
