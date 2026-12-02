// Run against the dev client; NODE_PATH may point to an external Playwright install.
// Covers all menus, four rigged dolls, with walk/sit and four views.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {writeFileSync} = require('node:fs');
(async () => {
 const browser = await chromium.launch({headless:true, executablePath:process.env.PARK_REVIEW_CHROMIUM, args:['--no-sandbox']});
 try {
  const page = await browser.newPage({viewport:{width:1280,height:900}}), errors=[], failures=[];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('response', r=>{if(r.url().includes('/sprites/food-hd/') && r.status()!==200)failures.push(r.url());});
  await page.route('**/src/sd/main.js*', async route => {
   let code = await (await route.fetch()).text();
   code = code.replaceAll('requestAnimationFrame(frame);','/* paused for deterministic review */');
   code = code.replace('if (import.meta.env.DEV) window.__park =', 'window.__foodReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; if (import.meta.env.DEV) window.__park =');
   // Accept both Vite's transformed and untransformed dev flag.
   if (!code.includes('window.__foodReview')) code = code.replace('window.__park =', 'window.__foodReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.goto(process.env.PARK_REVIEW_URL || 'http://127.0.0.1:5191/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__foodReview,null,{timeout:60000});
  await page.waitForTimeout(600);
  const report = await page.evaluate(() => {
   const T = window.THREE, api = window.__foodReview;
   const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
   renderer.setSize(1280,900); renderer.setClearColor(0xe7edf0); document.body.replaceChildren(renderer.domElement);
   const scene = new T.Scene(), camera = new T.PerspectiveCamera(30,1280/900,.1,50);
   camera.position.set(0,2.6,8);camera.lookAt(0,.8,0); scene.add(new T.HemisphereLight(0xffffff,0x999999,1));
   const kinds=['roller','curly','penguin','alpaca'], characters=[], results=[];
   const check = (ok, message) => {if(!ok) throw Error(message);};
   for(const [i,kind] of kinds.entries()) {
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});
    const c={model,pos:new T.Vector3((i-2)*1.1,0,0),facing:'down',yaw:0,hop:0,hands:[],eating:null,act:null,moving:false,walkT:0,seat:null};
    scene.add(model.root);characters.push(c);
    const position=(side)=>model.food[side].anchor.getWorldPosition(new T.Vector3());
    for(const item of api.MENU.values()) {
     c.hands=[{item,side:'right',stage:0}]; c.eating=null;
     for(let j=0;j<90;j++) api.posePerson(c,1/60,0);
     const before={right:position('right'),left:position('left')}, peak={right:0,left:0};let sawBite=false;
     c.eating={h:c.hands[0],t:0};
     for(let j=0;j<144;j++) {
      c.eating.t=j/60;api.posePerson(c,1/60,0);
      for(const side of ['right','left']) {
       const p=position(side);check([p.x,p.y,p.z].every(Number.isFinite),`Invalid transform ${kind}/${item.id}/${side}`);
       peak[side]=Math.max(peak[side],p.y-before[side].y);
      }
      if(model.biteFood?.visible) sawBite=true;
     }
     const pick=['pick','toothpick'].includes(item.eatStyle);
     check(sawBite===pick,`Picked bite visibility ${kind}/${item.id}`);
     if(model.doll) {
      if(item.handsRequired===1) check(peak.right>.03 && peak.left<.02,`Single hand motion ${kind}/${item.id}: ${JSON.stringify(peak)}`);
      else if(pick) check(peak.left>.025 && peak.right<.04,`Picking motion ${kind}/${item.id}: ${JSON.stringify(peak)}`);
      else check(peak.right>.03 && peak.left>.03,`Both hands motion ${kind}/${item.id}: ${JSON.stringify(peak)}`);
     }
     const sprite=model.food.right.anchor.children[0];
     check((sprite?.isSprite || sprite?.userData.nativeFood) && !model.food.left.anchor.children.length,`Duplicate meal ${kind}/${item.id}`);
     c.eating=null;api.posePerson(c,1/60,0);check(!model.biteFood?.visible,`Bite still visible ${kind}/${item.id}`);
     c.hands[0].stage=2;api.posePerson(c,1/60,0);
     check(model.food.right.anchor.children[0].name.includes(':2'),`Stage update ${kind}/${item.id}`);
     results.push({kind,item:item.id,peak,sawBite});
    }
    // Two independent single-hand foods retain their original behavior.
    c.hands=[{item:api.MENU.get('dakkochi'),side:'left',stage:0},{item:api.MENU.get('bungeoppang-red'),side:'right',stage:0}]; c.eating=null;
    for(let j=0;j<60;j++)api.posePerson(c,1/60,0);
    check(model.food.right.anchor.children.length===1 && model.food.left.anchor.children.length===1,`Two snacks ${kind}`);
    // Standing, walking and seated poses must keep both-hand meals valid in every view.
    for(const id of ['hot-choco','gunbam','tteokbokki']) for(const mode of ['walk','sit']) {
     c.hands=[{item:api.MENU.get(id),side:'right',stage:1}];c.eating={h:c.hands[0],t:0};
     c.moving=mode==='walk';
     c.seat=mode==='sit'?{yaw:Math.PI/2,group:{position:{y:0}},slots:[{x:c.pos.x,z:c.pos.z}]}:null;
     for(const facing of ['down','left','up','right']) {
      c.facing=facing;
      for(let j=0;j<30;j++){c.walkT+=1/60;c.eating.t+=1/60;api.posePerson(c,1/60,0);}
      for(const side of ['left','right']) check(position(side).toArray().every(Number.isFinite),`Invalid ${mode}/${facing}/${kind}/${id}`);
     }
    }
    c.seat=null;c.moving=false;c.facing='down';c.eating=null;
    c.hands=[];api.posePerson(c,1/60,0);
    check(!model.food.right.anchor.children.length && !model.food.left.anchor.children.length && !model.biteFood?.visible,`Meal cleanup ${kind}`);
   }
   window.__reviewRender={renderer,scene,camera,characters,api};
   return {kinds,foods:api.MENU.size,results};
  });
  for(const [label,id] of [['toothpick','tteokbokki'],['picking','gunbam'],['both','hot-choco']]) {
   await page.evaluate((id)=>{
    const {characters,api,renderer,scene,camera}=window.__reviewRender;
    for(const c of characters) {
     c.hands=[{item:api.MENU.get(id),side:'right',stage:0}];c.eating=null;c.facing='down';c.yaw=0;
     for(let i=0;i<120;i++)api.posePerson(c,1/60,0);
     c.eating={h:c.hands[0],t:0};
     for(let i=0;i<67;i++){c.eating.t=i/60;api.posePerson(c,1/60,0);}
    }
    renderer.render(scene,camera);
   },id);
   await page.screenshot({path:resolve(`/tmp/two-hand-food-${label}.png`)});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  writeFileSync(resolve('/tmp/two-hand-food-motion-check.json'),JSON.stringify({...report,errors,failures},null,2)+'\n');
  console.log(JSON.stringify({foods:report.foods,kinds:report.kinds,cases:report.results.length,errors,failures}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
