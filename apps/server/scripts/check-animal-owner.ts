// Run from apps/server: pnpm exec tsx scripts/check-animal-owner.ts
// 주인 따라다니기 A-4b: 이름을 지어 준 주인이 들어와 있으면 멀리서도 달려와 계속 따라다니고(시간·거리 제한 없음),
// 썰매를 타는 동안은 마지막으로 걷던 자리에서 기다렸다가 내리면 다시 따라오고, 주인이 나가면 집으로 돌아간다. 여러 마리면 겹치지 않고 줄지어
import assert from 'node:assert/strict';
import { TICK_RATE, type AnimalPlacement, type CollisionGrid } from '@park/shared';
import { ParkState, PlayerState } from '../src/schema/ParkState';
import { CatSystem } from '../src/systems/cats';
import { DogSystem } from '../src/systems/dogs';

let seed = 7;
Math.random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
const grid: CollisionGrid = { cols: 60, rows: 60, tileSize: 32, blocked: new Uint8Array(60 * 60) };
const home = { x: 600, y: 600 };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function setup(kind: 'cat' | 'dog', count = 1) {
  const state = new ParkState(), p = new PlayerState(); p.x = 600; p.y = 1300; p.facing = 'down'; state.players.set('s1', p);
  const places: AnimalPlacement[] = Array.from({ length: count }, (_, i) => ({ id: `${kind}-${i}`, kind, name: `${kind}${i}`, coat: kind === 'cat' ? 'cheese' : 'shiba', home: { x: home.x + i * 40, y: home.y }, roamPx: 300, boldness: 0.5 }));
  const owner = { on: true };
  const ownerOf = () => (owner.on && state.players.has('s1') ? 's1' : undefined);
  const sys = kind === 'cat' ? new CatSystem(state, places, grid, () => 1, () => 5, ownerOf) : new DogSystem(state, places, grid, () => 5, ownerOf);
  let tick = 0;
  const run = (secs: number, each?: () => void) => { for (let i = 0; i < secs * TICK_RATE; i++) { state.tick = ++tick; each?.(); sys.tick(tick); } };
  const animals = places.map((pl) => state.animals.get(pl.id)!);
  return { state, p, owner, run, animals };
}

for (const kind of ['cat', 'dog'] as const) {
  const t = setup(kind), a = t.animals[0]!, p = t.p;
  // 700px 떨어진 곳에 들어와 있으면 달려온다 (강아지의 평소 포기 거리 520px 보다 멀다)
  t.run(25);
  assert.ok(dist(a, p) < 70, `${kind}: 주인에게 달려옴 (${dist(a, p).toFixed(0)}px)`);
  // 주인이 걸어가면 (초당 60px, 20초 = 1200px) 계속 따라온다
  let worst = 0;
  t.run(20, () => { p.x += 60 / TICK_RATE * (p.x > 1700 ? 0 : 1); p.facing = 'right'; });
  t.run(6, () => { worst = Math.max(worst, dist(a, p)); });
  assert.ok(dist(a, p) < 90, `${kind}: 걸어가도 따라옴 (${dist(a, p).toFixed(0)}px)`);
  // 썰매를 타면: 마지막으로 걷던 자리에서 기다린다 (주인이 썰매로 멀리 가도)
  const lastWalk = { x: p.x, y: p.y };
  p.sled = 'sled-1';
  t.run(20, () => { p.x -= 60 / TICK_RATE; });
  assert.ok(dist(a, lastWalk) < 70 && dist(a, p) > 600, `${kind}: 썰매 타는 동안 마지막 자리에서 기다림 (자리에서 ${dist(a, lastWalk).toFixed(0)}px, 주인과 ${dist(a, p).toFixed(0)}px)`);
  // 내리면 다시 달려온다
  p.sled = ''; t.run(25);
  assert.ok(dist(a, p) < 80, `${kind}: 썰매에서 내리면 다시 따라옴 (${dist(a, p).toFixed(0)}px)`);
  // 주인이 나가면 집 쪽으로 돌아간다
  t.state.players.delete('s1'); const before = dist(a, home); t.run(60);
  assert.ok(dist(a, home) < before - 200, `${kind}: 주인이 나가면 집으로 (${before.toFixed(0)} → ${dist(a, home).toFixed(0)}px)`);
  console.log(`PASS: ${kind} — 멀리서도 달려와 따라다니고, 썰매 동안 마지막 자리에서 기다렸다 다시 따라오고, 주인이 나가면 집으로`);
}

