// Run against the dev client; NODE_PATH may point to an external Playwright install.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {writeFileSync,mkdirSync}=require('node:fs');
const foodId=process.env.PARK_REVIEW_FOOD||'bungeoppang-cream';
if(!['bungeoppang-cream','bungeoppang-red'].includes(foodId))throw Error('Unsupported review food');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1060,height:1110}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='warning'&&m.text().includes('간식 GLB')||m.type()==='error'&&m.text().includes('Shader Error'))errors.push(m.text())});
  await page.route('**/src/sd/main.js*',async route=>{
   let code=await(await route.fetch()).text();
   code=code.replaceAll('requestAnimationFrame(frame);','/* paused */').replace('window.__park =','window.__creamReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.goto(process.env.PARK_REVIEW_URL||'http://localhost:3100/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__creamReview,null,{timeout:90000});
  const report=await page.evaluate((id)=>{
   const T=window.THREE,{buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}=window.__creamReview;
   const steps=[], seals=[];
   for(let stage=0;stage<3;stage++)for(let sub=0;sub<6;sub++){
    const g=buildFood(id,stage,sub),again=buildFood(id,stage,sub);
    if(!g.userData.nativeFood||g.userData.step!==stage*6+sub)throw Error('Missing Meshy cream model');
    g.traverse(o=>{if(o.isMesh&&!Array.from(o.geometry.attributes.position.array).every(Number.isFinite))throw Error('Invalid vertices')});
    if(!g.children[0].material.map||g.children[0].geometry!==again.children[0].geometry)throw Error('Texture/cache');
    if(stage+sub>0){
     const inside=g.children[1];
     if(!inside||inside.material.roughness>(id==='bungeoppang-red'?.7:.5)||!inside.geometry.attributes.color)throw Error('Missing custard');
     const cap=g.getObjectByName(id==='bungeoppang-red'?'red-bean-cut-surface':'custard-cut-surface');
     if(!cap||!cap.userData.contours||cap.userData.openContours||cap.material.transparent||!cap.material.depthWrite)throw Error('Open custard cut '+JSON.stringify({stage,sub,cut:cap?.userData}));
     if(id==='bungeoppang-red'&&(!cap.userData.beanCount||cap.userData.maxRelief<.001))throw Error('Missing raised red beans');
     const p=cap.geometry.attributes.position;let area=0;
     const rayStride=Math.max(1,Math.ceil(p.count/(3*64)))*3;
     const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);g.updateMatrixWorld(true);
     for(let i=0;i<p.count;i+=3){
      const a=new T.Vector3().fromBufferAttribute(p,i),b=new T.Vector3().fromBufferAttribute(p,i+1),c=new T.Vector3().fromBufferAttribute(p,i+2);
      const triArea=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;area+=triArea;
      if(triArea<1e-10||i%rayStride!==0)continue;
      const center=a.add(b).add(c).multiplyScalar(1/3);ray.set(new T.Vector3(center.x,.5,center.z),down);
      if(!ray.intersectObject(cap).length)throw Error('See-through custard from above');
     }
     // Allow only microscopic overlaps at the imported mesh's grooves.
     if(area<cap.userData.openingArea-1e-7||area>cap.userData.openingArea+1e-6)throw Error('Custard does not fill opening '+JSON.stringify({stage,sub,area,openingArea:cap.userData.openingArea,contours:cap.userData.contours}));
     seals.push({stage,sub,contours:cap.userData.contours,area,openingArea:cap.userData.openingArea,beans:cap.userData.beanCount,relief:cap.userData.maxRelief});
    }
    const bounds=new T.Box3().setFromObject(g),size=bounds.getSize(new T.Vector3());
    if(stage===0&&sub===0&&(Math.abs(size.y-.32)>.001||Math.min(size.x,size.z)<.015))throw Error('Bad fish dimensions');
    steps.push({stage,sub,tip:buildFood.tip(id,stage,sub),size:size.toArray()});
   }
   if(steps[17].tip>=steps[0].tip-.15)throw Error('Bread not eaten downwards');
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(340,340);renderer.setClearColor(0xe1d6c8);
   const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-1,2,2);scene.add(sun);
   const camera=new T.PerspectiveCamera(30,1,.01,30),panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:100000;background:#e1d6c8;padding:12px;display:grid;grid-template-columns:repeat(3,340px);gap:4px;align-content:start;color:#47321d;font:14px sans-serif';document.body.append(panel);
   function snap(label,obj,eye,target){label=label.replaceAll('Custard',id==='bungeoppang-red'?'Red bean':'Custard').replaceAll('custard',id==='bungeoppang-red'?'red bean':'custard');scene.add(obj);camera.position.fromArray(eye);camera.lookAt(...target);renderer.render(scene,camera);const cell=document.createElement('div'),title=document.createElement('div'),img=new Image();title.textContent=label;img.src=renderer.domElement.toDataURL();cell.append(title,img);panel.append(cell);scene.remove(obj)}
   snap('Custard / full',buildFood(id,0),[.18,.35,.7],[0,.10,0]);
   snap('Custard / first bites',buildFood(id,0,4),[.18,.35,.7],[0,.10,0]);
   snap('Custard / almost finished',buildFood(id,2,4),[.18,.35,.7],[0,.10,0]);
   snap('Top view / first bites',buildFood(id,0,4),[.04,.8,.12],[0,.10,0]);
   snap('Top view / half eaten',buildFood(id,1,2),[.04,.8,.12],[0,.10,0]);
   snap('Top view / last bites',buildFood(id,2,4),[.04,.8,.12],[0,.10,0]);
   let cases=0;
   for(const kind of ['roller','curly','penguin','alpaca','sheep'])for(const side of ['left','right']){
    const model=buildPerson({...DEFAULT_LOOK,hair:kind}),h={item:MENU.get(id),side,stage:0};
    const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};
    for(let stage=0;stage<3;stage++){
     h.stage=stage;for(let i=0;i<60;i++)posePerson(c,1/60,0);
     if(model.food[side].anchor.children[0].userData.step!==stage*6)throw Error('Hand stage');
    }
    h.stage=0;for(let i=0;i<60;i++)posePerson(c,1/60,0);
    if(kind==='roller'&&side==='right')snap('Hold / custard fish',model.root,[1,1.5,2.8],[0,.92,.12]);
    if(kind==='penguin'&&side==='right')snap('Penguin / custard fish',model.root,[1,1.15,2.5],[0,.55,.12]);
    c.eating={h,t:0};let firstStep=0,lastStep=0;
    for(let i=0;i<360;i++){c.eating.t=i/60;posePerson(c,1/60,i/60);const step=model.food[side].anchor.children[0].userData.step;if(step<lastStep)throw Error('Food regrew');lastStep=step;
     if(kind==='roller'&&side==='right'&&i===60)snap('Eat / custard fish',model.root,[1,1.5,2.8],[0,.92,.12]);
    }
    if(lastStep<=firstStep)throw Error('No bites');
    c.hands=[];c.eating=null;posePerson(c,1/60,6);
    if(model.food[side].anchor.children.length)throw Error('Cleanup');cases++;
   }
   return {cases,steps,seals};
  },foodId);
  assert.deepEqual(errors,[]);
  const folder='docs/food-remake/meshy-'+foodId+'/';
  mkdirSync(folder,{recursive:true});
  await page.screenshot({path:resolve(folder+'preview.png')});
  writeFileSync(resolve(folder+'check.json'),JSON.stringify({...report,errors},null,2)+'\n');console.log(JSON.stringify({cases:report.cases,stages:report.steps.length,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
