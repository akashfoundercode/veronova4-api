"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PaymentService } = require("../src/modules/payment/payment.service");

function makeMockPool(options = {}) {
  const { betTotal = 35000, hasHistory = true } = options;
  const queries = [];
  const pool = {
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("SELECT COUNT(*) AS cnt FROM vip_levels")) {
        return [[{ cnt: 3 }], []];
      }
      if (sql.includes("SELECT created_at FROM users")) {
        return [[{ created_at: "2026-10-01T00:00:00.000Z" }], []];
      }
      if (sql.includes("SUM(amount)")) {
        return [[{ total_bet: betTotal }], []];
      }
      if (sql.includes("FROM vip_levels v")) {
        return [
          [
            {
              id: 1,
              name: "VIP 1",
              betting_range: "3000",
              level_up_rewards: 60,
              monthly_rewards: 30,
              rebate_rate: 0.05,
              safe_income: 0.1,
              claim_status: 1,
              level_up_status: 1,
              monthly_rewards_status: 0,
              rebate_rate_status: 0,
              created_at: new Date("2026-10-01T00:00:00Z"),
              updated_at: new Date("2026-10-01T00:00:00Z"),
            },
            {
              id: 2,
              name: "VIP 2",
              betting_range: "30000",
              level_up_rewards: 180,
              monthly_rewards: 90,
              rebate_rate: 0.05,
              safe_income: 0.1,
              claim_status: 1,
              level_up_status: 1,
              monthly_rewards_status: 0,
              rebate_rate_status: 0,
              created_at: new Date("2026-10-01T00:00:00Z"),
              updated_at: new Date("2026-10-01T00:00:00Z"),
            },
            {
              id: 3,
              name: "VIP 3",
              betting_range: "400000",
              level_up_rewards: 690,
              monthly_rewards: 290,
              rebate_rate: 0.1,
              safe_income: 0.1,
              claim_status: 0,
              level_up_status: null,
              monthly_rewards_status: null,
              rebate_rate_status: null,
              created_at: new Date("2026-10-01T00:00:00Z"),
              updated_at: new Date("2026-10-01T00:00:00Z"),
            },
          ],
          [],
        ];
      }
      if (sql.includes("FROM vip_levels_claim") && sql.includes("ORDER BY id DESC")) {
        if (!hasHistory) return [[], []];
        return [
          [
            {
              exp: 35000,
              created_at: new Date("2026-12-01T10:00:00Z"),
              vip_levels_id: 2,
              level_up_status: 1,
              monthly_rewards_status: 0,
              status: 1,
            },
          ],
          [],
        ];
      }
      if (sql.includes("SELECT * FROM vip_levels_claim")) {
        return [[{ userid: 29, vip_levels_id: 2, level_up_status: 1, monthly_rewards_status: 1 }], []];
      }
      return [[], []];
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async execute(sql, params) {
          queries.push({ sql, params });
          return [[], []];
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  return { pool, queries };
}

test("PaymentService.getVipLevels returns current VIP level and level list matching VipController", async () => {
  const { pool } = makeMockPool({ betTotal: 35000 });
  const service = new PaymentService();
  const result = await service.getVipLevels(29, pool);
  assert.equal(result.status, 200);
  assert.equal(result.message, "Vip Lavel List");
  assert.equal(result.vip_level, 2);
  assert.equal(result.current_vip_level, 2);
  assert.equal(result.current_vip_name, "VIP 2");
  assert.equal(result.bet_amount, 35000);
  assert.equal(result.data.length, 3);
  assert.equal(result.data[0].is_unlocked, true);
  assert.equal(result.data[0].is_current, false);
  assert.equal(result.data[1].is_unlocked, true);
  assert.equal(result.data[1].is_current, true);
  assert.equal(result.data[2].is_unlocked, false);
  assert.equal(result.data[2].is_current, false);
});

test("PaymentService.getVipLevelHistory returns Data found when rows exist and No Data found when empty", async () => {
  const service = new PaymentService();
  const okRes = await service.getVipLevelHistory({ userid: 29 }, makeMockPool({ hasHistory: true }).pool);
  assert.equal(okRes.status, 200);
  assert.equal(okRes.message, "Data found");
  assert.equal(okRes.data.length, 1);

  const emptyRes = await service.getVipLevelHistory({ userid: 29 }, makeMockPool({ hasHistory: false }).pool);
  assert.equal(emptyRes.status, 400);
  assert.equal(emptyRes.message, "No Data found");
  assert.deepEqual(emptyRes.data, []);
});

test("PaymentService.receiveVipMoney credits user wallet and marks reward claimed", async () => {
  const { pool, queries } = makeMockPool();
  const service = new PaymentService();
  const res = await service.receiveVipMoney({ userid: 29, levelId: 2, levelUpRewards: 180 }, pool);
  assert.equal(res.status, 200);
  assert.equal(res.message, "Added Successfully");
  assert.ok(queries.some((q) => q.sql.includes("UPDATE users SET wallet = wallet + ?")));
  assert.ok(queries.some((q) => q.sql.includes("UPDATE vip_levels_claim SET level_up_status = 2")));
});
