/**
 * Play ground(놀이마당) 안 대각선 두 곳(오른쪽 위 · 왼쪽 아래)에 눈싸움용 언덕을 쌓는다 (8-9).
 * 지도 editor3d.heights(칸 가운데 높이, m)에 넣는다. 화면의 땅·사람·눈덩이가 모두 이 높이를 따른다.
 * 언덕은 놀이마당 가운데를 막아서는 둔덕 모양(가운데 쪽을 보는 방향으로 길쭉)이라 뒤에 숨거나 꼭대기에서 내려다보며 던질 수 있다.
 * 다시 돌리면 놀이마당 안 높이를 모두 지우고 새로 쌓는다.
 *
 *   pnpm exec tsx scripts/add-playground-hills.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isInSnowPlay, snowPlayZoneFromTiled } from "../packages/shared/src/snowplay";

const FILE = "assets/maps/park.json";
/**
 * 언덕: 놀이마당 타원 안 자리(u, v = 가운데에서 반지름 비율, 화면 아래 = +v), 높이(m), 길이·폭 반지름(칸).
 * 긴 쪽이 놀이마당 가운데를 가로막는 방향이다. top = 꼭대기 평평한 부분 비율
 */
const HILLS = [
  { name: "오른쪽 위", u: 0.36, v: -0.34, height: 1.6, along: 5, across: 3.6, top: 0.3 },
  { name: "왼쪽 아래", u: -0.36, v: 0.34, height: 1.6, along: 5, across: 3.6, top: 0.3 },
];

const map = JSON.parse(readFileSync(FILE, "utf8"));
const zone = snowPlayZoneFromTiled(map);
if (!zone) throw new Error("landmarks 에 snow-meadow 가 없습니다");
const W = map.width, T = map.tilewidth, cx = zone.cx / T, cy = zone.cy / T, rx = zone.rx / T, ry = zone.ry / T;
const heights: Record<string, number> = (map.editor3d.heights ||= {});
// 언덕 자리를 옮겨도 예전 언덕이 남지 않게 놀이마당 안 높이는 모두 지우고 새로 쌓는다
for (const key of Object.keys(heights)) {
  const i = Number(key);
  if (isInSnowPlay(zone, { x: (i % W + 0.5) * T, y: ((i / W | 0) + 0.5) * T })) delete heights[key];
}

for (const h of HILLS) {
  const hx = cx + h.u * rx, hy = cy + h.v * ry;
  // 긴 축 = 언덕에서 놀이마당 가운데를 보는 방향에 수직
  const toCenter = Math.atan2(cy - hy, cx - hx), ax = Math.cos(toCenter + Math.PI / 2), ay = Math.sin(toCenter + Math.PI / 2);
  let tiles = 0;
  for (let r = Math.floor(hy - h.along - 1); r <= Math.ceil(hy + h.along + 1); r++) for (let c = Math.floor(hx - h.along - 1); c <= Math.ceil(hx + h.along + 1); c++) {
    const dx = c + 0.5 - hx, dy = r + 0.5 - hy, a = dx * ax + dy * ay, b = -dx * ay + dy * ax;
    const d = Math.hypot(a / h.along, b / h.across), key = String(r * W + c);
    if (d >= 1) continue;
    // 꼭대기는 평평하게, 둘레는 코사인으로 땅에 부드럽게 닿게
    const k = d <= h.top ? 1 : 0.5 * (1 + Math.cos(Math.PI * (d - h.top) / (1 - h.top)));
    const v = Math.round(h.height * k * 100) / 100;
    if (v > 0) { heights[key] = v; tiles++; }
  }
  console.log(`언덕 ${h.name}: 가운데 (${hx.toFixed(1)}, ${hy.toFixed(1)}) · 높이 ${h.height}m · ${tiles}칸`);
}
writeFileSync(FILE, JSON.stringify(map));
