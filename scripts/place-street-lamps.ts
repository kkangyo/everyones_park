/**
 * 공원 안에 양팔 랜턴 가로등(park3d/lamps.js "twin")을 세운다. 밤 공원의 밝기를 이 가로등들이 맡는다.
 * 1. 벤치·식탁: 쉬는 자리가 어둡지 않게, 둘레 BENCH_COVER 칸 안에 가로등이 없는 벤치·식탁 뒤쪽 모서리 옆에 하나씩
 * 2. 큰 길(폭 3칸 이상 산책로): 양옆 길가를 따라 같은 쪽에서는 SPACING 칸마다. 벤치 가로등·길 건너편 가로등과도
 *    CLEAR_OTHER 칸 넘게 떨어져야 해서, 이미 밝은 곳에는 겹쳐 세우지 않는다
 * - 가로등은 길 바로 옆 눈밭 칸에 서고, 두 팔은 길(벤치) 방향을 따라 벌린다 (editor3d.lamps rotation, 도)
 * - 광장·다리·무대·연못 둘레, 가게 앞, 이미 있는 가로등 둘레, 입구 문 밖 광장은 비운다
 * 이 스크립트가 만든 가로등(name street-lamp-*)만 갈아끼우고 지도 편집기에서 놓은 다른 가로등은 그대로 둔다.
 *
 *   pnpm place:lamps
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/maps/park.json";
const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, bridge: 15, stage: 16 };
/** 가로등 기둥을 기본보다 늘이는 길이 (m, park3d/lamps.js lift) */
const LIFT = 0.9;
/** 가로등 사이 간격 (칸, 1칸 = 1m) */
const SPACING = 18;
/** 어느 쪽이든 다른 가로등과 최소 이만큼 떨어진다: 길 건너편 가로등과 마주 서지 않고 엇갈려 선다 */
const CLEAR_OTHER = 10;
/** 벤치·식탁 가운데에서 이 거리(칸) 안에 가로등이 있으면 이미 밝다고 보고 더 세우지 않는다 */
const BENCH_COVER = 7;
/** 광장·다리·무대에서, 연못에서 이만큼 떨어진 길가에만 세운다 */
const CLEAR_SPECIAL = 1, CLEAR_ICE = 2;
/** 가게(trucks) 둘레, 기존 가로등 둘레 */
const CLEAR_TRUCK = 4, CLEAR_LAMP = 6;
const PREFIX = "street-lamp-";

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W: number = map.width, H: number = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const e3 = map.editor3d as { lamps: { name?: string; x: number; y: number; style?: string; rotation?: number; lift?: number }[] };
e3.lamps = (e3.lamps || []).filter((o) => !o.name?.startsWith(PREFIX));

const at = (c: number, r: number) => (c >= 0 && r >= 0 && c < W && r < H ? ground[r * W + c]! : G.outside);
const isPath = (c: number, r: number) => at(c, r) === G.path;
// 큰 길: 3×3 이 모두 길인 칸(길 한가운데) 과 그 둘레 한 칸
const core = (c: number, r: number) => { for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!isPath(c + dc, r + dr)) return false; return true; };
const wide = (c: number, r: number) => { if (!isPath(c, r)) return false; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (core(c + dc, r + dr)) return true; return false; };
const near = (c: number, r: number, rad: number, test: (c: number, r: number) => boolean) => {
  for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) if (test(c + dc, r + dr)) return true;
  return false;
};
const special = (c: number, r: number) => [G.plaza, G.bridge, G.stage].includes(at(c, r));
const trucks = layer("trucks").objects.map((o: { x: number; y: number; width: number; height: number }) => ({ c0: o.x / 32, r0: o.y / 32, c1: (o.x + o.width) / 32, r1: (o.y + o.height) / 32 }));
const nearTruck = (c: number, r: number) => trucks.some((t: { c0: number; r0: number; c1: number; r1: number }) => c >= t.c0 - CLEAR_TRUCK && c < t.c1 + CLEAR_TRUCK && r >= t.r0 - CLEAR_TRUCK && r < t.r1 + CLEAR_TRUCK);
type Rest = { x: number; y: number; width: number; height: number; properties?: { name: string; value: unknown }[] };
const rests: Rest[] = [...layer("seats").objects, ...(layer("tables")?.objects || [])];
const seats = rests.map((o) => [o.x / 32, o.y / 32]);
// 입구 문(entrance-design "entrance-gate") 줄부터 남쪽은 담 밖 입구 광장이다 (입구 가로등은 따로 있다)
const gateRow = layer("entrance-design").objects.find((o: { type: string }) => o.type === "entrance-gate").y / 32;
const nearSeat = (c: number, r: number) => seats.some(([sc, sr]) => Math.abs(sc - c) <= 2 && Math.abs(sr - r) <= 2);

// 길가 후보: 큰 길 칸과 상하좌우로 맞닿은 빈 눈밭 칸
const candidate = new Map<number, { c: number; r: number }>();
for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) {
  if (r >= gateRow || ![G.snow, G.snow2].includes(at(c, r)) || obst[r * W + c]) continue;
  if (!(wide(c + 1, r) || wide(c - 1, r) || wide(c, r + 1) || wide(c, r - 1))) continue;
  if (near(c, r, CLEAR_SPECIAL, special) || near(c, r, CLEAR_ICE, (x, y) => at(x, y) === G.ice) || near(c, r, 1, (x, y) => at(x, y) === G.outside) || nearTruck(c, r) || nearSeat(c, r)) continue;
  if (e3.lamps.some((o) => Math.hypot(o.x / 32 - c, o.y / 32 - r) < CLEAR_LAMP)) continue;
  candidate.set(r * W + c, { c, r });
}

