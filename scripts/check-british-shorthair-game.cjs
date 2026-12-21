// Run against an isolated dev server. Reports and optional captures stay in /tmp.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const url=process.env.CAT_TEST_URL;if(!url)throw Error('Set CAT_TEST_URL');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 const errors=[],failed=[],output=process.env.CAT_REVIEW_DIR||path.join(os.tmpdir(),'onepark-british');fs.mkdirSync(output,{recursive:true});
 try{
  async function connect(){
   const page=await(await browser.newContext({viewport:{width:1100,height:800}})).newPage();
   page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&/\/models\/cat-|\/models\/dog-/.test(r.url()))failed.push(r.url())});
   page.on('console',m=>{if(m.type()==='error'&&m.text().includes('THREE.WebGLProgram'))errors.push(m.text())});
   await page.route('**/src/sd/main.js*',async route=>{const response=await route.fetch();let s=await response.text();s=s.replaceAll('requestAnimationFrame(frame);','void 0;').replace('if (import.meta.env.DEV) window.__park =',`window.__catStep=()=>update(.05,performance.now()/1000,performance.now());window.__catDraw=()=>{renderer.setPixelRatio(.8);renderer.shadowMap.enabled=false;renderer.render(scene,camera)};if (import.meta.env.DEV) window.__park =`);await route.fulfill({body:s,contentType:'text/javascript'})});
   await page.addInitScript(()=>{localStorage.setItem('parkSdHelp','1');localStorage.setItem('parkSideCollapsed','true')});
   await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__park,null,{timeout:120000});
   await page.evaluate(async()=>{await __park.enterPark();window.__catInterval=setInterval(__catStep,50)});
   await page.waitForFunction(()=>__park.net.status==='online'&&__park.animals.has('cat-british-shorthair'),null,{timeout:30000});return page;
  }
  const actor=await connect(),observer=await connect();
  assert.equal(await actor.evaluate(()=>__park.net.room.roomId),await observer.evaluate(()=>__park.net.room.roomId));
  const model=await actor.evaluate(()=>{
   const a=__park.animals.get('cat-british-shorthair'),m=a.model,head=m.asset.getObjectByName('CatHead');
   const read=()=>{const lids=[];let mouth=0,tongue=0;m.asset.traverse(o=>{const d=o.morphTargetDictionary;if(!d)return;if(d.Blink100!==undefined)lids.push(o.morphTargetInfluences[d.Blink100]);if(d.Mouth!==undefined)mouth=Math.max(mouth,o.morphTargetInfluences[d.Mouth]);if(d.Tongue!==undefined)tongue=Math.max(tongue,o.morphTargetInfluences[d.Tongue])});return {lids,mouth,tongue}};
   for(let i=0;i<150;i++)m.update('sleep',.05);const asleep=read();let awake=false,eat=0,groom=0;
   for(let i=0;i<150;i++){m.update('stand',.05);if(read().lids.every(v=>v<.01))awake=true}
   for(let i=0;i<100;i++){m.update('eat',.05);eat=Math.max(eat,read().mouth)}
   for(let i=0;i<100;i++){m.update('groom',.05);groom=Math.max(groom,read().tongue)}
   const directions=[];
   for(const name of ['stand','walk','run','sit']){for(let i=0;i<100;i++)m.update(name,.02);m.root.updateMatrixWorld(true);const q=head.getWorldQuaternion(new THREE.Quaternion()).premultiply(m.root.getWorldQuaternion(new THREE.Quaternion()).invert());directions.push({name,forward:new THREE.Vector3(0,0,1).applyQuaternion(q).toArray()})}
   return {name:a.name,clips:m.clips,asleep,awake,eat,groom,directions,cats:[...__park.animals.values()].filter(a=>a.kind==='cat').length};
  });
  assert.equal(model.name,'버터');assert.equal(model.cats,10);assert.equal(model.clips.length,17);
  assert.ok(model.asleep.lids.length===4&&model.asleep.lids.every(v=>v>.99));assert.ok(model.awake);assert.ok(model.eat>.2);assert.ok(model.groom>.3);
  for(const d of model.directions)assert.ok(Math.abs(d.forward[0])<.15&&d.forward[2]>.9,`${d.name}: sideways head`);
  console.log('✓ Actual game loader: 16 actions, blinking, sleep/wake, eating, grooming and forward-facing head');
  await actor.evaluate(()=>{__park.net.room.send('emote',{emote:'heart'});window.__catGreeting=setInterval(()=>__park.net.room.send('emote',{emote:'heart'}),3300)});
  await actor.waitForFunction(()=>{const a=__park.net.room.state.animals.get('cat-british-shorthair'),p=__park.myView();return Math.hypot(a.x-p.x,a.y-p.y)<56},null,{timeout:60000});
  const before=await actor.evaluate(()=>__park.net.room.state.animals.get('cat-british-shorthair').petTick);
  await actor.evaluate(()=>__park.net.room.send('pet',{animal:'cat-british-shorthair'}));
  for(const page of [actor,observer])await page.waitForFunction(before=>__park.net.room.state.animals.get('cat-british-shorthair').petTick>before,before,{timeout:10000});
  console.log('✓ Server approach and pet interaction replicated to both clients');
  await actor.evaluate(()=>{__park.view.distT=5;__catStep();__catDraw()});
  if(process.env.CAPTURE_FRAMES==='1')await actor.screenshot({path:path.join(output,'in-game.png')});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  fs.writeFileSync(path.join(output,'game-check.json'),JSON.stringify({url,model,pettingReplicated:true,errors,failed},null,2));
 }finally{for(const context of browser.contexts())for(const page of context.pages())await page.evaluate(()=>__park.net.room?.leave()).catch(()=>{});await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
