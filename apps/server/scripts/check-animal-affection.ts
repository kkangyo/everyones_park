// Run from apps/server: pnpm exec tsx scripts/check-animal-affection.ts
// 애정도 A-1: 간식·쓰다듬기·곁에 함께 있기로 오르고, 하루 상한·최대치, 쓰다듬기 쿨다운, DB 에 남아 다시 들어와도 그대로
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { AFFECTION, AFFECTION_DECAY, decayedPoints, FAVORITE_TREAT, MENU, TICK_RATE, affectionLevel, favoriteTreat, type AffectionMessage } from '@park/shared';
import { loadParkMap } from '../src/map';
import { CatSystem } from '../src/systems/cats';
import { DogSystem } from '../src/systems/dogs';
import { openDatabase } from '../src/db';
import { AnimalState, ParkState, PlayerState } from '../src/schema/ParkState';
import { AffectionSystem } from '../src/systems/affection';

const db=openDatabase({path:':memory:'});
const state=new ParkState(),cat=new AnimalState(),player=new PlayerState();
cat.x=100;cat.y=100;state.animals.set('cat-cheese',cat);player.x=100+AFFECTION.nearPx+50;player.y=100;state.players.set('s1',player);
const got:AffectionMessage[]=[];
let now=Date.UTC(2026,11,22,3);
// 서버 시간대(Asia/Seoul)의 12월 22일이 끝나는 시각 = 23일 0시 KST
const END=Date.UTC(2026,11,22,15);
const sys=()=>new AffectionSystem(state,db.affection,(_s,m)=>got.push(m),()=>now);
let aff=sys();
const ticks=(n:number)=>{for(let i=0;i<n;i++){state.tick++;aff.tick(state.tick);}};
try {
  assert.deepEqual(affectionLevel(0),0);assert.equal(affectionLevel(9),0);assert.equal(affectionLevel(10),1);assert.equal(affectionLevel(99),4);assert.equal(affectionLevel(100),5);
  aff.join('s1',7);await delay(20);
  assert.deepEqual(got.shift(),{points:{},today:{},todayUntil:END,seen:{},bond:null},'처음엔 빈 애정도, 오늘이 끝나는 시각');

  aff.fed('s1','cat-cheese');
  assert.deepEqual(got.shift(),{points:{'cat-cheese':AFFECTION.feed},gain:{animal:'cat-cheese',amount:AFFECTION.feed,reason:'feed',capped:false},today:{'cat-cheese':AFFECTION.feed},todayUntil:END});
  aff.fed('s1','nobody');assert.equal(got.length,0,'없는 동물은 무시');

  aff.petted('s1','cat-cheese');assert.equal(got.shift()?.gain?.amount,AFFECTION.pet);
  aff.petted('s1','cat-cheese');assert.equal(got.length,0,'쿨다운 안에 다시 쓰다듬어도 그대로');
  ticks(AFFECTION.petCooldownSec*TICK_RATE);got.length=0;
  aff.petted('s1','cat-cheese');assert.equal(got.shift()?.gain?.reason,'pet','쿨다운이 지나면 다시 오름');
  console.log('PASS: 간식·쓰다듬기로 오름, 쓰다듬기 쿨다운');

  // 좋아하는 간식 (A-5b): 더 오르고 이유는 favorite
  aff.fed('s1','cat-cheese',true);
  assert.deepEqual(got.shift()?.gain,{animal:'cat-cheese',amount:AFFECTION.feed+AFFECTION.favorite,reason:'favorite',capped:false});
  // 표: 공원 동물 모두 있고, 모두 메뉴의 먹는 간식. 표에 없는 동물도 늘 같은 간식 하나
  const map=loadParkMap();
  for(const a of map.animals){assert.ok(FAVORITE_TREAT.byAnimal[a.id],`${a.id} 좋아하는 간식이 표에 있음`);}
  for(const id of [...Object.values(FAVORITE_TREAT.byAnimal),...FAVORITE_TREAT.fallback]) assert.equal(MENU.get(id)?.kind,'food',`${id} 는 먹는 간식`);
  assert.equal(favoriteTreat('cat-new-friend'),favoriteTreat('cat-new-friend'));assert.ok(MENU.has(favoriteTreat('cat-new-friend')));
  // 좋아하는 간식을 받아먹으면 더 오래 따라다닌다 (고양이·강아지)
  for(const kind of ['cat','dog'] as const){
    const until=(item:string)=>{
      const st=new ParkState(),pl=new PlayerState();pl.x=300;pl.y=300;st.players.set('p',pl);
      const place={id:kind==='cat'?'cat-cheese':'dog-corgi',kind,name:'x',coat:kind==='cat'?'ginger':'corgi',home:{x:310,y:300},roamPx:200,boldness:0.5} as const;
      const grid={cols:30,rows:30,tileSize:32,blocked:new Uint8Array(900)};
      const sys=kind==='cat'?new CatSystem(st,[place],grid,()=>1,()=>3):new DogSystem(st,[place],grid,()=>3);
      const an=st.animals.get(place.id)!;an.x=320;an.y=300;
      for(const c of (sys as unknown as {cats?:{state:{x:number;y:number}}[];dogs?:{state:{x:number;y:number}}[]}).cats??(sys as unknown as {dogs:{state:{x:number;y:number}}[]}).dogs) Object.assign(c.state,{x:320,y:300});
      assert.ok(sys.feed('p',place.id,item),`${kind} 받아먹음`);
      return ((sys as unknown as {cats?:{fedUntil:number}[];dogs?:{fedUntil:number}[]}).cats??(sys as unknown as {dogs:{fedUntil:number}[]}).dogs)[0]!.fedUntil;
    };
    const fav=favoriteTreat(kind==='cat'?'cat-cheese':'dog-corgi'),other=[...MENU.values()].find((m)=>m.kind==='food'&&m.id!==fav)!.id;
    assert.ok(until(fav)>until(other)*1.3,`${kind}: 좋아하는 간식이면 더 오래 따라다님 (${until(fav)} > ${until(other)})`);
  }
  // 다 먹고 나면 크게 좋아하는 동작: 강아지 spin→wiggle, 고양이 roll. 보통 간식은 없음
  for(const kind of ['cat','dog'] as const){
    const acts=(item:string)=>{
      const st=new ParkState(),pl=new PlayerState();pl.x=300;pl.y=300;st.players.set('p',pl);
      const place={id:kind==='cat'?'cat-cheese':'dog-corgi',kind,name:'x',coat:kind==='cat'?'ginger':'corgi',home:{x:310,y:300},roamPx:200,boldness:0.5} as const;
      const grid={cols:30,rows:30,tileSize:32,blocked:new Uint8Array(900)};
      const sys=kind==='cat'?new CatSystem(st,[place],grid,()=>1,()=>3):new DogSystem(st,[place],grid,()=>3);
      for(const c of (sys as unknown as {cats?:{state:{x:number;y:number}}[]}).cats??(sys as unknown as {dogs:{state:{x:number;y:number}}[]}).dogs) Object.assign(c.state,{x:320,y:300});
      assert.ok(sys.feed('p',place.id,item));
      const seq:string[]=[];
      for(let t=1;t<TICK_RATE*14;t++){sys.tick(t);const a=st.animals.get(place.id)!.action;if(seq[seq.length-1]!==a)seq.push(a);}
      return seq;
    };
    const fav=favoriteTreat(kind==='cat'?'cat-cheese':'dog-corgi'),other=[...MENU.values()].find((m)=>m.kind==='food'&&m.id!==fav)!.id;
    const f=acts(fav),o=acts(other);
    console.log(`  ${kind} 좋아하는 간식: ${f.join('→')}  /  보통 간식: ${o.join('→')}`);
    const want=kind==='cat'?['eat','roll']:['eat','spin','wiggle'];
    const i=f.indexOf('eat');assert.ok(i>=0&&want.every((w,k)=>f[i+k]===w),`${kind} 먹고 나서 ${want.join('→')}`);
    assert.ok(!o.includes('roll')&&!o.includes('spin'),`${kind} 보통 간식이면 그냥`);
  }
  console.log(`PASS: 좋아하는 간식이면 💗+${AFFECTION.feed+AFFECTION.favorite}(이유 favorite), 공원 동물 모두 표에 있고 메뉴의 간식, 더 오래 따라다님 (×${FAVORITE_TREAT.followMul})`);

  // 곁(nearPx 안)에 1분 있으면 nearMin. 멀면 안 셈
  ticks(TICK_RATE*120);assert.equal(got.length,0,'멀리 있으면 안 오름');
  player.x=100+AFFECTION.nearPx-10;ticks(TICK_RATE*59);assert.equal(got.length,0);
  ticks(TICK_RATE);assert.deepEqual(got.shift()?.gain,{animal:'cat-cheese',amount:AFFECTION.nearMin,reason:'near',capped:false});
  console.log('PASS: 곁에 1분 함께 있으면 오름');

  // 하루 상한: 넘치는 만큼은 잘리고 capped, 그 뒤로는 그날 안 오름
  const today=aff.pointsOf('s1','cat-cheese');
  while(got.at(-1)?.gain?.capped!==true) aff.fed('s1','cat-cheese');
  assert.equal(aff.pointsOf('s1','cat-cheese'),AFFECTION.dailyCap,`하루 상한 ${AFFECTION.dailyCap} (그날 처음 ${today})`);
  assert.deepEqual(got.at(-1)?.today,{'cat-cheese':AFFECTION.dailyCap},'오늘 오른 양');
  got.length=0;aff.fed('s1','cat-cheese');assert.equal(got.length,0,'상한 뒤로는 안 오름');
  // 다음 날 처음 오르면 오늘 오른 양은 새로 세고, 오늘이 끝나는 시각도 하루 뒤
  now+=86_400_000;aff.fed('s1','cat-cheese');
  assert.deepEqual([got.at(-1)?.today,got.at(-1)?.todayUntil],[{'cat-cheese':AFFECTION.feed},END+86_400_000]);
  // 다시 들어오면 오늘 오른 양도 같이 (전날 오른 양은 빼고)
  aff.leave('s1');aff=sys();got.length=0;aff.join('s1',7);await delay(20);
  assert.deepEqual(got.shift(),{points:{'cat-cheese':AFFECTION.dailyCap+AFFECTION.feed},today:{'cat-cheese':AFFECTION.feed},todayUntil:END+86_400_000,seen:{'cat-cheese':now},bond:null});
  now+=86_400_000;aff.leave('s1');aff=sys();aff.join('s1',7);await delay(20);
  assert.deepEqual(got.shift()?.today,{},'날이 바뀌면 오늘 오른 양 없음');
  // 다음 날이면 다시 오르고, max 에서 멈춤
  for(let d=1;d<10;d++){now+=86_400_000;for(let i=0;i<10;i++)aff.fed('s1','cat-cheese');}
  assert.equal(aff.pointsOf('s1','cat-cheese'),AFFECTION.max);assert.equal(affectionLevel(AFFECTION.max),5);
  console.log(`PASS: 오늘 오른 양·오늘이 끝나는 시각을 같이 알림 (다시 들어와도, 날이 바뀌면 0)`);
  console.log(`PASS: 하루 ${AFFECTION.dailyCap} 상한, 날이 바뀌면 다시 오르고 ${AFFECTION.max} 에서 멈춤`);

  // 나갔다 다시 들어오면 DB 에서 그대로
  aff.leave('s1');aff=sys();got.length=0;aff.join('s1',7);await delay(20);
  assert.deepEqual(got.shift()?.points,{'cat-cheese':AFFECTION.max});
  aff.join('s2',8);await delay(20);assert.deepEqual(got.shift()?.points,{},'계정마다 따로');
  console.log('PASS: DB 에 남아 다시 들어와도 그대로, 계정마다 따로');

  // A-5c 줄어들기: 마지막으로 만난 뒤 24시간은 그대로, 그 뒤로 하루 perDay 씩 시간마다 조금씩. 만나면 그 점수로 남는다
  assert.equal(decayedPoints(100,1000,1000+24*3600e3),100,'24시간까지는 그대로');
  assert.equal(decayedPoints(100,1000,1000+30*3600e3),100-Math.floor(6*AFFECTION_DECAY.perDay/24),'그 뒤로 시간마다 조금씩');
  assert.equal(decayedPoints(100,1000,1000+(24+48)*3600e3),100-2*AFFECTION_DECAY.perDay,'이틀이면 perDay×2');
  assert.equal(decayedPoints(5,1000,1000+40*86400e3),0,'0 아래로는 안 내려감');assert.equal(decayedPoints(50,0,9e12),50,'만난 시각을 모르면 그대로');
  player.x=900;
  aff.leave('s1');aff.leave('s2');got.length=0;
  const seenAt=now;now+=3*86_400_000; // 3일 동안 못 만남
  aff=sys();aff.join('s1',7);await delay(20);
  const lost=2*AFFECTION_DECAY.perDay,back=got.shift()!;
  assert.equal(back.points['cat-cheese'],AFFECTION.max-lost,`3일 못 만나면 ${lost} 줄어듦`);
  assert.deepEqual(back.decayed,{'cat-cheese':lost},'줄어든 양을 알림');assert.equal(back.seen?.['cat-cheese'],seenAt);
  assert.ok(aff.isReunion('s1','cat-cheese'),'♥3 이상을 2일 넘게 못 봤으면 다시 만나기 준비');
  // 아직 안 만났으면 DB 는 그대로 (다시 들어와도 같은 만큼만 줄어듦)
  assert.equal((await db.affection.list(7))[0]!.points,AFFECTION.max);
  // 가까이(seenPx) 2초 있으면 만남: 다시 만났다고 알리고, 줄어든 점수와 지금 시각을 남김
  player.x=100+AFFECTION_DECAY.seenPx-10;ticks(TICK_RATE*(AFFECTION_DECAY.seenSec-1));assert.equal(got.length,0);
  ticks(TICK_RATE);
  assert.deepEqual(got.shift(),{points:{'cat-cheese':AFFECTION.max-lost},seen:{'cat-cheese':now},reunion:{animal:'cat-cheese',days:3}});
  const saved=(await db.affection.list(7))[0]!;assert.deepEqual([saved.points,saved.seenAt],[AFFECTION.max-lost,now]);
  ticks(TICK_RATE*5);assert.ok(!got.some((m)=>m.reunion),'한 번만 알림');
  aff.leave('s1');now+=3600e3;aff=sys();got.length=0;aff.join('s1',7);await delay(20);
  assert.deepEqual([got.shift()?.points['cat-cheese'],got.at(-1)?.decayed,aff.isReunion('s1','cat-cheese')],[AFFECTION.max-lost,undefined,false],'만난 뒤엔 그대로, 다시 만나기 아님');
  // ♥2 이하는 오래 못 봐도 다시 만나기 아님. 1일 반이면 다시 만나기 아님
  await db.affection.save(7,{animal:'cat-cheese',points:30,day:'x',today:0,seenAt:now-5*86_400_000},now);
  aff.leave('s1');aff=sys();aff.join('s1',7);await delay(20);assert.ok(!aff.isReunion('s1','cat-cheese'),'♥2 는 아님');
  await db.affection.save(7,{animal:'cat-cheese',points:80,day:'x',today:0,seenAt:now-1.5*86_400_000},now);
  aff.leave('s1');aff=sys();aff.join('s1',7);await delay(20);assert.ok(!aff.isReunion('s1','cat-cheese'),'1.5일은 아님');
  // 다시 만나기 인사: ♥3 이라도 강아지는 뛰어오르며 반기고 빙글, 고양이는 냐옹 종종걸음으로 와서 뒹굴기. 그냥 ♥3 은 평소대로
  for(const kind of ['cat','dog'] as const){
    const run=(reunion:boolean)=>{
      const st=new ParkState(),pl=new PlayerState();pl.x=300;pl.y=300;st.players.set('p',pl);
      const place={id:kind==='cat'?'cat-cheese':'dog-corgi',kind,name:'x',coat:kind==='cat'?'ginger':'corgi',home:{x:500,y:300},roamPx:60,boldness:0.5} as const;
      const grid={cols:40,rows:30,tileSize:32,blocked:new Uint8Array(1200)};
      const sys=kind==='cat'?new CatSystem(st,[place],grid,()=>1,()=>3,()=>undefined,[],()=>reunion):new DogSystem(st,[place],grid,()=>3,()=>undefined,()=>reunion);
      for(const c of (sys as unknown as {cats?:{state:{x:number;y:number}}[]}).cats??(sys as unknown as {dogs:{state:{x:number;y:number}}[]}).dogs) Object.assign(c.state,{x:500,y:300});
      const seq:string[]=[];
      for(let t=1;t<TICK_RATE*40;t++){sys.tick(t);const a=st.animals.get(place.id)!.action;if(seq[seq.length-1]!==a)seq.push(a);}
      return seq;
    };
    const r=run(true),n=run(false);
    console.log(`  ${kind} 다시 만남: ${r.slice(0,9).join('→')}  /  그냥 ♥3: ${n.slice(0,9).join('→')}`);
    if(kind==='dog'){assert.ok(r.includes('jumpGreet')&&r.includes('spin'),'강아지 다시 만나면 뛰어오르며 반기고 빙글');assert.ok(!n.includes('jumpGreet'),'그냥 ♥3 은 평소대로');}
    else{assert.ok(r.includes('trotMeow')&&r.includes('roll'),'고양이 다시 만나면 냐옹 종종걸음, 뒹굴기');assert.ok(!n.includes('trotMeow'),'그냥 ♥3 은 평소대로');}
  }
  console.log(`PASS: 24시간 못 만나면 하루 ${AFFECTION_DECAY.perDay}씩 시간마다 줄어듦, 가까이 ${AFFECTION_DECAY.seenSec}초면 만남(DB 에 남김), ♥${AFFECTION_DECAY.reunionLevel}+ ${AFFECTION_DECAY.reunionDays}일 넘게면 다시 만나기 알림 한 번`);
} finally { await db.close(); }
