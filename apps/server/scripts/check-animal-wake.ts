// Run from apps/server: pnpm exec tsx scripts/check-animal-wake.ts
// 곁에서 자던 동물이 짝꿍이 일어나거나 멀어지면: 자는 채로 미끄러져 내려오거나 따라가지 않고,
// 💤!(fx "wake") 하고 그 자리에서 기지개를 켠 뒤에 움직인다
import assert from 'node:assert/strict';
import { TICK_RATE, isBlockedTile, tileOf } from '@park/shared';
import { ParkState, PlayerState } from '../src/schema/ParkState';
import { CatSystem } from '../src/systems/cats';
import { DogSystem } from '../src/systems/dogs';
import { loadParkMap } from '../src/map';

let seed = 11;
Math.random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
const map = loadParkMap(), dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const blocked = (q: { x: number; y: number }) => { const t = tileOf(q, map.grid.tileSize); return isBlockedTile(map.grid, t.col, t.row); };

function setup(seatIndex: number) {
  const seat = map.seats.filter((s) => s.kind === 'bench')[seatIndex]!, slot = seat.slots[0]!;
  const state = new ParkState(), p = new PlayerState();
  Object.assign(p, { x: slot.x, y: slot.y, facing: seat.facing, seatId: seat.id, seatSlot: 0 }); state.players.set('s1', p);
  const own = new Set(['cat-cheese', 'dog-corgi']), ownerOf = (id: string) => (own.has(id) ? 's1' : undefined), lv = (_s: string, a: string) => (own.has(a) ? 5 : 0);
  const cats = new CatSystem(state, map.animals, map.grid, () => 1, lv, ownerOf, map.seats), dogs = new DogSystem(state, map.animals, map.grid, lv, ownerOf);
  const cat = state.animals.get('cat-cheese')!, dog = state.animals.get('dog-corgi')!;
  let tick = 0;
  const run = (s: number, each?: () => void) => { for (let i = 0; i < s * TICK_RATE; i++) { state.tick = ++tick; each?.(); cats.tick(tick); dogs.tick(tick); } };
  // 둘 다 잠들 때까지 (최대 10분)
  const asleep = (a: typeof cat) => a.action === 'sleep';
  for (let i = 0; i < 600 && !(asleep(cat) && asleep(dog) && cat.seat === seat.id); i++) run(1);
  return { seat, state, p, cat, dog, run, asleep };
}

// 1) 벤치에서 같이 자다가 일어나면
for (const i of [0, 1, 2]) {
  const t = setup(i);
  assert.ok(t.asleep(t.cat) && t.asleep(t.dog) && t.cat.seat === t.seat.id, `${t.seat.id}: 둘 다 곁에서 잠듦 (고양이 ${t.cat.action}/${t.cat.seat}, 강아지 ${t.dog.action})`);
  const catAt = { x: t.cat.x, y: t.cat.y };
  t.p.seatId = '';
  t.run(1);
  assert.ok(t.cat.action === 'stretch' && t.cat.seat === t.seat.id && dist(t.cat, catAt) < 0.5, `${t.seat.id}: 고양이는 벤치 위에서 먼저 기지개 (${t.cat.action}, seat=${t.cat.seat})`);
  assert.equal(t.dog.action, 'stretch', `${t.seat.id}: 강아지도 기지개`);
  t.run(1.5);
  assert.ok(t.cat.seat === '' && !blocked(t.cat) && t.cat.action !== 'sleep', `${t.seat.id}: 기지개 뒤에 바닥으로 내려옴 (${t.cat.action})`);
  assert.notEqual(t.dog.action, 'sleep', `${t.seat.id}: 강아지도 깨어 있음`);
  console.log(`PASS: ${t.seat.id} — 일어나면 둘 다 💤! 기지개 → 고양이는 그 뒤에 내려옴`);
}

// 2) 일어나서 바로 걸어가면: 자는 채로 따라오지 않고, 깬 뒤에 따라온다
{
  const t = setup(0), step = () => { t.p.seatId = ''; t.p.x += 70 / TICK_RATE * (t.state.tick % (TICK_RATE * 8) < TICK_RATE * 4 ? 1 : -1); t.p.moving = true; };
  // 두 마리를 동시에 본다
  let lc = { x: t.cat.x, y: t.cat.y }, ld = { x: t.dog.x, y: t.dog.y }, slid = 0, catWake = false, dogWake = false;
  const c0 = t.cat.fxTick, d0 = t.dog.fxTick;
  t.run(12, () => {
    step();
    if (t.cat.fxTick !== c0 && t.cat.fx === 'wake') catWake = true;
    if (t.dog.fxTick !== d0 && t.dog.fx === 'wake') dogWake = true;
    if (t.cat.action === 'sleep') slid = Math.max(slid, dist(t.cat, lc));
    if (t.dog.action === 'sleep') slid = Math.max(slid, dist(t.dog, ld));
    lc = { x: t.cat.x, y: t.cat.y }; ld = { x: t.dog.x, y: t.dog.y };
  });
  assert.equal(slid, 0, '걸어가도 자는 채로 미끄러지지 않음');
  assert.ok(catWake && dogWake, `둘 다 깨는 표시 (고양이 ${catWake}, 강아지 ${dogWake})`);
  assert.ok(dist(t.cat, t.p) < 140 && dist(t.dog, t.p) < 140, `깬 뒤에 따라옴 (고양이 ${dist(t.cat, t.p).toFixed(0)}px, 강아지 ${dist(t.dog, t.p).toFixed(0)}px)`);
  console.log('PASS: 일어나 걸어가면 자는 채로 따라오지 않고 💤! 기지개 뒤에 따라옴');
}

