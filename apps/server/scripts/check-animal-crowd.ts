// Run from apps/server: pnpm exec tsx scripts/check-animal-crowd.ts
// A-5c 겹치지 않기: 한 사람 곁에 강아지·고양이가 여럿 모여도 서로 겹치지 않는다 (서 있을 때·걷다 멈출 때·벤치에 앉았을 때, 주인·단짝)
import assert from 'node:assert/strict';
import { TICK_RATE } from '@park/shared';
import { loadParkMap } from '../src/map';
import { ParkState, PlayerState } from '../src/schema/ParkState';
import { CatSystem } from '../src/systems/cats';
import { DogSystem } from '../src/systems/dogs';

const map = loadParkMap();
const MIN = Number(process.env.MIN ?? 26); // 두 동물 몸 중심 사이 최소 (px)
const dogsIds = map.animals.filter((a) => a.kind === 'dog').map((a) => a.id), catIds = map.animals.filter((a) => a.kind === 'cat').map((a) => a.id);
const run = (name: string, opts: { owner: boolean; seat?: boolean; walk?: boolean; ids: string[] }) => {
  const state = new ParkState(), p = new PlayerState(); state.players.set('s1', p);
  const seat = map.seats.find((s) => s.kind === 'bench')!;
  const spot = opts.seat ? { x: seat.slots[0]!.x, y: seat.slots[0]!.y } : { x: seat.slots[0]!.x, y: seat.slots[0]!.y + 70 };
  Object.assign(p, spot);
  if (opts.seat) { p.seatId = seat.id; p.seatSlot = 0; p.facing = seat.facing; }
  const ids = new Set(opts.ids), lv = (_s: string, a: string) => (ids.has(a) ? 5 : 0), ownerOf = (a: string) => (opts.owner && ids.has(a) ? 's1' : undefined);
  const cats = new CatSystem(state, map.animals, map.grid, () => 1, lv, ownerOf, map.seats), dogs = new DogSystem(state, map.animals, map.grid, lv, ownerOf);
  // 모두 사람 근처에서 시작 (가까이 흩어서)
  let k = 0;
  for (const id of ids) { const a = state.animals.get(id)!; a.x = spot.x + 90 * Math.cos(k * 1.3); a.y = spot.y + 90 * Math.sin(k * 1.3); k++; }
  for (const c of (cats as unknown as { cats: { state: { x: number; y: number }; place: { id: string } }[] }).cats) Object.assign(c.state, { x: state.animals.get(c.place.id)!.x, y: state.animals.get(c.place.id)!.y });
  for (const d of (dogs as unknown as { dogs: { state: { x: number; y: number }; place: { id: string } }[] }).dogs) Object.assign(d.state, { x: state.animals.get(d.place.id)!.x, y: state.animals.get(d.place.id)!.y });
  let worst = Infinity, bad = 0, checked = 0, pair = '', moveBad = 0, moveChecked = 0;
  const moving = (a: { action: string }) => ['walk', 'run', 'tailUpWalk', 'trotMeow', 'rub', 'hop'].includes(a.action);
  for (let t = 1; t < TICK_RATE * 90; t++) {
    state.tick = t;
    if (opts.walk) { const ph = Math.floor(t / (TICK_RATE * 15)) % 2; p.moving = ph === 0 && t % (TICK_RATE * 15) < TICK_RATE * 4; if (p.moving) p.x += (ph === 0 ? 1 : -1) * 60 / TICK_RATE; }
    cats.tick(t); dogs.tick(t);
    if (t < TICK_RATE * 20 || t % 5) continue;
    // 사람 곁(160px 안)에 모인 동물끼리
    const near = [...ids].map((id) => [id, state.animals.get(id)!] as const).filter(([, a]) => Math.hypot(a.x - p.x, a.y - p.y) < 160);
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
      const [ia, a] = near[i]!, [ib, b] = near[j]!, d = Math.hypot(a.x - b.x, a.y - b.y);
      if (moving(a) || moving(b)) { moveChecked++; if (d < MIN - 8) moveBad++; continue; }
      checked++; if (d < MIN) bad++;
      if (d < worst) { worst = d; pair = `${ia}·${ib} (${a.action}/${b.action})`; }
    }
  }
  console.log(`  ${name}: 멈춰 있을 때 가장 가까운 ${worst.toFixed(0)}px ${pair} · ${MIN}px 안 ${bad}/${checked} · 걷는 중 ${MIN - 8}px 안 ${moveBad}/${moveChecked}`);
  return { worst, ratio: bad / Math.max(1, checked), moving: moveBad / Math.max(1, moveChecked) };
};
const groups = { 강아지5: dogsIds, 강아지3고양이3: [...dogsIds.slice(0, 3), ...catIds.slice(0, 3)], 고양이4: catIds.slice(0, 4) };
const results: number[] = [], walking: number[] = [];
for (const [g, ids] of Object.entries(groups)) for (const owner of [true, false]) for (const mode of ['stand', 'walk', 'seat'] as const) {
  if (!owner && mode === 'walk') continue;
  const r = run(`${g} ${owner ? '주인' : '♥5'} ${mode}`, { owner, ids, seat: mode === 'seat', walk: mode === 'walk' });
  results.push(r.ratio); walking.push(r.moving);
}
const worst = Math.max(...results), worstWalk = Math.max(...walking);
if (process.env.REPORT) process.exit(0);
assert.ok(worst <= 0.02, `멈춰 있을 때 겹친 시간이 2% 넘음 (${(worst * 100).toFixed(1)}%)`);
assert.ok(worstWalk <= 0.08, `걷는 중 겹친 시간이 8% 넘음 (${(worstWalk * 100).toFixed(1)}%)`);
console.log(`PASS: 한 사람 곁에 강아지·고양이 여럿이 모여도 멈춰 있을 때 ${MIN}px 안으로 겹치지 않음 (가장 나쁜 ${(worst * 100).toFixed(1)}%), 걷는 중 ${MIN - 8}px 안 ${(worstWalk * 100).toFixed(1)}%`);
