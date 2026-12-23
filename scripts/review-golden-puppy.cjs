// CHROMIUM_EXECUTABLE and LD_LIBRARY_PATH may be needed on the phone host.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const os=require('node:os');
(async()=>{
 const repo=process.cwd(),sourceDir=path.join(repo,'docs/park-dogs/golden-puppy-v1');
 const dir=process.env.PUPPY_REVIEW_DIR||path.join(os.tmpdir(),'onepark-golden-puppy-review');
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({headless:true,
  ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),
  args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:900,height:850},deviceScaleFactor:1}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://puppy.local/**',async route=>{
   const file=path.resolve(repo,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
   if(!file.startsWith(repo+path.sep))return route.abort();
   const contentType=file.endsWith('.js')?'application/javascript':file.endsWith('.glb')?'model/gltf-binary':'text/html';
   const raw=fs.readFileSync(file);const body=file.endsWith('.html')?raw.toString().replace('requestAnimationFrame(frame);','if(!window.manualReview)requestAnimationFrame(frame);'):raw;await route.fulfill({contentType,body});
  });
  await page.goto('http://puppy.local/docs/park-dogs/golden-puppy-v1/motion-preview.html');
  await page.waitForFunction(()=>window.modelReady,null,{timeout:45000});
  if(process.env.BAKE_GROUNDING==='1'){
   const grounding=await page.evaluate(()=>window.bakeGrounding());
   // This is build input, rather than a review log.
   fs.writeFileSync(path.join(sourceDir,'grounding.json'),JSON.stringify(grounding,null,2)+'\n');
   console.log(grounding.map(g=>({name:g.name,frames:g.times.length,maxCorrection:Math.max(...g.corrections)})));
   return;
  }
  const report=await page.evaluate(()=>{
   window.reviewPaused=true;
   return {...window.modelReport,clips:window.review.clips.filter(c=>c.name!=='blink').map(c=>({name:c.name,duration:c.duration,
    samples:[0,.25,.5,.75,.999].map(t=>window.samplePose(c.name,c.duration*t))}))};
  });
  // 게임 동작 13개 + Meshy 꼬리 흔들기(wag) + 애정 동작(DOG_LOVE_ACTIONS)
  const love=JSON.parse(fs.readFileSync('packages/shared/src/animals.ts','utf8').match(/export const DOG_LOVE_ACTIONS = (\[[^;]+?\]) as const/)[1]);
  assert.equal(report.skins,5);assert.equal(report.clips.length,14+love.length);
  const actions=JSON.parse(fs.readFileSync('packages/shared/src/animals.ts','utf8').match(/export const DOG_ACTIONS = (\[[^;]+?\]) as const/)[1]);
  for(const name of [...actions,...love])assert.ok(report.animations.includes(name),`missing game action: ${name}`);
  for(const c of report.clips)for(const p of c.samples){
   assert.ok(Number.isFinite(p.low)&&Number.isFinite(p.high)&&p.high>p.low,`${c.name}: invalid skin deformation`);
   assert.ok(p.rawLow>-.003,`${c.name}: feet penetrate the ground`);
   // 뛰기와 콩콩 뛰며 반기기(jumpGreet)는 공중에 뜨는 구간이 있다
   if(c.name!=='run'&&c.name!=='jumpGreet')assert.ok(Math.abs(p.rawLow)<.003,`${c.name}: feet float above the ground`);
  }
  report.seated=await page.evaluate(()=>['sit','petted'].flatMap(name=>[0,.75,1.5,2.25,2.999].map(t=>{
   window.samplePose(name,t);const {model}=window.review,pads=Object.fromEntries(['frontL','frontR','rearL','rearR'].map(k=>[k,{n:0,lo:Infinity,hi:-Infinity}])),v=new THREE.Vector3();
   model.traverse(o=>{if(!o.isSkinnedMesh||!o.geometry.attributes.skinWeight)return;const a=o.geometry.attributes;for(let i=0;i<a.position.count;i++){
    if(a.position.getY(i)>.00101)continue;const get=['getX','getY','getZ','getW'];let slot=0;for(let k=1;k<4;k++)if(a.skinWeight[get[k]](i)>a.skinWeight[get[slot]](i))slot=k;
    const name=o.skeleton.bones[a.skinIndex[get[slot]](i)].name,match=name.match(/^(front|rear)Foot([LR])$/);if(!match)continue;
    v.fromBufferAttribute(a.position,i);o.boneTransform(i,v);o.localToWorld(v);const p=pads[match[1]+match[2]],y=(v.y-model.position.y)/model.scale.y;p.n++;p.lo=Math.min(p.lo,y);p.hi=Math.max(p.hi,y);
   }});
   return {name,t,pads,tail:model.worldToLocal(model.getObjectByName('tail_04').getWorldPosition(new THREE.Vector3())).toArray()};
  })));
  for(const sample of report.seated)for(const [key,pad] of Object.entries(sample.pads))assert.ok(pad.n>40&&Math.abs(pad.lo)<.001&&Math.abs(pad.hi)<.001,`sit: full ${key} sole must lie on ground`);
  assert.ok(report.seated.some(s=>Math.hypot(...s.tail.map((v,i)=>v-report.seated[0].tail[i]))>.02),'sit: tail must sway');
  report.horizontalDrift=await page.evaluate(()=>window.review.clips.filter(c=>c.name!=='blink').map(c=>{
   const t=c.tracks.find(t=>t.name==='root.position');let drift=0;
   for(let i=0;i<t.values.length;i+=3)drift=Math.max(drift,Math.hypot(t.values[i]-t.values[0],t.values[i+1]-t.values[1]));
   return {name:c.name,drift};
  }));
  for(const d of report.horizontalDrift)assert.ok(d.drift<1e-6,`${d.name}: animation must stay in place`);
  const middle=name=>report.clips.find(c=>c.name===name).samples[2];
  assert.ok(middle('curl').rawHeight<middle('stand').rawHeight*.85,'lying down must visibly lower the body');
  assert.ok(middle('sleep').rawHeight<middle('curl').rawHeight*.95,'sleeping must lower the head');
  assert.ok(middle('paw').landmarks['frontFoot.L'][1]-middle('paw').landmarks['frontFoot.R'][1]>.06,'greeting must lift one forepaw');
  assert.ok(middle('sniff').landmarks.head[1]<middle('stand').landmarks.head[1]-.08,'sniffing must lower the head');
  assert.ok(middle('playBow').landmarks.chest[1]<middle('playBow').landmarks.hips[1]-.05,'play bow must keep the hips above the chest');
  report.sleepEyes=await page.evaluate(()=>[0,1.2,2.4,3.6,4.79].map(t=>{
   window.samplePose('sleep',t);const lids=[];window.review.model.traverse(o=>{if(o.morphTargetDictionary?.Blink100!==undefined)lids.push(o.morphTargetInfluences[o.morphTargetDictionary.Blink100])});
   return {closed:lids,blinkEnabled:window.review.blinkAction.enabled};
  }));
  for(const p of report.sleepEyes){assert.ok(p.closed.every(v=>v>.99),'sleep must keep eyes closed');assert.equal(p.blinkEnabled,false)}
  report.barkMuzzle=await page.evaluate(()=>{window.samplePose('bark',1.2*.28);let value=0;window.review.model.traverse(o=>{if(o.morphTargetDictionary?.Chew!==undefined)value=o.morphTargetInfluences[o.morphTargetDictionary.Chew]});return value});
  assert.ok(report.barkMuzzle>.8,'barking must pulse the muzzle');
  if(process.env.CAPTURE_FRAMES==='1')for(const c of report.clips){await page.evaluate(({name,duration})=>window.samplePose(name,duration*.5),c);await page.screenshot({path:path.join(dir,`motion-${c.name}.png`)});}
  await page.evaluate(()=>{window.samplePose('stand',0);window.setBlink(1)});
  if(process.env.CAPTURE_FRAMES==='1')await page.screenshot({path:path.join(dir,'motion-blink-closed.png')});
  report.blink=await page.evaluate(()=>{const lids=[];window.review.model.traverse(o=>{if(o.morphTargetDictionary?.Blink100!==undefined)lids.push(o.morphTargetInfluences[o.morphTargetDictionary.Blink100])});return lids});
  assert.deepEqual(report.blink,[1,1,1,1]);
  await page.evaluate(()=>window.setBlink(null));
  report.chew=await page.evaluate(()=>{const mesh=(()=>{let m;window.review.model.traverse(o=>{if(o.morphTargetDictionary?.Chew!==undefined)m=o});return m})();window.samplePose('eat',.5);const a=mesh.morphTargetInfluences[0];window.samplePose('eat',.6);return [a,mesh.morphTargetInfluences[0]]});
  assert.ok(Math.abs(report.chew[0]-report.chew[1])>.05,'eating must animate the muzzle');
  report.blinkWhileEating=await page.evaluate(()=>{window.setBlink(null);window.samplePose('eat',2.66);const a=[];window.review.model.traverse(o=>{if(o.morphTargetDictionary?.Blink100!==undefined)a.push(o.morphTargetInfluences[o.morphTargetDictionary.Blink100])});return a});
  assert.ok(report.blinkWhileEating.every(v=>v>.99),'blinking must work independently while eating');
  // Exercise the UI and switching mixer actions, rather than only static load.
  await page.selectOption('#action','eat');assert.equal(await page.inputValue('#action'),'eat');
  await page.selectOption('#action','walk');await page.click('#pause');
  const before=await page.evaluate(()=>window.review.mixer.time);await page.waitForTimeout(150);
  assert.ok(await page.evaluate(t=>window.review.mixer.time>t,before),'mixer must advance');
  if(process.env.CAPTURE_FRAMES==='1'){
   await page.evaluate(()=>{window.manualReview=true;for(const el of document.querySelectorAll('aside,nav,#status'))el.hidden=true});await page.waitForTimeout(100);
   for(const [side,label] of [[0,'front'],[1,'left'],[-1,'right']]){
    await page.evaluate(side=>{
     window.samplePose('sit',.75);const {model,camera,scene,renderer}=window.review;model.rotation.y=.82;model.updateMatrixWorld(true);
     const neck=model.getObjectByName('neck1'),q=neck.getWorldQuaternion(new THREE.Quaternion()),parent=neck.parent.getWorldQuaternion(new THREE.Quaternion());neck.quaternion.copy(parent.invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-.82).multiply(q)));model.updateMatrixWorld(true);
     if(!window.review.floor){const floor=new THREE.Mesh(new THREE.PlaneGeometry(8,8),new THREE.MeshLambertMaterial({color:0xd4cec6}));floor.rotation.x=-Math.PI/2;floor.position.y=model.position.y-.0001;scene.add(floor);const grid=new THREE.GridHelper(8,64);grid.position.y=floor.position.y;scene.add(grid);window.review.floor=floor}
     const h=model.getObjectByName('hips').getWorldPosition(new THREE.Vector3()),c=model.getObjectByName('chest').getWorldPosition(new THREE.Vector3()),x=(h.x+c.x)*.5,z=(h.z+c.z)*.5,s=model.scale.y,y=model.position.y;
     camera.position.set(x+(side?side*1.2*s:0),y+.065*s,z+(side?.08:1.2)*s);camera.lookAt(x,y+.23*s,z);renderer.render(scene,camera);
    },side);await page.screenshot({path:path.join(dir,`ground-${label}-sit.png`)});
   }
  }
  assert.deepEqual(errors,[]);report.browserErrors=errors;
  fs.writeFileSync(path.join(dir,'motion-check.json'),JSON.stringify(report,null,2)+'\n');
  if(process.env.MAKE_GIF==='1'){
   const {GIFEncoder,quantize,applyPalette}=require('gifenc'),{PNG}=require('pngjs');
   await page.setViewportSize({width:640,height:640});
   await page.evaluate(()=>{window.reviewPaused=true;document.querySelector('aside').hidden=true;document.querySelector('nav').hidden=true;document.querySelector('#status').hidden=true;window.setBlink(null)});
   const demos=process.env.GIF_ACTIONS?process.env.GIF_ACTIONS.split(',').map(name=>{
    const seconds=report.clips.find(c=>c.name===name)?.duration;
    if(!seconds)throw new Error(`Unknown GIF action ${name}`);
    return [name,seconds,Math.min(48,Math.ceil(seconds*12))];
   }):[['walk',2,24],['eat',4.1666665,50]];
   for(const [name,seconds,frames] of demos){
    const gif=GIFEncoder();
    for(let i=0;i<frames;i++){
     const encoded=await page.evaluate(({name,time})=>{window.samplePose(name,time);return window.review.renderer.domElement.toDataURL('image/png').split(',')[1]},{name,time:seconds*i/frames});
     const png=PNG.sync.read(Buffer.from(encoded,'base64')),palette=quantize(png.data,128);
     gif.writeFrame(applyPalette(png.data,palette),png.width,png.height,{palette,delay:Math.round(seconds*1000/frames),repeat:0});
    }
    gif.finish();fs.writeFileSync(path.join(dir,`motion-${name}.gif`),gif.bytes());
   }
  }
  console.log(JSON.stringify(report));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
