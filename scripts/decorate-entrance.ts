/**
 * 남쪽 입구 광장(캐릭터가 처음 생기는 곳)을 다듬는다.
 * - 공원 경계(입구 울타리, apps/client/park3d/world.js ENTRANCE_FENCE) 안쪽에 붙은 나무를 걷어낸다
 * - 시작 자리 주변에 작은 나무(눈 얹힌 어린 침엽수·자작나무)와 벤치 두 개를 놓는다
 * - 입구 앞 광장과 공원 안을 낮은 담(obstacles = fence)으로 나누고, 주 통로 위에 입구 문(entrance-design 레이어 "entrance-gate")을 둔다.
 *   담은 광장 북쪽 가장자리를 따라 서쪽 공원 경계에서 동쪽 큰 울타리 끝 덤불까지 이어져, 문으로만 드나든다
 * - 담 안 광장 바닥은 눈 쌓인 갈색 벽돌(PLAZA_STYLE), 문 아래 문턱은 밝은 판석(GATE_STYLE)으로 공원 길과 다르게 깐다 (editor3d.groundStyles)
 * - 공원 표지석(entrance-design "entrance-stone")은 광장 쪽 입구 문 앞 왼쪽(STONE)에, 시작 위치(spawns "entrance")는 광장 한가운데에 둔다
 *   (광장 땅은 화면에서 평평하게 고른다: park3d/world.js 입구 광장 평지)
 * 다시 돌려도 같은 결과가 되도록 칸을 직접 정한다.
 *
 *   pnpm exec tsx scripts/decorate-entrance.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/maps/park.json";
const TREE = 7, FENCE = 8, ROCK = 9, BENCH_DOWN = 11, BENCH_UP = 12, GARDEN = 14, OUTSIDE = 6; // obstacles · ground 타일 gid (tileset placeholder)
/** 입구 울타리 구역: landmarks "entrance" 점에서 이 반지름(칸) 안의 공원 경계 (world.js 와 같은 값) */
const FENCE_RADIUS = 30;
/** 울타리에서 이 칸 수 안의 나무는 걷어낸다 */
const CLEAR = 4;
/** 작은 나무: 칸, 종류, 크기 */
const SMALL_TREES: [number, number, string, number][] = [
  [57, 162, "spruce", 0.5], [59, 166, "pine", 0.55], [63, 167, "bare3", 0.6],
  [68, 167, "spruce", 0.5], [73, 166, "pine", 0.55], [76, 162, "bare3", 0.6],
];
/** 낮은 담이 지나는 꺾은선 (칸). 문 양옆에서 끊긴다: 서쪽 경계 (35,164) 옆 → 광장 북쪽 156행 → 문 → 동쪽 덤불 (91,159) 옆 */
const DIVIDER: [number, number][][] = [[[36, 164], [44, 156], [59, 156]], [[65, 156], [88, 156], [90, 158]]];
/** 입구 문: 담이 끊긴 156행 60~64열 위 */
const GATE = { col: 60, row: 156, width: 5 };
/** 공원 표지석 자리 (왼쪽 끝 칸, 가로 3칸): 광장 쪽 입구 문 앞 왼쪽, 담 바로 남쪽 */
const STONE = { col: 56, row: 157 };
/** 광장·문턱 바닥 무늬 (park3d/ground.js styles id) */
const PLAZA_STYLE = "brick-brown-snow", GATE_STYLE = "stone-light", PLAZA = 4;
/** 벤치 (두 칸, 북쪽 = 공원 안쪽을 본다) */
const BENCHES = [{ name: "bench-entrance-3", col: 60, row: 166 }, { name: "bench-entrance-4", col: 70, row: 166 }];

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W = map.width, H = map.height;
const layer = (n: string) => map.layers.find((l: { name: string }) => l.name === n);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const e3 = map.editor3d as { trees: Record<string, string>; treeScales?: Record<string, number> };
e3.treeScales ||= {};
const entrance = layer("landmarks").objects.find((o: { name: string }) => o.name === "entrance");
const ex = entrance.x / 32, ey = entrance.y / 32;

