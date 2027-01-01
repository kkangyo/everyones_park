import {
  CAT_SPEED,
  FEED_FOLLOW,
  FAVORITE_TREAT,
  FOLLOW_BY_LEVEL,
  PET_RANGE_PX,
  TICK_RATE,
  TICK_SEC,
  facingToward,
  favoriteTreat,
  findPath,
  isBlockedTile,
  petHouseToMap,
  tileCenter,
  tileOf,
  type AnimalPlacement,
  type CatAction,
  type CatFx,
  type CollisionGrid,
  type Facing,
  type PetHouseRoom,
  type Seat,
  type Vec2,
} from "@park/shared";
import { createLogger } from "../logger";
import { claimSpot, crowded, shouldStepAside } from "./animalSpots";
import type { PetHouseRooms } from "./petHouses";
import { AnimalState, type ParkState, type PlayerState } from "../schema/ParkState";

/** 곁에서 자다 깰 때 기지개 켜는 초 (그 뒤에 움직인다) */
const WAKE_SEC = 1.6;
/** 동물 쉼터에서 깨어 문 앞으로 걸어 나오는 초 (클라이언트가 그동안 안에서 걸어 나오는 모습을 그린다). 그다음 기지개 */
const DEN_EXIT_SEC = 2.8;
/** 쉼터에서 자다가도 이 애정도(♥) 이상인 사람이 FRIEND_NOTICE_PX 안에 오면 깨어 나와 달려간다 (같은 사람은 FRIEND_GREET_SEC 마다) */
const DEN_WAKE_LEVEL = 3;
/** 잘 때 근처 쉼터에 들어가 자는 확률 (나머지는 그 자리에서. 너무 자주 숨으면 사람들이 못 만난다) */
const DEN_CHANCE = 0.6;
const log = createLogger("cat");

const sec = (s: number) => Math.round(s * TICK_RATE);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

// ---- 성격 수치 (px, 초) ----
/** 이 거리 안의 사람만 살핀다 */
const NOTICE_PX = 260;
/** 다가오는 사람이 이 안이면 한 발짝 물러난다 (친밀도 WARY_TRUST 미만) */
const WARY_PX = 96;
/** 다가오는 사람이 이 안까지 오면 놀라서 도망 (친밀도 CALM_TRUST 미만) */
const STARTLE_PX = 44;
/** 친한 사람이라도 이만큼 바짝 붙으면 살짝 비켜선다 */
const BUMP_PX = 18;
/** 놀란 뒤 이 시간 동안은 잠들지 않고 식빵 자세도 덜 한다 (경계 중) */
const ALERT_SEC = 20;
/** 쉬거나 산책하는 중에도 이 간격으로 가만히 있는 사람을 살핀다 */
const CHECK_SOCIAL_SEC = 2;
/** 자고 있으면 이 안까지 다가와야 깬다 */
const WAKE_PX = 60;
/** 뒤로 폴짝 물러날 때 거리, 도망갈 때 거리 */
const STEP_AWAY_PX = 42;
const FLEE_PX = 150;
/** 이만큼 가만히 있는 사람에게 관심을 갖는다 (앉아 있으면 더 빨리) */
const STILL_SEC = 2.5;
const STILL_SEATED_SEC = 1;
/** 관심을 갖는 거리 */
const INVITE_PX = 256;
/** 이 거리까지 다가가면 도착 (옆에 앉음) */
const NEAR_PX = 36;
/** 다가갈 때 한 번에 걷는 칸 수 (그다음 멈칫하고 다시 살핀다) */
const APPROACH_STEP_TILES = 2;
/** 친밀도 기준 */
const WARY_TRUST = 0.5;
const CALM_TRUST = 0.75;
const FOLLOW_TRUST = 0.8;
const PET_TRUST = 0.25;
/** 친밀도가 오르는 양 */
const TRUST_ARRIVE = 0.08;
const TRUST_NEAR_PER_SEC = 0.01;
const TRUST_PET = 0.12;
const TRUST_PET_REFUSED = 0.03;
const TRUST_EMOTE = 0.05;
const TRUST_FEED = 0.2;
/** 친해지는 이모티콘 (하트·안녕·고마워) */
const FRIENDLY_EMOTES: ReadonlySet<string> = new Set(["heart", "hello", "thanks"]);
/** 한 번 길찾기에서 받아들이는 최대 칸 수 (너무 먼 곳은 포기) */
const MAX_PATH_TILES = 26;
/** 서버는 클라이언트 화면(보간 지연)만큼 조금 더 멀리서도 쓰다듬기를 받아 준다 */
const PET_RANGE_SERVER_PX = PET_RANGE_PX + 14;
/**
 * 애정도 단계(♥0–5, 계정마다 DB)가 친밀도 바닥값: ♥1 쓰다듬기 받아 줌 · ♥2 물러서지 않음 · ♥3 놀라지 않음 · ♥4 따라옴.
 * 접속한 동안의 친밀도(trust)는 그 위에서 기분처럼 오르내린다
 */
const LEVEL_TRUST = [0, PET_TRUST, WARY_TRUST, CALM_TRUST, 0.85, 1] as const;
/** ♥3 부터: 이 거리 안에서 알아보면 (걷고 있어도) 먼저 다가온다. ♥5 는 뛰어와 반긴다 */
const FRIEND_NOTICE_PX = 320;
/** 같은 사람에게 먼저 다가가는 간격 (♥3, ♥4 이상) */
const FRIEND_GREET_SEC = [120, 60] as const;
/** 냐옹하며 종종걸음(♥5 반길 때), 다리에 몸 비비며 지나가기 속도 (px/초) */
const TROT_SPEED = 72, RUB_SPEED = 22;
const CAT_MEET_PX = 128, CAT_MEET_GAP = 40, CAT_CALM_GAP = 76;
const CAT_APPROACH_SPEED = 12, CAT_BACKSTEP_SPEED = 18;

/**
 * 고양이가 지금 하는 일. 그림(action)과는 다르다: 예를 들어 approach 는 걷기와 멈칫(앉기·서기)을 오간다.
 *   idle 둘러보기 · wander 산책 · rest 앉기/식빵/잠/그루밍 등 제자리 행동 · zoom 우다다
 *   stepAway 한 발짝 물러남 · flee 도망 · watch 사람을 돌아봄
 *   approach 다가가기 · pause 다가가다 멈칫 · near 사람 옆에 있음 · beg 간식 조르기 · petted 쓰다듬어지는 중 · follow 따라가기
 */
type Mode = "idle" | "wander" | "rest" | "zoom" | "stepAway" | "flee" | "watch" | "approach" | "pause" | "near" | "beg" | "petted" | "follow" | "encounter";

interface Seen {
  last: Vec2;
  lastDist: number;
  /** 연속으로 가만히 있던 틱 */
  stillTicks: number;
  /** 연속으로 다가오던 틱 */
  approachTicks: number;
}

interface Cat {
  readonly state: AnimalState;
  readonly place: AnimalPlacement;
  readonly home: Vec2;
  mode: Mode;
  /** 제자리 행동의 자세 (rest·near·pause·watch 등) */
  pose: CatAction;
  /** 이 틱이 되면 다음 할 일을 정한다 (움직이는 중이면 길이 끝날 때) */
  until: number;
  path: Vec2[];
  speed: number;
  /** 길 끝에서 할 일 */
  afterPath?: () => void;
  /** 지금 관심을 두는 사람 (sessionId) */
  focus?: string;
  /** userId → 친밀도 0–1 */
  readonly trust: Map<number, number>;
  readonly seen: Map<string, Seen>;
  /** 잠깐 다른 그림을 보여 주는 중 (조르며 냐옹 등): 이 틱까지 */
  flashUntil: number;
  flashAction?: CatAction;
  lastWaryTick: number;
  nextBegMeowTick: number;
  lastCuriousTick: number;
  nextEncounterTick: number;
  encounter?: CatEncounter;
  /** 간식을 준 사람과, 그 사람을 따라다니는 마지막 틱 */
  fedBy?: string;
  fedUntil: number;
  /** 바닥에 놓인 조각을 먹기 시작하는 틱 (petted 동안 이 틱부터 먹는 자세) */
  eatFrom: number;
  /** 오랜만에 다시 만나서(A-5c) 몸 비비기가 끝나면 배를 보이며 뒹군다 */
  rollAfterRub?: boolean;
  /** 좋아하는 간식을 다 먹은 시각: 이때부터 이번 petted 가 끝날 때까지 뒹굴며 좋아한다 */
  favFrom?: number;
  /** 걸을 때 걷기 대신 보여 줄 애정 동작 (꼬리 세우고 걷기·종종걸음·몸 비비기). 길을 새로 잡거나 자세를 바꾸면 지운다 */
  gait?: CatAction;
  /** 주인(A-4b)이 썰매를 타기 전 마지막으로 걷던 자리. 썰매를 타는 동안 여기서 기다린다 */
  ownerSeen?: Vec2;
  /** 걸어가는 친한 사람 따라 걷기 (FOLLOW_BY_LEVEL.cat): 누구를, 이번에 얼마나 걸었고 얼마까지 걷는지, 다 걸은 뒤 쉬는 틱 */
  trail?: { id: string; walked: number; budget: number; restUntil: number };
  /** 벤치에 앉은 주인 옆 빈칸에 올라가 있음 (A-4b). ground = 오르내리는 벤치 앞 바닥 */
  perch?: Perch;
  /** 다음에 사람 옆에서 천천히 깜빡이기·상체 들어 냐옹을 할 틱 */
  nextLoveTick: number;
  /** sessionId → 친한 사람(♥3 이상)에게 먼저 다가간 마지막 틱 (없으면 아직 이번 접속에 안 반김) */
  readonly greeted: Map<string, number>;
  /** 곁에서 자다가 깨는 중: 이때까지 기지개 (그동안 움직이지 않는다) */
  wakeUntil?: number;
  /** 자는 동안 곁의 사람이 앉아 있던 자리 (그 사람이 일어나면 깬다) */
  sleepSeat?: string;
  /** 동물 쉼터: 예약한 방, 안에 들어갔는지, 문 앞에 닿으면 들어가는 할 일 (afterPath 가 이것이 아니게 되면 가던 길을 그만둔 것) */
  den?: { room: PetHouseRoom; inside: boolean; enter: () => void };
  /** 쉼터에서 이 사람 때문에 깼다: 나오자마자 기지개 없이 달려간다 */
  denCall?: string;
}

