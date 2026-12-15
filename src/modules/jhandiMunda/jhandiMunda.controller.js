"use strict";

const AppError = require("../../shared/errors/AppError");
const { JHANDI_MUNDA_GAME_ID, SYMBOLS, JhandiMundaService } = require("./jhandiMunda.service");
const { getJhandiMundaSocketState } = require("./jhandiMunda.socket");

const service = new JhandiMundaService();

function responseError(res, status, message) {
  return res.status(200).json({ status, message });
}

function assertAuthenticatedUser(req, res, userid) {
  if (Number(userid) !== Number(req.user.id)) {
    res.status(403).json({
      status: 403,
      message: "The userid does not match the authenticated account.",
    });
    return false;
  }
  return true;
}

async function getState(_req, res) {
  const liveState = getJhandiMundaSocketState();
  return res.status(200).json({
    status: 200,
    message: "Success",
    data: liveState || {
      game_id: JHANDI_MUNDA_GAME_ID,
      phase: "PLACE_BETS",
      timeRemainingSec: 15,
      cycleSeconds: 22,
      durations: { placeBets: 15, animation: 5, wait: 2 },
      symbols: SYMBOLS,
    },
  });
}

async function placeBet(req, res) {
  const body = req.body ?? {};
  const userid = body.userid ?? body.user_id ?? req.user?.id;
  if (!assertAuthenticatedUser(req, res, userid)) return;
  const liveState = getJhandiMundaSocketState();
  if (liveState && liveState.phase !== "PLACE_BETS") {
    return responseError(res, 400, `Betting is closed during ${liveState.phase}.`);
  }
  try {
    return res.status(200).json(await service.placeBet({
      userid,
      games_no: body.games_no ?? body.period_no ?? liveState?.games_no,
      bets: body.bets ?? body.json,
      number: body.number,
      choice: body.choice ?? body.symbol,
      amount: body.amount,
    }));
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function cancelBet(req, res) {
  const body = { ...(req.query || {}), ...(req.body || {}) };
  const userid = body.userid ?? body.user_id ?? req.user?.id;
  if (!assertAuthenticatedUser(req, res, userid)) return;
  const liveState = getJhandiMundaSocketState();
  if (liveState && liveState.phase !== "PLACE_BETS") {
    return responseError(res, 400, `Cannot cancel bets during ${liveState.phase}.`);
  }
  try {
    return res.status(200).json(await service.cancelBet({
      userid,
      games_no: body.games_no ?? body.period_no,
      bet_id: body.bet_id ?? body.id,
    }));
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function betHistory(req, res) {
  const body = { ...(req.query || {}), ...(req.body || {}) };
  const userid = body.userid ?? body.user_id ?? body.id ?? req.user?.id;
  if (!assertAuthenticatedUser(req, res, userid)) return;
  try {
    const { rows, totalBets } = await service.getBetHistory({
      userid,
      limit: body.limit ?? 100,
      offset: body.offset ?? 0,
    });
    return res.status(200).json({
      status: 200,
      message: rows.length ? "Data found" : "No Data found",
      total_bets: totalBets,
      data: rows,
    });
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function getResults(req, res) {
  try {
    const data = await service.getResults({
      limit: req.query?.limit ?? 20,
      offset: req.query?.offset ?? 0,
    });
    return res.status(200).json({
      status: 200,
      message: data.data.length ? "Data found" : "No Data found",
      data: data.data,
    });
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

module.exports = {
  getState,
  placeBet,
  cancelBet,
  betHistory,
  getResults,
  service,
};
