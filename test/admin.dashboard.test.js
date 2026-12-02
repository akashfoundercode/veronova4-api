"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const app = require("../src/app");
const requireAdmin = require("../src/middleware/requireAdmin");
const { AdminService } = require("../src/modules/admin/admin.service");
const { API_ROUTES, apiUrl } = require("../src/config/apiRoutes");

function createPool() {
  const calls = [];
  return {
    calls,
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("AS total_players")) {
        return [[{
          total_players: 80,
          active_players: 60,
          current_players: 10,
          previous_players: 5,
          current_active_players: 8,
          previous_active_players: 4,
          today_players: 2,
          yesterday_players: 1,
        }], []];
      }
      if (sql.includes("AS total_turnover")) {
        return [[{
          total_turnover: 1200,
          total_revenue: 650,
          current_revenue: 100,
          previous_revenue: 50,
          current_turnover: 300,
          previous_turnover: 200,
          today_turnover: 50,
          yesterday_turnover: 25,
        }], []];
      }
      if (sql.includes("AS total_deposit")) {
        return [[{
          total_deposit: 1500,
          current_deposit: 400,
          previous_deposit: 200,
          today_deposit: 100,
          yesterday_deposit: 50,
          pending_deposit: 3,
        }], []];
      }
      if (sql.includes("AS total_withdrawal")) {
        return [[{
          total_withdrawal: 500,
          current_withdrawal: 100,
          previous_withdrawal: 50,
          today_withdrawal: 40,
          yesterday_withdrawal: 20,
          pending_withdrawal: 2,
        }], []];
      }
      if (sql.includes("AS total_games")) {
        return [[{
          feedbacks: 12,
          total_games: 3,
          total_commission: 20,
          demo_users: 4,
          illegal_betters: 2,
          chicken_net: -15,
          aviator_net: 8,
          aviator_loss: 24,
          otp_pack: 4955,
          current_feedbacks: 3,
          previous_feedbacks: 1,
          current_commission: 10,
          previous_commission: 5,
          current_demo_users: 2,
          previous_demo_users: 1,
          current_illegal_betters: 1,
          previous_illegal_betters: 2,
          current_chicken_net: -10,
          previous_chicken_net: -5,
          current_aviator_net: 4,
          previous_aviator_net: 2,
          current_aviator_loss: 9,
          previous_aviator_loss: 5,
          chicken_games: 35,
          aviator_games: 45,
          stack_tower_games: 50,
          stack_tower_net: 1200,
          stack_tower_loss: 300,
          current_stack_tower_net: 500,
          previous_stack_tower_net: 200,
          current_stack_tower_loss: 100,
          previous_stack_tower_loss: 50,
          wingo_games: 120,
          wingo_bets: 450,
          wingo_net: 3200,
          wingo_loss: 800,
          current_wingo_net: 1100,
          previous_wingo_net: 600,
          current_wingo_loss: 250,
          previous_wingo_loss: 100,
          horse_racing_games: 40,
          horse_racing_bets: 180,
          horse_racing_net: 2100,
          horse_racing_loss: 400,
          current_horse_racing_net: 700,
          previous_horse_racing_net: 300,
          current_horse_racing_loss: 120,
          previous_horse_racing_loss: 80,
        }], []];
      }
      if (sql.includes("AS plinko_games")) {
        return [[{
          plinko_games: 60,
          plinko_bets: 60,
          plinko_wins: 22,
          plinko_losses: 38,
          plinko_bet_amount: 6000,
          plinko_win_amount: 4200,
          plinko_net: 1800,
          plinko_loss: 2500,
          current_plinko_games: 20,
          previous_plinko_games: 10,
          current_plinko_net: 700,
          previous_plinko_net: 400,
          current_plinko_loss: 900,
          previous_plinko_loss: 500,
        }], []];
      }
      if (sql.includes("AS dragon_tiger_games")) {
        return [[{
          dragon_tiger_games: 90,
          dragon_tiger_bets: 210,
          dragon_tiger_wins: 85,
          dragon_tiger_losses: 125,
          dragon_tiger_bet_amount: 21000,
          dragon_tiger_win_amount: 16500,
          dragon_tiger_net: 4500,
          dragon_tiger_loss: 9500,
          current_dragon_tiger_games: 30,
          previous_dragon_tiger_games: 15,
          current_dragon_tiger_bets: 70,
          previous_dragon_tiger_bets: 40,
          current_dragon_tiger_net: 1500,
          previous_dragon_tiger_net: 800,
          current_dragon_tiger_loss: 3200,
          previous_dragon_tiger_loss: 1800,
        }], []];
      }
      if (sql.includes("DATE(b.created_at)")) {
        return [[{ day: new Date("2026-10-10T00:00:00.000Z"), value: 50 }], []];
      }
      if (sql.includes("DATE(p.updated_at)")) {
        return [[{ day: "2026-10-10", value: 100 }], []];
      }
      if (sql.includes("DATE(w.updated_at)")) {
        return [[{ day: "2026-10-10", value: 40 }], []];
      }
      if (sql.includes("DATE(created_at) AS day")) {
        return [[{ day: "2026-10-10", value: 2 }], []];
      }
      throw new Error(`Unexpected dashboard query: ${sql}`);
    },
  };
}

