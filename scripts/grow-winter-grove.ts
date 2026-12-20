/**
 * 겨울 수목 정원(남서쪽, landmarks "winter-grove")을 울창한 숲속 정원으로 다시 심는다.
 *
 * - GROVE 범위 안의 나무를 모두 걷고 세 수종을 무리 지어 다시 심는다:
 *   가문비(spruce, 곧고 큰 침엽수) · 설송(pine, 아래 가지가 넓은 침엽수) · 자작나무(bare3, 흰 수피)
 *   낮은 주파수 노이즈로 수종 구역을 나눠 같은 나무끼리 모이고, MIX 비율만큼은 다른 수종이 섞인다
 * - 크기는 SIZE 범위 (예전 정원 나무는 1.15배 안팎, 지도 점검 상한 2배). 길 가장자리까지의 거리가 아래 가지 반지름(LOW_R × 크기)보다
 *   (+ OVERHANG) 좁으면 줄이고, 그래도 안 되면 아래가 트인 자작나무로 바꾸거나 심지 않는다 (가지가 길을 덮지 않게)
 * - 나무끼리는 SPACING(수종별 반지름 × 크기)의 합만큼 떨어진다. GLADE 노이즈가 높은 곳은 작은 빈터로 비운다
 * - 벤치·식탁·가게·가로등·랜드마크 입구 둘레는 비운다. 심은 뒤 걸을 수 있는 눈밭이 갇히면 막는 나무를 뺀다
 *
 *   tsx scripts/grow-winter-grove.ts --dry
 *   tsx scripts/grow-winter-grove.ts && pnpm check:map && pnpm check:seats
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { collisionGridFromTiled } from "../packages/shared/src/collision";
import { tileOf } from "../packages/shared/src/pathfinding";

const FILE = "assets/maps/park.json", DRY = process.argv.includes("--dry");
const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, tree: 7, bridge: 15, stage: 16 };
/** 정원 범위 (칸, 포함) */
const GROVE = { x0: 17, x1: 59, y0: 110, y1: 147 };
type Species = "spruce" | "pine" | "bare3";
/** 크기 범위 */
const SIZE: Record<Species, [number, number]> = { spruce: [1.5, 2.0], pine: [1.4, 1.85], bare3: [1.35, 1.75] };
/** 머리 높이 아래 가지 반지름 (크기 1 기준, m): 이만큼 × 크기는 길 가장자리에서 떨어진다 */
const LOW_R: Record<Species, number> = { spruce: 0.95, pine: 1.25, bare3: 0.4 };
/** 나무 사이 간격 반지름 (크기 1 기준): 두 나무 반지름의 합보다 가까이 심지 않는다 */
const SPACING: Record<Species, number> = { spruce: 0.4, pine: 0.48, bare3: 0.4 };
/** 아래 가지가 길 위로 넘어와도 되는 길이 (m): 길 폭 4~5칸의 가장자리만 살짝 덮는다 */
const OVERHANG = 0.5;
/** 가장 작게 줄일 수 있는 크기 */
const MIN_SIZE = 1.05;
/** 수종 구역: 노이즈가 spruce 보다 낮으면 가문비, pine 보다 낮으면 설송, 그 위는 자작나무 */
const ZONE = { spruce: 0.5, pine: 0.8 };
/** 길 바로 옆 칸에 자작나무를 심는 비율 */
const EDGE_BIRCH = 0.2;
/** 다른 수종이 섞이는 비율 */
const MIX = 0.14;
/** 빈터: 노이즈가 이 값보다 높으면 비운다 */
const GLADE = 0.78;
/** 비울 둘레 (칸): 벤치·식탁, 가게, 가로등, 랜드마크 입구 */
const CLEAR = { seat: 2.2, truck: 3, lamp: 2.2, access: 2.5 };

