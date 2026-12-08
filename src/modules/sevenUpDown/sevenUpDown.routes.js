"use strict";

const express = require("express");
const authenticate = require("../../middleware/authenticate");
const controller = require("./sevenUpDown.controller");

const router = express.Router();

router.get("/seven_up_down/state", controller.getState);
router.get("/seven_up_down/results", controller.getResults);
router.post("/seven_up_down/bet", authenticate, controller.placeSharedBet);
router.post("/seven_up_down/batch_bet", authenticate, controller.placeBatchBet);
router.post("/seven_up_down/cancel", authenticate, controller.cancelBet);
router.post("/seven_up_down/cancel_bet", authenticate, controller.cancelBet);
router.get("/seven_up_down/history", authenticate, controller.betHistory);
router.post("/seven_up_down/history", authenticate, controller.betHistory);
router.get("/seven_up_down/bet_history", authenticate, controller.betHistory);
router.post("/seven_up_down/bet_history", authenticate, controller.betHistory);

module.exports = router;
