// Rig-stage review only; all captures/reports stay in the system temp directory.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const output='/tmp/onepark-mackerel';fs.mkdirSync(output,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:950,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/WebGL|Shader/.test(m.text()))errors.push(m.text())});
  await page.route('http://mackerel.local/**',route=>{
   const pathname=new URL(route.request().url()).pathname;if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}canvas{display:block}</style>'});
   const file=path.resolve('.'+pathname);if(!file.startsWith(process.cwd()+path.sep))return route.abort();return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.js')?'application/javascript':'model/gltf-binary'});
  });
  await page.goto('http://mackerel.local/');for(const name of ['three.min.js','GLTFLoader.js','meshopt_decoder.js'])await page.addScriptTag({path:'apps/client/park3d/'+name});
  const report=await page.evaluate(async()=>{
   const T=THREE,scene=new T.Scene();scene.background=new T.Color(0xe8e3dd);scene.add(new T.HemisphereLight(0xffffff,0x8e8073,.85));const sun=new T.DirectionalLight(0xfff4e7,.9);sun.position.set(-3,5,4);scene.add(sun);
   const fill=new T.DirectionalLight(0xe5efff,.25);fill.position.set(4,2,-3);scene.add(fill);
   const floor=new T.Mesh(new T.PlaneGeometry(5,5),new T.MeshLambertMaterial({color:0xd0cbc3}));floor.rotation.x=-Math.PI/2;floor.position.y=-.001;scene.add(floor);scene.add(new T.GridHelper(5,50));
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(950,850);renderer.outputEncoding=T.sRGBEncoding;document.body.appendChild(renderer.domElement);
   const camera=new T.PerspectiveCamera(32,950/850,.01,30);camera.position.set(1,.72,1.9);camera.lookAt(0,.30,0);
   const gltf=await new T.GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/assets/models/cat-mackerel-tabby-rigged-v1.glb'),model=gltf.scene;scene.add(model);
   const mixer=new T.AnimationMixer(model),skeleton=new T.SkeletonHelper(model);skeleton.material.depthTest=false;skeleton.visible=false;scene.add(skeleton);let active;
   function sample(name,t,draw=false){
    if(active)active.stop();active=mixer.clipAction(gltf.animations.find(c=>c.name===name)).reset().play();mixer.setTime(t);model.updateMatrixWorld(true);
    const box=new T.Box3(),v=new T.Vector3();let count=0;
    model.traverse(o=>{if(!o.isMesh)return;const P=o.geometry.attributes.position;for(let i=0;i<P.count;i++){v.fromBufferAttribute(P,i);if(o.isSkinnedMesh)o.boneTransform(i,v);o.localToWorld(v);if(![v.x,v.y,v.z].every(Number.isFinite))throw Error('Invalid skinned vertex');box.expandByPoint(v);count++}});
    const joints={};model.traverse(o=>{if(o.isBone)joints[o.name]=o.getWorldPosition(new T.Vector3()).toArray()});
    if(draw){skeleton.update();renderer.render(scene,camera)}return {min:box.min.toArray(),size:box.getSize(new T.Vector3()).toArray(),count,joints};
   }
   const clips=gltf.animations.map(c=>({name:c.name,duration:c.duration,samples:[0,.25,.5,.75,.999].map(k=>sample(c.name,c.duration*k))}));
   window.mackerel={sample,model,camera,renderer,scene,skeleton,clips};return {clips,joints:Object.keys(clips[0].samples[0].joints).length};
  });
  fs.writeFileSync(path.join(output,'rig-review-samples.json'),JSON.stringify(report,null,2));
  assert.equal(report.joints,55);for(const name of ['stand','walk','run'])assert.ok(report.clips.some(c=>c.name===name));
  for(const c of report.clips)for(const s of c.samples){assert.ok(s.min[1]>-.005,`${c.name}: ground penetration`);assert.ok(s.size[1]>.5&&s.size[1]<.8,`${c.name}: incorrect size`)}
  const walk=report.clips.find(c=>c.name==='walk');for(const s of walk.samples){assert.ok(Math.abs(s.min[1])<.006,'walk must meet ground')}
  const foot=walk.samples.map(s=>s.joints.frontToeL||s.joints.frontFootL);assert.ok(foot.some(p=>Math.hypot(...p.map((v,i)=>v-foot[0][i]))>.02),'walking must move a foreleg');
  for(const [name,x,z,label] of [['stand',0,2.05,'front'],['stand',2.05,.1,'side'],['walk',.9,1.9,'walking'],['run',.9,1.9,'running']]){await page.evaluate(({name,x,z})=>{mackerel.camera.position.set(x,.7,z);mackerel.camera.lookAt(0,.30,0);mackerel.sample(name,.2,true)},{name,x,z});await page.screenshot({path:path.join(output,label+'.png')})}
  await page.evaluate(()=>{mackerel.skeleton.visible=true;mackerel.sample('stand',0,true)});await page.screenshot({path:path.join(output,'skeleton.png')});
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'rig-review.json'),JSON.stringify({...report,errors},null,2));console.log(JSON.stringify({joints:report.joints,clips:report.clips.map(c=>c.name),errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
