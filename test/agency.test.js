process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../src/app");
const agencyService = require("../src/modules/agency/agency.service");

function testRoute(method, url, headers = {}, body = null) {
  return new Promise((resolve) => {
    let statusCode = 200;
    let resBody = null;
    const req = {
      method,
      url,
      headers: { host: "localhost:3010", ...headers },
      body: body || {},
      query: method === "GET" && url.includes("?")
        ? Object.fromEntries(new URLSearchParams(url.split("?")[1]))
        : {},
    };
    const res = {
      statusCode: 200,
      setHeader() {},
      getHeader() {},
      status(code) {
        statusCode = code;
        return this;
      },
      json(data) {
        resBody = data;
        resolve({ statusCode, body: resBody });
      },
      send(data) {
        resBody = data;
        resolve({ statusCode, body: resBody });
      },
      end() {
        resolve({ statusCode, body: resBody });
      },
    };
    app.handle(req, res, (err) => {
      if (err) resolve({ statusCode: 500, body: { error: err.message } });
      else resolve({ statusCode: 404, body: null });
    });
  });
}

test("Agency Promotion Data - Exact URL: GET /api/agency-promotion-data-13", async () => {
  const res = await testRoute("GET", "/api/agency-promotion-data-13");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.status, 200);

  // Statistics properties
  assert.ok("yesterday_total_commission" in res.body);
  assert.ok("register" in res.body);
  assert.ok("deposit_number" in res.body);
  assert.ok("deposit_amount" in res.body);
  assert.ok("first_deposit" in res.body);
  assert.ok("subordinates_register" in res.body);
  assert.ok("subordinates_deposit_number" in res.body);
  assert.ok("subordinates_deposit_amount" in res.body);
  assert.ok("subordinates_first_deposit" in res.body);
  assert.ok("direct_subordinate" in res.body);
  assert.ok("total_commission" in res.body);
  assert.ok("team_subordinate" in res.body);

  // Invite Link properties
  assert.ok(res.body.referral_code, "referral_code must be present");
  assert.ok(res.body.referral_code_url, "referral_code_url must be present");
  assert.ok(res.body.invitation_link, "invitation_link must be present");
  assert.ok(res.body.invite_link, "invite_link must be present");
  assert.ok(res.body.invite_link.includes(res.body.referral_code), "invite_link must contain referral_code");
  assert.ok(res.body.invite_link.startsWith("https://veronova.co.in/veronova4/register/"), "invite_link must use configured baseUrl");

  // Also verify nested data for axios/vanilla unpack compatibility
  assert.equal(res.body.data.referral_code, res.body.referral_code);
  assert.equal(res.body.data.invite_link, res.body.invite_link);
});

test("Agency Promotion Data - URL Aliases & Variations", async () => {
  // Alias 1: root route /agency-promotion-data-13
  const res1 = await testRoute("GET", "/agency-promotion-data-13");
  assert.equal(res1.statusCode, 200);
  assert.ok(res1.body.invite_link);

  // Alias 2: /api/agency-promotion-data/13
  const res2 = await testRoute("GET", "/api/agency-promotion-data/13");
  assert.equal(res2.statusCode, 200);
  assert.ok(res2.body.invite_link);

  // Alias 3: /api/agency-promotion-data?id=13
  const res3 = await testRoute("GET", "/api/agency-promotion-data?id=13");
  assert.equal(res3.statusCode, 200);
  assert.ok(res3.body.invite_link);
});

test("Agency Promotion - GET /api/tier", async () => {
  const res = await testRoute("GET", "/api/tier");
  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.body.data));
  assert.ok(res.body.data.length >= 1);
  assert.equal(res.body.data[0].name, "level 1");
});

test("Agency Promotion - GET /api/new-subordinate", async () => {
  const res = await testRoute("GET", "/api/new-subordinate?id=13&type=1");
  assert.ok([200, 400].includes(res.statusCode));
});

test("Agency Promotion - GET /api/subordinate-data", async () => {
  const res = await testRoute("GET", "/api/subordinate-data?id=13");
  assert.equal(res.statusCode, 200);
  assert.ok("bet_amount" in res.body.data);
  assert.ok("payin_amount" in res.body.data);
  assert.ok("subordinates_data" in res.body.data);
});

test("Agency Promotion - GET /api/turnovers", async () => {
  const res = await testRoute("GET", "/api/turnovers");
  assert.ok([200, 400].includes(res.statusCode));
});

test("Agency Promotion - GET /api/invitation_bonus_list", async () => {
  const res = await testRoute("GET", "/api/invitation_bonus_list?userid=13");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.message, "invitation_bonus_list");
  assert.ok(Array.isArray(res.body.data));
  assert.ok(res.body.data.length >= 1);
  assert.ok("bonus_id" in res.body.data[0]);
  assert.ok("claim_amount" in res.body.data[0]);
});

test("Agency Promotion - POST /api/invitation_bonus_claim", async () => {
  const res = await testRoute("POST", "/api/invitation_bonus_claim", {}, {
    userid: 13,
    invite_id: 1,
    amount: 55,
  });
  assert.ok([200, 400].includes(res.statusCode));
});

