import { Server } from "@colyseus/core";
import { monitor } from "@colyseus/monitor";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ROOM_NAME } from "@park/shared";
import { config } from "./config";
import { openDatabase } from "./db";
import { createLogger } from "./logger";
import { adminRouter } from "./http/admin";
import { apiRouter } from "./http/api";
import { channelsRouter } from "./http/channels";
import { healthRouter } from "./http/health";
import { statsRouter } from "./http/stats";
import { loadParkMap } from "./map";
import { ParkRoom } from "./rooms/ParkRoom";
import { StatsService } from "./systems/stats";
import { AnimalNames } from "./systems/animalNames";
import { BondTickets } from "./systems/bondTickets";

const log = createLogger("server");

const map = loadParkMap();
log.info(`map loaded: ${map.grid.cols}x${map.grid.rows} tiles, entrance (${map.entrance.x}, ${map.entrance.y}), trucks ${map.trucks.length}`);

const db = openDatabase({ path: config.dbPath });
log.info(`database: ${config.dbPath}`);
const stats = new StatsService(db.stats);
if (!config.adminKey) log.info("admin API disabled (ADMIN_KEY not set)");

const server = new Server({
  transport: new WebSocketTransport(),
  greet: false,
  express: (app) => {
    // Caddy·Vite 프록시가 같은 컴퓨터에서 넘겨 주므로, 그 경우에만 X-Forwarded-For 의 IP 를 믿는다 (로그인 시도 제한 기준)
    app.set("trust proxy", "loopback");
    app.use((req, _res, next) => {
      log.debug(`${req.method} ${req.url}`);
      next();
    });
    app.use(healthRouter);
    app.use(apiRouter(db));
    app.use(channelsRouter);
    app.use(statsRouter(stats));
    app.use(adminRouter(stats));
    // 방 목록·접속자 확인용 관리 화면. 운영에서는 끈다 (나중에 관리자 키로 보호해서 켤 수 있음)
    if (!config.isProduction) app.use("/monitor", monitor());
  },
});

// 동물 이름은 모든 채널이 같이 쓴다 (서버 하나에 하나)
const names = new AnimalNames(db.names);
// 1일 단짝권: 30초마다 끝난 것 정리 (단짝권으로 지은 이름 되돌리기)
const bonds = new BondTickets(db.bonds, names);
setInterval(() => bonds.sweep(), 30_000).unref();
// 임시 손님 이름: 저장된 계정 이름과 겹치지 않게
const nicknameTaken = async (key: string) => (await db.users.findByNicknameKey(key)) !== undefined;
server.define(ROOM_NAME, ParkRoom, { map, stats, races: db.races, dex: db.dex, affection: db.affection, names, bonds, nicknameTaken });

// Ctrl+C / SIGTERM 은 Colyseus 가 받아서 방을 정리한 뒤 종료한다
server.onShutdown(async () => {
  log.info("shutting down");
  await db.close();
});

await server.listen(config.port);
log.info(`listening on :${config.port} (env=${config.nodeEnv}, log=${config.logLevel}, maxClients=${config.maxClients})`);
