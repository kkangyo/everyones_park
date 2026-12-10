// 설원 놀이마당 (Phase 8). 서버(판정)와 클라이언트(버튼·표시)가 같은 구역·시간 규칙을 쓴다.
// 놀이마당(화면 이름 "Play ground")은 맵 landmarks 레이어의 "snow-meadow" 점을 가운데로 한 타원이다. 지도의 눈밭(snow2)이 이 타원을 채운다

import { TICK_RATE, WALK_SPEED } from "./constants";
import { isBlockedTile, type CollisionGrid } from "./collision";
import { inputDirection, type Facing, type Vec2 } from "./movement";

/** 놀이마당 가운데 점의 맵 오브젝트 name (landmarks 레이어) */
export const SNOW_PLAY_LANDMARK = "snow-meadow";

/** 놀이마당 타원 반지름 (타일). 서·동·남쪽 둘레 길 안쪽 눈밭 (2026-12 에 21×11 → 26×16 으로 넓힘) */
export const SNOW_PLAY_RADIUS_TILES = { x: 26, y: 16 } as const;

/** 눈 뭉치기에 걸리는 시간 (초). 그동안 움직이면 그만둔다 */
export const SNOW_SCOOP_SEC = 3.5;

/** 던지기 (8-2): 팔을 뒤로 젖히는 시간 (초). 던지기를 받은 틱 + 이만큼 뒤에 손을 떠난다 */
export const SNOW_THROW_WINDUP_SEC = 0.25;
/** 날아가는 가로 빠르기 (px/초). 높은 곳으로 던지면 더 천천히 높이 날아간다 (snowflight.ts) */
export const SNOW_THROW_SPEED_PX = 320;
/** 가장 멀리 날아가는 거리 (px). 장애물이 없으면 여기서 눈밭에 떨어진다 */
export const SNOW_THROW_RANGE_PX = 256;
/** 조준해서 던질 때 가장 가까운 거리 (px). 조준 거리는 이 값 ~ SNOW_THROW_RANGE_PX */
export const SNOW_THROW_MIN_PX = 64;
/** 던질 때 캐릭터 발밑에서 앞으로 떨어진 출발점 (px) */
export const SNOW_THROW_START_PX = 8;
/** 떨어진 눈덩이를 상태에 남겨 두는 시간 (초). 조금 늦게 그리는 다른 사람 화면도 퍼지는 것을 보게 */
export const SNOW_SPLAT_KEEP_SEC = 1;

/** 맞히기 (8-3): 날아가는 눈덩이와 캐릭터 발밑 위치가 이 거리(px) 안이면 맞는다 (몸통 굵기) */
export const SNOW_HIT_RADIUS_PX = 14;
/** 맞으면 헤롱헤롱하며 못 움직이는 시간 (초) */
export const SNOW_DIZZY_SEC = 2.5;
/** 이 반지름(px) 이상인 큰 눈덩이에 맞으면 넘어져서 SNOW_KNOCKDOWN_SEC 동안 헤롱헤롱한다 */
export const SNOW_KNOCKDOWN_R = 12;
export const SNOW_KNOCKDOWN_SEC = 5;

/** 헤롱헤롱 시간 (초). knockdown = 큰 눈덩이에 맞아 넘어짐 */
export function dizzySec(knockdown: boolean): number {
  return knockdown ? SNOW_KNOCKDOWN_SEC : SNOW_DIZZY_SEC;
}

/** 그 서버 틱에 헤롱헤롱 중인지 (dizzyTick = 맞은 틱, 0 = 맞은 적 없음) */
export function isDizzy(dizzyTick: number, atTick: number, knockdown = false): boolean {
  return dizzyTick > 0 && atTick >= dizzyTick && atTick - dizzyTick < dizzySec(knockdown) * TICK_RATE;
}

/** 보는 방향 → 던지는 방향 (단위 벡터, 화면 아래 = +y) */
export function facingDirection(facing: Facing): Vec2 {
  const x = facing.endsWith("left") ? -1 : facing.endsWith("right") ? 1 : 0;
  const y = facing.startsWith("up") ? -1 : facing.startsWith("down") ? 1 : 0;
  return inputDirection({ x, y });
}

