/**
 * 공원 길 정돈안(scripts/lib/park-paths-plan.ts)을 assets/maps/park.json 에 한 번 적용한다.
 *
 * 1. 간식 가게(trucks)를 새 자리로 옮기고 충돌 칸(10)을 옮긴다
 * 2. 길 선을 칸으로 옮긴다: 길 칸은 바닥 3(광장은 4) + editor3d.groundStyles 재질.
 *    얼음·공원 밖·목교·무대 바닥, 원형 무대 구역, 입구 문 안쪽은 건드리지 않는다. 길 위 나무·바위는 뺀다
 * 3. 새 길이 아닌 옛 길·광장 칸은 눈밭으로 되돌린다 (원형 무대 · 입구 · 놀이마당 문 · 벤치·식탁 둘레는 그대로)
 * 4. 대로 양옆 가로수(느티나무), 피톤치드 숲길 양옆 삼나무(가문비·설송)와 숲길 벤치를 놓는다
 * 5. 나무로 막힌 빈 땅이 생기지 않게 정리한다
 * 길에 걸리는 벤치·식탁은 MOVE_SEATS 로 옮긴다. 이전 지도는 assets/maps/.backup/ 에 남는다. 다음에 pnpm place:lamps 로 가로등을 다시 세운다.
 *
 *   tsx scripts/apply-park-paths.ts --dry   # 무엇이 바뀌고 무엇이 걸리는지 보기만
 *   tsx scripts/apply-park-paths.ts
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { PATHS, PLAZAS, DECKS, SHOPS, inStage, sampleLine, nearest, type PathKind } from "./lib/park-paths-plan";

const FILE = "assets/maps/park.json", DRY = process.argv.includes("--dry");
const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, tree: 7, fence: 8, rock: 9, wall: 10, benchDown: 11, benchUp: 12, benchLeft: 13, garden: 14, bridge: 15, stage: 16 };
const BENCH_TILE: Record<string, number> = { down: G.benchDown, up: G.benchUp, left: G.benchLeft, right: G.benchLeft };
/** 길에 걸리는 벤치·식탁의 새 자리 (칸, 왼쪽 위). 방향을 바꾸면 facing 도 */
const MOVE_SEATS: Record<string, { x: number; y: number; facing?: string }> = {};
/** 숲 나무 밀도: 숲길에서 NEAR 칸 안 / 그 밖 FAR 칸까지 */
const FOREST = { near: 4.5, far: 9, densityNear: 0.42, densityFar: 0.22 };
const STYLE: Record<PathKind | "plaza", string> = { drive: "asphalt", mall: "stone-light", walk: "hex-paver", dirt: "dirt-packed", forest: "scoria", plaza: "stone-light" };

type Obj = { id: number; name: string; type: string; x: number; y: number; width: number; height: number; rotation?: number; visible?: boolean; properties?: { name: string; type?: string; value: unknown }[] };
const map = JSON.parse(readFileSync(FILE, "utf8"));
const W: number = map.width, H: number = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const e3 = map.editor3d as { trees: Record<string, string>; treeScales?: Record<string, number>; groundStyles?: Record<string, string>; lamps: { name?: string; x: number; y: number }[] };
const gs = (e3.groundStyles ||= {}), scales = (e3.treeScales ||= {});
if (Object.values(gs).includes("scoria")) { console.error("이미 적용된 지도예요 (숲길 재질이 있음). 되돌리려면 assets/maps/.backup/ 의 이전 파일을 쓰세요"); process.exit(1); }
const hash = (x: number, y: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const prop = (o: Obj, k: string) => o.properties?.find((p) => p.name === k)?.value;
const rectOf = (o: Obj) => ({ l: Math.round(o.x / 32), t: Math.round(o.y / 32), w: Math.round(o.width / 32), h: Math.round(o.height / 32) });
const inRect = (r: { l: number; t: number; w: number; h: number }, x: number, y: number, m = 0) => x >= r.l - m && x < r.l + r.w + m && y >= r.t - m && y < r.t + r.h + m;
const removeTree = (i: number) => { obst[i] = 0; delete e3.trees[i]; delete scales[i]; };
const report: string[] = [], warn: string[] = [];

// ── 1. 간식 가게
const trucks: Obj[] = layer("trucks").objects;
for (const o of trucks) {
  const next = SHOPS[o.name]; if (!next) continue;
  const old = rectOf(o);
  for (let y = old.t; y < old.t + old.h; y++) for (let x = old.l; x < old.l + old.w; x++) if (obst[y * W + x] === G.wall) { obst[y * W + x] = 0; if (ground[y * W + x] === G.outside) ground[y * W + x] = G.snow; }
  const side = next.facing === "left" || next.facing === "right", long = Math.max(o.width, o.height), short = Math.min(o.width, o.height);
  [o.width, o.height] = side ? [short, long] : [long, short];
  o.x = next.x * 32; o.y = next.y * 32;
  o.properties = (o.properties || []).filter((p) => p.name !== "facing");
  if (next.facing !== "down") o.properties.push({ name: "facing", type: "string", value: next.facing });
  if (!o.properties.length) delete o.properties;
  const r = rectOf(o);
  for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) {
    const i = y * W + x;
    if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i);
    if (obst[i] && obst[i] !== G.wall) warn.push(`가게 ${o.name}: (${x},${y}) 에 장애물 ${obst[i]}`);
    obst[i] = G.wall;
  }
  if (old.l !== r.l || old.t !== r.t) report.push(`가게 ${o.name}: (${old.l},${old.t}) → (${r.l},${r.t}) ${next.facing}`);
}
const truckRects = trucks.map(rectOf);

