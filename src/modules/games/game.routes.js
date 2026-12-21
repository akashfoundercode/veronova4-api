"use strict";

const express = require("express");
const { API_ROUTES } = require("../../config/apiRoutes");
const { getPool } = require("../../config/database");
const authenticate = require("../../middleware/authenticate");
const controller = require("./game.controller");
const dragonTigerController = require("../dragonTiger/dragonTiger.controller");
const andarBaharController = require("../andarBahar/andarBahar.controller");
const sevenUpDownController = require("../sevenUpDown/sevenUpDown.controller");

const router = express.Router();

const DEFAULT_GAME_CATEGORIES = [
  { id: 1, name: "Lottery", slug: "lottery", status: 1, games: ["Wingo", "TRX", "Keno"] },
  { id: 2, name: "Crash", slug: "crash", status: 1, games: ["Aviator", "Chicken Road"] },
  { id: 3, name: "Casino", slug: "casino", status: 1, games: ["Dragon Tiger", "Andar Bahar", "7 Up Down", "Jhandi Munda"] },
  { id: 4, name: "Mini Games", slug: "mini-games", status: 1, games: ["Plinko", "Mines", "Horse Race", "Jackpot"] },
];

router.get(["/game-categories", "/game_categories"], async (_req, res) => {
  try {
    const [rows] = await getPool().execute(
      "SELECT id, name, winning_percentage, status FROM game_settings WHERE status = 1 ORDER BY id ASC",
    );
    return res.status(200).json({
      status: 200,
      success: true,
      message: "Game categories fetched successfully",
      data: DEFAULT_GAME_CATEGORIES,
      games: rows,
    });
  } catch {
    return res.status(200).json({
      status: 200,
      success: true,
      message: "Game categories fetched successfully",
      data: DEFAULT_GAME_CATEGORIES,
      games: [],
    });
  }
});

router.post(API_ROUTES.games.bet, (req, res, next) => {
  return authenticate(req, res, next);
}, controller.bet);
router.post(API_ROUTES.games.betHistory, authenticate.optional, controller.betHistory);
router.get(API_ROUTES.games.betHistory, authenticate.optional, controller.betHistory);
router.post(API_ROUTES.dragonTiger.batchBet, (req, res, next) => {
  return authenticate(req, res, next);
}, (req, res, next) => {
  if (Number(req.body?.game_id) === 13) {
    return andarBaharController.placeBatchBet(req, res, next);
  }
  if (Number(req.body?.game_id) === 15) {
    return sevenUpDownController.placeBatchBet(req, res, next);
  }
  return dragonTigerController.placeBatchBet(req, res, next);
});

module.exports = router;
