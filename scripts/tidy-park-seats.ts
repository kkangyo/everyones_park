/**
 * 길 정돈(apply-park-paths) 뒤 손보기: 피톤치드 숲길 넓히기 + 벤치·피크닉 자리를 길가 쓸모 있는 자리로 옮기기.
 *
 * 1. 숲길을 park-paths-plan 의 새 폭(본길 4.2칸 · 갈래 3.6칸)으로 다시 깐다. 길 위 나무·바위는 빼고,
 *    길 가장자리에서 CANOPY.clear 칸 안의 나무도 뺀다 (침엽수 아래 가지가 1칸 넘게 퍼져 길을 덮는다).
 *    그 바깥 CANOPY.band 칸 안의 나무는 CANOPY.maxScale 로 줄인다.
 * 2. 벤치 (앞쪽 = 앉아서 보는 쪽)
 *    - 길·광장에 닿아 있고 볼거리(무대·연못·트리·초원)를 보는 벤치는 그대로 둔다 (KEEP)
 *    - 섬처럼 떨어진 벤치는 MOVE 의 자리로: 트리 광장 둘레(트리를 봄), 더 몰 옆, 전망대 테라스, 남쪽 연못 둘레길
 *    - 숲길 벤치는 모두 걷어 데크 쉼터(양쪽)와 그 사이 몇 곳에 다시 놓는다
 *    - 피크닉 세트(벤치 둘 + 식탁)는 한 덩어리로, 가까운 길가에 붙여 옮기고 그 길 재질로 자리를 깐다
 *    - 길 위로 올라온 벤치는 가까운 길가로
 * 3. 벤치·식탁이 떠난 옛 바닥 섬(재질 없는 길·광장 칸)은 눈밭으로 되돌린다
 *
 *   tsx scripts/tidy-park-seats.ts --dry
 *   tsx scripts/tidy-park-seats.ts && pnpm place:lamps && pnpm check:map && pnpm check:seats
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { PATHS, DECKS, inStage, sampleLine, nearest } from "./lib/park-paths-plan";

const FILE = "assets/maps/park.json", DRY = process.argv.includes("--dry");
const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, tree: 7, fence: 8, rock: 9, wall: 10, benchDown: 11, benchUp: 12, benchLeft: 13, garden: 14, bridge: 15, stage: 16 };
const BENCH_TILE: Record<string, number> = { down: G.benchDown, up: G.benchUp, left: G.benchLeft, right: G.benchLeft };
const DIRS: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const CANOPY = { clear: 1.1, band: 2.6, maxScale: 1.05 };
const PATH_STYLES = new Set(["asphalt", "asphalt-line", "stone-light", "hex-paver", "dirt-packed", "scoria", "deck-wood", "brick-brown-snow"]);

/** 그대로 둘 벤치 (이름 앞부분) */
const KEEP = ["bench-entrance-", "bench-garden-n1", "bench-north-pond-", "bench-south-pond-1", "bench-stage-", "bench-meadow-", "bench-grove-", "stall-stool-"];
/** 옮길 벤치: 왼쪽 위 칸 · 방향 (2칸 벤치. 옆을 보면 1x2) */
const MOVE: Record<string, { x: number; y: number; facing: string; why: string }> = {
  "bench-garden-n2": { x: 68, y: 81, facing: "down", why: "트리 광장 북쪽 가장자리, 트리를 봄" },
  "bench-market-1": { x: 58, y: 81, facing: "down", why: "트리 광장 북쪽 가장자리, 트리를 봄" },
  "bench-garden-s1": { x: 58, y: 106, facing: "up", why: "트리 광장 남쪽 가장자리, 트리를 봄" },
  "bench-garden-s2": { x: 68, y: 106, facing: "up", why: "트리 광장 남쪽 가장자리, 트리를 봄" },
  "bench-market-2": { x: 59, y: 125, facing: "right", why: "더 몰 서쪽 가로수 사이, 몰을 봄" },
  "bench-overlook-1": { x: 128, y: 106, facing: "left", why: "드라이브 건너 전망 테라스, 연못 쪽을 봄" },
  "bench-overlook-2": { x: 128, y: 110, facing: "left", why: "드라이브 건너 전망 테라스, 연못 쪽을 봄" },
  "bench-south-pond-2": { x: 106, y: 137, facing: "up", why: "남쪽 연못 둘레길 바깥, 길 너머 연못을 봄 (썰매 대여소 카운터 앞은 비우고 동쪽 옆)" },
};
/** 전망 테라스: 드라이브 동쪽 눈밭을 판석으로 (칸, 포함) */
const TERRACE = { x0: 123, x1: 127, y0: 106, y1: 111 };
/** 숲길 벤치에서 지울 것 (숲길로 다시 놓음) */
const REPLACE_FOREST = ["bench-forest-path-", "bench-forest-1", "bench-forest-2"];
/** 숲길 벤치 간격: 데크 쉼터 가운데 양쪽 + 그 사이 BETWEEN 칸마다 한쪽 */
const FOREST_BENCH = { between: 22, minGap: 9 };

