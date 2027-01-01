import "../websocket-runtime";
import { Room, ServerError, type AuthContext, type Client } from "@colyseus/core";
import {
  ANNOUNCE_MAX_LENGTH,
  CLOSE_CODE,
  JOIN_ERROR_BANNED,
  HANDS_MAX,
  MSG,
  RECONNECT_GRACE_SEC,
  TICK_MS,
  TICK_SEC,
  affectionLevel,
  favoriteTreat,
  AFFECTION_LEVELS,
  facingFromInput,
  isBlockedTile,
  isLookKey,
  ENTRANCE_FACING,
  isMoving,
  step,
  tileCenter,
  tileOf,
  nicknameKey,
  treatIndex,
  type AnnounceMessage,
  type DexMessage,
  type NameAnimalResult,
  type BondMessage,
  type AuthUser,
  type Axis,
  type Facing,
  type InputMessage,
  type NoticeMessage,
  type Vec2,
} from "@park/shared";
import { verifyToken } from "../auth/token";
import { config } from "../config";
import { createLogger } from "../logger";
import type { AffectionRepo, AnimalNameRow, DexRepo, RaceRepo } from "../db";
import { AffectionSystem } from "../systems/affection";
import type { AnimalNames } from "../systems/animalNames";
import type { BondTickets } from "../systems/bondTickets";
import type { ParkMap } from "../map";
import { ParkState, PlayerState } from "../schema/ParkState";
import { DogSystem } from "../systems/dogs";
import { CatSystem } from "../systems/cats";
import { PetHouseRooms } from "../systems/petHouses";
import { EmoteSystem } from "../systems/emotes";
import { HandsSystem } from "../systems/hands";
import { RateLimiter } from "../systems/rateLimit";
import type { StatsService } from "../systems/stats";
import { SeatSystem } from "../systems/seats";
import { SnowSystem } from "../systems/snow";
import { SledSystem } from "../systems/sleds";
import { TruckSystem } from "../systems/truck";
import { NpcSystem } from "../systems/npcs";
import { randomNickname } from "../nickname/random";
import { isBannedNickname } from "../nickname/filter";

const log = createLogger("room");

/**
 * 사람별 입력 대기열 최대 길이. 이보다 많이 쌓이면 (너무 빨리 보내거나 서버가 오래 멈춤) 오래된 것부터 버린다.
 * 10개 = 500ms 분량
 */
const MAX_QUEUED_INPUTS = 10;
/**
 * 입력 처리 몫(크레딧): 틱마다 사람별로 1씩 쌓이고, 입력 하나를 처리할 때 1씩 쓴다. 이만큼까지 모아 둘 수 있다.
 * 네트워크가 잠깐 막혔다가 입력이 한꺼번에 도착하면 모아 둔 몫으로 따라잡는다.
 * (틱당 1개만 처리하면 보내는 속도와 처리 속도가 같아서 한 번 쌓인 대기열이 영영 줄지 않는다)
 * 길게 보면 처리하는 입력 수가 틱 수를 넘지 않으므로 빨리 보내서 빨라지는 것은 막힌다
 */
const MAX_INPUT_CREDIT = MAX_QUEUED_INPUTS;
/** 밀린 입력을 따라잡을 때 한 틱에 한 사람의 입력을 최대 몇 개까지 처리하는지 */
const MAX_INPUTS_PER_TICK = 3;
/**
 * 타이머가 늦게 깨어났을 때 한 번에 몰아서 돌리는 최대 틱 수 (8틱 = 400ms).
 * 폰 서버는 부하에 따라 50ms 타이머가 수백 ms 씩 밀리는 일이 있다. 그보다 오래 멈추면 밀린 시간은 버린다
 */
const MAX_CATCHUP_TICKS = 8;
/** 입장 위치를 입구 주변으로 흩뿌리는 범위 (타일). 한 점에 겹쳐 서지 않게 */
const SPAWN_SPREAD_TILES = 3;
/** 임시 손님 수를 실제 손님 수에 맞추는 간격 (틱) */
const TICK_RATE_NPC = 40;

type ParkClient = Client<{ auth: AuthUser }>;

/**
 * userId → 지금 접속 중인 연결 (이 서버 프로세스 안의 모든 채널).
 * 같은 계정으로 다른 탭·기기에서 들어오면 이전 연결을 끊는다 (한 사람이 두 번 보이지 않게)
 */
const activeByUser = new Map<number, ParkClient>();
const reconnectingByUser = new Map<number, ReturnType<ParkRoom["allowReconnection"]>>();

/** 지금 열려 있는 채널 (관리자 공지·내보내기, 7-2) */
const openRooms = new Set<ParkRoom>();

/** userId → 다시 들어올 수 있는 시각 (unix ms). 관리자가 내보내면서 막은 계정. 서버를 다시 켜면 풀린다 */
const bannedUntil = new Map<number, number>();

/** 새로 들어온 사람에게도 보여 줄 최근 공지 (이 시간 안의 것만) */
const ANNOUNCE_REPLAY_MS = 60_000;
let lastAnnouncement: { text: string; at: number } | undefined;

