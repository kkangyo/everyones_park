// 공원 동물 (Phase 5A). 서버(행동 결정)와 클라이언트(그림)가 같은 행동 이름·시트 배치를 쓴다.

import type { Facing, Vec2 } from "./movement";

/** 동물 종류. 고양이와 강아지 */
export const ANIMAL_KINDS = ["cat", "dog"] as const;
export type AnimalKind = (typeof ANIMAL_KINDS)[number];

/** 고양이 외형. 맵과 서버가 같은 키를 쓰므로 모든 접속자에게 같은 모습으로 보인다. */
export const CAT_COATS = {
  tabby: { label: "고등어 태비", body: 0xa9a2b8, marking: 0x5f5873, bib: 0xf6f1ea, pattern: "tabby", longhair: false },
  ginger: { label: "치즈 태비", body: 0xe6b274, marking: 0xb8753d, bib: 0xfff1d9, pattern: "tabby", longhair: false },
  tuxedo: { label: "턱시도", body: 0x393c48, marking: 0x252735, bib: 0xf6f1ea, pattern: "solid", longhair: false },
  calico: { label: "삼색", body: 0xf6f1ea, marking: 0x45404a, bib: 0xfff9ee, pattern: "calico", longhair: false },
  white: { label: "흰 고양이", body: 0xf0eeea, marking: 0xc7c9d2, bib: 0xfff9f1, pattern: "solid", longhair: false },
  black: { label: "검은 고양이", body: 0x41424e, marking: 0x292a36, bib: 0x535563, pattern: "solid", longhair: false },
  "silver-shaded": { label: "실버 모찌", body: 0xd1d3d6, marking: 0x9da3ad, bib: 0xf4f2ed, pattern: "solid", longhair: false },
  "cocoa-bicolor": { label: "코코아 바이컬러", body: 0xeee2cd, marking: 0x7e5c48, bib: 0xfff2df, pattern: "solid", longhair: false },
  "norwegian-forest": { label: "노르웨이 숲", body: 0x9da2b0, marking: 0x60667a, bib: 0xe9eaf0, pattern: "tabby", longhair: true },
  "british-shorthair": { label: "크림 브리티시 쇼트헤어", body: 0xe9c99a, marking: 0xcda976, bib: 0xf6e8cf, pattern: "solid", longhair: false },
} as const;
export type CatCoat = keyof typeof CAT_COATS;
export function isCatCoat(value: unknown): value is CatCoat {
  return typeof value === "string" && Object.hasOwn(CAT_COATS, value);
}

export const DOG_COATS = {
  shiba: { label: "시바", asset: "/models/dog-shiba.glb" },
  retriever: { label: "골든 리트리버", asset: "/models/dog-retriever.glb" },
  corgi: { label: "웰시 코기", asset: "/models/dog-corgi.glb" },
  dalmatian: { label: "달마시안", asset: "/models/dog-dalmatian.glb" },
  "golden-puppy": { label: "아기 골든 리트리버", asset: "/models/dog-golden-puppy-animated-v1.glb", scale: 1.5, yaw: .82, headYaw: -.82, blink: true },
} as const;
export type DogCoat = keyof typeof DOG_COATS;
export const DOG_ACTIONS = ["stand", "walk", "run", "sit", "curl", "sleep", "bark", "paw", "sniff", "playBow", "stretch", "eat", "petted"] as const;
/**
 * 강아지 애정 동작 (A-3b). 이 동작이 아직 없는 모델은 DOG_LOVE_FALLBACK 의 기본 동작으로 보여 준다.
 *   wiggle   : 꼬리를 세게 흔들며 엉덩이까지 흔든다 (♥1 이상 옆에 왔을 때 인사)
 *   jumpGreet: 뒷발로 서서 앞발을 들고 콩콩 뛰며 반긴다 (♥5, 이번 접속에 처음 만났을 때)
 *   belly    : 등으로 누워 배를 보이고 다리를 꼼지락 (♥4 이상 쓰다듬을 때 가끔)
 *   chinRest : 엎드려 앞발 위에 턱을 괴고 쉰다 (♥4 이상, 벤치에 앉은 사람 발치)
 *   spin     : 제자리에서 꼬리를 쫓듯 빙글빙글 (♥5 반긴 뒤, A-4b 주인이 들어왔을 때)
 * 놀자 조르기는 기존 playBow 를 쓴다 (♥3 이상, 가만히 서 있는 사람에게)
 */
