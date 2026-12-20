// Run from apps/server: pnpm exec tsx scripts/check-sleds.ts
// 얼어붙은 호수 썰매 8-13: 카운터 앞에서만 빌리기, 빈손 확인, 다른 썰매와 떨어진 자리, 탄 동안은 그 연못 얼음 위만, 대여소 가까이에서만 내리기
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_APPEARANCE, SLED_BUMP_DIST, SLED_BUMP_KICK, SLED_MAX_BACK, SLED_MAX_SPEED, SLED_SPACING_PX, TICK_SEC, isBlockedTile, sledInputToward, sledStep, type AuthUser, type NoticeMessage } from '@park/shared';
import { ParkRoom } from '../src/rooms/ParkRoom';
import { loadParkMap } from '../src/map';
import { HeldFoodState } from '../src/schema/ParkState';
import type { StatsService } from '../src/systems/stats';
const requireClient=createRequire(resolve('../client/package.json'));
const { Client }=requireClient('@colyseus/sdk');
const rooms: TestRoom[]=[];
class TestRoom extends ParkRoom {
  static async onAuth(_token: string | undefined, options: unknown, _context: AuthContext): Promise<AuthUser> {
    const userId=(options as {userId:number}).userId;
    return {userId,nickname:`썰매${userId}`,...DEFAULT_APPEARANCE};
  }
  onCreate(options: Parameters<ParkRoom['onCreate']>[0]) { super.onCreate(options);rooms.push(this); }
}
const stats={join(){},leave(){},snack(){}} as unknown as StatsService;
const map=loadParkMap();
const server=new Server({transport:new WebSocketTransport({pingInterval:0}),greet:false,gracefullyShutdown:false});
server.define('sled-test',TestRoom,{map,stats});
const transport=server.transport as unknown as {server:{address():{port:number}}};
const waitFor=async(fn:()=>boolean,ms=20000)=>{for(let i=0;i<ms/10;i++){if(fn())return;await delay(10);}throw Error('Timed out');};
// 실제 화면처럼 틱(50ms)마다 입력 하나
let seq=0;const push=async(r:{send(t:string,m:unknown):void},x:number,y:number,n:number)=>{for(let i=0;i<n;i++){r.send('input',{seq:++seq,x,y});await delay(50);}};
// 썰매: 왼손(l)·오른손(r) 꼬챙이 버튼을 n 틱 동안
const pole=async(r:{send(t:string,m:unknown):void},l:0|1,rr:0|1,n:number,b:0|1=0)=>{for(let i=0;i<n;i++){r.send('input',{seq:++seq,x:0,y:0,l,r:rr,b});await delay(50);}};
try {
  assert.equal(map.sledRentals.length,2,'landmarks 에 썰매 대여소 두 곳');
  const north=map.sledRentals.find(r=>r.id==='sled-north')!,south=map.sledRentals.find(r=>r.id==='sled-south')!;
  const gn=map.sledGrids.get(north.id)!,gs=map.sledGrids.get(south.id)!,T=map.grid.tileSize;
  const open=(g:typeof gn)=>g.blocked.reduce((n,b)=>n+(b?0:1),0);
  // 두 연못은 목교 밑으로 이어진 썰매장 하나. 얼음 칸은 걸어서는 못 가고, 다리 밑 칸은 위로 걸어 다닌다. 길과 맞닿은 다리 끝 칸은 썰매가 못 지나감
  assert.ok(open(gn)>400,`호수 칸 ${open(gn)}`);
  assert.ok(gn.blocked.every((b,i)=>b===gs.blocked[i]),'두 대여소가 같은 썰매장');
  const ground=(JSON.parse(readFileSync(resolve('../../assets/maps/park.json'),'utf8')) as {layers:{name:string,data?:number[]}[]}).layers.find(l=>l.name==='ground')!.data!;
  const under=[...gn.blocked].map((b,i)=>!b&&ground[i]===15?i:-1).filter(i=>i>=0);
  assert.ok(under.length>=20,`다리 밑 칸 ${under.length}`);
  assert.ok(gn.blocked.every((b,i)=>b||ground[i]===15||map.grid.blocked[i]),'다리 밑이 아닌 썰매장 칸은 걸어서는 막힌 칸');
  assert.ok(ground.every((g,i)=>g!==15||![1,-1,map.grid.cols,-map.grid.cols].some(d=>ground[i+d]===3)||gn.blocked[i]),'길과 맞닿은 다리 끝 칸은 막힘');
  assert.ok(!isBlockedTile(map.grid,Math.floor(north.access.x/T),Math.floor(north.access.y/T)),'카운터 앞은 걸어서 갈 수 있음');
  console.log(`PASS: 호수 썰매장 ${open(gn)}칸 (다리 밑 ${under.length}칸으로 두 연못이 이어짐), 얼음은 걸어서는 못 들어감`);

  await server.listen(0,'127.0.0.1');
  const sdk=new Client(`http://127.0.0.1:${transport.server.address().port}`);
  const room=await sdk.joinOrCreate('sled-test',{userId:1}),room2=await sdk.joinOrCreate('sled-test',{userId:2});
  const notices:NoticeMessage[]=[];room.onMessage('notice',(n:NoticeMessage)=>notices.push(n));
  const host=rooms[0]!;await waitFor(()=>host.state.players.has(room.sessionId)&&host.state.players.has(room2.sessionId));
  const p=host.state.players.get(room.sessionId)!,q=host.state.players.get(room2.sessionId)!;

  // 카운터에서 멀면 무시
  room.send('sled',{act:'rent'});await delay(200);assert.equal(p.sled,'');
  console.log('PASS: 대여소에서 멀면 빌리지 못함');

  // 간식을 들고 있으면 안내만
  Object.assign(p,north.access);
  const food=new HeldFoodState();food.item='bungeoppang-red';food.hand='right';p.hands.push(food);
  room.send('sled',{act:'rent'});await waitFor(()=>notices.some(n=>n.code==='SLED_HANDS_BUSY'));assert.equal(p.sled,'');
  p.hands.splice(0,1);
  console.log('PASS: 손에 간식이 있으면 SLED_HANDS_BUSY');

  // 빌리면 썰매 놓는 자리(얼음)로, 얼음 쪽을 본다
  room.send('sled',{act:'rent'});await waitFor(()=>p.sled===north.id);
  assert.deepEqual({x:p.x,y:p.y},north.board);assert.equal(p.facing,north.facing);
  console.log('PASS: 빌리면 얼음 위 썰매 놓는 자리에 앉음');

  // 두 번째 사람은 다른 썰매와 떨어진 자리
  Object.assign(q,north.access);room2.send('sled',{act:'rent'});await waitFor(()=>q.sled===north.id);
  const gap=Math.hypot(p.x-q.x,p.y-q.y);assert.ok(gap>=SLED_SPACING_PX,`두 썰매 사이 ${gap}px`);
  assert.ok(!isBlockedTile(gn,Math.floor(q.x/T),Math.floor(q.y/T)));
  console.log(`PASS: 두 번째 썰매는 ${gap.toFixed(0)}px 떨어진 얼음 위`);

  // 꼬챙이로 밀기 (8-14). 걷기 입력(x·y)으로는 움직이지 않는다
  const at={x:p.x,y:p.y};await push(room,1,0,10);await delay(200);assert.deepEqual({x:p.x,y:p.y},at);
  console.log('PASS: 썰매를 타면 방향키(걷기 입력)로는 움직이지 않음');
  // 두 손 한 번 밀기: 미는 동안 빨라졌다가 마찰로 서서히 느려져 멈춘다. 보는 쪽(아래)으로 곧게
  const h0=p.heading,speeds:number[]=[];
  await pole(room,1,1,1);
  for(let i=0;i<90;i++){room.send('input',{seq:++seq,x:0,y:0,l:0,r:0});await delay(50);speeds.push(Math.hypot(p.vx,p.vy));}
  const peak=Math.max(...speeds),peakAt=speeds.indexOf(peak);
  assert.ok(peak>60&&peak<=SLED_MAX_SPEED,`가장 빠를 때 ${peak.toFixed(0)}px/s`);
  assert.ok(speeds.slice(peakAt).every((v,i,a)=>i===0||v<=a[i-1]!+1e-9),'다 밀고 나면 점점 느려짐');
  assert.equal(speeds[speeds.length-1],0,'결국 멈춤');
  assert.ok(p.y-at.y>60&&Math.abs(p.x-at.x)<2&&Math.abs(p.heading-h0)<1e-9,`곧게 ${(p.y-at.y).toFixed(0)}px 나아감`);
  console.log(`PASS: 두 손으로 한 번 밀면 ${peak.toFixed(0)}px/s 까지 빨라졌다 멈춤 (${(p.y-at.y).toFixed(0)}px 미끄러짐)`);
  // 한 손만 밀면 그쪽으로 돈다 (왼손 = 왼쪽 = 각도 +). 8방향이 아니라 조금씩
  const h1=p.heading;await pole(room,1,0,1);await pole(room,0,0,40);
  const turnL=p.heading-h1;assert.ok(turnL>0.55&&turnL<0.7,`왼손 한 번에 약 35° (${turnL.toFixed(2)}rad)`);
  const h2=p.heading;await pole(room,0,1,1);await pole(room,0,0,40);
  const turnR=p.heading-h2;assert.ok(Math.abs(turnR+turnL)<1e-6,`오른손 한 번에 ${turnR.toFixed(2)}rad`);
  console.log(`PASS: 한 손 밀기 한 번에 ${(turnL*180/Math.PI).toFixed(0)}° 돌기 (왼손 +, 오른손 −)`);
  // 뒤로 밀기(S): 보는 방향은 그대로, 똑바로 뒤로만. 계속 밀어도 SLED_MAX_BACK 까지
  const h3=p.heading,b0={x:p.x,y:p.y};let back=0;
  for(let i=0;i<30;i++){room.send('input',{seq:++seq,x:0,y:0,l:0,r:0,b:1});await delay(50);back=Math.max(back,Math.hypot(p.vx,p.vy));}
  await pole(room,0,0,60);
  const f3={x:Math.sin(h3),y:Math.cos(h3)},along=(p.x-b0.x)*f3.x+(p.y-b0.y)*f3.y,side=Math.abs((p.x-b0.x)*f3.y-(p.y-b0.y)*f3.x);
  assert.ok(Math.abs(p.heading-h3)<1e-9,'뒤로 밀어도 방향 그대로');
  assert.ok(along<-30&&side<1,`뒤로 ${(-along).toFixed(0)}px, 옆으로 ${side.toFixed(1)}px`);
  assert.ok(back>30&&back<=SLED_MAX_BACK+1e-9,`뒤로 가장 빠를 때 ${back.toFixed(0)}`);
  console.log(`PASS: S 로 똑바로 뒤로 ${(-along).toFixed(0)}px (가장 빠를 때 ${back.toFixed(0)}px/s, 방향 그대로)`);
  // 계속 밀며 돌아다녀도 호수 밖(땅)으로 못 나가고 가장 빠른 빠르기를 넘지 않는다. 앉기·눈 놀이도 무시
  let top=0;
  for(let k=0;k<4;k++){
    for(let i=0;i<70;i++){room.send('input',{seq:++seq,x:0,y:0,l:1,r:1});await delay(50);top=Math.max(top,Math.hypot(p.vx,p.vy));}
    await pole(room,1,0,24);
    assert.ok(!isBlockedTile(gn,Math.floor(p.x/T),Math.floor((p.y-1)/T)),`밀다 멈춘 곳 ${p.x.toFixed(0)},${p.y.toFixed(0)} 이 썰매장 안`);
  }
  assert.ok(top<=SLED_MAX_SPEED+1,`가장 빠를 때 ${top.toFixed(0)}`);
  await pole(room,0,0,100);
  room.send('sit',{});room.send('snow',{act:'scoop'});await delay(200);assert.equal(p.seatId,'');assert.equal(p.snow,'');
  console.log(`PASS: 계속 밀어도 호수 밖으로 못 나감 (가장 빠를 때 ${top.toFixed(0)}px/s), 앉기·눈 놀이 무시`);

  // 범퍼카 부딪히기 (8-15): 호수 가운데 넓은 얼음에서
  const open3=(x:number,y:number)=>[-1,0,1].every(dx=>[-1,0,1].every(dy=>!gn.blocked[(Math.floor(y/T)+dy)*map.grid.cols+Math.floor(x/T)+dx]));
  const mid={x:104.5*T,y:78.5*T};assert.ok(open3(mid.x,mid.y)&&open3(mid.x,mid.y+40)&&open3(mid.x,mid.y-60),'시험할 넓은 얼음');
  const still={vx:0,vy:0,spin:0,heading:0,strokeL:0,strokeR:0,strokeB:0};
  const one=async()=>{room.send('input',{seq:++seq,x:0,y:0,l:0,r:0,b:0});await delay(120);};
  // (1) 빠른 썰매(p, 아래로 150px/s)가 멈춰 있는 썰매(q)를 들이받으면: q 는 아래로 튕겨 나가고 p 는 조금만 느려진 채 그대로
  Object.assign(q,north.access);room2.send('sled',{act:'rent'});await waitFor(()=>q.sled===north.id);
  Object.assign(q,{...still,x:mid.x,y:mid.y});Object.assign(p,{...still,x:mid.x,y:mid.y-24,vy:150});
  const bt0=p.bumpTick;await one();
  assert.ok(p.bumpTick>bt0&&q.bumpTick===p.bumpTick,'두 사람 모두 쿵');
  assert.ok(q.vy>=SLED_BUMP_KICK&&Math.abs(q.vx)<1e-6,`멈춰 있던 쪽이 ${q.vy.toFixed(0)}px/s 로 밀려남`);
  assert.ok(p.vy>60&&p.vy<150,`빠른 쪽은 ${p.vy.toFixed(0)}px/s 로 그대로 나아감`);
  assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>=SLED_BUMP_DIST-1e-6,'겹치지 않음');
  console.log(`PASS: 빠른 썰매가 들이받으면 멈춰 있던 썰매가 ${q.vy.toFixed(0)}px/s 로 밀려나고 빠른 쪽은 ${p.vy.toFixed(0)}px/s (세기 ${p.bumpPower})`);
  // (2) 아주 천천히 닿으면 효과 없이 맞닿아 멈춤
  Object.assign(q,{...still,x:mid.x,y:mid.y});Object.assign(p,{...still,x:mid.x,y:mid.y-22.5,vy:15});
  const bt1=p.bumpTick;await one();
  assert.equal(p.bumpTick,bt1,'살짝 닿으면 쿵 없음');assert.equal(q.vy,0);assert.ok(p.vy<1e-6,`맞닿아 멈춤 ${p.vy}`);
  console.log('PASS: 아주 천천히 닿으면 쿵 없이 맞닿아 멈춤');
  // (3) 마주 오다 부딪히면 느린 쪽(p, 40px/s)이 뒤로 튕기고 빠른 쪽(q, 160px/s)은 조금만 느려짐
  Object.assign(q,{...still,x:mid.x,y:mid.y,vy:-160,heading:Math.PI});Object.assign(p,{...still,x:mid.x,y:mid.y-22.5,vy:40});
  const bt2=p.bumpTick;await one();
  assert.ok(p.bumpTick>bt2,'쿵');
  assert.ok(p.vy<0,`느린 쪽은 뒤로 ${p.vy.toFixed(0)}px/s`);assert.ok(q.vy<-60,`빠른 쪽은 그대로 ${q.vy.toFixed(0)}px/s`);
  console.log(`PASS: 마주 부딪히면 느린 쪽이 ${(-p.vy).toFixed(0)}px/s 로 튕겨 나가고 빠른 쪽은 ${(-q.vy).toFixed(0)}px/s 로 계속`);
  Object.assign(p,still);Object.assign(q,{...still,...north.board});room2.send('sled',{act:'return'});await waitFor(()=>q.sled==='');

  // 대여소에서 멀면 못 내리고, 가까이 와서 내리면 카운터 앞에 선다
  room.send('sled',{act:'return'});await delay(200);
  const far=Math.hypot(p.x-north.board.x,p.y-north.board.y);
  if(far>128) assert.equal(p.sled,north.id);
  Object.assign(p,north.board);room.send('sled',{act:'return'});await waitFor(()=>p.sled==='');
  assert.deepEqual({x:p.x,y:p.y},north.access);
  console.log(`PASS: 멀면(${far.toFixed(0)}px) 못 내리고, 대여소 가까이에서 내리면 카운터 앞`);

  // 걸어서는 얼음에 못 들어감 (카운터 앞에서 얼음 쪽으로 계속 걸어도 땅 위)
  await push(room,0,1,30);await delay(300);
  // 발밑 상자(위치에서 위로 6px)가 있는 칸. 멈춘 자리가 칸 경계에 딱 붙어 있을 수 있어 1px 위를 본다
  assert.ok(isBlockedTile(gn,Math.floor(p.x/T),Math.floor((p.y-1)/T)),`걸어서 멈춘 곳 ${p.x},${p.y} 이 얼음이 아님`);
  console.log('PASS: 걸어서는 얼음에 못 들어감');

  // 다리 밑: 다리 위에 서 있는 사람과 같은 자리를 썰매가 부딪히지 않고 지나간다
  const bridge=under.map(i=>({x:(i%map.grid.cols+0.5)*T,y:(Math.floor(i/map.grid.cols)+0.5)*T})).find(b=>!gn.blocked[Math.floor(b.y/T)*map.grid.cols+Math.floor(b.x/T)-1]&&!gn.blocked[Math.floor(b.y/T)*map.grid.cols+Math.floor(b.x/T)+1])!;
  Object.assign(p,north.access);room.send('sled',{act:'rent'});await waitFor(()=>p.sled===north.id);
  room2.send('sled',{act:'return'});Object.assign(q,north.board);room2.send('sled',{act:'return'});await waitFor(()=>q.sled==='');
  Object.assign(q,bridge);Object.assign(p,{x:bridge.x-24,y:bridge.y,vx:0,vy:0,spin:0,heading:Math.PI/2,strokeL:0,strokeR:0});
  await pole(room,1,1,24);await delay(300);
  assert.ok(p.x>bridge.x+8,`썰매 ${p.x.toFixed(0)} 가 다리 위 사람(${bridge.x}) 밑을 지나감`);
  console.log(`PASS: 다리 밑(${bridge.x/T-0.5},${bridge.y/T-0.5})에서 다리 위 사람과 부딪히지 않고 지나감`);

  // 북쪽에서 빌린 썰매를 남쪽 대여소 가까이에서 반납하면 남쪽 카운터 앞에 선다
  Object.assign(p,{...south.board,vx:0,vy:0});room.send('sled',{act:'return'});await waitFor(()=>p.sled==='');
  assert.deepEqual({x:p.x,y:p.y},south.access);
  console.log('PASS: 북쪽에서 빌린 썰매를 남쪽 대여소에서 반납');

  // 남쪽 대여소에서 빌리면 남쪽 연못. 접속이 끊기면 썰매도 함께 사라진다
  Object.assign(p,south.access);room.send('sled',{act:'rent'});await waitFor(()=>p.sled===south.id);
  assert.ok(!isBlockedTile(gs,Math.floor(p.x/T),Math.floor(p.y/T)));
  await room2.leave();await waitFor(()=>!host.state.players.has(room2.sessionId));
  console.log('PASS: 남쪽 대여소에서도 빌림, 나가면 썰매도 사라짐');
  // 조이스틱: 오른쪽(+x)으로 끌면 한 손씩 밀어 돌다가 그쪽을 보면 두 손으로 민다. 바로 돌지 않고 시간이 걸림
  const field={cols:200,rows:200,blocked:new Array(40000).fill(false)};
  let b={x:3200,y:3200,vx:0,vy:0,heading:0,spin:0,strokeL:0,strokeR:0,strokeB:0},both=0,first=-1,maxOver=0;
  for(let i=0;i<120;i++){const inp=sledInputToward(b,{x:1,y:0});if(inp.l&&inp.r){both++;if(first<0)first=i;}b=sledStep(b,inp,TICK_SEC,field);maxOver=Math.max(maxOver,b.heading-Math.PI/2);}
  const off=Math.abs(Math.atan2(b.vx,b.vy)-Math.PI/2);
  assert.ok(first>=10,`곧장 돌지 않고 ${first}틱 뒤에야 앞으로 밂`);
  assert.ok(both>20&&off<0.35&&b.x-3200>150,`조이스틱 쪽으로 나아감 (어긋남 ${off.toFixed(2)}rad, ${(b.x-3200).toFixed(0)}px)`);
  console.log(`PASS: 조이스틱 — ${(first*TICK_SEC).toFixed(2)}초 돌아서 앞으로, 가장 지나친 각 ${maxOver.toFixed(2)}rad, 6초에 ${(b.x-3200).toFixed(0)}px`);
  // 썰매 바로 뒤쪽(±30° 안)으로 끌면 돌지 않고 똑바로 뒤로
  let c={x:3200,y:3200,vx:0,vy:0,heading:0,spin:0,strokeL:0,strokeR:0,strokeB:0};
  for(const dir of [{x:0,y:-1},{x:0.4,y:-1}])assert.deepEqual(sledInputToward(c,dir),{l:false,r:false,b:true},`뒤로 끌기 ${JSON.stringify(dir)}`);
  for(let i=0;i<40;i++)c=sledStep(c,sledInputToward(c,{x:0,y:-1}),TICK_SEC,field);
  assert.ok(c.y<3200-30&&c.heading===0,`조이스틱으로 뒤로 ${(3200-c.y).toFixed(0)}px`);
  console.log(`PASS: 조이스틱 뒤로 — 돌지 않고 2초에 ${(3200-c.y).toFixed(0)}px 뒤로`);
  await room.leave();
} finally {
  await server.gracefullyShutdown(false).catch(()=>{});
}
process.exit(0);