/** 관리자 공지: 모든 채널에 보낸다. 보낸 채널 수 */
export function announce(text: string): number {
  const msg: AnnounceMessage = { text: text.slice(0, ANNOUNCE_MAX_LENGTH) };
  lastAnnouncement = { text: msg.text, at: Date.now() };
  for (const room of openRooms) room.broadcast(MSG.announce, msg);
  log.info(`announce to ${openRooms.size} channels: "${msg.text}"`);
  return openRooms.size;
}

/** 관리자 내보내기: 그 닉네임으로 접속 중이면 끊고, banMinutes 동안 다시 못 들어오게 한다. 접속 중이었는지 */
export function kick(nickname: string, banMinutes: number): boolean {
  const key = nicknameKey(nickname);
  let kicked = false;
  for (const [userId, client] of activeByUser) {
    if (nicknameKey(client.auth!.nickname) !== key) continue;
    if (banMinutes > 0) bannedUntil.set(userId, Date.now() + banMinutes * 60_000);
    reconnectingByUser.get(userId)?.reject();
    client.leave(CLOSE_CODE.kicked);
    kicked = true;
  }
  log.info(`kick "${nickname}" (${kicked ? "online" : "not online"}, ban ${banMinutes}min)`);
  return kicked;
}

/**
 * userId → 바꾼 닉네임. 바꾸기 전에 받은 토큰으로 다시 들어와도 새 이름으로 보이게 (서버를 다시 켜면 비워진다.
 * 그때는 토큰 만료까지 예전 이름이 보일 수 있지만, 이름을 바꾼 창은 새 토큰을 쓴다)
 */
const renamedByUser = new Map<number, string>();

/** 설정창 이름 바꾸기 (POST /api/nickname/change): 접속 중이면 머리 위 이름을 바로 바꾼다 */
export function renamePlayer(userId: number, nickname: string): void {
  renamedByUser.set(userId, nickname);
  const client = activeByUser.get(userId);
  if (!client?.auth) return;
  client.auth.nickname = nickname;
  for (const room of openRooms) {
    const player = room.state.players.get(client.sessionId);
    if (player) player.nickname = nickname;
  }
}

/** 지금 접속한 사람(다시 연결을 기다리는 사람 포함) 중 이 닉네임 키를 쓰는 계정. 없으면 undefined */
export function onlineNicknameOwner(key: string): number | undefined {
  for (const [userId, client] of activeByUser) if (client.auth && nicknameKey(client.auth.nickname) === key) return userId;
  // 임시 손님 이름도 접속한 사람 이름처럼 비워 둔다 (계정이 없어서 -1)
  for (const room of openRooms) if (room.hasNpcNickname(key)) return -1;
  return undefined;
}

/** 지금 접속 중인 사람 수 (모든 채널) */
export function onlineCount(): number {
  return activeByUser.size;
}

/** 지금 쓰고 있는 채널 번호 (이 서버 프로세스 안). 새 채널은 비어 있는 가장 작은 번호를 받는다 */
const usedChannelNumbers = new Set<number>();

function takeChannelNumber(): number {
  let n = 1;
  while (usedChannelNumbers.has(n)) n++;
  usedChannelNumbers.add(n);
  return n;
}

/** 채널 목록(GET /api/channels)이 읽는 매치메이킹 정보 */
export interface ParkRoomMetadata {
  channel: number;
  /** 이 채널의 임시 손님 수 (채널 목록 인원에 더한다) */
  npcs?: number;
}

/** 공원 채널 하나. 정원이 차면 매치메이킹이 새 방(채널)을 만든다 */
export class ParkRoom extends Room<{ state: ParkState; client: ParkClient; metadata: ParkRoomMetadata }> {
  state = new ParkState();
  private map!: ParkMap;
  private hands!: HandsSystem;
  private trucks!: TruckSystem;
  private seats!: SeatSystem;
  private emotes!: EmoteSystem;
  private cats!: CatSystem;
  private dogs!: DogSystem;
  private snow!: SnowSystem;
  private sleds!: SledSystem;
  private stats!: StatsService;
  private races!: RaceRepo;
  private dex?: DexRepo;
  private affection!: AffectionSystem;
  private names?: AnimalNames;
  private unsubscribeNames?: () => void;
  private bonds?: BondTickets;
  private unsubscribeBonds?: () => void;
  /** 임시 손님 (채널 1 에만) */
  private npcs?: NpcSystem;
  /** 요청 횟수 제한 (7-1). 넘치면 버리고 로그 */
  private readonly limiter = new RateLimiter((sessionId, type, count) => {
    const nickname = this.state.players.get(sessionId)?.nickname ?? "?";
    log.warn(`rate limit ${this.roomId} ${sessionId} "${nickname}" ${type}: dropped ${count}`);
  });
  /** sessionId → 아직 처리하지 않은 입력 */
  private readonly inputQueues = new Map<string, InputMessage[]>();
  /** sessionId → 입력 처리 몫 (MAX_INPUT_CREDIT 참고) */
  private readonly inputCredits = new Map<string, number>();
  private droppedInputs = 0;
  private tickAccMs = 0;
  private lastAdvanceAt = performance.now();

