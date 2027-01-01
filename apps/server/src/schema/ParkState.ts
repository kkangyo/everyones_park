import { schema, t, type SchemaType } from "@colyseus/schema";

// 필드는 shared/protocol.ts 의 PlayerView, HeldFoodView, TruckView, ParkStateView 와 맞춘다.
// schema() 의 기본 필드는 기본값이 없으면 undefined 로 시작한다 (undefined++ → NaN). 반드시 .default() 를 준다.

/** 손에 든 간식 하나 (4-4) */
export const HeldFoodState = schema(
  {
    item: t.string().default(""),
    /** 기준 손. 두손 음식은 이 손에 한 번만 저장하고 메뉴 규칙으로 양손을 점유한다. */
    hand: t.string().default("right"),
    /** 먹는 그림 단계 (0 ~ EAT_STAGES-1) */
    stage: t.uint8().default(0),
    eating: t.boolean().default(false),
  },
  "HeldFoodState",
);
export type HeldFoodState = SchemaType<typeof HeldFoodState>;

export const PlayerState = schema(
  {
    nickname: t.string().default(""),
    /** 캐릭터 외형 (3-7). shared/character.ts 의 GENDERS, OUTFITS 값 */
    gender: t.string().default("male"),
    /** 얼굴 = 몸 그림 id (shared FACES) */
    face: t.string().default("male-handsome"),
    outfit: t.string().default(""),
    /** 3D SD 꾸미기 조합 (shared isLookKey). 계정에 저장하지 않는다 */
    look: t.string().default(""),
    // 위치는 float64 로 보낸다. number 는 소수를 float32 로 줄여 보내서
    // 클라이언트 예측 보정(서버 위치 + 남은 입력 재적용)이 미세하게 어긋난다
    x: t.float64().default(0),
    y: t.float64().default(0),
    facing: t.string().default("down"),
    moving: t.boolean().default(false),
    /** 마지막으로 처리한 입력 번호 */
    seq: t.uint32().default(0),
    /** 양손 (최대 HANDS_MAX) */
    hands: t.array(HeldFoodState),
    /** 주문 (4-3). 없으면 orderTruck = "" */
    orderTruck: t.string().default(""),
    orderItem: t.string().default(""),
    /** 0 = 만드는 중, 1 = 다음 차례 … */
    orderQueuePos: t.uint8().default(0),
    /** 앉은 자리 (5-2). 서 있으면 seatId = "" */
    seatId: t.string().default(""),
    seatSlot: t.uint8().default(0),
    /** 마지막 이모티콘 (5-4). 보낸 적 없으면 emote = "", emoteTick = 0 */
    emote: t.string().default(""),
    emoteTick: t.uint32().default(0),
    /** 눈 놀이 (Phase 8). shared SNOW_STATES, snowTick = 바뀐 틱 */
    snow: t.string().default(""),
    snowTick: t.uint32().default(0),
    /** 눈덩이에 맞은 틱 (8-3). 0 = 맞은 적 없음 */
    dizzyTick: t.uint32().default(0),
    knockdown: t.boolean().default(false),
    /** 타고 있는 썰매의 대여소 id (8-13). 안 타면 "" */
    sled: t.string().default(""),
    /** 얼음썰매 레이스 (8-17, shared ICE_RACE_STATES). 안 하면 "" */
    race: t.string().default(""),
    raceTick: t.uint32().default(0),
    raceTime: t.uint32().default(0),
    /** 썰매 상태 (8-14, shared SledBody). 화면이 예측을 다시 맞출 때 그대로 이어서 계산하므로 float64 */
    vx: t.float64().default(0),
    vy: t.float64().default(0),
    heading: t.float64().default(0),
    spin: t.float64().default(0),
    strokeL: t.uint8().default(0),
    strokeR: t.uint8().default(0),
    strokeB: t.uint8().default(0),
    /** 썰매끼리 부딪힌 틱과 세기(다가가던 빠르기 px/초, 최대 255) (8-15). bumpTick 이 바뀌면 화면이 쿵 효과 */
    bumpTick: t.uint32().default(0),
    bumpPower: t.uint8().default(0),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

/** 트럭 하나의 공개 상태 (연기 연출, 대기 인원 표시) */
export const TruckState = schema(
  {
    cookingItem: t.string().default(""),
    readyTick: t.uint32().default(0),
    waiting: t.uint8().default(0),
  },
  "TruckState",
);
export type TruckState = SchemaType<typeof TruckState>;

/**
 * 공원 동물 하나 (5A-2). 움직임·행동은 서버가 정하고, 클라이언트는 보간해서 그린다.
 * 위치는 사람처럼 예측·보정하지 않으므로 number(float32) 로 충분하다
 */
export const AnimalState = schema(
  {
    kind: t.string().default("cat"),
    coat: t.string().default("tabby"),
    name: t.string().default(""),
    x: t.number().default(0),
    y: t.number().default(0),
    facing: t.string().default("down"),
    /** shared CAT_ACTIONS / DOG_ACTIONS */
    action: t.string().default("stand"),
    /** 한 번 보여 주는 효과 (shared CAT_FX / DOG_FX). fxTick 이 바뀌면 새 효과 */
    fx: t.string().default(""),
    fxTick: t.uint32().default(0),
    /** 마지막으로 받은 간식 (메뉴 id)·준 사람 sessionId·받은 틱. treatTick 이 바뀌면 주는 동작과 바닥의 조각을 보여 준다 */
    treat: t.string().default(""),
    feeder: t.string().default(""),
    treatTick: t.uint32().default(0),
    /** 마지막으로 쓰다듬은(쓰다듬으려 한) 사람 sessionId·틱. petTick 이 바뀌면 그 사람이 쓰다듬는 동작을 한다 */
    petter: t.string().default(""),
    petTick: t.uint32().default(0),
    /** 단짝이 지어 준 이름 (A-4, 모든 채널 공통)·지은 사람 닉네임·주인으로 있는 기한(ms, 지나면 주인 없음). 이름이 없으면 "" */
    petName: t.string().default(""),
    petBy: t.string().default(""),
    petUntil: t.number().default(0),
    /** 올라가 앉은 벤치 id (A-4b, 주인 옆 빈칸). 바닥이면 "". 클라이언트는 좌판 높이로 올려 그린다 */
    seat: t.string().default(""),
    /** 들어가 자고 있는 동물 쉼터 방 "집id:방id" (shared petHouses). 밖이면 "". 클라이언트는 문 앞에서 걸어 들어가 수면 자리에 눕힌다 */
    house: t.string().default(""),
  },
  "AnimalState",
);
export type AnimalState = SchemaType<typeof AnimalState>;

/** 날아가는 눈덩이 (8-2). shared SnowballView 참고. 위치는 출발점·방향·틱으로 계산한다 */
export const SnowballState = schema(
  {
    owner: t.string().default(""),
    x: t.number().default(0),
    y: t.number().default(0),
    dx: t.number().default(0),
    dy: t.number().default(0),
    launchTick: t.uint32().default(0),
    range: t.number().default(0),
    r: t.number().default(0),
    z0: t.number().default(0),
    z1: t.number().default(0),
    flight: t.number().default(0),
    endTick: t.uint32().default(0),
    dist: t.number().default(0),
    hit: t.string().default(""),
    obj: t.string().default(""),
  },
  "SnowballState",
);
export type SnowballState = SchemaType<typeof SnowballState>;

/** 큰 눈덩이 (8-4). shared BigBallView 참고 */
export const BigBallState = schema(
  {
    x: t.number().default(0),
    y: t.number().default(0),
    r: t.number().default(0),
    roller: t.string().default(""),
    carried: t.boolean().default(false),
    tick: t.uint32().default(0),
  },
  "BigBallState",
);
export type BigBallState = SchemaType<typeof BigBallState>;

/** 눈사람 (8-5). shared SnowmanView 참고 */
export const SnowmanState = schema(
  {
    x: t.number().default(0),
    y: t.number().default(0),
    bottom: t.number().default(0),
    top: t.number().default(0),
    kind: t.string().default(""),
    upside: t.boolean().default(false),
    yaw: t.number().default(0),
    tick: t.uint32().default(0),
  },
  "SnowmanState",
);
export type SnowmanState = SchemaType<typeof SnowmanState>;

/** 눈오리 집게 (8-6). shared TongsView 참고 */
export const TongsState = schema(
  {
    x: t.number().default(0),
    y: t.number().default(0),
    holder: t.string().default(""),
  },
  "TongsState",
);
export type TongsState = SchemaType<typeof TongsState>;

/** 눈오리 (8-7). shared DuckView 참고 */
export const DuckState = schema(
  {
    x: t.number().default(0),
    y: t.number().default(0),
    yaw: t.number().default(0),
    tick: t.uint32().default(0),
  },
  "DuckState",
);
export type DuckState = SchemaType<typeof DuckState>;

export const ParkState = schema(
  {
    /** 서버 틱 번호. 클라이언트가 다른 사람 위치를 서버 시간 기준으로 보간하는 데 쓴다 */
    tick: t.uint32().default(0),
    /** sessionId → 플레이어 */
    players: t.map(PlayerState),
    /** 트럭 id → 트럭 */
    trucks: t.map(TruckState),
    /** 동물 id → 동물 (맵 animals 레이어) */
    animals: t.map(AnimalState),
    /** id → 날아가는·막 떨어진 눈덩이 (8-2) */
    snowballs: t.map(SnowballState),
    /** id → 큰 눈덩이 (8-4) */
    bigballs: t.map(BigBallState),
    /** id → 눈사람 (8-5) */
    snowmen: t.map(SnowmanState),
    /** id → 눈오리 집게 (8-6) */
    tongs: t.map(TongsState),
    /** id → 눈오리 (8-7) */
    ducks: t.map(DuckState),
    /** 채널 번호 (1부터, 화면 표시용). 방 id 는 길고 읽기 어렵다 */
    channel: t.uint16().default(0),
  },
  "ParkState",
);
export type ParkState = SchemaType<typeof ParkState>;
