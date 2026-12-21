"use strict";

const express = require("express");
const multer = require("multer");
const controller = require("./payment.controller");
const authenticate = require("../../middleware/authenticate");
const { optionalAuthenticate } = authenticate;
const { requireAdmin } = require("../horseRace/middleware/auth.middleware");

const router = express.Router();
const parseMultipartFields = multer().none();

function acceptFormData(req, res, next) {
  if (typeof req.is === "function" && req.is("multipart/form-data")) {
    return parseMultipartFields(req, res, next);
  }
  return next();
}

router.use(optionalAuthenticate);
router.use(acceptFormData);

// 1. Innersoul Cares Payment Gateway
router.post("/innersoulcares", controller.innersoulcares);
router.get("/check-innersoul-payment", controller.checkInnersoulPayment);
router.post("/check-innersoul-payment", controller.checkInnersoulPayment);
router.get("/checkInnersoulPayment", controller.checkInnersoulPayment);

// 2. Payzaaar Gateway
router.post("/payzaaar", controller.innersoulcares);
router.post("/payzaaar-callback", controller.payzaaarCallback);
router.get("/check-payzaar-payment", controller.checkPayzaaarPayment);
router.post("/decode_data", (req, res) => res.json({ status: 200, message: "Decoded successfully" }));

// 3. Standard Payin (Type 2)
router.post("/payin", controller.payin);
router.get("/checkPayment", controller.checkPayment);
router.get("/finixpay", controller.checkPayment);

// 4. LG Pay Gateway
router.post("/lg-pay-payin", controller.lgPayPayin);
router.get("/lg-pay-checkPayment", controller.lgPayCallback);
router.post("/lg-pay-checkPayment", controller.lgPayCallback);

// 5. USDT Payin & Account
router.get("/get_usdt", controller.getUsdt);
router.post("/usdt_payin", controller.usdtPayin);
router.post("/usdt", controller.usdt);
router.post("/usdt_callback", controller.usdtCallback);
router.post("/usdt_withdraw", controller.usdtWithdraw);
router.get("/usdt_account_view", controller.usdtAccountView);
router.post("/usdt_account_view", controller.usdtAccountView);
router.post("/add_usdt_address", controller.addUsdtAddress);

// 6. User Withdrawal & Account Details
router.post("/withdraw", controller.withdraw);
router.get("/deposit_history", controller.depositHistory);
router.post("/deposit_history", controller.depositHistory);
router.get("/withdraw_history", controller.withdrawHistory);
router.post("/withdraw_history", controller.withdrawHistory);

// Account_view routes (Exact match for Laravel Route::get('/Account_view', [PublicApiController::class, 'Account_view']))
router.get("/Account_view", controller.accountView);
router.post("/Account_view", controller.accountView);
router.get("/Account_view/:user_id", controller.accountView);
router.get("/account_view", controller.accountView);
router.post("/account_view", controller.accountView);
router.get("/account_view/:user_id", controller.accountView);
router.get("/account-view", controller.accountView);
router.post("/account-view", controller.accountView);
router.get("/account-view/:user_id", controller.accountView);
router.get("/account_details", controller.accountView);
router.post("/account_details", controller.accountView);
router.get("/account-details", controller.accountView);
router.get("/bank_details", controller.accountView);
router.get("/bank-details", controller.accountView);

// Add Account routes
router.post("/add_account", controller.addAccount);
router.get("/add_account", controller.addAccount);
router.post("/add-account", controller.addAccount);
router.get("/add-account", controller.addAccount);
router.post("/add_bank", controller.addAccount);
router.post("/add-bank", controller.addAccount);

// Update / Edit Bank Account routes
router.post("/account_update/:id", controller.accountUpdate);
router.put("/account_update/:id", controller.accountUpdate);
router.patch("/account_update/:id", controller.accountUpdate);
router.post("/account_update", controller.accountUpdate);
router.put("/account_update", controller.accountUpdate);
router.post("/account-update/:id", controller.accountUpdate);
router.put("/account-update/:id", controller.accountUpdate);
router.post("/account-update", controller.accountUpdate);
router.post("/update_account/:id", controller.accountUpdate);
router.post("/update_account", controller.accountUpdate);
router.post("/edit_account/:id", controller.accountUpdate);
router.post("/edit_account", controller.accountUpdate);

// 7. IFSC Code Details (matching Laravel IfscApiController@getIfscDetails)
router.get("/get-ifsc-details", controller.getIfscDetails);
router.post("/get-ifsc-details", controller.getIfscDetails);
router.get("/get-ifsc-details/:ifsc", controller.getIfscDetails);
router.get("/get_ifsc_details", controller.getIfscDetails);
router.post("/get_ifsc_details", controller.getIfscDetails);
router.get("/get_ifsc_details/:ifsc", controller.getIfscDetails);
router.get("/ifsc-details", controller.getIfscDetails);

// 8. Payment Modes & Limits
router.get("/pay_modes", controller.payModes);
router.post("/pay_modes", controller.payModes);
router.get("/payment-limits", controller.getPaymentLimits);
router.get("/getPaymentLimits", controller.getPaymentLimits);
router.post("/update-wallet", requireAdmin, controller.deductAmount);