  onCreate(options: { map: ParkMap; stats: StatsService; races: RaceRepo; dex?: DexRepo; affection?: AffectionRepo; names?: AnimalNames; bonds?: BondTickets; nicknameTaken?: (key: string) => Promise<boolean> }): void {
    this.map = options.map;
    this.stats = options.stats;
    this.races = options.races;
    this.dex = options.dex;
    this.affection = new AffectionSystem(this.state, options.affection, (sessionId, msg) => this.clients.get(sessionId)?.send(MSG.affection, msg));
    openRooms.add(this);
    this.maxClients = config.maxClients;
    this.state.channel = takeChannelNumber();
    void this.setMetadata({ channel: this.state.channel });
    log.info(`channel ${this.state.channel} (${this.roomId}) created (max ${this.maxClients})`);

    // 서버 권위 이동: 클라이언트는 입력만 보내고, 위치는 서버가 같은 step() 으로 계산한다.
    // 입력은 받는 즉시 처리하지 않고 대기열에 넣었다가 고정 틱마다 하나씩 처리한다.
    // → 네트워크가 흔들려도 다른 사람 눈에 일정한 속도로 보이고, 빨리 보내도 빨라지지 않는다
    this.on(MSG.input, (client, message) => this.queueInput(client, message));

    // 간식 트럭·양손 (Phase 4)
    this.hands = new HandsSystem(this.state);
    this.trucks = new TruckSystem(
      this.state,
      this.map.trucks,
      this.hands,
      (sessionId, msg) => this.notify(sessionId, msg),
      (item, sessionId) => { if (!this.npcs?.isBot(sessionId)) this.stats.snack(item); },
    );
    this.on(MSG.order, (client, message) => this.trucks.order(client.sessionId, message));
    this.on(MSG.cancelOrder, (client) => this.trucks.cancel(client.sessionId));
    this.on(MSG.eat, (client, message) => {
      const player = this.state.players.get(client.sessionId);
      if (player) this.hands.startEating(player, this.state.tick, parseHand(message));
    });

    // 앉기·일어나기 (Phase 5)
    this.seats = new SeatSystem(this.state, this.map.seats, this.map.grid, (sessionId, msg) => this.notify(sessionId, msg));
    this.on(MSG.sit, (client, message) => {
      if (!this.state.players.get(client.sessionId)?.sled) this.seats.sit(client.sessionId, parseSeat(message));
    });
    this.on(MSG.stand, (client) => {
      const player = this.state.players.get(client.sessionId);
      if (player) this.seats.stand(player);
    });

    // 이모티콘 (5-4)
    this.emotes = new EmoteSystem(this.state);
    this.on(MSG.emote, (client, message) => {
      const emote = this.emotes.emote(client.sessionId, message);
      if (emote) { this.cats.onEmote(client.sessionId, emote); this.dogs.onEmote(client.sessionId, emote); }
    });

    // 공원 동물 (Phase 5A). 친밀도는 계정마다 기억한다 (서버를 다시 켜면 처음부터)
    const levelOf = (sessionId: string, animal: string) => affectionLevel(this.affection.pointsOf(sessionId, animal));
    // 주인(A-4b): 그 동물에게 이름을 지어 준 사람이 기한 안이고 이 방에 들어와 있으면 그 sessionId
    const ownerOf = (animal: string) => {
      const userId = this.names?.ownerOf(animal);
      if (userId === undefined) return undefined;
      for (const c of this.clients) if (c.auth?.userId === userId && this.state.players.has(c.sessionId)) return c.sessionId;
      return undefined;
    };
    const reunionOf = (sessionId: string, animal: string) => this.affection.isReunion(sessionId, animal);
    // 동물 쉼터 방은 고양이·강아지가 함께 나눠 쓴다 (한 방에 한 마리)
    const houses = new PetHouseRooms(this.map.petHouses ?? [], this.map.grid.tileSize);
    this.cats = new CatSystem(this.state, this.map.animals, this.map.grid, (sessionId) => this.clients.get(sessionId)?.auth?.userId, levelOf, ownerOf, this.map.seats, reunionOf, houses);
    this.dogs = new DogSystem(this.state, this.map.animals, this.map.grid, levelOf, ownerOf, reunionOf, houses);
    this.on(MSG.pet, (client, message) => {
      if (typeof message === "object" && message !== null) {
        const animal = (message as Record<string, unknown>).animal;
        // 간식(마실 것 말고)을 들고 있으면 쓰다듬는 대신 한 조각 떼어 준다 (그림이 한 단계 줄고, 마지막 조각이면 손에서 사라진다)
        const player = this.state.players.get(client.sessionId);
        const treat = player ? treatIndex(Array.from(player.hands)) : -1;
        const item = treat >= 0 ? player!.hands[treat]!.item : "";
        if (player && item && (this.cats.feed(client.sessionId, animal, item) || this.dogs.feed(client.sessionId, animal, item))) { this.hands.giveBite(player, treat); const fav = item === favoriteTreat(animal as string); this.affection.fed(client.sessionId, animal as string, fav); if (fav) this.learnFavorite(client, animal as string); }
        else if (this.cats.pet(client.sessionId, animal) || this.dogs.pet(client.sessionId, animal)) { this.meetAnimal(client, animal as string); this.affection.petted(client.sessionId, animal as string); }
      }
    });
    // 동물 이름 (A-4): 모든 채널이 같은 이름. 서버가 켜질 때 읽은 이름을 깔고, 어느 채널에서든 바뀌면 여기도 바꾼다
    this.names = options.names;
    if (this.names) {
      const show = (animal: string, row: AnimalNameRow | undefined) => {
        const a = this.state.animals.get(animal);
        if (a) Object.assign(a, row ? { petName: row.name, petBy: row.ownerNick, petUntil: this.names!.heldUntil(row) } : { petName: "", petBy: "", petUntil: 0 });
      };
      void this.names.ready.then(() => { for (const row of this.names!.all()) show(row.animal, row); });
      this.unsubscribeNames = this.names.subscribe(show);
    }
    this.on(MSG.nameAnimal, (client, message) => this.nameAnimal(client, message));
    // 1일 단짝권 (첫걸음 퀘스트 보상): 쓰기 요청, 끝나면 그 사람 화면을 원래 애정도로
    this.bonds = options.bonds;
    this.on(MSG.bond, (client, message) => void this.claimBond(client, message));
    if (this.bonds) this.unsubscribeBonds = this.bonds.subscribe((row) => {
      for (const c of this.clients) if (c.auth?.userId === row.userId) { this.affection.setBond(c.sessionId, null); c.send(MSG.bond, { used: true, ended: row.animal } satisfies BondMessage); }
    });
    // 개발 서버 시험 도구 (운영에서는 등록하지 않는다)
    if (!config.isProduction) this.on(MSG.devAnimal, (client, message) => this.devAnimal(client, message));

    // 설원 놀이마당 눈 놀이 (Phase 8)
    this.snow = new SnowSystem(this.state, this.map.snowPlay, this.map.grid, this.map.snowTerrain, (sessionId, msg) => this.notify(sessionId, msg));
    this.on(MSG.snow, (client, message) => {
      // 썰매를 탄 동안은 양손에 꼬챙이를 쥐고 있다
      if (!this.state.players.get(client.sessionId)?.sled) this.snow.handle(client.sessionId, message);
    });

    // 얼어붙은 호수 썰매 (8-13)
    this.sleds = new SledSystem(this.state, this.map.sledRentals, this.map.sledGrids, this.map.iceRace, (sessionId, msg) => this.notify(sessionId, msg),
      (sessionId, time, name) => this.recordRace(sessionId, time, name));
    this.on(MSG.sled, (client, message) =>
      this.sleds.handle(client.sessionId, message, (player) => this.seats.isSeated(player) || this.snow.isDizzy(player)));

    // 3D SD 꾸미기 (접속해 있는 동안만)
    this.on(MSG.look, (client, message) => {
      const player = this.state.players.get(client.sessionId);
      const look = typeof message === "object" && message !== null ? (message as Record<string, unknown>).look : undefined;
      if (player && isLookKey(look)) player.look = look;
    });

    // 임시 손님 (사람이 적을 때): 채널 1 에만. 실제 손님과 같은 처리로 움직인다
    if (options.nicknameTaken && config.npcCount > 0 && this.state.channel === 1) {
      const taken = options.nicknameTaken;
      this.npcs = new NpcSystem(this.state, this.map.grid, this.map.entrance, this.map.trucks, this.map.seats, {
        move: (id, x, y) => { const p = this.state.players.get(id); if (p) this.applyInput(id, p, { seq: p.seq + 1, x, y, l: 0, r: 0, b: 0 }); },
        order: (id, truck, item) => this.trucks.order(id, { truck, item }),
        cancelOrder: (id) => this.trucks.cancel(id),
        sit: (id, seat) => this.seats.sit(id, seat),
        stand: (id) => { const p = this.state.players.get(id); if (p) this.seats.stand(p); },
        eat: (id) => { const p = this.state.players.get(id); if (p) this.hands.startEating(p, this.state.tick); },
        emote: (id, emote) => void this.emotes.emote(id, { emote }),
        nickname: () => randomNickname(async (key) => onlineNicknameOwner(key) !== undefined || isBannedNickname(key) || (await taken(key))),
        add: (id, nickname, look, at) => { const p = this.newPlayer(nickname, look, at); p.facing = "down"; this.state.players.set(id, p); return p; },
        remove: (id) => this.removePlayer(id),
      }, config.npcCount);
      void this.npcs.fill().then(() => this.syncNpcMetadata());
    }

    // 고정 틱 누산기: 타이머는 틱 간격의 절반마다 깨어나서, 실제로 흐른 시간만큼 틱을 돌린다.
    // (setInterval 만 믿으면 타이머가 밀릴 때 틱 수가 줄어 모두가 느려진다)
    this.lastAdvanceAt = performance.now();
    this.setSimulationInterval(() => this.advance(), TICK_MS / 2);
    // 상태 전송도 틱 직후에 직접 한다. 별도 타이머로 보내면 틱과 어긋나 다른 사람 움직임이 튄다
    this.patchRate = null;
  }

