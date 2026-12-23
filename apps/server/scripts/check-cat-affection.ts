// Run from apps/server: pnpm exec tsx scripts/check-cat-affection.ts
// 애정도 A-2: 애정도 단계가 고양이 친밀도 바닥값. ♥0 은 바짝 다가가면 도망, ♥1 쓰다듬기, ♥2 물러서지 않음, ♥3 멀리서 먼저 다가옴, 걸어가면 단계만큼 따라 걸음(♥1 몇 발짝 → ♥4·5 끝까지), ♥5 뛰어와 반김
import assert from 'node:assert/strict';
import { TICK_RATE, type AnimalPlacement, type CollisionGrid } from '@park/shared';
import { ParkState, PlayerState } from '../src/schema/ParkState';
import { CatSystem } from '../src/systems/cats';

let seed = 7;
Math.random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
const grid: CollisionGrid = { cols: 40, rows: 40, tileSize: 32, blocked: new Uint8Array(40 * 40) };
const place: AnimalPlacement = { id: 'cat-cheese', kind: 'cat', name: '치즈', coat: 'cheese', home: { x: 640, y: 640 }, roamPx: 400, boldness: 0.3 };
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** level 인 사람 하나와 고양이 하나 (사람은 멀리). settle: 고양이가 깨어서 제자리에 멈춰 있을 때까지 혼자 둔다 */
function setup(level: number) {
  const state = new ParkState(), p = new PlayerState();
  p.x = 640; p.y = 1100; state.players.set('s1', p);
  const cats = new CatSystem(state, [place], grid, () => 1, () => level);
  let tick = 0;
  const run = (secs: number, each?: () => void) => { for (let i = 0; i < secs * TICK_RATE; i++) { state.tick = ++tick; each?.(); cats.tick(tick); } };
  const cat = state.animals.get(place.id)!;
  const settle = () => { run(3); for (let i = 0; i < 600 && (cat.action === 'sleep' || cat.action === 'walk' || cat.action === 'run' || !['rest', 'idle'].includes(cats.modeOf(place.id)!)); i++) run(0.5); };
  return { state, p, cats, cat, run, settle };
}

/** 사람이 고양이 쪽으로 걸어가 바로 앞(30px)에 선다 */
function walkUpTo(t: ReturnType<typeof setup>) {
  const { p, cat, run } = t;
  t.p.x = cat.x; t.p.y = cat.y + 140;
  run(1);
  for (let i = 0; i < 40 && dist(p, cat) > 30; i++) run(0.1, () => { const d = dist(p, cat); p.y += (cat.y - p.y) / d * 6; p.x += (cat.x - p.x) / d * 6; });
}

// ♥0: 처음 보는 사람이 바로 앞까지 오면 물러나거나 도망
{
  const t = setup(0); t.settle(); walkUpTo(t); t.run(0.5);
  assert.ok(['stepAway', 'flee', 'watch'].includes(t.cats.modeOf(place.id)!), `♥0 은 피함 (${t.cats.modeOf(place.id)})`);
  assert.equal(t.cats.pet('s1', place.id), false, '♥0 낯선 사람 쓰다듬기는 피함');
  console.log('PASS: ♥0 은 다가가면 피하고 쓰다듬기도 피함');
}
// ♥1: 쓰다듬기를 받아 줌
{
  const t = setup(1); t.run(3); t.p.x = t.cat.x + 30; t.p.y = t.cat.y; t.run(0.2);
  assert.equal(t.cats.pet('s1', place.id), true, '♥1 쓰다듬기 받아 줌');
  console.log('PASS: ♥1 쓰다듬기를 받아 줌');
}
// ♥2·♥3: 걸어 다가가도 물러서거나 도망가지 않음
for (const level of [2, 3]) {
  const t = setup(level); t.settle();
  let fled = false;
  walkUpTo(t); t.run(1, () => { fled ||= ['stepAway', 'flee'].includes(t.cats.modeOf(place.id)!); });
  assert.equal(fled, false, `♥${level} 은 피하지 않음`);
  console.log(`PASS: ♥${level} 은 다가가도 피하지 않음`);
}
// ♥3: 멀리(300px)서 걸어 다니고 있어도 알아보고 먼저 옆까지 온다. ♥2 는 걷는 사람에게 오지 않음
for (const level of [2, 3]) {
  const t = setup(level); t.settle();
  t.p.x = t.cat.x + 280; t.p.y = t.cat.y; t.run(0.1);
  let dir = 1, closest = Infinity, approached = false;
  t.run(20, () => { t.p.y += dir * 0.8; if (Math.abs(t.p.y - t.cat.y) > 30) dir = -dir; closest = Math.min(closest, dist(t.p, t.cat)); approached ||= t.cats.modeOf(place.id) === 'approach'; });
  if (level === 3) assert.ok(closest < 60, `♥3 은 먼저 다가옴 (가장 가까이 ${closest.toFixed(0)}px)`);
  else assert.equal(approached, false, '♥2 는 걷는 사람에게 먼저 다가가지 않음');
}
console.log('PASS: ♥3 은 멀리서 알아보고 먼저 다가옴 (♥2 는 아님)');
// 단계가 오를수록 더 멀리 따라 걷는다 (FOLLOW_BY_LEVEL.cat): ♥0 바라보기만, ♥1 몇 발짝, ... ♥4·♥5 끝까지
const forward = (level: number) => {
  const t = setup(level); t.p.x = 400; t.p.y = 640; t.run(1);
  t.settle(); t.p.x = t.cat.x + 40; t.p.y = t.cat.y; t.run(3);
  // 따라 걷는 중(follow)에 움직인 거리만 센다 (혼자 산책한 건 빼고)
  let far = 0, last = { x: t.cat.x, y: t.cat.y };
  t.run(18, () => { if (t.cats.modeOf(place.id) === 'follow') far += dist(last, t.cat); last = { x: t.cat.x, y: t.cat.y }; t.p.x += 30 / TICK_RATE; });
  return [far, dist(t.p, t.cat)];
};
const res = [0, 1, 2, 3, 4, 5].map(forward), fw = res.map((r) => r[0]!), gapEnd = res.map((r) => r[1]!);
assert.ok(fw[0]! < 10 && fw[1]! >= 20 && fw[1]! <= 120, `♥0 은 안 따라오고 ♥1 은 몇 발짝 (${fw.map((v) => v.toFixed(0))})`);
assert.ok(fw[1]! < fw[2]! && fw[2]! < fw[3]! && fw[3]! < fw[4]! && fw[4]! >= 300 && fw[5]! >= 300 && gapEnd[4]! < 120 && gapEnd[5]! < 120, `단계마다 더 멀리, ♥4·5 는 끝까지 (${fw.map((v) => v.toFixed(0))} · 끝에서 ${gapEnd.map((v) => v.toFixed(0))})`);
console.log(`PASS: 걸어가면 따라 걷는 거리 ♥0–5 = ${fw.map((v) => v.toFixed(0)).join(' · ')}px (540px 걷는 동안), 다 걸은 뒤 사람과 거리 ${gapEnd.map((v) => v.toFixed(0)).join(' · ')}px`);
// ♥5: 들어와서 처음 보면 자다가도 깨서 뛰어와 냐옹 반김
{
  const t = setup(5); t.state.players.delete('s1'); t.run(120); t.settle();
  t.p.x = t.cat.x + 250; t.p.y = t.cat.y; t.state.players.set('s1', t.p);
  let trot = false, meow = false;
  t.run(12, () => { trot ||= t.cat.action === 'trotMeow'; meow ||= t.cat.fx === 'meow' || t.cat.action === 'meow'; });
  assert.ok(trot && meow && dist(t.p, t.cat) < 60, `♥5 는 냐옹하며 종종걸음으로 와서 반김 (trotMeow ${trot}, meow ${meow}, ${dist(t.p, t.cat).toFixed(0)}px)`);
  console.log('PASS: ♥5 는 들어오면 냐옹하며 종종걸음으로 와서 반김');
}