type Obj = { name: string; x: number; y: number; width: number; height: number; properties?: { name: string; value: unknown }[] };
const map = JSON.parse(readFileSync(FILE, "utf8"));
const W: number = map.width, H: number = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const e3 = map.editor3d as { trees: Record<string, string>; treeScales: Record<string, number>; lamps: { x: number; y: number }[] };
const hash = (x: number, y: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};
const inGrove = (x: number, y: number) => x >= GROVE.x0 && x <= GROVE.x1 && y >= GROVE.y0 && y <= GROVE.y1;
const prop = (o: Obj, k: string) => o.properties?.find((p) => p.name === k)?.value;

// 비울 자리: 사각형(벤치·식탁·가게)까지의 거리, 점(가로등·입구)까지의 거리
const rectDist = (o: Obj, x: number, y: number) => {
  const l = o.x / 32, t = o.y / 32, r = l + o.width / 32, b = t + o.height / 32;
  return Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b));
};
const seatsAndTables: Obj[] = [...layer("seats").objects, ...layer("tables").objects], trucks: Obj[] = layer("trucks").objects;
const points = [
  ...e3.lamps.map((l) => ({ x: l.x / 32, y: l.y / 32, r: CLEAR.lamp })),
  ...(layer("landmarks").objects as Obj[]).map((o) => ({ x: Number(prop(o, "accessX")) / 32, y: Number(prop(o, "accessY")) / 32, r: CLEAR.access })),
];
const blocked = (cx: number, cy: number) => seatsAndTables.some((o) => rectDist(o, cx, cy) < CLEAR.seat) || trucks.some((o) => rectDist(o, cx, cy) < CLEAR.truck) || points.some((p) => Math.hypot(p.x - cx, p.y - cy) < p.r);

// 길 가장자리까지 거리: 둘레 5칸 안의 길·광장·얼음·다리·무대 칸 사각형까지
const edgeDist = (x: number, y: number) => {
  let d = 9;
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    if (![G.path, G.plaza, G.ice, G.bridge, G.stage].includes(ground[yy * W + xx]!)) continue;
    d = Math.min(d, Math.hypot(Math.max(Math.abs(dx) - 0.5, 0), Math.max(Math.abs(dy) - 0.5, 0)));
  }
  return d;
};

// ── 1. 정원 안 나무 걷기
let removed = 0;
for (let y = GROVE.y0; y <= GROVE.y1; y++) for (let x = GROVE.x0; x <= GROVE.x1; x++) {
  const i = y * W + x; if (obst[i] !== G.tree) continue;
  obst[i] = 0; delete e3.trees[i]; delete e3.treeScales[i]; removed++;
}

// ── 2. 다시 심기: 칸마다 수종을 정하고, 침엽수를 먼저(해시 순서로) 심은 뒤 남은 틈에 자작나무를 심는다
// (자작나무는 간격이 좁아, 먼저 심으면 침엽수 자리를 다 차지한다)
const zoneOf = (x: number, y: number): Species => { const n = vnoise(x * 0.11 + 13.1, y * 0.11 + 4.7); return n < ZONE.spruce ? "spruce" : n < ZONE.pine ? "pine" : "bare3"; };
const ALL: Species[] = ["spruce", "pine", "bare3"];
const planted: { x: number; y: number; sp: Species; s: number }[] = [];
const cells: { x: number; y: number; edge: number; sp: Species }[] = [];
for (let y = GROVE.y0; y <= GROVE.y1; y++) for (let x = GROVE.x0; x <= GROVE.x1; x++) {
  const i = y * W + x;
  if (ground[i] !== G.snow && ground[i] !== G.snow2 || obst[i]) continue;
  if (vnoise(x * 0.17 + 71, y * 0.17 + 29) > GLADE || blocked(x + 0.5, y + 0.5)) continue;
  const edge = edgeDist(x, y);
  // 길 바로 옆 칸은 자작나무만 EDGE_BIRCH 비율로 드문드문: 숲은 한 칸 안쪽부터 짙어진다
  if (edge < 1 && hash(x + 31, y + 443) > EDGE_BIRCH) continue;
  let sp: Species = edge < 1 ? "bare3" : zoneOf(x, y);
  if (edge >= 1 && hash(x + 59, y + 613) < MIX) sp = ALL[(ALL.indexOf(sp) + 1 + Math.floor(hash(x + 7, y + 3) * 2)) % 3]!;
  cells.push({ x, y, edge, sp });
}
cells.sort((a, b) => hash(a.x + 4111, a.y + 977) - hash(b.x + 4111, b.y + 977));
const plant = (x: number, y: number, edge: number, sp: Species) => {
  const [lo, hi] = SIZE[sp], cx = x + 0.5, cy = y + 0.5, i = y * W + x;
  const s = Math.round(Math.min(lo + hash(x + 211, y + 89) * (hi - lo), (edge + OVERHANG) / LOW_R[sp]) * 100) / 100;
  if (s < MIN_SIZE || obst[i]) return false;
  if (planted.some((p) => Math.hypot(p.x - cx, p.y - cy) < SPACING[p.sp] * p.s + SPACING[sp] * s)) return false;
  planted.push({ x: cx, y: cy, sp, s });
  obst[i] = G.tree; e3.trees[i] = sp; e3.treeScales[i] = s;
  return true;
};
// 침엽수가 들어가기 좁은 자리는 자작나무 차례로 넘긴다
for (const c of cells) if (c.sp !== "bare3" && !plant(c.x, c.y, c.edge, c.sp) && c.edge < 1.5) c.sp = "bare3";
for (const c of cells) if (c.sp === "bare3") plant(c.x, c.y, c.edge, c.sp);

