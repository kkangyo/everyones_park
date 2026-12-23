// Run from apps/server: pnpm exec tsx scripts/check-animal-names.ts
// 동물 이름 A-4: 단짝(♥5)만 짓기, 닉네임 규칙·금지어, 지은 사람은 7일 동안 주인 (다른 단짝도 못 바꿈, 주인이 고쳐도 기한은 그대로),
// 이름·주인은 다른 단짝이 새로 지을 때까지 그대로 (보호 기간이 지나도), 보호 기간이 지나면 다른 단짝이 지어 새 주인, DB 에 남아 서버를 다시 켜도 그대로, 모든 채널에 같은 이름
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { AFFECTION, ANIMAL_NAME, DEFAULT_APPEARANCE, type AuthUser, type NameAnimalResult } from '@park/shared';
import { openDatabase } from '../src/db';
import { ParkRoom } from '../src/rooms/ParkRoom';
import { loadParkMap } from '../src/map';
import type { StatsService } from '../src/systems/stats';
import { AnimalNames } from '../src/systems/animalNames';

const DAY = 86_400_000;
const db = openDatabase({ path: ':memory:' });
let now = Date.UTC(2026, 11, 22, 3);
const a = { id: 1, nickname: '단짝일호' }, b = { id: 2, nickname: '단짝이호' };
try {
  const names = new AnimalNames(db.names, () => now); await names.ready;
  assert.deepEqual(names.rename('cat-cheese', '치즈공주', a, false), { ok: false, error: 'NAME_NOT_BEST' });
  assert.equal((names.rename('cat-cheese', '치', a, true) as { error: string }).error, 'NICKNAME_LENGTH');
  assert.equal((names.rename('cat-cheese', '치즈!!', a, true) as { error: string }).error, 'NICKNAME_CHARS');
  assert.equal((names.rename('cat-cheese', '운영자', a, true) as { error: string }).error, 'NICKNAME_BANNED');
  const first = names.rename('cat-cheese', '  치즈   공주 ', a, true);
  assert.ok(first.ok && first.row.name === '치즈 공주' && first.row.ownerId === 1, '공백 정리하고 지음');
  assert.equal(names.ownerOf('cat-cheese'), 1);
  console.log('PASS: 단짝만, 닉네임 규칙·금지어, 지은 사람이 주인');

  now += 2 * DAY;
  assert.deepEqual(names.rename('cat-cheese', '노랑이', b, true), { ok: false, error: 'NAME_HELD', daysLeft: ANIMAL_NAME.holdDays - 2 });
  const fix = names.rename('cat-cheese', '치즈왕자', a, true);
  assert.ok(fix.ok && fix.row.heldFrom === first.row.heldFrom, '주인이 고쳐도 기한은 그대로');
  assert.equal((names.rename('cat-cheese', '치즈왕자', a, true) as { error: string }).error, 'NAME_SAME');
  console.log('PASS: 기한 안에는 다른 단짝이 못 바꾸고(남은 날 안내), 주인은 고칠 수 있지만 기한은 늘지 않음');

  now += (ANIMAL_NAME.holdDays - 2) * DAY;
  now += 30 * DAY;
  assert.equal(names.ownerOf('cat-cheese'), 1, '보호 기간이 지나도 주인은 그대로');
  assert.equal(names.get('cat-cheese')?.name, '치즈왕자', '이름도 그대로');
  assert.equal((names.rename('cat-cheese', '치즈왕자', a, true) as { error: string }).error, 'NAME_SAME');
  // 이름 지키기: 주인만, 단짝이어야, 보호 기간이 끝난 뒤에만. 지키면 지금부터 다시 보호
  assert.equal((names.keep('cat-cheese', b, true) as { error: string }).error, 'NAME_NOT_OWNER');
  assert.equal((names.keep('cat-cheese', a, false) as { error: string }).error, 'NAME_NOT_BEST');
  const kept = names.keep('cat-cheese', a, true);
  assert.ok(kept.ok && kept.row.name === '치즈왕자' && kept.row.heldFrom === now, '지키면 이름 그대로 다시 보호');
  assert.deepEqual(names.keep('cat-cheese', a, true), { ok: false, error: 'NAME_KEEP_EARLY', daysLeft: ANIMAL_NAME.holdDays });
  assert.equal((names.rename('cat-cheese', '노랑이', b, true) as { error: string }).error, 'NAME_HELD', '지킨 동안은 다른 단짝이 못 바꿈');
  now += ANIMAL_NAME.holdDays * DAY;
  const next = names.rename('cat-cheese', '노랑이', b, true);
  assert.ok(next.ok && next.row.ownerId === 2 && next.row.heldFrom === now, '다른 단짝이 새 주인');
  const again = new AnimalNames(db.names, () => now); await again.ready;
  assert.equal(again.get('cat-cheese')?.name, '노랑이'); assert.equal(again.ownerOf('cat-cheese'), 2);
  console.log('PASS: 보호 기간이 지나도 이름·주인은 그대로, 주인은 이름 지키기로 다시 보호(주인·단짝만, 기간 끝난 뒤만), 지키지 않으면 다른 단짝이 새로 지어 새 주인, DB 에서 다시 읽어도 그대로');
} finally { /* db 는 아래 방 검사에서 이어 쓴다 */ }

