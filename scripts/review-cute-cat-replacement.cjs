// Actual app/loader/dex integration review. Use an isolated dev server + database.
// PARK_CAT_TEST_URL=http://127.0.0.1:5187 CHROMIUM_EXECUTABLE=... node scripts/review-cute-cat-replacement.cjs
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const url=process.env.PARK_CAT_TEST_URL;
if(!url)throw Error('Set PARK_CAT_TEST_URL to an isolated development server');
const out=process.env.PARK_CAT_REVIEW_DIR||'/tmp/onepark-cat-replacement-review';fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 const errors=[],failures=[],models=[];
 try{
  const page=await browser.newPage({viewport:{width:1100,height:850},deviceScaleFactor:1});
  page.on('pageerror',e=>{errors.push(e.message);console.log('Page error:',e.message)});
  page.on('response',r=>{if(/\/models\/.*\.glb/.test(r.url())){models.push(r.url());if(r.status()>=400)failures.push(r.url())}});
  page.on('console',m=>{if(m.type()==='error'&&/THREE.WebGLProgram/.test(m.text()))errors.push(m.text())});
  await page.route('**/src/sd/main.js*',async route=>{
   const response=await route.fetch();let code=await response.text();
   if(!code.includes('if (import.meta.env.DEV) window.__park ='))throw Error('Missing development test hook');
   code=code.replaceAll('requestAnimationFrame(frame);','void 0;').replace('if (import.meta.env.DEV) window.__park =',`window.__catReplacement={DEX,dex,dexPicture,dexBreed,openDex,buildCat,poseCat}; window.__catStep=()=>update(.05,performance.now()/1000,performance.now()); if (import.meta.env.DEV) window.__park =`);
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.addInitScript(()=>{localStorage.setItem('parkSdHelp','1');localStorage.setItem('parkSideCollapsed','true')});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__catReplacement&&window.__park,null,{timeout:180000});
  console.log('App loaded');
  await page.evaluate(async()=>{await __park.enterPark();window.__catTimer=setInterval(__catStep,50)});
  await page.waitForFunction(()=>__park.net.status==='online'&&__park.animals.size>=15,null,{timeout:30000});
  const report=await page.evaluate(()=>{
   const T=THREE,test=__catReplacement,expected={'cat-tuxedo':'tuxedo','cat-cream':'cocoa-bicolor','cat-silver':'silver-shaded'},results=[];
   for(const [id,coat] of Object.entries(expected)){
    const item=test.DEX.find(a=>a.id===id),animal=__park.animals.get(id);if(!item||!animal)throw Error('Missing existing animal ID '+id);
    if(item.coat!==coat||animal.model.root.userData.coat!==coat)throw Error('Wrong replacement for '+id);
    const m=animal.model;if(!m.gltf)throw Error('Procedural replacement used for '+id);
    if(m.clips.join(',')!=='stand,walk,run')throw Error('Wrong clips for '+id);
    for(const action of ['stand','walk','run','sit','sleep','groom','petted','slowBlink','knead','hissWalk']){
     for(let f=0;f<30;f++)m.update(action,1/60);m.root.updateMatrixWorld(true);
     m.asset.traverse(o=>{if(!o.matrixWorld.elements.every(Number.isFinite))throw Error(id+': invalid transform '+action)});
    }
    const clone=test.buildCat(coat);let originalSkin,cloneSkin;
    m.asset.traverse(o=>{if(o.isSkinnedMesh)originalSkin=o});clone.asset.traverse(o=>{if(o.isSkinnedMesh)cloneSkin=o});
    if(!cloneSkin||originalSkin.skeleton===cloneSkin.skeleton||originalSkin.skeleton.bones[0]===cloneSkin.skeleton.bones[0])throw Error('Shared skeleton between instances');
    clone.dispose();
    const picture=test.dexPicture(item);if(!picture.startsWith('data:image/png;base64,'))throw Error('Missing dex image for '+id);
    test.dex.met.add(id);
    results.push({id,coat,name:item.name,breed:test.dexBreed(item),clips:m.clips,picture});
   }
   if(test.DEX.some(a=>['silver-longhair','cream-longhair'].includes(a.coat)))throw Error('Old cat entries remain');
   test.openDex();
   return{results,count:test.DEX.length,catCount:test.DEX.filter(a=>a.kind==='cat').length};
  });
  for(const item of report.results){
   const nonempty=await page.evaluate(async data=>{const image=new Image();image.src=data;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=160;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,160,160).data;let visible=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>0)visible++;return visible},item.picture);
   assert.ok(nonempty>1000,item.id+': empty thumbnail');
   fs.writeFileSync(path.join(out,item.id+'.png'),Buffer.from(item.picture.split(',')[1],'base64'));delete item.picture;item.visiblePixels=nonempty;
  }
  assert.equal(report.catCount,10);assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  assert.ok(models.some(m=>m.includes('/cat-tuxedo.glb')));assert.ok(models.some(m=>m.includes('/cat-cocoa-bicolor.glb')));assert.ok(models.some(m=>m.includes('/cat-silver-shaded.glb')));
  assert.ok(!models.some(m=>/longhair-cat-(cream|silver)\.glb/.test(m)));
  await page.locator('#dex').screenshot({path:path.join(out,'dex-desktop.png')});
  await page.setViewportSize({width:390,height:844});await page.locator('#dex').screenshot({path:path.join(out,'dex-mobile.png')});
  report.errors=errors;report.failures=failures;report.models=models;
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
  await page.evaluate(()=>{clearInterval(window.__catTimer);return __park.net.room?.leave()});
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
