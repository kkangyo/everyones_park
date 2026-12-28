// 클라이언트 ↔ 서버 통신 규약. 방 이름·메시지 이름·데이터 형태를 한곳에서 정의한다.

import type { Appearance, Gender } from "./character";
import type { Axis, Facing } from "./movement";
import type { NicknameFormatError } from "./nickname";

/** Colyseus 방(= 채널) 이름 */
export const ROOM_NAME = "park";

export const FACINGS: readonly Facing[] = ["up", "down", "left", "right", "down-left", "down-right", "up-left", "up-right"];

export const MSG = {
  /** 클라 → 서버: 한 틱 동안의 이동 입력 */
  input: "input",
  /** 클라 → 서버: 간식 주문 (OrderMessage). 트럭 앞에서만 */
  order: "order",
  /** 클라 → 서버: 주문 취소 (내용 없음) */
  cancelOrder: "cancelOrder",
  /** 클라 → 서버: 들고 있는 간식 먹기 시작 (EatMessage, 없으면 아직 안 먹은 첫 번째) */
  eat: "eat",
  /** 클라 → 서버: 자리에 앉기 (SitMessage, 없으면 가까운 자리). 서버가 빈 칸을 고른다 */
  sit: "sit",
  /** 클라 → 서버: 일어나기 (내용 없음) */
  stand: "stand",
  /** 클라 → 서버: 이모티콘 (EmoteMessage). 서버가 쿨다운(EMOTE_COOLDOWN_SEC)을 확인한다 */
  emote: "emote",
  /** 클라 → 서버: 동물 쓰다듬기 (PetMessage). 가까이 있어야 한다 */
  pet: "pet",
  /** 클라 → 서버: 3D SD 꾸미기 바꾸기 (LookMessage). 입장할 때는 join 옵션 { look } 으로 보낸다 */
  look: "look",
  /** 클라 → 서버: 설원 놀이마당 눈 놀이 (SnowMessage). 놀이마당 안에서만 */
  snow: "snow",
  /** 클라 → 서버: 얼음 썰매 빌리기·내리기 (SledMessage). 대여소 가까이에서만 (8-13) */
  sled: "sled",
  /** 서버 → 클라: 나에게만 보내는 알림 (NoticeMessage) */
  notice: "notice",
  /** 서버 → 클라: 관리자 공지 (AnnounceMessage). 모든 채널에 (7-2) */
  announce: "announce",
  /** 서버 → 클라: 동물 도감 (DexMessage). 들어오면 지금까지 만난 친구 전부, 처음 쓰다듬으면 그 친구 하나 (fresh) */
  dex: "dex",
  /** 서버 → 클라: 애정도 (AffectionMessage). 들어오면 전부, 오를 때마다 그 동물 하나 (gain) */
  affection: "affection",
  /** 클라 → 서버: 단짝(♥5) 동물에게 이름 지어 주기 (NameAnimalRequest). 서버 → 그 사람: 결과 (NameAnimalResult). 지은 이름은 AnimalState.petName 으로 모두에게 */
  nameAnimal: "nameAnimal",
  /** 클라 → 서버: 개발 서버 전용 동물 시험 도구 (DevAnimalRequest). 운영(NODE_ENV=production)에서는 받지 않는다 */
  devAnimal: "devAnimal",
  /** 클라 → 서버: 첫걸음 퀘스트 보상 1일 단짝권 쓰기 (BondRequest). 서버 → 그 사람: 단짝권 상태 (BondMessage). 들어올 때도 보낸다 */
  bond: "bond",
} as const;

/** 1일 단짝권 쓰기: 고른 동물 id */
export interface BondRequest {
  animal: string;
}
export type BondError = "BOND_USED" | "BOND_UNKNOWN" | "BOND_ALREADY_BEST" | "BOND_BUSY";
/** 단짝권 상태. used = 이 계정이 이미 썼음 (한 계정에 한 번), animal·until = 쓰는 중인 동물과 끝나는 시각 (ms, 지나면 없음) */
export interface BondMessage {
  used: boolean;
  animal?: string;
  until?: number;
  /** 방금 쓴 결과 (요청에 대한 답일 때만) */
  ok?: boolean;
  error?: BondError;
  /** 방금 끝남 */
  ended?: string;
}

