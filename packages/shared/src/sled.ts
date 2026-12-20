// 얼음 썰매 (8-13~). 서버(판정)와 클라이언트(버튼·예측)가 같은 대여소·얼음 구역 규칙을 쓴다.
// 대여소는 맵 landmarks 레이어의 type "sled-rental" 점 (scripts/add-sled-rentals.ts). 오두막 칸은 obstacles 로 막혀 있다.
// 얼음(ground = ice)은 걸어서는 못 들어가는 칸이다. 썰매를 탄 동안만 호수의 얼음 칸이 다닐 수 있는 칸이 된다.
// 두 연못 사이 물길은 목교(ground = bridge) 밑으로 이어져 썰매로 지나갈 수 있다 (다리 위는 걷는 사람, 밑은 썰매. 서로 부딪히지 않는다).
// 다만 길과 맞닿은 다리 끝 칸은 다리 바닥이 얼음에서 1.4m 쯤이라 앉은 키가 닿아서 막는다

import { TILE_SIZE } from "./constants";
import type { CollisionGrid } from "./collision";
import { slide, type Facing, type StraightFacing, type Vec2 } from "./movement";

/** 대여소 점의 type (landmarks 레이어) */
export const SLED_RENTAL_TYPE = "sled-rental";
/** ground 레이어의 얼음·목교 타일 gid */
export const SLED_ICE_GID = 5;
export const SLED_BRIDGE_GID = 15;
/** 다리 끝을 받치는 길 타일 gid (길·광장·무대). 이것과 맞닿은 다리 칸은 썰매가 못 지나간다 */
const BRIDGE_ROAD_GIDS: readonly number[] = [3, 4, 16];
/** 카운터 앞 자리(access)에서 이 거리(px) 안이면 썰매를 빌릴 수 있다 */
export const SLED_RENT_RANGE_PX = 80;
/** 썰매 놓는 자리(board)에서 이 거리(px) 안이거나, 카운터 앞(access)에서 SLED_RETURN_ACCESS_PX 안이면 내릴 수 있다 (오두막 앞 물가 어디서나) */
export const SLED_RETURN_RANGE_PX = 128;
export const SLED_RETURN_ACCESS_PX = 160;
/** 썰매를 놓을 때 다른 썰매와 이만큼(px) 떨어진 자리를 찾는다 */
export const SLED_SPACING_PX = 28;

// ───────── 꼬챙이로 밀기 (8-14) ─────────
// 왼손·오른손 꼬챙이마다 "한 번 밀기" = SLED_STROKE_TICKS 틱: 꼬챙이를 앞으로 들어 → 얼음을 찍어 뒤로 밀고(SLED_PUSH_TICKS 동안만 힘) → 되돌린다.
// 버튼을 누르고 있으면 밀기가 끝나는 대로 다시 민다. 두 손을 함께 밀면 앞으로, 한 손만 밀면 그쪽으로 돌며 조금 나아간다 (360° 어느 쪽으로나).
// 미는 동안만 빨라지고, 그 뒤로는 얼음 마찰로 서서히 느려져 멈춘다. 썰매 날 때문에 옆으로는 잘 미끄러지지 않아 돌면 가던 방향도 따라 돈다.
// 물가·다른 썰매에 부딪히면 그 축으로 가던 속도가 없어져 물가를 따라 미끄러진다
/** 한 번 밀기 길이 (틱) */
export const SLED_STROKE_TICKS = 12;
/** 한 번 밀기 중 꼬챙이가 얼음을 밀어 힘이 드는 틱 [from, to) */
export const SLED_PUSH_TICKS = [3, 8] as const;
/** 꼬챙이 하나가 미는 동안 앞으로 빨라지는 정도 (px/초²) */
export const SLED_PUSH_ACCEL = 180;
/** 한 손으로 미는 동안 도는 빠르기가 붙는 정도 (라디안/초²). 한 번 밀면 약 35° 돈다 */
export const SLED_TURN_ACCEL = 8;
/** 가장 빠른 빠르기 (px/초) */
export const SLED_MAX_SPEED = 230;
/** 뒤로 밀기 (S): 두 꼬챙이를 몸 뒤에 찍어 앞으로 밀어 똑바로 뒤로만 간다. 미는 동안 뒤로 빨라지는 정도(px/초²)와 가장 빠른 뒤로 빠르기(px/초) */
export const SLED_BACK_ACCEL = 200;
export const SLED_MAX_BACK = 90;
/** 얼음 마찰: 빠르기에 비례해 줄어드는 정도(1/초)와 늘 줄어드는 정도(px/초²) */
export const SLED_DRAG = 0.45;
export const SLED_FRICTION = 12;
/** 옆 미끄러짐이 줄어드는 정도 (1/초). 클수록 썰매 날이 얼음을 꽉 잡는다 */
export const SLED_GRIP = 6;
/** 도는 빠르기가 줄어드는 정도 (1/초) */
export const SLED_SPIN_DRAG = 3;
/** 이보다 느리고 밀고 있지 않으면 멈춘 것으로 (px/초) */
const SLED_STOP = 2;

