/** Verify hand capacity at both ordering and delivery, plus eating/removal. */
import assert from "node:assert/strict";
import { MENU, TRUCKS, TICK_RATE, TICK_SEC, canHoldFood, occupiedHands, truckFrontPoint } from "../packages/shared/src/index";
import { HandsSystem } from "../apps/server/src/systems/hands";
import { TruckSystem } from "../apps/server/src/systems/truck";
import { ParkState, PlayerState } from "../apps/server/src/schema/ParkState";

const single = new Set(["bungeoppang-red", "bungeoppang-cream", "dakkochi", "eomuk-soup", "eomuk", "sikhye"]);
const picked = new Set(["gunbam", "sundae", "tteokbokki", "ttangkongppang", "twigim"]);
for (const item of MENU.values()) {
  assert.equal(item.handsRequired, single.has(item.id) ? 1 : 2, item.id);
  assert.equal(["pick", "toothpick"].includes(item.eatStyle), picked.has(item.id), item.id);
  assert.equal(item.eatStyle === "toothpick", ["sundae", "tteokbokki"].includes(item.id), item.id);
}
let pairs = 0;
for (const first of MENU.values()) for (const second of MENU.values()) {
  const state = new ParkState(), player = new PlayerState(), hands = new HandsSystem(state);
  state.players.set("test", player);
  assert.ok(hands.give(player, first.id));
  const allowed = single.has(first.id) && single.has(second.id);
  assert.equal(canHoldFood(Array.from(player.hands), second.id), allowed);
  assert.equal(hands.give(player, second.id), allowed, `${first.id} + ${second.id}`);
  assert.equal(occupiedHands(Array.from(player.hands)), allowed ? 2 : first.handsRequired);
  if (occupiedHands(Array.from(player.hands)) === 2) assert.equal(hands.give(player, "dakkochi"), false);
  assert.equal(player.hands.length, allowed ? 2 : 1);
  hands.startEating(player, 0, 0);
  hands.tick(Math.ceil(first.eatSec / TICK_SEC) + 1);
  assert.equal(player.hands.length, allowed ? 1 : 0);
  if (allowed) assert.equal(player.hands[0]!.hand, "left");
  assert.ok(hands.give(player, "dakkochi"));
  assert.equal(player.hands[player.hands.length - 1]!.hand, "right");
  pairs++;
}
// Check real order entry, cooking and delivery for each combination too.
let orders = 0;
for (const held of [null, ...MENU.keys()]) for (const item of MENU.values()) {
  const state = new ParkState(), player = new PlayerState(), hands = new HandsSystem(state);
  state.players.set("test", player);
  if (held) hands.give(player, held);
  const def = [...TRUCKS.values()].find((truck) => truck.menu.includes(item.id));
  if (!def) continue; // 파는 가게가 없는 메뉴
  orders++;
  const placement = { def, box: { left: 0, top: 0, right: 96, bottom: 96 }, facing: "down" as const };
  Object.assign(player, truckFrontPoint(placement));
  const notices: string[] = [], served: string[] = [];
  const trucks = new TruckSystem(state, [placement], hands, (_, msg) => notices.push(msg.code), (id) => served.push(id));
  const allowed = canHoldFood(Array.from(player.hands), item.id);
  trucks.order("test", { truck: def.id, item: item.id });
  if (allowed) {
    assert.equal(player.orderItem, item.id);
    trucks.tick(0); trucks.tick(Math.ceil(item.cookSec * TICK_RATE) + 1);
    assert.deepEqual(notices, ["ORDER_READY"]);
    assert.deepEqual(served, [item.id]);
    assert.equal(player.hands.length, held ? 2 : 1);
    assert.equal(player.orderItem, "");
  } else {
    assert.deepEqual(notices, ["HANDS_FULL"]);
    assert.equal(player.orderItem, "");
  }
}
assert.equal(canHoldFood([], "unknown"), false);
console.log(`OK: all ${MENU.size} menu classifications, ${pairs} hold/consume/refill combinations, ${orders} order/delivery combinations`);
