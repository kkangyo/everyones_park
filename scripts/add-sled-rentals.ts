/**
 * 얼어붙은 호수 양 끝 물가에 썰매 대여소(apps/client/park3d/sled-rental.js) 두 곳을 둔다.
 * 지도 landmarks 에 sled-north(북쪽 연못 위 끝)·sled-south(남쪽 연못 아래 끝)를 넣고 (미니맵·지금 위치에 "썰매 대여소"),
 * 오두막이 서는 칸은 obstacles = wall 로 막는다. 오두막 둘레 CLEAR 칸 안의 나무는 없앤다 (대여소가 잘 보이고 앞마당이 트이게).
 * facing 은 얼음 쪽(썰매를 놓으면 보는 쪽), front 는 오두막 정면(카운터)이 보는 쪽 = 호수 반대쪽(바깥 길 쪽).
 * accessX·Y 는 카운터 앞 땅(빌리러 서는 자리, 내리면 서는 자리),
 * boardX·boardY 는 썰매를 탈 때 썰매를 놓는 얼음 위 자리 (8-13 에서 씀).
 * 다시 돌려도 같다 (있던 대여소 점은 고쳐 쓴다).
 *
 *   pnpm exec tsx scripts/add-sled-rentals.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "assets/maps/park.json";
const WALL = 10; // obstacles 타일 gid (tileset placeholder)
const TREE = 7;
const ICE = 5; // ground 타일 gid
const CLEAR = 3.5; // 칸
// [이름, 오두막 왼쪽 위 칸 x·y, 가로·세로 칸 수, 얼음 쪽, 오두막 정면, 카운터 앞 자리(칸), 썰매 놓는 자리(칸)]
const RENTALS = [
  { name: "sled-north", label: "북쪽 썰매 대여소", x: 100, y: 63, w: 3, h: 2, facing: "down", front: "up", access: [101.5, 61.5], board: [101.5, 69.5] },
  { name: "sled-south", label: "남쪽 썰매 대여소", x: 102, y: 135, w: 3, h: 2, facing: "up", front: "down", access: [103.5, 137.5], board: [102.5, 130.5] },
] as const;

const map = JSON.parse(readFileSync(FILE, "utf8"));
const W = map.width, T = map.tilewidth;
const layer = (name: string) => map.layers.find((l: { name: string }) => l.name === name);
const ground: number[] = layer("ground").data, obst: number[] = layer("obstacles").data;
const landmarks: { name: string; [key: string]: unknown }[] = layer("landmarks").objects;
let blocked = 0, cleared = 0;
for (const r of RENTALS) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const [bx, by] = r.board;
  if (ground[Math.floor(by) * W + Math.floor(bx)] !== ICE) throw new Error(`${r.name}: 썰매 놓는 자리 (${bx}, ${by}) 가 얼음이 아닙니다`);
  for (let y = Math.floor(cy - CLEAR); y <= Math.ceil(cy + CLEAR); y++) for (let x = Math.floor(cx - CLEAR); x <= Math.ceil(cx + CLEAR); x++) {
    const i = y * W + x;
    if (obst[i] === TREE && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < CLEAR) { obst[i] = 0; cleared++; }
  }
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const i = y * W + x;
    if (ground[i] === ICE) throw new Error(`${r.name}: 오두막 칸 (${x}, ${y}) 이 얼음입니다`);
    if (obst[i] !== WALL) { obst[i] = WALL; blocked++; }
  }
  const object = {
    id: 0, name: r.name, type: "sled-rental", x: cx * T, y: cy * T, width: 0, height: 0, rotation: 0, visible: true, point: true,
    properties: [
      { name: "label", type: "string", value: r.label },
      { name: "facing", type: "string", value: r.facing },
      { name: "front", type: "string", value: r.front },
      { name: "accessX", type: "float", value: r.access[0] * T },
      { name: "accessY", type: "float", value: r.access[1] * T },
      { name: "boardX", type: "float", value: bx * T },
      { name: "boardY", type: "float", value: by * T },
    ],
  };
  const old = landmarks.findIndex((o) => o.name === r.name);
  if (old >= 0) landmarks[old] = { ...object, id: landmarks[old].id };
  else { object.id = map.nextobjectid++; landmarks.push(object); }
}
writeFileSync(FILE, JSON.stringify(map) + "\n");
console.log(`썰매 대여소 ${RENTALS.length}곳: ${blocked}칸 막음 · 나무 ${cleared}그루 없앰`);