  /**
   * 입장 전 인증 (3-5). POST /api/guest 가 발급한 토큰만 받는다. 실패하면 클라이언트 joinOrCreate 가 오류로 끝난다.
   * 돌려준 값은 onJoin 에서 client.auth 로 읽는다
   */
  static async onAuth(token: string | undefined, _options: unknown, context: AuthContext): Promise<AuthUser | null> {
    const user = verifyToken(token);
    if (!user) log.info(`auth rejected from ${context.ip ?? "?"}`);
    const renamed = user ? renamedByUser.get(user.userId) : undefined;
    if (renamed !== undefined) user!.nickname = renamed;
    const until = user ? bannedUntil.get(user.userId) : undefined;
    if (until !== undefined) {
      if (until > Date.now()) throw new ServerError(403, JOIN_ERROR_BANNED);
      bannedUntil.delete(user!.userId);
    }
    return user;
  }

  /** 단짝(♥5) 동물에게 이름 지어 주기 (A-4). 결과는 그 사람에게만, 지은 이름은 모든 채널의 AnimalState 로 */
  private nameAnimal(client: ParkClient, message: unknown): void {
    const m = (typeof message === "object" && message !== null ? message : {}) as Record<string, unknown>;
    const animal = typeof m.animal === "string" ? m.animal : "", auth = client.auth;
    const reply = (r: Omit<NameAnimalResult, "animal">) => client.send(MSG.nameAnimal, { animal, ...r } satisfies NameAnimalResult);
    if (!this.names || !auth || !this.state.animals.has(animal)) return reply({ ok: false, error: "NAME_UNKNOWN" });
    const best = affectionLevel(this.affection.pointsOf(client.sessionId, animal)) >= AFFECTION_LEVELS.length - 1;
    const user = { id: auth.userId, nickname: auth.nickname };
    if (best && m.keep !== true) this.bonds?.beforeRename(auth.userId, animal);
    const r = m.keep === true ? this.names.keep(animal, user, best) : this.names.rename(animal, typeof m.name === "string" ? m.name : "", user, best);
    reply(r.ok ? { ok: true, name: r.row.name } : { ok: false, error: r.error, ...(r.daysLeft !== undefined && { daysLeft: r.daysLeft }) });
  }

