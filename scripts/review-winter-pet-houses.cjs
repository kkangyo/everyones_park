// Render actual GLB geometry with the same Three.js/GLTFLoader as the park.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const assert = require('node:assert/strict');
const base = 'output/meshy-pet-houses-winter-models-v1';
const original = process.argv.includes('--original');
const names = ['01-woodland-cabin','02-mushroom-house','03-pebble-house','04-camper-house','05-log-house','06-leaf-house'];
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport:{width:1536,height:1100}}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://pet-houses.local/**', route=>{
      const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
      if(pathname==='/') return route.fulfill({contentType:'text/html',body:'<style>body{margin:0;background:#e7eef2}canvas{display:block}#labels{position:absolute;inset:0;pointer-events:none;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);font:20px system-ui;color:#304354}#labels span{padding:18px 24px}</style><div id="labels">'+names.map(n=>'<span>'+n.slice(3)+'</span>').join('')+'</div>'});
      const f=path.resolve('.'+pathname);
      if(!f.startsWith(process.cwd()+path.sep)||!fs.existsSync(f))return route.fulfill({status:404,body:'Missing asset'});
      return route.fulfill({contentType:f.endsWith('.glb')?'model/gltf-binary':f.endsWith('.png')?'image/png':'application/javascript',body:fs.readFileSync(f)});
    });
    await page.goto('http://pet-houses.local/');
    for(const f of ['three.min.js','GLTFLoader.js','SkeletonUtils.js','meshopt_decoder.js'])await page.addScriptTag({path:path.resolve('apps/client/park3d/'+f)});
    const stats=await page.evaluate(async({names,base,original})=>{
      const T=THREE,renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
      renderer.setSize(1536,1100);renderer.outputEncoding=T.sRGBEncoding;renderer.setScissorTest(true);document.body.appendChild(renderer.domElement);
      const loader=new T.GLTFLoader();loader.setMeshoptDecoder(window.MeshoptDecoder);
      const items=[],stats=[];
      for(const name of names){
        const url=original?`/${base}/${name}/meshy-original.glb`:`/assets/models/pet-house-winter-${name.slice(3)}.glb`;
        const gltf=await loader.loadAsync(url),scene=new T.Scene();scene.background=new T.Color(0xe7eef2);
        scene.add(new T.HemisphereLight(0xffffff,0xb0a5a0,1.05));const light=new T.DirectionalLight(0xfff3e2,1.5);light.position.set(-3,7,5);scene.add(light);
        scene.add(gltf.scene);const box=new T.Box3().setFromObject(gltf.scene),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
        const camera=new T.PerspectiveCamera(33,512/550,.01,100);
        items.push({scene,center,size,camera});let triangles=0;gltf.scene.traverse(o=>{if(o.isMesh)triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3});
        stats.push({name,triangles,bounds:{min:box.min.toArray(),max:box.max.toArray()},clips:gltf.animations.map(a=>a.name)});
      }
      window.drawHouses=(view='front')=>{
        items.forEach(({scene,center,size,camera},i)=>{
          const d=Math.max(size.x,size.y,size.z)*2.2,angle=view==='back'?Math.PI+.5:view==='side'?Math.PI/2:view==='straight'?0:.45;
          camera.position.set(center.x+Math.sin(angle)*d,center.y+size.y*.33,center.z+Math.cos(angle)*d);camera.lookAt(center);
          const x=(i%3)*512,y=(1-Math.floor(i/3))*550;renderer.setViewport(x,y,512,550);renderer.setScissor(x,y,512,550);renderer.render(scene,camera);
        });
      };window.drawHouses();return stats;
    },{names,base,original});
    for(const view of ['front','straight','back','side']){
      await page.evaluate(v=>window.drawHouses(v),view);
      await page.screenshot({path:`${base}/${original?'original':'optimized'}-${view}.png`});
    }
    assert.deepEqual(errors,[]);fs.writeFileSync(`${base}/${original?'original':'optimized'}-render-check.json`,JSON.stringify({errors,models:stats},null,2));
    console.log(JSON.stringify({stage:original?'original':'optimized',models:stats.map(s=>({name:s.name,triangles:s.triangles})),errors}));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
