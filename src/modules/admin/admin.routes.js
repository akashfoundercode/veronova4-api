"use strict";

const express = require("express");
const authenticate = require("../../middleware/authenticate");
const requireAdmin = require("../../middleware/requireAdmin");
const { API_ROUTES } = require("../../config/apiRoutes");
const controller = require("./admin.controller");
const jhandiMundaController = require("../jhandiMunda/jhandiMunda.controller");
const HorseRaceAdminController = require("../horseRace/controllers/admin.controller");
const chickenController = require("../chicken/chicken.controller");
const stackTowerController = require("../stackTower/stackTower.controller");
const plinkoController = require("../plinko/plinko.controller");
const { uploadBannerImage } = require("./upload.middleware");

const router = express.Router();

// Dashboard & Counts
router.get(API_ROUTES.admin.dashboard, authenticate, requireAdmin, controller.dashboard);
router.get(API_ROUTES.admin.dashboardCounts, authenticate, requireAdmin, controller.dashboardCounts);

// Admin Credentials & Profile
router.post("/admin/update-credentials", authenticate, requireAdmin, controller.updateAdminCredentials);
router.post("/admin/change-password", authenticate, requireAdmin, controller.updateAdminCredentials);
router.post("/api/admin/update-credentials", authenticate, requireAdmin, controller.updateAdminCredentials);
router.post("/api/admin/change-password", authenticate, requireAdmin, controller.updateAdminCredentials);

// Player Directory & Management
router.get(API_ROUTES.admin.players, authenticate, requireAdmin, controller.getPlayers);
router.post(API_ROUTES.admin.players, authenticate, requireAdmin, controller.addPlayer);
router.get(API_ROUTES.admin.playerDetails, authenticate, requireAdmin, controller.getPlayerById);
router.put(API_ROUTES.admin.playerDetails, authenticate, requireAdmin, controller.updatePlayer);
router.post(API_ROUTES.admin.playerDetails, authenticate, requireAdmin, controller.updatePlayer);
router.patch(API_ROUTES.admin.playerDetails, authenticate, requireAdmin, controller.updatePlayer);
router.post(API_ROUTES.admin.playerStatus, authenticate, requireAdmin, controller.updatePlayerStatus);

// Common / Legacy aliases for Users & User details
router.get("/users", authenticate.optional, controller.getPlayers);
router.post("/users", authenticate.optional, controller.addPlayer);
router.get("/users/:id", authenticate.optional, controller.getPlayerById);
router.put("/users/:id", authenticate.optional, controller.updatePlayer);
router.post("/users/:id", authenticate.optional, controller.updatePlayer);
router.patch("/users/:id", authenticate.optional, controller.updatePlayer);

router.get("/admin/users", authenticate.optional, controller.getPlayers);
router.post("/admin/users", authenticate.optional, controller.addPlayer);
router.get("/admin/users/:id", authenticate.optional, controller.getPlayerById);
router.put("/admin/users/:id", authenticate.optional, controller.updatePlayer);
router.post("/admin/users/:id", authenticate.optional, controller.updatePlayer);
router.patch("/admin/users/:id", authenticate.optional, controller.updatePlayer);

router.get("/user_detail/:id", authenticate.optional, controller.getPlayerById);
router.put("/user_detail/:id", authenticate.optional, controller.updatePlayer);
router.post("/user_detail/:id", authenticate.optional, controller.updatePlayer);
router.get("/user_detail-:id", authenticate.optional, (req, res, next) => {
  req.params.id = req.params.id;
  return controller.getPlayerById(req, res, next);
});
router.post("/user_detail-:id", authenticate.optional, (req, res, next) => {
  req.params.id = req.params.id;
  return controller.updatePlayer(req, res, next);
});

