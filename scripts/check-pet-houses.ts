/**
 * 동물 쉼터 검사: 실제 공원 지도(assets/maps/park.json)에서 사람 없이 고양이·강아지를 오래 돌려 본다.
 * - 6채 모두 근처 동물이 잘 때 들어가 자는지 (방 하나에 한 마리)
 * - 안에서는 그 크기의 수면 자리에 있고, 나오면 문 앞(빈 칸)에서 기지개를 켜는지
 * - 밖에 있는 동물은 막힌 칸(집 칸 포함)에 서 있지 않은지
 *
 *   pnpm exec tsx scripts/check-pet-houses.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { animalsFromTiled, collisionGridFromTiled, isBlockedTile, petHouseRooms, petHouseSize, petHousesFromTiled, petHouseToMap, seatsFromTiled, TICK_RATE, tileOf } from "../packages/shared/src/index";
import { ParkState, PlayerState } from "../apps/server/src/schema/ParkState";
import { CatSystem } from "../apps/server/src/systems/cats";
import { DogSystem } from "../apps/server/src/systems/dogs";
import { PetHouseRooms } from "../apps/server/src/systems/petHouses";

const map = JSON.parse(readFileSync("assets/maps/park.json", "utf8"));
const grid = collisionGridFromTiled(map, "obstacles"), animals = animalsFromTiled(map, "animals", map.tilewidth), houses = petHousesFromTiled(map);
assert.equal(houses.length, 6, "지도에 쉼터 6채");
const rooms = petHouseRooms(houses, grid.tileSize);
for (const r of rooms) {
  for (const q of [r.approach, r.front]) { const t = tileOf(q, grid.tileSize); assert.ok(!isBlockedTile(grid, t.col, t.row), `${r.key}: 문 앞이 빈 칸`); }
  const c = tileOf(r.house, grid.tileSize);
  assert.ok(isBlockedTile(grid, c.col, c.row), `${r.key}: 집 가운데 칸은 막힘`);
}

const MINUTES = Number(process.env.MINUTES ?? 40);
const state = new ParkState(), shared = new PetHouseRooms(houses, grid.tileSize);
const cats = new CatSystem(state, animals, grid, () => undefined, () => 0, () => undefined, seatsFromTiled(map, "seats"), () => false, shared);
const dogs = new DogSystem(state, animals, grid, () => 0, () => undefined, () => false, shared);
const used = new Map<string, Set<string>>(), wasIn = new Map<string, string>();
let exits = 0;
for (let t = 1; t <= MINUTES * 60 * TICK_RATE; t++) {
  cats.tick(t); dogs.tick(t);
  const inRoom = new Map<string, string>();
  for (const [id, a] of state.animals) {
    if (a.house) {
      assert.ok(!inRoom.has(a.house), `${a.house}: 한 방에 두 마리 (${inRoom.get(a.house)}, ${id})`);
      inRoom.set(a.house, id);
      const room = rooms.find((r) => r.key === a.house)!, spot = room.room.sleep[petHouseSize(a.kind, a.coat)]!;
      const at = petHouseToMap(room.house, spot.at[0], spot.at[2], grid.tileSize);
      assert.ok(Math.hypot(a.x - at.x, a.y - at.y) < 0.5, `${id}: 쉼터 안 수면 자리`);
      assert.equal(a.action, "sleep", `${id}: 쉼터 안에서는 잔다`);
      if (!used.has(a.house)) used.set(a.house, new Set());
      used.get(a.house)!.add(id);
      wasIn.set(id, a.house);
    } else {
      const tile = tileOf(a, grid.tileSize);
      assert.ok(!isBlockedTile(grid, tile.col, tile.row), `${id}: 밖에서 막힌 칸 (${tile.col}, ${tile.row}) 에 있음 (틱 ${t})`);
      const left = wasIn.get(id);
      if (left) {
        const room = rooms.find((r) => r.key === left)!;
        assert.ok(Math.hypot(a.x - room.front.x, a.y - room.front.y) < 0.5, `${id}: 나오면 입구 정면`);
        wasIn.delete(id); exits++;
      }
    }
  }
}
const lines = rooms.map((r) => `  ${r.key.padEnd(22)} ${[...(used.get(r.key) ?? [])].map((id) => state.animals.get(id)!.name).join(", ") || "-"}`);
console.log(`${MINUTES}분 동안 쉼터를 쓴 동물 (나온 횟수 ${exits}):\n${lines.join("\n")}`);
for (const h of houses) assert.ok(rooms.some((r) => r.house === h && used.has(r.key)), `${h.id}: 아무도 안 들어감`);

// 친한 사람(♥3)이 근처에 오면 자다가도 깨어 나와 그 사람에게 간다 (♥0 은 깨우지 않는다)
for (const kind of ["cat", "dog"] as const) for (const level of [0, 3]) {
  const st = new ParkState(), rooms2 = new PetHouseRooms(houses, grid.tileSize), lv = () => level;
  const c2 = new CatSystem(st, animals, grid, () => 1, lv, () => undefined, seatsFromTiled(map, "seats"), () => false, rooms2);
  const d2 = new DogSystem(st, animals, grid, lv, () => undefined, () => false, rooms2);
  let t = 1, id: string | undefined;
  for (; t < 60 * 60 * TICK_RATE && !id; t++) { c2.tick(t); d2.tick(t); id = [...st.animals].find(([, a]) => a.house && a.kind === kind)?.[0]; }
  assert.ok(id, `${kind}: 쉼터에 들어간 동물이 있어야 함`);
  const a = st.animals.get(id!)!, room = rooms.find((r) => r.key === a.house)!, p = new PlayerState();
  p.x = room.front.x + (room.front.x - room.house.x) * 0.8; p.y = room.front.y + (room.front.y - room.house.y) * 0.8; st.players.set("friend", p);
  let out = -1, near = false;
  for (let k = 0; k < 12 * TICK_RATE; k++, t++) { c2.tick(t); d2.tick(t); if (out < 0 && !a.house) out = k; if (Math.hypot(a.x - p.x, a.y - p.y) < 60) near = true; }
  if (level === 0) assert.ok(out < 0 || out > 2 * TICK_RATE, `${kind}: ♥0 이 와도 바로 깨지 않음`);
  else { assert.ok(out >= 0 && out <= 1.2 * TICK_RATE, `${kind}: ♥3 이 오면 1초 안에 깸 (${out})`); assert.ok(near, `${kind} ${a.name}: 깨서 친한 사람에게 감`); }
}
console.log("동물 쉼터 검사 통과 (♥3 이 오면 깨어 나와 달려감 포함)");
