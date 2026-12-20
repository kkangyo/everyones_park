import { randomBytes } from "node:crypto";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import {
  API,
  DEFAULT_APPEARANCE,
  FACES,
  OUTFITS,
  checkNicknameFormat,
  readAppearance,
  nicknameKey,
  normalizeNickname,
  type ApiError,
  type AuthUser,
  type ChangeNicknameResponse,
  type IceRaceRankingResponse,
  ICE_RACE_RANKING_TOP,
  type GuestLoginResponse,
  type NicknameCheckResponse,
  type RandomNicknameResponse,
} from "@park/shared";
import { LoginLimiter } from "../auth/loginLimiter";
import { hashPin, verifyPin } from "../auth/pin";
import { issueToken, verifyToken } from "../auth/token";
import type { Database, User } from "../db";
import { createLogger } from "../logger";
import { isBannedNickname } from "../nickname/filter";
import { randomNickname } from "../nickname/random";
import { onlineNicknameOwner, renamePlayer } from "../rooms/ParkRoom";

const log = createLogger("api");

const SWEEP_INTERVAL_MS = 60_000;

function sendError(res: Response, status: number, body: ApiError): void {
  res.status(status).json(body);
}

/** 프록시(Caddy·Vite) 뒤에서도 실제 접속 IP. index.ts 의 trust proxy 설정을 따른다 */
function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

/** 손님 비밀값: 브라우저만 안다. 예전 4자리 PIN 은 이보다 짧아서, 들어올 때 이걸로 바꿔 준다 */
const SECRET_BYTES = 32;
const newSecret = () => randomBytes(SECRET_BYTES).toString("base64url");