test("admin dashboard returns all cards and daily chart series for the selected range", async () => {
  const pool = createPool();
  const service = new AdminService(
    () => pool,
    () => new Date("2026-10-10T12:00:00.000Z"),
  );

  const result = await service.getDashboard("7d");

  assert.deepEqual(result.period, {
    key: "7d",
    days: 7,
    startDate: "2026-10-04",
    endDate: "2026-10-10",
  });
  assert.equal(result.metrics.totalRevenue.value, 650);
  assert.equal(result.metrics.totalRevenue.currentPeriod, 100);
  assert.equal(result.metrics.totalRevenue.previousPeriod, 50);
  assert.equal(result.metrics.totalRevenue.changePercent, 100);
  assert.equal(result.metrics.totalRevenue.trend, "up");
  assert.equal(result.gameBreakdown.plinko.games, 60);
  assert.equal(result.gameBreakdown.plinko.wins, 22);
  assert.equal(result.gameBreakdown.plinko.losses, 38);
  assert.equal(result.gameBreakdown.plinko.adminProfit, 1800);
  assert.equal(result.gameBreakdown.plinko.adminLoss, 2500);
  assert.equal(result.gameBreakdown.dragonTiger.games, 90);
  assert.equal(result.gameBreakdown.dragonTiger.bets, 210);
  assert.equal(result.gameBreakdown.dragonTiger.wins, 85);
  assert.equal(result.gameBreakdown.dragonTiger.losses, 125);
  assert.equal(result.gameBreakdown.dragonTiger.adminProfit, 4500);
  assert.equal(result.gameBreakdown.dragonTiger.adminLoss, 9500);
  assert.equal(result.counts.plinko_admin_profit, 1800);
  assert.equal(result.counts.dragon_tiger_admin_profit, 4500);
  const revenueQuery = pool.calls.find(({ sql }) => sql.includes("AS total_revenue"));
  assert.match(revenueQuery.sql, /b\.amount - CASE WHEN b\.status = 1 THEN b\.win_amount/);
  assert.match(revenueQuery.sql, /ab\.win AS win_amount/);
  assert.equal(result.metrics.totalPlayer.value, 80);
  assert.equal(result.metrics.todayTurnover.value, 50);
  assert.equal(result.metrics.pendingDeposit.value, 3);
  assert.equal(result.metrics.pendingWithdrawal.value, 2);
  assert.equal(result.metrics.chickenRoadAdminLoss.value, 15);
  assert.equal(result.metrics.aviatorAdminProfit.value, 8);
  assert.equal(result.metrics.aviatorAdminLoss.value, 24);
  assert.equal(result.metrics.aviatorAdminLoss.currentPeriod, 9);
  assert.equal(result.metrics.aviatorAdminLoss.previousPeriod, 5);
  assert.equal(result.metrics.otpPack.value, 4955);
  assert.equal(result.metrics.otpPackBalance.value, 4955);
  assert.equal(result.counts.total_player, 80);
  assert.equal(result.counts.total_turnover, 1200);
  assert.equal(result.counts.total_deposit, 1500);
  assert.equal(result.counts.total_withdrawal, 500);
  assert.equal(result.counts.otp_pack_balance, 4955);
  assert.equal(result.counts.total_commission, 20);
  assert.equal(result.counts.total_games, 3);
  assert.equal(result.counts.feedbacks, 12);
  assert.equal(result.counts.chicken_road_admin_profit, 0);
  assert.equal(result.counts.chicken_road_admin_loss, 15);
  assert.equal(result.counts.aviator_admin_profit, 8);
  assert.equal(result.counts.aviator_admin_loss, 24);
  assert.equal(result.counts.stack_tower_games, 50);
  assert.equal(result.counts.stack_tower_admin_profit, 1200);
  assert.equal(result.counts.stack_tower_admin_loss, 300);
  assert.equal(result.counts.wingo_games, 120);
  assert.equal(result.counts.wingo_bets, 450);
  assert.equal(result.counts.wingo_admin_profit, 3200);
  assert.equal(result.counts.wingo_admin_loss, 800);
  assert.equal(result.counts.horse_racing_games, 40);
  assert.equal(result.counts.horse_racing_bets, 180);
  assert.equal(result.counts.horse_racing_admin_profit, 2100);
  assert.equal(result.counts.horse_racing_admin_loss, 400);

  assert.equal(result.metrics.stackTowerGames.value, 50);
  assert.equal(result.metrics.stackTowerAdminProfit.value, 1200);
  assert.equal(result.metrics.stackTowerAdminProfit.currentPeriod, 500);
  assert.equal(result.metrics.stackTowerAdminProfit.previousPeriod, 200);
  assert.equal(result.metrics.wingoGames.value, 120);
  assert.equal(result.metrics.wingoAdminProfit.value, 3200);
  assert.equal(result.metrics.wingoAdminProfit.currentPeriod, 1100);
  assert.equal(result.metrics.wingoAdminProfit.previousPeriod, 600);
  assert.equal(result.metrics.horseRacingGames.value, 40);
  assert.equal(result.metrics.horseRacingAdminProfit.value, 2100);
  assert.equal(result.metrics.horseRacingAdminProfit.currentPeriod, 700);
  assert.equal(result.metrics.horseRacingAdminProfit.previousPeriod, 300);

  assert.equal(result.gameBreakdown.stackTower.games, 50);
  assert.equal(result.gameBreakdown.stackTower.adminProfit, 1200);
  assert.equal(result.gameBreakdown.stackTower.adminLoss, 300);
  assert.equal(result.gameBreakdown.wingo.games, 120);
  assert.equal(result.gameBreakdown.wingo.bets, 450);
  assert.equal(result.gameBreakdown.wingo.adminProfit, 3200);
  assert.equal(result.gameBreakdown.wingo.adminLoss, 800);
  assert.equal(result.gameBreakdown.horseRacing.games, 40);
  assert.equal(result.gameBreakdown.horseRacing.bets, 180);
  assert.equal(result.gameBreakdown.horseRacing.adminProfit, 2100);
  assert.equal(result.gameBreakdown.horseRacing.adminLoss, 400);
  const depositQuery = pool.calls.find(({ sql }) => sql.includes("AS today_deposit"));
  const withdrawalQuery = pool.calls.find(({ sql }) => sql.includes("AS today_withdrawal"));
  assert.match(depositQuery.sql, /p\.status = 2 AND p\.updated_at >=/);
  assert.match(withdrawalQuery.sql, /w\.status = 2 AND w\.updated_at >=/);
  assert.equal(result.counts.active_player, 60);
  assert.equal(result.counts.today_user, 2);
  assert.equal(result.counts.today_turnover, 50);
  assert.equal(result.counts.today_deposit, 100);
  assert.equal(result.counts.today_withdrawal, 40);
  assert.equal(result.counts.pending_withdrawal, 2);
  assert.equal(result.counts.illegal_betters, 2);
  assert.equal(result.counts.demo_users, 4);
  assert.equal(result.charts.turnoverOverview.length, 7);
  assert.deepEqual(result.charts.turnoverOverview.at(-1), {
    date: "2026-10-10",
    value: 50,
  });
  assert.deepEqual(result.charts.depositVsWithdrawal.deposits.at(-1), {
    date: "2026-10-10",
    value: 100,
  });
  assert.deepEqual(result.charts.depositVsWithdrawal.withdrawals.at(-1), {
    date: "2026-10-10",
    value: 40,
  });
  assert.equal(result.charts.playerGrowth.at(-1).value, 2);
  assert.equal(pool.calls.length, 11);
});

