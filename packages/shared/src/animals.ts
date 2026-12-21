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
  "silver-longhair": { label: "은빛 장모", body: 0xb8c2cf, marking: 0x747f96, bib: 0xf4f2ed, pattern: "tabby", longhair: true },
  "cream-longhair": { label: "크림 장모", body: 0xe4c9a2, marking: 0xbc9870, bib: 0xfff2df, pattern: "solid", longhair: true },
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
export type DogAction = (typeof DOG_ACTIONS)[number];
export const DOG_FX = ["bark", "howl", "heart", "play", "startle", "curious"] as const;
/**
 * 간식 주기. 사람이 쭈그려 앉아 한 조각을 떼어 바닥에 놓는 데 giveSec, 동물이 바닥에서 먹는 데 eatSec.
 * 받아먹은 동물은 준 사람을 sec 초 더 따라다닌다 (여러 번 주면 maxSec 까지 쌓임). giveUpPx 보다 멀어지면 포기
 */
export const FEED_FOLLOW = { giveSec: 0.9, eatSec: 2.8, sec: 60, maxSec: 180, giveUpPx: 640 } as const;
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
export type CatAction = (typeof CAT_ACTIONS)[number];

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
 */
export const CAT_FX = ["meow", "hungry", "startle", "purr", "curious", "hiss"] as const;
export type CatFx = (typeof CAT_FX)[number];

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