type Prop = { name: string; type?: string; value: unknown };
type Obj = { id: number; name: string; type: string; x: number; y: number; width: number; height: number; rotation?: number; visible?: boolean; properties?: Prop[] };
type Rect = { l: number; t: number; w: number; h: number };
const map = JSON.parse(readFileSync(FILE, "utf8"));
const W: number = map.width, H: number = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const e3 = map.editor3d as { trees: Record<string, string>; treeScales: Record<string, number>; groundStyles: Record<string, string>; lamps: { name?: string; x: number; y: number }[] };
const gs = e3.groundStyles, scales = e3.treeScales;
const hash = (x: number, y: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const prop = (o: Obj, k: string) => o.properties?.find((p) => p.name === k)?.value;
const setProp = (o: Obj, k: string, v: unknown) => { const p = o.properties!.find((q) => q.name === k); if (p) p.value = v; else o.properties!.push({ name: k, type: "string", value: v }); };
const rectOf = (o: Obj): Rect => ({ l: Math.round(o.x / 32), t: Math.round(o.y / 32), w: Math.round(o.width / 32), h: Math.round(o.height / 32) });
const tilesOf = (r: Rect) => { const out: [number, number][] = []; for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) out.push([x, y]); return out; };
const inRect = (r: Rect, x: number, y: number, m = 0) => x >= r.l - m && x < r.l + r.w + m && y >= r.t - m && y < r.t + r.h + m;
const removeTree = (i: number) => { obst[i] = 0; delete e3.trees[i]; delete scales[i]; };
const isPath = (x: number, y: number) => { const i = y * W + x; return (ground[i] === G.path || ground[i] === G.plaza) && PATH_STYLES.has(gs[i]!); };
const snowy = (i: number) => ground[i] === G.snow || ground[i] === G.snow2 || (ground[i] === G.path || ground[i] === G.plaza) && !gs[i];
const report: string[] = [], warn: string[] = [];

const seats: Obj[] = layer("seats").objects, tables: Obj[] = layer("tables").objects, trucks: Obj[] = layer("trucks").objects;
const truckRects = trucks.map(rectOf);
const fixedLamps = e3.lamps.filter((l) => !l.name?.startsWith("street-lamp-")).map((l) => [l.x / 32, l.y / 32] as const);
const landmarkAccess = (layer("landmarks").objects as Obj[]).map((o) => [Number(prop(o, "accessX")) / 32, Number(prop(o, "accessY")) / 32] as const);

// ── 1. 숲길 넓히기
const forestLines = PATHS.filter((l) => l.kind === "forest").map((l) => ({ ...l, s: sampleLine(l) }));
const protectedTile = (x: number, y: number) => { const t = ground[y * W + x]!; return [G.ice, G.outside, G.bridge, G.stage].includes(t) || inStage(x + 0.5, y + 0.5) || y >= 156 || x < 1 || y < 1 || x >= W - 1 || y >= H - 1; };
const forestEdge = (x: number, y: number) => Math.min(...forestLines.map((l) => nearest(l.s, x, y).d - l.w / 2));
let widened = 0, cleared = 0, shrunk = 0;
const benchHit = new Set<Obj>();
for (let y = 1; y < H - 1; y++) for (let x = 1; x < 60; x++) {
  const i = y * W + x, cx = x + 0.5, cy = y + 0.5;
  for (const l of forestLines) {
    const n = nearest(l.s, cx, cy); if (n.d > l.w / 2 || protectedTile(x, y)) continue;
    if (gs[i] && gs[i] !== "scoria" && gs[i] !== "deck-wood") break; // 다른 길이 먼저
    if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i);
    if (obst[i]) { const s = seats.find((o) => inRect(rectOf(o), x, y)); if (s) benchHit.add(s); else break; }
    const deck = l.main && DECKS.some(([a, b]) => n.t >= a && n.t <= b);
    if (!gs[i]) widened++;
    ground[i] = G.path; gs[i] = deck ? "deck-wood" : "scoria";
    break;
  }
}
for (let y = 1; y < H - 1; y++) for (let x = 1; x < 62; x++) {
  const i = y * W + x; if (obst[i] !== G.tree) continue;
  const d = forestEdge(x + 0.5, y + 0.5);
  if (d < CANOPY.clear) { removeTree(i); cleared++; }
  else if (d < CANOPY.band && (scales[i] ?? 1) > CANOPY.maxScale) { scales[i] = CANOPY.maxScale; shrunk++; }
}
report.push(`숲길: 새로 깐 칸 ${widened} · 길가 나무 뺌 ${cleared} · 줄인 나무 ${shrunk}`);

