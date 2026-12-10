// 중력 눈덩이 (8-10). 서버(판정)와 클라이언트(눈덩이·조준선)가 같은 땅 높이·같은 궤적 식을 쓴다.
// 땅 높이는 지도 editor3d.heights (칸 가운데 높이, m · 놀이마당 언덕 등). 1칸(32px) = 1m.
// 눈덩이는 손을 떠난 높이 z0 에서 떨어질 자리 높이 z1 까지 중력(SNOW_GRAVITY)으로 날아간다. 가로로는 똑같은 빠르기로 range 를 간다.
// 높은 곳으로 던지면 떨어질 자리보다 SNOW_APEX_M 이상 올라갔다 내려오도록 천천히(높이) 던진다

import { TICK_RATE } from "./constants";
import { SNOW_THROW_SPEED_PX } from "./snowplay";
import type { Vec2 } from "./movement";

/** 중력 가속도 (m/초²) */
export const SNOW_GRAVITY = 9.8;
/** 손에 든 눈덩이가 손을 떠나는 높이 (발밑 땅 위, m) */
export const SNOW_HAND_M = 0.75;
/** 안고 있던 큰 눈덩이는 가운데가 반지름 + 이 높이(m)에서 떠난다 */
export const SNOW_BIG_LIFT_M = 0.5;
/** 높은 곳으로 던질 때 떨어질 자리보다 적어도 이만큼(m) 올라갔다 내려온다 */
export const SNOW_APEX_M = 0.3;
/** 사람 발밑 땅에서 이 높이(m)까지 지나가는 눈덩이에 맞는다 (몸 키) */
export const SNOW_BODY_M = 1.2;
/** 낮은 장애물 높이 (m, obstacles 타일 gid). 이보다 높이 날면 넘어간다. 나머지 막힌 칸(나무·벽…)은 높이와 상관없이 막는다 */
export const SNOW_LOW_OBSTACLES: Readonly<Record<number, number>> = { 8: 0.7, 9: 0.5 }; // 울타리 · 바위

/** 눈덩이가 보는 땅: 칸 높이와 막힌 칸 */
export interface SnowTerrain {
  cols: number;
  rows: number;
  tileSize: number;
  /** 칸 인덱스(row * cols + col, 문자열) → 칸 가운데 높이 (m) */
  heights: Readonly<Record<string, number>>;
  /** obstacles 타일 레이어 (gid, 0 = 빈칸) */
  obstacles: readonly number[];
}

interface TiledTerrainMapLike {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[] }[];
  editor3d?: { heights?: Record<string, number> };
}

/** 지도에서 눈덩이 땅을 만든다 (서버·클라이언트 같은 함수). 클라이언트 지도 편집기가 고친 높이도 그대로 따라간다 */
export function snowTerrainFromTiled(map: TiledTerrainMapLike, layerName = "obstacles"): SnowTerrain {
  const layer = map.layers.find((l) => l.name === layerName && l.type === "tilelayer");
  if (!layer?.data) throw new Error(`맵에 타일 레이어 "${layerName}" 이(가) 없습니다`);
  return { cols: map.width, rows: map.height, tileSize: map.tilewidth, heights: map.editor3d?.heights ?? {}, obstacles: layer.data };
}

/** 그 자리(px)의 땅 높이 (m). 칸 가운데 높이를 이어 붙인다 (park3d/world.js editHeightAt 과 같은 식) */
export function groundHeight(t: SnowTerrain, xPx: number, yPx: number): number {
  const xx = xPx / t.tileSize - 0.5, yy = yPx / t.tileSize - 0.5, ix = Math.floor(xx), iy = Math.floor(yy), u = xx - ix, v = yy - iy;
  const h = (dx: number, dy: number) => t.heights[String((iy + dy) * t.cols + ix + dx)] || 0;
  return h(0, 0) * (1 - u) * (1 - v) + h(1, 0) * u * (1 - v) + h(0, 1) * (1 - u) * v + h(1, 1) * u * v;
}

/** 그 자리(px) 막힌 칸의 높이 (땅 위, m). 빈칸이면 0, 나무처럼 다 막으면 Infinity. 지도 밖도 Infinity */
export function obstacleTop(t: SnowTerrain, xPx: number, yPx: number): number {
  const c = Math.floor(xPx / t.tileSize), r = Math.floor(yPx / t.tileSize);
  if (c < 0 || r < 0 || c >= t.cols || r >= t.rows) return Infinity;
  const gid = t.obstacles[r * t.cols + c] ?? 0;
  return gid === 0 ? 0 : SNOW_LOW_OBSTACLES[gid] ?? Infinity;
}

/** 날아가는 눈덩이 (서버 SnowballState · SnowballView 의 필요한 부분) */
export interface SnowFlight {
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** 날아갈 가로 거리 (px) */
  range: number;
  /** 큰 눈덩이 반지름 (px), 손에 든 눈덩이는 0 */
  r: number;
  /** 손을 떠난 높이 · 떨어질 자리 높이 (가운데, m) */
  z0: number;
  z1: number;
  /** 날아가는 시간 (초) */
  flight: number;
}