// 눈 굴리기 (8-4): 들고 있던 눈덩이를 발 앞에 내려놓고 밀며 걸으면 굴린 거리만큼 커진다. 크기는 반지름(px)
/** 내려놓았을 때 반지름 (px) */
export const SNOW_ROLL_START_R = 4;
/** 가장 크게 굴린 반지름 (px). 인형 키쯤 되는 큰 몸통 */
export const SNOW_ROLL_MAX_R = 24;
/** 굴린 거리 1px 마다 늘어나는 넓이 (반지름² px). 커질수록 천천히 커진다: r = √(r² + 굴린 거리 × GROW). 가장 크게는 약 30칸 */
export const SNOW_ROLL_GROW = 0.6;
/** 몸과 눈덩이 겉면 사이 (px) */
export const SNOW_ROLL_GAP = 6;
/** 눈덩이가 한 틱에 따라가는 최대 거리 (px). 방향을 바꾸면 눈덩이가 몸 둘레를 돌아 앞으로 온다 */
export const SNOW_ROLL_STEP_PX = 8;
/** 사람과 눈덩이 겉면이 이만큼(px) 넘게 떨어지면 저절로 놓는다 (막히면 바로 놓으므로 순간이동 같은 때만) */
export const SNOW_ROLL_DETACH_PX = 24;
/** 내려놓은 눈덩이 겉면에서 이 거리(px) 안이면 다시 잡아 굴릴 수 있다 */
export const SNOW_GRAB_PX = 20;
/** 채널마다 놓아둘 수 있는 큰 눈덩이 수. 넘으면 가장 오래 안 건드린 것부터 녹는다 */
export const SNOW_BIG_MAX = 20;
/** 아무도 건드리지 않으면 녹는 시간 (초) */
export const SNOW_BIG_KEEP_SEC = 600;

/** 굴리는 사람 앞 눈덩이 가운데 자리 (px) */
export function rollTarget(pos: Vec2, facing: Facing, r: number): Vec2 {
  const dir = facingDirection(facing), k = r + SNOW_ROLL_GAP;
  return { x: pos.x + dir.x * k, y: pos.y + dir.y * k };
}

/** 눈덩이 가운데가 갈 수 있는 곳인지: 놀이마당 안 + 막힌 칸(나무·바위…)이 아님 */
export function canRollTo(zone: SnowPlayZone | null, grid: CollisionGrid, p: Vec2): boolean {
  return isInSnowPlay(zone, p) && !isBlockedTile(grid, Math.floor(p.x / grid.tileSize), Math.floor(p.y / grid.tileSize));
}

/** 들고 있던 큰 눈덩이를 던질 때 가장 큰 것이 날아가는 거리 (px). 손에 든 작은 눈덩이는 SNOW_THROW_RANGE_PX */
export const SNOW_THROW_BIG_RANGE_PX = 48;

/** 던질 수 있는 가장 먼 거리 (px). r = 큰 눈덩이 반지름, 손에 든 눈덩이는 0. 클수록 짧다 */
export function throwRange(r: number): number {
  const k = Math.min(1, Math.max(0, (r - SNOW_ROLL_START_R) / (SNOW_ROLL_MAX_R - SNOW_ROLL_START_R)));
  return r <= 0 ? SNOW_THROW_RANGE_PX : SNOW_THROW_RANGE_PX + (SNOW_THROW_BIG_RANGE_PX - SNOW_THROW_RANGE_PX) * k;
}

/** 이 반지름(px) 이상인 큰 눈덩이를 안고 걸으면 무거워서 SNOW_HEAVY_SPEED 배 빠르기로 걷는다 */
export const SNOW_HEAVY_R = 12;
export const SNOW_HEAVY_SPEED = 0.5;
/** 굴릴 때는 눈덩이가 커질수록 점점 느려진다: 처음(SNOW_ROLL_START_R) 1배 → 가장 클 때(SNOW_ROLL_MAX_R) 이 배 */
export const SNOW_ROLL_SLOW = 0.5;

