"use strict";

const { MinesNewService } = require("./minesNew.service");
const AppError = require("../../shared/errors/AppError");

const service = new MinesNewService();

async function handle(res, action) {
  try {
    return res.status(200).json(await action());
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode || 400).json({
        status: error.statusCode || 400,
        code: error.code,
        message: error.message,
      });
    }
    throw error;
  }
}

module.exports = {
  service,
  start: (req, res) =>
    handle(res, () =>
      service.startRound({
        userId: req.user?.id,
        betAmount: req.body?.betAmount ?? req.body?.amount,
        minesCount: req.body?.minesCount ?? req.body?.mines_count ?? req.body?.mines,
      }),
    ),
  reveal: (req, res) =>
    handle(res, () =>
      service.revealTile({
        userId: req.user?.id,
        roundId: req.body?.roundId ?? req.body?.round_id,
        tileIndex: req.body?.tileIndex ?? req.body?.tile_index,
      }),
    ),
  cashout: (req, res) =>
    handle(res, () =>
      service.cashout({
        userId: req.user?.id,
        roundId: req.body?.roundId ?? req.body?.round_id,
      }),
    ),
  active: (req, res) => handle(res, () => service.getActiveRound(req.user?.id)),
  history: (req, res) =>
    handle(res, () =>
      service.getHistory({
        userId: req.user?.id,
        limit: req.query?.limit ?? req.body?.limit,
        page: req.query?.page ?? req.body?.page,
        offset: req.query?.offset ?? req.body?.offset,
        status: req.query?.status ?? req.body?.status,
      }),
    ),
  walletBalance: (req, res) => handle(res, () => service.getWalletBalance(req.user?.id)),
  multipliers: (req, res) =>
    handle(res, () =>
      service.getMultipliers({
        minesCount: req.query?.minesCount ?? req.query?.mines_count ?? req.query?.mines,
        betAmount: req.query?.betAmount ?? req.query?.bet_amount ?? req.query?.amount,
      }),
    ),
  addFunds: (req, res) =>
    handle(res, () =>
      service.addFunds({
        userId: req.user?.id,
        amount: req.body?.amount,
      }),
    ),
  leaderboard: (req, res) => handle(res, () => service.getLeaderboard(req.query?.limit)),

  // 4. Admin Multiplier Config APIs
  adminGetConfig: (req, res) => handle(res, () => service.adminGetConfig()),
  adminSetConfig: (req, res) =>
    handle(res, () =>
      service.adminSetConfig({
        mines_count: req.body?.mines_count ?? req.body?.minesCount ?? req.body?.mines,
        forced_multiplier: req.body?.forced_multiplier ?? req.body?.forcedMultiplier ?? req.body?.multiplier,
        step_multipliers: req.body?.step_multipliers ?? req.body?.stepMultipliers ?? req.body?.multipliers,
        max_payout: req.body?.max_payout ?? req.body?.maxPayout,
        enabled: req.body?.enabled,
        notes: req.body?.notes,
      }),
    ),
  adminDeleteConfig: (req, res) =>
    handle(res, () =>
      service.adminDeleteConfig(req.params?.mines_count ?? req.body?.mines_count ?? req.body?.minesCount),
    ),
  adminGetBets: (req, res) =>
    handle(res, () =>
      service.adminGetBets({
        status: req.query?.status,
        minesCount: req.query?.minesCount ?? req.query?.mines_count,
        userId: req.query?.userId ?? req.query?.user_id,
        search: req.query?.search,
        limit: req.query?.limit,
        page: req.query?.page,
      }),
    ),
};