// ── 3. 갇힌 눈밭 풀기: 지도 점검(pnpm check:map)과 같은 충돌 칸으로 시작 위치에서부터 채워 가며, 못 닿는 칸 옆의 새 나무를 뺀다
const spawn = (layer("spawns").objects as Obj[]).find((o) => o.name === "entrance")!;
let unlocked = 0;
for (let pass = 0; pass < 20; pass++) {
  const grid = collisionGridFromTiled(map, "obstacles"), walkable = (i: number) => !grid.blocked[i];
  const start = tileOf(spawn, 32), q = [start.row * W + start.col], seen = new Uint8Array(W * H); seen[q[0]!] = 1;
  for (let h = 0; h < q.length; h++) { const i = q[h]!, x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (!seen[j] && walkable(j)) { seen[j] = 1; q.push(j); } } }
  let fixed = 0;
  // 정원 가장자리 나무가 바로 바깥 칸을 가둘 수도 있어 둘레 2칸까지 본다
  for (let y = GROVE.y0 - 2; y <= GROVE.y1 + 2; y++) for (let x = GROVE.x0 - 2; x <= GROVE.x1 + 2; x++) {
    const i = y * W + x; if (!walkable(i) || seen[i]) continue;
    // 갇힌 칸: 둘레의 새 나무 가운데 바깥(닿는 칸)과 맞닿은 것을 뺀다
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = (y + dy) * W + x + dx; if (obst[j] !== G.tree || !inGrove(x + dx, y + dy)) continue;
      const jx = x + dx, jy = y + dy;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ey]) => seen[(jy + ey) * W + jx + ex])) continue;
      obst[j] = 0; delete e3.trees[j]; delete e3.treeScales[j];
      const k = planted.findIndex((p) => p.x === jx + 0.5 && p.y === jy + 0.5); if (k >= 0) planted.splice(k, 1);
      fixed++; unlocked++; break;
    }
  }
  if (!fixed) break;
}

const count = (sp: Species) => planted.filter((p) => p.sp === sp).length;
const avg = planted.reduce((a, p) => a + p.s, 0) / Math.max(1, planted.length);
console.log(`겨울 수목 정원: 걷은 나무 ${removed} · 새로 심은 나무 ${planted.length} (가문비 ${count("spruce")} · 설송 ${count("pine")} · 자작나무 ${count("bare3")}) · 평균 크기 ${avg.toFixed(2)} · 갇힌 눈밭 때문에 뺀 나무 ${unlocked}`);
if (DRY) process.exit(0);
mkdirSync("assets/maps/.backup", { recursive: true });
const backup = `assets/maps/.backup/park-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
copyFileSync(FILE, backup);
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`저장했어요: ${FILE} (이전 파일 ${backup})`);