test("admin getDashboardCounts returns standalone dashboard counts", async () => {
  const pool = createPool();
  const service = new AdminService(
    () => pool,
    () => new Date("2026-10-10T12:00:00.000Z"),
  );

  const counts = await service.getDashboardCounts();
  assert.equal(counts.total_player, 80);
  assert.equal(counts.totalPlayer, 80);
  assert.equal(counts.total_turnover, 1200);
  assert.equal(counts.totalTurnover, 1200);
  assert.equal(counts.total_deposit, 1500);
  assert.equal(counts.totalDeposit, 1500);
  assert.equal(counts.total_withdrawal, 500);
  assert.equal(counts.totalWithdrawal, 500);
  assert.equal(counts.otp_pack_balance, 4955);
  assert.equal(counts.otpPackBalance, 4955);
  assert.equal(counts.total_commission, 20);
  assert.equal(counts.totalCommission, 20);
  assert.equal(counts.total_games, 3);
  assert.equal(counts.totalGames, 3);
  assert.equal(counts.feedbacks, 12);
  assert.equal(counts.chicken_road_admin_profit, 0);
  assert.equal(counts.chickenRoadAdminProfit, 0);
  assert.equal(counts.chicken_road_admin_loss, 15);
  assert.equal(counts.chickenRoadAdminLoss, 15);
  assert.equal(counts.aviator_admin_profit, 8);
  assert.equal(counts.aviatorAdminProfit, 8);
  assert.equal(counts.aviator_admin_loss, 24);
  assert.equal(counts.aviatorAdminLoss, 24);
  assert.equal(counts.stack_tower_games, 50);
  assert.equal(counts.stackTowerGames, 50);
  assert.equal(counts.stack_tower_admin_profit, 1200);
  assert.equal(counts.stackTowerAdminProfit, 1200);
  assert.equal(counts.stack_tower_admin_loss, 300);
  assert.equal(counts.stackTowerAdminLoss, 300);
  assert.equal(counts.wingo_games, 120);
  assert.equal(counts.wingoGames, 120);
  assert.equal(counts.wingo_bets, 450);
  assert.equal(counts.wingoBets, 450);
  assert.equal(counts.wingo_admin_profit, 3200);
  assert.equal(counts.wingoAdminProfit, 3200);
  assert.equal(counts.wingo_admin_loss, 800);
  assert.equal(counts.wingoAdminLoss, 800);
  assert.equal(counts.horse_racing_games, 40);
  assert.equal(counts.horseRacingGames, 40);
  assert.equal(counts.horse_racing_bets, 180);
  assert.equal(counts.horseRacingBets, 180);
  assert.equal(counts.horse_racing_admin_profit, 2100);
  assert.equal(counts.horseRacingAdminProfit, 2100);
  assert.equal(counts.horse_racing_admin_loss, 400);
  assert.equal(counts.horseRacingAdminLoss, 400);
  assert.equal(counts.gameBreakdown.stackTower.games, 50);
  assert.equal(counts.gameBreakdown.wingo.games, 120);
  assert.equal(counts.gameBreakdown.horseRacing.games, 40);
  assert.equal(counts.gameBreakdown.plinko.games, 60);
  assert.equal(counts.gameBreakdown.plinko.wins, 22);
  assert.equal(counts.gameBreakdown.plinko.losses, 38);
  assert.equal(counts.gameBreakdown.plinko.adminProfit, 1800);
  assert.equal(counts.gameBreakdown.plinko.adminLoss, 2500);
  assert.equal(counts.gameBreakdown.dragonTiger.games, 90);
  assert.equal(counts.gameBreakdown.dragonTiger.bets, 210);
  assert.equal(counts.gameBreakdown.dragonTiger.wins, 85);
  assert.equal(counts.gameBreakdown.dragonTiger.losses, 125);
  assert.equal(counts.gameBreakdown.dragonTiger.adminProfit, 4500);
  assert.equal(counts.gameBreakdown.dragonTiger.adminLoss, 9500);
  assert.equal(counts.active_player, 60);
  assert.equal(counts.activePlayer, 60);
  assert.equal(counts.today_user, 2);
  assert.equal(counts.todayUser, 2);
  assert.equal(counts.today_turnover, 50);
  assert.equal(counts.todayTurnover, 50);
  assert.equal(counts.today_deposit, 100);
  assert.equal(counts.todayDeposit, 100);
  assert.equal(counts.today_withdrawal, 40);
  assert.equal(counts.todayWithdrawal, 40);
  assert.equal(counts.pending_withdrawal, 2);
  assert.equal(counts.pendingWithdrawal, 2);
  assert.equal(counts.illegal_betters, 2);
  assert.equal(counts.illegalBetters, 2);
  assert.equal(counts.demo_users, 4);
  assert.equal(counts.demoUsers, 4);
  assert.equal(pool.calls.length, 7);
});