/** 이름 짓기 요청: 동물 id 와 지을 이름 (닉네임 규칙) */
/** 개발 서버 시험 도구: love = 내 애정도를 points 로(도감에도 넣음), today0 = 오늘 오른 양 0, expire = 보호 기간 끝내기, unname = 이름 지우기, away = days 일 동안 못 만난 것으로 (줄어들기·다시 만나기 시험) */
export interface DevAnimalRequest {
  animal: string;
  op: "love" | "today0" | "expire" | "unname" | "away" | "bondEnd" | "bondReset";
  points?: number;
  days?: number;
}

export interface NameAnimalRequest {
  animal: string;
  name: string;
  /** true 면 새로 짓지 않고 지금 이름 지키기: 주인이 보호 기간이 끝난 뒤 그대로 다시 holdDays 보호 (name 은 무시) */
  keep?: boolean;
}
/**
 * 이름 짓기 결과. NAME_NOT_BEST = 아직 단짝(♥5)이 아님, NAME_HELD = 다른 단짝이 지은 이름이 아직 유지 중 (daysLeft 일 남음),
 * NAME_SAME = 지금 이름과 같음, NAME_UNKNOWN = 없는 동물, NAME_NOT_OWNER = 지키기는 주인만, NAME_KEEP_EARLY = 아직 보호 기간 (daysLeft 일 남음).
 * 나머지는 닉네임 규칙 오류
 */
export type NameAnimalError = "NAME_NOT_BEST" | "NAME_HELD" | "NAME_SAME" | "NAME_UNKNOWN" | "NAME_NOT_OWNER" | "NAME_KEEP_EARLY" | "NICKNAME_LENGTH" | "NICKNAME_CHARS" | "NICKNAME_BANNED";
export interface NameAnimalResult {
  ok: boolean;
  animal: string;
  name?: string;
  error?: NameAnimalError;
  daysLeft?: number;
}

export interface AffectionMessage {
  /** 동물 id → 애정도 (shared AFFECTION). 들어올 때는 전부, 오를 때는 바뀐 동물만 */
  points: Record<string, number>;
  /** 방금 오른 것. capped = 이번에 오늘 상한에 닿음 */
  gain?: { animal: string; amount: number; reason: "feed" | "favorite" | "pet" | "near"; capped: boolean };
  /** 동물 id → 오늘 오른 양 (하루 상한 AFFECTION.dailyCap 까지). 오늘 안 오른 동물은 없음 */
  today?: Record<string, number>;
  /** today 가 맞는 마지막 시각 (ms, 서버 시간대의 다음 날 0시). 지나면 모두 0 */
  todayUntil?: number;
  /** 동물 id → 마지막으로 만난 시각 (ms, A-5c). 들어올 때는 전부, 만나면 그 동물만 */
  seen?: Record<string, number>;
  /** 들어올 때: 오래 못 만나서 줄어든 양 (동물 id → 줄어든 점수) */
  decayed?: Record<string, number>;
  /** 오랜만에 다시 만남 (♥3 이상을 2일 넘게 못 보다가): 크게 반긴다 */
  reunion?: { animal: string; days: number };
  /** 1일 단짝권 (BondMessage): 이 동물은 until 까지 points 가 단짝(최대)으로 온다. 들어올 때·바뀔 때 (끝나면 null) */
  bond?: { animal: string; until: number } | null;
}

export interface DexMessage {
  /** 만난(쓰다듬어 준) 동물 id */
  animals: string[];
  /** 방금 처음 만난 친구 (도감에 새로 들어감) */
  fresh?: boolean;
  /** 동물 id → 처음 만난 시각 (ms) */
  met?: Record<string, number>;
  /** 좋아하는 간식을 먹여 봐서 알아낸 친구 (A-5b, ♥ 단계와 상관없이 도감에 보임) */
  fav?: string[];
  /** 방금 처음 알아냄 (fav 하나) */
  favFresh?: boolean;
}

