// Run from apps/server: pnpm exec tsx scripts/check-dog-affection.ts
// 애정도 A-3: 쓰다듬은 뒤 따라다니는 시간 ♥0 12초 · ♥2 25초 · ♥4 1분 · ♥5 3분, ♥3 부터 400px 밖에서도 알아보고 뛰어옴,
// 여럿이면 가장 친한 사람을 먼저 반김, ♥4 부터 벤치에 앉아 있으면 발치에 엎드려 앉아 있는 동안 계속 곁에
import assert from 'node:assert/strict';
import { TICK_RATE, type AnimalPlacement, type CollisionGrid } from '@park/shared';
import { ParkState, PlayerState } from '../src/schema/ParkState';
import { DogSystem } from '../src/systems/dogs';

let seed = 7;
Math.random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
const grid: CollisionGrid = { cols: 50, rows: 50, tileSize: 32, blocked: new Uint8Array(50 * 50) };
const place: AnimalPlacement = { id: 'dog-shiba', kind: 'dog', name: '두부', coat: 'shiba', home: { x: 800, y: 800 }, roamPx: 300, boldness: 0.5 };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** levels: sessionId → 애정도 단계. 사람은 처음엔 아주 멀리 둔다 */
function setup(levels: Record<string, number>) {
  const state = new ParkState();
  for (const id of Object.keys(levels)) { const p = new PlayerState(); p.x = 100; p.y = 100; state.players.set(id, p); }
  const dogs = new DogSystem(state, [place], grid, (sid) => levels[sid] ?? 0);
  const dog = state.animals.get(place.id)!;
  let tick = 0;
  const run = (secs: number, each?: () => void) => { for (let i = 0; i < secs * TICK_RATE; i++) { state.tick = ++tick; each?.(); dogs.tick(tick); } };
  const focus = () => (dogs as unknown as { dogs: { focus?: string }[] }).dogs[0]!.focus;
  /** 혼자 놀다가, 앉거나 서서 3초 넘게 그대로 있을 때까지 (곧 잠들거나 걸어가 버리지 않게) */
  const settle = () => { run(3); for (let i = 0; i < 400 && (!['sit', 'stand'].includes(dog.action) || dogs.modeOf(place.id) !== 'rest' || dogs.untilOf(place.id) - state.tick < 3 * TICK_RATE); i++) run(0.5); };
  return { state, dogs, dog, run, focus, settle, p: (id: string) => state.players.get(id)! };
}

// 쓰다듬은 뒤 곁에 서 있으면, 단계마다 정한 시간 동안은 떠나지 않는다
for (const [level, stay] of [[0, 12], [2, 25], [4, 60], [5, 180]] as const) {
  const t = setup({ s1: level }); t.settle();
  const p = t.p('s1'); p.x = t.dog.x + 30; p.y = t.dog.y; t.run(0.2);
  assert.equal(t.dogs.pet('s1', place.id), true);
  let left = -1;
  t.run(stay + 8, () => { if (left < 0 && !t.focus()) left = t.state.tick / TICK_RATE; });
  const from = (t.state.tick / TICK_RATE) - (stay + 8);
  assert.ok(left > 0, `♥${level}: 언젠가는 떠남`);
  assert.ok(left - from >= stay - 0.5 && left - from <= stay + 1, `♥${level}: ${stay}초 곁에 있다 떠남 (${(left - from).toFixed(1)}초)`);
}
console.log('PASS: 쓰다듬은 뒤 곁에 있는 시간 ♥0 12초 · ♥2 25초 · ♥4 1분 · ♥5 3분');

// 단계가 오를수록 멀리까지 따라온다 (FOLLOW_BY_LEVEL.dog.giveUpPx): 쓰다듬은 뒤 사람이 그 거리 바로 안/밖으로 가면 따라옴/그만둠
{
  const { FOLLOW_BY_LEVEL } = await import('@park/shared');
  const keeps = (level: number, gapPx: number) => {
    const t = setup({ s1: level }); t.settle();
    const p = t.p('s1'); p.x = t.dog.x + 30; p.y = t.dog.y; t.run(0.2); t.dogs.pet('s1', place.id); t.run(3);
    p.x = t.dog.x + gapPx; t.run(0.6);
    return t.focus() === 's1';
  };
  const g = FOLLOW_BY_LEVEL.dog.giveUpPx;
  for (let lv = 0; lv < g.length; lv++) {
    assert.ok(keeps(lv, g[lv]! - 30), `♥${lv}: ${g[lv]! - 30}px 는 따라옴`);
    assert.ok(!keeps(lv, g[lv]! + 30), `♥${lv}: ${g[lv]! + 30}px 면 그만둠`);
  }
  assert.ok(g.every((v, i) => i === 0 || v > g[i - 1]!), '단계마다 더 멀리');
  console.log(`PASS: 따라오다 그만두는 거리 ♥0–5 = ${g.join(' · ')}px`);
}

