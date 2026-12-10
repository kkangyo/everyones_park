/**
 * 고양이·강아지 처음 자리를 공원 전체에 고르게 다시 정한다. 입구 앞 광장(입구 문 줄 남쪽, 입구 둘레)에는 두지 않는다.
 * 1. 후보 칸: 공원 안, 걸을 수 있고 둘레 3×3 이 트였고, 시작 위치에서 걸어갈 수 있는 칸 (물·입구 광장 제외)
 * 2. 후보 칸을 동물 수만큼 구역으로 고르게 나누고(k-평균, 가장 먼 점부터 시작) 구역 가운데에서 가장 가까운 후보 칸에 한 마리씩
 * 3. 강아지는 그 자리들 가운데 서로 가장 먼 곳들에, 나머지는 고양이
 * 지도 animals 레이어와 명단(scripts/lib/park-cats.ts · park-dogs.ts 의 col·row)을 함께 바꾼다.
 *
 *   pnpm exec tsx scripts/spread-park-animals.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { collisionGridFromTiled, findPath, isBlockedTile, tileOf } from "../packages/shared/src/index";

const FILE = "assets/maps/park.json", LISTS = ["scripts/lib/park-cats.ts", "scripts/lib/park-dogs.ts"];
const OUTSIDE = 6, ICE = 5, BRIDGE = 15; // ground 타일 gid
/** 입구 광장: landmarks "entrance" 에서 이 반지름(칸) 안이면서 입구 문 줄보다 남쪽 (scripts/decorate-entrance.ts) */
const ENTRANCE_RADIUS = 30;

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W = map.width, H = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, grid = collisionGridFromTiled(map, "obstacles");
const start = tileOf(layer("spawns").objects.find((o: { name: string }) => o.name === "entrance"), 32);
const entrance = layer("landmarks").objects.find((o: { name: string }) => o.name === "entrance");
const gate = layer("entrance-design")?.objects?.find((o: { type: string }) => o.type === "entrance-gate");
const gateRow = gate ? Math.floor(gate.y / 32) : -1;

// 시작 위치에서 걸어갈 수 있는 칸
const reach = new Uint8Array(W * H), queue = [start.row * W + start.col];
reach[queue[0]!] = 1;
for (let n = 0; n < queue.length; n++) {
  const i = queue[n]!, c = i % W, r = (i / W) | 0;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cc = c + dc!, rr = r + dr!;
    if (!isBlockedTile(grid, cc, rr) && !reach[rr * W + cc]) { reach[rr * W + cc] = 1; queue.push(rr * W + cc); }
  }
}
const inEntrance = (c: number, r: number) => gateRow >= 0 && r >= gateRow && Math.hypot(c + 0.5 - entrance.x / 32, r + 0.5 - entrance.y / 32) <= ENTRANCE_RADIUS;
const open = (c: number, r: number) => {
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const cc = c + dc, rr = r + dr, g = ground[rr * W + cc];
    if (isBlockedTile(grid, cc, rr) || g === OUTSIDE || g === ICE || g === BRIDGE) return false;
  }
  return true;
};
const cand: [number, number][] = [];
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (reach[r * W + c] && open(c, r) && !inEntrance(c, r)) cand.push([c, r]);

const animals: { name: string; properties: { name: string; value: unknown }[]; x: number; y: number }[] = layer("animals").objects;
const kindOf = (o: (typeof animals)[number]) => o.properties.find((p) => p.name === "kind")?.value;
const K = animals.length, d2 = (a: [number, number], b: [number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

// 가장 먼 점부터 K 개를 고른 뒤 k-평균으로 구역을 고르게
const centers: [number, number][] = [cand[Math.floor(cand.length / 2)]!];
while (centers.length < K) centers.push(cand.reduce((best, p) => (Math.min(...centers.map((q) => d2(p, q))) > Math.min(...centers.map((q) => d2(best, q))) ? p : best)));
for (let iter = 0; iter < 40; iter++) {
  const sum = centers.map(() => [0, 0, 0]);
  for (const p of cand) { let k = 0; centers.forEach((q, j) => { if (d2(p, q) < d2(p, centers[k]!)) k = j; }); sum[k]![0] += p[0]; sum[k]![1] += p[1]; sum[k]![2]++; }
  sum.forEach(([x, y, n], j) => { if (n) centers[j] = [x! / n!, y! / n!]; });
}
// 구역 가운데에서 가장 가까운 후보 칸 (이미 고른 칸과 겹치지 않게)
const spots: [number, number][] = [];
for (const q of centers) spots.push(cand.filter((p) => !spots.some((s) => s[0] === p[0] && s[1] === p[1])).reduce((best, p) => (d2(p, q) < d2(best, q) ? p : best)));

// 강아지: 서로 가장 먼 자리부터
const dogs = animals.filter((o) => kindOf(o) === "dog"), cats = animals.filter((o) => kindOf(o) !== "dog");
const dogSpots: number[] = [];
for (const _ of dogs) {
  let best = -1, bestD = -1;
  spots.forEach((s, j) => { if (dogSpots.includes(j)) return; const d = dogSpots.length ? Math.min(...dogSpots.map((k) => d2(s, spots[k]!))) : d2(s, [W / 2, H / 2]); if (d > bestD) { bestD = d; best = j; } });
  dogSpots.push(best);
}
const catSpots = spots.map((_, j) => j).filter((j) => !dogSpots.includes(j));
const placed = new Map<string, [number, number]>();
dogs.forEach((o, k) => placed.set(o.name, spots[dogSpots[k]!]!));
cats.forEach((o, k) => placed.set(o.name, spots[catSpots[k]!]!));

for (const o of animals) {
  const [c, r] = placed.get(o.name)!;
  if (!findPath(grid, start, { col: c, row: r })) throw new Error(`${o.name}: 시작 위치에서 갈 수 없는 자리 (${c},${r})`);
  o.x = c * 32 + 16; o.y = r * 32 + 16;
  console.log(`${o.name.padEnd(16)} (${c},${r})`);
}
writeFileSync(FILE, JSON.stringify(map));
// 명단의 col·row 도 같은 자리로
for (const file of LISTS) {
  let src = readFileSync(file, "utf8");
  for (const [name, [c, r]] of placed) src = src.replace(new RegExp(`(name: "${name}"[^}]*?col: )\\d+(, row: )\\d+`), `$1${c}$2${r}`);
  writeFileSync(file, src);
}
console.log(`후보 ${cand.length}칸 · ${K}마리 (강아지 ${dogs.length}) · 입구 광장 제외`);
