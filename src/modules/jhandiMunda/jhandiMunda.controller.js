"use strict";

const AppError = require("../../shared/errors/AppError");
const { JHANDI_MUNDA_GAME_ID, COIN_AMOUNTS, SYMBOLS, JhandiMundaService } = require("./jhandiMunda.service");
const {
  BETS_CLOSED_SEC,
  getJhandiMundaSocketState,
  refreshJhandiMundaBetPool,
  updateJhandiMundaTimerConfig,
  setJhandiMundaForcedWinner,
  clearJhandiMundaForcedWinner,
} = require("./jhandiMunda.socket");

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
  if (liveState) {
    return res.status(200).json({ status: 200, message: "Success", data: liveState });
  }
  const cfg = await service.getTimerConfig();
  return res.status(200).json({
    status: 200,
    message: "Success",
    data: {
      game_id: JHANDI_MUNDA_GAME_ID,
      phase: "PLACE_BETS",
      timeRemainingSec: cfg.place_bet_time,
      cycleSeconds: cfg.place_bet_time + BETS_CLOSED_SEC + cfg.animation_time + cfg.wait_time,
      durations: {
        placeBets: cfg.place_bet_time,
        betsClosed: BETS_CLOSED_SEC,
        animation: cfg.animation_time,
        wait: cfg.wait_time,
      },
      symbols: SYMBOLS,
      coins: COIN_AMOUNTS,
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
    const result = await service.placeBet({
      userid,
      games_no: body.games_no ?? body.period_no ?? liveState?.games_no,
      bets: body.bets ?? body.json,
      number: body.number,
      choice: body.choice ?? body.symbol,
      amount: body.amount ?? body.coins ?? body.betAmount ?? body.bet_amount,
    });
    refreshJhandiMundaBetPool().catch(() => {});
    return res.status(200).json({
      ...result,
      bet_closed_time: BETS_CLOSED_SEC,
    });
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
    const result = await service.cancelBet({
      userid,
      games_no: body.games_no ?? body.period_no,
      bet_id: body.bet_id ?? body.id,
    });
    refreshJhandiMundaBetPool().catch(() => {});
    return res.status(200).json(result);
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

async function getTimer(_req, res) {
  const cfg = await service.getTimerConfig();
  return res.status(200).json({
    status: 200,
    message: "Success",
    data: cfg,
  });
}

async function updateTimer(req, res) {
  try {
    const cfg = await service.updateTimerConfig(req.body ?? {});
    updateJhandiMundaTimerConfig(cfg);
    return res.status(200).json({
      status: 200,
      message: "Jhandi Munda timer updated successfully",
      data: cfg,
    });
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function adminLiveBets(_req, res) {
  await refreshJhandiMundaBetPool();
  const liveState = getJhandiMundaSocketState();
  return res.status(200).json({
    status: 200,
    message: "Jhandi Munda live bet pool",
    data: liveState?.bet_pool ?? await service.getBetPool(liveState?.games_no),
  });
}

async function adminSetForce(req, res) {
  const body = req.body ?? {};
  const action = String(body.action ?? "").trim().toLowerCase();
  const winner = body.shapes ?? body.dice ?? body.winners ?? body.force_winner ?? body.winner ?? body.symbol ?? body.number;
  const shouldClear =
    action === "clear" ||
    action === "auto" ||
    String(winner ?? "").trim().toLowerCase() === "auto";

  const result = shouldClear
    ? clearJhandiMundaForcedWinner()
    : setJhandiMundaForcedWinner(body);

  return res.status(200).json({
    status: result.success ? 200 : 400,
    ...result,
    data: result,
    state: getJhandiMundaSocketState(),
  });
}

module.exports = {
  getState,
  getTimer,
  updateTimer,
  adminLiveBets,
  adminSetForce,
  placeBet,
  cancelBet,
  betHistory,
  getResults,
  service,
};
