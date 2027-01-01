/**
 * 겨울 동물 쉼터 6채(assets/models/pet-house-winter-*.glb)를 공원 동물이 사는 곳 근처에 고르게 놓는다.
 *
 * 1. 카탈로그(assets/models/pet-house-winter-catalog.json)에서 게임이 쓰는 수치만 뽑아 packages/shared/src/petHouseModels.ts 로 쓴다
 *    (집 크기, 방마다 들어가는 동물, approach·deck·entry·staging 점, 동물 크기별 수면 자리 = sleepAnchor + sleepRootOffset, sleepYaw)
 * 2. 지도 objectgroup "pet-houses" 에 집 자리(가운데 px, 문 방향 front)를 쓰고, 집이 차지하는 칸을 obstacles = wall 로 막는다.
 *    wall 은 공원 안에서 아무것도 그리지 않는 막힌 칸이다 (집 모델은 apps/client/src/sd/pet-houses.js 가 그린다).
 *
 * 크기: 카탈로그 원래 크기(너비 2.6–3.4m)는 너무 커서, 집마다 그 집을 쓰는 동물(고양이 + 곁의 동물 크기)이 걸어 들어가고
 *  누울 수 있는 만큼까지 줄인다. 배율은 scripts/fit-pet-house-scale.mjs 가 줄인 집 삼각형에 걷기·수면 자세 상자를 부딪혀 찾은 값
 *  (assets/models/pet-house-winter-fit.json). 줄인 배율로는 못 들어가는 크기의 동물은 그 집에 들어가지 않는다.
 * 자리는 동물마다 사는 곳에서 3~9칸 떨어진 빈 눈밭(ground 눈 칸, 막힌 것·벤치·다른 동물 사는 곳·다른 집 없음)에서 고른다.
 *  그중에서도 메인 길가(길 칸이 MAIN_PATH_NEAR 칸 안) · 공원 끝(공원 밖 칸이 EDGE_NEAR 칸 안) · 호수 근처(얼음 칸이 LAKE_NEAR 칸 안)만 쓰고,
 *  눈놀이마당(snow-meadow 둘레 타원, shared snowplay)에는 놓지 않는다. 곁의 동물 후보를 차례로 보고 처음 자리가 나는 동물 곁에 둔다.
 * 문(입구)은 가장 가까운 길(길·광장·무대 칸, PATH_NEAR 칸 안) 쪽을 보고, 근처에 길이 없으면 공원 가운데(central-garden) 쪽을 본다.
 * 그래서 집마다 방향이 다르다. 문 앞(approach)과 그 앞 두 칸은 비어 있어야 하고, 동물이 사는 곳에서 문 앞까지 걸어갈 수 있어야 한다.
 * 고양이 타워처럼 생긴 통나무 아지트는 고양이(고등어) 곁, 강아지집처럼 생긴 숲속 오두막은 강아지(점박이) 곁.
 * 다시 돌려도 같다 (이전 집 칸을 먼저 비우고 다시 막는다). 막은 뒤 동물 집에서 문 앞까지 걸어갈 수 있는지 검사한다.
 *
 *   pnpm exec tsx scripts/add-pet-houses.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const MAP_FILE = "assets/maps/park.json";
const CATALOG = "assets/models/pet-house-winter-catalog.json";
const SHARED_OUT = "packages/shared/src/petHouseModels.ts";
const LAYER = "pet-houses";
const WALL = 10;
const SNOW = [1, 2];

/** [집 id(맵), 모델 id(카탈로그), 곁의 동물 후보(앞에서부터)] — 지도 전체에 고르게 */
const PLACEMENTS: [string, string, string[]][] = [
  ["house-log", "05-log-house", ["cat-godeungeo", "cat-british-shorthair", "cat-night"]],
  ["house-mushroom", "02-mushroom-house", ["cat-cream", "cat-snow", "cat-british-shorthair"]],
  ["house-pebble", "03-pebble-house", ["cat-silver", "cat-norwegian-forest", "dog-golden-puppy"]],
  ["house-leaf", "06-leaf-house", ["cat-tuxedo", "cat-snow"]],
  ["house-camper", "04-camper-house", ["dog-corgi", "cat-cheese", "dog-shiba"]],
  ["house-cabin", "01-woodland-cabin", ["dog-dalmatian", "dog-retriever"]],
];
/** 자리 조건 (칸): 집 칸에서 이 칸 수 안에 메인 길(ground 길 칸) · 공원 밖 · 얼음(호수)이 있어야 한다. 눈놀이마당 타원은 이만큼 더 넓게 피한다 */
const MAIN_PATH_GID = 3, OUTSIDE_GID = 6, ICE_GID = 5;
const MAIN_PATH_NEAR = 3, EDGE_NEAR = 6, LAKE_NEAR = 5, PLAY_MARGIN = 4;
const SNOW_PLAY_LANDMARK = "snow-meadow", SNOW_PLAY_RADIUS = { x: 26, y: 16 }; // shared snowplay.ts 와 같게
/** 아무리 넉넉해도 이보다 작게는 줄이지 않는다 */
const MIN_SCALE = 0.55;
const FIT = (JSON.parse(readFileSync("assets/models/pet-house-winter-fit.json", "utf8")) as { minScale: Record<string, Record<string, number | null>> }).minScale;
const SMALL_DOGS = ["shiba", "corgi", "golden-puppy", "bichon", "dachshund"]; // shared petHouses.ts 와 같게
/** 길·광장·무대 ground 칸 (world.js G.path·plaza·stage) · 이 칸 수 안의 길을 본다 · 사는 곳에서 집 가운데까지 칸 */
const PATH_GIDS = [3, 4, 16], PATH_NEAR = 9, NEAR = [3, 9] as const;
/** 둘레에 두는 거리 (칸): 집 칸 둘레 CLEAR_RING 칸은 비어 있고, TREE_RING 칸 안에는 나무가 없다 (가지가 집을 가리지 않게).
 *  트럭·썰매 대여소·탁자·가로등과는 이만큼 떨어진다 (문 앞을 막거나 문이 가게를 보지 않게) */
