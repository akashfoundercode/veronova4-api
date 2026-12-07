"use strict";

const wingoController = require("../wingo/wingo.controller");
const trxController = require("../trx/trx.controller");
const { TRX_GAME_IDS } = require("../trx/trx.service");
const dragonTigerController = require("../dragonTiger/dragonTiger.controller");
const andarBaharController = require("../andarBahar/andarBahar.controller");
const sevenUpDownController = require("../sevenUpDown/sevenUpDown.controller");
const redBlackController = require("../redBlack/redBlack.controller");
const chickenController = require("../chicken/chicken.controller");

function usesTrx(body) {
  return TRX_GAME_IDS.includes(Number(body?.game_id));
}

function usesBatchGame(body) {
  return [10, 13].includes(Number(body?.game_id));
}

function isChickenGame(body, query) {
  const gId = Number(body?.game_id ?? query?.game_id);
  const name = String(body?.game ?? query?.game ?? "").toLowerCase();
  return (gId === 19 || name.includes("chicken")) && gId !== 1;
}

function bet(req, res, next) {
  if (isChickenGame(req.body, req.query)) return chickenController.bet(req, res, next);
  if (usesTrx(req.body)) return trxController.bet(req, res, next);
  if (Number(req.body?.game_id) === 13) return andarBaharController.placeSharedBet(req, res, next);
  if (Number(req.body?.game_id) === 15) return sevenUpDownController.placeSharedBet(req, res, next);
  if (Number(req.body?.game_id) === 16) return redBlackController.placeSharedBet(req, res, next);
  if (usesBatchGame(req.body)) return dragonTigerController.placeSharedBet(req, res, next);
  return wingoController.bet(req, res, next);
}

function betHistory(req, res, next) {
  const payload = { ...(req.query || {}), ...(req.body || {}) };
  if (isChickenGame(payload, req.query)) return chickenController.history(req, res, next);
  if (usesTrx(payload)) return trxController.betHistory(req, res, next);
  if (Number(payload.game_id) === 13) return andarBaharController.betHistory(req, res, next);
  if (Number(payload.game_id) === 15) return sevenUpDownController.betHistory(req, res, next);
  if (Number(payload.game_id) === 16) return redBlackController.betHistory(req, res, next);
  if (usesBatchGame(payload)) return dragonTigerController.betHistory(req, res, next);
  return wingoController.betHistory(req, res, next);
}

module.exports = { bet, betHistory };