export const DOG_LOVE_ACTIONS = ["wiggle", "jumpGreet", "belly", "chinRest", "spin"] as const;
export type DogAction = (typeof DOG_ACTIONS)[number] | (typeof DOG_LOVE_ACTIONS)[number];
export const DOG_LOVE_FALLBACK: Readonly<Record<(typeof DOG_LOVE_ACTIONS)[number], (typeof DOG_ACTIONS)[number]>> = {
  wiggle: "paw", jumpGreet: "paw", belly: "curl", chinRest: "curl", spin: "paw",
};
/** 그 모델(가진 클립 목록)이 보여 줄 수 있는 강아지 동작. 없는 애정 동작은 기본 동작으로 */
export function dogActionFor(action: string, has: (name: string) => boolean): string {
  return has(action) ? action : (DOG_LOVE_FALLBACK as Record<string, string>)[action] ?? action;
}
export const DOG_FX = ["bark", "howl", "heart", "play", "startle", "curious", "wake"] as const;
/**
 * 간식 주기. 사람이 쭈그려 앉아 한 조각을 떼어 바닥에 놓는 데 giveSec, 동물이 바닥에서 먹는 데 eatSec.
 * 받아먹은 동물은 준 사람을 sec 초 더 따라다닌다 (여러 번 주면 maxSec 까지 쌓임). giveUpPx 보다 멀어지면 포기
 */
export const FEED_FOLLOW = { giveSec: 0.9, eatSec: 2.8, sec: 60, maxSec: 180, giveUpPx: 640 } as const;
/**
 * 걸어가는 사람을 따라오는 정도 (애정도 ♥0–5, 2026-12-23).
 * 고양이: 한 번에 따라 걷는 거리(walkPx, ♥1 몇 발짝 → ♥5 끝까지), 이보다 멀어지면 놓침(lostPx),
 * 다 걸은 뒤 앉아서 바라보며 쉬는 시간(restSec, 그 뒤 또 따라옴. 사람 곁에 다시 가면 바로 새로).
 * 강아지: 이보다 멀어지면 따라오기를 그만두는 거리(giveUpPx)
 */
export const FOLLOW_BY_LEVEL = {
  cat: { walkPx: [0, 70, 160, 340, 900, Infinity], lostPx: [0, 170, 220, 320, 420, 600], restSec: [0, 25, 18, 12, 6, 0] },
  dog: { giveUpPx: [300, 340, 400, 460, 560, 720] },
} as const;
export const DOG_BEHAVIOR = { notice: 250, near: 34, giveUp: 380, walk: 48, run: 105, meet: 120, catGap: 42, cuddleGap: 18 } as const;

/**
 * 고양이 행동 = 그림 애니메이션 이름.
 *   stand  : 서서 둘러보기 (꼬리 살랑)
 *   walk   : 걷기
 *   run    : 뛰기 (우다다, 놀라서 도망)
 *   sit    : 앉기 (눈 깜빡임)
 *   loaf   : 식빵 자세 (엎드려 고개 들고 있기)
 *   sleep  : 몸을 말고 자기 (숨쉬기)
 *   groom  : 앉아서 앞발 핥기 (그루밍)
 *   stretch: 기지개 (한 번 하고 끝, 자고 일어날 때)
 *   meow   : 앉아서 냐옹 (입을 벌림, 한 번)
 *   hop    : 깜짝 놀라 뒤로 폴짝 (사람 쪽을 본 채로, 한 번)
 *   hiss / hissWalk: 다른 고양이를 경계하며 하악질 / 천천히 접근
 *   hissBackstep / backstep: 상대를 바라보며 물러남 / 하악질을 멈추고 물러남
 */