// ───────── 범퍼카 부딪히기 (8-15) ─────────
// 썰매 가운데끼리 SLED_BUMP_DIST 보다 가까워지면 부딪힌다 (걷는 사람의 작은 발밑 상자 대신 썰매 크기).
// 서로 다가가던 빠르기(closing)가 SLED_BUMP_MIN 보다 작으면 그냥 맞닿아 멈추고, 크면 쿵: 더 빠른 쪽(힘이 센 쪽)은 SLED_BUMP_KEEP 만큼만 잃고
// 그대로 나아가고, 느리거나 멈춰 있던 쪽은 SLED_BUMP_BOUNCE 만큼 부딪힌 방향으로 튕겨 나간다 (최소 SLED_BUMP_KICK)
/** 두 썰매 가운데가 이보다 가까워지면 부딪힌다 (px) */
export const SLED_BUMP_DIST = 22;
/** 이보다 느리게 다가가면 효과 없이 맞닿아 멈춘다 (px/초) */
export const SLED_BUMP_MIN = 25;
/** 빠른 쪽이 잃는 몫 · 느린 쪽이 튕겨 나가는 몫 (다가가던 빠르기에 곱한다) · 느린 쪽이 튕겨 나가는 가장 작은 빠르기 (px/초) */
export const SLED_BUMP_KEEP = 0.3;
export const SLED_BUMP_BOUNCE = 0.55;
export const SLED_BUMP_KICK = 45;

/** 부딪힐 수 있는 다른 썰매 (빠르기를 모르면 멈춘 것으로) */
export interface SledOther extends Vec2 {
  vx?: number;
  vy?: number;
}

/** 이번 틱에 부딪힌 것: others 의 몇 번째와, 나에게서 상대 쪽 단위 벡터 n, 다가가던 빠르기, 내가 더 빨랐는지 */
export interface SledBump {
  other: number;
  nx: number;
  ny: number;
  closing: number;
  selfFaster: boolean;
}

/** 부딪힌 상대가 받는 빠르기 변화 (서버가 상대 썰매에 더한다). 상대는 n 쪽으로 밀린다 */
export function sledBumpKick(bump: SledBump, other: { vx: number; vy: number }): { vx: number; vy: number } {
  const k = bump.selfFaster ? bump.closing * SLED_BUMP_BOUNCE : bump.closing * SLED_BUMP_KEEP;
  let vx = other.vx + bump.nx * k, vy = other.vy + bump.ny * k;
  // 느린 쪽이 밀렸으면 적어도 SLED_BUMP_KICK 으로 튕겨 나간다
  const along = vx * bump.nx + vy * bump.ny;
  if (bump.selfFaster && along < SLED_BUMP_KICK) { vx += bump.nx * (SLED_BUMP_KICK - along); vy += bump.ny * (SLED_BUMP_KICK - along); }
  return { vx, vy };
}

/**
 * 썰매 상태. heading = 앞쪽 각도 (라디안, 0 = 화면 아래 +y, π/2 = 오른쪽 +x). strokeL·R = 그 손 밀기의 남은 틱 (0 = 안 밀고 있음),
 * strokeB = 두 손 뒤로 밀기의 남은 틱. 뒤로 미는 동안은 한 손 밀기를 새로 시작하지 않고, 한 손이라도 밀고 있으면 뒤로 밀기를 시작하지 않는다
 */