// ♥3 은 330px 밖에서도 알아보고 다가옴, ♥2 는 못 알아봄
for (const level of [2, 3]) {
  const t = setup({ s1: level }); t.settle();
  const p = t.p('s1'); p.x = t.dog.x + 330; p.y = t.dog.y;
  let noticed = false;
  t.run(1.5, () => { noticed ||= t.focus() === 's1'; });
  assert.equal(noticed, level >= 3, `♥${level} 330px 에서 알아봄: ${noticed}`);
  if (level === 3) { let ran = false; t.run(5, () => { ran ||= t.dog.action === 'run'; }); assert.ok(ran && dist(t.dog, p) < 60, '♥3 은 뛰어옴'); }
}
console.log('PASS: ♥3 부터 멀리(330px)서도 알아보고 뛰어옴');

// 둘이 있으면 더 가까운 낯선 사람보다 단짝(♥5)을 먼저 반김
{
  const t = setup({ s1: 0, s2: 5 }); t.settle();
  const a = t.p('s1'), b = t.p('s2');
  a.x = t.dog.x + 120; a.y = t.dog.y; b.x = t.dog.x - 220; b.y = t.dog.y;
  t.run(2);
  assert.equal(t.focus(), 's2', '단짝을 먼저 반김');
  console.log('PASS: 여럿이면 가장 친한 사람을 먼저 반김');
}

// ♥4: 벤치에 앉아 있으면 발치에 턱 괴고 엎드려(chinRest·sleep) 앉아 있는 동안 계속 곁에 (♥2 는 25초 뒤 떠남)
for (const level of [2, 4]) {
  const t = setup({ s1: level }); t.settle();
  const p = t.p('s1'); p.x = t.dog.x + 30; p.y = t.dog.y; p.seatId = 'bench-1'; t.run(0.2);
  t.dogs.pet('s1', place.id);
  const poses = new Set<string>();
  let stayed = true;
  const from = t.state.tick;
  t.run(100, () => { if (t.state.tick - from > 10 * TICK_RATE) poses.add(t.dog.action); stayed &&= t.focus() === 's1'; });
  if (level === 4) {
    assert.ok(stayed, '♥4 는 앉아 있는 동안 계속 곁에');
    assert.ok([...poses].every((a) => a === 'chinRest' || a === 'sleep') && dist(t.dog, p) < 50, `♥4 는 발치에 엎드림 (${[...poses]})`);
  } else assert.equal(stayed, false, '♥2 는 떠남');
}
console.log('PASS: ♥4 부터 벤치에 앉아 있으면 발치에 턱 괴고 엎드려 계속 곁에');

// 애정 동작 (A-3b): 단계와 상황에 맞는 동작이 나온다
{
  const seen = (level: number, secs: number, prep: (t: ReturnType<typeof setup>) => void, each?: (t: ReturnType<typeof setup>) => void) => {
    const t = setup({ s1: level }); t.settle(); prep(t);
    const acts: string[] = []; t.run(secs, () => { each?.(t); if (acts.at(-1) !== t.dog.action) acts.push(t.dog.action); });
    return acts;
  };
  const near = (t: ReturnType<typeof setup>) => { const p = t.p('s1'); p.x = t.dog.x + 30; p.y = t.dog.y; };
  const a0 = seen(0, 20, near), a2 = seen(2, 20, near);
  assert.ok(a0.includes('paw') && !a0.includes('wiggle'), `♥0 은 폴짝 (${a0})`);
  assert.ok(a2.includes('wiggle'), `♥2 는 꼬리·엉덩이 흔들기 (${a2})`);
  const a5 = seen(5, 10, near);
  assert.ok(a5.indexOf('jumpGreet') >= 0 && a5.indexOf('spin') > a5.indexOf('jumpGreet'), `♥5 처음엔 뛰어오르며 반기고 빙글빙글 (${a5})`);
  const a3 = seen(3, 90, near);
  assert.ok(a3.includes('playBow'), `♥3 가만히 서 있으면 놀자 조르기 (${a3})`);
  const a4 = seen(4, 120, near, (t) => { if (t.state.tick % (6 * TICK_RATE) === 0) { near(t); t.dogs.pet('s1', place.id); } });
  assert.ok(a4.includes('belly'), `♥4 쓰다듬으면 가끔 배 보이기 (${a4})`);
  const a4s = seen(4, 40, (t) => { near(t); t.p('s1').seatId = 'bench-1'; t.dogs.pet('s1', place.id); });
  assert.ok(a4s.includes('chinRest'), `♥4 벤치 발치에서 턱 괴기 (${a4s})`);
  console.log('PASS: 애정 동작 — ♥1 꼬리·엉덩이 흔들기, ♥3 놀자 조르기, ♥4 배 보이기·턱 괴기, ♥5 뛰어오르며 반기기 → 빙글빙글');
}