// ── 2. 길 칸 정하기
const lines = PATHS.map((l) => ({ ...l, s: sampleLine(l) }));
const PRIORITY: PathKind[] = ["mall", "drive", "walk", "dirt", "forest"];
const kindAt = new Map<number, { kind: PathKind | "plaza"; style: string }>();
const protectedTile = (x: number, y: number) => {
  const t = ground[y * W + x]!;
  return [G.ice, G.outside, G.bridge, G.stage].includes(t) || inStage(x + 0.5, y + 0.5) || y >= 156 || x < 1 || y < 1 || x >= W - 1 || y >= H - 1;
};
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (protectedTile(x, y)) continue;
  const cx = x + 0.5, cy = y + 0.5;
  if (PLAZAS.some((p) => Math.hypot(cx - p.center[0], cy - p.center[1]) <= p.r)) { kindAt.set(y * W + x, { kind: "plaza", style: STYLE.plaza }); continue; }
  for (const kind of PRIORITY) {
    let hit: { t: number; main?: boolean } | null = null;
    for (const l of lines) if (l.kind === kind) { const n = nearest(l.s, cx, cy); if (n.d <= l.w / 2) { hit = { t: n.t, main: l.main }; break; } }
    if (!hit) continue;
    const deck = kind === "forest" && hit.main && DECKS.some(([a, b]) => hit!.t >= a && hit!.t <= b);
    kindAt.set(y * W + x, { kind, style: deck ? "deck-wood" : STYLE[kind] });
    break;
  }
}
// 순환로 가운데 점선: 가운데 선이 지나는 칸을 8방향으로 이어지게 솎는다 (꺾인 모서리 칸 빼기)
{
  const drive = lines.find((l) => l.kind === "drive")!, chain: number[] = [];
  for (const p of drive.s.pts) { const i = Math.floor(p.y) * W + Math.floor(p.x); if (chain[chain.length - 1] !== i) chain.push(i); }
  const adj8 = (a: number, b: number) => Math.abs((a % W) - (b % W)) <= 1 && Math.abs(Math.floor(a / W) - Math.floor(b / W)) <= 1;
  for (let k = 1; k < chain.length - 1; k++) if (adj8(chain[k - 1]!, chain[k + 1]!)) { chain.splice(k, 1); k--; }
  for (const i of chain) if (kindAt.get(i)?.kind === "drive") kindAt.get(i)!.style = "asphalt-line";
}