const CLEAR_RING = 1, TREE_GID = 7;
/** 숲속이라 나무 2칸 조건으로 자리가 없으면 1칸, 그래도 없으면 둘레 1칸에 나무만 허용(-1)해서 한 번 더 찾는다 */
const TREE_RINGS = [2, 1, -1];
const KEEP_AWAY = { truck: 4, rental: 7, table: 3, lamp: 2.5 };
/** 문이 바라보는 쪽 이 칸 수 안에 트럭·썰매 대여소가 있으면 안 된다 (문이 가게 벽을 보지 않게) */
const DOOR_VIEW = 8;
let TREE_RING = TREE_RINGS[0]!;
/** 통나무 위층은 올라가는 점프 길이 검증되지 않아(카탈로그 entryToStagingVerified null) 아직 쓰지 않는다 */
const SKIP_ROOMS = new Set(["05-log-house:upper"]);

type Front = "down" | "up" | "left" | "right";
type V3 = [number, number, number];
const YAW: Record<Front, number> = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const v = (a: number[]) => a.map(r4) as V3;

interface CatalogProfile { id: string; sleepAnchor: V3; sleepYaw: number; sleepRootOffset: V3; envelope: { walking: V3; sleeping: V3 } }
interface CatalogRoom { id: string; species: string[]; anchors: Record<string, V3>; floorY: number; profiles: CatalogProfile[]; measuredClearance: { width: number; height: number; depth: number } }
interface CatalogModel { id: string; label: string; asset: string; bounds: { min: V3; max: V3 }; rooms: CatalogRoom[] }
const catalog = JSON.parse(readFileSync(CATALOG, "utf8")) as { models: CatalogModel[] };