// 입구에서 가까운 길가부터, 맞닿은(8방향) 길가를 따라 이어진 순서로 훑는다
const entrance = layer("landmarks").objects.find((o: { name: string }) => o.name === "entrance");
const ec = entrance.x / 32, er = entrance.y / 32;
const order: { c: number; r: number }[] = [], seen = new Set<number>();
const rest = [...candidate.entries()].sort(([, a], [, b]) => Math.hypot(a.c - ec, a.r - er) - Math.hypot(b.c - ec, b.r - er));
for (const [start] of rest) {
  if (seen.has(start)) continue;
  const queue = [start]; seen.add(start);
  while (queue.length) {
    const k = queue.shift()!, p = candidate.get(k)!; order.push(p);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const n = (p.r + dr) * W + p.c + dc;
      if (candidate.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
    }
  }
}
// 길 쪽 방향: 둘레 큰 길 칸들의 무게중심 쪽. 같은 방향을 보는 가로등끼리가 같은 쪽 길가다
const inward = (p: { c: number; r: number }) => {
  let nx = 0, nz = 0;
  for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (wide(p.c + dc, p.r + dr)) { nx += dc; nz += dr; }
  const len = Math.hypot(nx, nz) || 1;
  return { nx: nx / len, nz: nz / len };
};
const placed: { c: number; r: number; nx: number; nz: number; rotation: number }[] = [];

// 1. 벤치·식탁 가로등: 등받이 뒤(facing 반대쪽) 모서리 옆 빈 칸. 맞은편 벤치끼리는 가로등 하나를 나눠 쓴다
const BACK: Record<string, [number, number]> = { down: [0, -1], up: [0, 1], left: [1, 0], right: [-1, 0] };
const standable = (c: number, r: number) => r < gateRow && !obst[r * W + c] && [G.snow, G.snow2, G.plaza].includes(at(c, r)) &&
  !near(c, r, CLEAR_ICE, (x, y) => at(x, y) === G.ice) && !near(c, r, 1, (x, y) => at(x, y) === G.outside || at(x, y) === G.bridge || at(x, y) === G.stage) && !nearTruck(c, r) &&
  !rests.some((o) => c >= o.x / 32 && c < (o.x + o.width) / 32 && r >= o.y / 32 && r < (o.y + o.height) / 32);
let benchLamps = 0;
for (const o of rests) {
  const c0 = o.x / 32, r0 = o.y / 32, c1 = (o.x + o.width) / 32 - 1, r1 = (o.y + o.height) / 32 - 1, cx = (c0 + c1) / 2, cy = (r0 + r1) / 2;
  if (cy >= gateRow) continue;
  if ([...placed, ...e3.lamps.map((l) => ({ c: l.x / 32, r: l.y / 32 }))].some((l) => Math.hypot(l.c - cx, l.r - cy) < BENCH_COVER)) continue;
  const [bx, by] = BACK[String(o.properties?.find((p) => p.name === "facing")?.value)] ?? [0, 0];
  let best: { c: number; r: number; score: number } | null = null;
  for (let r = r0 - 2; r <= r1 + 2; r++) for (let c = c0 - 2; c <= c1 + 2; c++) {
    if (!standable(c, r)) continue;
    // 뒤쪽일수록, 긴 쪽 끝(모서리)일수록, 바로 옆일수록 좋다. 길 칸보다 눈밭
    const back = (c - cx) * bx + (r - cy) * by, side = o.width >= o.height ? Math.abs(c - cx) : Math.abs(r - cy), gap = Math.max(c0 - c, c - c1, r0 - r, r - r1);
    const score = back * 2 + side - gap * 1.5 + ([G.snow, G.snow2].includes(at(c, r)) ? 1 : 0);
    if (!best || score > best.score) best = { c, r, score };
  }
  if (!best) continue;
  placed.push({ c: best.c, r: best.r, nx: 0, nz: 0, rotation: o.width >= o.height ? 0 : 90 });
  benchLamps++;
}

// 2. 큰 길 가로등
for (const p of order) {
  const n = inward(p);
  // 두 팔은 길을 따라 벌린다: 로컬 x(팔) 를 길 방향 (−nz, nx) 에 맞춘다. three.js rotation.y = θ 이면 x 축은 (cosθ, −sinθ)
  const q = { ...p, ...n, rotation: Math.round(Math.atan2(-n.nx, -n.nz) * 180 / Math.PI) };
  const crowded = placed.some((o) => {
    const d = Math.hypot(o.c - q.c, o.r - q.r), sameSide = o.nx * q.nx + o.nz * q.nz > 0.3;
    return d < (sameSide ? SPACING : CLEAR_OTHER);
  });
  if (!crowded) placed.push(q);
}

placed.forEach(({ c, r, rotation }, i) => e3.lamps.push({ name: PREFIX + (i + 1), x: c * 32, y: r * 32, style: "twin", rotation, lift: LIFT }));
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`가로등 ${placed.length}개 (벤치·식탁 ${benchLamps} · 길가 ${placed.length - benchLamps}, 후보 길가 ${candidate.size}칸)`);