/** 벤치 빈칸 하나: 고양이가 앉는 곳(at)과 오르내리는 벤치 앞 바닥(ground) */
interface Perch {
  seat: string;
  slot: number;
  at: Vec2;
  ground: Vec2;
}

/** 앉은 사람이 보는 쪽 (벤치 앞) */
const SEAT_FRONT: Record<string, [number, number]> = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };

interface CatEncounter {
  first: Cat;
  second: Cat;
  retreating: Cat;
  stage: "approach" | "hiss" | "retreat" | "calm";
  until: number;
  retreatTarget?: Vec2;
}

/**
 * 공원 고양이 (Phase 5A). 서버가 움직임과 행동을 정하고 AnimalState 로 모두에게 보낸다.
 *
 * 성격
 * - 혼자 있을 때: 산책, 둘러보기, 앉기, 식빵, 잠(일어나면 기지개), 그루밍, 가끔 우다다, 가끔 냐옹
 * - 사람이 다가오면 한 발짝 물러나서 돌아본다. 바로 앞까지 뛰어들면 놀라서 도망 (도망친 뒤엔 그루밍으로 진정)
 * - 사람이 가만히 있거나 앉아 있으면 '?' 하고 머뭇머뭇(두 칸 걷고 멈칫) 다가와 옆에 앉는다. 벤치에 앉은 사람 옆에선 식빵·잠
 * - 간식을 든 사람에게는 더 잘 다가오고, 옆에 앉아 냐옹 조른다
 * - 친밀도(사람마다): 다가와 옆에 있기·쓰다듬기·하트 이모티콘으로 오른다. 친해지면 덜 피하고, 아주 친하면 가끔 따라온다
 */
export class CatSystem {
  private readonly cats: Cat[] = [];
  private readonly encounters = new Set<CatEncounter>();
  private tickNow = 0;
  private dogNotice = new Map<Cat, number>();

  private readonly seats = new Map<string, Seat>();

  constructor(
    private readonly state: ParkState,
    placements: readonly AnimalPlacement[],
    private readonly grid: CollisionGrid,
    /** sessionId → 계정 id (친밀도는 계정마다 기억) */
    private readonly userIdOf: (sessionId: string) => number | undefined,
    /** sessionId, 동물 id → 애정도 단계 0–5 */
    private readonly levelOf: (sessionId: string, animalId: string) => number = () => 0,
    /** 동물 id → 이 방에 있는 주인(A-4b, 이름을 지어 준 사람)의 sessionId */
    private readonly ownerOf: (animalId: string) => string | undefined = () => undefined,
    /** 벤치 (주인 옆 빈칸에 올라가 앉기) */
    seats: readonly Seat[] = [],
    /** sessionId, 동물 id → 오랜만에 다시 만나는 중 (A-5c, 첫 인사가 커진다) */
    private readonly reunionOf: (sessionId: string, animalId: string) => boolean = () => false,
    /** 동물 쉼터 방 (강아지와 함께 예약). 없으면 늘 밖에서 잔다 */
    private readonly houses?: PetHouseRooms,
  ) {
    for (const seat of seats) this.seats.set(seat.id, seat);
    for (const place of placements) {
      if (place.kind !== "cat") continue;
      const home = this.nearestOpen(place.home);
      const s = new AnimalState();
      s.kind = place.kind;
      s.coat = place.coat;
      s.name = place.name;
      s.x = home.x;
      s.y = home.y;
      s.facing = "down";
      s.action = "sit";
      s.fx = "";
      s.fxTick = 0;
      this.state.animals.set(place.id, s);
      this.cats.push({
        state: s,
        place,
        home,
        mode: "rest",
        pose: "sit",
        until: sec(rand(2, 6)),
        path: [],
        speed: 0,
        trust: new Map(),
        seen: new Map(),
        flashUntil: 0,
        lastWaryTick: 0,
        nextBegMeowTick: 0,
        lastCuriousTick: -9999,
        nextEncounterTick: 0,
        fedUntil: 0,
        eatFrom: 0,
        greeted: new Map(),
        nextLoveTick: 0,
      });
    }
  }

  tick(tick: number): void {
    this.tickNow = tick;
    this.updateEncounters();
    if (tick % sec(1) === 0) this.noticeOtherCats();
    for (const cat of this.cats) {
      this.perceive(cat);
      // 동물 쉼터: 가다가 다른 일이 생기면 예약을 놓고, 안에서 자는 동안은 깰 때까지 아무 반응 없이 잔다
      if (cat.den && !cat.den.inside && cat.afterPath !== cat.den.enter) this.leaveDen(cat);
      if (cat.den?.inside) { this.inDen(cat); this.applyAction(cat); continue; }
      // 곁에서 자다가 짝꿍이 일어나거나 멀어지면: 💤! 하고 기지개를 켠 뒤에 움직인다 (자는 채로 미끄러져 내려오지 않게)
      if (this.wakeUp(cat)) { this.applyAction(cat); continue; }
      // 벤치 위 고양이는 주인이 그 벤치에 앉아 있는 동안만 (일어나면 앞으로 폴짝 내려온다)
      if (cat.perch && !this.perchHolds(cat)) this.hopDown(cat);
      if (cat.encounter) { this.applyAction(cat); continue; }
      this.react(cat);
      if (cat.pose !== "sleep" && !cat.path.length && tick >= (this.dogNotice.get(cat) ?? 0)) {
        // 같은 사람 곁에 함께 있는 강아지에게는 하악질하지 않는다 (A-5c 여럿이 함께 놀기)
        const mine = cat.focus ? this.state.players.get(cat.focus) : undefined;
        const dog = [...this.state.animals.values()].find(d => d.kind === "dog" && !d.house && dist(d, cat.state) < 72 && !(mine && dist(d, mine) < 140) && this.clearEncounterSegment(cat, d));
        if (dog) {
          this.dogNotice.set(cat, tick + sec(18));
          cat.state.facing = facingToward(dog.x - cat.state.x, dog.y - cat.state.y, cat.state.facing as Facing);
          if (Math.random() > cat.place.boldness) { this.flash(cat, "hiss", sec(1.8)); this.fx(cat, "hiss"); }
        }
      }
      if (tick % sec(0.5) === 0) { this.keepUpWithFeeder(cat); this.keepUpWithFriend(cat); }
      if (cat.path.length > 0) this.move(cat);
      else if (tick >= cat.until) this.decide(cat);
      this.noticeStillPeople(cat);
      this.noticeFriends(cat);
      this.keepFacingFocus(cat);
      this.growTrustNearby(cat);
      this.loveGestures(cat);
      this.stepAsideIfStacked(cat);
      this.applyAction(cat);
    }
  }

  /** 쓰다듬기. 친하거나 고양이가 스스로 다가와 있는 사람이면 골골(true), 아니면 피한다 */
  pet(sessionId: string, animalId: unknown): boolean {
    const player = this.state.players.get(sessionId);
    const cat = this.cats.find((c) => c.place.id === animalId);
    if (!player || !cat || cat.mode === "flee" || cat.den?.inside) return false;
    if (dist(player, cat.state) > PET_RANGE_SERVER_PX) return false;
    if (cat.encounter) this.finishEncounter(cat.encounter);
    // 받아 주든 피하든 손은 뻗는다 (피하면 손이 닿기 전에 물러난다)
    Object.assign(cat.state, { petter: sessionId, petTick: this.tickNow });
    const trust = this.trustOf(cat, sessionId);
    const cameToYou = ((cat.mode === "near" || cat.mode === "beg" || cat.mode === "petted") && cat.focus === sessionId) || this.feeder(cat) === sessionId;
    const asleep = cat.pose === "sleep" && cat.mode === "rest";
    if (trust >= PET_TRUST || cameToYou) {
      // 자고 있었으면 깨지 않고 그대로, 아니면 앉아서 눈을 감고 손에 머리를 천천히 기댄다
      // ♥4 부터는 가끔 배를 보이며 뒹군다
      const pose: CatAction = asleep ? "sleep" : this.level(cat, sessionId) >= 4 && Math.random() < 0.35 ? "roll" : "petted";
      this.setMode(cat, "petted", pose, sec(rand(3.5, 5)));
      cat.focus = sessionId;
      this.addTrust(cat, sessionId, TRUST_PET);
      this.fx(cat, "purr");
      log.debug(`${cat.place.id} petted by ${sessionId} (trust ${this.trustOf(cat, sessionId).toFixed(2)})`);
      return true;
    }
    this.addTrust(cat, sessionId, TRUST_PET_REFUSED);
    this.stepAway(cat, player, sessionId);
    log.debug(`${cat.place.id} refused pet by ${sessionId} (trust ${trust.toFixed(2)})`);
    return false;
  }

  /** 개발 시험 도구: 이 사람을 이번 접속에 아직 반기지 않은 것으로 (다시 만나기 시험) */
  forgetGreeting(sessionId: string, animalId: string): void {
    const cat = this.cats.find((c) => c.place.id === animalId);
    if (cat) { cat.greeted.delete(sessionId); if (cat.focus === sessionId && !cat.fedBy) { cat.focus = undefined; this.setMode(cat, "idle", "stand", sec(1)); } }
  }

