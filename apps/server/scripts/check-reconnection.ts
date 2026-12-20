// Run from apps/server: pnpm exec tsx scripts/check-reconnection.ts
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_APPEARANCE, RECONNECT_GRACE_SEC, truckFrontPoint, type AuthUser } from '@park/shared';
import { ParkRoom, kick } from '../src/rooms/ParkRoom';
import { loadParkMap } from '../src/map';
import { HeldFoodState } from '../src/schema/ParkState';
import type { StatsService } from '../src/systems/stats';
const requireClient=createRequire(resolve('../client/package.json'));
const { Client }=requireClient('@colyseus/sdk');
const rooms: TestRoom[]=[];
class TestRoom extends ParkRoom {
  static async onAuth(_token: string | undefined, options: unknown, _context: AuthContext): Promise<AuthUser> {
    const userId=(options as {userId:number}).userId;
    return {userId,nickname:`복귀시험${userId}`,...DEFAULT_APPEARANCE};
  }
  onCreate(options: Parameters<ParkRoom['onCreate']>[0]) { super.onCreate(options);rooms.push(this); }
}
const stats={join(){},leave(){},snack(){}} as unknown as StatsService;
const server=new Server({transport:new WebSocketTransport({pingInterval:0}),greet:false,gracefullyShutdown:false});
server.define('reconnect-test',TestRoom,{map:loadParkMap(),stats,races:{submit:async()=>({best:0,rank:1,saved:true})}});
const transport=server.transport as unknown as {server:{address():{port:number}}};
const waitFor=async(fn:()=>boolean)=>{for(let i=0;i<200;i++){if(fn())return;await delay(10);}throw Error('Timed out');};
const ready=async(room:any)=>{await waitFor(()=>!!room.state?.players?.get(room.sessionId));return room;};
const drop=async(room:any,host:TestRoom)=>{
  room.reconnection.enabled=false;
  host.clients.get(room.sessionId)!.ref.terminate();
  await waitFor(()=>!!(host as any)._reservedSeatTimeouts[room.sessionId]);
  assert.equal((host as any)._reservedSeatTimeouts[room.sessionId]._idleTimeout,180_000);
};
try {
  await server.listen(0,'127.0.0.1');
  const sdk=new Client(`http://127.0.0.1:${transport.server.address().port}`);
  let room=await ready(await sdk.joinOrCreate('reconnect-test',{userId:1}));
  const host=rooms[0]!,id=room.sessionId;
  const p=host.state.players.get(id)!;
  const map=loadParkMap(),front=truckFrontPoint(map.trucks.find(t=>t.def.id==='drink')!);
  p.x=front.x;p.y=front.y;p.seq=42;p.moving=true;
  const food=new HeldFoodState();food.item='bungeoppang-red';food.hand='right';p.hands.push(food);
  room.send('order',{truck:'drink',item:'yuja-tea'});
  await waitFor(()=>p.orderTruck==='drink');
  const token=room.reconnectionToken;
  await drop(room,host);
  assert.equal(RECONNECT_GRACE_SEC,180);assert.equal(p.moving,false);
  assert.equal(host.state.players.get(id),p);assert.equal(p.orderTruck,'drink');
  room=await ready(await sdk.reconnect(token));
  assert.equal(room.sessionId,id);assert.equal(room.state.players.get(id).x,front.x);
  assert.equal(room.state.players.get(id).seq,42);assert.equal(room.state.players.get(id).hands[0].item,'bungeoppang-red');
  assert.equal(room.state.players.get(id).orderTruck,'drink');
  console.log('PASS: 180-second reservation; same session, position, input sequence, food and order restored');
  // SDK automatic retry, including a drop within five seconds of rejoining.
  Object.assign(room.reconnection,{enabled:true,minUptime:0,minDelay:20,maxDelay:20,maxRetries:20});
  let resumed=false;room.onReconnect(()=>resumed=true);
  host.clients.get(id)!.ref.terminate();await waitFor(()=>resumed&&host.clients.length===1);
  assert.equal(host.state.players.get(id),p);
  console.log('PASS: automatic reconnection');
  await drop(room,host);
  const expiredToken=room.reconnectionToken;
  const timer=(host as any)._reservedSeatTimeouts[id];const expire=timer._onTimeout;clearTimeout(timer);expire();
  await waitFor(()=>!host.state.players.has(id));
  await assert.rejects(()=>sdk.reconnect(expiredToken));
  console.log('PASS: expiration cleans up player and invalidates reconnection token');
  let explicit=await ready(await sdk.joinOrCreate('reconnect-test',{userId:2}));
  const h2=rooms.find(r=>r.roomId===explicit.roomId)!;
  const explicitId=explicit.sessionId;await explicit.leave();await waitFor(()=>!h2.state.players.has(explicitId));
  assert.equal((h2 as any)._reservedSeatTimeouts[explicitId],undefined);
  console.log('PASS: intentional leave does not reserve a player');
  let old=await ready(await sdk.joinOrCreate('reconnect-test',{userId:3}));
  const h3=rooms.find(r=>r.roomId===old.roomId)!,oldId=old.sessionId;
  await drop(old,h3);
  const replacement=await ready(await sdk.joinOrCreate('reconnect-test',{userId:3}));
  await waitFor(()=>!h3.state.players.has(oldId));
  assert.equal((h3 as any)._reservedSeatTimeouts[oldId],undefined);
  console.log('PASS: duplicate login cancels the old reservation');
  const h4=rooms.find(r=>r.roomId===replacement.roomId)!;await drop(replacement,h4);
  assert.equal(kick('복귀시험3',0),true);await waitFor(()=>!h4.state.players.has(replacement.sessionId));
  console.log('PASS: admin kick also cancels a disconnected reservation');
} finally { await server.gracefullyShutdown(false); }
