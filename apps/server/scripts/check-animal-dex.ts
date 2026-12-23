// Run from apps/server: pnpm exec tsx scripts/check-animal-dex.ts
// 동물 도감: 쓰다듬어 준 동물이 계정마다 DB(animal_dex)에 남고, 처음 만나면 그 사람에게만 알림, 다시 들어오면 전부 받음
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_APPEARANCE, type AuthUser, type DexMessage } from '@park/shared';
import { openDatabase } from '../src/db';
import { HeldFoodState } from '../src/schema/ParkState';
import { favoriteTreat } from '@park/shared';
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
server.define('dex-test',TestRoom,{map,stats,races:db.races,dex:db.dex});
const transport=server.transport as unknown as {server:{address():{port:number}}};
const waitFor=async(fn:()=>boolean,ms=5000)=>{for(let i=0;i<ms/10;i++){if(fn())return;await delay(10);}throw Error('Timed out');};
try {
  // 저장소: 같은 동물은 한 번만, 처음 만난 순서대로, 계정마다 따로
  assert.equal(await db.dex.add(9,'dog-shiba',100),true);
  assert.equal(await db.dex.add(9,'dog-shiba',200),false,'두 번째는 새 친구 아님');
  assert.equal(await db.dex.add(9,'cat-cheese',150),true);
  assert.deepEqual(await db.dex.list(9),['dog-shiba','cat-cheese']);
  assert.deepEqual(await db.dex.list(8),[]);
  assert.equal(await db.dex.learnFavorite(9,'dog-corgi',300),true);
  assert.equal(await db.dex.learnFavorite(9,'dog-corgi',400),false,'두 번째는 새로 안 것 아님');
  assert.deepEqual(await db.dex.favorites(9),['dog-corgi']);assert.deepEqual(await db.dex.favorites(8),[]);
  assert.deepEqual(await db.dex.list(9),['dog-shiba','cat-cheese'],'좋아하는 간식을 알아내도 도감(만남)은 그대로');
  console.log('PASS: 도감 저장소 (한 번만, 만난 순서, 계정마다) · 알아낸 좋아하는 간식 (한 번만, 계정마다)');

  await server.listen(0,'127.0.0.1');
  const sdk=new Client(`http://127.0.0.1:${transport.server.address().port}`);
  const join=async(userId:number)=>{const r=await sdk.joinOrCreate('dex-test',{userId}),got:DexMessage[]=[];r.onMessage('dex',(m:DexMessage)=>got.push(m));return {r,got};};
  const a=await join(1),b=await join(2);
  const host=rooms[0]!;
  await waitFor(()=>a.got.length>0&&b.got.length>0);
  assert.deepEqual(a.got[0],{animals:[],met:{},fav:[]},'처음 들어오면 빈 도감');

  // 강아지 옆에 서서 쓰다듬으면 처음 만난 친구로 알림 (쓰다듬은 사람에게만)
  const pet=async(c:typeof a,id:string)=>{const d=host.state.animals.get(id)!,p=host.state.players.get(c.r.sessionId)!;p.x=d.x+20;p.y=d.y;c.r.send('pet',{animal:id});await delay(300);};
  await pet(a,'dog-corgi');
  const t0=Date.now(),fresh=a.got.at(-1)!,metAt=fresh.met?.['dog-corgi'];
  assert.deepEqual({...fresh,met:undefined},{animals:['dog-corgi'],fresh:true,met:undefined});
  assert.ok(typeof metAt==='number'&&Math.abs(metAt-t0)<5000,'처음 만난 시각');
  assert.equal(b.got.length,1,'다른 사람에게는 알리지 않음');
  const before=a.got.length;
  await delay(4500); // 쓰다듬기 동작이 끝난 뒤 다시
  await pet(a,'dog-corgi');
  assert.equal(a.got.length,before,'이미 만난 친구는 다시 알리지 않음');
  // 좋아하는 간식(A-5b)을 먹이면 알아냄 (처음 한 번만 알림), 다른 간식은 아님
  const feed=async(c:typeof a,id:string,item:string)=>{const p=host.state.players.get(c.r.sessionId)!;const f=new HeldFoodState();f.item=item;f.hand='right';p.hands.push(f);await delay(4500);await pet(c,id);await delay(300);p.hands.clear();};
  const favN=()=>a.got.filter((m)=>m.favFresh).length;
  await feed(a,'dog-shiba',favoriteTreat('dog-corgi'));
  assert.equal(favN(),0,'다른 간식이면 알아내지 못함');
  await feed(a,'dog-shiba',favoriteTreat('dog-shiba'));
  assert.deepEqual(a.got.filter((m)=>m.favFresh).at(-1),{animals:[],fresh:true,fav:['dog-shiba'],favFresh:true});
  await feed(a,'dog-shiba',favoriteTreat('dog-shiba'));
  assert.equal(favN(),1,'두 번째는 알리지 않음');
  assert.deepEqual(await db.dex.favorites(1),['dog-shiba']);
  console.log('PASS: 좋아하는 간식을 먹이면 알아내서 도감에 남고 처음 한 번만 알림');
  // 멀리서 보낸 쓰다듬기는 기록하지 않음
  const beforeFar=a.got.length;
  host.state.players.get(a.r.sessionId)!.x+=400;a.r.send('pet',{animal:'dog-shiba'});await delay(300);
  assert.equal(a.got.length,beforeFar,'멀리서는 기록 안 함');
  a.r.send('pet',{animal:'nobody'});await delay(200);
  assert.deepEqual(await db.dex.list(1),['dog-corgi']);
  console.log('PASS: 쓰다듬으면 처음 한 번만 새 친구 알림, 멀거나 없는 동물은 무시');

  // 다시 들어오면 지금까지 만난 친구 전부
  await a.r.leave();await delay(200);
  const again=await join(1);await waitFor(()=>again.got.length>0);
  assert.deepEqual(again.got[0],{animals:['dog-corgi'],met:{'dog-corgi':metAt},fav:['dog-shiba']},'다시 들어오면 알아낸 좋아하는 간식도');
  console.log('PASS: 다시 들어오면 만난 친구 목록과 처음 만난 시각을 받음');
  await again.r.leave();await b.r.leave();
} finally {
  await server.gracefullyShutdown(false).catch(()=>{});
  await db.close();
}
process.exit(0);
