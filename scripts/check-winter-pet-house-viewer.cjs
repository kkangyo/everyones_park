const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='output/meshy-pet-houses-winter-models-v1',bundle=path.resolve(base,'game-ready');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1536,height:1100}}),errors=[],requests=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('Page error:',e.message)});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error('Console:',m.text())}});
  await page.route('http://winter-houses.local/**',route=>{
   const url=new URL(route.request().url()),f=path.resolve(bundle,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
   if(!f.startsWith(bundle+path.sep)||!fs.existsSync(f)){requests.push(url.pathname);console.error('Missing:',url.pathname);return route.fulfill({status:404,body:'Missing asset'})}
   return route.fulfill({contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.json')?'application/json':f.endsWith('.png')?'image/png':f.endsWith('.ttf')?'font/ttf':'model/gltf-binary',body:fs.readFileSync(f)});
  });
  await page.goto('http://winter-houses.local/');
  await page.waitForFunction(()=>window.petHouseReview?.ready||document.querySelector('#error')?.textContent,null,{timeout:45000});
  assert.deepEqual(errors,[]);assert.equal(await page.locator('#error').textContent(),'');
  await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>{petHouseReview.pause();petHouseReview.setTime(1.2)});
  const poses=await page.evaluate(()=>{
   const T=THREE,results=[];
   for(const phase of [0,.4,.8,1.2,1.6,2,2.4,2.8,3.2]){
    petHouseReview.setTime(phase);
    for(const item of petHouseReview.items){item.scene.updateMatrixWorld(true);item.scene.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.update()});
     for(const pet of item.placedPets){
      const box=new T.Box3(),v=new T.Vector3();pet.root.traverse(o=>{if(!o.isMesh)return;const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);if(o.isSkinnedMesh)o.boneTransform(i,v);box.expandByPoint(v.applyMatrix4(o.matrixWorld))}});
      const expected=pet.profile.sleepBounds;
      for(const axis of [0,2])if(box.min.getComponent(axis)<expected.min[axis]-.012||box.max.getComponent(axis)>expected.max[axis]+.012)throw Error(`${item.model.id}/${pet.room}: sleep envelope exceeded`);
      if(box.max.y>expected.max[1]+.012)throw Error(`${item.model.id}/${pet.room}: sleep height exceeded`);
      if(phase===1.2)results.push({house:item.model.id,room:pet.room,animal:pet.profile.id,min:box.min.toArray(),max:box.max.toArray()});
     }
    }
   }
   petHouseReview.setTime(1.2);return results;
  });
  assert.equal(poses.length,7);await page.screenshot({path:`${base}/sleeping-preview.png`});
  await page.selectOption('#lod','far');await page.waitForFunction(()=>petHouseReview.items.every(i=>i.house===i.far));await page.evaluate(()=>petHouseReview.draw());
  await page.screenshot({path:`${base}/lod1-preview.png`});
  await page.selectOption('#lod','near');await page.waitForFunction(()=>petHouseReview.items.every(i=>i.house===i.near));
  await page.selectOption('#house','05-log-house');await page.click('#inside');await page.click('#markers');
  await page.screenshot({path:`${base}/log-house-interior.png`});
  await page.click('#inside');await page.click('#markers');
  for(const id of await page.locator('#house option').evaluateAll(options=>options.map(o=>o.value).filter(v=>v!=='all'))){
   await page.selectOption('#house',id);await page.evaluate(()=>petHouseReview.draw());
   await page.screenshot({path:`${base}/${id}/sleeping-preview.png`});
  }
  await page.setViewportSize({width:430,height:850});await page.selectOption('#house','03-pebble-house');await page.evaluate(()=>petHouseReview.draw());
  await page.screenshot({path:`${base}/mobile-preview.png`});
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  const result={models:6,rooms:7,sleepingPhaseSamples:9,posedAnimals:poses,nearAndLod1Loaded:true,markerAndInteriorControls:true,mobileViewport:true,errors,missingRequests:requests};
  fs.writeFileSync(`${base}/viewer-check.json`,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({models:6,rooms:7,animatedSamples:63,nearAndLod1Loaded:true,errors,missingRequests:requests}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
