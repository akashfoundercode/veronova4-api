"use strict";

const AppError = require("../../shared/errors/AppError");
const {
  SEVEN_UP_DOWN_GAME_ID,
  SevenUpDownService,
  extractDiceFromJson,
  selectionOutcome,
} = require("./sevenUpDown.service");
const { getSevenUpDownSocketState } = require("./sevenUpDown.socket");

const service = new SevenUpDownService();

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

async function placeBatchBet(req, res) {
  const body = req.body ?? {};
  if (!assertAuthenticatedUser(req, res, body.userid)) return;
  try {
    return res.status(200).json(await service.placeBets({
      userid: body.userid,
      game_id: body.game_id,
      bets: body.json,
    }));
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function placeSharedBet(req, res) {
  const body = req.body ?? {};
  const userid = body.userid ?? body.user_id ?? req.user?.id;
  if (!assertAuthenticatedUser(req, res, userid)) return;
  const liveState = getSevenUpDownSocketState();
  if (liveState && liveState.phase !== "PLACE_BETS") {
    return responseError(res, 400, `Betting is closed for current round (${liveState.phase}).`);
  }
  try {
    return res.status(200).json(await service.placeBets({
      userid,
      game_id: body.game_id ?? SEVEN_UP_DOWN_GAME_ID,
      games_no: body.games_no ?? body.period_no ?? liveState?.games_no,
      bets: [{ number: body.number ?? body.choice ?? body.type, amount: body.amount }],
      chargeCommission: true,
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
  const liveState = getSevenUpDownSocketState();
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
  const limit = body.limit === undefined || body.limit === "" ? 10000 : Number(body.limit);
  const offset = body.offset === undefined || body.offset === "" ? 0 : Number(body.offset);
  if (!Number.isInteger(limit) || limit < 0 || !Number.isInteger(offset) || offset < 0) {
    return responseError(res, 400, "The limit and offset must be non-negative integers.");
  }
  try {
    const { rows, totalBets } = await service.getBetHistory({
      userid: Number(userid),
      game_id: body.game_id ?? SEVEN_UP_DOWN_GAME_ID,
      limit,
      offset,
      from_date: body.from_date,
      to_date: body.to_date,
    });
    if (rows.length === 0) {
      return res.status(200).json({ status: 200, message: "No Data found", data: [] });
    }
    return res.status(200).json({
      status: 200,
      message: "Data found",
      total_bets: totalBets,
      data: rows,
    });
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

async function getState(_req, res) {
  const liveState = getSevenUpDownSocketState();
  const percentages = liveState?.percentages || (await service.getWinningPercentages());
  return res.status(200).json({
    status: 200,
    message: "Success",
    data: liveState || {
      game_id: SEVEN_UP_DOWN_GAME_ID,
      phase: "PLACE_BETS",
      timeRemainingSec: 20,
      cycleSeconds: 30,
      durations: { placeBets: 20, betsClosed: 5, result: 5 },
      percentages,
    },
  });
}

async function getResults(req, res) {
  try {
    const limit = Number(req.query?.limit ?? 20);
    const offset = Number(req.query?.offset ?? 0);
    const [rawResults, percentages] = await Promise.all([
      service.getResults({ game_id: SEVEN_UP_DOWN_GAME_ID, limit, offset }),
      service.getWinningPercentages(),
    ]);
    const list = Array.isArray(rawResults?.data) ? rawResults.data : Array.isArray(rawResults) ? rawResults : [];
    const formatted = list.map((r) => {
      const diceInfo = extractDiceFromJson(r.json, r.random_card);
      return {
        ...r,
        dice_1: diceInfo.dice_1,
        dice_2: diceInfo.dice_2,
        dice: diceInfo.dice,
        dice_total: diceInfo.dice_total,
        result_outcome: selectionOutcome(r.number),
      };
    });
    return res.status(200).json({
      status: 200,
      message: formatted.length ? "Data found" : "No Data found",
      percentages,
      data: formatted,
    });
  } catch (error) {
    if (error instanceof AppError) return responseError(res, error.statusCode, error.message);
    throw error;
  }
}

module.exports = {
  betHistory,
  cancelBet,
  getResults,
  getState,
  placeBatchBet,
  placeSharedBet,
  service,
};
