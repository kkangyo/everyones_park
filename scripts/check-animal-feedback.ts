import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimalFeedback, ANIMAL_FEEDBACK_RANGE_PX as RANGE } from "../apps/client/src/audio/AnimalFeedback";
import type { SoundVoice, SoundId } from "../apps/client/src/audio/ParkSound";
import { SOUNDS } from "../apps/client/src/assets";
import { CatSystem } from "../apps/server/src/systems/cats";
import { DogSystem } from "../apps/server/src/systems/dogs";
import { ParkState, PlayerState, HeldFoodState } from "../apps/server/src/schema/ParkState";
import { TICK_RATE, type Vec2, type AnimalPlacement, type CollisionGrid } from "../packages/shared/src/index";

function fixture() {
  let listener: Vec2 | null={x:0,y:0};
  const positions=new Map<string,Vec2>(), calls:{id:SoundId;volume:number;voice:SoundVoice & {playing:boolean}}[]=[], pops:{text:string;removed:boolean}[]=[];
  const feedback=new AnimalFeedback({play(id,volume){
    const voice={playing:true,setVolume(v:number){volume=v;},stop(){voice.playing=false;}};
    calls.push({id,volume,voice});return voice;
  }},()=>listener,id=>positions.get(id),(_id,text)=>{const pop={text,removed:false,remove(){pop.removed=true;}};pops.push(pop);return pop;});
  return {feedback,positions,calls,pops,move(p:Vec2|null){listener=p;}};
}
{
  const t=fixture();
  for(const [i,kind] of ["meow","hungry","bark","howl"].entries()){const id=String(i);t.positions.set(id,{x:30,y:0});t.feedback.emit(id,kind,0);}
  t.feedback.update(0);
  assert.deepEqual(t.calls.map(c=>c.id),["catMeow","catHungry","dogBark","dogHowl"]);
  assert.equal(t.pops.length,0,"울음소리형 텍스트는 만들지 않아야 함");
  t.positions.set("4",{x:0,y:0});t.feedback.emit("4","bark",0);assert.equal(t.calls.length,4,"동시에 네 마리까지만 소리를 내야 함");
  t.calls[0]!.voice.playing=false;t.feedback.update(1);t.feedback.emit("4","bark",2);assert.equal(t.calls.length,5);
  t.move({x:1000,y:0});t.feedback.update(3);assert.ok(t.calls.every(c=>!c.voice.playing),"재생 중 멀어지면 소리 정지");
  t.move({x:0,y:0});t.feedback.update(4);assert.equal(t.calls.length,5,"다시 가까워져도 지난 소리를 재생하지 않음");
}
{
  const t=fixture();t.positions.set("cat",{x:RANGE,y:0});
  for(const fx of ["meow","purr","startle","curious","heart","play","sleep"])t.feedback.emit("cat",fx,0);
  t.feedback.update(1000);assert.equal(t.calls.length+t.pops.length,0,"범위 경계와 밖에서는 소리·문자 모두 없음");
  t.positions.set("cat",{x:0,y:0});
  for(const fx of ["startle","curious","heart","play","sleep","hiss"])t.feedback.emit("cat",fx,1100);
  t.feedback.update(1100);assert.deepEqual(t.pops.map(p=>p.text),["!","?","♥","같이 놀자!","z"]);
  t.move({x:RANGE+1,y:0});t.feedback.update(1101);assert.ok(t.pops.every(p=>p.removed),"멀어지면 화면에 남은 문자도 제거");
}
{
  const t=fixture();t.positions.set("cat",{x:10,y:0});t.feedback.emit("cat","purr",0);t.feedback.update(0);assert.equal(t.pops.length,1);
  t.move({x:1000,y:0});t.feedback.update(200);t.move({x:0,y:0});t.feedback.update(1000);
  assert.equal(t.pops.length,1,"예약된 하트도 범위 밖에서 취소되어야 함");assert.ok(t.pops[0]!.removed);
  t.feedback.emit("cat","purr",2000);t.feedback.update(5000);assert.equal(t.pops.length,1,"탭이 멈췄다가 돌아와도 지난 효과를 몰아서 만들지 않음");
}
{
  const t=fixture();t.positions.set("cat",{x:1,y:0});t.feedback.emit("cat","hungry",0);t.feedback.emit("cat","hungry",5000);
  assert.equal(t.calls.length,1,"긴 배고픈 울음은 중복 재생하지 않음");t.calls[0]!.voice.playing=false;
  t.feedback.emit("cat","meow",5001);assert.equal(t.calls.length,2);
  t.feedback.emit("cat","purr",5002);assert.ok(!t.calls[1]!.voice.playing,"쓰다듬으면 진행 중 울음도 멈춰야 함");t.feedback.update(5002);t.feedback.forget("cat");t.feedback.update(6000);
  assert.ok(t.calls.every(c=>!c.voice.playing));assert.ok(t.pops.every(p=>p.removed));assert.equal(t.pops.length,1);
  t.move(null);t.feedback.emit("cat","bark",7000);assert.equal(t.calls.length,2,"공원 밖에서는 재생하지 않음");
}
{
  const near=fixture(),far=fixture();near.positions.set("a",{x:0,y:0});far.positions.set("a",{x:150,y:0});
  near.feedback.emit("a","meow",0);far.feedback.emit("a","meow",0);assert.ok(near.calls[0]!.volume>far.calls[0]!.volume);
}
const grid:CollisionGrid={cols:30,rows:30,tileSize:32,blocked:new Uint8Array(900)};
const place=(kind:"cat"|"dog"):AnimalPlacement=>({id:kind,kind,name:kind,coat:kind==="cat"?"tabby":"shiba",home:{x:400,y:400},roamPx:320,boldness:.9});
const original=Math.random;
try {
  Math.random=()=>0;
  const state=new ParkState(),p=new PlayerState();p.x=432;p.y=400;const food=new HeldFoodState();food.item="hotteok";p.hands.push(food);state.players.set("visitor",p);
  const cats=new CatSystem(state,[place("cat")],grid,()=>1);let hungry=false;
  for(let tick=1;tick<15*TICK_RATE;tick++){cats.tick(tick);if(state.animals.get("cat")!.fx==="hungry")hungry=true;}
  assert.ok(hungry,"간식을 조를 때는 일반 울음과 구분한 hungry 이벤트를 보내야 함");
  Math.random=()=>.89;
  const lonely=new ParkState(),dogs=new DogSystem(lonely,[place("dog")],grid);
  for(let tick=1;tick<=6*TICK_RATE;tick++)dogs.tick(tick);
  assert.equal(lonely.animals.get("dog")!.fx,"howl","혼자 쉬는 강아지는 드물게 하울링");
  Math.random=()=>.92;
  const barkState=new ParkState(),barking=new DogSystem(barkState,[place("dog")],grid);
  for(let tick=1;tick<=6*TICK_RATE;tick++)barking.tick(tick);
  assert.equal(barkState.animals.get("dog")!.fx,"bark");
} finally {Math.random=original;}
for(const id of ["catMeow","catHungry","dogBark","dogHowl"] as const)assert.ok(readFileSync("assets/"+SOUNDS[id].url).length>0);
console.log("✓ 상황별 4종 소리 · 소리형 텍스트 제거 · 6칸 경계/거리 감쇠 · 이동 중 정지/문자 제거 · 예약 하트 취소 · 중복/동시 재생 제한 · 서버 hungry/howl 이벤트");