// ── 2. 벤치
const clearBench = (o: Obj) => { for (const [x, y] of tilesOf(rectOf(o))) { const i = y * W + x; if (obst[i] === BENCH_TILE[String(prop(o, "facing"))] || [G.benchDown, G.benchUp, G.benchLeft].includes(obst[i]!)) obst[i] = 0; } };
const putBench = (o: Obj, r: Rect, facing: string) => {
  o.x = r.l * 32; o.y = r.t * 32; o.width = r.w * 32; o.height = r.h * 32; setProp(o, "facing", facing);
  for (const [x, y] of tilesOf(r)) { const i = y * W + x; if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i); obst[i] = BENCH_TILE[facing]!; if (ground[i] !== G.snow && ground[i] !== G.snow2 && !gs[i]) ground[i] = G.snow; }
};
const benchRect = (x: number, y: number, facing: string, len = 2): Rect => facing === "left" || facing === "right" ? { l: x, t: y, w: 1, h: len } : { l: x, t: y, w: len, h: 1 };
const frontTiles = (r: Rect, facing: string) => { const [fx, fy] = DIRS[facing]!; return tilesOf(r).map(([x, y]) => [x + fx, y + fy] as [number, number]); };
/** 벤치를 놓을 수 있는 자리인지: 눈밭(나무는 뺄 수 있음) · 앞 칸은 길 · 다른 벤치·식탁·가게·랜드마크·고정 가로등과 떨어짐 */
const siteOk = (r: Rect, facing: string, self: Obj | null, needPathFront = true) => {
  for (const [x, y] of tilesOf(r)) {
    const i = y * W + x;
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
    if (obst[i] && obst[i] !== G.tree && obst[i] !== G.rock || !snowy(i) || inStage(x + 0.5, y + 0.5, 1)) return false;
    if (seats.some((q) => q !== self && inRect(rectOf(q), x, y, 2)) || tables.some((q) => inRect(rectOf(q), x, y, 2)) || truckRects.some((q) => inRect(q, x, y, 2))) return false;
    if ([...fixedLamps, ...landmarkAccess].some(([px, py]) => Math.abs(px - (x + 0.5)) < 1.2 && Math.abs(py - (y + 0.5)) < 1.2)) return false;
  }
  for (const [x, y] of frontTiles(r, facing)) { const i = y * W + x; if (obst[i] || [G.ice, G.outside].includes(ground[i]!) || needPathFront && !isPath(x, y)) return false; }
  return true;
};

// 2a. 정해 둔 자리로
for (let y = TERRACE.y0; y <= TERRACE.y1; y++) for (let x = TERRACE.x0; x <= TERRACE.x1; x++) { const i = y * W + x; if (!obst[i] && [G.snow, G.snow2].includes(ground[i]!)) { ground[i] = G.plaza; gs[i] = "stone-light"; } }
for (const [name, to] of Object.entries(MOVE)) {
  const o = seats.find((q) => q.name === name); if (!o) { warn.push(`벤치 ${name} 없음`); continue; }
  const from = rectOf(o); clearBench(o);
  const r = benchRect(to.x, to.y, to.facing);
  if (!siteOk(r, to.facing, o)) warn.push(`벤치 ${name} 자리 (${to.x},${to.y}) ${to.facing} 가 조건에 안 맞음`);
  putBench(o, r, to.facing); report.push(`벤치 ${name}: (${from.l},${from.t}) → (${to.x},${to.y}) ${to.facing} · ${to.why}`);
}

