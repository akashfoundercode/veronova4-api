"use strict";

const { PaymentService } = require("./payment.service");

const service = new PaymentService();

// 1. Innersoul Cares Initiate
async function innersoulcares(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const cash = Number(body.cash);
  // GiftAura expects type "2" (same as the working Postman request).
  const type = "2";

  if (!user_id) {
    return res.status(200).json({ status: 400, message: "The user id field is required." });
  }
  if (!cash || isNaN(cash) || cash < 1) {
    return res.status(200).json({ status: 400, message: "The cash must be at least 1." });
  }

  const result = await service.giftAuraPayin({
    user_id,
    amount: cash,
    type,
    name: body.name,
    email: body.email,
    mobile: body.mobile,
    remark: body.remark ?? "Wallet Recharge",
    redirect_url: body.redirect_url,
    req,
  });
  return res.status(result.status === 400 || result.status >= 500 ? 200 : result.status || 200).json(result);
}

// 2. Check Innersoul Payment
async function checkInnersoulPayment(req, res) {
  const orderId = req.query.order_id || req.query.orderid || req.body.order_id || req.body.orderid;
  if (!orderId) {
    return res.redirect("/api/payin-failed");
  }

  const result = await service.checkInnersoulPayment(orderId, { req });
  if (req.accepts("html") && !req.xhr) {
    return res.redirect(result.redirect);
  }
  return res.status(result.status === 202 ? 200 : result.status || 200).json(result);
}

// 3. Payzaaar Callback
async function payzaaarCallback(req, res) {
  const data = req.body || {};
  const result = await service.payzaaarCallback(data);
  return res.json(result);
}

// 4. Check Payzaaar Payment
async function checkPayzaaarPayment(req, res) {
  const orderId = req.query.order_id || req.body.order_id;
  if (!orderId) {
    return res.status(200).json({ status: 400, message: "Order ID is required" });
  }
  const result = await service.checkPayzaaarPayment(orderId);
  return res.json(result);
}

// 5. Standard Type 2 Payin
async function payin(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const cash = body.cash;
  const type = body.type;

  if (!user_id) {
    return res.status(200).json({ status: "400", message: "The user id field is required." });
  }
  if (!cash || Number(cash) < 100) {
    return res.status(200).json({ status: "400", message: "The cash must be at least 100." });
  }
  if (!type) {
    return res.status(200).json({ status: "400", message: "The type field is required." });
  }

  const result = await service.payin({ user_id, cash, type, req });
  return res.json(result);
}

// 6. Check Payment (Type 2)
async function checkPayment(req, res) {
  const orderId = req.query.order_id || req.body.order_id;
  if (!orderId) {
    return res.status(200).json({ status: 400, message: "Order ID is required" });
  }
  const result = await service.checkPayment(orderId);
  if (req.accepts("html") && !req.xhr) {
    return res.redirect("https://root.veronova.co.in/uploads/payment_success.php");
  }
  return res.json(result);
}

// 7. LG Pay Initiate
async function lgPayPayin(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const cash = body.cash;
  const type = body.type;
  let ip = "127.0.0.1";
  try {
    ip = req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "127.0.0.1";
  } catch (_) {
    ip = "127.0.0.1";
  }

  if (!user_id || !cash || !type) {
    return res.status(200).json({ status: "400", message: "Missing required fields" });
  }

  const result = await service.lgPayPayin({ user_id, cash, type, ip });
  return res.json(result);
}

// 8. LG Pay Webhook
async function lgPayCallback(req, res) {
  const data = req.method === "GET" ? req.query : req.body;
  const result = await service.lgPayCallback(data);
  return res.send(result);
}

// 9. Get USDT Details
async function getUsdt(req, res) {
  const result = await service.getUsdt();
  return res.json(result);
}

// 10. Manual USDT Payin
async function usdtPayin(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const cash = body.cash;
  const inr = body.inr;
  const type = body.type;
  const screenshot = body.screenshot || body.image;

  if (!user_id || cash === undefined || inr === undefined || type === undefined) {
    return res.status(200).json({ status: 400, message: "Missing required fields" });
  }

  const result = await service.usdtPayin({ user_id, cash, inr, type, screenshot });
  return res.json(result);
}