  /** 1일 단짝권 쓰기 (BondRequest): 계정마다 한 번, 이미 진짜 단짝인 동물은 안 됨 */
  private async claimBond(client: ParkClient, message: unknown): Promise<void> {
    const auth = client.auth, m = (typeof message === "object" && message !== null ? message : {}) as Record<string, unknown>;
    const animal = typeof m.animal === "string" ? m.animal : "";
    if (!this.bonds || !auth) return;
    if (!this.state.animals.has(animal)) { client.send(MSG.bond, { used: await this.bonds.used(auth.userId), ok: false, error: "BOND_UNKNOWN" } satisfies BondMessage); return; }
    const alreadyBest = affectionLevel(this.affection.realPointsOf(client.sessionId, animal)) >= AFFECTION_LEVELS.length - 1;
    const r = await this.bonds.claim(auth.userId, animal, alreadyBest);
    if (!r.ok) { client.send(MSG.bond, { used: await this.bonds.used(auth.userId), ok: false, error: r.error } satisfies BondMessage); return; }
    this.meetAnimal(client, animal);
    this.affection.setBond(client.sessionId, { animal, until: r.row.until });
    client.send(MSG.bond, { used: true, animal, until: r.row.until, ok: true } satisfies BondMessage);
  }

  /** 들어올 때: 단짝권을 썼는지, 쓰는 중이면 그 동물 */
  private sendBond(client: ParkClient, userId: number): void {
    if (!this.bonds) return;
    const bonds = this.bonds;
    void bonds.ready.then(async () => {
      const active = bonds.activeOf(userId), used = active ? true : await bonds.used(userId);
      if (active) this.affection.setBond(client.sessionId, { animal: active.animal, until: active.until });
      client.send(MSG.bond, { used, ...(active && { animal: active.animal, until: active.until }) } satisfies BondMessage);
    }).catch((err) => log.error(`bond #${userId}: ${String(err)}`));
  }

  /** 개발 서버 시험 도구 (DevAnimalRequest): 내 애정도 정하기(도감에도 넣음)·오늘 오른 양 0·주인 기한 끝내기·이름 지우기 */
  private devAnimal(client: ParkClient, message: unknown): void {
    const m = (typeof message === "object" && message !== null ? message : {}) as Record<string, unknown>;
    const animal = typeof m.animal === "string" ? m.animal : "";
    if ((m.op === "bondEnd" || m.op === "bondReset") && client.auth && this.bonds) {
      const userId = client.auth.userId;
      void this.bonds.devEdit(userId, m.op === "bondEnd" ? "end" : "reset").then(() => { if (m.op === "bondReset") { this.affection.setBond(client.sessionId, null); client.send(MSG.bond, { used: false } satisfies BondMessage); } });
      return;
    }
    if (!this.state.animals.has(animal)) return;
    if (m.op === "love" && typeof m.points === "number" && Number.isFinite(m.points)) { this.affection.devSet(client.sessionId, animal, { points: m.points }); this.meetAnimal(client, animal); }
    else if (m.op === "today0") this.affection.devSet(client.sessionId, animal, { resetToday: true });
    else if (m.op === "away" && typeof m.days === "number" && Number.isFinite(m.days) && m.days >= 0 && m.days <= 60) { this.affection.devSet(client.sessionId, animal, { awayDays: m.days }); this.cats.forgetGreeting(client.sessionId, animal); this.dogs.forgetGreeting(client.sessionId, animal); }
    else if (m.op === "expire" || m.op === "unname") this.names?.devEdit(animal, m.op === "expire" ? "expire" : "remove");
  }