// 2b. 숲길 벤치 다시 놓기
const removedForest = seats.filter((o) => REPLACE_FOREST.some((p) => o.name.startsWith(p)));
for (const o of removedForest) clearBench(o);
seats.splice(0, seats.length, ...seats.filter((o) => !removedForest.includes(o)));
let nextId: number = Math.max(map.nextobjectid || 1, ...map.layers.flatMap((l: { objects?: Obj[] }) => (l.objects || []).map((o) => (o.id || 0) + 1)));
const main = forestLines.find((l) => l.main)!, L = main.s.len;
const stops: { d: number; sides: number[] }[] = [];
for (const [a, b] of DECKS) stops.push({ d: (a + b) / 2 * L, sides: [1, -1] });
{ // 데크 쉼터 사이를 BETWEEN 칸 안팎으로 나눠 한쪽씩 (번갈아)
  const marks = [0, ...DECKS.map(([a, b]) => (a + b) / 2 * L), L].sort((p, q) => p - q); let side = 1;
  for (let k = 0; k < marks.length - 1; k++) { const gap = marks[k + 1]! - marks[k]!, n = Math.max(0, Math.round(gap / FOREST_BENCH.between) - 1); for (let j = 1; j <= n; j++) { stops.push({ d: marks[k]! + gap * j / (n + 1), sides: [side] }); side = -side; } }
}
stops.sort((p, q) => p.d - q.d);
let forestBenches = 0;
const forestPlaced: Rect[] = [];
for (const stop of stops) for (const sg of stop.sides) {
  let placed = false;
  // 정한 거리에서 앞뒤로 조금씩 밀며 찾는다
  for (const shift of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7]) {
    const d = stop.d + shift; if (d < 3 || d > L - 3) continue;
    const p = main.s.pts.find((q) => q.len >= d)!, nx = -p.dy * sg, ny = p.dx * sg, horiz = Math.abs(p.dx) >= Math.abs(p.dy);
    const facing = horiz ? (ny > 0 ? "up" : "down") : (nx > 0 ? "left" : "right");
    for (const extra of [0, 0.5, 1, 1.5]) {
      const off = main.w / 2 + 0.5 + extra, bx = p.x + nx * off, by = p.y + ny * off;
      const r = horiz ? { l: Math.round(bx - 1), t: Math.floor(by), w: 2, h: 1 } : { l: Math.floor(bx), t: Math.round(by - 1), w: 1, h: 2 };
      if (forestPlaced.some((q) => Math.hypot(q.l - r.l, q.t - r.t) < (stop.sides.length > 1 ? 4 : FOREST_BENCH.minGap) && !(stop.sides.length > 1 && q === forestPlaced[forestPlaced.length - 1]))) continue;
      if (!siteOk(r, facing, null)) continue;
      const o: Obj = { id: nextId++, name: `bench-forest-path-${++forestBenches}`, type: "seat", x: 0, y: 0, width: 0, height: 0, rotation: 0, visible: true, properties: [{ name: "kind", type: "string", value: "bench" }, { name: "slots", type: "int", value: 2 }, { name: "facing", type: "string", value: facing }] };
      seats.push(o); putBench(o, r, facing); forestPlaced.push(r); placed = true; break;
    }
    if (placed) break;
  }
  if (!placed) warn.push(`숲길 벤치 자리 못 찾음 (길이 ${stop.d.toFixed(0)})`);
}
report.push(`숲길 벤치: 걷어낸 ${removedForest.length} → 새로 ${forestBenches} (데크 쉼터 ${DECKS.length}곳 양쪽 + 사이 ${stops.length - DECKS.length}곳)`);