export interface SledBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  spin: number;
  strokeL: number;
  strokeR: number;
  strokeB: number;
}

/** 이번 틱에 누르고 있는 꼬챙이 버튼 (b = 뒤로) */
export interface SledInput {
  l: boolean;
  r: boolean;
  b: boolean;
}

/** 썰매 앞쪽 단위 벡터 (px 좌표) */
export function sledForward(heading: number): Vec2 {
  return { x: Math.sin(heading), y: Math.cos(heading) };
}

/** 썰매 탄 사람의 왼쪽 단위 벡터 (앞을 보고 앉았을 때 왼손 쪽) */
export function sledLeft(heading: number): Vec2 {
  return { x: Math.cos(heading), y: -Math.sin(heading) };
}

const FACING_ORDER: readonly Facing[] = ["down", "down-right", "right", "up-right", "up", "up-left", "left", "down-left"];
/** 썰매 각도 → 가장 가까운 8방향 (다른 화면용 facing) */
export function facingFromHeading(heading: number): Facing {
  const k = Math.round(heading / (Math.PI / 4));
  return FACING_ORDER[((k % 8) + 8) % 8]!;
}

/** 보는 쪽 → 썰매 각도 */
export function headingFromFacing(facing: Facing): number {
  return FACING_ORDER.indexOf(facing) * (Math.PI / 4);
}

/** 그 손 밀기에서 지금 얼음을 밀고 있는지 (남은 틱 → 지난 틱) */
export function sledPushing(stroke: number): boolean {
  const age = SLED_STROKE_TICKS - stroke;
  return stroke > 0 && age >= SLED_PUSH_TICKS[0] && age < SLED_PUSH_TICKS[1];
}

/** 물가(막힌 칸)에 이 빠르기(px/초) 넘게 부딪히면 wall.hit (얼음썰매 레이스에서 실패) */
export const SLED_WALL_HIT = 5;

/**
 * 썰매 한 틱. 서버(판정)와 화면(예측)이 같은 식을 쓴다.
 * others: 부딪히는 다른 썰매 위치 (발밑 가운데끼리 겹칠 수 없다).
 * wall 을 주면 이번 틱에 물가에 SLED_WALL_HIT 넘는 빠르기로 부딪혔을 때 wall.hit = true
 */