  /** 메시지 처리 등록 + 요청 횟수 제한 (7-1) */
  private on(type: string, handler: (client: ParkClient, message: unknown) => void): void {
    this.onMessage(type, (client: ParkClient, message: unknown) => {
      if (this.limiter.allow(client.sessionId, type)) handler(client, message);
    });
  }

  onJoin(client: ParkClient, options?: unknown): void {
    const auth = client.auth!; // onAuth 를 통과해야 여기 온다
    const previous = activeByUser.get(auth.userId);
    if (previous) {
      log.info(`duplicate login #${auth.userId} "${auth.nickname}": closing previous ${previous.sessionId}`);
      previous.leave(CLOSE_CODE.duplicateLogin);
      reconnectingByUser.get(auth.userId)?.reject();
    }
    activeByUser.set(auth.userId, client);

    const look = typeof options === "object" && options !== null ? (options as Record<string, unknown>).look : undefined;
    const player = this.newPlayer(auth.nickname, isLookKey(look) ? look : "", this.pickSpawn());
    player.gender = auth.gender;
    player.face = auth.face;
    player.outfit = auth.outfit;
    this.state.players.set(client.sessionId, player);
    this.inputQueues.set(client.sessionId, []);
    this.inputCredits.set(client.sessionId, 0);
    this.stats.join(auth.userId);
    this.affection.join(client.sessionId, auth.userId);
    this.sendDex(client, auth.userId);
    this.sendBond(client, auth.userId);
    if (lastAnnouncement && Date.now() - lastAnnouncement.at < ANNOUNCE_REPLAY_MS) client.send(MSG.announce, { text: lastAnnouncement.text } satisfies AnnounceMessage);
    log.info(`join  ${this.roomId} ${client.sessionId} "${player.nickname}" (${this.clients.length}/${this.maxClients})`);
  }

  /** 입장한 캐릭터 기본값 (손님·임시 손님 같이) */
  private newPlayer(nickname: string, look: string, at: Vec2): PlayerState {
    const player = new PlayerState();
    player.nickname = nickname;
    player.look = look;
    player.x = at.x;
    player.y = at.y;
    player.facing = ENTRANCE_FACING;
    player.moving = false;
    player.seq = 0;
    player.seatId = "";
    player.seatSlot = 0;
    player.emote = "";
    player.emoteTick = 0;
    player.snow = "";
    player.snowTick = 0;
    player.dizzyTick = 0;
    player.knockdown = false;
    player.sled = "";
    player.race = "";
    player.raceTick = 0;
    player.raceTime = 0;
    return player;
  }

  async onDrop(client: ParkClient, code?: number): Promise<void> {
    // Explicit removals must not reserve a ghost player for three minutes.
    if (code === CLOSE_CODE.duplicateLogin || code === CLOSE_CODE.kicked) return;
    const userId = client.auth?.userId;
    if (userId === undefined || activeByUser.get(userId) !== client) return;
    this.inputQueues.get(client.sessionId)?.splice(0);
    this.inputCredits.set(client.sessionId, 0);
    const player = this.state.players.get(client.sessionId);
    if (player) player.moving = false;
    const reconnection = this.allowReconnection(client, RECONNECT_GRACE_SEC);
    reconnectingByUser.set(userId, reconnection);
    log.info(`drop ${this.roomId} ${client.sessionId}: reserving for ${RECONNECT_GRACE_SEC}s`);
    try {
      await reconnection;
    } catch {
      // Colyseus calls onLeave after the grace period or an explicit rejection.
    } finally {
      if (reconnectingByUser.get(userId) === reconnection) reconnectingByUser.delete(userId);
    }
  }

  onReconnect(client: ParkClient): void {
    if (client.auth) activeByUser.set(client.auth.userId, client);
    // 새로고침하면 클라이언트는 새 페이지로 같은 자리에 다시 들어온다 (onJoin 이 다시 불리지 않는다): 도감·애정도를 다시 보낸다
    if (client.auth) { this.sendDex(client, client.auth.userId); this.affection.resend(client.sessionId); this.sendBond(client, client.auth.userId); }
    log.info(`reconnect ${this.roomId} ${client.sessionId}`);
  }

  /** 지금까지 만난 친구 전부 (DexMessage) */
  private sendDex(client: ParkClient, userId: number): void {
    if (!this.dex) return;
    Promise.all([this.dex.entries(userId), this.dex.favorites(userId)]).then(
      ([rows, fav]) => client.send(MSG.dex, { animals: rows.map((r) => r.animal), met: Object.fromEntries(rows.map((r) => [r.animal, r.at])), fav } satisfies DexMessage),
      (err) => log.error(`dex list #${userId}: ${String(err)}`),
    );
  }

  onLeave(client: ParkClient): void {
    const userId = client.auth?.userId;
    if (userId !== undefined && activeByUser.get(userId) === client) activeByUser.delete(userId);
    if (userId !== undefined) this.stats.leave(userId);
    this.limiter.forget(client.sessionId);
    this.affection.leave(client.sessionId);
    const player = this.removePlayer(client.sessionId);
    log.info(`leave ${this.roomId} ${client.sessionId} "${player?.nickname ?? "?"}" (${this.clients.length}/${this.maxClients})`);
  }