// 2c. 피크닉 세트(social-N-a/b + 식탁): 가까운 길가로 통째로
const sets = new Map<string, Obj[]>();
for (const o of seats) { const m = /^social-(\d+)-[ab]$/.exec(o.name); if (m) sets.set(m[1]!, [...(sets.get(m[1]!) || []), o]); }
for (const [n, benches] of sets) {
  const table = tables.find((t) => t.name === `picnic-table-${n}`), parts = table ? [...benches, table] : benches, rects = parts.map(rectOf);
  const box: Rect = { l: Math.min(...rects.map((r) => r.l)), t: Math.min(...rects.map((r) => r.t)), w: 0, h: 0 };
  box.w = Math.max(...rects.map((r) => r.l + r.w)) - box.l; box.h = Math.max(...rects.map((r) => r.t + r.h)) - box.t;
  // 지금 자리가 이미 길에 붙어 있으면 그대로
  const ring = (b: Rect, m: number) => { const out: [number, number][] = []; for (let y = b.t - m; y < b.t + b.h + m; y++) for (let x = b.l - m; x < b.l + b.w + m; x++) if (!inRect(b, x, y, m - 1)) out.push([x, y]); return out; };
  const touch = (b: Rect) => ring(b, 2).filter(([x, y]) => isPath(x, y) && !String(gs[y * W + x]).startsWith("asphalt"));
  for (const o of benches) clearBench(o);
  if (table) for (const [x, y] of tilesOf(rectOf(table))) if (obst[y * W + x] === G.wall) obst[y * W + x] = 0;
  let best: { dx: number; dy: number; score: number; style: string } | null = null;
  for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) {
    const b = { ...box, l: box.l + dx, t: box.t + dy };
    let ok = true, trees = 0;
    for (let y = b.t - 1; y < b.t + b.h + 1 && ok; y++) for (let x = b.l - 1; x < b.l + b.w + 1 && ok; x++) {
      const i = y * W + x;
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || !snowy(i) || inStage(x + 0.5, y + 0.5, 1)) ok = false;
      else if (obst[i] === G.tree || obst[i] === G.rock) trees++;
      else if (obst[i]) ok = false;
      else if (seats.some((q) => !benches.includes(q) && inRect(rectOf(q), x, y, 2)) || tables.some((q) => q !== table && inRect(rectOf(q), x, y, 2)) || truckRects.some((q) => inRect(q, x, y, 2))) ok = false;
      else if ([...fixedLamps, ...landmarkAccess].some(([px, py]) => Math.abs(px - (x + 0.5)) < 1.2 && Math.abs(py - (y + 0.5)) < 1.2)) ok = false;
    }
    if (!ok) continue;
    const t = touch(b); if (t.length < 3) continue;
    const count: Record<string, number> = {}; for (const [x, y] of t) count[gs[y * W + x]!] = (count[gs[y * W + x]!] || 0) + 1;
    const style = Object.entries(count).sort((p, q) => q[1] - p[1])[0]![0];
    const score = Math.hypot(dx, dy) + trees * 1.5 - Math.min(t.length, 8) * 0.3;
    if (!best || score < best.score) best = { dx, dy, score, style: style === "deck-wood" ? "scoria" : style };
  }
  if (!best) { warn.push(`피크닉 세트 ${n} 옮길 자리 없음`); best = { dx: 0, dy: 0, score: 0, style: "stone-light" }; }
  const b = { ...box, l: box.l + best.dx, t: box.t + best.dy };
  for (let y = b.t - 1; y < b.t + b.h + 1; y++) for (let x = b.l - 1; x < b.l + b.w + 1; x++) { const i = y * W + x; if (obst[i] === G.tree || obst[i] === G.rock) removeTree(i); ground[i] = G.plaza; gs[i] = best.style; }
  for (const o of parts) { o.x += best.dx * 32; o.y += best.dy * 32; }
  for (const o of benches) putBench(o, rectOf(o), String(prop(o, "facing")));
  if (table) for (const [x, y] of tilesOf(rectOf(table))) obst[y * W + x] = G.wall;
  // putBench 가 자리를 눈으로 돌리지 않게, 세트 자리는 다시 깐다
  for (const o of benches) for (const [x, y] of tilesOf(rectOf(o))) { ground[y * W + x] = G.plaza; gs[y * W + x] = best.style; }
  if (best.dx || best.dy) report.push(`피크닉 세트 ${n}: (${box.l},${box.t}) → (${b.l},${b.t}) · ${best.style} 길가`);
}

// 2d. 그대로 둔 벤치가 길 위로 올라왔으면 가까운 길가로
const onPathNow = (o: Obj) => tilesOf(rectOf(o)).some(([x, y]) => ground[y * W + x] === G.path && PATH_STYLES.has(gs[y * W + x]!));
for (const o of seats.filter((q) => benchHit.has(q) || onPathNow(q))) {
  if (prop(o, "kind") === "stool" || !onPathNow(o)) continue;
  const r0 = rectOf(o), f0 = String(prop(o, "facing")); clearBench(o);
  let best: { r: Rect; f: string; score: number } | null = null;
  for (const f of ["up", "down", "left", "right"]) for (let t = r0.t - 6; t <= r0.t + 6; t++) for (let l = r0.l - 6; l <= r0.l + 6; l++) {
    const r = benchRect(l, t, f); if (!siteOk(r, f, o)) continue;
    const score = Math.hypot(l - r0.l, t - r0.t) + (f === f0 ? 0 : 2);
    if (!best || score < best.score) best = { r, f, score };
  }
  if (!best) { warn.push(`벤치 ${o.name} 길 위인데 옮길 자리 없음`); continue; }
  putBench(o, best.r, best.f); report.push(`벤치 ${o.name}: 넓힌 길 위 (${r0.l},${r0.t}) → (${best.r.l},${best.r.t}) ${best.f}`);
}

