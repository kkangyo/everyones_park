/**
 * Play ground(놀이마당 타원) 둘레에 울타리 칸(obstacles = fence)을 두른다 (8-8).
 * 타원 안 칸 중 상하좌우 이웃이 타원 밖인 가장 바깥 한 줄이 울타리다. 나무·바위처럼 이미 막힌 칸은 그대로 두고,
 * 동서남북 입구(GATES)는 비워 둔다. 다시 돌리면 이전에 두른 울타리를 지우고 새로 두른다.
 * 화면(apps/client/park3d/world.js)은 이 둘레의 울타리 칸을 타원을 따라 이어진 귀여운 울타리로 그린다.
 *
 *   pnpm exec tsx scripts/add-playground-fence.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { playgroundFenceRing, snowPlayZoneFromTiled } from "../packages/shared/src/snowplay";

const FILE = "assets/maps/park.json";
const FENCE = 8, PATH = 3, PLAZA = 4, BRIDGE = 15; // obstacles · ground 타일 gid (tileset placeholder)
/** 입구: 타원 가운데에서 본 방향(라디안, 화면 아래 = +y)과 너비(칸) */
const GATES = [
  { name: "서", angle: Math.PI, width: 3 },
  { name: "동", angle: 0, width: 3 },
  { name: "남", angle: Math.PI / 2, width: 3 },
  { name: "북", angle: -Math.PI / 2 - 0.12, width: 3 }, // 바로 북쪽 (104,8) 에 나무가 있어 조금 서쪽으로
];

const map = JSON.parse(readFileSync(FILE, "utf8"));
const zone = snowPlayZoneFromTiled(map);
if (!zone) throw new Error("landmarks 에 snow-meadow 가 없습니다");
const W = map.width, T = map.tilewidth;
const ground: number[] = map.layers.find((l: { name: string }) => l.name === "ground").data;
const obst: number[] = map.layers.find((l: { name: string }) => l.name === "obstacles").data;

const ring = playgroundFenceRing(zone, W, map.height, T);
for (const i of ring) if (obst[i] === FENCE) obst[i] = 0;

// 입구마다 그 방향에 가장 가까운 둘레 칸부터 너비만큼 비운다
const cx = zone.cx / T, cy = zone.cy / T, rx = zone.rx / T, ry = zone.ry / T;
const angleOf = (i: number) => Math.atan2(((i / W | 0) + 0.5 - cy) / ry, (i % W + 0.5 - cx) / rx);
const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const open = new Set<number>();
for (const g of GATES) {
  const near = [...ring].sort((a, b) => gap(angleOf(a), g.angle) - gap(angleOf(b), g.angle)).slice(0, g.width);
  near.forEach((i) => open.add(i));
  console.log(`입구 ${g.name}: ${near.map((i) => `(${i % W},${i / W | 0})`).join(" ")}`);
}

let added = 0;
const onWalk: string[] = [];
for (const i of ring) {
  if (open.has(i) || obst[i] !== 0) continue;
  if ([PATH, PLAZA, BRIDGE].includes(ground[i])) onWalk.push(`(${i % W},${i / W | 0})`);
  obst[i] = FENCE; added++;
}
writeFileSync(FILE, JSON.stringify(map));
console.log(`울타리 ${added}칸 (둘레 ${ring.size}칸 중 입구 ${open.size}칸 · 이미 막힌 칸 제외)`);
if (onWalk.length) console.log(`길·광장 위 울타리 칸: ${onWalk.join(" ")}`);
