// Run against an isolated dev server (guest accounts are created in its database).
// PARK_DOG_TEST_URL=http://127.0.0.1:5184 NODE_PATH=<playwright modules> node scripts/check-park-dogs-browser.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path'), os = require('node:os');
const outputDir=process.env.PARK_DOG_REVIEW_DIR||path.join(os.tmpdir(),'onepark-dog-game-review');
const url = process.env.PARK_DOG_TEST_URL;
if (!url) throw new Error('Set PARK_DOG_TEST_URL to an isolated development server.');
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}), args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const errors = [], failures = [];
  try {
    async function connect(render) {
      const context = await browser.newContext({ viewport: { width: 1100, height: 780 } });
      const page = await context.newPage();
      page.on('pageerror', error => { errors.push(error.message); if(errors.length<=3)console.log('Page error:',error.message); });
      page.on('console', message => { if (message.type() === 'error' && /THREE.WebGLProgram/.test(message.text())) errors.push(message.text()); });
      page.on('response', response => { if (response.status() >= 400 && /\/models\/dog-|\/textures\/puppy-/.test(response.url())) failures.push(response.url()); });
      // Preserve the actual app, server, scene, UI, networking and model loader.
      // Update at 20Hz and draw on demand so software WebGL doesn't starve networking.
      await page.route('**/src/sd/main.js*', async route => {
        const response = await route.fetch();
        let code = await response.text();
        code = code.replaceAll('requestAnimationFrame(frame);', 'void 0;').replace('if (import.meta.env.DEV) window.__park =', `
          window.__dogStep = () => update(.05,performance.now()/1000,performance.now());
          window.__dogDraw = () => { renderer.setPixelRatio(.8); renderer.shadowMap.enabled=false; renderer.render(scene,camera); };
          if (import.meta.env.DEV) window.__park =`);
        await route.fulfill({ body: code, contentType: 'text/javascript' });
      });
      await page.addInitScript(() => { localStorage.setItem('parkSdHelp','1'); localStorage.setItem('parkSideCollapsed','true'); });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__park, null, { timeout: 120000 });
      await page.evaluate(async () => { await __park.enterPark(); setInterval(__dogStep, 50); });
      await page.waitForFunction(() => __park.net.status === 'online', null, { timeout: 30000 });
      const clips = await page.evaluate(() => [...__park.animals.values()].filter(a => a.kind === 'dog').map(a => a.model.clips.length));
      assert.deepEqual(clips.sort((a,b)=>a-b), [13,13,13,13,15]);
      const puppy = await page.evaluate(() => {
        const a=__park.animals.get('dog-golden-puppy');
        if(!a)throw Error('Missing entrance puppy');
        const m=a.model, lids=()=>{const values=[];m.asset.traverse(o=>{if(o.morphTargetDictionary?.Blink100!==undefined)values.push(o.morphTargetInfluences[o.morphTargetDictionary.Blink100])});return values};
        for(let i=0;i<100;i++)m.update('sleep',.05);
        const sleeping=lids();for(let i=0;i<100;i++)m.update('stand',.05);
        const awake=lids();
        const headSamples=[];
        for(const name of ['stand','sit','walk','run','petted','paw']){
          for(let i=0;i<120;i++)m.update(name,1/60);
          m.root.updateMatrixWorld(true);
          const q=m.head.getWorldQuaternion(new THREE.Quaternion())
            .premultiply(m.root.getWorldQuaternion(new THREE.Quaternion()).invert());
          headSamples.push({name,forward:new THREE.Vector3(0,0,1).applyQuaternion(q).toArray()});
        }
        return {name:a.name,head:m.head?.name,sleeping,awake,headSamples,distance:Math.hypot(a.px.x-__park.myView().x,a.px.y-__park.myView().y)};
      });
      assert.equal(puppy.name,'두부');assert.equal(puppy.head,'head');
      assert.ok(puppy.distance<250,'puppy must be near the entrance visitor');
      assert.ok(puppy.sleeping.every(v=>v>.99));assert.ok(puppy.awake.every(v=>v<.01));
      for(const {name,forward} of puppy.headSamples){
        assert.ok(Math.abs(forward[0])<.15 && forward[2]>.95,`${name}: puppy must face forward instead of sideways`);
      }
      if (render) await page.evaluate(() => { __park.view.distT=6; });
      return page;
    }
    const actor = await connect(true), observer = await connect(false);
    assert.equal(await actor.evaluate(() => __park.net.room.roomId), await observer.evaluate(() => __park.net.room.roomId));
    console.log('✓ Two actual clients joined with five dogs, entrance puppy, sleep/wake eyelids and head contact');
    // Walk towards a dog even if it initially greets the other visitor.
    assert.ok(await actor.evaluate(()=>{
      const p=__park.myView(),dogs=[...__park.animals.values()].filter(a=>a.kind==='dog').sort((a,b)=>Math.hypot(a.px.x-p.x,a.px.y-p.y)-Math.hypot(b.px.x-p.x,b.px.y-p.y));
      return dogs.some(a=>Math.hypot(a.px.x-p.x,a.px.y-p.y)<36 || __park.walkTo(a.px));
    }));
    try {
      await actor.waitForFunction(() => [...__park.animals.values()].some(a => a.kind==='dog' && a.action==='paw' && Math.hypot(a.px.x-__park.sim.cur.x,a.px.y-__park.sim.cur.y)<44), null, { timeout: 45000 });
    } catch (error) {
      console.log('Approach diagnostic',await actor.evaluate(()=>({tick:__park.net.room.state.tick,player:{x:__park.myView().x,y:__park.myView().y},dogs:[...__park.net.room.state.animals].filter(([,a])=>a.kind==='dog').map(([id,a])=>({id,x:a.x,y:a.y,action:a.action,render:__park.animals.get(id).action,px:__park.animals.get(id).px}))})));
      throw error;
    }
    fs.mkdirSync(outputDir, { recursive: true });

    const target = await actor.evaluate(() => {
      const p=__park, nearby=[...p.animals].map(([id,a])=>({id,kind:a.kind,d:Math.hypot(a.px.x-p.sim.cur.x,a.px.y-p.sim.cur.y)})).filter(a=>a.d<=44).sort((a,b)=>a.d-b.d);
      const animal=nearby[0];if(!animal || animal.kind!=='dog') throw new Error('Expected the closest animal to be a dog');
      return {id:animal.id,before:p.net.room.state.animals.get(animal.id).fxTick};
    });
    await actor.keyboard.press('f');
    for (const page of [actor,observer]) await page.waitForFunction(({id,before}) => { const a=__park.net.room.state.animals.get(id); return a.fx==='heart' && a.fxTick>before; }, target, { timeout: 10000 });
    console.log('✓ F-key petting accepted and heart event replicated to the other client');

    const start=await actor.evaluate(()=>({x:__park.myView().x,y:__park.myView().y}));
    const walking=await actor.evaluate(()=>{const p=__park.myView();return [[-160,-80],[160,-80],[0,-160],[-160,0]].some(([x,y])=>__park.walkTo({x:p.x+x,y:p.y+y}));});
    assert.ok(walking,'A real reachable walking target is required');
    await actor.waitForFunction(start=>Math.hypot(__park.myView().x-start.x,__park.myView().y-start.y)>64,start,{timeout:30000});
    const moved=await actor.evaluate(()=>({id:__park.net.room.sessionId,seq:__park.myView().seq}));
    await observer.waitForFunction(({id,seq,start})=>{
      const p=__park.net.room.state.players.get(id);return p && p.seq>=seq && Math.hypot(p.x-start.x,p.y-start.y)>64;
    },{...moved,start},{timeout:10000});
    assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
    console.log('✓ Actual walking and authoritative player position replicated to the other client');
    // Capture the real park while near a puppy, using the same scene and models.
    assert.ok(await actor.evaluate(()=>{
      const p=__park.myView(),dogs=[...__park.animals.values()].filter(a=>a.kind==='dog').sort((a,b)=>Math.hypot(a.px.x-p.x,a.px.y-p.y)-Math.hypot(b.px.x-p.x,b.px.y-p.y));
      return dogs.some(a=>Math.hypot(a.px.x-p.x,a.px.y-p.y)<36 || __park.walkTo(a.px));
    }));
    await actor.waitForFunction(()=>[...__park.animals.values()].some(a=>a.kind==='dog' && Math.hypot(a.px.x-__park.sim.cur.x,a.px.y-__park.sim.cur.y)<44),null,{timeout:30000});
    await actor.evaluate(()=>{__dogStep();__dogDraw();});
    if(process.env.CAPTURE_FRAMES==='1')await actor.screenshot({path:path.join(outputDir,'park-integration.png'),timeout:120000});
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(outputDir,'park-browser-check.json'),JSON.stringify({checks:['five GLBs loaded, all 13 game actions','entrance puppy 두부, head contact, sleeping and waking eyelids','same room, two clients','approach and raised paw','F-key petting replicated','real walking and player position replication','no page/shader/model/texture errors'],softwarePreview:{pixelRatio:.8,shadows:false}},null,2)+'\n');

  } finally { for(const page of browser.contexts().flatMap(c=>c.pages())) await page.evaluate(()=>__park.net.room?.leave()).catch(()=>{}); await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