  /** 간식 주기: 낯가림 없이 조각이 바닥에 놓이길 기다렸다가 먹고, 준 사람을 한동안 따라다닌다. 못 주면 false */
  feed(sessionId: string, animalId: unknown, item: string): boolean {
    const player = this.state.players.get(sessionId);
    const cat = this.cats.find((c) => c.place.id === animalId);
    if (!player || !cat || cat.mode === "flee" || cat.den?.inside || dist(player, cat.state) > PET_RANGE_SERVER_PX) return false;
    if (cat.encounter) this.finishEncounter(cat.encounter);
    const from = Math.max(this.tickNow, cat.fedBy === sessionId ? cat.fedUntil : 0), fav = item === favoriteTreat(cat.place.id);
    cat.fedBy = sessionId;
    // 좋아하는 간식(A-5b)이면 더 오래 따라다닌다
    cat.fedUntil = Math.min(from + sec(FEED_FOLLOW.sec * (fav ? FAVORITE_TREAT.followMul : 1)), this.tickNow + sec(FEED_FOLLOW.maxSec));
    cat.focus = sessionId;
    cat.state.facing = facingToward(player.x - cat.state.x, player.y - cat.state.y, cat.state.facing as Facing);
    this.addTrust(cat, sessionId, TRUST_FEED);
    this.setMode(cat, "petted", "sit", sec(FEED_FOLLOW.giveSec + FEED_FOLLOW.eatSec + (fav ? FAVORITE_TREAT.delightSec : 0)));
    cat.eatFrom = this.tickNow + sec(FEED_FOLLOW.giveSec);
    // 좋아하는 간식(A-5b)이면 다 먹고 나서 배를 보이며 뒹굴고 골골
    if (fav) cat.favFrom = cat.eatFrom + sec(FEED_FOLLOW.eatSec);
    Object.assign(cat.state, { treat: item, feeder: sessionId, treatTick: this.tickNow });
    this.fx(cat, "purr");
    return true;
  }

  /** 근처에서 하트·안녕·고마워 이모티콘: 조금 친해지고, 쉬고 있으면 쳐다보고 가끔 냐옹 대답 */
  onEmote(sessionId: string, emote: string): void {
    if (!FRIENDLY_EMOTES.has(emote)) return;
    const player = this.state.players.get(sessionId);
    if (!player) return;
    for (const cat of this.cats) {
      if (dist(player, cat.state) > INVITE_PX) continue;
      this.addTrust(cat, sessionId, TRUST_EMOTE);
      if (cat.path.length === 0 && cat.pose !== "sleep" && (cat.mode === "idle" || cat.mode === "rest")) {
        cat.state.facing = facingToward(player.x - cat.state.x, player.y - cat.state.y, cat.state.facing as Facing);
        if (Math.random() < 0.4) this.flash(cat, "meow", sec(1.2));
      }
    }
  }

  onLeave(sessionId: string): void {
    for (const cat of this.cats) {
      cat.seen.delete(sessionId);
      cat.greeted.delete(sessionId);
      if (cat.focus === sessionId) cat.focus = undefined;
      if (cat.fedBy === sessionId) cat.fedBy = undefined;
    }
  }

  /** 테스트·디버그용: 친밀도 */
  trustFor(animalId: string, sessionId: string): number {
    const cat = this.cats.find((c) => c.place.id === animalId);
    return cat ? this.trustOf(cat, sessionId) : 0;
  }

  /** 테스트·디버그용: 지금 하는 일 */
  modeOf(animalId: string): string | undefined {
    return this.cats.find((c) => c.place.id === animalId)?.mode;
  }

  // ---- 다른 고양이와 마주침: 접근 → 하악질 → 한 마리만 뒷걸음 → 진정 ----

  private noticeOtherCats(): void {
    const available = (cat: Cat) => !cat.encounter && this.tickNow >= cat.nextEncounterTick
      && (cat.mode === "idle" || cat.mode === "wander" || (cat.mode === "rest" && cat.pose !== "sleep"))
      && !cat.focus;
    for (let i = 0; i < this.cats.length; i++) {
      const first = this.cats[i]!;
      if (!available(first)) continue;
      for (const second of this.cats.slice(i + 1)) {
        const gap = dist(first.state, second.state);
        if (!available(second) || gap < CAT_MEET_GAP || gap > CAT_MEET_PX) continue;
        if (!this.clearEncounterSegment(first, second.state) || Math.random() > 0.3) continue;
        const retreating = first.place.boldness === second.place.boldness ? (Math.random() < 0.5 ? first : second)
          : first.place.boldness < second.place.boldness ? first : second;
        const encounter: CatEncounter = { first, second, retreating, stage: "approach", until: this.tickNow + sec(4) };
        for (const cat of [first, second]) {
          this.setMode(cat, "encounter", "hissWalk", sec(12));
          cat.encounter = encounter;
          this.fx(cat, "hiss");
        }
        this.faceEachOther(encounter);
        this.encounters.add(encounter);
        break;
      }
    }
  }

  private updateEncounters(): void {
    for (const encounter of this.encounters) {
      const { first, second, retreating } = encounter;
      // 바로 앞에 사람이 움직이면 기존 사람 반응으로 넘긴다.
      if ([...this.state.players.values()].some((p) => p.moving && Math.min(dist(p, first.state), dist(p, second.state)) < STARTLE_PX)) {
        this.finishEncounter(encounter); continue;
      }
      this.faceEachOther(encounter);
      if (encounter.stage === "approach") {
        const gap = dist(first.state, second.state);
        if (gap <= CAT_MEET_GAP + 1 || this.tickNow >= encounter.until) {
          encounter.stage = "hiss"; encounter.until = this.tickNow + sec(1.4);
          first.pose = second.pose = "hiss";
        } else {
          const step = Math.min(CAT_APPROACH_SPEED * TICK_SEC, (gap - CAT_MEET_GAP) / 2);
          const a = this.stepEncounterToward(first, second.state, step);
          const b = this.stepEncounterToward(second, first.state, step);
          if (!a && !b) { this.finishEncounter(encounter); continue; }
        }
      } else if (encounter.stage === "hiss" && this.tickNow >= encounter.until) {
        const other = retreating === first ? second : first;
        encounter.retreatTarget = this.encounterRetreatTarget(retreating, other.state);
        if (!encounter.retreatTarget) { this.finishEncounter(encounter); continue; }
        encounter.stage = "retreat"; encounter.until = this.tickNow + sec(5);
        retreating.pose = "hissBackstep";
        this.fx(retreating, "hiss");
      } else if (encounter.stage === "retreat") {
        const target = encounter.retreatTarget!;
        const moved = this.stepEncounterToward(retreating, target, CAT_BACKSTEP_SPEED * TICK_SEC);
        if (dist(first.state, second.state) >= CAT_CALM_GAP) {
          retreating.pose = "backstep";
          (retreating === first ? second : first).pose = "stand";
        }
        if (!moved || dist(retreating.state, target) < 1 || this.tickNow >= encounter.until) {
          encounter.stage = "calm"; encounter.until = this.tickNow + sec(1.5);
          first.pose = second.pose = "stand";
        }
      } else if (encounter.stage === "calm" && this.tickNow >= encounter.until) {
        this.finishEncounter(encounter);
      }
      this.faceEachOther(encounter);
    }
  }

  private faceEachOther({ first, second }: CatEncounter): void {
    first.state.facing = facingToward(second.state.x - first.state.x, second.state.y - first.state.y, first.state.facing as Facing);
    second.state.facing = facingToward(first.state.x - second.state.x, first.state.y - second.state.y, second.state.facing as Facing);
  }