export interface AnnounceMessage {
  text: string;
}

/** 관리자 공지 글자 수 */
export const ANNOUNCE_MAX_LENGTH = 200;

export interface OrderMessage {
  truck: string;
  item: string;
}

export interface EatMessage {
  /** 먹을 간식의 손 번호 (PlayerView.hands 의 순서, 0 부터) */
  hand: number;
}

export interface EmoteMessage {
  /** EMOTES 의 id */
  emote: string;
}

export interface PetMessage {
  /** 동물 id */
  animal: string;
}

export interface LookMessage {
  /** SD 꾸미기 조합 (isLookKey). 계정에 저장하지 않고, 접속해 있는 동안만 다른 사람에게 보인다 */
  look: string;
}

/**
 * SD 꾸미기 조합 "머리.옷.머리색.옷색.모자.모자색.목도리[.목도리모양.목도리무늬]" 형식 (뒤 두 개는 나중에 추가, 없으면 기본값).
 * 값 자체는 화면이 확인하고 모르는 값은 기본값으로 그린다
 */
export function isLookKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 100 && /^[a-z]+(\.[a-z]+){6,8}$/.test(value);
}

/**
 * 눈 놀이 동작. scoop = 쭈그려 앉아 눈 뭉치기 (손이 비어 있어야 한다), throw = 들고 있는 눈덩이 던지기,
 * roll = 들고 있는 눈덩이를 내려놓고 굴리기 시작 (빈손이면 가까이 놓인 큰 눈덩이를 다시 잡기), release = 굴리던 눈덩이 놓기,
 * lift = 빈손으로 가까이 놓인 큰 눈덩이를 안아 들기, put = 안고 있던 눈덩이를 발 앞에 내려놓기 (발 앞에 놓아둔 큰 눈덩이가 있으면 그 위에 올려 눈사람),
 * pick = 빈손으로 가까이 놓인 눈오리 집게 줍기, drop = 들고 있던 집게를 발 앞에 내려놓기, duck = 집게로 발 앞에 눈오리 찍기.
 * 던지기에 조준(dx, dy, dist)이 없으면 보는 방향으로 끝까지(SNOW_THROW_RANGE_PX)
 */
export interface SnowMessage {
  act: "scoop" | "throw" | "roll" | "release" | "lift" | "put" | "pick" | "drop" | "duck";
  /** 조준 방향 (px 좌표, 길이는 상관없음. 서버가 길이 1로 맞춘다) */
  dx?: number;
  dy?: number;
  /** 조준 거리 (px). 서버가 SNOW_THROW_MIN_PX ~ SNOW_THROW_RANGE_PX 로 자른다 */
  dist?: number;
}

/** 썰매 (8-13). rent = 카운터 앞에서 빌려 그 연못 얼음 위에 앉기, return = 대여소 가까운 얼음에서 내려 카운터 앞에 서기 */
export interface SledMessage {
  /** race = 카운터 앞 또는 썰매를 탄 채 출발선으로, start = 3·2·1 시작, retry = 실패 후 출발선으로, exit = 실패 후 레이스 진입 전 위치·썰매 복원, record = 완주 기록 등록 */
  act: "rent" | "return" | "race" | "start" | "retry" | "exit" | "record";
  /** record: 랭킹에 보일 이름 (닉네임 형식 규칙) */
  name?: string;
}

export interface SitMessage {
  /** 앉을 자리 id (자리를 클릭해서 걸어간 경우). 이 자리가 가까이 있어야 하고, 다른 자리로 대신 앉지 않는다 */
  seat: string;
}