export function sledStep(body: SledBody, input: SledInput, dt: number, grid: CollisionGrid, others: readonly SledOther[] = [], bumps?: SledBump[], wall?: { hit: boolean }): SledBody {
  const stroke = (s: number, pressed: boolean) => (s === 0 ? (pressed ? SLED_STROKE_TICKS : 0) : s - 1);
  const strokeB = stroke(body.strokeB, input.b && body.strokeL === 0 && body.strokeR === 0);
  const strokeL = stroke(body.strokeL, input.l && strokeB === 0), strokeR = stroke(body.strokeR, input.r && strokeB === 0);
  const pl = sledPushing(strokeL) ? 1 : 0, pr = sledPushing(strokeR) ? 1 : 0, pb = sledPushing(strokeB) ? 1 : 0;
  // 돌기: 왼손만 밀면 왼쪽으로, 오른손만 밀면 오른쪽으로
  let spin = (body.spin + SLED_TURN_ACCEL * (pl - pr) * dt) * Math.exp(-SLED_SPIN_DRAG * dt);
  let heading = body.heading + spin * dt;
  heading = Math.atan2(Math.sin(heading), Math.cos(heading));
  const f = sledForward(heading), l = sledLeft(heading);
  let fwd = body.vx * f.x + body.vy * f.y, lat = body.vx * l.x + body.vy * l.y;
  fwd += (SLED_PUSH_ACCEL * (pl + pr) - SLED_BACK_ACCEL * pb) * dt;
  fwd *= Math.exp(-SLED_DRAG * dt);
  fwd = Math.sign(fwd) * Math.max(0, Math.abs(fwd) - SLED_FRICTION * dt);
  fwd = Math.max(-SLED_MAX_BACK, Math.min(SLED_MAX_SPEED, fwd));
  lat *= Math.exp(-SLED_GRIP * dt);
  let vx = f.x * fwd + l.x * lat, vy = f.y * fwd + l.y * lat;
  if (Math.hypot(vx, vy) < SLED_STOP && !pl && !pr && !pb) vx = vy = 0;
  if (Math.abs(spin) < 0.01 && !pl && !pr) spin = 0;
  const moved = slide(body, vx * dt, vy * dt, grid);
  if (wall && ((moved.blockedX && Math.abs(vx) > SLED_WALL_HIT) || (moved.blockedY && Math.abs(vy) > SLED_WALL_HIT))) wall.hit = true;
  if (moved.blockedX) vx = 0;
  if (moved.blockedY) vy = 0;
  let pos = moved.pos;
  // 다른 썰매와 부딪히기: 맞닿는 거리까지 물러나고, 내 쪽 빠르기를 바꾼다 (상대 쪽은 bumps 로 알려 서버가 sledBumpKick 으로)
  others.forEach((o, i) => {
    const dx = o.x - pos.x, dy = o.y - pos.y, d = Math.hypot(dx, dy);
    if (d >= SLED_BUMP_DIST || d === 0) return;
    const nx = dx / d, ny = dy / d, ovx = o.vx ?? 0, ovy = o.vy ?? 0;
    const out = { x: o.x - nx * SLED_BUMP_DIST, y: o.y - ny * SLED_BUMP_DIST };
    const back = slide(pos, out.x - pos.x, out.y - pos.y, grid);
    pos = back.pos;
    const closing = (vx - ovx) * nx + (vy - ovy) * ny;
    if (closing <= 0) return;
    if (closing < SLED_BUMP_MIN) { vx -= nx * closing; vy -= ny * closing; return; }
    const selfFaster = Math.hypot(vx, vy) >= Math.hypot(ovx, ovy);
    const k = selfFaster ? SLED_BUMP_KEEP : SLED_BUMP_BOUNCE;
    vx -= nx * closing * k; vy -= ny * closing * k;
    if (!selfFaster) { const along = -(vx * nx + vy * ny); if (along < SLED_BUMP_KICK) { vx -= nx * (SLED_BUMP_KICK - along); vy -= ny * (SLED_BUMP_KICK - along); } }
    bumps?.push({ other: i, nx, ny, closing, selfFaster });
  });
  return { x: pos.x, y: pos.y, vx, vy, heading, spin, strokeL, strokeR, strokeB };
}

/** 조이스틱 쪽이 썰매 앞에서 이만큼(rad) 안이면 두 손으로 곧장 민다. 밖이면 그쪽 손만 밀어 돈다 */
export const SLED_STICK_AHEAD = 0.42;
/** 조이스틱 쪽이 썰매 바로 뒤에서 이만큼(rad) 안이면 뒤로 민다 (보는 방향 그대로 똑바로 뒤로) */
export const SLED_STICK_BEHIND = 0.52;

/**
 * 조이스틱 방향(px 좌표 벡터) → 꼬챙이 버튼. 썰매를 바로 그쪽으로 돌리지 않고, 사람이 버튼으로 하듯 그쪽 손을 밀어 돌고
 * 앞을 보면 두 손으로, 바로 뒤쪽이면 뒤로 민다. 그래서 돌던 힘이 남아 지나치기도 하는 썰매다운 조종이 그대로 남는다 (돌던 힘의 절반만 미리 본다)
 */
export function sledInputToward(body: Pick<SledBody, "heading" | "spin">, dir: Vec2): SledInput {
  if (Math.hypot(dir.x, dir.y) < 1e-6) return { l: false, r: false, b: false };
  let diff = Math.atan2(dir.x, dir.y) - body.heading - (body.spin / SLED_SPIN_DRAG) * 0.5;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  if (Math.abs(diff) < SLED_STICK_AHEAD) return { l: true, r: true, b: false };
  if (Math.abs(diff) > Math.PI - SLED_STICK_BEHIND) return { l: false, r: false, b: true };
  return { l: diff > 0, r: diff < 0, b: false };
}