/** 이 크기의 동물이 들어가려면 필요한 배율 (fit-pet-house-scale.mjs 측정값, 통나무 위층처럼 잰 적 없는 방은 원래 크기) */
function needScale(model: string, room: CatalogRoom, size: string): number {
  if (!room.profiles.some((q) => q.id === size)) return Infinity;
  if (room.id !== "main") return 1;
  return FIT[model]?.[size] ?? Infinity;
}
const sizeOf = (kind: string, coat: string) => (kind === "cat" ? "cat" : SMALL_DOGS.includes(coat) ? "small-dog" : "dog");
/** 집 배율과 들어갈 수 있는 크기: 고양이 + 곁의 동물 크기가 들어가는 가장 작은 배율 */
function fitScale(m: CatalogModel, sizes: string[]): number {
  const main = m.rooms.find((r) => r.id === "main")!;
  return Math.min(1, Math.max(MIN_SCALE, ...sizes.map((z) => needScale(m.id, main, z))));
}
function writeModels(scales: Record<string, number>): void {
  const models: Record<string, unknown> = {};
  for (const m of catalog.models) {
    const k = scales[m.id] ?? 1, sc = (p: number[]) => v(p.map((n) => n * k));
    const rooms = m.rooms.filter((r) => !SKIP_ROOMS.has(`${m.id}:${r.id}`)).map((r) => {
      const sleep: Record<string, { at: V3; yaw: number }> = {};
      // 수면 자리 = 줄인 anchor + 동물 원점 오프셋 (오프셋은 동물 크기라 줄이지 않는다)
      for (const p of r.profiles) if (needScale(m.id, r, p.id) <= k + 1e-6) sleep[p.id] = { at: v(p.sleepAnchor.map((n, i) => n * k + p.sleepRootOffset[i]!)), yaw: r4(p.sleepYaw) };
      const a = r.anchors;
      // 들어가는 길: 문 앞 → 데크(뛰어오름) → 문턱 → (staging) → 수면 자리 근처
      const path = [a.approach, a.deck, a.entry, a.staging].filter(Boolean).map((p) => sc(p!));
      return { id: r.id, sizes: Object.keys(sleep), floorY: r4(r.floorY * k), path, sleep };
    });
    models[m.id] = { label: m.label, asset: m.asset, scale: r4(k), min: sc(m.bounds.min), max: sc(m.bounds.max), rooms };
  }
  writeFileSync(SHARED_OUT, `// scripts/add-pet-houses.ts 가 ${CATALOG} 에서 뽑아 만든 파일 (손으로 고치지 말 것). 길이는 이미 scale 을 곱한 값
import type { PetHouseModel } from "./petHouses";

export const PET_HOUSE_MODELS: Readonly<Record<string, PetHouseModel>> = ${JSON.stringify(models, null, 2)};
`);
}

// ---- 2. 지도 ----
interface Obj { id?: number; name: string; type?: string; x: number; y: number; width?: number; height?: number; point?: boolean; properties?: { name: string; type: string; value: unknown }[] }
interface Layer { name: string; type: string; data?: number[]; objects?: Obj[]; [k: string]: unknown }
const map = JSON.parse(readFileSync(MAP_FILE, "utf8")) as { width: number; height: number; tilewidth: number; layers: Layer[]; nextobjectid?: number; nextlayerid?: number };
const W = map.width, H = map.height, T = map.tilewidth;
const layer = (n: string) => map.layers.find((l) => l.name === n);
const obst = layer("obstacles")!.data!, ground = layer("ground")!.data!;
const animals = layer("animals")!.objects!;

function footprint(modelId: string, cx: number, cy: number, front: Front, k = 1): number[] {
  const m = catalog.models.find((q) => q.id === modelId)!, a = YAW[front], s = 0.15;
  const pts: [number, number][] = [];
  for (const x of [m.bounds.min[0] * k + s, m.bounds.max[0] * k - s]) for (const z of [m.bounds.min[2] * k + s, m.bounds.max[2] * k - s])
    pts.push([cx + x * Math.cos(a) + z * Math.sin(a), cy - x * Math.sin(a) + z * Math.cos(a)]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), out: number[] = [];
  for (let r = Math.floor(Math.min(...ys)); r < Math.ceil(Math.max(...ys)); r++)
    for (let c = Math.floor(Math.min(...xs)); c < Math.ceil(Math.max(...xs)); c++) out.push(r * W + c);
  return out;
}