/**
 * 서버 알림 코드. 화면 문구는 클라이언트 i18n (notice.*)
 * - HANDS_FULL: 손이 꽉 차서 주문 불가 (머리 위 말풍선)
 * - NOT_AT_TRUCK / ALREADY_ORDERED / INVALID_ORDER: 주문 거절
 * - ORDER_CANCELLED_FAR: 트럭에서 멀어져서 취소됨
 * - ORDER_READY: 간식을 받음
 * - SEAT_FULL: 가까운 자리가 다 차서 앉지 못함 (머리 위 말풍선)
 * - SNOW_HANDS_BUSY: 간식을 들고 있어서 눈을 뭉치지 못함 (머리 위 말풍선)
 * - SNOW_MELTED: 눈덩이를 들고 놀이마당 밖으로 나가서 녹음
 * - SNOW_ROLL_BLOCKED: 굴리던 눈덩이가 장애물·놀이마당 끝에 걸려 그 자리에 놓음 (머리 위 말풍선)
 * - SNOW_PUT_BLOCKED: 발 앞이 장애물·놀이마당 밖이라 안고 있는 눈덩이를 내려놓지 못함 (머리 위 말풍선)
 * - SNOW_CARRY_EDGE: 안고 있던 눈덩이를 놀이마당 밖으로 가져갈 수 없어서 내려놓음 (머리 위 말풍선)
 * - SNOW_TONGS_EDGE: 눈오리 집게를 놀이마당 밖으로 가져갈 수 없어서 내려놓음 (머리 위 말풍선)
 * - SNOW_DUCK_BLOCKED: 발 앞이 장애물·놀이마당 밖이거나 다른 눈오리와 너무 붙어서 눈오리를 찍지 못함 (머리 위 말풍선)
 * - SLED_HANDS_BUSY: 간식·눈덩이·집게를 들고 있어서 썰매(꼬챙이)를 빌리지 못함 (머리 위 말풍선)
 * - RACE_RECORDED: 레이스 기록을 랭킹에 등록함 (race 에 순위·최고 기록. 랭킹 등록 창)
 * - RACE_NAME_BAD: 랭킹 이름이 형식에 맞지 않거나 쓸 수 없는 말 (error 에 까닭. 랭킹 등록 창)
 */
export type NoticeCode =
  | "HANDS_FULL"
  | "NOT_AT_TRUCK"
  | "ALREADY_ORDERED"
  | "INVALID_ORDER"
  | "ORDER_CANCELLED_FAR"
  | "ORDER_READY"
  | "SEAT_FULL"
  | "SNOW_HANDS_BUSY"
  | "SNOW_MELTED"
  | "SNOW_ROLL_BLOCKED"
  | "SNOW_PUT_BLOCKED"
  | "SNOW_CARRY_EDGE"
  | "SNOW_TONGS_EDGE"
  | "SNOW_DUCK_BLOCKED"
  | "SLED_HANDS_BUSY"
  | "RACE_RECORDED"
  | "RACE_NAME_BAD";

export interface NoticeMessage {
  code: NoticeCode;
  /** 관련된 메뉴 id */
  item?: string;
  /** RACE_RECORDED: 이번 기록·내 최고 기록(ms), 최고 기록의 순위(1부터), 이번 기록이 최고 기록이 됐는지 */
  race?: { time: number; best: number; rank: number; saved: boolean };
  /** RACE_NAME_BAD: NICKNAME_LENGTH | NICKNAME_CHARS | NICKNAME_BANNED */
  error?: string;
}

/** 서버가 연결을 끊을 때 쓰는 코드 (웹소켓 4000–4999 는 앱 전용) */
export const CLOSE_CODE = {
  /** 같은 계정으로 다른 곳(탭·기기)에서 들어와서 이전 연결을 끊음 */
  duplicateLogin: 4001,
  /** 관리자가 내보냄 (7-2) */
  kicked: 4002,
} as const;

/** 입장 거절 오류 메시지 (onAuth, HTTP 403). 관리자가 내보내면서 잠시 막은 계정 */
export const JOIN_ERROR_BANNED = "BANNED";

/**
 * 이동 입력 한 틱분. 서버는 받은 순서대로 step(TICK_SEC) 를 한 번씩 적용한다.
 * 멈춰 있는 동안은 보내지 않는다 (멈춘 순간 x=0,y=0 한 번만 보냄).
 */