// 길에 걸리는 장애물
const seats: Obj[] = layer("seats").objects, tables: Obj[] = layer("tables").objects;
for (const o of seats) { const to = MOVE_SEATS[o.name]; if (!to) continue; const r = rectOf(o), from = `(${r.l},${r.t})`, id = BENCH_TILE[String(prop(o, "facing"))]!; for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) if (obst[y * W + x] === id) obst[y * W + x] = 0;
  if (to.facing && to.facing !== prop(o, "facing")) { const swap = (to.facing === "left" || to.facing === "right") !== (prop(o, "facing") === "left" || prop(o, "facing") === "right"); if (swap) [o.width, o.height] = [o.height, o.width]; o.properties!.find((p) => p.name === "facing")!.value = to.facing; }
  o.x = to.x * 32; o.y = to.y * 32; const n = rectOf(o), nid = BENCH_TILE[String(prop(o, "facing"))]!;
  for (let y = n.t; y < n.t + n.h; y++) for (let x = n.l; x < n.l + n.w; x++) { const i = y * W + x; if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i); if (obst[i]) warn.push(`벤치 ${o.name} 새 자리 (${x},${y}) 에 장애물 ${obst[i]}`); obst[i] = nid; }
  report.push(`벤치 ${o.name}: ${from} → (${to.x},${to.y})`);
}
// 길에 걸리는 혼자 놓인 벤치(2칸)는 가까운 길가 빈 자리로 옮긴다. 원래 방향을 먼저, 앞(서는 칸)이 길에 닿는 자리를 좋게 본다
const hitsPath = (r: { l: number; t: number; w: number; h: number }) => { for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) if (kindAt.has(y * W + x)) return true; return false; };
const DIRS: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
for (const o of seats) {
  const r0 = rectOf(o), f0 = String(prop(o, "facing"));
  if (prop(o, "kind") !== "bench" || r0.w * r0.h !== 2 || !hitsPath(r0)) continue;
  for (let y = r0.t; y < r0.t + r0.h; y++) for (let x = r0.l; x < r0.l + r0.w; x++) if (obst[y * W + x] === BENCH_TILE[f0]) obst[y * W + x] = 0;
  let best: { l: number; t: number; f: string; score: number } | null = null;
  for (const f of ["up", "down", "left", "right"]) for (let t = r0.t - 7; t <= r0.t + 7; t++) for (let l = r0.l - 7; l <= r0.l + 7; l++) {
    const side = f === "left" || f === "right", r = { l, t, w: side ? 1 : 2, h: side ? 2 : 1 }, [fx, fy] = DIRS[f]!;
    let ok = true, frontPath = 0;
    for (let y = r.t; y < r.t + r.h && ok; y++) for (let x = r.l; x < r.l + r.w && ok; x++) {
      const i = y * W + x, fi = (y + fy) * W + x + fx;
      if (obst[i] && obst[i] !== G.tree && obst[i] !== G.rock || kindAt.has(i) || ![G.snow, G.snow2, G.path, G.plaza].includes(ground[i]!) || inStage(x + 0.5, y + 0.5, 1)) ok = false;
      else if (obst[fi] || [G.ice, G.outside].includes(ground[fi]!)) ok = false;
      else if (kindAt.has(fi)) frontPath++;
      if ([...seats, ...tables].some((q) => q !== o && inRect(rectOf(q), x, y, 1)) || trucks.some((q) => inRect(rectOf(q), x, y, 2))) ok = false;
    }
    if (!ok) continue;
    const score = Math.hypot(l - r0.l, t - r0.t) + (f === f0 ? 0 : 3) - frontPath * 2.5;
    if (!best || score < best.score) best = { l, t, f, score };
  }
  if (!best) { warn.push(`벤치 ${o.name} (${r0.l},${r0.t}) 를 옮길 자리가 없음`); for (let y = r0.t; y < r0.t + r0.h; y++) for (let x = r0.l; x < r0.l + r0.w; x++) obst[y * W + x] = BENCH_TILE[f0]!; continue; }
  const side = best.f === "left" || best.f === "right";
  o.x = best.l * 32; o.y = best.t * 32; o.width = (side ? 1 : 2) * 32; o.height = (side ? 2 : 1) * 32;
  o.properties!.find((p) => p.name === "facing")!.value = best.f;
  const r = rectOf(o); for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) { const i = y * W + x; if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i); obst[i] = BENCH_TILE[best.f]!; }
  report.push(`벤치 ${o.name}: (${r0.l},${r0.t}) ${f0} → (${r.l},${r.t}) ${best.f}`);
}
const restRects = [...seats, ...tables].map((o) => ({ o, r: rectOf(o) }));
for (const { o, r } of restRects) for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) if (kindAt.has(y * W + x)) { warn.push(`${o.type === "seat" ? "벤치" : "식탁"} ${o.name} (${r.l},${r.t}) 가 ${kindAt.get(y * W + x)!.kind} 길에 걸림`); break; }
// 랜드마크: 중앙 정원은 트리가 서 있는 자리라 광장 남쪽 가장자리로, 숲길 표지는 숲길 위로
const setLandmark = (name: string, x: number, y: number, moveCenter = false) => { const o = (layer("landmarks").objects as Obj[]).find((q) => q.name === name)!; for (const [k, v] of [["accessX", x], ["accessY", y]] as const) o.properties!.find((p) => p.name === k)!.value = v * 32; if (moveCenter) { o.x = x * 32; o.y = y * 32; } report.push(`랜드마크 ${name}: 들어가는 자리 (${x},${y})`); };
setLandmark("central-garden", 64.5, 106.5);
{ const forestMain = lines.find((l) => l.kind === "forest" && l.main)!, p = forestMain.s.pts.find((q) => q.len >= forestMain.s.len * 0.27)!; setLandmark("forest-walk", Math.floor(p.x) + 0.5, Math.floor(p.y) + 0.5, true); }
let removed = 0; const keptObstacle: Record<string, number> = {};
for (const [i, k] of kindAt) {
  const o = obst[i]!;
  if (o === G.tree || o === G.rock) { removeTree(i); removed++; }
  else if (o) { keptObstacle[`${o}`] = (keptObstacle[`${o}`] || 0) + 1; kindAt.delete(i); void k; }
}
const lamps = e3.lamps.filter((l) => !l.name?.startsWith("street-lamp-"));
for (const l of lamps) { const i = Math.floor(l.y / 32) * W + Math.floor(l.x / 32); if (kindAt.has(i)) warn.push(`가로등 (${l.x / 32},${l.y / 32}) 이 ${kindAt.get(i)!.kind} 길 위`); }
const landmarks: Obj[] = layer("landmarks").objects, animals: Obj[] = layer("animals").objects, spawns: Obj[] = layer("spawns").objects;
const keepClear: [number, number][] = [
  ...landmarks.map((o) => [Number(prop(o, "accessX")) / 32, Number(prop(o, "accessY")) / 32] as [number, number]),
  ...animals.map((o) => [o.x / 32, o.y / 32] as [number, number]), ...spawns.map((o) => [o.x / 32, o.y / 32] as [number, number]),
  ...e3.lamps.filter((l) => !l.name?.startsWith("street-lamp-")).map((l) => [l.x / 32 + 0.5, l.y / 32 + 0.5] as [number, number]),
];