// 방 두 개(채널 둘)에서: 단짝이 지은 이름이 두 채널의 AnimalState 에 같이 보인다
const requireClient = createRequire(resolve('../client/package.json'));
const { Client } = requireClient('@colyseus/sdk');
const rooms: TestRoom[] = [];
class TestRoom extends ParkRoom {
  static async onAuth(_t: string | undefined, options: unknown, _c: AuthContext): Promise<AuthUser> {
    const userId = (options as { userId: number }).userId;
    return { userId, nickname: `이름${userId}`, ...DEFAULT_APPEARANCE };
  }
  onCreate(options: Parameters<ParkRoom['onCreate']>[0]) { super.onCreate(options); rooms.push(this); }
}
const stats = { join() {}, leave() {}, snack() {} } as unknown as StatsService;
const map = loadParkMap(), shared = new AnimalNames(db.names, () => now);
const server = new Server({ transport: new WebSocketTransport({ pingInterval: 0 }), greet: false, gracefullyShutdown: false });
server.define('names-test', TestRoom, { map, stats, races: db.races, dex: db.dex, affection: db.affection, names: shared });
const transport = server.transport as unknown as { server: { address(): { port: number } } };
const waitFor = async (fn: () => boolean, ms = 5000) => { for (let i = 0; i < ms / 10; i++) { if (fn()) return; await delay(10); } throw Error('Timed out'); };
try {
  await db.affection.save(11, { animal: 'dog-corgi', points: AFFECTION.max, day: '2026-12-22', today: 0, seenAt: now }, now);
  await server.listen(0, '127.0.0.1');
  const sdk = new Client(`http://127.0.0.1:${transport.server.address().port}`);
  const join = async (userId: number, create = false) => { const r = create ? await sdk.create('names-test', { userId }) : await sdk.joinOrCreate('names-test', { userId }); const got: NameAnimalResult[] = []; r.onMessage('nameAnimal', (m: NameAnimalResult) => got.push(m)); return { r, got }; };
  const best = await join(11, true), other = await join(12, true);
  await waitFor(() => rooms.length === 2); await delay(200);
  // 노랑이(cat-cheese)는 위에서 지은 이름이 처음부터 보인다
  assert.equal(rooms[0]!.state.animals.get('cat-cheese')?.petName, '노랑이');
  other.r.send('nameAnimal', { animal: 'dog-corgi', name: '코코' }); await waitFor(() => other.got.length > 0);
  assert.deepEqual(other.got[0], { animal: 'dog-corgi', ok: false, error: 'NAME_NOT_BEST' });
  best.r.send('nameAnimal', { animal: 'dog-corgi', name: '코코' }); await waitFor(() => best.got.length > 0);
  assert.deepEqual(best.got[0], { animal: 'dog-corgi', ok: true, name: '코코' });
  for (const room of rooms) {
    const s = room.state.animals.get('dog-corgi')!;
    assert.equal(s.petName, '코코'); assert.equal(s.petBy, '이름11'); assert.equal(s.petUntil, now + ANIMAL_NAME.holdDays * DAY);
  }
  console.log('PASS: 방(채널) 두 곳 모두 같은 이름·지은 사람·기한, 단짝이 아니면 거절');
  // A-4b: 이름을 지은 사람이 있는 방에서는 그 강아지가 주인에게 달려오고, 주인이 없는 방의 강아지는 그대로
  const host = rooms.find((r) => r.state.players.has(best.r.sessionId))!, other2 = rooms.find((r) => r !== host)!;
  const me = host.state.players.get(best.r.sessionId)!, dog = host.state.animals.get('dog-corgi')!, far = other2.state.animals.get('dog-corgi')!;
  const d0 = Math.hypot(dog.x - me.x, dog.y - me.y), f0 = { x: far.x, y: far.y };
  // 코기 집은 입구에서 2,600px 남짓 떨어져 있다 (뛰어서 30초 안팎)
  await waitFor(() => Math.hypot(dog.x - me.x, dog.y - me.y) < 80, 60000);
  assert.ok(Math.hypot(far.x - f0.x, far.y - f0.y) < 400, '주인이 없는 채널의 강아지는 평소대로');
  console.log(`PASS: 주인이 있는 채널의 강아지가 주인에게 달려옴 (${d0.toFixed(0)}px → 80px 안)`);
  await best.r.leave(); await other.r.leave();
} finally {
  await server.gracefullyShutdown(false).catch(() => {});
  await db.close();
}
process.exit(0);