export interface InputMessage {
  /** 1부터 1씩 증가. 서버가 처리한 마지막 번호를 PlayerView.seq 로 돌려준다 */
  seq: number;
  x: Axis;
  y: Axis;
  /** 썰매를 탄 동안 (8-14): 왼손·오른손 꼬챙이 버튼을 누르고 있는지 (1 = 누름). 썰매를 타면 x·y 는 쓰지 않는다 */
  l?: 0 | 1;
  r?: 0 | 1;
  /** 두 손으로 뒤로 밀기 (S) */
  b?: 0 | 1;
}

/** 서버 상태 중 플레이어 한 명 (클라이언트가 읽는 형태) */
export interface PlayerView {
  nickname: string;
  gender: Gender;
  /** 얼굴 (= 몸 그림 id). shared/character.ts FACES */
  face: string;
  outfit: string;
  /** SD 꾸미기 조합 (isLookKey). 2D 화면은 쓰지 않는다. 없으면 "" */
  look: string;
  x: number;
  y: number;
  facing: Facing;
  moving: boolean;
  /** 서버가 마지막으로 처리한 입력 번호 (내 캐릭터 예측 보정용) */
  seq: number;
  /** 양손에 든 간식 (최대 HANDS_MAX) */
  hands: HeldFoodView[];
  /** 주문한 트럭 id. 주문 없으면 "" */
  orderTruck: string;
  /** 주문한 메뉴 id */
  orderItem: string;
  /** 대기 순서. 0 = 지금 만드는 중, 1 = 다음 차례 … */
  orderQueuePos: number;
  /** 앉은 자리 id (맵 seats 오브젝트 name). 서 있으면 "" */
  seatId: string;
  /** 앉은 칸 번호 (seatId 가 있을 때만) */
  seatSlot: number;
  /** 마지막 이모티콘 id. 보낸 적 없으면 "" */
  emote: string;
  /** 마지막 이모티콘을 보낸 서버 틱. 이 값이 바뀌면 새 이모티콘 (같은 것을 다시 보내도 구분됨) */
  emoteTick: number;
  /** 눈 놀이 상태 (shared SNOW_STATES). 아무것도 안 하면 "" */
  snow: string;
  /** snow 가 바뀐 서버 틱 (뭉치기 시작·다 뭉침) */
  snowTick: number;
  /** 눈덩이에 맞은 서버 틱 (8-3). 맞은 적 없으면 0. SNOW_DIZZY_SEC 동안 헤롱헤롱하며 못 움직인다 (isDizzy) */
  dizzyTick: number;
  /** 큰 눈덩이에 맞아 넘어졌는지 (SNOW_KNOCKDOWN_SEC 동안) */
  knockdown: boolean;
  /** 타고 있는 썰매의 대여소 id (shared SledRental.id). 안 타면 "" (8-13) */
  sled: string;
  /** 얼음썰매 레이스 (8-17~, shared ICE_RACE_STATES). "" = 레이스 안 함 */
  race: string;
  /** race 가 바뀐 서버 틱 (countdown 이면 3·2·1 시작, running 이면 출발 시각) */
  raceTick: number;
  /** 완주 기록 (ms, race = finish 일 때) */
  raceTime: number;
  /** 썰매 상태 (8-14, shared SledBody): 빠르기(px/초)·앞쪽 각도·도는 빠르기·손마다 밀기 남은 틱. 안 타면 0 */
  vx: number;
  vy: number;
  heading: number;
  spin: number;
  strokeL: number;
  strokeR: number;
  strokeB: number;
  /** 썰매끼리 부딪힌 서버 틱 (8-15, 0 = 없음)과 세기 (다가가던 빠르기 px/초). bumpTick 이 바뀌면 쿵 효과 */
  bumpTick: number;
  bumpPower: number;
}

export interface HeldFoodView {
  /** Anatomical hand: "left" | "right". Stable even when the array is compacted. */
  hand: string;
  /** 메뉴 id */
  item: string;
  /** 먹는 그림 단계 (0 ~ EAT_STAGES-1) */
  stage: number;
  eating: boolean;
}

