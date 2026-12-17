/**
 * 공원 가운데 큰 크리스마스 트리(apps/client/park3d/christmas-tree.js, 지도 landmarks "central-garden" 자리) 밑동 둘레를 막는다.
 * 트리 아래 가지는 반지름 약 6m 까지 퍼지므로, 가운데에서 RADIUS 칸 안의 빈 칸을 obstacles = wall 로 막아 캐릭터가 가지 속으로 걸어 들어가지 않게 한다.
 * wall 은 공원 안쪽에서는 아무것도 그리지 않는 막힌 칸이다 (world.js 는 공원 밖 wall 에만 숲 나무를 심는다). 눈덩이도 트리에 막힌다.
 * 트리 옆 선물 상자 더미(christmas-tree.js GIFTS)도 같은 자리를 막는다.
 * 트리 둘레 CLEAR 칸 안의 생울타리 덤불(obstacles = garden)은 없앤다 (트리·선물 상자가 잘 보이게. 바닥 눈은 그대로).
 * 다시 돌려도 같다 (이미 막힌 칸은 그대로).
 *
 *   pnpm exec tsx scripts/add-christmas-tree.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/maps/park.json";
const WALL = 10; // obstacles 타일 gid (tileset placeholder)
const GARDEN = 14;
const RADIUS = 5.2; // 칸
const CLEAR = 16; // 칸
// 선물 상자: [앞(지도 아래쪽)에서 오른쪽으로 돈 각도(라디안), 트리 가운데에서 거리(칸), 막을 반지름(칸)] — christmas-tree.js GIFTS 의 각도·거리와 같게
const GIFTS = [[0.6, 8.3, 3.2], [0.6 + Math.PI, 8.3, 3.2]];

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W = map.width, H = map.height, T = map.tilewidth;
const obst: number[] = map.layers.find((l: { name: string }) => l.name === "obstacles").data;
const at = map.layers.find((l: { name: string }) => l.name === "landmarks")?.objects?.find((o: { name: string }) => o.name === "central-garden");
if (!at) throw new Error("landmarks 에 central-garden 이 없습니다");
const cx = at.x / T, cy = at.y / T;
let added = 0, cleared = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (obst[y * W + x] === GARDEN && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < CLEAR) { obst[y * W + x] = 0; cleared++; }
}
function block(ox: number, oy: number, radius: number) {
  for (let y = Math.floor(oy - radius); y <= Math.ceil(oy + radius); y++) for (let x = Math.floor(ox - radius); x <= Math.ceil(ox + radius); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H || Math.hypot(x + 0.5 - ox, y + 0.5 - oy) > radius) continue;
    if (!obst[y * W + x]) { obst[y * W + x] = WALL; added++; }
  }
}
block(cx, cy, RADIUS);
for (const [angle, dist, radius] of GIFTS) block(cx + Math.sin(angle) * dist, cy + Math.cos(angle) * dist, radius);
// 트리와 선물 상자 사이에 갇혀 아무도 못 가는 빈칸(상하좌우가 다 막힘)도 막는다
const blocked = (x: number, y: number) => x < 0 || y < 0 || x >= W || y >= H || !!obst[y * W + x];
const reach = RADIUS + Math.max(0, ...GIFTS.map(([, dist, radius]) => dist + radius)) + 1;
for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
  if (!blocked(x, y) && blocked(x - 1, y) && blocked(x + 1, y) && blocked(x, y - 1) && blocked(x, y + 1)) { obst[y * W + x] = WALL; added++; }
}
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`크리스마스 트리 (${cx}, ${cy}) 둘레 ${RADIUS}칸 · 선물 상자 ${GIFTS.length}곳: ${added}칸 막음 · 덤불 ${cleared}칸 없앰`);
