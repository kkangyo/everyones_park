// Run from apps/server: pnpm exec tsx scripts/check-animal-dex.ts
// A-5c 다시 만나기 (방 전체): ♥4 친구를 3일 못 보다 들어와 곁에 가면, 줄어든 애정도·다시 만남 알림, 강아지는 뛰어오르며 반기고, DB 에 만난 시각
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { AFFECTION_DECAY, DEFAULT_APPEARANCE, type AffectionMessage, type AuthUser } from '@park/shared';
import { openDatabase } from '../src/db';
import { ParkRoom } from '../src/rooms/ParkRoom';
import { loadParkMap } from '../src/map';
import type { StatsService } from '../src/systems/stats';
const requireClient=createRequire(resolve('../client/package.json'));
const { Client }=requireClient('@colyseus/sdk');
const rooms: TestRoom[]=[];
class TestRoom extends ParkRoom {
  static async onAuth(_token: string | undefined, options: unknown, _context: AuthContext): Promise<AuthUser> {
    const userId=(options as {userId:number}).userId;
    return {userId,nickname:`도감${userId}`,...DEFAULT_APPEARANCE};
  }
  onCreate(options: Parameters<ParkRoom['onCreate']>[0]) { super.onCreate(options);rooms.push(this); }
}
const stats={join(){},leave(){},snack(){}} as unknown as StatsService;
const map=loadParkMap();
const db=openDatabase({path:':memory:'});
const server=new Server({transport:new WebSocketTransport({pingInterval:0}),greet:false,gracefullyShutdown:false});
server.define('dex-test',TestRoom,{map,stats,races:db.races,dex:db.dex,affection:db.affection});
const transport=server.transport as unknown as {server:{address():{port:number}}};
const waitFor=async(fn:()=>boolean,ms=5000)=>{for(let i=0;i<ms/10;i++){if(fn())return;await delay(10);}throw Error('Timed out');};
const DAY=86_400_000;
try {
  // 3일 전에 마지막으로 만난 ♥4(70) 강아지
  await db.affection.save(5,{animal:'dog-shiba',points:70,day:'2026-12-20',today:0,seenAt:Date.now()-3*DAY},Date.now()-3*DAY);
  await server.listen(0,'127.0.0.1');
  const sdk=new Client(`http://127.0.0.1:${transport.server.address().port}`);
  const r=await sdk.joinOrCreate('dex-test',{userId:5}),got:AffectionMessage[]=[];r.onMessage('affection',(m:AffectionMessage)=>got.push(m));r.onMessage('dex',()=>{});
  const host=rooms[0]!;
  await waitFor(()=>got.length>0);
  const lost=2*AFFECTION_DECAY.perDay;
  assert.equal(got[0]!.points['dog-shiba'],70-lost,'들어오면 줄어든 애정도');assert.deepEqual(got[0]!.decayed,{'dog-shiba':lost});
  // 강아지 바로 옆 (집에서 쉬는 중이라 멀리 안 감)
  const dog=host.state.animals.get('dog-shiba')!,p=host.state.players.get(r.sessionId)!;
  const acts:string[]=[];
  p.x=dog.x+60;p.y=dog.y;
  for(let i=0;i<150;i++){await delay(100);if(acts.at(-1)!==dog.action)acts.push(dog.action);if(got.some((m)=>m.reunion)&&acts.includes('spin'))break;}
  console.log(`  강아지: ${acts.join('→')}`);
  const re=got.find((m)=>m.reunion);
  assert.deepEqual(re?.reunion,{animal:'dog-shiba',days:3},'다시 만남 알림');
  assert.ok(acts.includes('jumpGreet')&&acts.includes('spin'),'♥3 이라도 뛰어오르며 반기고 빙글');
  const row=(await db.affection.list(5)).find((x)=>x.animal==='dog-shiba')!;
  assert.ok(Date.now()-row.seenAt<20_000&&row.points===70-lost,'만난 시각과 줄어든 점수를 DB 에 남김');
  console.log('PASS: 방에서 — 3일 못 본 ♥4 강아지: 들어오면 줄어든 애정도, 곁에 가면 다시 만남 알림·뛰어오르며 반김, DB 에 만난 시각');
  r.leave();
} finally { await server.gracefullyShutdown(false).catch(()=>{}); db.close(); process.exit(process.exitCode ?? 0); }