export interface TruckView {
  /** 지금 만드는 메뉴 id. 쉬는 중이면 "" (연기 연출) */
  cookingItem: string;
  /** 다 만들어지는 서버 틱 (cookingItem 이 있을 때만) */
  readyTick: number;
  /** 기다리는 사람 수 (만드는 중인 사람 제외) */
  waiting: number;
}

/** 공원 동물 한 마리 (클라이언트가 읽는 형태) */
export interface AnimalView {
  kind: string;
  name: string;
  x: number;
  y: number;
  facing: Facing;
  /** shared CAT_ACTIONS / DOG_ACTIONS */
  action: string;
  fx: string;
  fxTick: number;
  /** 마지막으로 받은 간식 (메뉴 id), 준 사람 sessionId, 받은 틱 (shared FEED_FOLLOW) */
  treat: string;
  feeder: string;
  treatTick: number;
  /** 마지막으로 쓰다듬은(쓰다듬으려 한) 사람 sessionId 와 그 틱 */
  petter: string;
  petTick: number;
}

/** 날아가는 눈덩이 하나 (8-2). 위치는 보내지 않고 출발점·방향·출발 틱·궤적으로 서버와 화면이 같은 식(snowflight.ts)으로 계산한다 */
export interface SnowballView {
  /** 던진 사람 sessionId */
  owner: string;
  /** 출발점 (px) */
  x: number;
  y: number;
  /** 날아가는 방향 (단위 벡터) */
  dx: number;
  dy: number;
  /** 손을 떠나는 서버 틱 (던지기를 받은 틱 + SNOW_THROW_WINDUP_SEC) */
  launchTick: number;
  /** 날아갈 거리 (px). 장애물·사람이 없으면 여기서 눈밭에 떨어진다 */
  range: number;
  /** 들고 있던 큰 눈덩이를 던졌으면 그 반지름 (px). 손에 든 작은 눈덩이는 0 */
  r: number;
  /** 중력 궤적 (8-10): 손을 떠난 높이 · 떨어질 자리 높이 (눈덩이 가운데, m) · 날아가는 시간 (초) */
  z0: number;
  z1: number;
  flight: number;
  /** 떨어진 서버 틱. 날아가는 중이면 0 */
  endTick: number;
  /** 떨어진 곳까지의 거리 (px, endTick 이 있을 때만) */
  dist: number;
  /** 맞은 사람 sessionId (8-3). 땅·장애물에 떨어졌으면 "" */
  hit: string;
  /** 맞은 것 (8-11, shared SnowHitObject): ground · tree · fence · rock · wall · snowman · ball. 사람에 맞았거나 날아가는 중이면 "" */
  obj: string;
}

/** 굴리거나 놓아둔 큰 눈덩이 (8-4) */
export interface BigBallView {
  /** 가운데 (px) */
  x: number;
  y: number;
  /** 반지름 (px). SNOW_ROLL_START_R ~ SNOW_ROLL_MAX_R */
  r: number;
  /** 굴리거나 안고 있는 사람 sessionId. 놓아둔 것은 "" */
  roller: string;
  /** 안아 들고 있는지 (roller 가 있을 때만). 아니면 굴리는 중 */
  carried: boolean;
  /** 마지막으로 굴린(놓은) 서버 틱. SNOW_BIG_KEEP_SEC 동안 안 건드리면 녹는다 */
  tick: number;
}

/** 완성된 눈사람 (8-5) */
export interface SnowmanView {
  /** 아래 눈덩이 가운데 (px) */
  x: number;
  y: number;
  /** 아래·위 눈덩이 반지름 (px) */
  bottom: number;
  top: number;
  /** shared SNOWMAN_KINDS */
  kind: string;
  /** 위가 더 커서 거꾸로 선 눈사람 (작은 아래 눈덩이가 머리, 큰 위 눈덩이가 몸통) */
  upside: boolean;
  /** 보는 방향 (라디안, 화면 yaw). 만든 사람 쪽을 본다 */
  yaw: number;
  /** 세운 서버 틱. SNOWMAN_KEEP_SEC 뒤 녹는다 */
  tick: number;
}