// ── 3. 옛 바닥 섬 → 눈밭 (벤치·식탁·가게 둘레, 원형 무대, 입구, 놀이마당 문은 그대로)
const restRects = [...seats, ...tables].map(rectOf);
const keepOld = (x: number, y: number) => inStage(x + 0.5, y + 0.5) || y >= 150 && x >= 50 && x <= 86 || x >= 85 && y <= 44 ||
  restRects.some((r) => inRect(r, x, y, 1)) || truckRects.some((r) => inRect(r, x, y, 1));
let restored = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x;
  if ((ground[i] === G.path || ground[i] === G.plaza) && !gs[i] && !keepOld(x, y)) { ground[i] = hash(x, y) < 0.3 ? G.snow2 : G.snow; restored++; }
}
report.push(`옛 바닥 섬 → 눈밭 ${restored}칸`);

// ── 4. 나무·벤치 등에 둘러싸여 갈 수 없게 된 빈 칸: 맞닿은 나무를 하나 빼서 연다
{
  const spawn = (layer("spawns").objects as Obj[]).find((o) => o.name === "entrance")!;
  let opened = 0;
  for (let round = 0; round < 50; round++) {
    const seen = new Uint8Array(W * H), q = [Math.floor(spawn.y / 32) * W + Math.floor(spawn.x / 32)]; seen[q[0]!] = 1;
    for (let n = 0; n < q.length; n++) { const i = q[n]!; for (const j of [i + 1, i - 1, i + W, i - W]) if (j >= 0 && j < W * H && !obst[j] && !seen[j]) { seen[j] = 1; q.push(j); } }
    let hole = -1; for (let i = 0; i < W * H; i++) if (!obst[i] && !seen[i]) { hole = i; break; }
    if (hole < 0) break;
    const comp = [hole], cs = new Set(comp); for (let n = 0; n < comp.length; n++) for (const j of [comp[n]! + 1, comp[n]! - 1, comp[n]! + W, comp[n]! - W]) if (!obst[j] && !cs.has(j)) { cs.add(j); comp.push(j); }
    const wall = comp.flatMap((i) => [i + 1, i - 1, i + W, i - W]).find((j) => obst[j] === G.tree && [j + 1, j - 1, j + W, j - W].some((k) => seen[k]));
    if (wall === undefined) { warn.push(`막힌 빈 땅 ${comp.length}칸 (${hole % W},${Math.floor(hole / W)}) 을 열 수 없음`); break; }
    removeTree(wall); opened++;
  }
  if (opened) report.push(`막힌 빈 땅을 열려고 뺀 나무 ${opened}`);
}

// 마지막 점검: 모든 벤치 앞 칸이 비었는지, 길 위에 걸린 벤치가 없는지
for (const o of seats) {
  if (prop(o, "kind") === "stool") continue;
  const r = rectOf(o), f = String(prop(o, "facing"));
  if (frontTiles(r, f).some(([x, y]) => obst[y * W + x])) warn.push(`벤치 ${o.name} 앞이 막힘`);
  if (tilesOf(r).some(([x, y]) => isPath(x, y) && !String(gs[y * W + x]).startsWith("brick") && !(ground[y * W + x] === G.plaza))) warn.push(`벤치 ${o.name} 가 길 위`);
}
map.nextobjectid = nextId;
report.push(`벤치 ${seats.length}개 · 식탁 ${tables.length}개`);
console.log(report.join("\n"));
if (warn.length) console.log("\n확인할 것:\n" + [...new Set(warn)].map((w) => "  ✗ " + w).join("\n"));
if (DRY) { console.log("\n(--dry: 저장하지 않았어요)"); process.exit(0); }
mkdirSync("assets/maps/.backup", { recursive: true });
const backup = `assets/maps/.backup/park-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
copyFileSync(FILE, backup);
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`\n저장했어요: ${FILE} (이전 파일 ${backup})`);