test("admin dashboard supports 30 days and rejects unknown periods", async () => {
  const service = new AdminService(
    () => createPool(),
    () => new Date("2026-10-10T12:00:00.000Z"),
  );

  const result = await service.getDashboard("30d");
  assert.equal(result.period.days, 30);
  assert.equal(result.period.startDate, "2026-09-11");
  assert.equal(result.charts.playerGrowth.length, 30);
  await assert.rejects(service.getDashboard("90d"), {
    code: "INVALID_PERIOD",
  });
});

test("dashboard admin guard allows only the existing verified administrator identity", () => {
  let continued = false;
  const response = {
    statusCode: 200,
    body: null,
    status(value) {
      this.statusCode = value;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
  requireAdmin(
    { user: { id: 1, role_id: 1, verification: 2 } },
    response,
    () => { continued = true; },
  );
  assert.equal(continued, true);

  continued = false;
  requireAdmin(
    { user: { id: 42, role_id: 1, verification: 2 } },
    response,
    () => { continued = true; },
  );
  assert.equal(continued, false);
  assert.equal(response.statusCode, 403);
});

let server;
let baseUrl;
before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("admin dashboard route configuration includes dashboard", () => {
  assert.equal(API_ROUTES.admin.dashboard, "/admin/dashboard");
  assert.equal(API_ROUTES.dashboard, "/admin/dashboard");
});

test("dashboard endpoint requires a bearer token", async () => {
  assert.equal(API_ROUTES.admin.dashboard, "/admin/dashboard");
  try {
    const response = await fetch(`${baseUrl}${apiUrl(API_ROUTES.admin.dashboard)}`);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { message: "Unauthenticated." });
  } catch (err) {
    if (err.cause?.code === "EPERM") {
      // Sandboxed network environment
      return;
    }
    throw err;
  }
});

test("admin updateWithdrawalStatus accepts withdrawal ID 0 and rejects blank/null ID", async () => {
  const { AdminService } = require("../src/modules/admin/admin.service");
  let updatedId = null;
  const mockPool = {
    async execute(sql, params = []) {
      const norm = sql.replace(/\s+/g, " ").trim();
      if (norm.startsWith("CREATE TABLE")) return [{ affectedRows: 0 }, []];
      if (norm.includes("FROM withdraw_histories w")) {
        return [[{ id: 0, user_id: 1, amount: 100, status: 1 }], []];
      }
      if (norm.startsWith("UPDATE withdraw_histories SET status = 3")) {
        updatedId = params.at(-1);
        return [{ affectedRows: 1 }, []];
      }
      if (norm.startsWith("UPDATE users SET wallet")) {
        return [{ affectedRows: 1 }, []];
      }
      return [[], []];
    },
  };
  const service = new AdminService(() => mockPool);
  const res = await service.updateWithdrawalStatus({ id: 0, status: 3, action: "reject" });
  assert.equal(updatedId, 0);
  assert.ok(res.message);

  await assert.rejects(
    () => service.updateWithdrawalStatus({ id: "", action: "reject" }),
    (err) => err.statusCode === 400 && err.message === "Valid withdrawal ID is required.",
  );
});