router.post("/admin/players/update/:id", authenticate.optional, controller.updatePlayer);
router.post("/admin/players/:id/update", authenticate.optional, controller.updatePlayer);
router.post("/users/update/:id", authenticate.optional, controller.updatePlayer);
router.post("/admin/users/update/:id", authenticate.optional, controller.updatePlayer);
router.post("/user_update/:id", authenticate.optional, controller.updatePlayer);
router.get("/users-active-:id", authenticate.optional, (req, res, next) => {
  req.params.id = req.params.id;
  req.body.status = 1;
  return controller.updatePlayerStatus(req, res, next);
});
router.get("/users-inactive-:id", authenticate.optional, (req, res, next) => {
  req.params.id = req.params.id;
  req.body.status = 0;
  return controller.updatePlayerStatus(req, res, next);
});

// Attendance Management (GET & POST)
router.get(API_ROUTES.admin.attendance, authenticate, requireAdmin, controller.getAttendance);
router.post(API_ROUTES.admin.attendance, authenticate, requireAdmin, controller.saveAttendance);
router.get(API_ROUTES.admin.attendanceItem, authenticate, requireAdmin, controller.getAttendance);
router.post(API_ROUTES.admin.attendanceItem, authenticate, requireAdmin, controller.saveAttendance);

// Fund Transfer from Admin (POST to Transfer & GET for History)
router.post(API_ROUTES.admin.fundTransfer, authenticate, requireAdmin, controller.transferFund);
router.get(API_ROUTES.admin.fundTransfer, authenticate, requireAdmin, controller.getFundTransferHistory);
router.get(API_ROUTES.admin.fundTransferHistory, authenticate, requireAdmin, controller.getFundTransferHistory);
router.get("/admin/fund-transfer/:id", authenticate, requireAdmin, controller.getFundTransferHistory);

// Share the main Veronova admin session with the player directory UI.
// The Horse Race module also exposes these operations under its own isolated admin session.
router.post("/admin/wallets/credit", authenticate, requireAdmin, HorseRaceAdminController.adjustUserBalance);
router.post("/admin/wallets/debit", authenticate, requireAdmin, HorseRaceAdminController.adjustUserBalance);
router.post("/admin/wallets/adjust", authenticate, requireAdmin, HorseRaceAdminController.adjustUserBalance);

// VIP Level Management (GET & POST)
router.get(API_ROUTES.admin.vipLevels, authenticate, requireAdmin, controller.getVipLevels);
router.post(API_ROUTES.admin.vipLevels, authenticate, requireAdmin, controller.saveVipLevel);
router.get(API_ROUTES.admin.vipLevelItem, authenticate, requireAdmin, controller.getVipLevels);
router.post(API_ROUTES.admin.vipLevelItem, authenticate, requireAdmin, controller.saveVipLevel);

// Login User IP Address & Today Login (Unified GET with limit, offset, and type)
router.get(API_ROUTES.admin.loginHistory, authenticate, requireAdmin, controller.getLoginHistory);
router.get("/admin/login-history/:id", authenticate, requireAdmin, controller.getLoginHistory);
router.get("/admin/today-logins", authenticate, requireAdmin, (req, res, next) => {
  req.query.type = "today";
  return controller.getLoginHistory(req, res, next);
});
router.get("/admin/login-user-ip", authenticate, requireAdmin, controller.getLoginHistory);

// MLM Levels (GET, POST add/update, PUT/PATCH update, DELETE)
router.get(API_ROUTES.admin.mlmLevels, authenticate, requireAdmin, controller.getMlmLevels);
router.post(API_ROUTES.admin.mlmLevels, authenticate, requireAdmin, controller.saveMlmLevel);
router.put("/admin/mlm-levels/:id", authenticate, requireAdmin, controller.saveMlmLevel);
router.patch("/admin/mlm-levels/:id", authenticate, requireAdmin, controller.saveMlmLevel);
router.delete("/admin/mlm-levels/:id", authenticate, requireAdmin, controller.deleteMlmLevel);
router.get(API_ROUTES.admin.mlmLevelUser, authenticate, requireAdmin, controller.getMlmLevels);