// 애정 동작 (A-3b): 단계와 상황에 맞는 동작이 나온다
const seen = (level: number, secs: number, prep: (t: ReturnType<typeof setup>) => void, each?: (t: ReturnType<typeof setup>) => void) => {
  const t = setup(level); t.settle(); prep(t);
  const acts = new Set<string>(); t.run(secs, () => { each?.(t); acts.add(t.cat.action); });
  return acts;
};
{
  // ♥3: 걷는 사람에게 꼬리 세우고 다가와 다리에 몸을 비빈다
  const a = seen(3, 20, (t) => { t.p.x = t.cat.x + 150; t.p.y = t.cat.y; });
  assert.ok(a.has('tailUpWalk') && a.has('rub'), `♥3 꼬리 세우고 걷기·몸 비비기 (${[...a]})`);
  // 서 있는 사람 옆: ♥3 천천히 눈 깜빡이기, ♥4 상체 들어 냐옹
  const b = seen(4, 180, (t) => { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; });
  assert.ok(b.has('slowBlink') && b.has('rearMeow'), `♥4 눈 깜빡이기·상체 들어 냐옹 (${[...b]})`);
  // 벤치에 앉아 있으면: ♥3 골골송, ♥5 꾹꾹이 → 잠
  const c = seen(3, 60, (t) => { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; t.p.seatId = 'bench-1'; });
  assert.ok(c.has('purrSit'), `♥3 벤치 옆 골골송 (${[...c]})`);
  const d = seen(5, 60, (t) => { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; t.p.seatId = 'bench-1'; });
  assert.ok(d.has('knead') && d.has('sleep'), `♥5 꾹꾹이 뒤 같이 잠 (${[...d]})`);
  // ♥4 쓰다듬기: 가끔 배 보이며 뒹굴고, 끝나면 머리 박치기
  const e = seen(4, 120, (t) => { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; }, (t) => { if (t.state.tick % (6 * TICK_RATE) === 0) { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; t.cats.pet('s1', place.id); } });
  assert.ok(e.has('roll') && e.has('headBump'), `♥4 뒹굴기·머리 박치기 (${[...e]})`);
  // ♥2 이하에서는 애정 동작이 나오지 않는다
  const f = seen(2, 60, (t) => { t.p.x = t.cat.x + 30; t.p.y = t.cat.y; t.p.seatId = 'bench-1'; });
  assert.ok(!['tailUpWalk', 'trotMeow', 'rub', 'rearMeow', 'purrSit', 'slowBlink', 'knead', 'roll'].some((x) => f.has(x)), `♥2 는 애정 동작 없음 (${[...f]})`);
  console.log('PASS: 애정 동작 — ♥3 꼬리 세우고 걷기·몸 비비기·눈 깜빡이기·골골송, ♥4 상체 들어 냐옹·뒹굴기·머리 박치기, ♥5 꾹꾹이');
}
