// Run from apps/server: pnpm exec tsx scripts/check-bond-ticket.ts
// 1일 단짝권 (첫걸음 퀘스트 보상): 계정마다 한 번, 고른 동물과 24시간 단짝(애정도·이름 짓기), 이미 진짜 단짝이면 못 씀,
// 끝나면 원래 애정도로 보이고 단짝권으로 지은 이름은 짓기 전 이름으로 (그 사이 다른 단짝이 새로 지었으면 그대로), DB 에 남아 다시 켜도 이어짐
import assert from 'node:assert/strict';
import { AFFECTION, BOND_TICKET, type AffectionMessage } from '@park/shared';
import { openDatabase } from '../src/db';
import { AnimalNames } from '../src/systems/animalNames';
import { BondTickets } from '../src/systems/bondTickets';
import { AffectionSystem } from '../src/systems/affection';
import { ParkState, AnimalState } from '../src/schema/ParkState';

const HOUR = 3_600_000;
const db = openDatabase({ path: ':memory:' });
let now = Date.UTC(2026, 11, 28, 3);
const clock = () => now;
const a = { id: 1, nickname: '첫걸음' }, b = { id: 2, nickname: '진짜단짝' };
try {
  const names = new AnimalNames(db.names, clock); await names.ready;
  const bonds = new BondTickets(db.bonds, names, clock); await bonds.ready;
  const ended: number[] = []; bonds.subscribe((r) => ended.push(r.userId));

  // 애정도 화면 값: 단짝권 동물만 최대로, DB 점수는 그대로
  const state = new ParkState(); state.animals.set('cat-cheese', new AnimalState()); state.animals.set('dog-bori', new AnimalState());
  const sent: AffectionMessage[] = [];
  const aff = new AffectionSystem(state, db.affection, (_s, m) => sent.push(m), clock);
  await db.affection.save(1, { animal: 'cat-cheese', points: 12, day: '2026-12-28', today: 0, seenAt: now }, now);
  aff.join('s1', 1); await new Promise((r) => setTimeout(r, 20));
  assert.equal(aff.pointsOf('s1', 'cat-cheese'), 12);

  assert.deepEqual(await bonds.claim(1, 'cat-cheese', true), { ok: false, error: 'BOND_ALREADY_BEST' });
  const r = await bonds.claim(1, 'cat-cheese', false);
  assert.ok(r.ok && r.row.until === now + BOND_TICKET.hours * HOUR);
  assert.deepEqual(await bonds.claim(1, 'dog-bori', false), { ok: false, error: 'BOND_USED' }, '계정마다 한 번');
  aff.setBond('s1', { animal: 'cat-cheese', until: r.row.until });
  assert.equal(aff.pointsOf('s1', 'cat-cheese'), AFFECTION.max, '단짝권 동물은 단짝');
  assert.equal(aff.realPointsOf('s1', 'cat-cheese'), 12, 'DB 점수는 그대로');
  assert.equal(aff.pointsOf('s1', 'dog-bori'), 0);
  const last = sent.at(-1)!;
  assert.equal(last.points['cat-cheese'], AFFECTION.max); assert.deepEqual(last.bond, { animal: 'cat-cheese', until: r.row.until });
  console.log('PASS: 한 번만, 이미 단짝이면 안 됨, 고른 동물만 단짝으로 보이고 DB 점수는 그대로');

  // 원래 이름이 있던 동물에 단짝권으로 새 이름 → 끝나면 원래 이름
  names.rename('cat-cheese', '치즈공주', b, true);
  now = r.row.grantedAt + HOUR;
  names.devEdit('cat-cheese', 'expire'); // 원래 이름의 보호 기간은 끝남
  bonds.beforeRename(1, 'cat-cheese');
  const ren = names.rename('cat-cheese', '노랑이', a, aff.pointsOf('s1', 'cat-cheese') >= AFFECTION.max);
  assert.ok(ren.ok, '단짝권으로 이름 짓기');
  bonds.beforeRename(1, 'cat-cheese');
  names.rename('cat-cheese', '노랑둥이', a, true);
  assert.equal(names.get('cat-cheese')!.name, '노랑둥이');

  // 다시 켜도 이어짐 (DB)
  const bonds2 = new BondTickets(db.bonds, names, clock); await bonds2.ready;
  assert.equal(bonds2.activeOf(1)?.animal, 'cat-cheese');
  assert.equal((await db.bonds.get(1))!.prevName!.name, '치즈공주', '처음 짓기 직전 이름만 남김');
  console.log('PASS: 단짝권으로 이름 짓기, 다시 켜도 단짝권·짓기 전 이름이 남음');

  now = r.row.until - 1000; bonds.sweep(); assert.equal(names.get('cat-cheese')!.name, '노랑둥이');
  now = r.row.until + 1000;
  aff.tick(state.tick = 20);
  assert.equal(aff.pointsOf('s1', 'cat-cheese'), 12, '끝나면 원래 애정도');
  assert.equal(sent.at(-1)!.points['cat-cheese'], 12); assert.equal(sent.at(-1)!.bond, null);
  bonds.sweep();
  assert.equal(names.get('cat-cheese')!.name, '치즈공주'); assert.equal(names.ownerOf('cat-cheese'), 2);
  assert.deepEqual(ended, [1]);
  assert.equal(bonds.activeOf(1), undefined); assert.equal(await bonds.used(1), true);
  assert.deepEqual(await bonds.claim(1, 'dog-bori', false), { ok: false, error: 'BOND_USED' }, '끝나도 다시 못 씀');
  console.log('PASS: 24시간 뒤 원래 애정도로, 단짝권으로 지은 이름은 원래 이름·주인으로, 다시 못 씀');

  // 이름이 없던 동물 + 그 사이 다른 단짝이 새로 지으면 그대로
  const c = await bonds.claim(3, 'dog-bori', false); assert.ok(c.ok);
  bonds.beforeRename(3, 'dog-bori'); names.rename('dog-bori', '보리보리', { id: 3, nickname: '셋' }, true);
  now = c.row.until + 1000; bonds.sweep();
  assert.equal(names.get('dog-bori'), undefined, '이름이 없던 동물은 다시 이름 없음');
  const d = await bonds.claim(4, 'dog-bori', false); assert.ok(d.ok);
  bonds.beforeRename(4, 'dog-bori'); names.rename('dog-bori', '바둑이', { id: 4, nickname: '넷' }, true);
  names.devEdit('dog-bori', 'expire'); names.rename('dog-bori', '진짜보리', b, true);
  now = d.row.until + 1000; bonds.sweep();
  assert.equal(names.get('dog-bori')!.name, '진짜보리', '다른 단짝이 새로 지은 이름은 그대로');
  console.log('PASS: 이름이 없던 동물은 다시 이름 없음, 그 사이 다른 단짝이 지은 이름은 그대로');
} finally {
  await db.close();
}
