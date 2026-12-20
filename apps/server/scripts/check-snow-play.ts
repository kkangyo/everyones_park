// Run from apps/server: pnpm exec tsx scripts/check-snow-play.ts
// 설원 놀이마당 8-1 눈 뭉치기: 구역·빈손 확인, 뭉치는 시간, 움직이면 취소, 놀이마당을 벗어나면 녹기
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Server, type AuthContext } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_APPEARANCE, SNOW_DUCK_FRONT_PX, SNOW_DUCK_MAX, SNOW_DUCK_STAMP_SEC, SNOW_TONGS_COUNT, SNOWMAN_KINDS, SNOWMAN_MAX, facingFromDirection, SNOW_ROLL_SLOW, SNOW_HEAVY_SPEED, SNOW_KNOCKDOWN_SEC, throwRange, canRollTo, rollTarget, SNOW_BIG_KEEP_SEC, SNOW_BIG_MAX, SNOW_ROLL_GAP, SNOW_ROLL_START_R, SNOW_THROW_MIN_PX, SNOW_DIZZY_SEC, SNOW_HIT_RADIUS_PX, SNOW_SCOOP_SEC, SNOW_THROW_RANGE_PX, SNOW_THROW_SPEED_PX, SNOW_THROW_START_PX, SNOW_BODY_M, groundHeight, planSnowFlight, snowballReachesBody, snowballStopDist, type Vec2, SNOW_THROW_WINDUP_SEC, TICK_RATE, facingDirection, isBlockedTile, isInSnowPlay, type AuthUser, type Facing, type NoticeMessage } from '@park/shared';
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
    return {userId,nickname:`눈놀이${userId}`,...DEFAULT_APPEARANCE};
  }
  onCreate(options: Parameters<ParkRoom['onCreate']>[0]) { super.onCreate(options);rooms.push(this); }
}
const stats={join(){},leave(){},snack(){}} as unknown as StatsService;
const map=loadParkMap();
const server=new Server({transport:new WebSocketTransport({pingInterval:0}),greet:false,gracefullyShutdown:false});
server.define('snow-test',TestRoom,{map,stats,races:{submit:async()=>({best:0,rank:1,saved:true})}});
const transport=server.transport as unknown as {server:{address():{port:number}}};
const waitFor=async(fn:()=>boolean,ms=20000)=>{for(let i=0;i<ms/10;i++){if(fn())return;await delay(10);}throw Error('Timed out');};
const PATH_STEP=4,flightTicks=(b:{range:number,flight:number},d:number)=>d/b.range*b.flight*TICK_RATE;
// 평평한 눈밭 (8-9 언덕에서 떨어진 곳, 서쪽 4칸에 나무)
const MEADOW={x:103.5*32,y:26.5*32},OUTSIDE={x:104.5*32,y:46.5*32};
try {
  assert.ok(map.snowPlay,'landmarks 에 snow-meadow 가 있어야 한다');
  assert.ok(isInSnowPlay(map.snowPlay,MEADOW));assert.ok(!isInSnowPlay(map.snowPlay,OUTSIDE));
  await server.listen(0,'127.0.0.1');
  const sdk=new Client(`http://127.0.0.1:${transport.server.address().port}`);
  const room=await sdk.joinOrCreate('snow-test',{userId:1});
  const notices:NoticeMessage[]=[];room.onMessage('notice',(n:NoticeMessage)=>notices.push(n));
  const host=rooms[0]!;await waitFor(()=>host.state.players.has(room.sessionId));
  const p=host.state.players.get(room.sessionId)!;

  // 놀이마당 밖에서는 무시
  room.send('snow',{act:'scoop'});await delay(150);assert.equal(p.snow,'');
  console.log('PASS: 놀이마당 밖에서는 뭉치지 않음');

  // 간식을 들고 있으면 안내만
  Object.assign(p,MEADOW);
  const food=new HeldFoodState();food.item='bungeoppang-red';food.hand='right';p.hands.push(food);
  room.send('snow',{act:'scoop'});await waitFor(()=>notices.some(n=>n.code==='SNOW_HANDS_BUSY'));assert.equal(p.snow,'');
  p.hands.splice(0,1);
  console.log('PASS: 간식을 들면 SNOW_HANDS_BUSY');

  // 뭉치기 → SNOW_SCOOP_SEC 뒤 눈덩이
  // 시간은 서버 틱으로 잰다 (기기가 바쁘면 타이머가 늦게 깨어나 벽시계로는 들쭉날쭉하다)
  room.send('snow',{act:'scoop'});
  await waitFor(()=>p.snow==='scoop');const from=p.snowTick;
  await waitFor(()=>p.snow==='ball',60000);
  const ticks=p.snowTick-from;assert.equal(ticks,Math.round(SNOW_SCOOP_SEC*TICK_RATE),`뭉치는 틱 ${ticks}`);
  console.log(`PASS: 뭉치기 ${ticks}틱(${SNOW_SCOOP_SEC}초) 뒤 눈덩이`);

  // 들고 있는 동안 다시 보내도 그대로
  room.send('snow',{act:'scoop'});await delay(300);assert.equal(p.snow,'ball');

  // 놀이마당을 벗어나면 녹음
  Object.assign(p,OUTSIDE);await waitFor(()=>p.snow==='');await waitFor(()=>notices.some(n=>n.code==='SNOW_MELTED'));
  console.log('PASS: 놀이마당을 벗어나면 녹고 SNOW_MELTED');

  // 뭉치는 중에 걸으면 그만둠 (입력으로 실제 이동)
  Object.assign(p,MEADOW);room.send('snow',{act:'scoop'});await waitFor(()=>p.snow==='scoop');
  for(let seq=p.seq+1,n=0;n<8;n++,seq++){room.send('input',{seq,x:1,y:0});await delay(50);}
  await waitFor(()=>p.snow==='');
  console.log('PASS: 뭉치다 걸으면 취소');

  // 던지기 (8-2): 눈덩이 없이 던지면 무시
  const balls=host.state.snowballs;
  Object.assign(p,MEADOW);room.send('snow',{act:'throw'});await delay(300);assert.equal(balls.size,0);
  // 같은 식으로 장애물까지 거리를 따로 계산해서 서버 결과와 맞춰 본다
  const expected=(facing:Facing)=>{
    const d0=facingDirection(facing),start={x:MEADOW.x+d0.x*SNOW_THROW_START_PX,y:MEADOW.y+d0.y*SNOW_THROW_START_PX};
    return snowballStopDist(map.snowTerrain,planSnowFlight(map.snowTerrain,start,d0,SNOW_THROW_RANGE_PX,0),1);
  };
  const facings:Facing[]=['up','down','left','right','up-left','up-right','down-left','down-right'];
  const open=facings.find(f=>expected(f)===SNOW_THROW_RANGE_PX),blocked=facings.find(f=>expected(f)<SNOW_THROW_RANGE_PX-32);
  assert.ok(open&&blocked,'시험할 방향을 찾지 못함');
  for(const facing of [open,blocked]){
    p.snow='ball';p.facing=facing;
    const sent=host.state.tick;room.send('snow',{act:'throw'});
    await waitFor(()=>balls.size===1);const [id,b]=[...balls.entries()][0]!;
    assert.equal(p.snow,'');assert.equal(b.owner,room.sessionId);
    assert.ok(Math.abs(b.launchTick-sent-Math.round(SNOW_THROW_WINDUP_SEC*TICK_RATE))<=2,`손을 떠나는 틱 ${b.launchTick-sent}`);
    await waitFor(()=>b.endTick>0);
    const want=expected(facing);assert.ok(Math.abs(b.dist-want)<=PATH_STEP,`${facing} 거리 ${b.dist} (기대 ${want})`);
    assert.equal(b.obj,want<SNOW_THROW_RANGE_PX?'tree':'ground',`${facing} 맞은 것 ${b.obj}`);
    assert.ok(Math.abs(b.flight-SNOW_THROW_RANGE_PX/SNOW_THROW_SPEED_PX)<1e-6,`평평한 곳은 가로 빠르기대로 ${b.flight}초`);
    assert.equal(b.endTick-b.launchTick,Math.ceil(flightTicks(b,b.dist)-1e-9),`${facing} 떨어진 틱`);
    await waitFor(()=>!balls.has(id));
    console.log(`PASS: ${facing} 던지기 → ${Math.round(b.dist)}px ${want<SNOW_THROW_RANGE_PX?'에서 장애물에 맞음':'끝까지 날아감'}, 1초 뒤 정리`);
  }

  // 조준 던지기 (8-3b): 아무 각도로, 거리는 MIN ~ RANGE 로 잘림, 던진 뒤 가까운 8방향을 봄
  for(const [aimMsg,wantRange,wantFacing] of [[{dx:3,dy:1,dist:100},100,'right'],[{dx:-1,dy:-1,dist:9999},SNOW_THROW_RANGE_PX,'up-left'],[{dx:0,dy:2,dist:1},SNOW_THROW_MIN_PX,'down']] as const){
    await waitFor(()=>balls.size===0);
    Object.assign(p,MEADOW);p.snow='ball';p.facing='up';
    room.send('snow',{act:'throw',...aimMsg});await waitFor(()=>balls.size===1);const b=[...balls.values()][0]!;
    const l=Math.hypot(aimMsg.dx,aimMsg.dy);
    assert.ok(Math.abs(b.dx-aimMsg.dx/l)<1e-3&&Math.abs(b.dy-aimMsg.dy/l)<1e-3,`방향 ${b.dx},${b.dy}`);
    assert.equal(b.range,wantRange);assert.equal(p.facing,wantFacing);
    await waitFor(()=>b.endTick>0);assert.ok(b.dist<=wantRange+0.001);
    console.log(`PASS: 조준 (${aimMsg.dx},${aimMsg.dy}) 거리 ${aimMsg.dist} → 범위 ${b.range}px, ${Math.round(b.dist)}px 에 떨어짐, ${p.facing} 를 봄`);
  }
  await waitFor(()=>balls.size===0);

  // 맞히기 (8-3): 날아가는 길 위의 다른 사람이 맞고 헤롱헤롱 (못 움직이고 눈 놀이도 못 함)
  const roomB=await sdk.joinOrCreate('snow-test',{userId:2});
  await waitFor(()=>host.state.players.has(roomB.sessionId));const q=host.state.players.get(roomB.sessionId)!;
  const dirOpen=facingDirection(open);
  Object.assign(p,MEADOW);p.facing=open;p.snow='ball';
  q.x=MEADOW.x+dirOpen.x*96;q.y=MEADOW.y+dirOpen.y*96;
  room.send('snow',{act:'throw'});
  await waitFor(()=>balls.size===1);const hitBall=[...balls.values()][0]!;
  await waitFor(()=>hitBall.endTick>0);
  assert.equal(hitBall.hit,roomB.sessionId);assert.ok(Math.abs(hitBall.dist-(96-SNOW_THROW_START_PX))<=SNOW_HIT_RADIUS_PX+PATH_STEP,`맞은 거리 ${hitBall.dist}`);
  assert.equal(q.dizzyTick,hitBall.endTick);
  console.log(`PASS: ${Math.round(hitBall.dist)}px 앞 사람이 맞음 → 헤롱헤롱 시작`);
  const qx=q.x,qy=q.y;
  for(let seq=q.seq+1,n=0;n<6;n++,seq++){roomB.send('input',{seq,x:1,y:1});await delay(50);}
  roomB.send('snow',{act:'scoop'});
  await waitFor(()=>host.state.tick>=q.dizzyTick+20);
  assert.equal(q.x,qx);assert.equal(q.y,qy);assert.equal(q.snow,'');assert.equal(q.moving,false);
  console.log('PASS: 헤롱헤롱 중에는 못 움직이고 눈도 못 뭉침');
  await waitFor(()=>host.state.tick>=q.dizzyTick+Math.round(SNOW_DIZZY_SEC*TICK_RATE)+1,60000);
  for(let seq=q.seq+1,n=0;n<6;n++,seq++){roomB.send('input',{seq,x:1,y:1});await delay(50);}
  await waitFor(()=>q.x!==qx||q.y!==qy);
  console.log(`PASS: ${SNOW_DIZZY_SEC}초 뒤 다시 걸을 수 있음`);
  // 놀이마당 밖 사람은 맞지 않는다
  await waitFor(()=>balls.size===0);
  // 던지는 사람은 놀이마당 가장자리 안쪽(밖에서 눈덩이를 들면 녹는다), 맞을 사람은 바로 바깥. 사이가 막히지 않은 곳을 찾는다
  const zone=map.snowPlay!,clear=(a:{x:number,y:number},b:{x:number,y:number})=>{for(let k=0;k<=1;k+=0.02)if(isBlockedTile(map.grid,Math.floor((a.x+(b.x-a.x)*k)/32),Math.floor((a.y+(b.y-a.y)*k)/32)))return false;return true;};
  let edge:{p:{x:number,y:number},q:{x:number,y:number},d:{x:number,y:number}}|null=null;
  for(let deg=0;deg<360&&!edge;deg+=5){
    const th=deg*Math.PI/180,d={x:Math.cos(th),y:Math.sin(th)},at={x:zone.cx+d.x*zone.rx*0.9,y:zone.cy+d.y*zone.ry*0.9};
    for(let k=0;k<12&&!edge;k++){const pp={x:at.x+d.x*k*8,y:at.y+d.y*k*8},qq={x:pp.x+d.x*72,y:pp.y+d.y*72};
      if(isInSnowPlay(zone,pp)&&!isInSnowPlay(zone,qq)&&!isInSnowPlay(zone,{x:qq.x-d.x*20,y:qq.y-d.y*20})&&clear(pp,{x:qq.x+d.x*20,y:qq.y+d.y*20}))edge={p:pp,q:qq,d};}
  }
  assert.ok(edge,'시험 자리를 찾지 못함');
  q.x=edge.q.x;q.y=edge.q.y;Object.assign(p,{x:edge.p.x,y:edge.p.y,snow:'ball'});
  room.send('snow',{act:'throw',dx:edge.d.x,dy:edge.d.y,dist:160});await waitFor(()=>balls.size===1);const miss=[...balls.values()][0]!;await waitFor(()=>miss.endTick>0);
  assert.equal(miss.hit,'');assert.equal(q.dizzyTick,hitBall.endTick);
  console.log('PASS: 놀이마당 밖 사람은 맞지 않음');
  await roomB.leave();p.snow='';

  // 굴리기 (8-4): 들고 있던 눈덩이를 발 앞에 내려놓고, 걸은 만큼 커진다
  const big=host.state.bigballs,dirO=facingDirection(open);
  Object.assign(p,MEADOW);p.facing=open;p.snow='ball';p.dizzyTick=0;
  room.send('snow',{act:'roll'});await waitFor(()=>p.snow==='roll');
  assert.equal(big.size,1);const bb=[...big.values()][0]!;
  assert.equal(bb.roller,room.sessionId);assert.equal(bb.r,SNOW_ROLL_START_R);
  assert.ok(Math.abs(bb.x-(MEADOW.x+dirO.x*(SNOW_ROLL_START_R+SNOW_ROLL_GAP)))<0.01&&Math.abs(bb.y-(MEADOW.y+dirO.y*(SNOW_ROLL_START_R+SNOW_ROLL_GAP)))<0.01);
  console.log(`PASS: 굴리기 시작 → 발 앞에 반지름 ${bb.r}px 눈덩이`);
  const ax=Math.sign(dirO.x) as -1|0|1,ay=Math.sign(dirO.y) as -1|0|1,px0=p.x,py0=p.y;
  let rseq=p.seq+1;for(let n=0;n<30;n++,rseq++){room.send('input',{seq:rseq,x:ax,y:ay});await delay(50);}
  room.send('input',{seq:rseq,x:0,y:0});await waitFor(()=>p.seq===rseq);await delay(200);
  const walked=Math.hypot(p.x-px0,p.y-py0);
  assert.ok(walked>40,`걸은 거리 ${walked}`);assert.ok(bb.r>SNOW_ROLL_START_R+2,`반지름 ${bb.r}`);
  const ahead=Math.hypot(bb.x-p.x,bb.y-p.y)-bb.r;assert.ok(ahead<SNOW_ROLL_GAP+2,`몸과 눈덩이 사이 ${ahead}`);
  console.log(`PASS: ${Math.round(walked)}px 밀며 걸으니 반지름 ${bb.r.toFixed(1)}px 로 커지고 앞에 붙어 있음`);
  room.send('snow',{act:'release'});await waitFor(()=>p.snow==='');assert.equal(bb.roller,'');
  console.log('PASS: 내려놓기');
  room.send('snow',{act:'roll'});await waitFor(()=>p.snow==='roll');assert.equal(bb.roller,room.sessionId);assert.equal(big.size,1);
  console.log('PASS: 빈손으로 가까운 눈덩이를 다시 잡음');
  p.x=OUTSIDE.x;p.y=OUTSIDE.y;await waitFor(()=>p.snow==='');assert.equal(bb.roller,'');
  console.log('PASS: 멀어지면 저절로 놓임 (눈덩이는 놀이마당에 남음)');
  room.send('snow',{act:'roll'});await delay(300);assert.equal(p.snow,'');
  // 10분을 기다릴 수 없어서 서버 틱을 그만큼 앞으로 당긴다
  host.state.tick=bb.tick+Math.round(SNOW_BIG_KEEP_SEC*TICK_RATE);await waitFor(()=>big.size===0);
  console.log(`PASS: ${SNOW_BIG_KEEP_SEC}초 동안 안 건드리면 녹음`);
  // 나무에 걸리면 그 자리에서 바로 놓는다 (걸린 채 따라오지 않는다)
  {
    const dirB=facingDirection(blocked),treeAt=expected(blocked)+SNOW_THROW_START_PX;
    Object.assign(p,{x:MEADOW.x+dirB.x*(treeAt-40),y:MEADOW.y+dirB.y*(treeAt-40),facing:blocked,snow:'ball'});
    notices.length=0;room.send('snow',{act:'roll'});await waitFor(()=>p.snow==='roll');
    const tb=[...big.values()].find(b=>b.roller===room.sessionId)!;
    const ax=Math.sign(dirB.x) as -1|0|1,ay=Math.sign(dirB.y) as -1|0|1;
    let seq=p.seq+1;for(let n=0;n<20&&p.snow==='roll';n++,seq++){room.send('input',{seq,x:ax,y:ay});await delay(50);}
    room.send('input',{seq,x:0,y:0});
    await waitFor(()=>p.snow==='');await waitFor(()=>notices.some(n=>n.code==='SNOW_ROLL_BLOCKED'));
    assert.equal(tb.roller,'');const stopX=tb.x,stopY=tb.y;
    assert.ok(!isBlockedTile(map.grid,Math.floor(stopX/32),Math.floor(stopY/32)),'눈덩이가 나무 칸에 들어가면 안 된다');
    await delay(500);assert.equal(tb.x,stopX);assert.equal(tb.y,stopY);
    console.log(`PASS: ${blocked} 쪽 나무에 걸리자 바로 놓임 + SNOW_ROLL_BLOCKED, 더 걸어도 눈덩이는 그 자리`);
    big.clear();
  }
  // 들기: 빈손으로 놓아둔 눈덩이를 안아 들고 옮겨 내려놓는다
  {
    const { BigBallState:BB }=await import('../src/schema/ParkState');
    const dirO2=facingDirection(open),ball=new BB();
    Object.assign(ball,{x:MEADOW.x+dirO2.x*20,y:MEADOW.y+dirO2.y*20,r:12,roller:'',tick:host.state.tick});big.set('carry1',ball);
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open,snow:''});
    room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');
    assert.equal(ball.roller,room.sessionId);assert.equal(ball.carried,true);
    console.log('PASS: 빈손으로 들기');
    // 다른 자리로 걸어가면 앞에서 따라온다 (막힌 칸 위 공중도 괜찮다)
    const dirB=facingDirection(blocked),treeAt=expected(blocked)+SNOW_THROW_START_PX;
    Object.assign(p,{x:MEADOW.x+dirB.x*(treeAt-12-SNOW_ROLL_GAP+2),y:MEADOW.y+dirB.y*(treeAt-12-SNOW_ROLL_GAP+2),facing:blocked});
    await delay(200);
    const want=rollTarget(p,blocked,12);assert.ok(Math.abs(ball.x-want.x)<0.01&&Math.abs(ball.y-want.y)<0.01,'안은 눈덩이가 앞에 있어야 한다');
    // 발 앞이 나무면 내려놓지 않는다
    notices.length=0;
    assert.ok(!canRollTo(map.snowPlay,map.grid,want),'시험 자리: 발 앞이 나무여야 한다');
    room.send('snow',{act:'put'});await waitFor(()=>notices.some(n=>n.code==='SNOW_PUT_BLOCKED'));assert.equal(p.snow,'carry');
    console.log('PASS: 들고 나무 위를 지나가도 되고, 발 앞이 나무면 내려놓지 않고 SNOW_PUT_BLOCKED');
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open});await delay(200);
    room.send('snow',{act:'put'});await waitFor(()=>p.snow==='');
    const putAt=rollTarget(MEADOW,open,12);
    assert.equal(ball.roller,'');assert.equal(ball.carried,false);assert.ok(Math.abs(ball.x-putAt.x)<0.01&&Math.abs(ball.y-putAt.y)<0.01);
    console.log('PASS: 발 앞에 내려놓기');
    // 놀이마당 밖으로 가져가면 마지막으로 괜찮았던 자리에 놓는다
    room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');await delay(200);
    const goodX=ball.x,goodY=ball.y;notices.length=0;
    Object.assign(p,{x:OUTSIDE.x,y:OUTSIDE.y});
    await waitFor(()=>p.snow==='');await waitFor(()=>notices.some(n=>n.code==='SNOW_CARRY_EDGE'));
    assert.equal(ball.x,goodX);assert.equal(ball.y,goodY);assert.ok(isInSnowPlay(map.snowPlay,ball));
    console.log('PASS: 놀이마당 밖으로는 못 가져가고 안쪽 자리에 내려놓음 + SNOW_CARRY_EDGE');
    big.clear();
  }
  // 개수 제한: 가장 오래 안 건드린 것부터 녹는다
  const { BigBallState }=await import('../src/schema/ParkState');
  for(let i=0;i<SNOW_BIG_MAX;i++){const b=new BigBallState();Object.assign(b,{x:MEADOW.x,y:MEADOW.y+200,r:10,roller:'',tick:host.state.tick+i});big.set(`fill${i}`,b);}
  Object.assign(p,MEADOW);p.facing=open;p.snow='ball';room.send('snow',{act:'roll'});await waitFor(()=>p.snow==='roll');
  assert.equal(big.size,SNOW_BIG_MAX);assert.ok(!big.has('fill0'));
  console.log(`PASS: ${SNOW_BIG_MAX}개가 넘으면 가장 오래된 것이 녹음`);
  room.send('snow',{act:'release'});await waitFor(()=>p.snow==='');big.clear();

  // 눈사람 (8-5): 안고 있던 눈덩이를 놓아둔 눈덩이 위에 올리면 완성. 위가 더 크면 거꾸로
  {
    const { BigBallState:BB }=await import('../src/schema/ParkState');
    const men=host.state.snowmen,dirS=facingDirection(open),kinds=new Set<string>();
    for(const [low,high,upside] of [[16,10,false],[8,14,true]] as const){
      await delay(1200);big.clear();
      const base=new BB(),top=new BB();
      // 발 앞 = MEADOW + dir*(high+GAP). 아래 눈덩이는 그 조금 앞, 들 눈덩이는 옆에
      Object.assign(base,{x:MEADOW.x+dirS.x*(high+SNOW_ROLL_GAP+4),y:MEADOW.y+dirS.y*(high+SNOW_ROLL_GAP+4),r:low,roller:'',tick:host.state.tick});
      Object.assign(top,{x:MEADOW.x-dirS.x*(high+6),y:MEADOW.y-dirS.y*(high+6),r:high,roller:'',tick:host.state.tick});
      // 뒤에 있는 눈덩이를 먼저 들고, 아래 눈덩이를 놓은 뒤 돌아서서 그쪽을 보고 올린다
      big.set('top',top);
      Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:facingFromDirection({x:-dirS.x,y:-dirS.y}),snow:''});
      room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');assert.ok(top.carried,'뒤의 눈덩이를 들어야 한다');
      big.set('base',base);p.facing=open;await delay(150);
      const before=men.size;room.send('snow',{act:'put'});await waitFor(()=>men.size===before+1);
      const man=[...men.values()].at(-1)!;
      assert.equal(p.snow,'');assert.equal(big.size,0,'두 눈덩이는 눈사람이 되어 없어진다');
      assert.equal(man.bottom,low);assert.equal(man.top,high);assert.equal(man.upside,upside);assert.ok((SNOWMAN_KINDS as readonly string[]).includes(man.kind));
      assert.equal(man.x,base.x);assert.equal(man.y,base.y);
      const face={x:Math.sin(man.yaw),y:Math.cos(man.yaw)},toMaker={x:p.x-man.x,y:p.y-man.y},l=Math.hypot(toMaker.x,toMaker.y);
      assert.ok(face.x*toMaker.x/l+face.y*toMaker.y/l>0.99,'만든 사람 쪽을 본다');
      kinds.add(man.kind);
      console.log(`PASS: 아래 ${low}px 위 ${high}px → ${man.kind} 눈사람${upside?' (거꾸로)':''}, 만든 사람 쪽을 봄`);
    }
    // 개수 제한: 가장 오래된 것부터 녹는다
    const { SnowmanState:SM }=await import('../src/schema/ParkState');
    for(let i=men.size;i<SNOWMAN_MAX;i++){const m=new SM();Object.assign(m,{x:MEADOW.x,y:MEADOW.y,bottom:10,top:6,kind:SNOWMAN_KINDS[0],tick:host.state.tick+i+1});men.set(`fill${i}`,m);}
    const oldest=[...men.entries()].sort((a,b)=>a[1].tick-b[1].tick)[0]![0];
    await delay(1200);
    const base=new BB(),top=new BB();
    Object.assign(base,{x:MEADOW.x+dirS.x*(10+SNOW_ROLL_GAP+4),y:MEADOW.y+dirS.y*(10+SNOW_ROLL_GAP+4),r:12,roller:'',tick:host.state.tick});
    Object.assign(top,{x:MEADOW.x-dirS.x*16,y:MEADOW.y-dirS.y*16,r:10,roller:'',tick:host.state.tick});big.set('top',top);
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:facingFromDirection({x:-dirS.x,y:-dirS.y}),snow:''});
    room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');big.set('base',base);p.facing=open;await delay(150);
    room.send('snow',{act:'put'});await waitFor(()=>p.snow==='');
    assert.equal(men.size,SNOWMAN_MAX);assert.ok(!men.has(oldest));
    console.log(`PASS: 눈사람이 ${SNOWMAN_MAX}개를 넘으면 가장 오래된 것이 녹음`);
    men.clear();big.clear();
  }

  // 눈오리 집게 (8-6): 놀이마당 곳곳에 뿌려 두고, 빈손으로 주워 들고 다니다 내려놓는다
  {
    const tongs=host.state.tongs,list=[...tongs.values()];
    assert.equal(list.length,SNOW_TONGS_COUNT);
    for(const t of list){assert.ok(canRollTo(map.snowPlay,map.grid,t),'집게는 놀이마당 안 갈 수 있는 칸에');assert.equal(t.holder,'');}
    const minGap=Math.min(...list.flatMap((a,i)=>list.slice(i+1).map(b=>Math.hypot(a.x-b.x,a.y-b.y))));
    console.log(`PASS: 집게 ${list.length}개가 놀이마당 곳곳에 (서로 최소 ${Math.round(minGap)}px)`);
    await delay(1200);
    const tg=list[0]!,home={x:tg.x,y:tg.y};
    Object.assign(p,{x:tg.x+10,y:tg.y,facing:'left',snow:'',dizzyTick:0,knockdown:false});
    room.send('snow',{act:'pick'});await waitFor(()=>p.snow==='tongs');assert.equal(tg.holder,room.sessionId);
    room.send('snow',{act:'scoop'});await delay(300);assert.equal(p.snow,'tongs');
    console.log('PASS: 빈손으로 집게 줍기 (든 동안 눈 뭉치기 안 됨)');
    // 들고 걸으면 따라오고, 발 앞에 내려놓는다
    let seq=p.seq+1;for(let n=0;n<6;n++,seq++){room.send('input',{seq,x:-1,y:0});await delay(50);}
    room.send('input',{seq,x:0,y:0});await waitFor(()=>p.seq===seq);await delay(150);
    assert.ok(Math.abs(tg.x-p.x)<0.01&&Math.abs(tg.y-p.y)<0.01,'든 집게는 발밑을 따라간다');
    room.send('snow',{act:'drop'});await waitFor(()=>p.snow==='');
    assert.equal(tg.holder,'');assert.ok(Math.hypot(tg.x-home.x,tg.y-home.y)>8,'옮긴 자리에 놓인다');
    console.log(`PASS: 들고 옮겨 발 앞에 내려놓기 (${Math.round(Math.hypot(tg.x-home.x,tg.y-home.y))}px 옮김)`);
    // 놀이마당 밖으로 가져가면 마지막 안쪽 자리에 떨어진다
    await delay(1200);Object.assign(p,{x:tg.x,y:tg.y});
    room.send('snow',{act:'pick'});await waitFor(()=>p.snow==='tongs');await delay(150);
    const lastX=tg.x,lastY=tg.y;notices.length=0;Object.assign(p,{x:OUTSIDE.x,y:OUTSIDE.y});
    await waitFor(()=>p.snow==='');await waitFor(()=>notices.some(n=>n.code==='SNOW_TONGS_EDGE'));
    assert.equal(tg.x,lastX);assert.equal(tg.y,lastY);assert.ok(isInSnowPlay(map.snowPlay,tg));
    console.log('PASS: 놀이마당 밖으로는 못 가져가고 안쪽에 떨어짐 + SNOW_TONGS_EDGE');
  }

  // 눈오리 (8-7): 집게를 들고 쭈그려 앉아 발 앞에 찍는다
  {
    const ducks=host.state.ducks,tg=[...host.state.tongs.values()].find(t=>t.holder==='')!;
    await delay(1200);
    Object.assign(p,{x:tg.x,y:tg.y,facing:open,snow:'',dizzyTick:0,knockdown:false});
    room.send('snow',{act:'pick'});await waitFor(()=>p.snow==='tongs');
    // 집게 자리가 나무 옆일 수 있으니 열린 곳으로 옮겨서 찍는다
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open});await delay(150);
    room.send('snow',{act:'duck'});await waitFor(()=>p.snow==='stamp');const from=p.snowTick;
    await waitFor(()=>ducks.size===1);const duck=[...ducks.values()][0]!;
    assert.equal(p.snow,'tongs');assert.equal(duck.tick-from,Math.round(SNOW_DUCK_STAMP_SEC*TICK_RATE));
    const dirD=facingDirection(open);
    assert.ok(Math.abs(duck.x-(MEADOW.x+dirD.x*SNOW_DUCK_FRONT_PX))<0.01&&Math.abs(duck.y-(MEADOW.y+dirD.y*SNOW_DUCK_FRONT_PX))<0.01,'발 앞에');
    assert.ok(Math.abs(duck.yaw-Math.atan2(dirD.x,dirD.y))<1e-6,'찍은 사람이 보던 쪽');
    console.log(`PASS: 집게로 ${SNOW_DUCK_STAMP_SEC}초 눌러 발 앞에 눈오리, 다시 집게를 든 상태`);
    // 같은 자리에 또 찍으면 막힘
    notices.length=0;room.send('snow',{act:'duck'});await waitFor(()=>notices.some(n=>n.code==='SNOW_DUCK_BLOCKED'));assert.equal(p.snow,'tongs');
    console.log('PASS: 바로 앞에 눈오리가 있으면 SNOW_DUCK_BLOCKED');
    // 찍다가 걸으면 취소
    await delay(1200);p.facing=facingFromDirection({x:-dirD.x,y:-dirD.y});await delay(100);
    room.send('snow',{act:'duck'});await waitFor(()=>p.snow==='stamp');
    let seq=p.seq+1;const ax=Math.sign(dirD.x) as -1|0|1,ay=Math.sign(dirD.y) as -1|0|1;
    for(let n=0;n<6;n++,seq++){room.send('input',{seq,x:ax,y:ay});await delay(50);}
    room.send('input',{seq,x:0,y:0});await waitFor(()=>p.snow==='tongs');assert.equal(ducks.size,1);
    console.log('PASS: 찍다가 걸으면 취소 (집게는 그대로)');
    // 개수 제한 (발 앞의 첫 눈오리는 치우고, 채워 둔 것 중 가장 오래된 것이 녹는지 본다)
    ducks.clear();
    const { DuckState:DS }=await import('../src/schema/ParkState');
    for(let i=ducks.size;i<SNOW_DUCK_MAX;i++){const d=new DS();Object.assign(d,{x:MEADOW.x+400,y:MEADOW.y,yaw:0,tick:host.state.tick+i+1});ducks.set(`fill${i}`,d);}
    const oldest=[...ducks.entries()].sort((a,b)=>a[1].tick-b[1].tick)[0]![0];
    await delay(1200);Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open});await delay(100);
    room.send('snow',{act:'duck'});await waitFor(()=>!ducks.has(oldest));await waitFor(()=>p.snow==='tongs');
    assert.equal(ducks.size,SNOW_DUCK_MAX);
    console.log(`PASS: 눈오리가 ${SNOW_DUCK_MAX}마리를 넘으면 가장 오래된 것이 녹음`);
    ducks.clear();room.send('snow',{act:'drop'});await waitFor(()=>p.snow==='');
  }

  // 무거운 눈덩이(SNOW_HEAVY_R 이상)를 안고 걸으면 절반 빠르기, 작은 것은 그대로
  {
    const { BigBallState:BB }=await import('../src/schema/ParkState');
    const dirW=facingDirection(open),ax=Math.sign(dirW.x) as -1|0|1,ay=Math.sign(dirW.y) as -1|0|1,walked:Record<number,number>={};
    for(const R of [8,16,-24]){
      // 음수 = 같은 크기를 굴리기 (가장 큰 것은 절반 빠르기)
      await delay(1200);
      const roll=R<0,r=Math.abs(R),ball=new BB();Object.assign(ball,{x:MEADOW.x+dirW.x*(r+10),y:MEADOW.y+dirW.y*(r+10),r,roller:'',tick:host.state.tick});big.set(`walk${R}`,ball);
      Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open,snow:''});
      room.send('snow',{act:roll?'roll':'lift'});await waitFor(()=>p.snow===(roll?'roll':'carry'));
      const x0=p.x,y0=p.y;let seq=p.seq+1;
      for(let n=0;n<10;n++,seq++){room.send('input',{seq,x:ax,y:ay});await delay(50);}
      room.send('input',{seq,x:0,y:0});await waitFor(()=>p.seq===seq);
      walked[R]=Math.hypot(p.x-x0,p.y-y0);
      room.send('snow',{act:roll?'release':'put'});await waitFor(()=>p.snow==='');big.clear();
    }
    assert.ok(Math.abs(walked[-24]!/walked[8]!-SNOW_ROLL_SLOW)<0.05,`굴리며 걸은 거리 ${walked[-24]}`);
    console.log(`PASS: 가장 큰(24px) 눈덩이를 굴리며 ${walked[-24]!.toFixed(1)}px (절반)`);
    assert.ok(Math.abs(walked[16]!/walked[8]!-SNOW_HEAVY_SPEED)<0.05,`걸은 거리 ${walked[8]} / ${walked[16]}`);
    console.log(`PASS: 같은 입력 10틱에 반지름 8px 안고 ${walked[8]!.toFixed(1)}px, 16px 안고 ${walked[16]!.toFixed(1)}px (절반)`);
  }

  // 큰 눈덩이 던지기: 클수록 가까이, 크면 맞은 사람이 넘어져 더 오래 헤롱헤롱
  {
    const { BigBallState:BB }=await import('../src/schema/ParkState');
    assert.equal(throwRange(0),SNOW_THROW_RANGE_PX);assert.ok(throwRange(8)>throwRange(16)&&throwRange(16)>throwRange(24));
    await delay(1500); // 요청 횟수 제한(snow 초당 3개)에 걸리지 않게 쉬었다 보낸다
    const roomC=await sdk.joinOrCreate('snow-test',{userId:3});
    await waitFor(()=>host.state.players.has(roomC.sessionId));const v=host.state.players.get(roomC.sessionId)!;
    const dirO3=facingDirection(open),R=20,max=throwRange(R);
    const ball=new BB();Object.assign(ball,{x:MEADOW.x+dirO3.x*18,y:MEADOW.y+dirO3.y*18,r:R,roller:'',tick:host.state.tick});big.set('throw1',ball);
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open,snow:'',dizzyTick:0,knockdown:false});
    v.x=OUTSIDE.x;v.y=OUTSIDE.y;
    room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');
    room.send('snow',{act:'throw',dx:dirO3.x,dy:dirO3.y,dist:9999});
    await waitFor(()=>balls.size===1);const tb=[...balls.values()][0]!;
    assert.equal(p.snow,'');assert.equal(big.has('throw1'),false);assert.equal(tb.r,R);assert.equal(tb.range,max);
    await waitFor(()=>tb.endTick>0);assert.ok(tb.dist<=max+0.001);
    console.log(`PASS: 반지름 ${R}px 눈덩이를 던지면 ${Math.round(max)}px 까지만 (작은 눈덩이 ${SNOW_THROW_RANGE_PX}px)`);
    await waitFor(()=>balls.size===0);
    // 맞으면 넘어져서 SNOW_KNOCKDOWN_SEC 동안 못 움직임
    const ball2=new BB();Object.assign(ball2,{x:MEADOW.x+dirO3.x*18,y:MEADOW.y+dirO3.y*18,r:R,roller:'',tick:host.state.tick});big.set('throw2',ball2);
    v.x=MEADOW.x+dirO3.x*60;v.y=MEADOW.y+dirO3.y*60;
    await delay(1000);room.send('snow',{act:'lift'});await waitFor(()=>p.snow==='carry');
    room.send('snow',{act:'throw'});await waitFor(()=>v.dizzyTick>0);
    assert.equal(v.knockdown,true);
    const vx=v.x,vy=v.y,knockTicks=Math.round(SNOW_KNOCKDOWN_SEC*TICK_RATE);
    await waitFor(()=>host.state.tick>=v.dizzyTick+Math.round(SNOW_DIZZY_SEC*TICK_RATE)+5,60000);
    let seq=v.seq+1;for(let n=0;n<4;n++,seq++){roomC.send('input',{seq,x:1,y:0});await delay(50);}
    await delay(200);assert.equal(v.x,vx);assert.equal(v.y,vy);
    console.log(`PASS: 큰 눈덩이(${R}px)에 맞으면 넘어지고 ${SNOW_DIZZY_SEC}초가 지나도 못 움직임`);
    await waitFor(()=>host.state.tick>=v.dizzyTick+knockTicks+1,60000);
    for(let n=0;n<4;n++,seq++){roomC.send('input',{seq,x:1,y:0});await delay(50);}
    await waitFor(()=>v.x!==vx||v.y!==vy);
    console.log(`PASS: ${SNOW_KNOCKDOWN_SEC}초 뒤 일어나 다시 걸음`);
    // 작은 눈덩이에는 넘어지지 않는다
    await waitFor(()=>balls.size===0);
    Object.assign(p,{x:MEADOW.x,y:MEADOW.y,facing:open,snow:'ball'});v.x=MEADOW.x+dirO3.x*60;v.y=MEADOW.y+dirO3.y*60;
    const before=v.dizzyTick;room.send('snow',{act:'throw'});await waitFor(()=>v.dizzyTick!==before);
    assert.equal(v.knockdown,false);
    console.log('PASS: 작은 눈덩이에는 넘어지지 않고 헤롱헤롱만');
    await roomC.leave();big.clear();await waitFor(()=>balls.size===0);
  }

  // 중력 눈덩이 (8-10): 언덕(지도 높이)을 보고 올라갔다 떨어진다
  {
    await waitFor(()=>balls.size===0);await delay(1200);
    const T=map.snowTerrain,zone=map.snowPlay!,unit=(a:Vec2,b:Vec2)=>{const l=Math.hypot(b.x-a.x,b.y-a.y);return {x:(b.x-a.x)/l,y:(b.y-a.y)/l};};
    // 언덕 꼭대기: 놀이마당 안에서 가장 높은 칸
    let top={x:0,y:0},topH=0;
    for(const [k,h] of Object.entries(T.heights)){const i=Number(k),c={x:(i%T.cols+0.5)*32,y:(Math.floor(i/T.cols)+0.5)*32};if(h>topH&&isInSnowPlay(zone,c)){top=c;topH=h;}}
    assert.ok(topH>1,'놀이마당에 언덕이 있어야 한다');
    const center={x:zone.cx,y:zone.cy},toCenter=unit(top,center),throwAt=async(from:Vec2,dir:Vec2,dist:number)=>{
      Object.assign(p,{x:from.x,y:from.y,snow:'ball',dizzyTick:0,knockdown:false});
      room.send('snow',{act:'throw',dx:dir.x,dy:dir.y,dist});await waitFor(()=>balls.size===1);const b=[...balls.values()][0]!;
      await waitFor(()=>b.endTick>0);const out={dist:b.dist,range:b.range,flight:b.flight,z0:b.z0,z1:b.z1,hit:b.hit,obj:b.obj};
      await waitFor(()=>balls.size===0);await delay(400);return out;
    };
    // 언덕 아래에서 꼭대기로: 떨어질 자리보다 높이 올라갔다 내려와야 해서 평평한 곳보다 오래 날아가고, 꼭대기에 떨어진다
    const below={x:top.x+toCenter.x*6*32,y:top.y+toCenter.y*6*32},up=unit(below,top),upDist=Math.hypot(top.x-below.x,top.y-below.y)-SNOW_THROW_START_PX;
    const lob=await throwAt(below,up,upDist);
    assert.ok(lob.z1>lob.z0,'꼭대기가 손보다 높다');assert.ok(lob.flight>lob.range/SNOW_THROW_SPEED_PX+0.05,`위로 던지면 더 오래 ${lob.flight.toFixed(2)}초`);
    assert.ok(Math.abs(lob.dist-lob.range)<=PATH_STEP,`꼭대기까지 날아감 ${lob.dist}/${lob.range}`);
    console.log(`PASS: 언덕 아래에서 꼭대기(${topH}m)로 ${(lob.flight).toFixed(2)}초 동안 높이 날아가 떨어짐 (평평하면 ${(lob.range/SNOW_THROW_SPEED_PX).toFixed(2)}초)`);
    // 언덕 너머 땅으로 낮게 던지면 비탈에 막힌다
    const across=await throwAt(below,up,SNOW_THROW_RANGE_PX);
    const plan=planSnowFlight(T,{x:below.x+up.x*SNOW_THROW_START_PX,y:below.y+up.y*SNOW_THROW_START_PX},up,SNOW_THROW_RANGE_PX,0),want=snowballStopDist(T,plan,1);
    assert.ok(want<SNOW_THROW_RANGE_PX,'시험 자리: 언덕에 막혀야 한다');assert.ok(Math.abs(across.dist-want)<=PATH_STEP,`비탈에 막힌 거리 ${across.dist} (기대 ${want})`);
    console.log(`PASS: 언덕 너머로 던지면 ${Math.round(across.dist)}px 에서 비탈에 맞고 퍼짐`);
    // 꼭대기에서 아래로: 머리 위로 지나가는 사람은 안 맞고, 떨어질 자리에 선 사람은 맞는다
    const roomD=await sdk.joinOrCreate('snow-test',{userId:4});
    await waitFor(()=>host.state.players.has(roomD.sessionId));const w=host.state.players.get(roomD.sessionId)!;
    const down=toCenter,from=top,fl=planSnowFlight(T,{x:from.x+down.x*SNOW_THROW_START_PX,y:from.y+down.y*SNOW_THROW_START_PX},down,SNOW_THROW_RANGE_PX,0);
    let over=-1;for(let d=40;d<SNOW_THROW_RANGE_PX-40;d+=2){const at={x:fl.x+down.x*d,y:fl.y+down.y*d};const r=SNOW_HIT_RADIUS_PX+PATH_STEP;let clear=snowballStopDist(T,fl,1)>d+r;for(let dd=d-r;clear&&dd<=d+r;dd+=1)if(snowballReachesBody(T,fl,dd,at))clear=false;if(clear){over=d;break;}}
    assert.ok(over>0,'머리 위로 지나가는 자리를 찾지 못함');
    Object.assign(w,{x:fl.x+down.x*over,y:fl.y+down.y*over,dizzyTick:0});
    const high=await throwAt(from,down,SNOW_THROW_RANGE_PX);
    assert.equal(high.hit,'');assert.equal(w.dizzyTick,0);
    console.log(`PASS: 꼭대기에서 던지면 ${over}px 앞 사람(키 ${SNOW_BODY_M}m)의 머리 위로 지나감`);
    const land=snowballStopDist(T,fl,1);Object.assign(w,{x:fl.x+down.x*land,y:fl.y+down.y*land,dizzyTick:0});
    const low=await throwAt(from,down,SNOW_THROW_RANGE_PX);
    assert.equal(low.hit,roomD.sessionId);
    console.log(`PASS: 떨어지는 자리(${Math.round(land)}px)에 선 사람은 맞음`);
    await roomD.leave();
    // 울타리는 넘어간다: 울타리 칸 바로 앞에서 밖으로 던지면 울타리를 지나 더 멀리 떨어진다
    let fenceTest:{from:Vec2,dir:Vec2,fence:number}|null=null;
    for(let deg=0;deg<360&&!fenceTest;deg+=7){
      const th=deg*Math.PI/180,dir={x:Math.cos(th),y:Math.sin(th)};
      for(let k=0.8;k<0.97&&!fenceTest;k+=0.01){
        const from={x:zone.cx+dir.x*zone.rx*k,y:zone.cy+dir.y*zone.ry*k};
        if(!isInSnowPlay(zone,from)||isBlockedTile(map.grid,Math.floor(from.x/32),Math.floor(from.y/32))||groundHeight(T,from.x,from.y)>0)continue;
        let fence=-1,tall=false;
        for(let d=0;d<SNOW_THROW_RANGE_PX;d+=2){const g=T.obstacles[Math.floor((from.y+dir.y*d)/32)*T.cols+Math.floor((from.x+dir.x*d)/32)];if(g===8&&fence<0)fence=d;else if(g&&g!==8){tall=true;break;}}
        if(fence>16&&fence<64&&!tall)fenceTest={from,dir,fence};
      }
    }
    assert.ok(fenceTest,'울타리를 넘겨 볼 자리를 찾지 못함');
    const ft=await throwAt(fenceTest.from,fenceTest.dir,SNOW_THROW_RANGE_PX);
    assert.ok(ft.dist>fenceTest.fence+32,`울타리(${fenceTest.fence}px)를 넘어 ${ft.dist}px`);
    console.log(`PASS: ${fenceTest.fence}px 앞 울타리를 넘어 ${Math.round(ft.dist)}px 에 떨어짐`);
    // 맞은 자리 (8-11): 눈사람·놓아둔 큰 눈덩이에 맞으면 거기서 퍼지고 무엇에 맞았는지 알려 준다 (낮은 것은 궤적이 높은 가운데쯤이면 넘어가서 떨어지는 쪽에 둔다)
    const dirS=facingDirection(open),men=host.state.snowmen;
    const {SnowmanState,BigBallState:BigBall}=await import('../src/schema/ParkState');
    const man=new SnowmanState();Object.assign(man,{x:MEADOW.x+dirS.x*120,y:MEADOW.y+dirS.y*120,bottom:18,top:12,kind:SNOWMAN_KINDS[0],tick:host.state.tick});men.set('target',man);
    const sm=await throwAt(MEADOW,dirS,SNOW_THROW_RANGE_PX);
    assert.equal(sm.obj,'snowman');assert.ok(Math.abs(sm.dist-(120-SNOW_THROW_START_PX-18))<=PATH_STEP+1,`눈사람에 맞은 거리 ${sm.dist}`);
    men.delete('target');
    console.log(`PASS: ${Math.round(sm.dist)}px 앞 눈사람에 맞아 퍼짐 (obj=snowman)`);
    const bb=new BigBall();Object.assign(bb,{x:MEADOW.x+dirS.x*244,y:MEADOW.y+dirS.y*244,r:14,roller:'',tick:host.state.tick});host.state.bigballs.set('target',bb);
    const hb=await throwAt(MEADOW,dirS,SNOW_THROW_RANGE_PX);
    assert.equal(hb.obj,'ball');host.state.bigballs.delete('target');
    console.log(`PASS: ${Math.round(hb.dist)}px 앞 큰 눈덩이에 맞아 퍼짐 (obj=ball)`);
  }

  // 이상한 메시지는 무시
  for(const m of [null,'scoop',{act:'throw'},{act:1}])room.send('snow',m);await delay(150);assert.equal(p.snow,'');
  console.log('PASS: 틀린 메시지 무시');
  await room.leave();
} finally {
  await server.gracefullyShutdown(false).catch(()=>{});
}
process.exit(0);