/** 눈오리 집게 (8-6) */
export interface TongsView {
  /** 놓인 자리, 들고 있으면 든 사람 발밑 (px) */
  x: number;
  y: number;
  /** 들고 있는 사람 sessionId. 놓여 있으면 "" */
  holder: string;
}

/** 눈오리 (8-7) */
export interface DuckView {
  /** 자리 (px) */
  x: number;
  y: number;
  /** 보는 방향 (라디안, 화면 yaw). 찍은 사람이 보던 쪽 */
  yaw: number;
  /** 찍은 서버 틱. SNOW_DUCK_KEEP_SEC 뒤 녹는다 */
  tick: number;
}

/** 서버 상태 최상위 (클라이언트가 읽는 형태) */
export interface ParkStateView {
  /** 서버 틱 번호. tick * TICK_MS = 서버 시간(ms) */
  tick: number;
  players: Map<string, PlayerView>;
  /** 트럭 id → 트럭 상태 */
  trucks: Map<string, TruckView>;
  /** 동물 id → 동물 */
  animals: Map<string, AnimalView>;
  /** 날아가는·막 떨어진 눈덩이 (8-2) */
  snowballs: Map<string, SnowballView>;
  /** 큰 눈덩이 (8-4) */
  bigballs: Map<string, BigBallView>;
  /** 눈사람 (8-5) */
  snowmen: Map<string, SnowmanView>;
  /** 눈오리 집게 (8-6) */
  tongs: Map<string, TongsView>;
  /** 눈오리 (8-7) */
  ducks: Map<string, DuckView>;
  /** 채널 번호 (1부터, 화면 표시용) */
  channel: number;
}

// ---- HTTP API (계정) ----

export const API = {
  /** GET → RandomNicknameResponse */
  randomNickname: "/api/nickname/random",
  /** GET ?name=닉네임 → NicknameCheckResponse */
  checkNickname: "/api/nickname/check",
  /** POST GuestLoginRequest → GuestLoginResponse. 손님 입장: 브라우저가 기억한 계정으로, 없으면 랜덤 이름으로 새로 만든다 */
  guest: "/api/guest",
  /** POST ChangeNicknameRequest (헤더 authorization: Bearer <토큰>) → ChangeNicknameResponse. 설정창의 이름 바꾸기 */
  changeNickname: "/api/nickname/change",
  /** GET → ChannelListResponse (6-4) */
  channels: "/api/channels",
  /** GET → PublicStatsResponse. 화면의 '오늘의 공원' (7-3) */
  statsToday: "/api/stats/today",
  /** GET (헤더 authorization: Bearer <토큰> 이면 내 기록도) → IceRaceRankingResponse. 대여소 옆 랭킹 게시판 (8-20) */
  iceRaceRanking: "/api/ice-race/ranking",
  // 관리자 (7-2, 7-3). 헤더 x-admin-key: <ADMIN_KEY>
  /** POST AdminNoticeRequest → { channels } */
  adminNotice: "/api/admin/notice",
  /** POST AdminKickRequest → { kicked } */
  adminKick: "/api/admin/kick",
  /** GET ?days=7 → AdminStatsResponse */
  adminStats: "/api/admin/stats",
} as const;

/** 간식별 완성(받은) 개수 */
export interface SnackCount {
  item: string;
  count: number;
}

export interface PublicStatsResponse {
  /** 통계 날짜 (YYYY-MM-DD, 서버 STATS_TZ 기준) */
  day: string;
  /** 오늘 방문한 사람 수 (계정 기준, 중복 없음) */
  visitors: number;
  /** 오늘 인기 간식 (많은 순, 최대 3개) */
  topSnacks: SnackCount[];
}

