// Browser review + deformation samples of the actual final GLBs, with no network.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=process.cwd(),folder=path.resolve('docs/park-cats/basic-rigs-v1');
const cats=process.argv.slice(2).length?process.argv.slice(2):['tuxedo','cocoa','silver'];
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://cat-review.local/**',route=>{
   const target=path.resolve(folder,'.'+decodeURIComponent(new URL(route.request().url()).pathname));
   if(!target.startsWith(folder+path.sep)||!fs.existsSync(target))return route.abort();
   const ext=path.extname(target);return route.fulfill({body:fs.readFileSync(target),contentType:ext==='.html'?'text/html':ext==='.js'?'application/javascript':ext==='.png'?'image/png':'model/gltf-binary'});
  });
  for(const cat of cats){
   await page.goto('http://cat-review.local/viewer.html?cat='+cat);
   await page.waitForFunction(()=>window.ready||window.loadError,{timeout:90000});
   const failure=await page.evaluate(()=>window.loadError);if(failure)throw Error(failure);
   await page.evaluate(()=>review.setPaused(true));
   const report=await page.evaluate(()=>({clips:review.gltf.animations.map(c=>({name:c.name,duration:c.duration,samples:Array.from({length:17},(_,i)=>review.sample(c.name,c.duration*(i/16)*.99999))})),bones:[] }));
   assert.deepEqual(report.clips.map(c=>c.name),['stand','walk','run']);
   let joints=0;
   for(const clip of report.clips){
    for(const s of clip.samples){
     assert.equal(s.invalid,0,cat+'/'+clip.name+': invalid deformed vertex');
     assert.ok(s.min[1]>-.004,cat+'/'+clip.name+': ground penetration '+s.min[1]);
     assert.ok(s.size[1]>.4&&s.size[1]<.9,cat+'/'+clip.name+': bad overall scale '+s.size[1]);
     if(clip.name!=='run')assert.ok(Math.abs(s.min[1])<.005,cat+'/'+clip.name+': missing contact '+s.min[1]);
     joints=Object.keys(s.joints).length;assert.ok(joints>=45,cat+': missing quadruped skeleton');
     for(const p of Object.values(s.local))assert.ok(Math.abs(Math.hypot(...p.rotation)-1)<.001,'Invalid bone rotation');
    }
    if(clip.name!=='stand'){
     for(const prefix of ['frontFoot','rearFoot'])for(const side of ['L','R']){
      const name=prefix+side;const first=clip.samples[0].joints[name];assert.ok(first,cat+': missing '+name);
      assert.ok(clip.samples.some(s=>Math.hypot(...s.joints[name].map((v,k)=>v-first[k]))>.01),cat+'/'+clip.name+': unmoving leg '+name);
     }
    }
    const endpoint=await page.evaluate(({name,duration})=>({start:review.sample(name,0),end:review.sample(name,duration-1e-6)}),clip);
    const loopError=Math.max(...Object.keys(endpoint.start.joints).map(j=>Math.hypot(...endpoint.start.joints[j].map((v,k)=>v-endpoint.end.joints[j][k]))));
    assert.ok(loopError<.001,cat+'/'+clip.name+': loop seam '+loopError);clip.loopEndpointMaxJointDistance=loopError;
   }
   await page.addStyleTag({content:'#controls,#status{display:none}'});
   const out=path.join(folder,'previews',cat);fs.mkdirSync(out,{recursive:true});
   for(const view of ['front','quarter','side','back']){await page.evaluate(view=>{review.sample('stand',0);review.cameraView(view)},view);await page.screenshot({path:path.join(out,view+'.png')})}
   await page.evaluate(()=>{review.cameraView('quarter');review.setClay(true);review.sample('stand',0)});await page.screenshot({path:path.join(out,'clay-quarter.png')});
   await page.evaluate(()=>{review.setClay(false);review.setBones(true);review.sample('stand',0)});await page.screenshot({path:path.join(out,'skeleton.png')});await page.evaluate(()=>review.setBones(false));
   for(const clip of report.clips.filter(c=>c.name!=='stand')){
    for(const f of [.15,.4,.7]){await page.evaluate(({name,t})=>review.sample(name,t),{name:clip.name,t:clip.duration*f});await page.screenshot({path:path.join(out,clip.name+'-'+Math.round(f*100)+'.png')})}
   }
   assert.deepEqual(errors,[]);report.joints=joints;report.errors=errors.slice();
   fs.writeFileSync(path.join(folder,cat+'-review.json'),JSON.stringify(report,null,2)+'\n');
   console.log(JSON.stringify({cat,joints,clips:report.clips.map(c=>({name:c.name,duration:c.duration,loopError:c.loopEndpointMaxJointDistance})),errors}));
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
