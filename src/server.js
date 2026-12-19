"use strict";

const { Server } = require("socket.io");
const app = require("./app");
const config = require("./config");
const { createAviatorSocket } = require("./modules/aviator/aviator.socket");
const { createWingoSocket } = require("./modules/wingo/wingo.socket");
const { createStackTowerSocket } = require("./modules/stackTower/stackTower.socket");
const { createPlinkoSocket } = require("./modules/plinko/plinko.socket");
const { createDragonTigerSocket } = require("./modules/dragonTiger/dragonTiger.socket");
const { createSevenUpDownSocket } = require("./modules/sevenUpDown/sevenUpDown.socket");
const { createJhandiMundaSocket } = require("./modules/jhandiMunda/jhandiMunda.socket");
const { socketService: horseRaceSocketService } = require("./modules/horseRace/services/socket.service");
const { raceEngine: horseRaceEngine } = require("./modules/horseRace/services/raceEngine");
const { isHorseDatabaseConfigured } = require("./modules/horseRace/config/database");
const { ensureAllTables } = require("./config/schemaBootstrap");
const { createAndarBaharSocket } = require("./modules/andarBahar/andarBahar.socket");
const andarBaharSocket = createAndarBaharSocket(io);
// ... httpServer.on("close", ...) ke andar:
if (andarBaharSocket) andarBaharSocket.stop();

process.on("unhandledRejection", (reason) => {
  console.error("[Process] Unhandled Rejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("[Process] Uncaught Exception:", error);
});

const httpServer = app.listen(config.port, async () => {
  console.log(`Veronova API listening on port ${config.port}`);
  try {
    await ensureAllTables();
    horseRaceEngine.start();
  } catch (error) {
    console.error("[Startup] Initialization error:", error.message);
  }
});

httpServer.on("error", (error) => {
  console.error(`[HTTP Server Error] ${error.code || "ERROR"}: ${error.message}`);
});

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

io.engine.on("connection_error", (err) => {
  console.error(`[Socket.IO] Engine connection error (${err.code}): ${err.message}`);
});
const aviatorSocket = createAviatorSocket(io);
const wingoSocket = createWingoSocket(io);
const stackTowerSocket = createStackTowerSocket(io);
const plinkoSocket = createPlinkoSocket(io);
const dragonTigerSocket = createDragonTigerSocket(io);
const sevenUpDownSocket = createSevenUpDownSocket(io);
const jhandiMundaSocket = createJhandiMundaSocket(io);
horseRaceSocketService.initialize(io);

httpServer.on("close", () => {
  aviatorSocket.stop();
  wingoSocket.stop();
  if (stackTowerSocket) stackTowerSocket.stop();
  if (plinkoSocket) plinkoSocket.stop();
  if (dragonTigerSocket) dragonTigerSocket.stop();
  if (sevenUpDownSocket) sevenUpDownSocket.stop();
  if (jhandiMundaSocket) jhandiMundaSocket.stop();
  horseRaceSocketService.stop();
  horseRaceEngine.stop();
});
