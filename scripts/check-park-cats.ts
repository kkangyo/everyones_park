import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { animalsFromTiled, CAT_ACTIONS, CAT_COATS, collisionGridFromTiled, findPath, isBlockedTile, tileOf, TICK_RATE } from "../packages/shared/src/index";
import { ParkState } from "../apps/server/src/schema/ParkState";
import { CatSystem } from "../apps/server/src/systems/cats";
import { PARK_CATS } from "./lib/park-cats";

const map = JSON.parse(readFileSync("assets/maps/park.json", "utf8"));
const placements = animalsFromTiled(map, "animals", 32).filter(p => p.kind === "cat");
const grid = collisionGridFromTiled(map, "obstacles");
const start = tileOf(map.layers.find((l: { name: string }) => l.name === "spawns").objects[0], 32);
assert.equal(placements.length, PARK_CATS.length);
assert.equal(new Set(placements.map((p) => p.coat)).size, Object.keys(CAT_COATS).length);
assert.equal(placements.filter((p) => CAT_COATS[p.coat as keyof typeof CAT_COATS].longhair).length, 3);
for (const place of placements) {
  assert.ok(findPath(grid, start, tileOf(place.home, 32)), `${place.id}: 입구에서 접근할 수 있어야 함`);
  assert.deepEqual(place.home, { x: PARK_CATS.find((p) => p.name === place.id)!.col * 32 + 16, y: PARK_CATS.find((p) => p.name === place.id)!.row * 32 + 16 });
}
const legacy = structuredClone(map);
delete legacy.layers.find((l: { name: string }) => l.name === "animals").objects[0].properties.find((p: { name: string }) => p.name === "coat").value;
assert.equal(animalsFromTiled(legacy, "animals", 32)[0]!.coat, "tabby");
const invalid = structuredClone(map);
invalid.layers.find((l: { name: string }) => l.name === "animals").objects[0].properties.find((p: { name: string }) => p.name === "coat").value = "unknown";
assert.throws(() => animalsFromTiled(invalid, "animals", 32), /coat/);

// 재현 가능한 5분간의 서버 산책: 장애물·지도 밖으로 나가지 않고 각자 외형을 유지해야 한다.
let seed = 42;
const originalRandom = Math.random;
Math.random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
try {
  const state = new ParkState();
  const cats = new CatSystem(state, placements, grid, () => undefined);
  assert.equal(state.animals.size, PARK_CATS.length);
  const moved = new Set<string>();
  for (let tick = 1; tick <= 300 * TICK_RATE; tick++) {
    cats.tick(tick);
    for (const place of placements) {
      const animal = state.animals.get(place.id)!;
      assert.equal(animal.coat, place.coat);
      assert.ok(Number.isFinite(animal.x) && Number.isFinite(animal.y));
      const tile = tileOf(animal, 32);
      assert.ok(!isBlockedTile(grid, tile.col, tile.row), `${place.id}: 막힌 칸에 진입`);
      assert.ok(CAT_ACTIONS.includes(animal.action as typeof CAT_ACTIONS[number]));
      if (Math.hypot(animal.x - place.home.x, animal.y - place.home.y) > 32) moved.add(place.id);
    }
  }
  assert.equal(moved.size, PARK_CATS.length, "모든 고양이가 자기 구역에서 산책해야 함");
} finally { Math.random = originalRandom; }
console.log(`✓ 고양이 ${PARK_CATS.length}마리 · 장모 3종 · 입구 접근 경로 · 5분간 서버 행동 점검 통과`);