// 같은 주인의 고양이 세 마리: 주인 곁에 모이되 서로 겹치지 않는다
{
  const t = setup('cat', 3);
  t.run(30, () => { t.p.x += (t.state.tick % (TICK_RATE * 10) < TICK_RATE * 5 ? 1 : -1) * 30 / TICK_RATE; t.p.facing = 'right'; });
  t.run(4);
  const [a, b, c] = t.animals;
  const near = t.animals.every((x) => dist(x, t.p) < 140), apart = Math.min(dist(a!, b!), dist(b!, c!), dist(a!, c!));
  assert.ok(near && apart > 14, `고양이 셋 모두 곁에, 서로 떨어져 (가장 가까운 둘 ${apart.toFixed(0)}px, 주인과 ${t.animals.map((x) => dist(x, t.p).toFixed(0))})`);
  console.log('PASS: 여러 마리면 주인 곁에 겹치지 않고 모인다');
}

// 주인이 실제 맵 벤치에 앉으면: 고양이는 옆 빈칸으로 올라가 앉고(AnimalState.seat), 강아지는 벤치 앞 발치에.
// 일어나면 고양이는 벤치 앞 바닥으로 내려온다 (막힌 칸에 남지 않음)
{
  const { loadParkMap } = await import('../src/map');
  const { isBlockedTile, tileOf } = await import('@park/shared');
  const map = loadParkMap();
  for (const seat of map.seats.filter((s) => s.kind === 'bench').slice(0, 3)) {
    const state = new ParkState(), p = new PlayerState(), slot = seat.slots[0]!;
    Object.assign(p, { x: slot.x, y: slot.y, facing: seat.facing, seatId: seat.id, seatSlot: 0 }); state.players.set('s1', p);
    const own = new Set(['cat-cheese', 'dog-corgi']), ownerOf = (id: string) => (own.has(id) ? 's1' : undefined), lv = (_s: string, a: string) => (own.has(a) ? 5 : 0);
    const cats = new CatSystem(state, map.animals, map.grid, () => 1, lv, ownerOf, map.seats), dogs = new DogSystem(state, map.animals, map.grid, lv, ownerOf);
    let tick = 0; const run = (s: number) => { for (let i = 0; i < s * TICK_RATE; i++) { state.tick = ++tick; cats.tick(tick); dogs.tick(tick); } };
    const cat = state.animals.get('cat-cheese')!, dog = state.animals.get('dog-corgi')!;
    const f = ({ down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] } as Record<string, number[]>)[seat.facing]!, feet = { x: p.x + f[0]! * 30, y: p.y + f[1]! * 30 };
    run(90);
    assert.ok(cat.seat === seat.id && dist(cat, p) < 40, `${seat.id}: 고양이가 옆 빈칸에 올라가 앉음 (seat=${cat.seat}, ${dist(cat, p).toFixed(0)}px)`);
    assert.ok(dist(dog, feet) < 70 && ['chinRest', 'sleep'].includes(dog.action), `${seat.id}: 강아지가 발치에 엎드림 (${dist(dog, feet).toFixed(0)}px, ${dog.action})`);
    const blocked = (q: { x: number; y: number }) => { const t = tileOf(q, map.grid.tileSize); return isBlockedTile(map.grid, t.col, t.row); };
    assert.ok(blocked(cat), `${seat.id}: 앉아 있는 동안은 벤치 칸 위`);
    // 자고 있었으면 💤! 하고 기지개(1.6초)를 켠 뒤에 내려온다
    p.seatId = ''; run(2.5);
    assert.ok(cat.seat === '' && !blocked(cat), `${seat.id}: 일어나면 고양이가 바닥으로 내려옴`);
  }
  console.log('PASS: 벤치에 앉은 주인 — 고양이는 옆 빈칸에 올라가 같이 앉고, 강아지는 발치에 엎드리고, 일어나면 내려옴');
}