export const CAT_ACTIONS = ["stand", "walk", "run", "sit", "loaf", "sleep", "groom", "stretch", "meow", "hop", "hiss", "hissWalk", "hissBackstep", "backstep", "eat", "petted"] as const;
/**
 * 애정 동작 (A-3b). 친한 사람(애정도 단계)에게만 보인다. 이 동작이 아직 없는 모델은 CAT_LOVE_FALLBACK 의 기본 동작으로 보여 준다.
 *   tailUpWalk: 꼬리를 곧게 세우고 걸어옴 (♥3 먼저 다가올 때)
 *   trotMeow  : 냐옹하며 종종걸음으로 다가옴 (♥5 반길 때)
 *   rub       : 다리에 몸을 비비며 지나감 (옆에 도착했을 때, 8자로)
 *   rearMeow  : 상체를 들어 사람 쪽으로 냐옹 (♥4 서 있는 사람 옆)
 *   purrSit   : 앉아 있는 사람 옆에 앉아 눈을 반쯤 감고 골골송
 *   slowBlink : 앉아서 천천히 눈 깜빡이기 (♥3, 고양이식 "좋아해")
 *   knead     : 꾹꾹이 (♥5, 벤치 옆에서 잠들기 전)
 *   headBump  : 손에 머리 박치기 (쓰다듬기가 끝날 때)
 *   roll      : 배 보이며 뒹굴기 (♥4 쓰다듬을 때)
 */
export const CAT_LOVE_ACTIONS = ["tailUpWalk", "trotMeow", "rub", "rearMeow", "purrSit", "slowBlink", "knead", "headBump", "roll"] as const;
export type CatAction = (typeof CAT_ACTIONS)[number] | (typeof CAT_LOVE_ACTIONS)[number];
export const CAT_LOVE_FALLBACK: Readonly<Record<(typeof CAT_LOVE_ACTIONS)[number], (typeof CAT_ACTIONS)[number]>> = {
  tailUpWalk: "walk", trotMeow: "walk", rub: "stand", rearMeow: "meow", purrSit: "petted", slowBlink: "sit", knead: "loaf", headBump: "petted", roll: "loaf",
};
/** 그 모델(가진 클립 목록)이 보여 줄 수 있는 동작. 없는 애정 동작은 기본 동작으로 */
export function catActionFor(action: string, has: (name: string) => boolean): string {
  return has(action) ? action : (CAT_LOVE_FALLBACK as Record<string, string>)[action] ?? action;
}

/** 그림 방향. side 는 오른쪽을 보는 옆모습 (왼쪽은 뒤집어서 그린다), down = 앞모습, up = 뒷모습 */
export type CatView = "side" | "down" | "up";

/**
 * 고양이 시트 배치: 32x32 칸, 4열 x CAT_SHEET_ROWS.length 행. 행 = [행동, 방향], 열 = 애니메이션 4프레임.
 * 캐릭터와 같은 기준점: 칸 아래 가운데(16, 32)가 고양이 발밑 위치. 발바닥은 y 29, 그림자는 y 30–31
 */
export const CAT_SHEET_ROWS: readonly (readonly [CatAction, CatView])[] = [
  ["stand", "side"], ["stand", "down"], ["stand", "up"],
  ["walk", "side"], ["walk", "down"], ["walk", "up"],
  ["run", "side"], ["run", "down"], ["run", "up"],
  ["sit", "side"], ["sit", "down"], ["sit", "up"],
  ["loaf", "side"], ["loaf", "down"],
  ["sleep", "side"],
  ["groom", "down"],
  ["stretch", "side"],
  ["meow", "down"],
  ["hop", "side"], ["hop", "down"], ["hop", "up"],
];
export const CAT_FRAME = 32;
export const CAT_FRAMES_PER_ROW = 4;