/** 걷는 빠르기 (px/초). snow = 눈 놀이 상태 (PlayerView.snow), r = 굴리거나 안고 있는 큰 눈덩이 반지름 */
export function walkSpeed(snow: string, r: number): number {
  if (snow === "carry") return r >= SNOW_HEAVY_R ? WALK_SPEED * SNOW_HEAVY_SPEED : WALK_SPEED;
  if (snow === "roll") {
    const k = Math.min(1, Math.max(0, (r - SNOW_ROLL_START_R) / (SNOW_ROLL_MAX_R - SNOW_ROLL_START_R)));
    return WALK_SPEED * (1 - (1 - SNOW_ROLL_SLOW) * k);
  }
  return WALK_SPEED;
}

/** 굴린 거리만큼 커진 반지름 */
export function grownRadius(r: number, rolled: number): number {
  return Math.min(SNOW_ROLL_MAX_R, Math.sqrt(r * r + rolled * SNOW_ROLL_GROW));
}

// 눈사람 (8-5): 안고 있던 큰 눈덩이를 놓아둔 큰 눈덩이 위에 올리면 완성된다. 종류는 서버가 무작위로 고른다.
// 종류 id 는 3D 모델 파일 이름 /models/snowman-<id>.glb 에 쓴다 (scripts/optimize-snowmen.mjs 가 Meshy 원본에서 만든다)
export const SNOWMAN_KINDS = ["chubby", "crochet", "cute-pink", "fabric", "lowpoly-blue", "pixel", "steampunk", "tall-hat", "wizard", "red-hat"] as const;
export type SnowmanKind = (typeof SNOWMAN_KINDS)[number];
/** 채널마다 세워 둘 수 있는 눈사람 수. 넘으면 가장 오래된 것부터 녹는다 */
export const SNOWMAN_MAX = 12;
/** 세운 뒤 녹을 때까지 (초) */
export const SNOWMAN_KEEP_SEC = 900;

/** 안고 있는 눈덩이(반지름 r)를 발 앞(at)에 내려놓을 때 놓아둔 눈덩이 b 위에 올라가는지: 두 눈덩이가 닿거나 겹치면 */
export function canStackOn(at: Vec2, r: number, b: { x: number; y: number; r: number }): boolean {
  return Math.hypot(at.x - b.x, at.y - b.y) <= b.r + r;
}

// 눈오리 집게 (8-6): 채널이 열릴 때 놀이마당 곳곳에 뿌려 둔다. 빈손으로 주워 들고 다니다 내려놓는다 (8-7 에서 눈오리를 찍는다).
// 3D 모델 /models/snow-duck-tongs.glb 가 있으면 화면이 그것을 쓴다
export const SNOW_TONGS_COUNT = 6;
/** 집게 가운데에서 이 거리(px) 안이면 주울 수 있다 */
export const SNOW_TONGS_PICK_PX = 24;
/** 뿌릴 때 집게끼리 떨어뜨리는 거리 (px) */
export const SNOW_TONGS_SPACING_PX = 128;
/** 내려놓을 때 발 앞 거리 (px) */
export const SNOW_TONGS_DROP_PX = 14;

// 눈오리 (8-7): 집게를 든 사람이 쭈그려 앉아 발 앞 눈을 SNOW_DUCK_STAMP_SEC 동안 눌러 찍는다. 찍은 사람이 보던 쪽을 본다.
// 3D 모델 /models/snow-duck.glb 가 있으면 화면이 그것을 쓴다
export const SNOW_DUCK_STAMP_SEC = 1;
/** 눈오리가 생기는 발 앞 거리 (px) */
export const SNOW_DUCK_FRONT_PX = 14;
/** 눈오리끼리 이보다 가까이(px)는 찍을 수 없다 */
export const SNOW_DUCK_GAP_PX = 8;
/** 채널마다 놓아둘 수 있는 눈오리 수. 넘으면 가장 오래된 것부터 녹는다 */
export const SNOW_DUCK_MAX = 40;
/** 찍은 뒤 녹을 때까지 (초) */
export const SNOW_DUCK_KEEP_SEC = 600;