// ── 3. 옛 길·광장 → 눈밭 (지켜야 할 곳 빼고)
const keepOld = (x: number, y: number) => inStage(x + 0.5, y + 0.5) || y >= 150 && x >= 50 && x <= 86 || x >= 85 && y <= 44 ||
  restRects.some(({ r }) => inRect(r, x, y, 1)) || truckRects.some((r) => inRect(r, x, y, 1));
let restored = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, k = kindAt.get(i);
  if (k) { ground[i] = k.kind === "plaza" ? G.plaza : G.path; gs[i] = k.style; continue; }
  if ((ground[i] === G.path || ground[i] === G.plaza) && !keepOld(x, y)) { ground[i] = hash(x, y) < 0.3 ? G.snow2 : G.snow; delete gs[i]; restored++; }
}

// ── 4. 가로수 · 숲길 벤치 · 삼나무
const free = (x: number, y: number, m = 1) => {
  const i = y * W + x;
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || obst[i] || kindAt.has(i) || ![G.snow, G.snow2, G.path, G.plaza].includes(ground[i]!) || (ground[i] !== G.snow && ground[i] !== G.snow2 && gs[i])) return false;
  if (inStage(x + 0.5, y + 0.5, 1) || truckRects.some((r) => inRect(r, x, y, 2)) || restRects.some(({ r }) => inRect(r, x, y, m))) return false;
  return !keepClear.some(([px, py]) => Math.abs(px - (x + 0.5)) < 1.6 && Math.abs(py - (y + 0.5)) < 1.6);
};
const planted = new Set<number>();
const plant = (x: number, y: number, kind: string, scale: number) => { const i = y * W + x; obst[i] = G.tree; e3.trees[i] = kind; scales[i] = Math.round(scale * 100) / 100; planted.add(i); };
let avenue = 0;
for (const l of lines.filter((v) => v.trees)) {
  for (let d = 1.5; d < l.s.len - 0.5; d += 3.4) {
    const p = l.s.pts.find((q) => q.len >= d)!, off = l.w / 2 + 1.1;
    for (const sg of [-1, 1]) {
      const x = Math.floor(p.x - p.dy * off * sg), y = Math.floor(p.y + p.dx * off * sg);
      if (PLAZAS.some((q) => Math.hypot(x + 0.5 - q.center[0], y + 0.5 - q.center[1]) < q.r + 1)) continue;
      if (free(x, y)) { plant(x, y, "bare1", 1 + hash(x, y) * 0.2); avenue++; }
    }
  }
}
// 숲길 벤치: 11칸마다 번갈아 한쪽, 데크 쉼터는 양쪽. 벤치는 길을 본다
const main = lines.find((l) => l.kind === "forest" && l.main)!;
const benches: Obj[] = []; let nextId: number = Math.max(map.nextobjectid || 1, ...map.layers.flatMap((l: { objects?: Obj[] }) => (l.objects || []).map((o) => (o.id || 0) + 1)));
let side = 1;
for (let d = 6; d < main.s.len - 4; d += 11) {
  const p = main.s.pts.find((q) => q.len >= d)!, t = d / main.s.len, onDeck = DECKS.some(([a, b]) => t > a && t < b);
  for (const sg of onDeck ? [1, -1] : [side]) {
    const nx = -p.dy * sg, ny = p.dx * sg, horiz = Math.abs(p.dx) >= Math.abs(p.dy);
    const facing = horiz ? (ny > 0 ? "up" : "down") : (nx > 0 ? "left" : "right");
    for (const extra of [0, 1, 2]) {
      const off = main.w / 2 + 0.9 + extra, bx = p.x + nx * off, by = p.y + ny * off;
      const r = horiz ? { l: Math.round(bx - 1), t: Math.floor(by), w: 2, h: 1 } : { l: Math.floor(bx), t: Math.round(by - 1), w: 1, h: 2 };
      const tiles: [number, number][] = []; for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) tiles.push([x, y]);
      const front = tiles.map(([x, y]) => facing === "up" ? [x, y - 1] : facing === "down" ? [x, y + 1] : facing === "left" ? [x - 1, y] : [x + 1, y]);
      const frontOk = front.every(([x, y]) => !obst[y! * W + x!] && ![G.ice, G.outside].includes(ground[y! * W + x!]!));
      if (!tiles.every(([x, y]) => free(x, y, 1)) || !frontOk || benches.some((b) => inRect(rectOf(b), r.l, r.t, 2))) continue;
      const o: Obj = { id: nextId++, name: `bench-forest-path-${benches.length + 1}`, type: "seat", x: r.l * 32, y: r.t * 32, width: r.w * 32, height: r.h * 32, rotation: 0, visible: true, properties: [{ name: "kind", type: "string", value: "bench" }, { name: "slots", type: "int", value: 2 }, { name: "facing", type: "string", value: facing }] };
      for (const [x, y] of tiles) obst[y * W + x] = BENCH_TILE[facing]!;
      benches.push(o); break;
    }
  }
  side = -side;
}
seats.push(...benches); map.nextobjectid = nextId;
const benchRects = benches.map(rectOf);
// 삼나무: 숲길 양옆 띠. 이미 있는 나무는 침엽수로 바꾸고, 빈 칸에는 새로 심는다
const forestLines = lines.filter((l) => l.kind === "forest");
const forestDist = (x: number, y: number) => Math.min(...forestLines.map((l) => nearest(l.s, x, y).d - l.w / 2));
const cedar = (x: number, y: number) => (hash(x * 7, y * 3) < 0.7 ? "spruce" : "pine");
let retyped = 0, cedars = 0;
for (let y = 28; y < 156; y++) for (let x = 1; x < 56; x++) {
  const i = y * W + x; if (inStage(x + 0.5, y + 0.5, 1.2)) continue;
  const d = forestDist(x + 0.5, y + 0.5); if (d > FOREST.far || d < 0.4) continue;
  if (obst[i] === G.tree) { e3.trees[i] = cedar(x, y); scales[i] = Math.round((1.15 + hash(y, x) * 0.4) * 100) / 100; retyped++; continue; }
  if (!free(x, y) || benchRects.some((r) => inRect(r, x, y, 1))) continue;
  if (hash(x * 3 + 1, y * 5 + 2) < (d < FOREST.near ? FOREST.densityNear : FOREST.densityFar)) { plant(x, y, cedar(x, y), 1.15 + hash(y, x) * 0.4); cedars++; }
}