// 이전에 놓은 집 칸을 비운다
let houses = layer(LAYER);
for (const o of houses?.objects ?? []) {
  const prop = (k: string) => o.properties?.find((p) => p.name === k)?.value as string;
  const k = Number(o.properties?.find((p) => p.name === "scale")?.value ?? 1);
  for (const i of footprint(prop("model"), o.x / T, o.y / T, prop("front") as Front, k)) if (obst[i] === WALL) obst[i] = 0;
}
if (!houses) {
  houses = { id: map.nextlayerid ?? 99, name: LAYER, type: "objectgroup", objects: [], opacity: 1, visible: true, x: 0, y: 0, draworder: "topdown" };
  map.nextlayerid = (map.nextlayerid ?? 99) + 1;
  map.layers.push(houses);
}
houses.objects = [];
const errors: string[] = [];
const center = layer("landmarks")!.objects!.find((o) => o.name === "central-garden")!;
const seats = layer("seats")!.objects!;
const blocked = (i: number) => !!obst[i];
function reach(from: number): Set<number> {
  const seen = new Set([from]), q = [from];
  while (q.length) {
    const i = q.pop()!, c = i % W, r = Math.floor(i / W);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nc = c + dc, nr = r + dr, n = nr * W + nc;
      if (nc < 0 || nr < 0 || nc >= W || nr >= H || seen.has(n) || blocked(n)) continue;
      seen.add(n); q.push(n);
    }
  }
  return seen;
}
/** 문이 볼 쪽: 가장 가까운 길 칸 (없으면 공원 가운데) 쪽의 큰 축 */
function frontOf(cx: number, cy: number): { front: Front; road: boolean } {
  let best: [number, number] | undefined, bd = Infinity;
  for (let r = Math.floor(cy - PATH_NEAR); r <= cy + PATH_NEAR; r++) for (let c = Math.floor(cx - PATH_NEAR); c <= cx + PATH_NEAR; c++) {
    if (c < 0 || r < 0 || c >= W || r >= H || !PATH_GIDS.includes(ground[r * W + c]!) || obst[r * W + c]) continue;
    const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy);
    if (d <= PATH_NEAR && d < bd) { bd = d; best = [c + 0.5 - cx, r + 0.5 - cy]; }
  }
  const [dx, dy] = best ?? [center.x / T - cx, center.y / T - cy];
  return { front: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up", road: !!best };
}
const local = (cx: number, cy: number, front: Front, x: number, z: number) => { const a = YAW[front]; return [cx + x * Math.cos(a) + z * Math.sin(a), cy - x * Math.sin(a) + z * Math.cos(a)] as const; };
const taken = new Set<number>();
// 피할 것들 [x, y, 반너비, 반높이, 떨어질 칸]
const avoid: [number, number, number, number, number][] = [
  ...(layer("trucks")?.objects ?? []).map((o) => [(o.x + (o.width ?? 0) / 2) / T, (o.y + (o.height ?? 0) / 2) / T, (o.width ?? 0) / 2 / T, (o.height ?? 0) / 2 / T, KEEP_AWAY.truck] as [number, number, number, number, number]),
  ...(layer("tables")?.objects ?? []).map((o) => [(o.x + (o.width ?? 0) / 2) / T, (o.y + (o.height ?? 0) / 2) / T, (o.width ?? 0) / 2 / T, (o.height ?? 0) / 2 / T, KEEP_AWAY.table] as [number, number, number, number, number]),
  ...(layer("landmarks")?.objects ?? []).filter((o) => o.type === "sled-rental").map((o) => [o.x / T, o.y / T, 0, 0, KEEP_AWAY.rental] as [number, number, number, number, number]),
  ...(((map as { editor3d?: { lamps?: { x: number; y: number }[] } }).editor3d?.lamps) ?? []).map((o) => [o.x / T, o.y / T, 0, 0, KEEP_AWAY.lamp] as [number, number, number, number, number]),
];
const play = layer("landmarks")!.objects!.find((o) => o.name === SNOW_PLAY_LANDMARK);
/** 메인 길가 · 공원 끝 · 호수 근처인지 (집 칸에서 칸 수), 눈놀이마당 밖인지 */
function zoneOf(tiles: number[]): string | undefined {
  const near = (gid: number, n: number) => tiles.some((t) => {
    const c = t % W, r = Math.floor(t / W);
    for (let dr = -n; dr <= n; dr++) for (let dc = -n; dc <= n; dc++) {
      const nc = c + dc, nr = r + dr;
      if (nc >= 0 && nr >= 0 && nc < W && nr < H && ground[nr * W + nc] === gid) return true;
    }
    return false;
  });
  if (play && tiles.some((t) => (((t % W) + 0.5 - play.x / T) / (SNOW_PLAY_RADIUS.x + PLAY_MARGIN)) ** 2 + ((Math.floor(t / W) + 0.5 - play.y / T) / (SNOW_PLAY_RADIUS.y + PLAY_MARGIN)) ** 2 < 1)) return undefined;
  return near(ICE_GID, LAKE_NEAR) ? "호수 근처" : near(MAIN_PATH_GID, MAIN_PATH_NEAR) ? "메인 길가" : near(OUTSIDE_GID, EDGE_NEAR) ? "공원 끝" : undefined;
}
function ringOk(tiles: number[]): boolean {
  const set = new Set(tiles);
  for (const t of tiles) {
    const c = t % W, r = Math.floor(t / W);
    const reach = Math.max(TREE_RING, CLEAR_RING);
    for (let dr = -reach; dr <= reach; dr++) for (let dc = -reach; dc <= reach; dc++) {
      const nc = c + dc, nr = r + dr, n = nr * W + nc;
      if (nc < 0 || nr < 0 || nc >= W || nr >= H) return false;
      if (set.has(n)) continue;
      if (obst[n] === TREE_GID && Math.max(Math.abs(dr), Math.abs(dc)) <= TREE_RING) return false;
      if (Math.abs(dr) <= CLEAR_RING && Math.abs(dc) <= CLEAR_RING && ((obst[n] && !(TREE_RING < 0 && obst[n] === TREE_GID)) || taken.has(n))) return false;
    }
    for (const [x, y, hw, hh, gap] of avoid) if (Math.max(0, Math.abs(c + 0.5 - x) - hw) ** 2 + Math.max(0, Math.abs(r + 0.5 - y) - hh) ** 2 < gap * gap) return false;
  }
  return true;
}
const scales: Record<string, number> = {}, usedAnimals = new Set<string>();
for (const [id, model, candidates] of PLACEMENTS) {
  let placed = false;
  for (const near of candidates) {
  if (placed || usedAnimals.has(near)) continue;
  const animal = animals.find((o) => o.name === near);
  if (!animal) { errors.push(`${id}: 동물 ${near} 이 지도에 없음`); continue; }
  const coat = String(animal.properties?.find((q) => q.name === "coat")?.value ?? ""), kind = String(animal.properties?.find((q) => q.name === "kind")?.value ?? "cat");
  const k = fitScale(catalog.models.find((q) => q.id === model)!, ["cat", sizeOf(kind, coat)]);
  const roam = Number(animal.properties?.find((q) => q.name === "roam")?.value ?? 8);
  const hx = animal.x / T, hy = animal.y / T, home = Math.floor(hy) * W + Math.floor(hx), m = catalog.models.find((q) => q.id === model)!;
  const rooms = m.rooms.filter((r) => !SKIP_ROOMS.has(`${model}:${r.id}`));
  let pick: { cx: number; cy: number; front: Front; road: boolean; tiles: number[]; score: number; zone: string } | undefined;
  for (const ring of TREE_RINGS) { if (pick) break; TREE_RING = ring;
  for (let j = -18; j <= 18; j++) for (let i = -18; i <= 18; i++) {
    const cx = Math.floor(hx) + i / 2, cy = Math.floor(hy) + j / 2, d = Math.hypot(cx - hx, cy - hy);
    if (d < NEAR[0] || d > NEAR[1]) continue;
    const { front, road } = frontOf(cx, cy), tiles = footprint(model, cx, cy, front, k);
    if (tiles.some((t) => blocked(t) || !SNOW.includes(ground[t]!) || taken.has(t)) || !ringOk(tiles)) continue;
    const zone = zoneOf(tiles);
    if (!zone) continue;
    // 다른 동물이 사는 곳·벤치와 두 칸 넘게 떨어지게
    const tooClose = (x: number, y: number, gap: number) => tiles.some((t) => Math.abs(t % W + 0.5 - x) < gap && Math.abs(Math.floor(t / W) + 0.5 - y) < gap);
    if (animals.some((o) => tooClose(o.x / T, o.y / T, 2.5)) || seats.some((o) => tooClose((o.x + (o.width ?? 0) / 2) / T, (o.y + (o.height ?? 0) / 2) / T, 2))) continue;
    // 문 앞과 그 앞 두 칸 (문 축을 따라 똑바로 들어가고 나온다)
    let ok = true, score = 0;
    for (const room of rooms) {
      const [x, , z] = room.anchors.approach!.map((n) => n * k);
      for (const ahead of [0, 0.9, 1.8]) {
        const [px, py] = local(cx, cy, front, x, z + ahead), t = Math.floor(py) * W + Math.floor(px);
        if (px < 0 || py < 0 || px >= W || py >= H || blocked(t) || tiles.includes(t) || taken.has(t)) ok = false;
      }
      const [ax, ay] = local(cx, cy, front, x, z), [fx, fy] = local(cx, cy, front, x, z + 0.9);
      // 그 동물이 돌아다니는 범위 안이어야 서버가 이 방을 고른다 (systems/petHouses.ts: roamPx × 0.9, 조금 넉넉히 0.8)
      if (Math.hypot(fx - hx, fy - hy) > roam * 0.8) ok = false;
      score += Math.abs(Math.hypot(ax - hx, ay - hy) - 3.5);
    }
    // 문 앞으로 DOOR_VIEW 칸 안에 트럭·썰매 대여소가 없어야 한다
    for (const room of rooms) for (let q = 0; q <= DOOR_VIEW && ok; q += 0.5) {
      const [x, , z] = room.anchors.approach!.map((n) => n * k), [px, py] = local(cx, cy, front, x!, z! + q);
      for (const [ox, oy, hw, hh, gap] of avoid) if (gap >= KEEP_AWAY.truck && Math.abs(px - ox) < hw + 1.5 && Math.abs(py - oy) < hh + 1.5) ok = false;
    }
    if (!ok) continue;
    score += road ? 0 : 1.5; // 길 쪽을 보는 자리를 조금 더 좋아한다
    if (pick && pick.score <= score) continue;
    // 막은 뒤에도 사는 곳에서 문 앞까지 갈 수 있나
    for (const t of tiles) obst[t] = WALL;
    const can = reach(home), fine = rooms.every((room) => { const [x, , z] = room.anchors.approach!.map((n) => n * k) as V3; const [px, py] = local(cx, cy, front, x, z + 0.9); return can.has(Math.floor(py) * W + Math.floor(px)); });
    for (const t of tiles) obst[t] = 0;
    if (fine) pick = { cx, cy, front, road, tiles, score, zone };
  }
  }
  if (!pick) { console.log(`  (${id}: ${near} 근처에는 자리가 없어 다음 후보)`); continue; }
  placed = true; usedAnimals.add(near); scales[model] = k;
  for (const t of pick.tiles) { obst[t] = WALL; taken.add(t); }
  // 다른 집 문 앞을 막지 않게 둘레 한 칸도 예약
  for (const t of pick.tiles) for (const dt of [-1, 1, -W, W]) taken.add(t + dt);
  houses.objects.push({
    id: (map.nextobjectid = (map.nextobjectid ?? 1000) + 1), name: id, type: "pet-house", x: pick.cx * T, y: pick.cy * T, point: true,
    properties: [
      { name: "model", type: "string", value: model },
      { name: "front", type: "string", value: pick.front },
      { name: "near", type: "string", value: near },
      { name: "scale", type: "float", value: r4(k) },
    ],
  });
  const mm = catalog.models.find((q) => q.id === model)!;
  console.log(`${id.padEnd(15)} ${near.padEnd(22)} ${pick.zone} · 크기 ×${k.toFixed(2)} (너비 ${((mm.bounds.max[0] - mm.bounds.min[0]) * k).toFixed(1)}m) · 가운데 (${pick.cx}, ${pick.cy}) 문 ${pick.front.padEnd(5)} ${pick.road ? "길 쪽" : "공원 가운데 쪽"} · ${TREE_RING < 0 ? "숲속 (바로 옆에 나무)" : `둘레 ${TREE_RING}칸 나무 없음`}`);
  }
  if (!placed) errors.push(`${id}: 후보 동물(${candidates.join(", ")}) 근처 어디에도 놓을 자리가 없음`);
}
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
writeModels(scales);
writeFileSync(MAP_FILE, JSON.stringify(map) + "\n");
console.log(`동물 쉼터 ${PLACEMENTS.length}채를 놓았습니다 → ${MAP_FILE} "${LAYER}", ${SHARED_OUT}`);
