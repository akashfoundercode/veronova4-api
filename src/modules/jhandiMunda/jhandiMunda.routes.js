"use strict";

const express = require("express");
const authenticate = require("../../middleware/authenticate");
const controller = require("./jhandiMunda.controller");

const router = express.Router();

router.get("/jhandi_munda/state", controller.getState);
router.get("/jhandi_munda/results", controller.getResults);
router.post("/jhandi_munda/bet", authenticate, controller.placeBet);
router.post("/jhandi_munda/cancel", authenticate, controller.cancelBet);
router.get("/jhandi_munda/history", authenticate, controller.betHistory);
router.post("/jhandi_munda/history", authenticate, controller.betHistory);

module.exports = router;