// ── 5. 막힌 빈 땅: 작은 구멍(숲 안)은 나무로 채우고, 큰 구멍은 새로 심은 나무를 하나씩 빼서 연다
const spawn = spawns.find((o) => o.name === "entrance")!;
let filled = 0, opened = 0;
for (let round = 0; round < 400; round++) {
  const seen = new Uint8Array(W * H), q = [Math.floor(spawn.y / 32) * W + Math.floor(spawn.x / 32)]; seen[q[0]!] = 1;
  for (let n = 0; n < q.length; n++) { const i = q[n]!; for (const j of [i + 1, i - 1, i + W, i - W]) if (j >= 0 && j < W * H && !obst[j] && !seen[j]) { seen[j] = 1; q.push(j); } }
  let hole = -1; for (let i = 0; i < W * H; i++) if (!obst[i] && !seen[i]) { hole = i; break; }
  if (hole < 0) break;
  const comp = [hole], cs = new Set(comp); for (let n = 0; n < comp.length; n++) for (const j of [comp[n]! + 1, comp[n]! - 1, comp[n]! + W, comp[n]! - W]) if (!obst[j] && !cs.has(j)) { cs.add(j); comp.push(j); }
  const inForest = comp.every((i) => forestDist(i % W + 0.5, Math.floor(i / W) + 0.5) < FOREST.far + 1 && !kindAt.has(i));
  if (comp.length <= 4 && inForest && comp.every((i) => free(i % W, Math.floor(i / W), 0))) { for (const i of comp) plant(i % W, Math.floor(i / W), cedar(i % W, Math.floor(i / W)), 1.2); filled += comp.length; continue; }
  const wall = comp.flatMap((i) => [i + 1, i - 1, i + W, i - W]).find((j) => planted.has(j));
  if (wall === undefined) { warn.push(`막힌 빈 땅 ${comp.length}칸 (${hole % W},${Math.floor(hole / W)}) 을 열 수 없음`); break; }
  removeTree(wall); planted.delete(wall); opened++;
}

report.push(`길 칸 ${kindAt.size} (${Object.entries([...kindAt.values()].reduce((a, k) => ({ ...a, [k.style]: (a[k.style] || 0) + 1 }), {} as Record<string, number>)).map(([k, v]) => `${k} ${v}`).join(" · ")})`);
report.push(`길 위 나무·바위 ${removed}개 뺌 · 길로 못 바꾼 칸(울타리·생울타리 등) ${JSON.stringify(keptObstacle)} · 옛 길→눈밭 ${restored}칸`);
report.push(`가로수 ${avenue} · 숲길 벤치 ${benches.length} · 삼나무 새로 ${cedars} · 침엽수로 바꿈 ${retyped} · 구멍 메움 ${filled}칸 · 연 나무 ${opened}`);
console.log(report.join("\n"));
if (warn.length) console.log("\n확인할 것:\n" + [...new Set(warn)].map((w) => "  ✗ " + w).join("\n"));
if (DRY) { console.log("\n(--dry: 저장하지 않았어요)"); process.exit(0); }
mkdirSync("assets/maps/.backup", { recursive: true });
const backup = `assets/maps/.backup/park-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
copyFileSync(FILE, backup);
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`\n저장했어요: ${FILE} (이전 파일 ${backup})`);
