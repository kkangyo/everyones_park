/**
 * 공원 가운데 큰 크리스마스 트리(apps/client/park3d/christmas-tree.js, 지도 landmarks "central-garden" 자리) 밑동 둘레를 막는다.
 * 트리 아래 가지는 반지름 약 6m 까지 퍼지므로, 가운데에서 RADIUS 칸 안의 빈 칸을 obstacles = wall 로 막아 캐릭터가 가지 속으로 걸어 들어가지 않게 한다.
 * wall 은 공원 안쪽에서는 아무것도 그리지 않는 막힌 칸이다 (world.js 는 공원 밖 wall 에만 숲 나무를 심는다). 눈덩이도 트리에 막힌다.
 * 다시 돌려도 같다 (이미 막힌 칸은 그대로).
 *
 *   pnpm exec tsx scripts/add-christmas-tree.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/maps/park.json";
const WALL = 10; // obstacles 타일 gid (tileset placeholder)
const RADIUS = 5.2; // 칸

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W = map.width, H = map.height, T = map.tilewidth;
const obst: number[] = map.layers.find((l: { name: string }) => l.name === "obstacles").data;
const at = map.layers.find((l: { name: string }) => l.name === "landmarks")?.objects?.find((o: { name: string }) => o.name === "central-garden");
if (!at) throw new Error("landmarks 에 central-garden 이 없습니다");
const cx = at.x / T, cy = at.y / T;
let added = 0;
for (let y = Math.floor(cy - RADIUS); y <= Math.ceil(cy + RADIUS); y++) for (let x = Math.floor(cx - RADIUS); x <= Math.ceil(cx + RADIUS); x++) {
  if (x < 0 || y < 0 || x >= W || y >= H || Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > RADIUS) continue;
  if (!obst[y * W + x]) { obst[y * W + x] = WALL; added++; }
}
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`크리스마스 트리 (${cx}, ${cy}) 둘레 ${RADIUS}칸: ${added}칸 막음`);
