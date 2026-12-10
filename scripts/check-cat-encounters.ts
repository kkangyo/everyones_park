import assert from "node:assert/strict";
import { CAT_ACTIONS, catRowOf, TICK_RATE, type AnimalPlacement, type CollisionGrid } from "../packages/shared/src/index";
import { CatSystem } from "../apps/server/src/systems/cats";
import { ParkState, PlayerState } from "../apps/server/src/schema/ParkState";

const placement = (id: string, x: number, boldness: number): AnimalPlacement => ({ id, kind: "cat", name: id, coat: "tabby", home: { x, y: 400 }, roamPx: 320, boldness });
function setup(wallCol?: number, third = false) {
  const grid: CollisionGrid = { cols: 24, rows: 24, tileSize: 32, blocked: new Uint8Array(24 * 24) };
  if (wallCol !== undefined) for (let row = 0; row < 24; row++) grid.blocked[row * 24 + wallCol] = 1;
  const state = new ParkState();
  const placements = [placement("shy", 336, .2), placement("bold", 432, .8)];
  if (third) placements.push(placement("third", 528, .5));
  const system = new CatSystem(state, placements, grid, () => 1);
  return { state, system, grid };
}

const random = Math.random;
Math.random = () => 0; // 가까운 두 고양이의 만남을 확실하게 발생시킨다.
try {
  const { state, system } = setup();
  const shy = state.animals.get("shy")!, bold = state.animals.get("bold")!;
  const actions = new Set<string>();
  let previousGap = 96, retreatStarted = false, calmWalking = false, ended = 0, boldAtRetreat = 0;
  for (let tick = 1; tick <= 20 * TICK_RATE; tick++) {
    const previousX = shy.x;
    system.tick(tick);
    const gap = Math.hypot(shy.x - bold.x, shy.y - bold.y);
    actions.add(shy.action);
    if (shy.action === "hissWalk") assert.ok(gap <= previousGap + .001, "서로 천천히 가까워져야 함");
    if (shy.action === "hissBackstep" || shy.action === "backstep") {
      if (!retreatStarted) { boldAtRetreat = bold.x; retreatStarted = true; }
      assert.ok(shy.x <= previousX, "소심한 고양이만 뒤로 이동해야 함");
      assert.equal(shy.facing, "right", "뒤로 이동하면서도 상대를 바라봐야 함");
      assert.equal(bold.facing, "left");
      assert.equal(bold.x, boldAtRetreat, "상대는 쫓아오지 않고 멈춰 있어야 함");
      assert.ok(gap >= previousGap - .001, "뒷걸음질로 거리가 벌어져야 함");
      if (shy.action === "backstep") { calmWalking = true; assert.equal(bold.action, "stand"); }
    }
    if (retreatStarted && system.modeOf("shy") !== "encounter" && ended === 0) ended = tick;
    if (ended) assert.notEqual(system.modeOf("shy"), "encounter", "휴지기에는 다시 하악질하지 않아야 함");
    assert.ok(gap >= 39, "두 고양이가 겹치지 않아야 함");
    previousGap = gap;
  }
  for (const action of ["hissWalk", "hiss", "hissBackstep", "backstep"]) assert.ok(actions.has(action), action);
  assert.ok(calmWalking && ended > 0, "뒷걸음질 도중 하악질을 멈추고 일상으로 돌아와야 함");

  const blocked = setup(12);
  for (let tick = 1; tick <= TICK_RATE; tick++) blocked.system.tick(tick);
  assert.notEqual(blocked.system.modeOf("shy"), "encounter", "벽 너머 고양이에게 접근하지 않아야 함");

  const narrow = setup(9);
  let narrowMet = false;
  for (let tick = 1; tick <= 15 * TICK_RATE; tick++) {
    narrow.system.tick(tick);
    if (narrow.system.modeOf("shy") === "encounter") narrowMet = true;
    for (const animal of narrow.state.animals.values()) {
      assert.equal(narrow.grid.blocked[Math.floor(animal.y / 32) * 24 + Math.floor(animal.x / 32)], 0, "물러날 공간이 좁아도 벽을 통과하지 않아야 함");
    }
  }
  assert.ok(narrowMet);
  assert.notEqual(narrow.system.modeOf("shy"), "encounter", "물러날 공간이 좁아도 만남이 끝나야 함");

  const triple = setup(undefined, true);
  for (let tick = 1; tick <= TICK_RATE; tick++) triple.system.tick(tick);
  assert.equal(triple.system.modeOf("shy"), "encounter");
  assert.equal(triple.system.modeOf("bold"), "encounter");
  assert.notEqual(triple.system.modeOf("third"), "encounter", "한 고양이가 두 쌍에 동시에 참여하지 않아야 함");
  const player = new PlayerState(); player.x = triple.state.animals.get("shy")!.x; player.y = 420;
  triple.state.players.set("visitor", player);
  triple.system.pet("visitor", "shy");
  assert.notEqual(triple.system.modeOf("shy"), "encounter");
  assert.notEqual(triple.system.modeOf("bold"), "encounter", "쓰다듬기 시 짝도 정상적으로 해제해야 함");

  for (const action of CAT_ACTIONS) for (const facing of ["down", "up", "left", "right"] as const) assert.ok(Number.isFinite(catRowOf(action, facing).row));
  console.log("✓ 접근 → 하악질 → 뒷걸음질 → 진정 · 시선 유지 · 휴지기 · 벽 · 세 마리 · 쓰다듬기 중단 점검 통과");
} finally { Math.random = random; }