/** 계정 API: 손님 입장, 닉네임 추천·확인·바꾸기 */
export function apiRouter(db: Database, limiter = new LoginLimiter()): Router {
  const router = Router();
  router.use(express.json({ limit: "2kb" }));
  setInterval(() => limiter.sweep(), SWEEP_INTERVAL_MS).unref();

  const isTaken = async (key: string) => (await db.users.findByNicknameKey(key)) !== undefined;
  /** 지금 접속한 다른 사람이 쓰는 닉네임인지 (exceptUserId: 나 자신은 빼고) */
  const isOnlineTaken = (key: string, exceptUserId?: number) => {
    const owner = onlineNicknameOwner(key);
    return owner !== undefined && owner !== exceptUserId;
  };
  /** 접속한 사람·저장된 계정 어디에도 없는 랜덤 닉네임 */
  const pickRandomNickname = () => randomNickname(async (key) => isOnlineTaken(key) || (await isTaken(key)) || isBannedNickname(key));

  /**
   * 손님 입장: 브라우저가 기억한 계정(userId + 비밀값)으로 들어온다. 없거나 맞지 않으면 랜덤 이름으로 새로 만든다.
   * 기억한 이름을 지금 다른 사람이 접속해서 쓰고 있으면 랜덤 이름으로 바꿔서 들어온다 (같은 계정의 다른 창은 중복이 아니다)
   */
  router.post(API.guest, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ip = clientIp(req);
    const lockedMs = limiter.lockedFor([`ip:${ip}`]);
    if (lockedMs > 0) return sendError(res, 429, { error: "LOCKED", retryAfterSec: Math.ceil(lockedMs / 1000) });

    let user: User | undefined;
    let secret: string | undefined;
    if (typeof body.secret === "string" && body.secret.length <= 128) {
      const found =
        typeof body.userId === "number" ? await db.users.findById(body.userId)
        : typeof body.nickname === "string" ? await db.users.findByNicknameKey(nicknameKey(body.nickname))
        : undefined;
      if (found && (await verifyPin(found.pinHash, body.secret))) {
        user = found;
        // 예전 PIN(4자리)이면 긴 비밀값으로 바꾼다
        if (body.secret.length < SECRET_BYTES) {
          secret = newSecret();
          await db.users.updatePinHash(user.id, await hashPin(secret));
        }
      } else if (found) {
        limiter.fail([`ip:${ip}`]);
      }
    }

    let created = false;
    if (!user) {
      const a = readAppearance(body) ?? DEFAULT_APPEARANCE;
      const nickname = await pickRandomNickname();
      secret = newSecret();
      user = await db.users.create({ nickname, nicknameKey: nicknameKey(nickname), pinHash: await hashPin(secret), gender: a.gender, face: a.face, outfit: a.outfit });
      created = true;
      log.info(`guest created #${user.id} "${nickname}" from ${ip}`);
    }

    let renamedFrom: string | undefined;
    if (isOnlineTaken(user.nicknameKey, user.id)) {
      renamedFrom = user.nickname;
      const nickname = await pickRandomNickname();
      await db.users.updateNickname(user.id, nickname, nicknameKey(nickname));
      renamePlayer(user.id, nickname);
      user = { ...user, nickname, nicknameKey: nicknameKey(nickname) };
      log.info(`guest #${user.id} "${renamedFrom}" is online elsewhere → "${nickname}"`);
    }

    const authUser = toAuthUser(user);
    const response: GuestLoginResponse = { token: issueToken(authUser), user: authUser, created, secret, renamedFrom };
    res.json(response);
  });

  router.get(API.randomNickname, async (_req, res) => {
    const nickname = await pickRandomNickname();
    const response: RandomNicknameResponse = { nickname };
    res.json(response);
  });

  /** 이름 바꾸기 입력 중 안내용: 지금 접속한 사람이 쓰는 닉네임인지. 쓸 수 없는 닉네임이면 그 오류 */
  router.get(API.checkNickname, async (req, res) => {
    if (typeof req.query.name !== "string") return sendError(res, 400, { error: "BAD_REQUEST" });
    const nickname = normalizeNickname(req.query.name);
    const formatError = checkNicknameFormat(nickname);
    if (formatError) return sendError(res, 400, { error: formatError });
    if (isBannedNickname(nickname)) return sendError(res, 400, { error: "NICKNAME_BANNED" });
    const response: NicknameCheckResponse = { online: isOnlineTaken(nicknameKey(nickname)) };
    res.json(response);
  });

  /** 얼음썰매 레이스 랭킹 (8-20): 상위 ICE_RACE_RANKING_TOP 명, 토큰이 있으면 내 기록도 */
  router.get(API.iceRaceRanking, async (req, res) => {
    const auth = verifyToken(req.headers.authorization?.replace(/^Bearer /, ""));
    const [top, me, total] = await Promise.all([db.races.top(ICE_RACE_RANKING_TOP), auth ? db.races.mine(auth.userId) : null, db.races.count()]);
    const response: IceRaceRankingResponse = { top, me, total };
    res.json(response);
  });

  /** 이름 바꾸기 (설정창): 로그인 토큰으로 본인 확인. 지금 접속한 다른 사람이 쓰는 닉네임이면 NICKNAME_TAKEN */
  router.post(API.changeNickname, async (req, res) => {
    const auth = verifyToken(req.headers.authorization?.replace(/^Bearer /, ""));
    const user = auth ? await db.users.findById(auth.userId) : undefined;
    if (!user) return sendError(res, 401, { error: "UNAUTHORIZED" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.nickname !== "string") return sendError(res, 400, { error: "BAD_REQUEST" });

    const nickname = normalizeNickname(body.nickname);
    const formatError = checkNicknameFormat(nickname);
    if (formatError) return sendError(res, 400, { error: formatError });
    if (isBannedNickname(nickname)) return sendError(res, 400, { error: "NICKNAME_BANNED" });
    const key = nicknameKey(nickname);
    if (isOnlineTaken(key, user.id)) return sendError(res, 409, { error: "NICKNAME_TAKEN" });
    await db.users.updateNickname(user.id, nickname, key);
    log.info(`rename #${user.id} "${user.nickname}" → "${nickname}" from ${clientIp(req)}`);
    renamePlayer(user.id, nickname);
    const authUser = toAuthUser({ ...user, nickname, nicknameKey: key });
    const response: ChangeNicknameResponse = { token: issueToken(authUser), user: authUser };
    res.json(response);
  });

  // JSON 형식 오류(400)와 예상하지 못한 오류(500)도 같은 형태로 돌려준다
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status;
    if (status && status >= 400 && status < 500) return sendError(res, status, { error: "BAD_REQUEST" });
    log.error("api error", err);
    sendError(res, 500, { error: "SERVER_ERROR" });
  });

  return router;
}

function toAuthUser(user: User): AuthUser {
  // 저장된 얼굴·옷이 나중에 목록에서 빠졌으면 그 성별의 기본값으로
  const a = readAppearance(user) ?? { gender: user.gender, face: FACES[user.gender][0]!, outfit: OUTFITS[user.gender][0]! };
  return { userId: user.id, nickname: user.nickname, gender: a.gender, face: a.face, outfit: a.outfit };
}