// Jhandi Munda Timer Configuration
router.get("/admin/jhandi-munda/timer", authenticate, requireAdmin, jhandiMundaController.getTimer);
router.post("/admin/jhandi-munda/timer", authenticate, requireAdmin, jhandiMundaController.updateTimer);
router.put("/admin/jhandi-munda/timer", authenticate, requireAdmin, jhandiMundaController.updateTimer);
router.get("/admin/jhandi-munda/bets", authenticate, requireAdmin, jhandiMundaController.adminLiveBets);
router.post("/admin/jhandi-munda/force", authenticate, requireAdmin, jhandiMundaController.adminSetForce);
router.post("/admin/jhandi-munda/control", authenticate, requireAdmin, jhandiMundaController.adminSetForce);

// Salary Management & Records (GET with search / user_id, pagination & POST to issue salary)
router.get(API_ROUTES.admin.salaryList, authenticate, requireAdmin, controller.getSalaryList);
router.post(API_ROUTES.admin.salaryList, authenticate, requireAdmin, controller.saveSalary);
router.get(API_ROUTES.admin.salaryUser, authenticate, requireAdmin, controller.getSalaryList);

// Offer Management (Unified GET for List & Single, POST for Add, Edit/Update & Delete)
router.get(API_ROUTES.admin.offers, authenticate, requireAdmin, controller.getOffers);
router.post(API_ROUTES.admin.offers, authenticate, requireAdmin, controller.saveOffer);
router.get(API_ROUTES.admin.offerItem, authenticate, requireAdmin, controller.getOffers);
router.post(API_ROUTES.admin.offerItem, authenticate, requireAdmin, controller.saveOffer);
router.delete(API_ROUTES.admin.offerItem, authenticate, requireAdmin, controller.saveOffer);
router.delete(API_ROUTES.admin.offers, authenticate, requireAdmin, controller.saveOffer);

// Offer Legacy Aliases (Laravel /offer, /offer/edit, /offer/update)
router.get("/admin/offer", authenticate.optional, controller.getOffers);
router.post("/admin/offer", authenticate.optional, controller.saveOffer);
router.get("/offer", authenticate.optional, controller.getOffers);
router.post("/offer", authenticate.optional, controller.saveOffer);
router.get("/offer/edit/:id", authenticate.optional, controller.getOffers);
router.put("/offer/update/:id", authenticate.optional, controller.saveOffer);
router.post("/offer/update/:id", authenticate.optional, controller.saveOffer);
router.post("/offer-update-:id", authenticate.optional, controller.saveOffer);

// Gift History & Management (Unified GET for List & Single, POST for Add, Edit/Update & Delete)
router.get(API_ROUTES.admin.gifts, authenticate, requireAdmin, controller.getGifts);
router.post(API_ROUTES.admin.gifts, authenticate, requireAdmin, controller.saveGift);
router.get(API_ROUTES.admin.giftItem, authenticate, requireAdmin, controller.getGifts);
router.post(API_ROUTES.admin.giftItem, authenticate, requireAdmin, controller.saveGift);
router.delete(API_ROUTES.admin.giftItem, authenticate, requireAdmin, controller.saveGift);
router.get(API_ROUTES.admin.giftHistory, authenticate, requireAdmin, controller.getGifts);

// Gift Legacy Aliases (Laravel /gift-index, /gift-store, /giftredeemed, etc.)
router.get("/admin/gift-redeemed", authenticate.optional, controller.getGiftRedeemedList);
router.get("/giftredeemed", authenticate.optional, controller.getGiftRedeemedList);
router.get("/gift_redeemed", authenticate.optional, controller.getGiftRedeemedList);
router.get("/gift-redeemed", authenticate.optional, controller.getGiftRedeemedList);
router.get("/gift-index", authenticate.optional, controller.getGifts);
router.get("/gift_index", authenticate.optional, controller.getGifts);
router.post("/gift-store", authenticate.optional, controller.saveGift);
router.post("/gift_store", authenticate.optional, controller.saveGift);
router.get("/delete-gift/:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id, action: "delete" };
  return controller.saveGift(req, res, next);
});
router.post("/delete-gift/:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id, action: "delete" };
  return controller.saveGift(req, res, next);
});
router.get("/delete-gift-:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id, action: "delete" };
  return controller.saveGift(req, res, next);
});
router.post("/gift.update/:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id };
  return controller.saveGift(req, res, next);
});
router.post("/gift-update-:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id };
  return controller.saveGift(req, res, next);
});
router.post("/gift/update/:id", authenticate.optional, (req, res, next) => {
  req.body = { ...req.body, id: req.params.id };
  return controller.saveGift(req, res, next);
});

