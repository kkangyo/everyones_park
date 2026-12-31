// Actual GLB rigs and food models, isolated from the park to keep review memory small.
// FULL_REVIEW=1 PARK_REVIEW_URL=http://localhost:3100 node scripts/check-food-mouth.cjs /tmp/food-mouth
// CAPTURE=0 skips screenshots; regression checks 8 rigs × 17 menus × 2 hands × 3 stages × 2 postures.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const out = process.argv[2] || '/tmp/food-mouth';
const source = fs.readFileSync(path.join(__dirname, '../apps/client/src/sd/main.js'), 'utf8');
const slice = (a, b) => { const start=source.indexOf(a),end=source.indexOf(b,start); assert.ok(start>=0&&end>start, 'Missing review source boundary: '+a+' / '+b); return source.slice(start,end); };
const shared = source.slice(source.indexOf('import {'), source.indexOf('import { initSideControls')).replace('"@park/shared"', '"/@fs' + path.resolve(__dirname, '../packages/shared/src/index.ts') + '"');
const imports = ['food-sprites', 'held-depth', 'peanut-bread', 'arm-ik', 'seated-pose'].map(n => source.split('\n').find(l => l.includes('from "./' + n + '.js"')).replace('"./', '"/src/sd/')).join('\n');
const moduleCode = shared + imports + `
const THREE = window.THREE, DEFAULT_LOOK = {};
const ease = (a,b,k) => a+(b-a)*Math.min(1,k);
const drinkSteam = { update() {} };
` + slice('const ramp =', 'const mats =') + slice('const mats =', 'function M(') + `
const SPH = new THREE.SphereGeometry(1,16,12);
` + slice('const SGEO =', '// ───────── Meshy') + slice('const DOLL_H =', 'const buildFood =') ;
// Later park/animal code is unnecessary for exercising the actual food poses.
const code = moduleCode + `
const buildFood = await loadFoodSprites(THREE, MENU);
window.__mouth = { buildDoll, poseDoll, MENU, DOLL_KINDS, buildFood, eatingPeriod, eatingReach, peanutMotion, toothpickMotion, BITES };
`;
(async () => {
 fs.mkdirSync(out, { recursive: true });
 const browser = await chromium.launch({headless:true, executablePath: process.env.CHROMIUM_EXECUTABLE || process.env.HOME+'/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux-arm64/chrome-headless-shell', args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try {
 const page = await browser.newPage({viewport:{width:800,height:600}}), errors=[];
 page.on('pageerror',e=>{ errors.push(e.message); console.error(e.message); });
 await page.route('**/__mouth-review',r=>r.fulfill({contentType:'text/html',body:'<script src="/park3d/three.min.js"></script><script src="/park3d/GLTFLoader.js"></script><script src="/park3d/SkeletonUtils.js"></script><script src="/park3d/meshopt_decoder.js"></script><script type="module" src="/__mouth-module.js"></script>'}));
 await page.route('**/__mouth-module.js',r=>r.fulfill({contentType:'text/javascript',body:code}));
 await page.goto((process.env.PARK_REVIEW_URL||'http://localhost:3100')+'/__mouth-review');
 await page.waitForFunction(()=>window.__mouth,null,{timeout:120000});
 await page.evaluate(capture => {window.reviewCapture=capture;}, process.env.CAPTURE !== '0');
 const result = await page.evaluate(async () => {
  const T=THREE, R=__mouth;
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true}); renderer.setSize(240,260);
  const scene=new T.Scene(); scene.background=new T.Color(0xdfe6ee);scene.add(new T.HemisphereLight(0xffffff,0x8890a0,.9)); const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-3,6,4);scene.add(sun);
  const camera=new T.PerspectiveCamera(30,240/260,.02,40), images={}, metrics=[];
  const kinds=Object.keys(R.DOLL_KINDS), ids=window.reviewIds || ['bungeoppang-red','sikhye','yuja-tea','tteokbokki','ttangkongppang'];
  for(const id of ids){
   const canvas=document.createElement('canvas');canvas.width=720;canvas.height=260*kinds.length;const ctx=canvas.getContext('2d');
   for(let row=0;row<kinds.length;row++){
    const kind=kinds[row], m=R.buildDoll(kind), item=R.MENU.get(id), h={item,side:'right',stage:0};
    const c={hands:[h],eating:{h,t:0},moving:false,walkT:0,act:null, snow:{s:'',t:0},throwP:null,give:null,pet:null,sled:false,dizzyT:null};
    const period=R.eatingPeriod(item);let best=0, peak=0;
    for(let i=0;i<100;i++){c.eating.t=period*i/100;const r=R.eatingReach(c.eating);if(r>best){best=r;peak=c.eating.t;}}
    c.eating.t=peak;
    for(let i=0;i<50;i++)R.poseDoll(c,m,1/30,10,null);
    m.root.updateMatrixWorld(true);scene.add(m.root);
    const mouth=m.root.worldToLocal(m.doll.bones.head.localToWorld(m.doll.mouthAnchor.clone()));
    const ik={};for(const side of ['left','right']){const a=m.doll.arm[side];if(a.weight>.5)ik[side]=+m.root.worldToLocal(m.food[side].anchor.getWorldPosition(new T.Vector3())).distanceTo(a.target).toFixed(4);}
    metrics.push({kind,id,peak,mouth:mouth.toArray(),ik});
    if(window.reviewCapture) [0,65,295].forEach((deg,col)=>{const a=deg*Math.PI/180,dist=1.65;camera.position.set(Math.sin(a)*dist,mouth.y+.05,Math.cos(a)*dist+mouth.z);camera.lookAt(0,mouth.y-.03,mouth.z-.04);renderer.render(scene,camera);ctx.drawImage(renderer.domElement,col*240,row*260);ctx.fillStyle='#222';ctx.font='13px sans-serif';ctx.fillText(kind+' '+id+' '+deg,col*240+4,row*260+15);});
    scene.remove(m.root);m.doll.mixer.stopAllAction();
   }
   if(window.reviewCapture) images[id]=canvas.toDataURL('image/png');
  }
  renderer.dispose();return {metrics,images};
 });
 for(const [id,data] of Object.entries(result.images))fs.writeFileSync(path.join(out,id+'.png'),Buffer.from(data.split(',')[1],'base64'));
 fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify({metrics:result.metrics,errors},null,2));
 console.log('Rendered', result.metrics.length, 'character/food poses');
 if(process.env.FULL_REVIEW === '1') {
 const regression=await page.evaluate(()=>{
  const T=THREE,R=__mouth,results=[],failures=[];
  for(const kind of Object.keys(R.DOLL_KINDS)){
   const m=R.buildDoll(kind);
   const rest=Object.fromEntries(['left','right'].map(side=>[side,[m.doll.bones.fore[side].position.clone(),m.food[side].anchor.parent.position.clone()]]));
   for(const item of R.MENU.values())for(const side of ['right','left'])for(const stage of [0,1,2])for(const seated of [false,true]){
    const h={item,side,stage},e={h,t:0};const period=item.id==='ttangkongppang'?item.eatSec/9:R.eatingPeriod(item);let peak=0,best=0;
    for(let i=0;i<100;i++){e.t=period*i/100;const reach=R.eatingReach(e);if(reach>best){best=reach;peak=e.t;}}
    e.t=period*Math.ceil((item.eatSec*stage/3)/period)+peak;
    const c={hands:[h],eating:e,moving:false,walkT:0,act:null,snow:{s:'',t:0},throwP:null,give:null,pet:null,sled:false,dizzyT:null};
    const seat=seated?{group:new T.Group(),sitForward:.13}:null;
    m.root.rotation.y=side==='left'?1.3:-.4;m.root.position.set(1,.2,-2);
    for(const a of Object.values(m.doll.arm)){a.atMouth=false;a.bites=0;}
    m.food[side].shown=null;
    for(let i=0;i<12;i++)R.poseDoll(c,m,.3,10,seat);
    m.root.updateMatrixWorld(true);
    const mouth=m.root.worldToLocal(m.doll.bones.head.localToWorld(m.doll.mouthAnchor.clone()));
    const picked=['pick','toothpick'].includes(item.eatStyle),eatingSide=picked?(side==='left'?'right':'left'):side;
    let contact;
    if(picked){
     const b=m.biteFood;
     if(item.eatStyle==='toothpick')contact=m.root.worldToLocal(b.getObjectByName('toothpick-food').getWorldPosition(new T.Vector3()));
     else if(item.id==='ttangkongppang'){const tip=(R.peanutMotion(e).half?.047:.085)*1.3;contact=m.root.worldToLocal(b.localToWorld(new T.Vector3(0,tip,0)));}
     else contact=b.position.clone().add(new T.Vector3(0,.045,0));
    }else{
     const shown=m.food[side].shown,tip=R.buildFood.tip(item.id,shown.stage,shown.sub),radius=R.buildFood.rimRadius(item.id),rim=m.doll.cupSip?.rimSign??-1;
     const food=m.food[side].anchor.children[0];
     if(food.userData.nativeFood)contact=m.root.worldToLocal(food.localToWorld(new T.Vector3(0,tip,radius*rim)));
     else{
      contact=m.root.worldToLocal(m.food[side].anchor.getWorldPosition(new T.Vector3()));
      if(item.handsRequired===2){const other=side==='left'?'right':'left';contact.lerp(m.root.worldToLocal(m.food[other].anchor.getWorldPosition(new T.Vector3())),.5);}
      contact.y+=tip;
     }
    }
    const error=contact.distanceTo(mouth),a=m.doll.arm[eatingSide];
    const ik=m.root.worldToLocal(m.food[eatingSide].anchor.getWorldPosition(new T.Vector3())).distanceTo(a.target);
    const result={kind,id:item.id,side,stage,seated,error:+error.toFixed(4),ik:+ik.toFixed(4)};results.push(result);
    // A skewered bite's centre sits 2.5cm outside the lip; its surface touches it.
    if(!Number.isFinite(error)||error>.035)failures.push(result);
   }
   const c={hands:[],eating:null,moving:false,walkT:0,act:null,snow:{s:'',t:0},throwP:null,give:null,pet:null,sled:false,dizzyT:null};
   for(let i=0;i<30;i++)R.poseDoll(c,m,.1,10,null);
   for(const side of ['left','right'])if(m.doll.bones.fore[side].position.distanceTo(rest[side][0])>1e-6||m.food[side].anchor.parent.position.distanceTo(rest[side][1])>1e-6)failures.push({kind,side,error:'arm length did not reset'});
   m.doll.mixer.stopAllAction();
  }
  return {count:results.length,maxError:Math.max(...results.map(r=>r.error)),failures,results};
 });
 fs.writeFileSync(path.join(out,'regression.json'),JSON.stringify(regression,null,2));
 console.log('Contact regression:',regression.count,'cases, max error',regression.maxError,'failures',regression.failures.length);
 console.log(JSON.stringify(regression.failures.slice(0,30)));
 assert.equal(regression.failures.length,0,'See regression.json for contact failures');
 }
 if(errors.length)throw Error(errors.join('\n'));
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exit(1)});