test("MLM PublicApi - level_getuserbyrefid, commission_details, subordinate_userlist, commission_distribution", async () => {
  const insertedHistory = [];
  const updatedUsers = [];
  const mockPool = {
    async execute(sql, params = []) {
      const norm = sql.replace(/\s+/g, " ").trim();
      if (norm.startsWith("SELECT referral_code FROM users WHERE id = ?")) {
        return [[{ referral_code: "REF10" }], []];
      }
      if (norm.includes("FROM users WHERE first_recharge != 0")) {
        return [[
          { id: 10, today_turnover: 0, referral_user_id: 1, u_id: "U10", first_recharge: 100, turnover: 0 },
          { id: 11, today_turnover: 1000, referral_user_id: 10, u_id: "U11", first_recharge: 200, turnover: 500 },
          { id: 12, today_turnover: 500, referral_user_id: 11, u_id: "U12", first_recharge: 100, turnover: 200 },
        ], []];
      }
      if (norm.includes("FROM users") && norm.includes("yesterday_total_commission")) {
        return [[
          {
            id: 11, username: "sub1", u_id: "U11", referral_user_id: 10,
            today_turnover: 1000, turnover: 500, totalbet: 1500,
            first_recharge: 200, deposit_balance: 300, total_payin: 300, no_of_payin: 1,
            yesterday_payin: 100, yesterday_register: 1, yesterday_no_of_payin: 1, yesterday_first_deposit: 1,
          },
          {
            id: 12, username: "sub2", u_id: "U12", referral_user_id: 11,
            today_turnover: 500, turnover: 200, totalbet: 700,
            first_recharge: 100, deposit_balance: 100, total_payin: 100, no_of_payin: 1,
            yesterday_payin: 50, yesterday_register: 1, yesterday_no_of_payin: 1, yesterday_first_deposit: 0,
          },
        ], []];
      }
      if (norm.includes("FROM mlm_levels")) {
        return [[
          { id: 1, name: "Tier 1", count: 1, commission: 0.6, status: 1 },
          { id: 2, name: "Tier 2", count: 2, commission: 0.18, status: 1 },
        ], []];
      }
      if (norm.includes("FROM wallet_history")) {
        return [[
          { amount: 6.9, description: "1500", description_2: "2", created_at: "2026-12-01 00:00:00", updated_at: "2026-12-01 00:00:00" },
        ], []];
      }
      if (norm.includes("SELECT u_id AS user_name, mobile")) {
        return [[{ user_name: "U11", mobile: "9999999999", datetime: "2026-12-02 09:00:00" }], []];
      }
      if (norm.startsWith("INSERT INTO wallet_history")) {
        insertedHistory.push(params);
        return [{ affectedRows: 1 }, []];
      }
      if (norm.startsWith("UPDATE users SET turnover")) {
        updatedUsers.push(params);
        return [{ affectedRows: 1 }, []];
      }
      return [[], []];
    },
  };

  // 1. level_getuserbyrefid
  const lvl = await agencyService.getLevelUsersByRefId(10, mockPool);
  assert.equal(lvl.user_id, 10);
  assert.equal(lvl.user_refer_code, "REF10");
  assert.equal(lvl.totaluser, "2");
  assert.equal(lvl.totalcommission, "6.90");
  assert.equal(lvl.userdata["Tier 1"].length, 1);
  assert.equal(lvl.userdata["Tier 2"].length, 1);
  assert.equal(lvl.levelwisecommission.at(-1).name, "all");

  // 2. commission_details
  const det = await agencyService.getCommissionDetails({ userid: 10, subtypeid: 23, date: "2026-12-01" }, mockPool);
  assert.equal(det.status, 200);
  assert.equal(det.message, "commission_details");
  assert.equal(det.data[0].commission_payout, 6.9);

  // 3. subordinate_userlist
  const subs = await agencyService.getSubordinateUserList({ id: 10, type: 1 }, mockPool);
  assert.equal(subs.status, 200);
  assert.equal(subs.data[0].user_name, "U11");

  // 4. commission_distribution
  const dist = await agencyService.distributeCommissions(mockPool);
  assert.equal(dist.status, 200);
  assert.equal(dist.distributedCount, 2);
  assert.equal(dist.totalCommission, 9.9);
  assert.equal(insertedHistory.length, 2);
  assert.equal(updatedUsers.length, 3);

  // 5. Route wiring check
  const routeRes = await testRoute("GET", "/api/level_getuserbyrefid");
  assert.equal(routeRes.statusCode, 400);
  assert.equal(routeRes.body.message, "The id field is required.");

  const routeRes2 = await testRoute("GET", "/api/commission_details");
  assert.equal(routeRes2.statusCode, 400);

  const routeRes3 = await testRoute("GET", "/api/subordinate_userlist");
  assert.equal(routeRes3.statusCode, 400);

  // 6. Empty commission_details & subordinate_userlist return 200 with data: []
  const emptyPool = { async execute() { return [[], []]; } };
  const emptyDet = await agencyService.getCommissionDetails({ userid: 1, subtypeid: 23, date: "2026-12-02" }, emptyPool);
  assert.equal(emptyDet.status, 200);
  assert.deepEqual(emptyDet.data, []);

  const emptySubs = await agencyService.getSubordinateUserList({ id: 1, type: 1 }, emptyPool);
  assert.equal(emptySubs.status, 200);
  assert.deepEqual(emptySubs.data, []);
});