/** 썰매가 움직이거나 꼬챙이를 밀고 있는지 (멈춰 있으면 입력을 보내지 않아도 된다) */
export function sledActive(body: SledBody): boolean {
  return body.vx !== 0 || body.vy !== 0 || body.spin !== 0 || body.strokeL > 0 || body.strokeR > 0 || body.strokeB > 0;
}

export interface SledRental {
  /** 맵 오브젝트 name (sled-north …) */
  id: string;
  /** 화면 이름 (미니맵) */
  label: string;
  /** 오두막 가운데 (px) */
  x: number;
  y: number;
  /** 얼음 쪽 (썰매를 놓으면 이쪽을 본다) */
  facing: StraightFacing;
  /** 오두막 정면(카운터)이 보는 쪽 = 호수 반대쪽 (바깥 길 쪽) */
  front: StraightFacing;
  /** 카운터 앞 땅 (px). 빌리러 서는 자리이자 내리면 서는 자리 */
  access: Vec2;
  /** 썰매를 놓는 얼음 위 자리 (px) */
  board: Vec2;
}

interface TiledLike {
  width: number;
  height: number;
  tilewidth: number;
  layers: {
    name: string;
    type: string;
    data?: number[];
    objects?: { name: string; type?: string; x: number; y: number; properties?: { name: string; value: unknown }[] }[];
  }[];
}

const STRAIGHT: readonly StraightFacing[] = ["up", "down", "left", "right"];

/** landmarks 레이어의 썰매 대여소들 */
export function sledRentalsFromTiled(map: TiledLike): SledRental[] {
  const objects = map.layers.find((l) => l.name === "landmarks")?.objects ?? [];
  return objects.filter((o) => o.type === SLED_RENTAL_TYPE).map((o) => {
    const prop = (name: string) => o.properties?.find((p) => p.name === name)?.value;
    const num = (name: string, fallback: number) => (typeof prop(name) === "number" ? (prop(name) as number) : fallback);
    const facing = prop("facing"), front = prop("front");
    return {
      id: o.name,
      label: typeof prop("label") === "string" ? (prop("label") as string) : o.name,
      x: o.x,
      y: o.y,
      facing: STRAIGHT.includes(facing as StraightFacing) ? (facing as StraightFacing) : "down",
      front: STRAIGHT.includes(front as StraightFacing) ? (front as StraightFacing) : "down",
      access: { x: num("accessX", o.x), y: num("accessY", o.y) },
      board: { x: num("boardX", o.x), y: num("boardY", o.y) },
    };
  });
}

/**
 * 그 대여소 썰매가 다닐 수 있는 칸만 열린 충돌 격자: 썰매 놓는 자리에서 얼음·다리 밑 칸끼리(상하좌우) 이어진 곳.
 * 땅과 다리 끝 칸은 막힌 칸이라 썰매는 호수 밖으로 못 나간다
 */
export function sledGridFromTiled(map: TiledLike, rental: SledRental): CollisionGrid {
  const ground = map.layers.find((l) => l.name === "ground" && l.type === "tilelayer")?.data;
  if (!ground) throw new Error('맵에 타일 레이어 "ground" 이(가) 없습니다');
  const cols = map.width, rows = map.height, tile = map.tilewidth;
  const blocked = new Uint8Array(cols * rows).fill(1);
  const start = Math.floor(rental.board.y / tile) * cols + Math.floor(rental.board.x / tile);
  if (ground[start] !== SLED_ICE_GID) throw new Error(`썰매 대여소 ${rental.id}: 썰매 놓는 자리가 얼음이 아닙니다`);
  const queue = [start];
  blocked[start] = 0;
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h]!, col = i % cols, row = (i - col) / cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const c = col + dc, r = row + dr, j = r * cols + c;
      if (c < 0 || r < 0 || c >= cols || r >= rows || !blocked[j] || !sledFloor(ground, cols, rows, c, r)) continue;
      blocked[j] = 0;
      queue.push(j);
    }
  }
  return { cols, rows, tileSize: tile, blocked };
}