/** 방향 벡터 → 가장 가까운 8방향 (22.5° 기준). 조준해서 던진 뒤 캐릭터가 보는 방향 */
export function facingFromDirection(v: Vec2): Facing {
  const l = Math.hypot(v.x, v.y) || 1, x = Math.abs(v.x / l) > 0.38 ? Math.sign(v.x) : 0, y = Math.abs(v.y / l) > 0.38 ? Math.sign(v.y) : 0;
  const ver = y < 0 ? "up" : y > 0 ? "down" : "", hor = x < 0 ? "left" : x > 0 ? "right" : "";
  return (ver && hor ? `${ver}-${hor}` : ver || hor || "down") as Facing;
}

/**
 * 눈 놀이 상태 (PlayerView.snow)
 * - "": 아무것도 안 함
 * - "scoop": 쭈그려 앉아 눈을 뭉치는 중 (snowTick = 시작한 틱)
 * - "ball": 눈덩이를 손에 들고 있음 (snowTick = 다 뭉친 틱)
 * - "roll": 큰 눈덩이를 밀며 굴리는 중 (ParkStateView.bigballs 중 roller 가 나인 것)
 * - "carry": 큰 눈덩이를 두 팔로 안아 들고 있음 (roller 가 나이고 carried)
 * - "tongs": 눈오리 집게를 들고 있음 (ParkStateView.tongs 중 holder 가 나인 것)
 * - "stamp": 집게를 든 채 쭈그려 앉아 눈오리를 찍는 중 (snowTick = 시작한 틱). 끝나면 다시 "tongs"
 */
export const SNOW_STATES = ["", "scoop", "ball", "roll", "carry", "tongs", "stamp"] as const;

/** 집게를 들고 있는 상태인지 (들고 있기 + 찍는 중) */
export function holdsTongs(snow: string): boolean {
  return snow === "tongs" || snow === "stamp";
}
export type SnowState = (typeof SNOW_STATES)[number];

/** 놀이마당 타원 (px) */
export interface SnowPlayZone {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface TiledLandmarkMapLike {
  tilewidth: number;
  layers: { name: string; objects?: { name: string; x: number; y: number }[] }[];
}

/** landmarks 레이어에서 놀이마당을 읽는다. 점이 없으면 null (놀이 기능을 끈다) */
export function snowPlayZoneFromTiled(map: TiledLandmarkMapLike, layerName = "landmarks"): SnowPlayZone | null {
  const o = map.layers.find((l) => l.name === layerName)?.objects?.find((p) => p.name === SNOW_PLAY_LANDMARK);
  if (!o) return null;
  return { cx: o.x, cy: o.y, rx: SNOW_PLAY_RADIUS_TILES.x * map.tilewidth, ry: SNOW_PLAY_RADIUS_TILES.y * map.tilewidth };
}

/** 그 위치(발밑, px)가 놀이마당 안인지 */
export function isInSnowPlay(zone: SnowPlayZone | null, pos: Vec2): boolean {
  if (!zone) return false;
  const dx = (pos.x - zone.cx) / zone.rx, dy = (pos.y - zone.cy) / zone.ry;
  return dx * dx + dy * dy <= 1;
}

/**
 * 놀이마당 울타리 둘레 (8-8): 가운데가 타원 안인 칸 중 상하좌우 이웃 칸 하나라도 가운데가 타원 밖인 칸들 (인덱스 = row * cols + col).
 * 지도의 울타리 칸(scripts/add-playground-fence.ts)과 화면의 이어진 울타리가 같은 둘레를 쓴다
 */
export function playgroundFenceRing(zone: SnowPlayZone, cols: number, rows: number, tileSize: number): Set<number> {
  const inside = (c: number, r: number) => isInSnowPlay(zone, { x: (c + 0.5) * tileSize, y: (r + 0.5) * tileSize });
  const ring = new Set<number>();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (inside(c, r) && (!inside(c + 1, r) || !inside(c - 1, r) || !inside(c, r + 1) || !inside(c, r - 1))) ring.add(r * cols + c);
  }
  return ring;
}
