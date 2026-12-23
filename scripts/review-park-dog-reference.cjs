// Reference-aligned front/side/raised-paw views rendered from the actual GLBs.
// NODE_PATH=<playwright modules> LD_LIBRARY_PATH=<Chromium libraries> node scripts/review-park-dog-reference.cjs
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try {
  const page=await browser.newPage({viewport:{width:1448,height:1086}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error' && m.text().includes('THREE.WebGLProgram'))errors.push(m.text());});
  await page.route('http://dog-reference.local/**',route=>{
   const url=new URL(route.request().url());
   if(url.pathname.endsWith('.png')) return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.resolve('assets'+url.pathname))});
   return route.fulfill(url.pathname.endsWith('.glb')?{contentType:'model/gltf-binary',body:fs.readFileSync(path.resolve('assets'+url.pathname))}:{contentType:'text/html',body:'<style>body{margin:0;background:#e2dbd5}canvas{display:block}#labels{position:absolute;top:12px;width:100%;display:flex;justify-content:space-around;font:bold 27px Georgia;color:#68492f;letter-spacing:2px}#footer{position:absolute;bottom:8px;width:100%;text-align:center;font:14px sans-serif;color:#62574d}</style><div id="labels"><span>SHIBA</span><span>RETRIEVER</span><span>CORGI</span><span>DALMATIAN</span></div><div id="footer">ACTUAL GLB RENDER &middot; front / side / raised paw &middot; One Park</div>'});
  });
  await page.goto('http://dog-reference.local/');
  for(const file of ['three.min.js','GLTFLoader.js','SkeletonUtils.js','meshopt_decoder.js'])await page.addScriptTag({path:path.resolve('apps/client/park3d/'+file)});
  const shared=fs.readFileSync('packages/shared/src/animals.ts','utf8'),coats=shared.match(/export const DOG_COATS = ([\s\S]*?) as const;/)[1],actions=shared.match(/export const DOG_ACTIONS = ([\s\S]*?) as const;/)[1],loader=['outline.js','dog.js'].map(f=>fs.readFileSync('apps/client/src/sd/'+f,'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'')).join('\n');
  await page.addScriptTag({content:`const DOG_COATS=${coats}, DOG_ACTIONS=${actions};const DOG_LOVE_FALLBACK=${shared.match(/export const DOG_LOVE_FALLBACK[^=]*= ([\s\S]*?);\n/)[1]},dogActionFor=(a,has)=>has(a)?a:DOG_LOVE_FALLBACK[a]??a;${loader};window.ready=loadDogs(THREE);`});
  const result=await page.evaluate(async()=>{
   const pack=await window.ready,T=THREE,width=1448,height=1086;
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(width,height);renderer.outputEncoding=T.LinearEncoding;renderer.toneMapping=T.NoToneMapping;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;document.body.appendChild(renderer.domElement);renderer.setClearColor(0xe2dbd5);renderer.clear();renderer.setScissorTest(true);
   const report=[];
   for(const [col,breed] of Object.keys(DOG_COATS).entries()) {
    for(let row=0;row<3;row++) {
     const scene=new T.Scene();scene.background=new T.Color(0xe2dbd5);scene.add(new T.HemisphereLight(0xffffff,0x82756b,.55));const sun=new T.DirectionalLight(0xfff5e7,.85);sun.position.set(-2,4,4);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-1;sun.shadow.camera.right=1;sun.shadow.camera.top=1;sun.shadow.camera.bottom=-1;sun.shadow.bias=-.0003;scene.add(sun);
     const fill=new T.DirectionalLight(0xe7efff,.25);fill.position.set(3,2,-3);scene.add(fill);
     const floor=new T.Mesh(new T.PlaneGeometry(20,20),new T.ShadowMaterial({opacity:.13}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
     const m=pack.create(breed);scene.add(m.root);m.root.rotation.y=row===1?Math.PI/2:row===2?.35:0;
     const pose=row===2?'paw':'stand';for(let frame=0;frame<60;frame++)m.update(pose,1/60);
     const side=row===1, half=side?.56:.49;
     m.root.updateMatrixWorld(true);const viewBounds=new T.Box3().setFromObject(m.root),centerX=side?(viewBounds.min.x+viewBounds.max.x)/2:0;
     const camera=new T.OrthographicCamera(-half,half,half,-half,.05,20);camera.position.set(centerX,side?.48:.65,4);camera.lookAt(centerX,.40,0);camera.updateProjectionMatrix();
     renderer.setViewport(col*362,(2-row)*346,362,346);renderer.setScissor(col*362,(2-row)*346,362,346);renderer.render(scene,camera);
     m.root.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(m.root),size=bounds.getSize(new T.Vector3());let triangles=0; m.root.traverse(o=>{if(o.isMesh)triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;});
     report.push({breed,pose,view:row===1?'side':row===2?'three-quarter':'front',size:size.toArray(),minY:bounds.min.y,triangles,clips:m.clips});
    }
   }
   return report;
  });
  assert.deepEqual(errors,[]);fs.mkdirSync('docs/park-dogs',{recursive:true});await page.screenshot({path:'docs/park-dogs/puppy-glb-model-sheet-v2.png'});fs.writeFileSync('docs/park-dogs/reference-review-v2.json',JSON.stringify(result,null,2)+'\n');console.log('✓ Actual GLBs rendered in 12 reference-aligned views',result.map(r=>`${r.breed}/${r.view}: ${r.triangles} triangles`).join('\n'));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
