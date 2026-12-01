"use strict";

const express = require("express");
const authenticate = require("../../middleware/authenticate");
const requireAdmin = require("../../middleware/requireAdmin");
const controller = require("./minesNew.controller");

const router = express.Router();

// 1. Core Gameplay APIs
router.post("/game/start", authenticate, controller.start);
router.post("/game/reveal", authenticate, controller.reveal);
router.post("/game/cashout", authenticate, controller.cashout);
router.get("/game/active", authenticate, controller.active);
router.get("/game/multipliers", authenticate, controller.multipliers);

// 2. Wallet APIs (Auth login already mounted via auth.routes.js at /api/auth/login)
router.get("/wallet/balance", authenticate, controller.walletBalance);
router.post("/wallet/add-funds", authenticate, controller.addFunds);

// 3. Leaderboard & Bet History APIs
router.get("/leaderboard", controller.leaderboard);
router.get("/game/history", authenticate, controller.history);

// 4. Admin Multiplier Config & Bets APIs (per mines_count)
router.get("/admin/mines/config", authenticate, requireAdmin, controller.adminGetConfig);
router.post("/admin/mines/config", authenticate, requireAdmin, controller.adminSetConfig);
router.delete("/admin/mines/config/:mines_count", authenticate, requireAdmin, controller.adminDeleteConfig);
router.get(["/admin/mines/bets", "/admin/mines/history"], authenticate, requireAdmin, controller.adminGetBets);

module.exports = router;