  /** 캐릭터를 공원에서 뺀다 (손님이 나감·임시 손님이 나감) */
  private removePlayer(sessionId: string): PlayerState | undefined {
    this.trucks.cancel(sessionId);
    this.cats.onLeave(sessionId);
    this.dogs.onLeave(sessionId);
    this.snow.onLeave(sessionId);
    this.sleds.leave(sessionId);
    const player = this.state.players.get(sessionId);
    this.state.players.delete(sessionId);
    this.inputQueues.delete(sessionId);
    this.inputCredits.delete(sessionId);
    return player;
  }

  /** 이 닉네임 키를 쓰는 임시 손님이 있는지 */
  hasNpcNickname(key: string): boolean {
    return this.npcs?.hasNickname(nicknameKey, key) ?? false;
  }

  /** 채널 목록 인원에 임시 손님을 더하도록 */
  private syncNpcMetadata(): void {
    const n = this.npcs?.count ?? 0;
    if ((this.metadata?.npcs ?? 0) !== n) void this.setMetadata({ channel: this.state.channel, npcs: n });
  }

  onDispose(): void {
    this.unsubscribeNames?.();
    this.unsubscribeBonds?.();
    usedChannelNumbers.delete(this.state.channel);
    openRooms.delete(this);
    log.info(`channel ${this.state.channel} (${this.roomId}) disposed (dropped inputs: ${this.droppedInputs})`);
  }

  private queueInput(client: ParkClient, message: unknown): void {
    const player = this.state.players.get(client.sessionId);
    const queue = this.inputQueues.get(client.sessionId);
    const input = parseInput(message);
    if (!player || !queue || !input) return;
    const lastSeq = queue[queue.length - 1]?.seq ?? player.seq;
    if (input.seq <= lastSeq) return; // 이미 받았거나 순서가 뒤바뀐 입력

    queue.push(input);
    if (queue.length > MAX_QUEUED_INPUTS) {
      queue.shift(); // 클라이언트는 다음 상태에서 서버 위치로 보정된다
      this.droppedInputs++;
      log.debug(`drop input ${client.sessionId} (queue full)`);
    }
  }

  private advance(): void {
    const now = performance.now();
    this.tickAccMs += now - this.lastAdvanceAt;
    this.lastAdvanceAt = now;
    let ticks = 0;
    while (this.tickAccMs >= TICK_MS && ticks < MAX_CATCHUP_TICKS) {
      this.tickAccMs -= TICK_MS;
      this.tick();
      ticks++;
    }
    if (this.tickAccMs >= TICK_MS) {
      log.warn(`channel ${this.roomId} stalled, skipping ${Math.round(this.tickAccMs)}ms`);
      this.tickAccMs = 0;
    }
    if (ticks > 0) this.broadcastPatch();
  }

  /** 고정 틱 한 번: 사람마다 입력을 처리 (보통 하나, 밀렸으면 모아 둔 몫만큼 최대 MAX_INPUTS_PER_TICK 개) */
  private tick(): void {
    this.state.tick++;
    for (const [sessionId, queue] of this.inputQueues) {
      const player = this.state.players.get(sessionId);
      if (!player) continue;
      let credit = Math.min((this.inputCredits.get(sessionId) ?? 0) + 1, MAX_INPUT_CREDIT);
      for (let n = 0; n < MAX_INPUTS_PER_TICK && credit >= 1 && queue.length > 0; n++) {
        this.applyInput(sessionId, player, queue.shift()!);
        credit--;
      }
      this.inputCredits.set(sessionId, credit);
    }
    this.trucks.tick(this.state.tick);
    this.hands.tick(this.state.tick);
    this.cats.tick(this.state.tick);
    this.dogs.tick(this.state.tick);
    this.affection.tick(this.state.tick);
    this.snow.tick(this.state.tick);
    this.sleds.tick(this.state.tick);
    if (this.npcs) {
      this.npcs.tick();
      if (this.state.tick % TICK_RATE_NPC === 0) { this.npcs.balance(onlineCount(), config.npcLeaveAt, config.npcBackAt); this.syncNpcMetadata(); }
    }
  }

  /** 얼음썰매 레이스 완주 기록을 계정의 랭킹 기록으로 (8-19). 손님 계정이 없으면(테스트) 버린다 */
  private recordRace(sessionId: string, time: number, name: string): void {
    const userId = this.clients.get(sessionId)?.auth?.userId;
    if (userId === undefined) return;
    this.races.submit(userId, name, time, Date.now()).then(
      (r) => { this.notify(sessionId, { code: "RACE_RECORDED", race: { time, ...r } }); log.info(`ice race #${userId} "${name}" ${time}ms → best ${r.best}ms rank ${r.rank}`); },
      (err) => log.error(`ice race record #${userId}: ${String(err)}`),
    );
  }

  /** 쓰다듬어 준 동물을 계정의 도감에 넣고, 처음 만난 친구면 알려 준다 */
  private meetAnimal(client: ParkClient, animal: string): void {
    const userId = client.auth?.userId;
    if (userId === undefined || !this.dex) return;
    const at = Date.now();
    this.dex.add(userId, animal, at).then(
      (fresh) => { if (fresh) { client.send(MSG.dex, { animals: [animal], fresh: true, met: { [animal]: at } } satisfies DexMessage); log.info(`dex #${userId} met ${animal}`); } },
      (err) => log.error(`dex add #${userId} ${animal}: ${String(err)}`),
    );
  }

