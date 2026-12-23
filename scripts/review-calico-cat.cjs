// Model review: temporary output only. Set CHROMIUM_EXECUTABLE if necessary.
// 삼색이 리그는 몸 가운데가 원점이라 bind 바닥이 y=-0.318 이다 (발바닥 정점은 그 위 1mm 에 눌러 둔다).
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const repo=process.cwd(),output=process.env.CAT_REVIEW_DIR||path.join(os.tmpdir(),'onepark-calico-cat');
 fs.mkdirSync(output,{recursive:true});
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:850,height:850},deviceScaleFactor:1}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://calico-review.local/**',route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}canvas{display:block}</style>'});
   const file=path.resolve(repo,'.'+pathname);if(!file.startsWith(repo+path.sep))return route.abort();
   return route.fulfill({contentType:file.endsWith('.js')?'application/javascript':'model/gltf-binary',body:fs.readFileSync(file)});
  });
  await page.goto('http://calico-review.local/');
  for(const file of ['three.min.js','GLTFLoader.js','meshopt_decoder.js'])await page.addScriptTag({path:path.resolve('apps/client/park3d',file)});
  await page.evaluate(async()=>{
   const T=THREE,scene=new T.Scene();scene.background=new T.Color(0xe4e0da);
   const floor=new T.Mesh(new T.PlaneGeometry(4,4),new T.MeshLambertMaterial({color:0xc9c5bf}));floor.rotation.x=-Math.PI/2;floor.position.y=-.001;scene.add(floor);const grid=new T.GridHelper(4,40,0xa09c96,0xb9b5af);scene.add(grid);
   scene.add(new T.HemisphereLight(0xffffff,0x8e8073,.8));const sun=new T.DirectionalLight(0xfff4e7,.9);sun.position.set(-3,5,4);scene.add(sun);
   const fill=new T.DirectionalLight(0xe5efff,.25);fill.position.set(4,2,-3);scene.add(fill);
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(850,850);renderer.outputEncoding=T.sRGBEncoding;document.body.appendChild(renderer.domElement);
   const camera=new T.PerspectiveCamera(32,1,.01,50);camera.position.set(.9,.85,2.3);camera.lookAt(0,.32,0);
   const g=await new T.GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/models/cat-calico.glb');
   const model=g.scene;scene.add(model);const mixer=new T.AnimationMixer(model),blink=mixer.clipAction(g.animations.find(c=>c.name==='blink'));blink.play();let active;
   function sample(name,t,closed=null,draw=true){
    if(active)active.stop();blink.stop();blink.reset().play();const clip=g.animations.find(c=>c.name===name);active=mixer.clipAction(clip).reset().play();blink.enabled=name!=='sleep'&&closed===null;mixer.setTime(t);
    if(closed!==null)model.traverse(o=>{if(!o.morphTargetDictionary)return;for(const [key,index] of Object.entries(o.morphTargetDictionary))if(key.startsWith('Blink'))o.morphTargetInfluences[index]=key==='Blink100'?closed:0});
    model.updateMatrixWorld(true);if(draw)renderer.render(scene,camera);
    const box=new T.Box3(),v=new T.Vector3();let mouth=0,tongue=0;const pads=Object.fromEntries(['rearL','rearR'].map(k=>[k,{count:0,low:Infinity,high:-Infinity,minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity}]));const lids=[],paws=Object.fromEntries(['frontL','frontR','rearL','rearR'].map(k=>[k,{low:Infinity,high:-Infinity}]));
    model.traverse(o=>{if(!o.isSkinnedMesh)return;const pos=o.geometry.attributes.position;
     if(o.morphTargetDictionary?.Mouth!==undefined)mouth=Math.max(mouth,o.morphTargetInfluences[o.morphTargetDictionary.Mouth]);
     if(o.morphTargetDictionary?.Tongue!==undefined)tongue=Math.max(tongue,o.morphTargetInfluences[o.morphTargetDictionary.Tongue]);
     if(o.morphTargetDictionary?.Blink100!==undefined)lids.push(o.morphTargetInfluences[o.morphTargetDictionary.Blink100]);
     for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i);const targets=o.geometry.morphAttributes.position||[];for(let j=0;j<targets.length;j++)if(o.morphTargetInfluences[j])v.addScaledVector(new T.Vector3().fromBufferAttribute(targets[j],i),o.morphTargetInfluences[j]);o.boneTransform(i,v);o.localToWorld(v);box.expandByPoint(v);
      if(o.material.name==='Calico fur'){
       const js=o.geometry.attributes.skinIndex,ws=o.geometry.attributes.skinWeight;let slot=0;for(let k=1;k<4;k++)if(ws[['getX','getY','getZ','getW'][k]](i)>ws[['getX','getY','getZ','getW'][slot]](i))slot=k;
       const bn=o.skeleton.bones[js[['getX','getY','getZ','getW'][slot]](i)]?.name;
       if(pos.getY(i)<=-.318+.00101&&/^rearLeg[LR]_04$/.test(bn)){
        const p=pads['rear'+bn.slice(7,8)];p.count++;p.low=Math.min(p.low,v.y);p.high=Math.max(p.high,v.y);p.minX=Math.min(p.minX,v.x);p.maxX=Math.max(p.maxX,v.x);p.minZ=Math.min(p.minZ,v.z);p.maxZ=Math.max(p.maxZ,v.z);
       }
       for(const side of ['L','R'])for(const kind of ['front','rear']){
        const names=kind==='front'?['frontHorselink'+side,'frontFoot'+side,'frontToe'+side]:['rearLeg'+side+'_04','rearFoot'+side,'rearToe'+side];
        if(names.includes(bn)){const p=paws[kind+side];p.low=Math.min(p.low,v.y);p.high=Math.max(p.high,v.y)}
       }
      }}
    });
    const head=model.getObjectByName('CatHead'),q=head.getWorldQuaternion(new T.Quaternion()),forward=new T.Vector3(0,0,1).applyQuaternion(q);
    const landmarks={};for(const n of ['tail_01','tail1','tail2','tail3','tail4','tail_08','CatHead','hips','spine2','spine_03','chest','frontUprL','frontUprR',...['L','R'].flatMap(s=>['frontUpr','frontLwr','frontHorselink','frontFoot','frontToe','rearUpr','rearLwr','rearHorselink','rearLeg','rearFoot','rearToe'].map(n=>n==='rearLeg'?n+s+'_04':n+s))]){const o=model.getObjectByName(n);if(o)landmarks[n]=o.getWorldPosition(new T.Vector3()).toArray()}
    const angles={};for(const side of ['L','R']){const p=n=>new T.Vector3().fromArray(landmarks[n+side]);angles['knee'+side]=p('rearUpr').sub(p('rearLwr')).angleTo(p('rearHorselink').sub(p('rearLwr')));angles['wrist'+side]=p('frontHorselink').sub(p('frontLwr')).angleTo(p('frontToe').sub(p('frontHorselink')))}
    return {pads,paws,angles,low:box.min.y,height:box.max.y-box.min.y,size:box.getSize(new T.Vector3()).toArray(),forward:forward.toArray(),mouth,tongue,lids,landmarks};
   }
   window.review={setView(side){camera.position.set(...(side==='front'?[0,.7,2.3]:side?[side===-1?-2.2:2.2,.7,.15]:[.9,.85,2.3]));camera.lookAt(0,.32,0);renderer.render(scene,camera)},sample,clips:g.animations.map(c=>({name:c.name,duration:c.duration})),camera,renderer,scene,model,mixer};
  });
  const expected=JSON.parse(fs.readFileSync('packages/shared/src/animals.ts','utf8').match(/export const CAT_ACTIONS = (\[[^;]+?\]) as const/)[1]);
  const report=await page.evaluate(()=>review.clips.filter(c=>c.name!=='blink').map(c=>({...c,samples:[0,.25,.5,.75,.999].map(t=>review.sample(c.name,c.duration*t,null,false))})));
  for(const name of expected)assert.ok(report.some(c=>c.name===name),`missing ${name}`);
  for(const c of report)for(const s of c.samples){assert.ok(Number.isFinite(s.low)&&s.height>0,`${c.name}: invalid vertices`);assert.ok(s.low>-.015,`${c.name}: ground penetration ${s.low}`)}
  for(const c of report.filter(c=>['sit','meow','petted','loaf','sleep','groom'].includes(c.name)))for(const [i,s] of c.samples.entries()){
   // 식빵·잠은 배가 바닥에 닿고 발은 몸통 밑 털 속에 접혀 있어야 한다: 발은 바닥을 뚫지 않고 배 높이 근처에 머문다
   const lying=c.name==='loaf'||c.name==='sleep';
   for(const [key,paw] of Object.entries(s.paws))if(lying)assert.ok(paw.low>-.006&&paw.low<.05,`${c.name}/${i}: ${key} must tuck under the body ${paw.low}`);else if(!(c.name==='groom'&&key==='frontL'&&i>0&&i<4))assert.ok(Math.abs(paw.low)<.006,`${c.name}/${i}: ${key} floats ${paw.low}`);
   for(const side of ['L','R'])assert.ok(s.angles['knee'+side]<1.4,`${c.name}: rear knee must fold`);
   assert.ok(Math.abs(s.angles.kneeL-s.angles.kneeR)<.001,`${c.name}: rear knees must mirror`);
   for(const [side,pad] of Object.entries(lying?{}:s.pads)){
    // 새끼 고양이라 뒷발바닥 앞뒤 길이가 3.4cm 남짓이다
    assert.ok(pad.count>40&&pad.maxX-pad.minX>.03&&pad.maxZ-pad.minZ>.03,`${c.name}: ${side} needs a broad sole`);
    assert.ok(pad.high-pad.low<.0002&&Math.abs(pad.high)<.002,`${c.name}: ${side} sole must lie flat, ${pad.low}..${pad.high}`);
   }
   const lm=s.landmarks,rearX=(lm.rearUprL[0]+lm.rearUprR[0])*.5;
   assert.ok(Math.abs(lm.chest[0]-rearX)<.012,`${c.name}: torso sits sideways`);
   assert.ok(Math.abs(lm.rearUprL[2]-lm.rearUprR[2])<.001,`${c.name}: pelvis yaw`);
   assert.ok(Math.abs(lm.rearUprL[1]-lm.rearUprR[1])<.0015,`${c.name}: pelvis roll`);
   assert.ok(Math.abs(lm.frontUprL[2]-lm.frontUprR[2])<.001&&Math.abs(lm.frontUprL[1]-lm.frontUprR[1])<.001,`${c.name}: shoulders tilt`);

   for(const [a,b] of [['rearUpr','rearLwr'],['rearLwr','rearHorselink'],['rearHorselink','rearLeg']]){
    const key=(n,side)=>n==='rearLeg'?n+side+'_04':n+side;
    const l=s.landmarks[key(b,'L')].map((v,i)=>v-s.landmarks[key(a,'L')][i]);
    const r=s.landmarks[key(b,'R')].map((v,i)=>v-s.landmarks[key(a,'R')][i]);
    assert.ok(Math.hypot(l[0]+r[0],l[1]-r[1],l[2]-r[2])<.00001,`${c.name}: ${a}–${b} must mirror`);
   }
  }
  const sitting=report.find(c=>c.name==='sit'),tailStart=sitting.samples[0].landmarks.tail_08;
  assert.ok(sitting.samples.some(s=>Math.hypot(...s.landmarks.tail_08.map((v,i)=>v-tailStart[i]))>.025),'sitting cat tail must sway');
  const grooming=await page.evaluate(()=>Array.from({length:25},(_,i)=>review.sample('groom',.8+i*.08,null,false)));
  // 이 리그는 쉬는 자세부터 발끝 뼈가 손목 앞쪽으로 꺾여 있어, 발바닥이 입을 향해도 손목-발끝 각도가 1.2 남짓으로 잰다
  for(const s of grooming){assert.ok(s.angles.wristL<1.35,'groom: wrist curls while licking');for(const key of ['frontR','rearL','rearR'])assert.ok(Math.abs(s.paws[key].low)<.006,`groom: ${key} floats`)}
  const sleep=report.find(c=>c.name==='sleep');assert.ok(sleep.samples.every(s=>s.lids.every(v=>v>.99)),'sleep eyes must stay closed');
  const open=await page.evaluate(()=>review.sample('stand',0)),closed=await page.evaluate(()=>review.sample('stand',0,1));assert.ok(closed.lids.every(v=>v>.99));
  if(process.env.CAPTURE_FRAMES==='1'){
   for(const c of report){await page.evaluate(c=>review.sample(c.name,c.duration*.5),c);await page.screenshot({path:path.join(output,`pose-${c.name}.png`)})}
   for(const name of ['sit','loaf','sleep','groom','petted']){await page.evaluate(name=>{review.setView(true);const c=review.clips.find(c=>c.name===name);review.sample(name,c.duration*.4)},name);await page.screenshot({path:path.join(output,`side-${name}.png`)});}
   for(const name of ['loaf','sit'])for(const [x,z,label] of [[0,1.65,'front'],[1.65,.08,'left'],[-1.65,.08,'right']]){await page.evaluate(({name,x,z})=>{review.camera.position.set(x,.065,z);review.camera.lookAt(0,.19,0);review.sample(name,0)},{name,x,z});await page.screenshot({path:path.join(output,`ground-${label}-${name}.png`)});}
   for(const time of [1.5,3,4.5]){await page.evaluate(time=>{review.camera.position.set(0,.065,1.65);review.camera.lookAt(0,.19,0);review.sample('loaf',time)},time);await page.screenshot({path:path.join(output,`ground-front-loaf-${time}.png`)});}
   for(const name of ['sit','loaf'])for(const [view,label] of [[-1,'right'],['front','front']]){await page.evaluate(({name,view})=>{review.setView(view);review.sample(name,0)},{name,view});await page.screenshot({path:path.join(output,`${label}-${name}.png`)})}
   await page.evaluate(()=>{review.setView(false);review.sample('stand',0,1)});await page.screenshot({path:path.join(output,'eyes-closed.png')});
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'model-check.json'),JSON.stringify({report,open,closed,errors},null,2));
  console.log(JSON.stringify({clips:report.length,stand:open,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
