// 임시 손님: 실제 손님이 많으면 하나씩 입구로 걸어 나가고, 줄면 다시 들어와 자기 자리로 가는지
import { TICK_RATE } from "@park/shared";
import { loadParkMap } from "../src/map";
import { ParkState, PlayerState } from "../src/schema/ParkState";
import { NpcSystem } from "../src/systems/npcs";
import { HandsSystem } from "../src/systems/hands";
import { SeatSystem } from "../src/systems/seats";
import { TruckSystem } from "../src/systems/truck";
import { step, TICK_SEC, facingFromInput, type Facing } from "@park/shared";

const map = loadParkMap();
const state = new ParkState();
const hands = new HandsSystem(state);
const seats = new SeatSystem(state, map.seats, map.grid, () => {});
const served: string[] = [];
const stoolSits = new Set<string>();
const trucks = new TruckSystem(state, map.trucks, hands, () => {}, (item, id) => served.push(`${id}:${item}`));
let names = 0;
const npcs = new NpcSystem(state, map.grid, map.entrance, map.trucks, map.seats, {
  move: (id, x, y) => {
    const p = state.players.get(id)!;
    if (p.seatId) { if (x || y) seats.stand(p); return; }
    const next = step(p, { x, y }, TICK_SEC, map.grid, []);
    p.moving = (x !== 0 || y !== 0) && (next.x !== p.x || next.y !== p.y);
    p.x = next.x; p.y = next.y; p.facing = facingFromInput({ x, y }, p.facing as Facing);
  },
  order: (id, truck, item) => trucks.order(id, { truck, item }),
  cancelOrder: (id) => trucks.cancel(id),
  sit: (id, seat) => { seats.sit(id, seat); if (state.players.get(id)?.seatId.startsWith("stall-stool")) stoolSits.add(id); },
  stand: (id) => seats.stand(state.players.get(id)!),
  eat: (id) => hands.startEating(state.players.get(id)!, state.tick),
  emote: (id, emote) => { emoteHook(id, emote); const p = state.players.get(id)!; p.emote = emote; p.emoteTick = state.tick; },
  nickname: async () => `임시${++names}`,
  add: (id, nickname, look, at) => { const p = new PlayerState(); Object.assign(p, { nickname, look, x: at.x, y: at.y }); state.players.set(id, p); return p; },
  remove: (id) => { trucks.cancel(id); state.players.delete(id); },
}, 10);

const fail = (msg: string) => { console.error(`FAIL: ${msg}`); process.exit(1); };
const run = async (sec: number, real: number) => {
  for (let i = 0; i < sec * TICK_RATE; i++) {
    if (i % 20 === 0) await new Promise((r) => setImmediate(r));
    // 손님이 5초마다 다른 임시 손님 옆으로 가 본다 (인사 받기)
    const g = state.players.get("guest");
    if (g && i % 100 === 0) { const bots = [...state.players].filter(([id]) => id !== "guest"); const [, b] = bots[Math.floor(Math.random() * bots.length)]!; g.x = b.x + 40; g.y = b.y; }
    state.tick++;
    trucks.tick(state.tick); hands.tick(state.tick); npcs.tick();
    if (state.tick % 40 === 0) npcs.balance(real, 20, 17);
  }
};
// 안녕은 절반만: 누가 안녕을 했는지 모은다
const helloBy = new Set<string>();
const emoteHook = (id: string, emote: string) => { if (emote === "hello") helloBy.add(id); };
await npcs.fill();
const guest = new PlayerState(); state.players.set("guest", guest);
if (npcs.count !== 10) fail(`처음 ${npcs.count}명`);
const looks = new Set([...state.players.values()].map((p) => p.look.split(".")[0]));
await run(240, 3);
const ate = served.length;
console.log(`안녕한 사람: ${[...helloBy].sort().join(", ")}`);
if (helloBy.size === 0 || helloBy.size > 5) fail(`안녕한 사람 ${helloBy.size}명 (절반 이하여야 함)`);
state.players.delete("guest");
console.log(`포장마차 의자에 앉은 사람: ${[...stoolSits].sort().join(", ")}`);
if (stoolSits.size === 0) fail("포장마차 의자에 앉은 사람이 없음");
const byBot = new Map<string, string[]>();
for (const x of served) { const [id, item] = x.split(":"); byBot.set(id!, [...(byBot.get(id!) ?? []), item!]); }
for (const [id, items] of byBot) { console.log(`  ${id}: ${items.join(" → ")}`); if (items.some((it, i) => i > 0 && it === items[i - 1])) fail(`${id} 가 같은 간식을 연달아 먹음`); }
console.log(`4분: 앉은 사람 ${[...state.players.values()].filter((p) => p.seatId).length}, 간식 ${ate}개, 인형 ${looks.size}종`);
await run(1, 25);
for (let s = 0; s < 240 && npcs.count > 0; s++) await run(1, 25);
if (npcs.count !== 0) fail(`손님 25명인데 임시 손님 ${npcs.count}명이 남음`);
console.log(`손님 25명 → 모두 나감 (tick ${state.tick})`);
await run(30, 18);
if (npcs.count !== 0) fail("18명이면 다시 들어오지 않아야 함");
for (let s = 0; s < 300 && npcs.count < 10; s++) await run(1, 5);
if (npcs.count !== 10) fail(`손님 5명인데 임시 손님 ${npcs.count}명`);
const away = [...state.players.values()].filter((p) => Math.hypot(p.x - map.entrance.x, p.y - map.entrance.y) < 64).length;
await run(60, 5);
console.log(`손님 5명 → 다시 10명 (입구 근처에 막 들어온 사람 ${away}명)`);
const nicks = new Set([...state.players.values()].map((p) => p.nickname));
if (nicks.size !== 10) fail("이름 겹침");
console.log("PASS: 임시 손님 10명이 돌아다니며 앉고 사 먹음, 손님 20명 이상이면 하나씩 나가고 17명 이하면 다시 들어옴");
process.exit(0);