  /** 좋아하는 간식을 먹여 봐서 알아냄 (A-5b): 도감에 적고, 처음이면 알려 준다 */
  private learnFavorite(client: ParkClient, animal: string): void {
    const userId = client.auth?.userId;
    if (userId === undefined || !this.dex) return;
    this.dex.learnFavorite(userId, animal, Date.now()).then(
      (fresh) => { if (fresh) client.send(MSG.dex, { animals: [], fresh: true, fav: [animal], favFresh: true } satisfies DexMessage); },
      (err) => log.error(`dex favorite #${userId} ${animal}: ${String(err)}`),
    );
  }

  /** 한 사람에게만 보내는 알림 (주문 결과 등) */
  private notify(sessionId: string, msg: NoticeMessage): void {
    this.clients.get(sessionId)?.send(MSG.notice, msg);
  }

  private applyInput(sessionId: string, player: PlayerState, input: InputMessage): void {
    if (this.seats.isSeated(player)) {
      // 앉아 있을 때 이동 입력이 오면 일어나기만 하고 이번 입력의 이동은 버린다
      // (클라이언트는 앉아 있는 동안 이동 입력 대신 stand 를 보내므로 보통은 오지 않음)
      if (isMoving(input)) this.seats.stand(player);
      player.seq = input.seq;
      return;
    }
    if (this.snow.isDizzy(player)) {
      // 눈덩이에 맞아 헤롱헤롱하는 동안은 움직이지 않는다 (클라이언트도 입력을 멈춘다)
      player.moving = false;
      player.seq = input.seq;
      return;
    }
    if (this.sleds.isRiding(player)) {
      this.sleds.ride(sessionId, player, input, this.map.grid, this.state.tick);
      player.seq = input.seq;
      return;
    }
    const prev = { x: player.x, y: player.y };
    const next = step(prev, input, TICK_SEC, this.map.grid, this.othersOf(sessionId), this.snow.walkSpeedOf(sessionId, player));
    player.x = next.x;
    player.y = next.y;
    player.facing = facingFromInput(input, player.facing as Facing);
    player.moving = isMoving(input) && (next.x !== prev.x || next.y !== prev.y);
    player.seq = input.seq;
  }

  /**
   * 발밑 충돌(2-6) 대상: 나를 뺀 캐릭터 위치. 썰매를 탄 사람은 썰매 탄 사람끼리만, 걷는 사람은 걷는 사람끼리만 부딪힌다
   * (목교 위를 걷는 사람과 다리 밑 얼음을 지나는 썰매는 같은 자리여도 높이가 다르다)
   */
  private othersOf(sessionId: string): Vec2[] {
    const others: Vec2[] = [], riding = !!this.state.players.get(sessionId)?.sled;
    this.state.players.forEach((p, id) => {
      if (id !== sessionId && !!p.sled === riding) others.push({ x: p.x, y: p.y });
    });
    return others;
  }

  /** 입구 주변에서 막히지 않고 다른 사람이 서 있지 않은 칸 가운데 하나 */
  private pickSpawn(): Vec2 {
    const { grid, entrance } = this.map;
    const base = tileOf(entrance, grid.tileSize);
    const occupied = this.othersOf("");
    for (let attempt = 0; attempt < 30; attempt++) {
      const col = base.col + Math.round((Math.random() * 2 - 1) * SPAWN_SPREAD_TILES);
      const row = base.row + Math.round((Math.random() * 2 - 1) * SPAWN_SPREAD_TILES);
      const spot = tileCenter({ col, row }, grid.tileSize);
      const taken = occupied.some((o) => Math.abs(o.x - spot.x) < grid.tileSize && Math.abs(o.y - spot.y) < grid.tileSize);
      if (!isBlockedTile(grid, col, row) && !taken) return spot;
    }
    return entrance; // 다 차 있으면 겹쳐서 입장 (서로 떨어져 나갈 수 있음)
  }
}

/** 먹기 메시지의 손 번호. 없거나 틀리면 undefined (= 아직 안 먹은 첫 번째) */
function parseHand(message: unknown): number | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const { hand } = message as Record<string, unknown>;
  return typeof hand === "number" && Number.isInteger(hand) && hand >= 0 && hand < HANDS_MAX ? hand : undefined;
}

/** 앉기 메시지의 자리 id. 없거나 틀리면 undefined (= 가까운 자리) */
function parseSeat(message: unknown): string | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const { seat } = message as Record<string, unknown>;
  return typeof seat === "string" && seat.length > 0 && seat.length <= 64 ? seat : undefined;
}

const AXES: readonly number[] = [-1, 0, 1];

/** 클라이언트가 보낸 값은 믿지 않는다. 형식이 틀리면 무시 */
function parseInput(message: unknown): InputMessage | null {
  if (typeof message !== "object" || message === null) return null;
  const { seq, x, y, l, r, b } = message as Record<string, unknown>;
  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1 || seq > 0xffffffff) return null;
  if (typeof x !== "number" || typeof y !== "number" || !AXES.includes(x) || !AXES.includes(y)) return null;
  return { seq, x: x as Axis, y: y as Axis, l: l === 1 ? 1 : 0, r: r === 1 ? 1 : 0, b: b === 1 ? 1 : 0 };
}