// 울타리가 서는 경계: 공원 밖 칸 중 상하좌우에 공원 안 칸이 있는 것
const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < W && r < H && ground[r * W + c] !== OUTSIDE;
const fence: [number, number][] = [];
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
  if (inside(c, r) || Math.hypot(c + 0.5 - ex, r + 0.5 - ey) > FENCE_RADIUS) continue;
  if (inside(c + 1, r) || inside(c - 1, r) || inside(c, r + 1) || inside(c, r - 1)) fence.push([c, r]);
}
let removed = 0;
for (let i = 0; i < obst.length; i++) {
  if (obst[i] !== TREE) continue;
  const c = i % W, r = (i / W) | 0;
  if (SMALL_TREES.some(([tc, tr]) => tc === c && tr === r) || !fence.some(([fc, fr]) => Math.hypot(fc - c, fr - r) <= CLEAR)) continue;
  obst[i] = 0; delete e3.trees[i]; delete e3.treeScales[i]; removed++;
}
const put = (c: number, r: number, gid: number) => {
  const i = r * W + c;
  if (!inside(c, r) || (obst[i] !== 0 && obst[i] !== gid)) throw new Error(`(${c},${r}) 에 놓을 수 없습니다 (obstacles ${obst[i]})`);
  obst[i] = gid;
};
for (const [c, r, kind, s] of SMALL_TREES) { put(c, r, TREE); e3.trees[r * W + c] = kind; e3.treeScales[r * W + c] = s; }
// 낮은 담: 꺾은선을 8방향으로 이어 칸을 채운다 (대각선으로 맞닿은 칸 사이도 지나갈 수 없다). 나무·덤불이 이미 있는 칸은 그대로
let wall = 0;
for (const line of DIVIDER) for (let k = 1; k < line.length; k++) {
  const [c0, r0] = line[k - 1]!, [c1, r1] = line[k]!, n = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0));
  for (let s = 0; s <= n; s++) {
    const c = Math.round(c0 + (c1 - c0) * s / n), r = Math.round(r0 + (r1 - r0) * s / n), i = r * W + c;
    // 담 줄에 걸린 나무는 걷어내고 담을 잇는다 (덤불·바위 등은 그대로)
    if (obst[i] === TREE) { obst[i] = 0; delete e3.trees[i]; delete e3.treeScales![i]; removed++; }
    if (obst[i] === 0) { put(c, r, FENCE); wall++; }
  }
}
const design = layer("entrance-design");
design.objects = design.objects.filter((o: { type: string }) => o.type !== "entrance-gate");
design.objects.push({ id: map.nextobjectid++, name: "entrance-gate", type: "entrance-gate", x: GATE.col * 32, y: GATE.row * 32, width: GATE.width * 32, height: 32, rotation: 0, visible: true });
// 표지석: 예전 자리 칸(바위)을 비우고 새 자리로 옮긴다
const stone = design.objects.find((o: { type: string }) => o.type === "entrance-stone");
const stoneCols = Math.round(stone.width / 32);
for (let k = 0; k < stoneCols; k++) { const i = Math.round(stone.y / 32) * W + Math.round(stone.x / 32) + k; if (obst[i] === ROCK) obst[i] = 0; }
Object.assign(stone, { x: STONE.col * 32, y: STONE.row * 32 });
for (let k = 0; k < stoneCols; k++) put(STONE.col + k, STONE.row, ROCK);
// 바닥: 시작 위치에서 문 줄(GATE.row)을 넘지 않고 닿는 광장 칸은 벽돌, 문 칸은 판석
const styles: Record<string, string> = ((map.editor3d as { groundStyles?: Record<string, string> }).groundStyles ||= {});
const spawnAt = layer("spawns").objects.find((o: { name: string }) => o.name === "entrance");
const yard = new Uint8Array(W * H), todo = [Math.floor(spawnAt.y / 32) * W + Math.floor(spawnAt.x / 32)];
yard[todo[0]!] = 1;
for (let n = 0; n < todo.length; n++) {
  const i = todo[n]!, c = i % W, r = (i / W) | 0;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cc = c + dc!, rr = r + dr!, j = rr * W + cc;
    if (rr > GATE.row && inside(cc, rr) && !yard[j] && (obst[j] === 0 || obst[j] === TREE || obst[j] === BENCH_UP || obst[j] === BENCH_DOWN)) { yard[j] = 1; todo.push(j); }
  }
}
let paved = 0;
for (let i = 0; i < W * H; i++) if (yard[i] && ground[i] === PLAZA) { styles[i] = PLAZA_STYLE; paved++; }
for (let c = GATE.col; c < GATE.col + GATE.width; c++) styles[GATE.row * W + c] = GATE_STYLE;
// 시작 위치: 벽돌 광장 칸들의 한가운데에서 가장 가까운 빈 광장 칸 가운데
let sx = 0, sy = 0, sn = 0;
for (let i = 0; i < W * H; i++) if (yard[i] && ground[i] === PLAZA) { sx += i % W; sy += (i / W) | 0; sn++; }
sx /= sn; sy /= sn;
let best = -1;
for (let i = 0; i < W * H; i++) if (yard[i] && ground[i] === PLAZA && obst[i] === 0 && (best < 0 || Math.hypot(i % W - sx, ((i / W) | 0) - sy) < Math.hypot(best % W - sx, ((best / W) | 0) - sy))) best = i;
Object.assign(spawnAt, { x: (best % W + 0.5) * 32, y: (((best / W) | 0) + 0.5) * 32 });
const seats = layer("seats");
for (const b of BENCHES) {
  put(b.col, b.row, BENCH_UP); put(b.col + 1, b.row, BENCH_UP);
  seats.objects = seats.objects.filter((o: { name: string }) => o.name !== b.name);
  seats.objects.push({
    id: map.nextobjectid++, name: b.name, type: "seat", x: b.col * 32, y: b.row * 32, width: 64, height: 32, rotation: 0, visible: true,
    properties: [{ name: "kind", type: "string", value: "bench" }, { name: "slots", type: "int", value: 2 }, { name: "facing", type: "string", value: "up" }],
  });
}
// 걷어낸 자리나 담 때문에 갇혀 갈 수 없게 된 칸은 덤불로 채운다 (시작 위치에서 닿는 칸만 빈 땅으로 둔다)
const spawn = layer("spawns").objects.find((o: { name: string }) => o.name === "entrance");
const reach = new Uint8Array(W * H), queue = [Math.floor(spawn.y / 32) * W + Math.floor(spawn.x / 32)];
reach[queue[0]!] = 1;
for (let n = 0; n < queue.length; n++) {
  const i = queue[n]!, c = i % W, r = (i / W) | 0;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cc = c + dc!, rr = r + dr!, j = rr * W + cc;
    if (cc >= 0 && rr >= 0 && cc < W && rr < H && !reach[j] && obst[j] === 0) { reach[j] = 1; queue.push(j); }
  }
}
let filled = 0;
for (let i = 0; i < obst.length; i++) if (obst[i] === 0 && inside(i % W, (i / W) | 0) && !reach[i]) { obst[i] = GARDEN; filled++; }

writeFileSync(FILE, JSON.stringify(map));
console.log(`울타리 경계 ${fence.length}칸 · 걷어낸 나무 ${removed}그루 (갇힌 ${filled}칸은 덤불) · 작은 나무 ${SMALL_TREES.length}그루 · 벤치 ${BENCHES.length}개 · 낮은 담 ${wall}칸 · 입구 문 1개 · 벽돌 바닥 ${paved}칸 · 시작 위치 (${best % W},${(best / W) | 0})`);
