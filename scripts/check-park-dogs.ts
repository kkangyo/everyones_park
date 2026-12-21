import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { animalsFromTiled, collisionGridFromTiled, DOG_ACTIONS, DOG_COATS, EAT_STAGES, FEED_FOLLOW, TICK_RATE, tileOf, isBlockedTile, type AnimalPlacement, type CollisionGrid } from "../packages/shared/src/index";
import { AnimalState, ParkState, PlayerState } from "../apps/server/src/schema/ParkState";
import { DogSystem } from "../apps/server/src/systems/dogs";
import { CatSystem } from "../apps/server/src/systems/cats";
import { HandsSystem } from "../apps/server/src/systems/hands";
const placement=(id:string,x:number):AnimalPlacement=>({id,kind:"dog",coat:"shiba",name:id,home:{x,y:400},roamPx:500,boldness:.8});
function setup(two=false,wall=false) {
  const grid:CollisionGrid={cols:32,rows:32,tileSize:32,blocked:new Uint8Array(1024)};
  if(wall) for(let r=0;r<32;r++) grid.blocked[r*32+12]=1;
  const state=new ParkState(), dogs=new DogSystem(state,[placement("a",336),...(two?[placement("b",432)]:[])],grid);
  return {state,dogs,grid};
}
const original=Math.random;
try {
  Math.random=()=>.5;
  const {state,dogs}=setup(); const player=new PlayerState(); player.x=460;player.y=400;state.players.set("p",player);
  const a=state.animals.get("a")!;
  for(let t=1;t<=5*TICK_RATE;t++) dogs.tick(t);
  assert.equal(a.action,"paw","사람에게 다가가 앞발을 들어야 함");
  dogs.pet("p","a");assert.equal(dogs.modeOf("a"),"petted");assert.equal(a.fx,"heart");assert.equal(a.petter,"p","쓰다듬은 사람이 쓰다듬는 동작을 하도록 알림");assert.ok(a.petTick>0);
  { const edge=setup(); const pp=new PlayerState(); pp.x=336+50; pp.y=400; edge.state.players.set("p",pp); edge.dogs.pet("p","a");
    for(let t=1;t<=3*TICK_RATE;t++) edge.dogs.tick(t);
    assert.equal(edge.state.animals.get("a")!.action,"petted","쓰다듬기 거리 끝에서도 쓰다듬 받는 동안 걸어오지 않음"); }
  player.x+=130;const before=a.x;
  let ran=false; for(let t=5*TICK_RATE+1;t<=6*TICK_RATE;t++) { dogs.tick(t); if(a.action==="run") ran=true; }
  assert.ok(a.x>before && ran,"멀어진 사람을 뛰어서 따라감");
  player.x=1000; dogs.tick(6*TICK_RATE+1);assert.equal(dogs.modeOf("a"),"rest","너무 멀면 추적 중단");
  player.x=a.x;dogs.tick(7*TICK_RATE);assert.equal(dogs.modeOf("a"),"rest","휴지기에는 다시 따라가지 않음");
  // 간식: 받아먹고 평소보다 오래(60초)·멀리(포기 거리 넘어서도) 따라온 뒤, 혼자가 되면 집 쪽으로 걸어 돌아감
  for(const kind of ["dog","cat"] as const) {
    const grid:CollisionGrid={cols:32,rows:32,tileSize:32,blocked:new Uint8Array(1024)}, state=new ParkState();
    const near={...placement("a",336),kind,coat:kind==="dog"?"shiba":"tabby",roamPx:64,boldness:0} as AnimalPlacement;
    const system=kind==="dog"?new DogSystem(state,[near],grid):new CatSystem(state,[near],grid,()=>undefined);
    const feeder=new PlayerState();feeder.x=370;feeder.y=400;state.players.set("f",feeder);
    const pet=state.animals.get("a")!;let t=1;system.tick(t);
    assert.ok(system.feed("f","a","goguma"),`${kind}: 간식을 받아먹어야 함`);
    assert.equal(pet.treat,"goguma");assert.equal(pet.feeder,"f");
    // 조각이 바닥에 놓일 때까지 기다렸다가(giveSec) 그 자리에서 먹는다(eatSec). 사람이 물러나도 다 먹고 간다
    const eatAt=t+Math.round(FEED_FOLLOW.giveSec*TICK_RATE), doneAt=eatAt+Math.round(FEED_FOLLOW.eatSec*TICK_RATE), spot={x:pet.x,y:pet.y};
    for(t++;t<doneAt-2;t++) { if(t>eatAt+4) feeder.x=420; system.tick(t); if(t<eatAt-1) assert.notEqual(pet.action,"eat",`${kind}: 놓기 전엔 먹지 않음`); if(t>eatAt+1) assert.equal(pet.action,"eat",`${kind}: 바닥에서 먹기`); }
    assert.ok(Math.hypot(pet.x-spot.x,pet.y-spot.y)<1,`${kind}: 먹는 동안은 제자리`);
    let worst=0;
    for(;t<=50*TICK_RATE;t++) { feeder.x=Math.min(940,420+(t-doneAt)/TICK_RATE*40); system.tick(t); if(t>8*TICK_RATE) worst=Math.max(worst,Math.hypot(pet.x-feeder.x,pet.y-feeder.y)); }
    assert.ok(worst<160,`${kind}: 간식 준 사람을 50초 동안 놓치지 않아야 함 (최대 ${worst.toFixed(0)}px)`);
    assert.ok(pet.x>800,`${kind}: 집 범위를 넘어 사람을 따라가야 함`);
    for(;t<=62*TICK_RATE;t++) system.tick(t);
    state.players.delete("f");system.onLeave("f");
    for(;t<=150*TICK_RATE;t++) system.tick(t);
    assert.ok(pet.x<500,`${kind}: 혼자가 되면 집 쪽으로 돌아가야 함 (x=${pet.x.toFixed(0)})`);
  }
  // 간식은 한 조각씩: 그림이 한 단계씩 줄고 마지막 조각이면 손에서 사라진다. 그 뒤에 먹으면 남은 만큼부터
  { const st=new ParkState(), hands=new HandsSystem(st), holder=new PlayerState(); st.players.set("h",holder); hands.give(holder,"goguma");
    for(let i=1;i<EAT_STAGES;i++) { hands.giveBite(holder,0); assert.equal(holder.hands[0]!.stage,i); }
    hands.startEating(holder,100); hands.tick(101); assert.equal(holder.hands[0]!.stage,EAT_STAGES-1,"떼어 준 만큼은 먹은 것으로");
    hands.giveBite(holder,0); assert.equal(holder.hands.length,1,"먹는 중인 음식은 떼어 줄 수 없음");
    const fresh=new PlayerState(); hands.give(fresh,"eomuk"); for(let i=0;i<EAT_STAGES;i++) hands.giveBite(fresh,0); assert.equal(fresh.hands.length,0,"마지막 조각이면 손에서 사라짐"); }
  const leave=setup(); const p=new PlayerState();p.x=400;p.y=400;leave.state.players.set("p",p);leave.dogs.tick(TICK_RATE);leave.dogs.onLeave("p");assert.equal(leave.dogs.modeOf("a"),"rest");

  for(const random of [.1,.5]) {
    Math.random=()=>random;const s=setup(true), actions=new Set<string>();
    for(let t=1;t<=16*TICK_RATE;t++) {s.dogs.tick(t);for(const a of s.state.animals.values()) actions.add(a.action);}
    assert.ok(actions.has("sniff"));assert.ok(actions.has(random<.25?"bark":"playBow"));
    if(random>=.25) assert.ok(actions.has("run"));
    for(const id of ["a","b"]) assert.ok(!["sniffDog","bark","bow","play"].includes(s.dogs.modeOf(id)!));
  }
  Math.random=()=>.5;
  const group=setup(true), visitor=new PlayerState(); visitor.x=400; visitor.y=400; group.state.players.set("visitor",visitor);
  for(let tick=1; tick<=8*TICK_RATE; tick++) group.dogs.tick(tick);
  const groupA=group.state.animals.get("a")!,groupB=group.state.animals.get("b")!;
  assert.equal(group.dogs.modeOf("a"),"paw");assert.equal(group.dogs.modeOf("b"),"paw");
  assert.ok(Math.hypot(groupA.x-groupB.x,groupA.y-groupB.y)>=16,"같은 사람에게 온 강아지끼리 겹치지 않는 자리를 사용해야 함");
  const restingPlay=setup(true);let sawPlayPause=false;
  for(let tick=1;tick<=16*TICK_RATE;tick++) {
    const a=restingPlay.state.animals.get("a")!,x=a.x,y=a.y,wasPlaying=restingPlay.dogs.modeOf("a")==="play";
    restingPlay.dogs.tick(tick);
    if(wasPlaying && restingPlay.dogs.modeOf("a")==="play" && x===a.x && y===a.y) {
      sawPlayPause=true;assert.ok(!["walk","run"].includes(a.action),"달리다 멈춘 동안 제자리에서 달리는 동작을 반복하지 않아야 함");
    }
  }
  assert.ok(sawPlayPause,"놀이 경로 사이에 쉬는 구간을 실제로 검사해야 함");
  const wallPet=setup(false,true), behindWall=new PlayerState(); behindWall.x=420;behindWall.y=400;
  wallPet.state.animals.get("a")!.x=380;wallPet.state.players.set("visitor",behindWall);
  wallPet.dogs.tick(TICK_RATE);assert.notEqual(wallPet.dogs.modeOf("a"),"paw","벽 너머 사람에게 제자리에서 앞발을 들면 안 됨");
  wallPet.dogs.pet("visitor","a");assert.notEqual(wallPet.dogs.modeOf("a"),"petted","벽 너머로 쓰다듬으면 안 됨");
  behindWall.x=372;wallPet.dogs.pet("visitor","a");assert.equal(wallPet.dogs.modeOf("a"),"petted");
  const blocked=setup(true,true);blocked.dogs.tick(TICK_RATE);assert.notEqual(blocked.dogs.modeOf("a"),"sniffDog","벽 너머 만남 금지");
  const h=setup();const cat=new AnimalState();Object.assign(cat,{kind:"cat",x:390,y:400,action:"hiss"});h.state.animals.set("cat",cat);
  h.dogs.tick(1);assert.equal(h.dogs.modeOf("a"),"flee");const initial=Math.abs(h.state.animals.get("a")!.x-cat.x);
  h.dogs.tick(2);assert.ok(Math.abs(h.state.animals.get("a")!.x-cat.x)>initial);
  const cross=setup();
  const catSystem=new CatSystem(cross.state,[{...placement("cat",400),kind:"cat",coat:"tabby",boldness:0}],cross.grid,()=>undefined);
  catSystem.tick(1); cross.dogs.tick(1);
  assert.equal(cross.state.animals.get("cat")!.action,"hiss");assert.equal(cross.dogs.modeOf("a"),"flee","고양이 시스템의 실제 하악질에도 도망가야 함");
  const calm=setup();const c=new AnimalState();Object.assign(c,{kind:"cat",x:400,y:400,action:"sit"});calm.state.animals.set("cat",c);calm.dogs.tick(TICK_RATE);assert.equal(calm.dogs.modeOf("a"),"cat");
  Math.random=()=>.8;
  const sleep=setup();const sleeper=new AnimalState();Object.assign(sleeper,{kind:"cat",x:400,y:400,action:"sleep",facing:"up-left"});sleep.state.animals.set("cat",sleeper);
  let slept=false;
  for(let t=1;t<=15*TICK_RATE;t++) { sleep.dogs.tick(t); if(sleep.dogs.modeOf("a")==="cuddle") slept=true; }
  assert.equal(sleep.state.animals.get("a")!.facing,sleeper.facing,"함께 잘 때 고양이와 같은 방향으로 누워야 함");
  assert.ok(slept,"자려는 강아지가 잠든 고양이에게 천천히 다가가 함께 잠듦");
  assert.ok(Math.hypot(sleeper.x-sleep.state.animals.get("a")!.x,sleeper.y-sleep.state.animals.get("a")!.y)<=22);
  sleeper.action="stand";sleep.dogs.tick(15*TICK_RATE+1);assert.equal(sleep.dogs.modeOf("a"),"rest","고양이가 깨면 함께 자기 종료");

  let seed=42;Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  const map=JSON.parse(readFileSync("assets/maps/park.json","utf8")), placements=animalsFromTiled(map,"animals",32),grid=collisionGridFromTiled(map,"obstacles"),world=new ParkState();
  const arrivalWorld=new ParkState(),arrivalCats=new CatSystem(arrivalWorld,placements,grid,()=>undefined),arrivalDogs=new DogSystem(arrivalWorld,placements,grid);
  // 입구 광장에는 동물이 없으므로(scripts/spread-park-animals.ts), 실제 지도의 강아지 집 근처 6칸쯤 떨어진 빈 칸에 처음 온 사람을 세운다
  const home=placements.find(p=>p.kind==="dog")!.home,newVisitor=new PlayerState();
  const arrive=[[6,0],[-6,0],[0,6],[0,-6],[4,4],[-4,4],[4,-4],[-4,-4]].map(([dc,dr])=>({x:home.x+dc!*32,y:home.y+dr!*32})).find(q=>!isBlockedTile(grid,Math.floor(q.x/32),Math.floor(q.y/32)))!;
  newVisitor.x=arrive.x;newVisitor.y=arrive.y;arrivalWorld.players.set("visitor",newVisitor);
  let welcomed=false;
  for(let tick=1;tick<=10*TICK_RATE;tick++) {
    arrivalCats.tick(tick);arrivalDogs.tick(tick);
    if([...arrivalWorld.animals.values()].some(a=>a.kind==="dog" && a.action==="paw" && Math.hypot(a.x-newVisitor.x,a.y-newVisitor.y)<=44))welcomed=true;
  }
  assert.ok(welcomed,"실제 지도에서도 처음 온 사람에게 강아지가 쓰다듬기 거리까지 와서 반겨야(폴짝) 함");
  const cats=new CatSystem(world,placements,grid,()=>undefined), pack=new DogSystem(world,placements,grid);
  const dogCount=Object.keys(DOG_COATS).length;
  assert.equal(placements.filter(p=>p.kind==="dog").length,dogCount);
  const puppy=placements.find(p=>p.coat==="golden-puppy")!;
  assert.ok(puppy,"입구의 아기 골든 리트리버가 등록되어야 함");
  const entrance=map.layers.find((l:{name:string})=>l.name==="spawns").objects[0];
  assert.ok(Math.hypot(puppy.home.x-entrance.x,puppy.home.y-entrance.y)<160,"입장 직후 보이는 거리에 배치");
  const moved=new Set<string>();
  for(let t=1;t<=300*TICK_RATE;t++) {
    cats.tick(t);pack.tick(t);
    for(const p of placements.filter(p=>p.kind==="dog")) {
      const a=world.animals.get(p.id)!,tile=tileOf(a,32);
      assert.ok(!isBlockedTile(grid,tile.col,tile.row),`${p.id}: 장애물 진입`);assert.ok(DOG_ACTIONS.includes(a.action as typeof DOG_ACTIONS[number]));
      if(Math.hypot(a.x-p.home.x,a.y-p.home.y)>32)moved.add(p.id);
    }
  }
  assert.equal(moved.size,dogCount);
  for(const {asset} of Object.values(DOG_COATS)) {
    const data=readFileSync("assets"+asset); assert.equal(data.readUInt32LE(0),0x46546c67);
    const doc=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
    for(const image of doc.images ?? []) if(image.uri) assert.ok(readFileSync(resolve(dirname("assets"+asset),image.uri)).byteLength > 0, "GLB가 참조하는 털 텍스처가 함께 있어야 함");
    const clips=doc.animations.map((a:{name:string})=>a.name);
    for(const action of DOG_ACTIONS)assert.ok(clips.includes(action),`${asset}: missing ${action}`);
    if(asset.includes('golden-puppy'))assert.ok(clips.includes('blink'),"새 강아지는 독립 눈 깜박임을 포함");
  }
  console.log("✓ 5종 GLB · 접근/앞발/쓰다듬기/추적 제한/퇴장 · 탐색/짖기/놀이 종료 · 벽 · 하악질 회피 · 합동 수면/기상 · 간식 한 조각씩·놓이면 바닥에서 먹기·따라오기/집 복귀(강아지·고양이) · 자리 분산/정지 동작/벽 너머 접근/수면 방향 · 실제 지도 인사 · 실제 지도 5분 통과");
} finally {Math.random=original;}
