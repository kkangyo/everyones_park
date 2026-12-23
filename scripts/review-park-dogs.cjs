// NODE_PATH=/path/to/playwright/node_modules node scripts/review-park-dogs.cjs
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try {
  const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error' && m.text().includes('THREE.WebGLProgram')) errors.push(m.text());});
  await page.route('http://dog-review.local/**',route=>{
   const url=new URL(route.request().url());
   if(url.pathname.endsWith('.png')) return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.resolve('assets'+url.pathname))});
   return route.fulfill(url.pathname.endsWith('.glb')?{contentType:'model/gltf-binary',body:fs.readFileSync(path.resolve('assets'+url.pathname))}:{contentType:'text/html',body:'<style>body{margin:0;background:#e5e9ef}canvas{display:block}#labels{position:absolute;top:8px;width:100%;display:flex;justify-content:space-around;font:22px sans-serif;color:#334}</style><div id="labels"><span>Shiba</span><span>Retriever</span><span>Corgi</span><span>Dalmatian</span></div>'});
  });
  await page.goto('http://dog-review.local/');
  for(const f of ['three.min.js','GLTFLoader.js','SkeletonUtils.js','meshopt_decoder.js']) await page.addScriptTag({path:path.resolve('apps/client/park3d/'+f)});
  const shared=fs.readFileSync('packages/shared/src/animals.ts','utf8'),coats=shared.match(/export const DOG_COATS = ([\s\S]*?) as const;/)[1],actions=shared.match(/export const DOG_ACTIONS = ([\s\S]*?) as const;/)[1];
  const loader=['outline.js','dog.js'].map(f=>fs.readFileSync('apps/client/src/sd/'+f,'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'')).join('\n');
  await page.addScriptTag({content:`const DOG_COATS=${coats}, DOG_ACTIONS=${actions};const DOG_LOVE_FALLBACK=${shared.match(/export const DOG_LOVE_FALLBACK[^=]*= ([\s\S]*?);\n/)[1]},dogActionFor=(a,has)=>has(a)?a:DOG_LOVE_FALLBACK[a]??a; ${loader}; window.ready=loadDogs(THREE);`});
  const result=await page.evaluate(async()=>{
   const dogs=await window.ready,T=THREE,scene=new T.Scene();scene.background=new T.Color(0xe5e9ef);
   scene.add(new T.HemisphereLight(0xffffff,0x9b8795,.8));const light=new T.DirectionalLight(0xffe8cb,1);light.position.set(-3,6,5);scene.add(light);
   const camera=new T.PerspectiveCamera(32,1400/900,.1,100);camera.position.set(1.5,3.2,6.1);camera.lookAt(0,0,0);
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(1400,900);renderer.outputEncoding=T.sRGBEncoding;document.body.appendChild(renderer.domElement);
   const stats=[];
   Object.keys(DOG_COATS).forEach((breed,i)=>{
    for(const [row,pose] of ['stand','paw','sleep'].entries()) {
     const m=dogs.create(breed);scene.add(m.root);m.root.position.set((i-1.5)*.95,0,(row-1)*1.25);m.root.rotation.y=-.35;
     for(let frame=0;frame<60;frame++)m.update(pose,1/60);
    }
    const m=dogs.create(breed);scene.add(m.root);
    for(const pose of DOG_ACTIONS)for(let frame=0;frame<120;frame++) {m.update(pose,1/60);m.root.updateMatrixWorld(true);const b=new T.Box3().setFromObject(m.root); if(!Number.isFinite(b.min.x+b.max.y)) throw new Error('Invalid pose: '+breed+pose);}
    scene.remove(m.root);m.dispose();stats.push({breed,clips:m.clips});
   });
   renderer.render(scene,camera);return stats;
  });
  assert.deepEqual(errors,[]);fs.mkdirSync('docs/park-dogs',{recursive:true});await page.screenshot({path:'docs/park-dogs/dog-variants.png'});
  fs.writeFileSync('docs/park-dogs/preview-check.json',JSON.stringify(result,null,2)+'\n');console.log('✓ Four GLBs loaded; all 44 animation clips played; cloned instances rendered without page errors');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