/** 보는 방향 → 그림 방향. 옆·대각선은 옆모습 (고양이는 옆모습이 가장 고양이다워 보인다) */
export function catViewOf(facing: Facing): CatView {
  return facing === "down" ? "down" : facing === "up" ? "up" : "side";
}

/** 그 행동·방향의 시트 행. 그 방향 그림이 없으면 있는 방향으로 (예: 잠은 옆모습뿐) */
export function catRowOf(action: CatAction, facing: Facing): { row: number; view: CatView } {
  const want = catViewOf(facing);
  action = catActionFor(action, (a) => (CAT_ACTIONS as readonly string[]).includes(a)) as CatAction;
  // 기존 2D 시트에는 새 3D 경계 동작이 없어 가장 가까운 자세로 보여 준다.
  const sheetAction = action === "hiss" ? "meow" : action === "eat" ? "groom" : action === "petted" ? "sit" : ["hissWalk", "hissBackstep", "backstep"].includes(action) ? "walk" : action;
  const rows = CAT_SHEET_ROWS.map(([a, v], row) => ({ a, v, row })).filter((r) => r.a === sheetAction);
  const hit = rows.find((r) => r.v === want) ?? rows.find((r) => r.v === "side") ?? rows[0]!;
  return { row: hit.row, view: hit.v };
}

/**
 * 고양이 이동 속도 (px/초). 사람 걷기는 96.
 * hop: 깜짝 놀라 뒤로 폴짝 (그림 4프레임 x 10fps = 0.4초 동안 약 42px)
 */
export const CAT_SPEED = { walk: 34, run: 118, hop: 100 } as const;

/** 이 거리(px) 안에 있으면 쓰다듬을 수 있다 (클릭·F 키·'쓰다듬기' 버튼). 서버는 보간 지연만큼 조금 더 너그럽게 본다 */
export const PET_RANGE_PX = 44;

/**
 * 고양이 소리·주변 효과. 서버 이벤트를 각 클라이언트가 거리 범위 안에서 한 번 재생·표시한다
 *   meow   : 일반 울음 소리
 *   hungry : 간식을 조르는 울음 소리
 *   startle: 깜짝 놀람 '!'
 *   purr   : 쓰다듬어 줘서 좋아함 (하트, 소리형 텍스트 없음)
 *   curious: 관심 '?' (사람이 가만히 있으면 다가오기 시작할 때)
 *   wake   : 잠에서 깸 '💤!' (곁에서 자다가 짝꿍이 일어나거나 멀어질 때, 강아지도)
 */
export const CAT_FX = ["meow", "hungry", "startle", "purr", "curious", "hiss", "wake"] as const;
export type CatFx = (typeof CAT_FX)[number];

/**
 * 애정도: 계정마다 동물마다 0–max, DB 에 남는다. 한 동물에게서 하루(STATS_TZ 날짜)에 dailyCap 까지만 오른다 (max 까지 최소 4일).
 *   feed    : 간식 한 조각을 받아먹음 (좋아하는 간식이면 favorite 만큼 더)
 *   pet     : 쓰다듬기를 받아 줌 (같은 동물은 petCooldownSec 에 한 번만 오름)
 *   nearMin : 곁(nearPx 안)에 함께 있은 1분마다
 */
export const AFFECTION = { max: 100, dailyCap: 25, feed: 6, favorite: 2, pet: 3, petCooldownSec: 20, nearMin: 1, nearPx: 96 } as const;

/**
 * 만나기·줄어들기·다시 만나기 (A-5c).
 *   seenPx/seenSec : 이만큼 가까이 이 초 동안 있거나, 쓰다듬기·간식이면 "만났다" (마지막으로 만난 시각을 남김)
 *   graceHours     : 마지막으로 만난 뒤 이만큼은 그대로, 그 뒤로는 하루 perDay 씩 (시간마다 조금씩) 줄어든다
 *   reunionLevel/reunionDays : 이 단계 이상인 친구를 이 날수 넘게 못 보다가 만나면 평소보다 크게 반긴다
 */