  /** 선분 전체를 검사해 도착점이 비어 있어도 중간의 나무·울타리를 통과하지 않게 한다. */
  private clearEncounterSegment(cat: Cat, target: Vec2): boolean {
    const steps = Math.max(1, Math.ceil(dist(cat.state, target) / 4));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, p = { x: cat.state.x + (target.x - cat.state.x) * t, y: cat.state.y + (target.y - cat.state.y) * t };
      if (!this.isOpen(p) || dist(p, cat.home) > cat.place.roamPx * 1.4) return false;
    }
    return true;
  }

  private stepEncounterToward(cat: Cat, target: Vec2, step: number): boolean {
    const gap = dist(cat.state, target);
    if (gap < 0.01) return false;
    const t = Math.min(1, step / gap), p = { x: cat.state.x + (target.x - cat.state.x) * t, y: cat.state.y + (target.y - cat.state.y) * t };
    if (!this.clearEncounterSegment(cat, p) || this.cats.some((other) => other !== cat && dist(other.state, p) < 22)) return false;
    cat.state.x = p.x; cat.state.y = p.y;
    return true;
  }

  private encounterRetreatTarget(cat: Cat, other: Vec2): Vec2 | undefined {
    const base = Math.atan2(cat.state.y - other.y, cat.state.x - other.x);
    for (const distance of [64, 48, 32]) for (const turn of [0, 0.4, -0.4, 0.8, -0.8]) {
      const p = { x: cat.state.x + Math.cos(base + turn) * distance, y: cat.state.y + Math.sin(base + turn) * distance };
      if (this.clearEncounterSegment(cat, p) && this.cats.every((c) => c === cat || dist(c.state, p) >= 22)) return p;
    }
    return undefined;
  }

  private finishEncounter(encounter: CatEncounter): void {
    this.encounters.delete(encounter);
    for (const cat of [encounter.first, encounter.second]) {
      cat.encounter = undefined;
      cat.nextEncounterTick = this.tickNow + sec(rand(60, 90));
      this.setMode(cat, "rest", "sit", sec(rand(3, 5)));
      cat.state.action = "sit";
    }
  }

  // ---- 살피기·반응 ----

  /** 주변 사람마다 가만히 있는지, 다가오는지 */
  private perceive(cat: Cat): void {
    for (const [id, p] of this.state.players) {
      const d = dist(p, cat.state);
      let s = cat.seen.get(id);
      if (!s) {
        s = { last: { x: p.x, y: p.y }, lastDist: d, stillTicks: 0, approachTicks: 0 };
        cat.seen.set(id, s);
      }
      const moved = Math.hypot(p.x - s.last.x, p.y - s.last.y) > 0.3;
      s.stillTicks = moved ? 0 : s.stillTicks + 1;
      s.approachTicks = moved && d < s.lastDist - 0.4 ? s.approachTicks + 1 : 0;
      s.last = { x: p.x, y: p.y };
      s.lastDist = d;
    }
  }

  /** 다가오는 사람에게 반응 (하던 일을 끊는다). 도망치는 중이면 계속 도망 */
  private react(cat: Cat): void {
    if (cat.mode === "flee") return;
    const asleep = cat.pose === "sleep" && cat.path.length === 0;
    let threat: { id: string; p: PlayerState; d: number } | undefined;
    for (const [id, p] of this.state.players) {
      const s = cat.seen.get(id);
      if (!s || s.approachTicks < 2 || s.lastDist > WARY_PX || id === this.feeder(cat)) continue;
      if (this.trustOf(cat, id) >= CALM_TRUST) continue;
      if (!threat || s.lastDist < threat.d) threat = { id, p, d: s.lastDist };
    }
    if (!threat) return;
    const trust = this.trustOf(cat, threat.id);
    if (asleep && threat.d > WAKE_PX) return;
    if (trust >= WARY_TRUST) {
      // 친한 사람: 피하지 않고 쳐다본다. 바짝 붙을 때만 살짝 비켜선다
      if (threat.d < BUMP_PX && this.tickNow - cat.lastWaryTick > sec(2)) this.stepAway(cat, threat.p, threat.id);
      else if (cat.path.length === 0 && cat.mode !== "near" && cat.mode !== "petted") cat.focus = threat.id;
      return;
    }
    if (threat.d < STARTLE_PX) {
      // 바로 앞까지 다가옴: 낯설면 놀라서 도망, 조금 낯이 익었으면 한 발짝만
      if (trust < WARY_TRUST * 0.6) this.flee(cat, threat.p, threat.id);
      else this.stepAway(cat, threat.p, threat.id);
      return;
    }
    if (this.tickNow - cat.lastWaryTick < sec(0.8) || cat.mode === "stepAway") return;
    this.stepAway(cat, threat.p, threat.id);
  }

  // ---- 다음 할 일 정하기 ----

  private decide(cat: Cat): void {
    // 쓰다듬기가 끝나면 (♥2 부터) 손에 머리 박치기 한 번
    if (cat.mode === "petted" && cat.focus && cat.pose !== "sleep" && this.level(cat, cat.focus) >= 2 && Math.random() < 0.6) {
      return this.setMode(cat, "near", "headBump", sec(1.6));
    }
    if (this.waitForOwner(cat)) return;
    if (this.followFeeder(cat)) return;
    // 쉼터에서 친한 사람 때문에 깨어 나왔으면 기지개 없이 곧장 달려간다
    const call = cat.denCall, caller = call ? this.state.players.get(call) : undefined;
    cat.denCall = undefined;
    if (call && caller && this.comeToFriend(cat, caller, call)) return;
    const prev = cat.mode;
    const prevPose = cat.pose;
    // 자고 일어나면 기지개. 식빵 자세에서도 자주
    if (prev === "rest" && (prevPose === "sleep" || (prevPose === "loaf" && Math.random() < 0.6))) {
      this.setMode(cat, "idle", "stretch", sec(1.8));
      return;
    }
    // 놀라서 도망친 뒤에는 그루밍으로 진정
    if (prev === "watch" && cat.focus && Math.random() < 0.5) {
      this.setMode(cat, "rest", "groom", sec(rand(2.5, 4.5)));
      cat.focus = undefined;
      return;
    }
    if (this.trySocial(cat)) return;
    if (this.tryFollow(cat)) return;
    cat.focus = undefined;
    this.autonomous(cat);
  }

  /**
   * 쉬거나(깊이 잠든 것 제외) 산책하는 중에도 가끔 주변을 살펴, 가만히 있는 사람이 있으면 하던 일을 그만두고 다가간다.
   * (안 그러면 식빵·잠이 끝날 때까지 수십 초 동안 사람을 모른 척한다)
   */
  private noticeStillPeople(cat: Cat): void {
    if (this.tickNow % sec(CHECK_SOCIAL_SEC) !== 0 || this.ownerSledding(cat)) return;
    const busy = cat.mode !== "idle" && cat.mode !== "rest" && cat.mode !== "wander";
    if (busy || (cat.mode === "rest" && cat.pose === "sleep") || cat.pose === "stretch") return;
    this.trySocial(cat, 0.5);
  }

  /** 가만히 있거나 앉아 있는 사람에게 다가가기. eagerness: 처음 관심을 가질 확률 배율 */
  private trySocial(cat: Cat, eagerness = 1): boolean {
    let best: { id: string; p: PlayerState; score: number; d: number } | undefined;
    for (const [id, p] of this.state.players) {
      const s = cat.seen.get(id);
      if (!s) continue;
      const d = s.lastDist;
      if (d > INVITE_PX) continue;
      const seated = p.seatId !== "";
      if (s.stillTicks < sec(seated || this.level(cat, id) >= 4 ? STILL_SEATED_SEC : STILL_SEC)) continue;
      const trust = this.trustOf(cat, id);
      const hasFood = p.hands.length > 0;
      // 오래 가만히 있을수록 궁금해진다 (최대 2.5배)
      const patience = 1 + Math.min(1.5, s.stillTicks / sec(15));
      const score = (0.15 + cat.place.boldness * 0.4 + trust * 0.7 + (hasFood ? 0.5 : 0) + (seated ? 0.25 : 0)) * patience;
      if (!best || score > best.score) best = { id, p, score, d };
    }
    if (!best) return false;
    // 다가가던 중(멈칫 후)이면 거의 이어서, 처음이면 성격·친밀도에 따라
    const continuing = (cat.mode === "pause" || cat.mode === "near" || cat.mode === "beg" || cat.mode === "petted") && cat.focus === best.id;
    if (!continuing && Math.random() > best.score * 0.7 * eagerness) return false;
    if (best.d <= NEAR_PX + 6) {
      this.arrive(cat, best.p, best.id);
      return true;
    }
    if (!continuing && this.level(cat, best.id) >= 3) return this.comeToFriend(cat, best.p, best.id);
    if (!continuing && this.tickNow - cat.lastCuriousTick > sec(20)) {
      this.fx(cat, "curious");
      cat.lastCuriousTick = this.tickNow;
    }
    return this.approach(cat, best.p, best.id);
  }

  /**
   * ♥3 이상인 사람을 멀리서 알아보면 (걷고 있어도) 하던 일을 그만두고 먼저 다가간다. 머뭇거리지 않고 곧장.
   * ♥5 는 이번 접속에 처음 보면 뛰어와 냐옹 반기고 골골
   */
  private noticeFriends(cat: Cat): void {
    // 산책하며 걷는 중에도 알아보고 방향을 튼다
    if (this.tickNow % sec(1) !== 0 || (cat.path.length > 0 && cat.mode !== "wander") || cat.encounter || cat.focus || this.feeder(cat) || this.ownerSledding(cat)) return;
    if ((cat.mode !== "idle" && cat.mode !== "rest" && cat.mode !== "wander" && cat.mode !== "watch") || (cat.pose === "stretch" && cat.path.length === 0)) return;
    let best: { id: string; p: PlayerState; d: number; level: number } | undefined;
    for (const [id, p] of this.state.players) {
      const s = cat.seen.get(id), level = this.level(cat, id);
      if (!s || level < 3 || s.lastDist > FRIEND_NOTICE_PX || s.lastDist <= NEAR_PX + 24) continue;
      const last = cat.greeted.get(id);
      if (last !== undefined && this.tickNow - last < sec(FRIEND_GREET_SEC[level >= 4 ? 1 : 0])) continue;
      // 깊이 잠들었으면 ♥5 만 깬다
      if (cat.pose === "sleep" && cat.mode === "rest" && level < 5) continue;
      if (!best || level > best.level || (level === best.level && s.lastDist < best.d)) best = { id, p, d: s.lastDist, level };
    }
    if (best) this.comeToFriend(cat, best.p, best.id);
  }

  /**
   * 친한 사람(♥3 이상)에게 머뭇거리지 않고 곧장 간다. ♥5 가 이번 접속에 처음 보는 거면 뛰어가서 냐옹 반기고 골골.
   * 오랜만에 다시 만나면(A-5c) ♥3·4 여도 그렇게 반기고, 도착해서 배를 보이며 뒹군다
   */
  private comeToFriend(cat: Cat, p: PlayerState, id: string): boolean {
    const reunion = !cat.greeted.has(id) && this.reunionOf(id, cat.place.id);
    const welcome = (this.level(cat, id) >= 5 || reunion) && !cat.greeted.has(id), far = dist(p, cat.state) > 160;
    const target = this.openNear(p, cat.state);
    // ♥5 처음: 냐옹하며 종종걸음. 그 밖엔 꼬리를 세우고 걸어온다 (멀면 뛰어서)
    if (!target || !this.goTo(cat, target, welcome ? TROT_SPEED : far ? CAT_SPEED.run : CAT_SPEED.walk + 20, "approach", true)) return false;
    if (welcome || !far) cat.gait = welcome ? "trotMeow" : "tailUpWalk";
    cat.greeted.set(id, this.tickNow);
    cat.focus = id;
    cat.state.facing = facingToward(p.x - cat.state.x, p.y - cat.state.y, cat.state.facing as Facing);
    this.fx(cat, welcome ? "meow" : "curious");
    cat.afterPath = () => {
      if (!this.state.players.has(id)) return this.setMode(cat, "idle", "stand", sec(1));
      if (dist(cat.state, p) > NEAR_PX + 40) {
        // 그새 걸어가 버렸으면: 따라올 만큼 친하면 또 따라가고, 아니면 앉아서 쳐다본다
        if (this.level(cat, id) >= 4 && this.tryFollow(cat)) return;
        return this.setMode(cat, "watch", "sit", sec(rand(1.5, 2.5)));
      }
      cat.rollAfterRub = reunion;
      this.arrive(cat, p, id, true);
      // 몸 비비기를 못 했으면(벤치 등) 바로 뒹굴기
      if (reunion && cat.path.length === 0) { cat.rollAfterRub = false; this.flash(cat, "roll", sec(3)); this.fx(cat, "meow"); }
      else if (welcome && !reunion) { this.flash(cat, "meow", sec(1.4)); this.fx(cat, "purr"); }
    };
    return true;
  }

  /**
   * 따라갈 사람: 간식을 준 사람 (따라다니는 시간이 남았고, 아직 너무 멀어지지 않았을 때), 아니면 주인 (A-4b, 시간·거리 제한 없음).
   * 주인이 썰매를 타는 동안은 따라가지 않고 마지막 자리에서 기다린다 (waitForOwner)
   */
  private feeder(cat: Cat): string | undefined {
    if (cat.fedBy) {
      const p = this.state.players.get(cat.fedBy);
      if (!p || this.tickNow >= cat.fedUntil || dist(p, cat.state) > FEED_FOLLOW.giveUpPx) cat.fedBy = undefined;
      if (cat.fedBy) return cat.fedBy;
    }
    const owner = this.ownerOf(cat.place.id), p = owner ? this.state.players.get(owner) : undefined;
    if (!owner || !p || p.sled) return undefined;
    cat.ownerSeen = { x: p.x, y: p.y };
    return owner;
  }

  /** 주인이 이 방에서 썰매를 타는 중 */
  private ownerSledding(cat: Cat): boolean {
    const owner = this.ownerOf(cat.place.id);
    return !!owner && !!this.state.players.get(owner)?.sled;
  }

  /** 주인이 썰매를 타는 동안: 마지막으로 걷던 자리로 가서 앉거나 식빵 자세로 기다린다. 기다릴 일이 없으면 false */
  private waitForOwner(cat: Cat): boolean {
    if (!this.ownerSledding(cat)) return false;
    const spot = cat.ownerSeen ?? cat.state;
    cat.focus = undefined;
    if (dist(cat.state, spot) > NEAR_PX + 24) {
      const target = this.openNear(spot, cat.state) ?? spot;
      if (this.goTo(cat, target, dist(cat.state, spot) > 110 ? CAT_SPEED.run : CAT_SPEED.walk + 20, "wander", true)) {
        cat.afterPath = () => this.setMode(cat, "rest", "sit", sec(rand(2, 4)));
        return true;
      }
    }
    this.setMode(cat, "rest", weighted<CatAction>([[4, "loaf"], [3, "sit"], [2, "groom"], [2, "sleep"]]), sec(rand(6, 14)));
    return true;
  }

  /** 주인 뒤로 줄지어 설 자리: 같은 주인을 따라다니는 고양이 중 몇 번째인지(slot)만큼 뒤로 (막혀 있으면 옆 빈 곳) */
  /** 주인 곁 내 자리: 서 있으면 뒤로 줄, 벤치에 앉아 있으면 옆 빈칸(올라가 앉기)이나 벤치 앞 바닥 */
  private ownerSpot(cat: Cat, owner: string, p: PlayerState): { spot: Vec2; perch?: Perch } | undefined {
    if (!p.seatId) { const spot = this.behindOwner(cat, owner, p); return spot && { spot }; }
    if (cat.perch?.seat === p.seatId) return { spot: cat.perch.at, perch: cat.perch };
    const seat = this.seats.get(p.seatId), [fx, fy] = SEAT_FRONT[p.facing] ?? [0, 1];
    const front = (q: Vec2, r = 26) => ({ x: q.x + fx * r, y: q.y + fy * r });
    if (seat?.kind === "bench") {
      const taken = new Set<number>();
      for (const q of this.state.players.values()) if (q.seatId === seat.id) taken.add(q.seatSlot);
      for (const c of this.cats) if (c !== cat && c.perch?.seat === seat.id) taken.add(c.perch.slot);
      const free = seat.slots.map((pos, slot) => ({ pos, slot })).filter((s) => !taken.has(s.slot)).sort((a, b) => dist(a.pos, p) - dist(b.pos, p))[0];
      const ground = free && front(free.pos);
      // 좌판 가운데쯤 (사람 발밑 자리보다 조금 뒤)
      if (free && ground && this.isOpen(ground)) return { spot: ground, perch: { seat: seat.id, slot: free.slot, at: front(free.pos, -4), ground } };
    }
    // 빈칸이 없으면 벤치 앞 바닥, 주인 발치 양옆으로 (고양이마다 다른 자리)
    const rank = Math.max(0, this.cats.filter((c) => this.ownerOf(c.place.id) === owner && !c.perch).indexOf(cat));
    const base = front(p, 30), [sx, sy] = fx === 0 ? [1, 0] : [0, 1], offs = [-30, 30, -60, 60, 0, -90, 90];
    for (let i = 0; i < offs.length; i++) {
      const k = offs[(rank + i) % offs.length]!, q = { x: base.x + sx * k, y: base.y + sy * k };
      if (this.isOpen(q) && !crowded(this.state, cat.place.id, q)) return { spot: q };
    }
    const spot = this.openNear(base, cat.state);
    return spot && { spot };
  }

  /** 벤치 빈칸으로 폴짝 올라간다 (주인 쪽을 보고 앉는 방향은 벤치 방향) */
  private hopUp(cat: Cat, perch: Perch): void {
    const seat = this.seats.get(perch.seat);
    cat.perch = perch; cat.path = []; cat.gait = undefined;
    Object.assign(cat.state, { x: perch.at.x, y: perch.at.y, seat: perch.seat });
    if (seat) cat.state.facing = seat.facing;
  }

  /** 벤치 앞 바닥으로 폴짝 내려온다 */
  private hopDown(cat: Cat): void {
    const perch = cat.perch!;
    cat.perch = undefined;
    Object.assign(cat.state, { x: perch.ground.x, y: perch.ground.y, seat: "" });
  }

  /** 깨는 중이면 true (이번 틱은 그대로). 곁에서 자는데 그 사람이 일어나거나 멀어지면 깨기 시작 */
  private wakeUp(cat: Cat): boolean {
    if (cat.wakeUntil) {
      if (this.tickNow < cat.wakeUntil) return true;
      cat.wakeUntil = 0; cat.sleepSeat = undefined;
      if (cat.perch && !this.perchHolds(cat)) this.hopDown(cat);
      this.setMode(cat, "idle", "stand", sec(0.4));
      return false;
    }
    if (cat.pose !== "sleep" || cat.mode !== "near" || !cat.focus || cat.path.length > 0) { cat.sleepSeat = undefined; return false; }
    const p = this.state.players.get(cat.focus);
    if (p?.seatId) cat.sleepSeat = p.seatId;
    const woke = !p || dist(p, cat.state) > NEAR_PX + 40 || (cat.perch ? !this.perchHolds(cat) : !!cat.sleepSeat && p.seatId !== cat.sleepSeat);
    if (!woke) return false;
    this.setMode(cat, "near", "stretch", sec(WAKE_SEC));
    cat.wakeUntil = this.tickNow + sec(WAKE_SEC);
    if (p) cat.state.facing = facingToward(p.x - cat.state.x, p.y - cat.state.y, cat.state.facing as Facing);
    this.fx(cat, "wake");
    return true;
  }

  /** 벤치 위에 계속 있어도 되는지: 주인이 그 벤치에 앉아 있고, 다른 고양이와 마주치는 중이 아님 */
  private perchHolds(cat: Cat): boolean {
    const owner = this.ownerOf(cat.place.id), p = owner ? this.state.players.get(owner) : undefined;
    return !!p && p.seatId === cat.perch!.seat && !cat.encounter && !cat.fedBy && cat.mode !== "flee" && cat.mode !== "stepAway";
  }

  private behindOwner(cat: Cat, owner: string, p: PlayerState): Vec2 | undefined {
    const slot = this.cats.filter((c) => this.ownerOf(c.place.id) === owner).indexOf(cat);
    const back = ({ down: [0, -1], up: [0, 1], left: [1, 0], right: [-1, 0] } as Record<string, number[]>)[p.facing] ?? [0, -1];
    const q = { x: p.x + back[0]! * (30 + slot * 34), y: p.y + back[1]! * (30 + slot * 34) };
    return this.isOpen(q) && !crowded(this.state, cat.place.id, q) ? q : this.openNear(p, cat.state);
  }

  /** 간식 준 사람 옆으로 간다. 옆이면 앉거나 식빵으로 잠깐 기다린다. 따라갈 사람이 없으면 false */
  private followFeeder(cat: Cat): boolean {
    const id = this.feeder(cat);
    const p = id ? this.state.players.get(id) : undefined;
    if (!id || !p) return false;
    const owned = !cat.fedBy && id === this.ownerOf(cat.place.id), hello = owned && !cat.greeted.has(id);
    cat.focus = id;
    const d = dist(p, cat.state), near = owned ? this.ownerSpot(cat, id, p) : undefined, slot = near?.spot;
    // 주인을 따라다니는 고양이는 저마다 자기 줄 자리에 서야 겹치지 않는다
    if (slot ? dist(slot, cat.state) <= 12 : d <= NEAR_PX + 24) {
      // 주인 옆: 단짝처럼 지낸다 (처음 반길 땐 다리에 몸 비비기, 앉아 있으면 골골송·꾹꾹이·같이 잠)
      if (owned) {
        cat.greeted.set(id, this.tickNow);
        // 처음 반길 때만 다리에 몸을 비비며 한 바퀴, 벤치에 앉아 있으면 골골송·꾹꾹이·같이 잠 (arrive), 그 밖엔 자기 줄 자리에서 쉰다
        if (hello && this.rubAround(cat, p, id)) return true;
        // 벤치에 앉아 있으면 옆 빈칸으로 폴짝 올라가 같이 앉는다
        if (near?.perch && !cat.perch) this.hopUp(cat, near.perch);
        if (p.seatId) this.arrive(cat, p, id);
        else this.setMode(cat, "near", weighted<CatAction>([[5, "sit"], [3, "loaf"], [1, "groom"]]), sec(rand(4, 10)));
      }
      else this.setMode(cat, "near", p.seatId ? "loaf" : "sit", sec(rand(1.5, 3)));
      return true;
    }
    const target = slot ?? this.openNear(p, cat.state);
    if (!target || !this.goTo(cat, target, d > 110 ? CAT_SPEED.run : CAT_SPEED.walk + 30, "follow", true)) {
      this.setMode(cat, "watch", "stand", sec(0.8));
      return true;
    }
    // 주인이 들어오면 냐옹하며 달려온다. 가까우면 꼬리를 세우고 종종걸음
    if (owned) {
      if (hello) { this.fx(cat, "meow"); if (d < 200) { cat.speed = TROT_SPEED; cat.gait = "trotMeow"; } }
      else if (d <= 110) cat.gait = "tailUpWalk";
    }
    cat.afterPath = () => this.followFeeder(cat) || this.setMode(cat, "idle", "stand", sec(1));
    return true;
  }

  /** 간식 준 사람이 걸어가 버리면, 앉아 있던 고양이도 일어나 따라간다 (먹는 중·쓰다듬받는 중엔 그대로) */
  private keepUpWithFeeder(cat: Cat): void {
    const id = this.feeder(cat);
    const p = id ? this.state.players.get(id) : undefined;
    if (!p || cat.mode === "petted" || cat.mode === "flee" || cat.mode === "stepAway" || cat.encounter) return;
    const end = cat.path[cat.path.length - 1];
    // 주인을 따라다니면 자기 줄 자리에서 벗어났을 때, 아니면 사람에게서 멀어졌을 때
    const slot = !cat.fedBy && id === this.ownerOf(cat.place.id) ? this.ownerSpot(cat, id!, p)?.spot : undefined;
    if (slot ? (end ? dist(end, slot) : dist(slot, cat.state)) > 40 : end ? dist(end, p) > NEAR_PX + 40 : dist(p, cat.state) > NEAR_PX + 30) this.followFeeder(cat);
  }

  /**
   * 친한 사람(♥1 이상)이 걸어가면 따라 걷는다. ♥1 은 몇 발짝, 단계가 오를수록 더 멀리 (FOLLOW_BY_LEVEL.cat): 걸을 만큼 다 걸으면
   * 앉아서 바라보며 쉬었다가 또 따라온다. ♥4 이상은 자다가도 일어나 따라온다. 따라가는 중에 사람이 방향을 바꾸면 길을 다시 잡는다
   * (쓰다듬받는 중·도망·마주침·간식 준 사람 따라가기 중엔 그대로)
   */
  private keepUpWithFriend(cat: Cat): void {
    if (cat.mode === "petted" || cat.mode === "flee" || cat.mode === "stepAway" || cat.mode === "zoom" || cat.encounter || this.feeder(cat) || this.ownerSledding(cat)) return;
    const following = cat.mode === "follow" && cat.path.length > 0 && cat.focus;
    for (const [id, p] of this.state.players) {
      const s = cat.seen.get(id);
      const lv = this.level(cat, id);
      if (!s || (following && id !== cat.focus) || lv < 1 || s.lastDist > FOLLOW_BY_LEVEL.cat.lostPx[lv]!) continue;
      // 자고 있으면 ♥4 부터만 일어나서
      if (!following && lv < 4 && cat.pose === "sleep" && cat.mode === "rest") continue;
      const end = cat.path[cat.path.length - 1];
      if (following ? !end || dist(end, p) <= NEAR_PX + 40 : s.stillTicks > 0 || s.lastDist <= NEAR_PX + 40) continue;
      // 이번에 걸을 만큼 다 걸었으면 쉬는 동안은 바라보기만, 쉬고 나면 새로
      let t = cat.trail;
      if (t?.id === id && t.walked >= t.budget) { if (this.tickNow < t.restUntil) continue; t = undefined; }
      if (!t || t.id !== id) cat.trail = t = { id, walked: 0, budget: FOLLOW_BY_LEVEL.cat.walkPx[lv]!, restUntil: 0 };
      const target = this.openNear(p, cat.state);
      // 낮은 단계는 천천히 걸어서, 높은 단계는 멀면 뛰어서
      if (!target || !this.goTo(cat, target, lv >= 4 && s.lastDist > 140 ? CAT_SPEED.run : lv >= 3 ? CAT_SPEED.walk + 30 : CAT_SPEED.walk + 10, "follow", true)) continue;
      if (lv >= 3 && s.lastDist <= 140) cat.gait = "tailUpWalk";
      cat.focus = id;
      cat.afterPath = () => dist(cat.state, p) <= NEAR_PX + 30 ? this.arrive(cat, p, id) : this.setMode(cat, "watch", "sit", sec(rand(0.6, 1.2)));
      return;
    }
  }

  /** 아주 친한 사람이 걸어가면 가끔 따라간다 */
  private tryFollow(cat: Cat): boolean {
    for (const [id, p] of this.state.players) {
      const s = cat.seen.get(id);
      if (!s || this.trustOf(cat, id) < FOLLOW_TRUST || s.stillTicks > 0) continue;
      // ♥4 이상이면 거의 늘 따라온다
      const close = this.level(cat, id) >= 4;
      if (s.lastDist < 40 || s.lastDist > (close ? 300 : 220) || Math.random() > (close ? 0.9 : 0.4)) continue;
      const target = this.openNear({ x: p.x, y: p.y + 20 }, cat.state);
      if (!target || !this.goTo(cat, target, s.lastDist > 140 ? CAT_SPEED.run : CAT_SPEED.walk + 20, "follow")) continue;
      cat.focus = id;
      cat.afterPath = () => this.setMode(cat, "watch", "sit", sec(rand(1, 2.5)));
      return true;
    }
    return false;
  }

  /** 혼자 할 일 (가중치 뽑기) */
  private autonomous(cat: Cat): void {
    // 혼자일 때 집에서 너무 멀면 돌아간다 (멀면 몇 번에 나눠 걷는다). 사람과 있을 때는 범위 제한 없음
    if (dist(cat.state, cat.home) > cat.place.roamPx * 0.85) {
      const back = this.randomOpen(cat.home, 32, cat.place.roamPx * 0.4);
      if (back && this.goTo(cat, back, CAT_SPEED.walk, "wander", true)) return;
    }
    const alert = this.tickNow - cat.lastWaryTick < sec(ALERT_SEC);
    const pick = weighted<() => void>([
      [30, () => this.wander(cat)],
      [12, () => this.setMode(cat, "idle", "stand", sec(rand(2, 4)))],
      [16, () => this.setMode(cat, "rest", "sit", sec(rand(6, 14)))],
      [alert ? 3 : 12, () => this.setMode(cat, "rest", "loaf", sec(rand(12, 25)))],
      [alert ? 0 : this.quiet(cat) ? 10 : 3, () => this.sleepSomewhere(cat, sec(rand(25, 50)))],
      [10, () => this.setMode(cat, "rest", "groom", sec(rand(3, 6)))],
      [4, () => this.zoom(cat)],
      [4, () => this.setMode(cat, "idle", "meow", sec(1.2))],
    ]);
    pick();
  }

  // ---- 동물 쉼터 (shared petHouses): 근처 빈 방 예약 → 문 앞까지 걷기 → 안에서 잠 → 깨면 문 앞으로 나와 기지개 ----

  /** 잘 때: 근처에 빈 쉼터 방이 있으면 거기 가서 자고, 없으면 그 자리에서 잔다 */
  private sleepSomewhere(cat: Cat, ticks: number): void {
    const room = Math.random() < DEN_CHANCE ? this.houses?.reserve(cat.place.id, "cat", cat.place.coat, cat.state, cat.home, cat.place.roamPx) : undefined;
    if (room && this.goTo(cat, room.front, CAT_SPEED.walk, "wander")) {
      const enter = () => this.enterDen(cat, ticks);
      cat.den = { room, inside: false, enter };
      cat.afterPath = enter;
      return;
    }
    if (room) this.houses!.release(cat.place.id);
    this.setMode(cat, "rest", "sleep", ticks);
  }

  private enterDen(cat: Cat, ticks: number): void {
    const den = cat.den, spot = den?.room.room.sleep.cat;
    if (!den || !spot) { this.leaveDen(cat); return this.setMode(cat, "rest", "sleep", ticks); }
    den.inside = true;
    this.setMode(cat, "rest", "sleep", ticks);
    const at = petHouseToMap(den.room.house, spot.at[0], spot.at[2], this.grid.tileSize);
    Object.assign(cat.state, { x: at.x, y: at.y, house: den.room.key, facing: den.room.house.front });
  }

  /** 쉼터 안: 다 자거나, 주인이 들어왔거나, 친한 사람(♥3 이상)이 근처에 오면 깨어 나온다 */
  private inDen(cat: Cat): void {
    const owner = this.ownerOf(cat.place.id);
    let wake = this.tickNow >= cat.until || (!!owner && this.state.players.has(owner));
    if (!wake && this.tickNow % sec(1) === 0) {
      let best: { id: string; level: number; d: number } | undefined;
      for (const [id, s] of cat.seen) {
        const level = this.level(cat, id), last = cat.greeted.get(id);
        if (!this.state.players.has(id) || level < DEN_WAKE_LEVEL || s.lastDist > FRIEND_NOTICE_PX) continue;
        if (last !== undefined && this.tickNow - last < sec(FRIEND_GREET_SEC[level >= 4 ? 1 : 0])) continue;
        if (!best || level > best.level || (level === best.level && s.lastDist < best.d)) best = { id, level, d: s.lastDist };
      }
      if (best) { wake = true; cat.denCall = best.id; this.fx(cat, "meow"); }
    }
    if (wake) this.leaveDen(cat);
  }

  /** 예약을 놓는다. 안에 있었으면 문 앞으로 나와(그동안 자는 자세) 기지개를 켠다 */
  private leaveDen(cat: Cat): void {
    const den = cat.den;
    cat.den = undefined;
    this.houses?.release(cat.place.id);
    if (!den?.inside) return;
    Object.assign(cat.state, { x: den.room.front.x, y: den.room.front.y, house: "", facing: den.room.house.front });
    this.setMode(cat, "rest", "sleep", sec(DEN_EXIT_SEC));
  }

  /** 근처에 움직이는 사람이 없다 (잠들기 좋음) */
  private quiet(cat: Cat): boolean {
    for (const s of cat.seen.values()) if (s.lastDist < 160 && s.stillTicks === 0) return false;
    return true;
  }

  // ---- 행동들 ----

  private wander(cat: Cat): void {
    const target = this.randomOpen(cat.state, 64, 200, cat);
    if (!target || !this.goTo(cat, target, CAT_SPEED.walk, "wander")) this.setMode(cat, "idle", "stand", sec(2));
  }

  /** 우다다: 갑자기 뛰어갔다가 멈춰서 앉거나 그루밍 (반은 한 번 더 꺾어서 뜀) */
  private zoom(cat: Cat, again = Math.random() < 0.5): void {
    const target = this.randomOpen(cat.state, 120, 230, cat);
    if (!target || !this.goTo(cat, target, CAT_SPEED.run, "zoom")) return this.setMode(cat, "idle", "stand", sec(1));
    cat.afterPath = () => (again ? this.zoom(cat, false) : this.setMode(cat, "rest", Math.random() < 0.5 ? "groom" : "sit", sec(rand(2, 5))));
  }

  /**
   * 깜짝 놀라 사람 쪽을 본 채로 뒤로 폴짝 → 그 자리에 앉아 쳐다본다.
   * 바로 뒤가 비어 있으면 곧장 뛰고(길찾기 경유점 없이), 막혀 있으면 길을 따라 물러난다
   */
  private stepAway(cat: Cat, from: Vec2, sessionId: string): void {
    const s = cat.state;
    cat.lastWaryTick = this.tickNow;
    cat.focus = sessionId;
    s.facing = facingToward(from.x - s.x, from.y - s.y, s.facing as Facing);
    this.fx(cat, "startle");
    const target = this.awayFrom(cat, from, STEP_AWAY_PX);
    if (!target) return this.setMode(cat, "watch", "sit", sec(1.5));
    const mid = { x: (s.x + target.x) / 2, y: (s.y + target.y) / 2 };
    if (this.isOpen(mid) && this.isOpen(target)) {
      cat.mode = "stepAway";
      cat.path = [target];
      cat.speed = CAT_SPEED.hop;
      cat.flashUntil = 0;
    } else if (!this.goTo(cat, target, CAT_SPEED.hop, "stepAway")) {
      return this.setMode(cat, "watch", "sit", sec(1.5));
    }
    cat.afterPath = () => this.setMode(cat, "watch", "sit", sec(rand(1.5, 2.5)));
  }

  /** 깜짝 놀라 도망. 멀리 가서 돌아본다 */
  private flee(cat: Cat, from: Vec2, sessionId: string): void {
    cat.lastWaryTick = this.tickNow;
    this.fx(cat, "startle");
    const target = this.awayFrom(cat, from, FLEE_PX) ?? this.awayFrom(cat, from, FLEE_PX / 2);
    cat.focus = sessionId;
    if (!target || !this.goTo(cat, target, CAT_SPEED.run, "flee")) return this.stepAway(cat, from, sessionId);
    cat.afterPath = () => this.setMode(cat, "watch", "stand", sec(rand(1.5, 2.5)));
  }

  /** 머뭇머뭇 다가가기: 두 칸 걷고 멈칫(앉거나 서서 쳐다봄), 그 사이 계속 가만히 있으면 또 다가간다 */
  private approach(cat: Cat, p: PlayerState, sessionId: string): boolean {
    const target = this.openNear(p, cat.state);
    if (!target) return false;
    if (!this.goTo(cat, target, CAT_SPEED.walk, "approach")) return false;
    cat.focus = sessionId;
    if (cat.path.length > APPROACH_STEP_TILES + 1) cat.path = cat.path.slice(0, APPROACH_STEP_TILES);
    cat.afterPath = () => {
      if (dist(cat.state, p) <= NEAR_PX + 6) this.arrive(cat, p, sessionId);
      else this.setMode(cat, "pause", Math.random() < 0.5 ? "sit" : "stand", sec(rand(0.8, 2.2)));
    };
    return true;
  }

  /** 사람 옆에 도착: 간식이 있으면 조르기, 벤치에 앉아 있으면 식빵·잠, 아니면 옆에 앉기 */
  private arrive(cat: Cat, p: PlayerState, sessionId: string, greeting = false): void {
    const first = cat.focus !== sessionId || (cat.mode !== "near" && cat.mode !== "beg");
    if (first) this.addTrust(cat, sessionId, TRUST_ARRIVE);
    // 멈춰 선 사람 곁에 다시 오면 따라 걷기는 새로 (다음에 걸어가면 또 그만큼). 걷는 사람을 따라잡은 건 이어서 센다
    if (cat.trail?.id === sessionId && (cat.seen.get(sessionId)?.stillTicks ?? 0) >= sec(1)) cat.trail = undefined;
    cat.focus = sessionId;
    if (p.hands.length > 0) {
      this.setMode(cat, "beg", "sit", sec(rand(8, 14)));
      cat.nextBegMeowTick = this.tickNow + sec(0.6);
      return;
    }
    const level = this.level(cat, sessionId);
    if (p.seatId) {
      // ♥5 는 꾹꾹이를 한 뒤 벤치 옆자리에서 거의 같이 잠들고, ♥3 이상은 옆에 앉아 골골송
      if (level >= 5 && cat.pose !== "knead" && cat.pose !== "sleep") return this.setMode(cat, "near", "knead", sec(rand(4, 6)));
      if (level >= 5) return this.setMode(cat, "near", cat.pose === "knead" || Math.random() < 0.7 ? "sleep" : "purrSit", sec(rand(15, 35) * 1.6));
      // 처음엔 늘 골골송, 그다음엔 골골송·식빵을 오간다
      if (level >= 3) return this.setMode(cat, "near", cat.pose !== "purrSit" || Math.random() < 0.5 ? "purrSit" : "loaf", sec(rand(15, 35) * (level >= 4 ? 1.6 : 1)));
      return this.setMode(cat, "near", Math.random() < 0.3 ? "sleep" : "loaf", sec(rand(15, 35)));
    }
    // ♥3 이상: 서 있는 사람에게 처음 오면 다리에 몸을 비비며 한 바퀴 (8자). 먼저 반기러 왔으면 늘
    if (level >= 3 && first && (greeting || Math.random() < 0.5) && this.rubAround(cat, p, sessionId)) return;
    // ♥3 부터는 앉아서 사람을 바라보는 시간이 길다 (그동안 눈 깜빡이기·상체 들어 냐옹), ♥4 는 식빵·잠도
    const poses: [number, CatAction][] = level >= 4 ? [[6, "sit"], [3, "loaf"], [1, "groom"], [2, "sleep"]] : level >= 3 ? [[8, "sit"], [3, "loaf"], [1, "groom"]] : [[6, "sit"], [3, "loaf"], [2, "groom"]];
    this.setMode(cat, "near", weighted<CatAction>(poses), sec(rand(6, 16) * (level >= 4 ? 1.6 : 1)));
  }

  /** 사람 다리에 몸을 비비며 앞을 지나 반대쪽으로, 가끔은 한 번 더 되돌아온다 (8자). 지나갈 자리가 막혀 있으면 false */
  private rubAround(cat: Cat, p: PlayerState, sessionId: string, again = Math.random() < 0.5): boolean {
    const side = cat.state.x >= p.x ? 1 : -1, r = NEAR_PX - 14;
    const front = { x: p.x, y: p.y + 12 }, other = { x: p.x - side * r, y: p.y + 2 };
    if (!this.isOpen(front) || !this.isOpen(other)) return false;
    cat.mode = "near"; cat.focus = sessionId;
    cat.path = [front, other]; cat.speed = RUB_SPEED; cat.gait = "rub"; cat.flashUntil = 0;
    cat.afterPath = () => {
      if (again && this.state.players.get(sessionId) === p && this.rubAround(cat, p, sessionId, false)) return;
      if (cat.rollAfterRub) { cat.rollAfterRub = false; this.setMode(cat, "near", "roll", sec(3)); this.fx(cat, "meow"); return; }
      this.setMode(cat, "near", "sit", sec(rand(4, 8)));
    };
    return true;
  }

  /** 친한 사람 옆에 앉아 있으면 가끔: 천천히 눈 깜빡이기(♥3), 서 있는 사람에게 상체 들어 냐옹(♥4) */
  private loveGestures(cat: Cat): void {
    if (cat.mode !== "near" || !cat.focus || cat.path.length > 0 || cat.pose !== "sit" || this.tickNow < cat.nextLoveTick || this.tickNow < cat.flashUntil) return;
    const p = this.state.players.get(cat.focus), level = this.level(cat, cat.focus);
    cat.nextLoveTick = this.tickNow + sec(rand(6, 12));
    if (!p || level < 3) return;
    if (level >= 4 && !p.seatId && Math.random() < 0.45) { this.flash(cat, "rearMeow", sec(2.2)); this.fx(cat, "meow"); }
    else this.flash(cat, "slowBlink", sec(3));
  }

  // ---- 매 틱 ----

  private move(cat: Cat): void {
    if (cat.perch) this.hopDown(cat);
    const s = cat.state, from = { x: s.x, y: s.y };
    let budget = cat.speed * TICK_SEC;
    while (budget > 0 && cat.path.length > 0) {
      const wp = cat.path[0]!;
      const d = Math.hypot(wp.x - s.x, wp.y - s.y);
      // 뒤로 폴짝 뛸 때는 사람 쪽을 계속 본다
      if (d > 0.01 && cat.mode !== "stepAway") s.facing = facingToward(wp.x - s.x, wp.y - s.y, s.facing as Facing);
      if (d <= budget) {
        s.x = wp.x;
        s.y = wp.y;
        budget -= d;
        cat.path.shift();
      } else {
        s.x += ((wp.x - s.x) / d) * budget;
        s.y += ((wp.y - s.y) / d) * budget;
        budget = 0;
      }
    }
    // 친한 사람을 따라 걷는 중이면 걸은 만큼 세고, 이번에 걸을 만큼 다 걸었으면 멈춰 앉아 바라본다
    const t = cat.trail;
    if (t && cat.mode === "follow" && cat.focus === t.id) {
      t.walked += dist(from, s);
      if (t.walked >= t.budget) {
        const lv = this.level(cat, t.id);
        t.restUntil = this.tickNow + sec(FOLLOW_BY_LEVEL.cat.restSec[lv] ?? 20);
        cat.path = []; cat.afterPath = undefined;
        this.setMode(cat, "watch", Math.random() < 0.6 ? "sit" : "stand", sec(rand(2, 4)));
        return;
      }
    }
    if (cat.path.length === 0) {
      claimSpot(this.state, cat.place.id, undefined);
      const next = cat.afterPath;
      cat.afterPath = undefined;
      cat.until = this.tickNow;
      if (next) next();
      else this.setMode(cat, "idle", "stand", sec(rand(0.5, 1.5)));
    }
  }

  /** 서 있거나 앉아서 사람을 보고 있을 때는 그 사람 쪽을 본다 (자거나 식빵·그루밍 중엔 그대로) */
  private keepFacingFocus(cat: Cat): void {
    if (cat.path.length > 0 || !cat.focus) return;
    if (cat.pose !== "sit" && cat.pose !== "stand" && cat.pose !== "meow" && cat.pose !== "petted") return;
    const p = this.state.players.get(cat.focus);
    if (!p) return;
    cat.state.facing = facingToward(p.x - cat.state.x, p.y - cat.state.y, cat.state.facing as Facing);
  }

  /** 사람 옆에서 그 사람이 가만히 있으면 조금씩 친해진다. 조르는 중이면 가끔 냐옹 */
  private growTrustNearby(cat: Cat): void {
    if (!cat.focus || (cat.mode !== "near" && cat.mode !== "beg" && cat.mode !== "petted")) return;
    const s = cat.seen.get(cat.focus);
    const p = this.state.players.get(cat.focus);
    if (!s || !p) return;
    if (s.lastDist <= NEAR_PX + 24 && s.stillTicks > 0) this.addTrust(cat, cat.focus, TRUST_NEAR_PER_SEC * TICK_SEC);
    if (cat.mode === "beg" && this.tickNow >= cat.nextBegMeowTick) {
      if (p.hands.length === 0) cat.until = this.tickNow; // 간식이 없어지면 그만 조른다
      else this.flash(cat, "meow", sec(1.2));
      cat.nextBegMeowTick = this.tickNow + sec(rand(3, 5));
    }
    if ((cat.mode === "petted" || cat.pose === "purrSit" || cat.pose === "knead") && (this.tickNow - cat.state.fxTick) >= sec(2.5)) this.fx(cat, "purr");
  }

  private applyAction(cat: Cat): void {
    const s = cat.state;
    let action: CatAction;
    if (cat.path.length > 0) action = cat.mode === "stepAway" ? "hop" : cat.gait ?? (cat.speed >= CAT_SPEED.run ? "run" : "walk");
    else if (cat.mode === "petted" && cat.favFrom && this.tickNow >= cat.favFrom) action = "roll";
    else if (cat.mode === "petted" && cat.eatFrom && this.tickNow >= cat.eatFrom) action = "eat";
    else if (this.tickNow < cat.flashUntil && cat.flashAction) action = cat.flashAction;
    else action = cat.pose;
    if (action !== s.action) {
      s.action = action;
      if (action === "meow") this.fx(cat, cat.mode === "beg" ? "hungry" : "meow");
    }
  }

  // ---- 도우미 ----

  private setMode(cat: Cat, mode: Mode, pose: CatAction, durationTicks: number): void {
    cat.mode = mode;
    cat.pose = pose;
    cat.path = [];
    cat.afterPath = undefined;
    cat.until = this.tickNow + durationTicks;
    cat.flashUntil = 0;
    cat.eatFrom = 0;
    cat.favFrom = 0;
    claimSpot(this.state, cat.place.id, undefined);
    cat.rollAfterRub = false;
    cat.gait = undefined;
  }

  /** 길을 찾아 걷기 시작. 못 가면 false. partial 이면 먼 곳은 거절하지 않고 MAX_PATH_TILES 칸까지만 간다 */
  private goTo(cat: Cat, target: Vec2, speed: number, mode: Mode, partial = false): boolean {
    const ts = this.grid.tileSize;
    const from = tileOf(cat.state, ts);
    const goal = tileOf(target, ts);
    let tiles = findPath(this.grid, from, goal);
    const far = !!tiles && tiles.length > MAX_PATH_TILES;
    if (!tiles || (far && !partial)) return false;
    if (far) tiles = tiles.slice(0, MAX_PATH_TILES);
    const pts = tiles.map((t) => tileCenter(t, ts));
    // 마지막 칸 안에서는 목표 지점까지 (칸 가운데보다 자연스럽게)
    if (!far) {
      if (pts.length > 0) pts[pts.length - 1] = target;
      else pts.push(target);
    }
    cat.mode = mode;
    cat.path = pts;
    cat.speed = speed;
    claimSpot(this.state, cat.place.id, pts[pts.length - 1]);
    cat.afterPath = undefined;
    cat.flashUntil = 0;
    cat.gait = undefined;
    return true;
  }

  /** from 반대쪽으로 distance 만큼 떨어진 빈 곳 (막혔으면 조금씩 옆으로 틀어 본다) */
  private awayFrom(cat: Cat, from: Vec2, distance: number): Vec2 | undefined {
    const s = cat.state;
    const base = Math.atan2(s.y - from.y, s.x - from.x);
    for (const turn of [0, 0.6, -0.6, 1.1, -1.1, 1.6, -1.6]) {
      const a = base + turn;
      const p = { x: s.x + Math.cos(a) * distance, y: s.y + Math.sin(a) * distance };
      if (this.isOpen(p)) return p;
    }
    return undefined;
  }

  /**
   * 사람 옆의 빈 곳. 발치 옆(고양이가 오는 쪽 먼저) → 비스듬히 앞 → 뒤 순서.
   * 사람 바로 위(뒤)는 이름표·몸에 가려서 마지막
   */
  private openNear(p: Vec2, catPos: Vec2): Vec2 | undefined {
    const side = catPos.x >= p.x ? 1 : -1;
    // 고양이가 고르는 거면 다른 동물(고양이·강아지)이 있거나 가려는 자리는 건너뛰고, 다 차 있으면 한 겹 바깥 (A-5c 겹치지 않기)
    const self = this.cats.find((c) => c.state === catPos)?.place.id;
    for (const r of self ? [NEAR_PX - 8, NEAR_PX + 22] : [NEAR_PX - 8]) {
      const spots: [number, number][] = [
        [side * r, 2], [-side * r, 2],
        [side * r * 0.7, r * 0.6], [-side * r * 0.7, r * 0.6], [0, r],
        [side * r * 0.8, -r * 0.4], [-side * r * 0.8, -r * 0.4], [0, -r],
      ];
      for (const [dx, dy] of spots) {
        const q = { x: p.x + dx, y: p.y + dy };
        if (this.isOpen(q) && !(self && crowded(this.state, self, q))) return q;
      }
    }
    return undefined;
  }

  /** 다른 동물과 겹쳐 있으면 (id 가 뒤인 쪽이) 하던 걸 그대로 하며 옆 빈자리로 비킨다 (A-5c) */
  private stepAsideIfStacked(cat: Cat): void {
    if (this.tickNow % sec(1) !== 0 || cat.path.length > 0 || cat.perch || cat.encounter || cat.mode === "petted" || cat.mode === "flee" || cat.mode === "stepAway") return;
    if (!shouldStepAside(this.state, cat.place.id)) return;
    const p = cat.focus ? this.state.players.get(cat.focus) : undefined;
    const q = this.openNear(p ?? cat.state, cat.state);
    if (!q) return;
    const { mode, pose, until } = cat;
    if (!this.goTo(cat, q, CAT_SPEED.walk, mode)) return;
    cat.afterPath = () => { cat.pose = pose === "sleep" ? "loaf" : pose; cat.until = Math.max(until, this.tickNow + sec(2)); };
  }

  /** center 에서 minR~maxR 떨어진 빈 곳 (cat 이 있으면 돌아다니는 범위 안으로) */
  private randomOpen(center: Vec2, minR: number, maxR: number, cat?: Cat): Vec2 | undefined {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(minR, maxR);
      const p = { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
      if (!this.isOpen(p)) continue;
      if (cat && dist(p, cat.home) > cat.place.roamPx) continue;
      return p;
    }
    return undefined;
  }

  /** 그 지점의 칸이 막혀 있지 않음 (고양이는 작아서 칸 단위로만 본다) */
  private isOpen(p: Vec2): boolean {
    const t = tileOf(p, this.grid.tileSize);
    return t.col >= 0 && t.row >= 0 && t.col < this.grid.cols && t.row < this.grid.rows && !isBlockedTile(this.grid, t.col, t.row);
  }

  /** 맵이 바뀌어 사는 곳이 막혔으면 가장 가까운 빈 칸 */
  private nearestOpen(p: Vec2): Vec2 {
    if (this.isOpen(p)) return p;
    const t = tileOf(p, this.grid.tileSize);
    for (let r = 1; r < 12; r++)
      for (let dr = -r; dr <= r; dr++)
        for (let dc = -r; dc <= r; dc++) {
          const c = { col: t.col + dc, row: t.row + dr };
          const q = tileCenter(c, this.grid.tileSize);
          if (this.isOpen(q)) return q;
        }
    return p;
  }

  private fx(cat: Cat, fx: CatFx): void {
    cat.state.fx = fx;
    cat.state.fxTick = this.tickNow;
  }

  /** 잠깐 다른 그림 (조르며 냐옹 등). 끝나면 원래 자세 */
  private flash(cat: Cat, action: CatAction, ticks: number): void {
    cat.flashAction = action;
    cat.flashUntil = this.tickNow + ticks;
  }

  private trustOf(cat: Cat, sessionId: string): number {
    const userId = this.userIdOf(sessionId);
    if (userId === undefined) return 0;
    return Math.max(cat.trust.get(userId) ?? 0, LEVEL_TRUST[this.level(cat, sessionId)] ?? 0);
  }

  private level(cat: Cat, sessionId: string): number {
    return Math.max(0, Math.min(LEVEL_TRUST.length - 1, Math.floor(this.levelOf(sessionId, cat.place.id))));
  }

  private addTrust(cat: Cat, sessionId: string, amount: number): void {
    const userId = this.userIdOf(sessionId);
    if (userId === undefined) return;
    cat.trust.set(userId, Math.min(1, (cat.trust.get(userId) ?? 0) + amount));
  }
}

function weighted<T>(items: [number, T][]): T {
  const total = items.reduce((s, [w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [w, v] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1]![1];
}