/** 출발점(px)·방향·거리·크기로 궤적을 정한다: 손을 떠나는 높이, 떨어질 자리 높이, 날아가는 시간 */
export function planSnowFlight(t: SnowTerrain, start: Vec2, dir: Vec2, range: number, r: number): SnowFlight {
  const R = r / t.tileSize;
  const z0 = groundHeight(t, start.x, start.y) + (r ? R + SNOW_BIG_LIFT_M : SNOW_HAND_M);
  const z1 = groundHeight(t, start.x + dir.x * range, start.y + dir.y * range) + R;
  // 가로 빠르기대로면 이만큼. 높은 곳이면 꼭대기(z1 + SNOW_APEX_M)까지 올라갔다 내려오는 시간이 더 걸린다
  const top = z1 + SNOW_APEX_M;
  const lob = top > z0 ? Math.sqrt(2 * (top - z0) / SNOW_GRAVITY) + Math.sqrt(2 * SNOW_APEX_M / SNOW_GRAVITY) : 0;
  return { x: start.x, y: start.y, dx: dir.x, dy: dir.y, range, r, z0, z1, flight: Math.max(range / SNOW_THROW_SPEED_PX, lob, 1e-3) };
}

/** 손을 떠난 뒤 그 서버 시각(틱, 소수 가능)까지 지난 시간 (초) */
export function snowballSec(launchTick: number, atTick: number): number {
  return Math.max(0, (atTick - launchTick) / TICK_RATE);
}

/** 손을 떠난 뒤 sec 초에 날아간 가로 거리(px) */
export function snowballDist(b: SnowFlight, sec: number): number {
  return b.range * Math.min(1, sec / b.flight);
}

/** 가로로 d(px) 날아간 자리의 눈덩이 가운데 높이 (m) */
export function snowballZ(b: SnowFlight, d: number): number {
  const T = b.flight, s = T * Math.min(1, Math.max(0, d / b.range));
  const vz = (b.z1 - b.z0 + SNOW_GRAVITY * T * T / 2) / T;
  return b.z0 + vz * s - SNOW_GRAVITY * s * s / 2;
}

/**
 * 눈덩이가 맞은 것 (8-11). 화면이 맞은 것에 따라 터지는 모양을 고른다 (SnowballView.obj).
 * ground = 땅(끝까지 날아갔거나 언덕 비탈) · 지도 장애물 tree/fence/rock/wall · 놀이 사물 snowman/ball. 사람에 맞으면 ""
 */
export type SnowHitObject = "" | "ground" | "tree" | "fence" | "rock" | "wall" | "snowman" | "ball";
/** obstacles 타일 gid → 맞은 것 이름 (나머지 막힌 칸은 wall) */
const OBSTACLE_KIND: Readonly<Record<number, SnowHitObject>> = { 7: "tree", 8: "fence", 9: "rock" };

/** 가로로 d(px) 날아간 자리에서 눈덩이를 막는 것: 높은 장애물(나무…)·넘지 못한 낮은 장애물(울타리·바위)·언덕 비탈(ground). 안 막히면 "" */
export function snowballBlockAt(t: SnowTerrain, b: SnowFlight, d: number): SnowHitObject {
  const x = b.x + b.dx * d, y = b.y + b.dy * d, ground = groundHeight(t, x, y), z = snowballZ(b, d), R = b.r / t.tileSize;
  const top = obstacleTop(t, x, y);
  if (top > 0 && z - R < ground + top) {
    const c = Math.floor(x / t.tileSize), r = Math.floor(y / t.tileSize), gid = c < 0 || r < 0 || c >= t.cols || r >= t.rows ? 0 : t.obstacles[r * t.cols + c] ?? 0;
    return OBSTACLE_KIND[gid] ?? "wall";
  }
  return z + 1e-3 < ground + R ? "ground" : ""; // 땅(언덕 비탈) 속으로 들어감
}

/** 가로로 d(px) 날아간 자리에서 눈덩이가 막히는지 (snowballBlockAt) */
export function snowballBlockedAt(t: SnowTerrain, b: SnowFlight, d: number): boolean {
  return snowballBlockAt(t, b, d) !== "";
}

/** 눈사람 키 (m). 화면(main.js buildSnowman)과 같은 비율: (몸통 + 머리 반지름) × 2 × 0.92 */
export function snowmanHeight(bottomPx: number, topPx: number, tileSize = 32): number {
  return (bottomPx + topPx) * 2 * 0.92 / tileSize;
}

/** 놓인 사물(눈사람·큰 눈덩이: 가운데 px, 반지름 px, 키 m)에 그 자리 눈덩이가 닿는지 */
export function snowballTouches(t: SnowTerrain, b: SnowFlight, d: number, o: { x: number; y: number; radius: number; height: number }): boolean {
  const x = b.x + b.dx * d, y = b.y + b.dy * d;
  if (Math.hypot(o.x - x, o.y - y) > o.radius + b.r) return false;
  return snowballZ(b, d) - b.r / t.tileSize <= groundHeight(t, o.x, o.y) + o.height;
}

/** 사람(발밑 px)이 그 자리 눈덩이 높이에 닿는지: 몸 키(SNOW_BODY_M) 안을 지나면 */
export function snowballReachesBody(t: SnowTerrain, b: SnowFlight, d: number, feet: Vec2): boolean {
  const z = snowballZ(b, d), R = b.r / t.tileSize;
  return z - R <= groundHeight(t, feet.x, feet.y) + SNOW_BODY_M;
}

/** 장애물·언덕만 보고 눈덩이가 떨어지는 가로 거리 (px). 조준선과 점검에 쓴다 (사람은 안 본다) */
export function snowballStopDist(t: SnowTerrain, b: SnowFlight, step = 4): number {
  for (let d = 0; d < b.range; d += step) if (snowballBlockedAt(t, b, d)) return d;
  return b.range;
}