export const AFFECTION_DECAY = { seenPx: 200, seenSec: 2, graceHours: 24, perDay: 5, reunionLevel: 3, reunionDays: 2 } as const;
/** 마지막으로 만난 시각(seenAt, 0 이면 모름)에서 at 까지 줄어든 뒤의 애정도 */
export function decayedPoints(points: number, seenAt: number, at: number): number {
  if (!seenAt) return points;
  const hours = (at - seenAt) / 3_600_000 - AFFECTION_DECAY.graceHours;
  return hours <= 0 ? points : Math.max(0, points - Math.floor((hours * AFFECTION_DECAY.perDay) / 24));
}

/**
 * 좋아하는 간식 (A-5b): 동물 id 마다 메뉴(menu.json)의 먹는 간식 하나. 주면 애정도 +AFFECTION.favorite 더, 더 오래 따라다닌다.
 * 다 먹고 나면 크게 좋아한다 (강아지 빙글 돌고 꼬리 흔들기, 고양이 뒹굴기). 도감에서는 ♥ revealLevel 부터, 또는 한 번 먹여 봐서 알아내면 보인다. 표에 없는 동물(새로 들어온 친구)은 id 로 하나를 고른다 (늘 같은 것)
 */
export const FAVORITE_TREAT = {
  revealLevel: 3,
  /** 따라다니는 시간 배수 (FEED_FOLLOW.sec) */
  followMul: 1.5,
  /** 다 먹고 나서 좋아하는 동작 (강아지 spin → wiggle, 고양이 roll) 초 */
  delightSec: 3.6,
  spinSec: 1.6,
  byAnimal: {
    "cat-godeungeo": "eomuk", "cat-cheese": "gyeranppang", "cat-tuxedo": "twigim", "cat-calico": "goguma", "cat-snow": "bungeoppang-cream",
    "cat-night": "gunbam", "cat-silver": "hotteok-honey", "cat-cream": "hotteok-seed", "cat-norwegian-forest": "dakkochi", "cat-british-shorthair": "bungeoppang-red",
    "dog-shiba": "sundae", "dog-retriever": "dakkochi", "dog-corgi": "ttangkongppang", "dog-dalmatian": "tteokbokki", "dog-golden-puppy": "gyeranppang",
  } as Record<string, string>,
  /** 표에 없을 때 고르는 후보 */
  fallback: ["eomuk", "gyeranppang", "goguma", "gunbam", "dakkochi", "ttangkongppang", "bungeoppang-red", "hotteok-honey"],
} as const;
export function favoriteTreat(animalId: string): string {
  const own = FAVORITE_TREAT.byAnimal[animalId];
  if (own) return own;
  let h = 0;
  for (const c of animalId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FAVORITE_TREAT.fallback[h % FAVORITE_TREAT.fallback.length]!;
}
/** 하트 단계 경계: 이 점수 이상이면 그 단계 (0–5). 5 = 최대 */
/**
 * 이름 짓기 (A-4): 단짝(♥5)만 지을 수 있고, 지은 사람이 그 동물의 주인이다. 이름·주인은 다른 단짝이 새로 지을 때까지 그대로 (2026-12-23).
 * 지은 뒤 holdDays 일은 보호 기간 (다른 단짝도 못 바꿈). 그 뒤 다른 단짝이 새로 지으면 그 사람이 새 주인.
 * 주인은 언제든 이름을 고칠 수 있다 (보호 기간 안이면 기간은 늘지 않음)
 */
export const ANIMAL_NAME = { holdDays: 3 } as const;
/** 첫걸음 퀘스트 보상 1일 단짝권: 고른 동물과 hours 시간 동안 단짝(♥5, 이름 짓기까지). 끝나면 원래 애정도, 단짝권으로 지은 이름은 원래대로 */
export const BOND_TICKET = { hours: 24 } as const;

export const AFFECTION_LEVELS = [0, 10, 25, 45, 70, 100] as const;
export function affectionLevel(points: number): number {
  let level = 0;
  for (let i = 1; i < AFFECTION_LEVELS.length; i++) if (points >= AFFECTION_LEVELS[i]!) level = i;
  return level;
}

/** 맵에 놓인 동물 하나 (animals 오브젝트 레이어의 점) */
export interface AnimalPlacement {
  id: string;
  kind: AnimalKind;
  /** 이름 (지금은 ko 만) */
  name: string;
  coat: CatCoat | DogCoat;
  /** 사는 곳. 이 근처를 돌아다닌다 */
  home: Vec2;
  /** home 에서 이만큼(px)까지 돌아다닌다 */
  roamPx: number;
  /** 대담함 0–1. 높을수록 사람에게 빨리 다가오고 덜 피한다 */
  boldness: number;
}

interface TiledAnimalMapLike {
  layers: { name: string; type: string; objects?: { name: string; x: number; y: number; properties?: { name: string; value: unknown }[] }[] }[];
}

/**
 * animals 오브젝트 레이어(점)에서 동물을 읽는다. 오브젝트 속성:
 *   kind      : ANIMAL_KINDS 중 하나
 *   label     : 이름 (예: 고등어)
 *   roam      : 돌아다니는 범위 (타일 수)
 *   boldness  : 대담함 0–1
 */
export function animalsFromTiled(map: TiledAnimalMapLike, layerName: string, tileSize: number): AnimalPlacement[] {
  const layer = map.layers.find((l) => l.name === layerName && l.type === "objectgroup");
  if (!layer?.objects) return [];
  const ids = new Set<string>();
  return layer.objects.map((o) => {
    const prop = (name: string) => o.properties?.find((p) => p.name === name)?.value;
    const kind = prop("kind");
    const roam = prop("roam");
    const boldness = prop("boldness");
    const coat = prop("coat") ?? (kind === "dog" ? "shiba" : "tabby");
    if (!o.name || ids.has(o.name)) throw new Error(`맵의 동물 이름 "${o.name}" 이(가) 비었거나 중복입니다`);
    if (!ANIMAL_KINDS.includes(kind as AnimalKind)) throw new Error(`맵의 동물 "${o.name}" 의 kind "${String(kind)}" 을(를) 모릅니다`);
    if (typeof roam !== "number" || roam < 1) throw new Error(`맵의 동물 "${o.name}" 의 roam 은 1 이상이어야 합니다`);
    if (typeof boldness !== "number" || boldness < 0 || boldness > 1) throw new Error(`맵의 동물 "${o.name}" 의 boldness 는 0–1 이어야 합니다`);
    if (!(kind === "dog" ? typeof coat === "string" && Object.hasOwn(DOG_COATS, coat) : isCatCoat(coat))) throw new Error(`맵의 동물 "${o.name}" 의 coat "${String(coat)}" 을(를) 모릅니다`);
    ids.add(o.name);
    return { id: o.name, kind: kind as AnimalKind, name: String(prop("label") ?? o.name), coat: coat as CatCoat | DogCoat, home: { x: o.x, y: o.y }, roamPx: roam * tileSize, boldness };
  });
}

/** 방향(dx, dy) → 8방향. 거의 움직이지 않으면 prev */
export function facingToward(dx: number, dy: number, prev: Facing): Facing {
  if (Math.hypot(dx, dy) < 0.01) return prev;
  const angle = Math.atan2(dy, dx); // 오른쪽 0, 아래 +
  const dirs: Facing[] = ["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"];
  return dirs[(Math.round(angle / (Math.PI / 4)) + 8) % 8]!;
}
