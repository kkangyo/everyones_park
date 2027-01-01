// Measure deformed vertices, not rest-pose accessor bounds, for access validation.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.route('http://pet-house-measure.local/**',route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<html></html>'});
   const file=path.resolve('.'+url.pathname);return route.fulfill({body:fs.readFileSync(file)});
  });
  await page.goto('http://pet-house-measure.local/');
  for(const f of ['three.min.js','GLTFLoader.js','meshopt_decoder.js'])await page.addScriptTag({path:path.resolve('apps/client/park3d/'+f)});
  const result=await page.evaluate(async()=>{
   const T=THREE,loader=new T.GLTFLoader();loader.setMeshoptDecoder(window.MeshoptDecoder);const profiles=[];
   for(const [id,asset,scale,species]of [['cat','cat-mackerel-tabby',1.1,'cat'],['small-dog','dog-shiba',1.25,'small-dog'],['dog','dog-retriever',1.25,'dog']]){
    const gltf=await loader.loadAsync(`/assets/models/${asset}.glb`),mixer=new T.AnimationMixer(gltf.scene),poses={};gltf.scene.scale.setScalar(scale);
    for(const name of ['stand','walk','loaf','curl','sleep']){
     const clip=gltf.animations.find(a=>a.name===name);if(!clip)continue;mixer.stopAllAction();mixer.clipAction(clip).reset().play();
     const box=new T.Box3(),v=new T.Vector3();
     for(const f of [0,.25,.5,.75]){
      mixer.setTime(clip.duration*f);gltf.scene.updateMatrixWorld(true);gltf.scene.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.update()});
      gltf.scene.traverse(o=>{if(!o.isMesh)return;const p=o.geometry.attributes.position;
       for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);if(o.isSkinnedMesh)o.boneTransform(i,v);v.applyMatrix4(o.matrixWorld);box.expandByPoint(v)}
      });
     }
     poses[name]={min:box.min.toArray(),max:box.max.toArray(),size:box.getSize(new T.Vector3()).toArray()};
    }
    profiles.push({id,asset:`/models/${asset}.glb`,scale,species,poses});
   }
   return {method:'Four sampled phases of actual skinned vertices in each animation; model scale matches park.',profiles};
  });
  fs.writeFileSync('output/meshy-pet-houses-winter-models-v1/animal-envelopes.json',JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
