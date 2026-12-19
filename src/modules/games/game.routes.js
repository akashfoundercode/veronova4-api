"use strict";

const express = require("express");
const { API_ROUTES } = require("../../config/apiRoutes");
const authenticate = require("../../middleware/authenticate");
const controller = require("./game.controller");
const dragonTigerController = require("../dragonTiger/dragonTiger.controller");
const andarBaharController = require("../andarBahar/andarBahar.controller");
const sevenUpDownController = require("../sevenUpDown/sevenUpDown.controller");

const router = express.Router();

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
