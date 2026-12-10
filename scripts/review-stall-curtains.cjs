// NODE_PATH=<Playwright modules> node scripts/review-stall-curtains.cjs
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});try{
 const page=await browser.newPage({viewport:{width:1200,height:800}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://stall.local/**',r=>{const file=path.resolve('assets','.'+new URL(r.request().url()).pathname);if(fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({body:fs.readFileSync(file)});return r.fulfill({contentType:'text/html',body:'<body style="margin:0">'});});
 await page.goto('http://stall.local/');
 for(const name of ['three.min','GLTFLoader','meshopt_decoder','trees','lamps','ground','winter-shops','world'])await page.addScriptTag({path:path.resolve('apps/client/park3d/'+name+'.js')});
 const result=await page.evaluate(async map=>{
  const T=THREE,renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(1200,800);renderer.outputEncoding=T.sRGBEncoding;document.body.append(renderer.domElement);
  const defs=new Map(map.layers.find(l=>l.name==='trucks').objects.map(o=>[o.name,{name:{ko:o.name}}]));
  const world=ParkWorld.create(T,map,defs,renderer);await world.modelsReady;
  const truck=world.trucks.find(t=>t.id==='eomuk');if(truck.group.userData.modelStatus!=='ready')throw Error('Stall model failed');
  const g=truck.group,curtains=g.getObjectByName('stall-vinyl-curtains');if(!curtains)throw Error('Missing curtains');
  const panels=curtains.children.filter(o=>/^vinyl-(rear|side)-/.test(o.name));if(panels.length!==5)throw Error('Expected three rear panels and two side panels');
  let triangles=0;for(const m of curtains.children){if(m.castShadow)throw Error('Vinyl should not darken the interior');if(!m.geometry.attributes.position.array.every(Number.isFinite))throw Error('Invalid vertices');triangles+=m.geometry.index.count/3;}
  const rear=panels.filter(p=>p.name.includes('rear'));if(rear.some(p=>p.geometry.boundingSphere.center.z>=0))throw Error('Rear panel on wrong side');
  const before=new T.Box3().setFromObject(g.getObjectByName('winter-truck-eomuk-glb')).getSize(new T.Vector3());
  const scene=new T.Scene();scene.background=new T.Color(0x485365);scene.add(new T.HemisphereLight(0xdfe4ff,0x8a7fb0,.65));const sun=new T.DirectionalLight(0xfff0dc,.9);sun.position.set(-3,8,7);scene.add(sun);
  scene.add(g);g.position.set(0,0,0);g.rotation.y=0;
  const camera=new T.PerspectiveCamera(36,1.5,.1,100);camera.position.set(8,7,23);camera.lookAt(0,2.8,0);renderer.render(scene,camera);window.review={world,renderer,scene,camera};
  return {panels:panels.map(p=>p.name),opacity:panels[0].material.opacity,size:before.toArray(),triangles};
 },JSON.parse(fs.readFileSync('assets/maps/park.json','utf8')));
 fs.mkdirSync('docs/winter-shop-concepts/stall-vinyl',{recursive:true});
 await page.screenshot({path:'docs/winter-shop-concepts/stall-vinyl/front.png'});
 await page.evaluate(()=>{const r=review;r.camera.position.set(-12,7,-21);r.camera.lookAt(0,2.8,0);r.renderer.render(r.scene,r.camera)});
 await page.screenshot({path:'docs/winter-shop-concepts/stall-vinyl/back.png'});
 await page.evaluate(()=>review.world.dispose());assert.deepEqual(errors,[]);
 fs.writeFileSync('docs/winter-shop-concepts/stall-vinyl/review.json',JSON.stringify({...result,errors},null,2)+'\n');console.log({...result,errors});
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