// Activity & Banner Management (Unified GET for List & Single, POST/PUT/PATCH for Add & Edit, DELETE for Delete)
router.get(API_ROUTES.admin.banners, authenticate, requireAdmin, controller.getBanners);
router.post(API_ROUTES.admin.banners, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.get(API_ROUTES.admin.bannerItem, authenticate, requireAdmin, controller.getBanners);
router.post(API_ROUTES.admin.bannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.put(API_ROUTES.admin.bannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.patch(API_ROUTES.admin.bannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.delete(API_ROUTES.admin.bannerItem, authenticate, requireAdmin, controller.saveBanner);
router.delete(API_ROUTES.admin.banners, authenticate, requireAdmin, controller.saveBanner);

router.get(API_ROUTES.admin.activityBanners, authenticate, requireAdmin, controller.getBanners);
router.post(API_ROUTES.admin.activityBanners, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.get(API_ROUTES.admin.activityBannerItem, authenticate, requireAdmin, controller.getBanners);
router.post(API_ROUTES.admin.activityBannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.put(API_ROUTES.admin.activityBannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.patch(API_ROUTES.admin.activityBannerItem, authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.delete(API_ROUTES.admin.activityBannerItem, authenticate, requireAdmin, controller.saveBanner);
router.delete(API_ROUTES.admin.activityBanners, authenticate, requireAdmin, controller.saveBanner);

// Payment Limits Management (Unified GET for List & Single, POST for Add, Edit/Update & Delete)
router.get(API_ROUTES.admin.paymentLimits, authenticate, requireAdmin, controller.getPaymentLimits);
router.post(API_ROUTES.admin.paymentLimits, authenticate, requireAdmin, controller.savePaymentLimit);
router.get(API_ROUTES.admin.paymentLimitItem, authenticate, requireAdmin, controller.getPaymentLimits);
router.post(API_ROUTES.admin.paymentLimitItem, authenticate, requireAdmin, controller.savePaymentLimit);
router.delete(API_ROUTES.admin.paymentLimitItem, authenticate, requireAdmin, controller.savePaymentLimit);
router.delete(API_ROUTES.admin.paymentLimits, authenticate, requireAdmin, controller.savePaymentLimit);

// Deposit Management (Pending, Success, Reject & All Deposits)
router.get(API_ROUTES.admin.depositsPending, authenticate, requireAdmin, controller.getPendingDeposits);
router.get(API_ROUTES.admin.depositsSuccess, authenticate, requireAdmin, controller.getSuccessDeposits);
router.get(API_ROUTES.admin.depositsReject, authenticate, requireAdmin, controller.getRejectDeposits);
router.get(API_ROUTES.admin.deposits, authenticate, requireAdmin, controller.getDeposits);
router.get(API_ROUTES.admin.depositItem, authenticate, requireAdmin, controller.getDeposits);
router.post(API_ROUTES.admin.depositStatus, authenticate, requireAdmin, controller.updateDepositStatus);
router.put(API_ROUTES.admin.depositStatus, authenticate, requireAdmin, controller.updateDepositStatus);
router.patch(API_ROUTES.admin.depositStatus, authenticate, requireAdmin, controller.updateDepositStatus);
router.post(API_ROUTES.admin.deposits, authenticate, requireAdmin, controller.updateDepositStatus);
router.post("/admin/deposits/status", authenticate, requireAdmin, controller.updateDepositStatus);

// Withdrawal Management (Pending, Approved, Reject & All Withdrawals)
router.get(API_ROUTES.admin.withdrawalsPending, authenticate, requireAdmin, controller.getPendingWithdrawals);
router.get(API_ROUTES.admin.withdrawalsApproved, authenticate, requireAdmin, controller.getApprovedWithdrawals);
router.get(API_ROUTES.admin.withdrawalsReject, authenticate, requireAdmin, controller.getRejectWithdrawals);
router.get(API_ROUTES.admin.withdrawals, authenticate, requireAdmin, controller.getWithdrawals);
router.get(API_ROUTES.admin.withdrawalItem, authenticate, requireAdmin, controller.getWithdrawals);
router.post(API_ROUTES.admin.withdrawalItem, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.put(API_ROUTES.admin.withdrawalItem, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.patch(API_ROUTES.admin.withdrawalItem, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.post(API_ROUTES.admin.withdrawalStatus, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.put(API_ROUTES.admin.withdrawalStatus, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.patch(API_ROUTES.admin.withdrawalStatus, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.post(API_ROUTES.admin.withdrawals, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.put(API_ROUTES.admin.withdrawals, authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.post("/admin/withdrawals/status", authenticate, requireAdmin, controller.updateWithdrawalStatus);
router.put("/admin/withdrawals/status", authenticate, requireAdmin, controller.updateWithdrawalStatus);

// Support Setting Management (Unified GET for List & Single, POST for Add, Edit/Update & Delete)
router.get(API_ROUTES.admin.supportSettings, authenticate.optional, controller.getSupportSettings);
router.post(API_ROUTES.admin.supportSettings, authenticate.optional, controller.saveSupportSetting);
router.get(API_ROUTES.admin.supportSettingItem, authenticate.optional, controller.getSupportSettings);
router.post(API_ROUTES.admin.supportSettingItem, authenticate.optional, controller.saveSupportSetting);
router.delete(API_ROUTES.admin.supportSettingItem, authenticate.optional, controller.saveSupportSetting);
router.delete(API_ROUTES.admin.supportSettings, authenticate.optional, controller.saveSupportSetting);

// Support Setting Aliases (matching Laravel routes & convenient endpoints)
router.get("/support_setting", authenticate.optional, controller.getSupportSettings);
router.get("/support-setting", authenticate.optional, controller.getSupportSettings);
router.get("/admin/support_setting", authenticate.optional, controller.getSupportSettings);
router.get("/admin/support-setting", authenticate.optional, controller.getSupportSettings);
router.get("/admin/support", authenticate.optional, controller.getSupportSettings);

router.post("/support-store", authenticate.optional, controller.saveSupportSetting);
router.post("/support_store", authenticate.optional, controller.saveSupportSetting);
router.post("/supportsetting-store", authenticate.optional, controller.saveSupportSetting);
router.post("/supportsetting_store", authenticate.optional, controller.saveSupportSetting);
router.post("/admin/support-setting", authenticate.optional, controller.saveSupportSetting);
router.post("/admin/support_setting", authenticate.optional, controller.saveSupportSetting);

router.post("/supportsetting-update-:id", authenticate.optional, controller.saveSupportSetting);
router.post("/supportsetting-update/:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-setting-update-:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-setting-update/:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-update-:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-update/:id", authenticate.optional, controller.saveSupportSetting);
router.put("/admin/support-settings/:id", authenticate.optional, controller.saveSupportSetting);
router.put("/admin/support-setting/:id", authenticate.optional, controller.saveSupportSetting);
router.patch("/admin/support-settings/:id", authenticate.optional, controller.saveSupportSetting);
router.patch("/admin/support-setting/:id", authenticate.optional, controller.saveSupportSetting);

router.delete("/admin/support-setting/:id", authenticate.optional, controller.saveSupportSetting);
router.get("/supportsetting-delete-:id", authenticate.optional, controller.saveSupportSetting);
router.post("/supportsetting-delete-:id", authenticate.optional, controller.saveSupportSetting);
router.get("/supportsetting-delete/:id", authenticate.optional, controller.saveSupportSetting);
router.post("/supportsetting-delete/:id", authenticate.optional, controller.saveSupportSetting);
router.get("/support-delete-:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-delete-:id", authenticate.optional, controller.saveSupportSetting);
router.get("/support-delete/:id", authenticate.optional, controller.saveSupportSetting);
router.post("/support-delete/:id", authenticate.optional, controller.saveSupportSetting);

// Aviator Management & Live Telemetry (TOTAL BET, TOTAL CASHOUT, Period No, Players Online, Drop History)
router.get(API_ROUTES.admin.aviatorTelemetry, controller.getAviatorTelemetry);
router.get(API_ROUTES.admin.aviatorDrops, controller.getAviatorDrops);
router.get(API_ROUTES.admin.aviator, controller.getAviatorTelemetry);

// Convenient aliases
router.get("/admin/aviator-telemetry", controller.getAviatorTelemetry);
router.get("/admin/aviator/drop-history", controller.getAviatorDrops);
router.get("/admin/aviator-drops", controller.getAviatorDrops);
router.get("/admin/aviator/overview", controller.getAviatorTelemetry);
router.get("/admin/support-setting", authenticate, requireAdmin, controller.getSupportSettings);
router.post("/admin/support-setting", authenticate, requireAdmin, controller.saveSupportSetting);
router.get("/admin/withdrawal/pending", authenticate, requireAdmin, controller.getPendingWithdrawals);
router.get("/admin/withdrawal/approved", authenticate, requireAdmin, controller.getApprovedWithdrawals);
router.get("/admin/withdrawals/success", authenticate, requireAdmin, controller.getApprovedWithdrawals);
router.get("/admin/withdrawal/reject", authenticate, requireAdmin, controller.getRejectWithdrawals);
router.get("/admin/withdrawals/rejected", authenticate, requireAdmin, controller.getRejectWithdrawals);
router.get("/admin/withdrawal", authenticate, requireAdmin, controller.getWithdrawals);
router.get("/admin/deposit/pending", authenticate, requireAdmin, controller.getPendingDeposits);
router.get("/admin/deposit/success", authenticate, requireAdmin, controller.getSuccessDeposits);
router.get("/admin/deposit/reject", authenticate, requireAdmin, controller.getRejectDeposits);
router.get("/admin/deposits/rejected", authenticate, requireAdmin, controller.getRejectDeposits);
router.get("/admin/deposit", authenticate, requireAdmin, controller.getDeposits);
router.get("/admin/payment-limit", authenticate, requireAdmin, controller.getPaymentLimits);
router.post("/admin/payment-limit", authenticate, requireAdmin, controller.savePaymentLimit);
router.get("/admin/activity-banner", authenticate, requireAdmin, controller.getBanners);
router.post("/admin/activity-banner", authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.get("/admin/sliders", authenticate, requireAdmin, controller.getBanners);
router.post("/admin/sliders", authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.get("/admin/sliders/:id", authenticate, requireAdmin, controller.getBanners);
router.post("/admin/sliders/:id", authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.put("/admin/sliders/:id", authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.patch("/admin/sliders/:id", authenticate, requireAdmin, uploadBannerImage, controller.saveBanner);
router.delete("/admin/sliders/:id", authenticate, requireAdmin, controller.saveBanner);
router.delete("/admin/sliders", authenticate, requireAdmin, controller.saveBanner);

// Public Slider & Banner Endpoints for Frontend (Homepage, slider carousel, activity popups)
router.get("/banners", controller.getBanners);
router.get("/sliders", controller.getBanners);
router.get("/activity-banners", controller.getBanners);
router.get("/banners/:id", controller.getBanners);
router.get("/sliders/:id", controller.getBanners);
router.get("/slider_image_view", controller.sliderImageView);
router.post("/slider_image_view", controller.sliderImageView);
router.get("/slider-image-view", controller.sliderImageView);
router.get("/slider_view", controller.sliderImageView);
router.get("/admin/gift-history", authenticate, requireAdmin, controller.getGifts);
router.post("/admin/add-gift", authenticate, requireAdmin, controller.saveGift);
router.get("/admin/mlm-salary", authenticate, requireAdmin, controller.getSalaryList);
router.post("/admin/players/status", authenticate, requireAdmin, controller.updatePlayerStatus);
router.post("/admin/players/quick-add", authenticate, requireAdmin, controller.quickAddPlayer);
router.post("/admin/players/:id/suspend", authenticate, requireAdmin, controller.suspendPlayer);
router.post("/admin/players/:id/unsuspend", authenticate, requireAdmin, controller.unsuspendPlayer);

// Chicken Road Admin History & Management
router.get("/admin/chicken/history", authenticate.optional, chickenController.adminHistory);
router.get("/admin/chicken/bets", authenticate.optional, chickenController.adminHistory);
router.get("/admin/chicken-bets", authenticate.optional, chickenController.adminHistory);
router.get("/admin/chicken", authenticate.optional, chickenController.adminHistory);

// Stack Tower Admin Stats & Control (Drop Obstacle)
router.get("/admin/stack-tower/stats", authenticate.optional, stackTowerController.adminStats);
router.post("/admin/stack-tower/stats", authenticate.optional, stackTowerController.adminStats);
router.get("/admin/stack_tower_stats", authenticate.optional, stackTowerController.adminStats);
router.post("/admin/stack_tower_stats", authenticate.optional, stackTowerController.adminStats);
router.post("/admin/stack-tower/drop-obstacle", authenticate.optional, stackTowerController.dropObstacle);
router.post("/admin/stack_tower_drop_obstacle", authenticate.optional, stackTowerController.dropObstacle);

// Stack Tower Live / Active Players & Bets
router.get("/admin/stack-tower/active-players", authenticate.optional, stackTowerController.activeBets);
router.get("/admin/stack-tower/active-bets", authenticate.optional, stackTowerController.activeBets);
router.get("/admin/stack-tower/live", authenticate.optional, stackTowerController.activeBets);
router.get("/admin/stack-tower/active", authenticate.optional, stackTowerController.activeBets);
router.get("/admin/stack-tower/rounds", authenticate.optional, stackTowerController.activeBets);
router.get("/stack-tower/admin/active-players", authenticate.optional, stackTowerController.activeBets);
router.get("/stack-tower/admin/rounds", authenticate.optional, stackTowerController.activeBets);
router.get("/stack-tower/active-bets", authenticate.optional, stackTowerController.activeBets);
router.get("/stack-tower/live", authenticate.optional, stackTowerController.activeBets);
router.get("/stack-tower/active", authenticate.optional, stackTowerController.activeBets);

// Plinko Arcade Admin Management
router.get("/admin/plinko/settings", authenticate.optional, plinkoController.adminGetSettings);
router.post("/admin/plinko/settings", authenticate.optional, plinkoController.adminUpdateSettings);
router.post("/admin/plinko/control", authenticate.optional, plinkoController.adminSetControl);
router.get("/admin/plinko/bets", authenticate.optional, plinkoController.adminGetBets);
router.get("/admin/plinko/dashboard", authenticate.optional, plinkoController.adminGetDashboard);
router.get("/admin/plinko_settings", authenticate.optional, plinkoController.adminGetSettings);
router.post("/admin/plinko_settings", authenticate.optional, plinkoController.adminUpdateSettings);
router.post("/admin/plinko_control", authenticate.optional, plinkoController.adminSetControl);
router.get("/admin/plinko_bets", authenticate.optional, plinkoController.adminGetBets);
router.get("/admin/plinko_dashboard", authenticate.optional, plinkoController.adminGetDashboard);

// Feedbacks Admin Management
router.get("/admin/feedbacks", authenticate.optional, controller.getFeedbacks);
router.get("/admin/feedbacks/:id", authenticate.optional, controller.getFeedbacks);
router.get("/admin/feedback", authenticate.optional, controller.getFeedbacks);
router.get("/admin/feedback/:id", authenticate.optional, controller.getFeedbacks);
router.put("/admin/feedbacks/:id", authenticate.optional, controller.updateFeedback);
router.post("/admin/feedbacks/:id", authenticate.optional, controller.updateFeedback);
router.patch("/admin/feedbacks/:id", authenticate.optional, controller.updateFeedback);
router.put("/admin/feedback/:id", authenticate.optional, controller.updateFeedback);
router.post("/admin/feedback/:id", authenticate.optional, controller.updateFeedback);
router.patch("/admin/feedback/:id", authenticate.optional, controller.updateFeedback);
router.post("/admin/feedback/update/:id", authenticate.optional, controller.updateFeedback);
router.post("/admin/feedback/:id/update", authenticate.optional, controller.updateFeedback);
router.post("/feedback-update-:id", authenticate.optional, controller.updateFeedback);
router.post("/feedback-update/:id", authenticate.optional, controller.updateFeedback);
router.delete("/admin/feedback/:id", authenticate.optional, controller.deleteFeedback);
router.delete("/admin/feedbacks/:id", authenticate.optional, controller.deleteFeedback);
router.post("/admin/feedbacks/:id/delete", authenticate.optional, controller.deleteFeedback);
router.get("/admin/feedbacks/:id/delete", authenticate.optional, controller.deleteFeedback);
router.get("/feedback-delete-:id", authenticate.optional, controller.deleteFeedback);
router.post("/feedback-delete-:id", authenticate.optional, controller.deleteFeedback);
router.delete("/feedback-delete-:id", authenticate.optional, controller.deleteFeedback);
router.get("/feedback-delete/:id", authenticate.optional, controller.deleteFeedback);
router.post("/feedback-delete/:id", authenticate.optional, controller.deleteFeedback);
router.delete("/feedback-delete/:id", authenticate.optional, controller.deleteFeedback);

// Demo Users Management
router.get("/admin/demo-users", authenticate.optional, controller.getDemoUsers);
router.post("/admin/demo-users", authenticate.optional, controller.createDemoUser);
router.get("/admin/demo-users/:id", authenticate.optional, controller.getDemoUsers);
router.put("/admin/demo-users/:id", authenticate.optional, controller.updateDemoUser);
router.post("/admin/demo-users/:id", authenticate.optional, controller.updateDemoUser);
router.patch("/admin/demo-users/:id", authenticate.optional, controller.updateDemoUser);

// Demo user aliases & legacy routes (matching Laravel /system_user etc.)
router.get("/admin/demo_users", authenticate.optional, controller.getDemoUsers);
router.post("/admin/demo_users", authenticate.optional, controller.createDemoUser);
router.get("/admin/demo_user", authenticate.optional, controller.getDemoUsers);
router.post("/admin/demo_user", authenticate.optional, controller.createDemoUser);
router.get("/system_user", authenticate.optional, controller.getDemoUsers);
router.post("/system_user", authenticate.optional, controller.createDemoUser);
router.post("/demo-user/create", authenticate.optional, controller.createDemoUser);
router.get("/demo-users", authenticate.optional, controller.getDemoUsers);
router.post("/demo-users", authenticate.optional, controller.createDemoUser);
router.get("/demo_users", authenticate.optional, controller.getDemoUsers);
router.post("/demo_users", authenticate.optional, controller.createDemoUser);
router.post("/demo_user", authenticate.optional, controller.createDemoUser);
router.get("/demo_user", authenticate.optional, controller.getDemoUsers);

// Demo user wallet management (Add & Subtract funds)
router.post("/admin/demo-users/:id/wallet", authenticate.optional, controller.updateDemoUserWallet);
router.post("/admin/demo-users/:id/wallet/add", authenticate.optional, controller.updateDemoUserWallet);
router.post("/admin/demo-users/:id/wallet/subtract", authenticate.optional, controller.updateDemoUserWallet);
router.post("/wallet/store/:id", authenticate.optional, controller.updateDemoUserWallet);
router.post("/wallet-store-:id", authenticate.optional, controller.updateDemoUserWallet);
router.post("/wallet/subtract/:id", authenticate.optional, controller.updateDemoUserWallet);
router.post("/wallet-subtract-:id", authenticate.optional, controller.updateDemoUserWallet);

module.exports = router;