// 11. Automatic USDT Payin
async function usdt(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const inr = body.inr;
  const type = body.type;
  const cash = body.cash;

  const result = await service.usdtAuto({ user_id, inr, type, cash });
  return res.json(result);
}

// 12. USDT Callback
async function usdtCallback(req, res) {
  const result = await service.usdtCallback(req.body);
  return res.json(result);
}

// 13. USDT Withdraw
async function usdtWithdraw(req, res) {
  return res.json({
    status: 200,
    message: "Payout Initiated. Status: PENDING",
  });
}

// 14. Withdraw Request
async function withdraw(req, res) {
  const body = req.body || {};
  const query = req.query || {};
  const user_id =
    body.user_id ?? body.userid ?? body.userId ?? body.uid ??
    query.user_id ?? query.userid ?? query.userId ??
    req.user?.id;
  const account_id =
    body.account_id ?? body.accountId ?? body.bank_id ?? body.bankId ??
    query.account_id ?? query.accountId ?? query.bank_id;
  const amount =
    body.amount ?? body.cash ?? body.withdraw_amount ??
    query.amount ?? query.cash;
  const type = body.type ?? query.type ?? 0;

  if (!user_id) {
    return res.status(400).json({ status: 400, message: "The user_id field is required." });
  }
  if (!amount) {
    return res.status(400).json({ status: 400, message: "The amount field is required." });
  }

  const result = await service.withdraw({ user_id, account_id, amount, type });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 15. Deposit History
async function depositHistory(req, res) {
  const q = req.method === "POST" ? req.body : req.query;
  const user_id = q.user_id || req.user?.id;
  if (!user_id) {
    return res.status(400).json({ status: 400, message: "The user id field is required." });
  }
  const result = await service.depositHistory(q);
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 16. Withdraw History
async function withdrawHistory(req, res) {
  const q = req.method === "POST" ? req.body : req.query;
  const user_id = q.user_id || req.user?.id;
  if (!user_id) {
    return res.status(400).json({ status: 400, message: "The user id field is required." });
  }
  const result = await service.withdrawHistory(q);
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 17. Account View (matching Laravel PublicApiController@Account_view)
async function accountView(req, res) {
  const userId =
    req.query?.user_id ||
    req.query?.userid ||
    req.query?.userId ||
    req.query?.id ||
    req.body?.user_id ||
    req.body?.userid ||
    req.body?.userId ||
    req.body?.id ||
    req.params?.user_id ||
    req.params?.id ||
    req.user?.id ||
    req.auth?.tokenId ||
    req.headers?.["user-id"] ||
    req.headers?.userid;

  if (!userId) {
    return res.status(400).json({ status: 400, message: "The user id field is required." });
  }
  const result = await service.accountView(userId);
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 18. Add Account (matching Laravel PublicApiController@add_account)
async function addAccount(req, res) {
  const body = req.body || {};
  const query = req.query || {};

  const user_id =
    body.user_id ||
    body.userid ||
    body.userId ||
    query.user_id ||
    query.userid ||
    req.user?.id ||
    req.auth?.tokenId ||
    req.headers?.["user-id"] ||
    req.headers?.userid;

  const name = body.name || body.account_holder_name || body.account_holder || body.holder_name || body.holderName || query.name;
  const account_number = body.account_number || body.account_no || body.accountno || body.accountNo || body.acc_no || query.account_number;
  const ifsc_code = body.ifsc_code || body.ifsc || body.ifscCode || query.ifsc_code;
  const bank_name = body.bank_name || body.bankName || body.bname || body.bank || query.bank_name;
  const branch = body.branch || body.branch_name || body.branchName || query.branch || "";
  const upi_id = body.upi_id || body.upi || query.upi_id || null;

  if (!user_id || !name || !account_number || !ifsc_code || !bank_name) {
    return res.status(400).json({ status: 400, message: "All bank account fields are required." });
  }

  const result = await service.addAccount({
    user_id,
    name,
    account_number,
    ifsc_code,
    bank_name,
    branch,
    upi_id,
  });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 18b. Update Account (/api/account_update/:id)
async function accountUpdate(req, res) {
  const body = req.body || {};
  const query = req.query || {};
  const params = req.params || {};

  const id = params.id || body.id || body.account_id || query.id || query.account_id || null;
  const user_id =
    body.user_id ||
    body.userid ||
    body.userId ||
    query.user_id ||
    query.userid ||
    req.user?.id ||
    req.auth?.tokenId ||
    req.headers?.["user-id"] ||
    req.headers?.userid ||
    null;

  if (!id && !user_id) {
    return res.status(400).json({ status: 400, message: "The account id or user_id field is required." });
  }

  const name = body.name ?? body.account_holder_name ?? body.account_holder ?? body.holder_name ?? body.holderName ?? query.name;
  const account_number = body.account_number ?? body.account_no ?? body.accountno ?? body.accountNo ?? body.acc_no ?? query.account_number;
  const ifsc_code = body.ifsc_code ?? body.ifsc ?? body.ifscCode ?? query.ifsc_code;
  const bank_name = body.bank_name ?? body.bankName ?? body.bname ?? body.bank ?? query.bank_name;
  const branch = body.branch ?? body.branch_name ?? body.branchName ?? query.branch;
  const upi_id = body.upi_id ?? body.upi ?? query.upi_id;

  const result = await service.updateAccount({
    id,
    user_id,
    name,
    account_number,
    ifsc_code,
    bank_name,
    branch,
    upi_id,
  });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 19. Get IFSC Details (Razorpay IFSC lookup)
async function getIfscDetails(req, res) {
  const ifsc = req.query?.ifsc || req.params?.ifsc || req.body?.ifsc;
  const result = await service.getIfscDetails(ifsc);
  const statusCode = result.status === "success" ? 200 : 400;
  return res.status(statusCode).json(result);
}

// 20. USDT Account View
async function usdtAccountView(req, res) {
  const q = req.method === "POST" ? req.body : req.query;
  const user_id = q.user_id || req.user?.id;
  if (!user_id) {
    return res.json({ success: false, message: "The user id field is required." });
  }
  const result = await service.usdtAccountView(user_id);
  return res.json(result);
}

// 20. Add USDT Address
async function addUsdtAddress(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || req.user?.id;
  const name = body.name;
  const usdt_wallet_address = body.usdt_wallet_address;

  if (!user_id || !name || !usdt_wallet_address) {
    return res.json({ success: false, message: "All USDT fields are required." });
  }

  const result = await service.addUsdtAddress({ user_id, name, usdt_wallet_address });
  return res.json(result);
}

// 21. Payment Modes
async function payModes(req, res) {
  const q = req.method === "POST" ? req.body : req.query;
  const userId = q.userid || q.user_id || req.user?.id;
  const type = q.type;
  const result = await service.payModes(userId, type);
  return res.json(result);
}

// 22. Payment Limits
async function getPaymentLimits(req, res) {
  const result = await service.getPaymentLimits();
  return res.json(result);
}

// 23. Deduct Amount / Update Wallet
async function deductAmount(req, res) {
  const body = req.body || {};
  const user_id = body.user_id || body.userId;
  const amount = body.amount;

  if (!user_id || amount === undefined) {
    return res.status(400).json({ status: 400, message: "user_id and amount are required" });
  }
  const result = await service.deductAmount({ user_id, amount });
  return res.status(result.status === 200 ? 200 : 400).json(result);
}

// 22. Extra First Deposit Bonus (matching Laravel PublicApiController@extra_first_deposit_bonus)
async function extraFirstDepositBonus(req, res) {
  const rawUserId =
    req.query?.userid ??
    req.query?.user_id ??
    req.query?.id ??
    req.body?.userid ??
    req.body?.user_id ??
    req.params?.userid ??
    req.user?.id;

  if (rawUserId === undefined || rawUserId === null || String(rawUserId).trim() === "") {
    return res.status(400).json({
      status: 400,
      message: "The userid field is required.",
    });
  }

  const result = await service.getExtraFirstDepositBonus(rawUserId);
  const httpStatus = result.status === 200 ? 200 : (result.status === 404 ? 404 : 400);
  return res.status(httpStatus).json(result);
}

async function giftAuraPayin(req, res) {
  const body = req.body || {};
  const user_id = body.user_id ?? body.userid ?? req.user?.id;
  const amount = body.amount ?? body.cash;
  const rawType = body.type;
  const type = !rawType || String(rawType) === "0" ? "2" : String(rawType);
  const remark = body.remark ?? "Wallet Recharge";
  const redirect_url = body.redirect_url;

  const result = await service.giftAuraPayin({
    user_id,
    amount,
    type,
    remark,
    redirect_url,
    req,
  });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

async function giftAuraStatus(req, res) {
  const orderId = req.query?.order_id ?? req.query?.orderid ?? req.body?.order_id ?? req.body?.orderid;
  const result = await service.giftAuraCheckStatus(orderId);
  return res.status(result.status === 202 ? 200 : result.status || 200).json(result);
}

async function giftAuraCallback(req, res) {
  const orderId = req.query?.orderid ?? req.query?.order_id ?? req.body?.orderid ?? req.body?.order_id;
  if (!orderId) {
    if (req.accepts("html") && !req.xhr) {
      return res.redirect("/api/payin-failed");
    }
    return res.status(400).json({ status: 400, message: "orderid is required" });
  }

  const result = await service.giftAuraCheckStatus(orderId);
  if (req.accepts("html") && !req.xhr) {
    if (result.payment_status === "success") {
      return res.redirect(`/api/payin-successfully?order_id=${encodeURIComponent(orderId)}`);
    }
    if (result.payment_status === "pending") {
      return res.redirect(`/api/payin-pending?order_id=${encodeURIComponent(orderId)}`);
    }
    return res.redirect(`/api/payin-failed?order_id=${encodeURIComponent(orderId)}`);
  }
  return res.status(result.status === 202 ? 200 : result.status || 200).json(result);
}

// 25. VIP Level List (/api/vip_level)
async function vipLevel(req, res) {
  const rawUserId =
    req.query?.userid ??
    req.query?.user_id ??
    req.body?.userid ??
    req.body?.user_id ??
    req.user?.id ??
    null;
  const userid = Number.parseInt(rawUserId, 10);
  if (!Number.isInteger(userid) || userid <= 0) {
    return res.status(400).json({ status: 400, message: "The userid field must be a number." });
  }
  const result = await service.getVipLevels(userid);
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 26. VIP Level History (/api/vip_level_history)
async function vipLevelHistory(req, res) {
  const rawUserId =
    req.query?.userid ??
    req.query?.user_id ??
    req.body?.userid ??
    req.body?.user_id ??
    req.user?.id ??
    null;
  const userid = Number.parseInt(rawUserId, 10);
  if (!Number.isInteger(userid) || userid <= 0) {
    return res.status(400).json({ status: 400, message: "The userid field is required." });
  }
  const result = await service.getVipLevelHistory({
    userid,
    limit: req.query?.limit ?? req.body?.limit,
    offset: req.query?.offset ?? req.body?.offset,
    createdAt: req.query?.created_at ?? req.body?.created_at,
  });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

// 27. VIP Reward Claim (/api/add_money)
async function receiveVipMoney(req, res) {
  const rawUserId =
    req.body?.userid ??
    req.body?.user_id ??
    req.query?.userid ??
    req.user?.id ??
    null;
  const rawLevelId = req.body?.level_id ?? req.query?.level_id ?? null;
  const userid = Number.parseInt(rawUserId, 10);
  const levelId = Number.parseInt(rawLevelId, 10);
  if (!Number.isInteger(userid) || userid <= 0 || !Number.isInteger(levelId) || levelId <= 0) {
    return res.status(400).json({ status: 400, message: "The userid and level_id fields are required." });
  }
  const result = await service.receiveVipMoney({
    userid,
    levelId,
    levelUpRewards: req.body?.level_up_rewards,
    monthlyRewards: req.body?.monthly_rewards,
  });
  return res.status(result.status === 400 ? 200 : result.status || 200).json(result);
}

module.exports = {
  innersoulcares,
  checkInnersoulPayment,
  payzaaarCallback,
  checkPayzaaarPayment,
  payin,
  checkPayment,
  lgPayPayin,
  lgPayCallback,
  getUsdt,
  usdtPayin,
  usdt,
  usdtCallback,
  usdtWithdraw,
  withdraw,
  depositHistory,
  withdrawHistory,
  accountView,
  addAccount,
  accountUpdate,
  getIfscDetails,
  extraFirstDepositBonus,
  usdtAccountView,
  addUsdtAddress,
  payModes,
  getPaymentLimits,
  deductAmount,
  giftAuraPayin,
  giftAuraStatus,
  giftAuraCallback,
  vipLevel,
  vipLevelHistory,
  receiveVipMoney,
};