// 8. SkillPay & Other Gateway Aliases
router.get(["/get_reseller_info", "/get-reseller-info"], async (_req, res) => {
  res.status(200).json({
    status: 200,
    success: true,
    message: "Reseller info fetched successfully",
    data: {
      name: "Wingo4All",
      site_url: process.env.FRONTEND_URL || "https://wingo4all.site",
      api_url: process.env.PUBLIC_API_BASE_URL || "https://api.wingo4all.site",
      status: "Active",
    },
  });
});
router.get(["/notification", "/notification/:id", "/notifications", "/notifications/:id"], async (req, res) => {
  const userId = Number(req.params?.id ?? req.query?.userid ?? req.query?.user_id ?? 0);
  try {
    const pool = require("../../config/database").getPool();
    let rows = [];
    try {
      const [result] = await pool.execute(
        "SELECT * FROM notifications WHERE userid = ? OR userid IS NULL OR userid = 0 ORDER BY id DESC LIMIT 50",
        [userId],
      );
      rows = result;
    } catch {
      try {
        const [result] = await pool.execute(
          "SELECT * FROM notifications WHERE user_id = ? OR user_id IS NULL OR user_id = 0 ORDER BY id DESC LIMIT 50",
          [userId],
        );
        rows = result;
      } catch {
        const [result] = await pool.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT 50");
        rows = result;
      }
    }
    return res.status(200).json({
      status: 200,
      success: true,
      message: rows.length ? "Data found" : "No Data found",
      data: rows,
    });
  } catch {
    return res.status(200).json({
      status: 200,
      success: true,
      message: "No Data found",
      data: [],
    });
  }
});

router.get("/extra_first_deposit_bonus", controller.extraFirstDepositBonus);
router.post("/extra_first_deposit_bonus", controller.extraFirstDepositBonus);
router.get("/extra-first-deposit-bonus", controller.extraFirstDepositBonus);
router.post("/extra-first-deposit-bonus", controller.extraFirstDepositBonus);
router.post("/Skillpay", controller.payin);
router.post("/skillpaycallback", controller.payzaaarCallback);
router.post("/skillpay_payin", controller.payin);
router.get("/checkSkillPayOrderId", controller.checkPayment);
router.post("/userpayin", controller.payin);
router.post("/callbackfunc", controller.payzaaarCallback);
router.post("/callbackfunc_payout", (req, res) => res.json({ status: 200, message: "Payout callback processed" }));
router.post("/payin_call_back", controller.payzaaarCallback);
router.get("/payin-successfully", (req, res) => {
  const orderId = req.query.order_id || req.query.orderid || "";
  if (req.accepts("html") && !req.xhr) {
    return res.status(200).send(`<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>Payment Successful</h2><p>Order: ${String(orderId).replace(/[<>&"]/g, "")}</p></body></html>`);
  }
  return res.json({ status: 200, payment_status: "success", order_id: orderId, message: "Payment Successful" });
});
router.get("/payin-pending", (req, res) => {
  const orderId = req.query.order_id || req.query.orderid || "";
  if (req.accepts("html") && !req.xhr) {
    return res.status(200).send(`<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>Payment Pending / Cancelled</h2><p>Order: ${String(orderId).replace(/[<>&"]/g, "")}</p></body></html>`);
  }
  return res.json({ status: 202, payment_status: "pending", order_id: orderId, message: "Payment Pending" });
});
router.get("/payin-failed", (req, res) => {
  const orderId = req.query.order_id || req.query.orderid || "";
  if (req.accepts("html") && !req.xhr) {
    return res.status(200).send(`<html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>Payment Failed / Cancelled</h2><p>Order: ${String(orderId).replace(/[<>&"]/g, "")}</p></body></html>`);
  }
  return res.json({ status: 400, payment_status: "failed", order_id: orderId, message: "Payment Failed" });
});
router.get("/camlenio", controller.checkPayment);
router.post("/camleniopaycallback", controller.payzaaarCallback);

// 9. GiftAura Payment Gateway (Doc-compliant Payin, Status Check, & Callback)
router.post("/giftaura/payin", controller.giftAuraPayin);
router.get("/giftaura/status", controller.giftAuraStatus);
router.post("/giftaura/status", controller.giftAuraStatus);
router.get("/giftaura/callback", controller.giftAuraCallback);
router.post("/giftaura/callback", controller.giftAuraCallback);

// 10. VIP Level, History & Reward Claim
router.get("/vip_level", controller.vipLevel);
router.post("/vip_level", controller.vipLevel);
router.get("/vip-level", controller.vipLevel);
router.get("/vip", controller.vipLevel);
router.get("/vip_levels", controller.vipLevel);
router.get("/vip-levels", controller.vipLevel);
router.get("/vip_level_history", controller.vipLevelHistory);
router.post("/vip_level_history", controller.vipLevelHistory);
router.get("/vip-level-history", controller.vipLevelHistory);
router.post("/add_money", controller.receiveVipMoney);
router.post("/add-money", controller.receiveVipMoney);
router.post("/receive_money", controller.receiveVipMoney);
router.post("/receive-money", controller.receiveVipMoney);

module.exports = router;
