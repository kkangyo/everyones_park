/** 명단에 있는데 지도에 아직 없는 고양이만 추가한다. 이미 있는 고양이(지도 편집기로 옮긴 자리 포함)와 다른 편집은 그대로 둔다. */
import { readFileSync, writeFileSync } from "node:fs";
import { collisionGridFromTiled, isBlockedTile, findPath, tileOf } from "../packages/shared/src/index";
import { PARK_CATS } from "./lib/park-cats";
const file = "assets/maps/park.json", map = JSON.parse(readFileSync(file, "utf8"));
const grid = collisionGridFromTiled(map, "obstacles"), layer = map.layers.find((l: { name: string }) => l.name === "animals");
const start = tileOf(map.layers.find((l: { name: string }) => l.name === "spawns").objects[0], 32);
const present = new Set(layer.objects.map((o: { name: string }) => o.name));
let id = Math.max(...map.layers.flatMap((l: { objects?: { id: number }[] }) => (l.objects ?? []).map((o) => o.id))) + 1;
for (const c of PARK_CATS) {
  if (present.has(c.name)) continue;
  let spot: { col: number; row: number } | undefined;
  for (let r = 0; r < 10 && !spot; r++) for (let dr = -r; dr <= r && !spot; dr++) for (let dc = -r; dc <= r; dc++) {
    const q = { col: c.col + dc, row: c.row + dr };
    if (q.col >= 0 && q.row >= 0 && q.col < grid.cols && q.row < grid.rows && !isBlockedTile(grid, q.col, q.row) && findPath(grid, start, q)) { spot = q; break; }
  }
  if (!spot) throw new Error(`No reachable cat home: ${c.name}`);
  if (spot.col !== c.col || spot.row !== c.row) throw new Error(`${c.name}: (${c.col},${c.row}) 은 막혀 있습니다. 가까운 빈 칸 (${spot.col},${spot.row}) 으로 명단을 고쳐 주세요`);
  layer.objects.push({ id: id++, name: c.name, type: "animal", point: true, x: spot.col * 32 + 16, y: spot.row * 32 + 16, width: 0, height: 0, rotation: 0, visible: true, properties: [
    { name: "kind", type: "string", value: "cat" }, { name: "label", type: "string", value: c.label }, { name: "coat", type: "string", value: c.coat }, { name: "roam", type: "int", value: c.roam }, { name: "boldness", type: "float", value: c.boldness },
  ] });
  console.log(c.name, spot);
}
map.nextobjectid = Math.max(map.nextobjectid ?? 0, id);
writeFileSync(file, JSON.stringify(map) + "\n");