export interface DayStats {
  day: string;
  visitors: number;
  /** 방문 횟수 (같은 사람이 여러 번 오면 여러 번) */
  visits: number;
  /** 평균 체류 시간 (초). 아직 있는 사람은 지금까지 */
  avgStaySec: number;
  /** 간식별 완성 개수 (많은 순) */
  snacks: SnackCount[];
}

export interface AdminStatsResponse {
  /** 지금 접속 중인 사람 (모든 채널) */
  online: number;
  /** 최근 날짜부터 */
  days: DayStats[];
}

export interface AdminNoticeRequest {
  text: string;
}

export interface AdminKickRequest {
  nickname: string;
  /** 다시 들어오지 못하게 막을 시간 (분, 0 = 내보내기만) */
  banMinutes?: number;
}

/** 채널 목록의 채널 하나 */
export interface ChannelInfo {
  /** 방 id (joinById 로 들어갈 때 씀) */
  id: string;
  /** 채널 번호 (1부터) */
  channel: number;
  players: number;
  max: number;
}

export interface ChannelListResponse {
  /** 채널 번호 순 */
  channels: ChannelInfo[];
}

/** 로그인한 사람 (토큰 안에도 같은 정보가 들어 있다) */
export interface AuthUser extends Appearance {
  userId: number;
  nickname: string;
}

export interface LoginResponse {
  /** Colyseus 방에 들어갈 때 쓰는 토큰 */
  token: string;
  user: AuthUser;
  /** 이번에 새로 만든 계정인지 */
  created: boolean;
}

export interface RandomNicknameResponse {
  nickname: string;
}

export interface NicknameCheckResponse {
  /** 지금 접속한 사람 중에 이 닉네임이 있다 (이름 바꾸기 중복 안내) */
  online: boolean;
}

export interface GuestLoginRequest {
  /** 브라우저가 기억한 계정. 없으면 새로 만든다 */
  userId?: number;
  secret?: string;
  /** 예전 브라우저 저장값 (이름 + PIN). 처음 한 번 userId·secret 으로 바꾼다 */
  nickname?: string;
  gender?: Gender;
  face?: string;
  outfit?: string;
}

export interface GuestLoginResponse extends LoginResponse {
  /** 새로 만들었거나 바꾼 비밀값. 왔으면 userId 와 함께 브라우저에 기억한다 */
  secret?: string;
  /** 기억한 이름을 지금 다른 사람이 접속해서 쓰고 있어 랜덤 이름으로 바꿨을 때, 원래 이름 */
  renamedFrom?: string;
}

export interface ChangeNicknameRequest {
  nickname: string;
}

/** 얼음썰매 레이스 랭킹 한 줄 (8-20). time 은 ms */
export interface IceRaceRankEntry {
  rank: number;
  name: string;
  time: number;
}

export interface IceRaceRankingResponse {
  /** 1위부터 ICE_RACE_RANKING_TOP 명 */
  top: IceRaceRankEntry[];
  /** 내 기록 (로그인 토큰이 없거나 기록이 없으면 null) */
  me: IceRaceRankEntry | null;
  /** 기록을 남긴 사람 수 */
  total: number;
}

/** 랭킹 게시판에 보이는 사람 수 */
export const ICE_RACE_RANKING_TOP = 10;

export interface ChangeNicknameResponse {
  /** 새 닉네임이 들어간 토큰 (다시 연결할 때 쓴다) */
  token: string;
  user: AuthUser;
}

/** API 오류 코드. 화면에 보이는 문구는 클라이언트 i18n 에서 코드로 찾는다 */
export type ApiErrorCode =
  | NicknameFormatError
  | "NICKNAME_BANNED"
  /** 이름 바꾸기: 지금 접속한 다른 사람이 쓰는 닉네임 */
  | "NICKNAME_TAKEN"
  /** 토큰이 없거나 만료됨 */
  | "UNAUTHORIZED"
  | "LOCKED"
  | "BAD_REQUEST"
  | "SERVER_ERROR";

export interface ApiError {
  error: ApiErrorCode;
  /** LOCKED: 다시 시도할 수 있을 때까지 남은 시간(초) */
  retryAfterSec?: number;
}