/** 썰매가 지나갈 수 있는 칸: 얼음, 또는 길과 맞닿지 않은 다리 밑 */
function sledFloor(ground: readonly number[], cols: number, rows: number, c: number, r: number): boolean {
  const gid = ground[r * cols + c];
  if (gid === SLED_ICE_GID) return true;
  if (gid !== SLED_BRIDGE_GID) return false;
  return ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dc, dr]) => {
    const x = c + dc!, y = r + dr!;
    return x >= 0 && y >= 0 && x < cols && y < rows && BRIDGE_ROAD_GIDS.includes(ground[y * cols + x]!);
  });
}

/** 카운터 앞에서 빌릴 수 있는 대여소 (가장 가까운 것). 없으면 null */
export function rentalInReach(pos: Vec2, rentals: readonly SledRental[]): SledRental | null {
  let best: SledRental | null = null, bestD = SLED_RENT_RANGE_PX;
  for (const r of rentals) {
    const d = Math.hypot(pos.x - r.access.x, pos.y - r.access.y);
    if (d <= bestD) { best = r; bestD = d; }
  }
  return best;
}

/** 썰매를 탄 채 이 자리에서 그 대여소로 내릴 수 있는지 */
export function canReturnSled(pos: Vec2, rental: SledRental): boolean {
  return Math.hypot(pos.x - rental.board.x, pos.y - rental.board.y) <= SLED_RETURN_RANGE_PX
    || Math.hypot(pos.x - rental.access.x, pos.y - rental.access.y) <= SLED_RETURN_ACCESS_PX;
}

/**
 * 지금 자리에서 썰매를 반납할 수 있는 대여소 (가장 가까운 것). 빌린 곳이 아니어도 된다:
 * 썰매를 타고 다른 대여소까지 가서 거기서 내리고 걸어갈 수 있다. 썰매가 다니는 호수(grid)가 같은 대여소만. 없으면 null
 */
export function returnRentalNear(pos: Vec2, rentals: readonly SledRental[], grid?: CollisionGrid): SledRental | null {
  let best: SledRental | null = null, bestD = Infinity;
  for (const r of rentals) {
    if (!canReturnSled(pos, r)) continue;
    if (grid && grid.blocked[Math.floor(r.board.y / grid.tileSize) * grid.cols + Math.floor(r.board.x / grid.tileSize)]) continue;
    const d = Math.hypot(pos.x - r.board.x, pos.y - r.board.y);
    if (d < bestD) { best = r; bestD = d; }
  }
  return best;
}

/**
 * 썰매를 놓을 자리: 놓는 자리에서 가까운 열린 칸 가운데, 다른 썰매(taken)와 SLED_SPACING_PX 이상 떨어진 곳.
 * 다 붙어 있으면 놓는 자리 그대로 (겹쳐 있던 캐릭터끼리는 서로 떨어져 나갈 수 있다)
 */
export function sledStartSpot(rental: SledRental, grid: CollisionGrid, taken: readonly Vec2[]): Vec2 {
  const t = grid.tileSize, free = (p: Vec2) => taken.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= SLED_SPACING_PX);
  if (free(rental.board)) return { ...rental.board };
  const bc = Math.floor(rental.board.x / t), br = Math.floor(rental.board.y / t);
  for (let ring = 1; ring <= 6; ring++) {
    const spots: Vec2[] = [];
    for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
      const c = bc + dc, r = br + dr;
      if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows || grid.blocked[r * grid.cols + c]) continue;
      // 이웃 칸도 열려 있어야 발밑 상자가 물가에 걸리지 않는다
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => grid.blocked[(r + y!) * grid.cols + c + x!])) continue;
      spots.push({ x: (c + 0.5) * TILE_SIZE, y: (r + 0.5) * TILE_SIZE });
    }
    spots.sort((a, b) => Math.hypot(a.x - rental.board.x, a.y - rental.board.y) - Math.hypot(b.x - rental.board.x, b.y - rental.board.y));
    const spot = spots.find(free);
    if (spot) return spot;
  }
  return { ...rental.board };
}
