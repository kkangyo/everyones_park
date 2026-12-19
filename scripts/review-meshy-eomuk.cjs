// Run against the dev client. External Playwright may be supplied with NODE_PATH.
const {chromium}=require('playwright');
const {writeFileSync}=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1060,height:1110}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='warning'&&m.text().includes('간식 GLB')||m.type()==='error'&&m.text().includes('Shader Error'))errors.push(m.text())});
  await page.route('**/src/sd/main.js*',async route=>{
   let code=await(await route.fetch()).text();
   code=code.replaceAll('requestAnimationFrame(frame);','/* paused */').replace('window.__park =','window.__eomukReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.goto(process.env.PARK_REVIEW_URL||'http://localhost:3100/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__eomukReview,null,{timeout:90000});
  const report=await page.evaluate(()=>{
   const T=window.THREE,{buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}=window.__eomukReview;
   const first=buildFood('eomuk',0),stick=first.getObjectByName('eomuk-skewer'),steps=[];
   if(!stick)throw Error('Meshy skewer missing');
   for(let k=0;k<18;k++){
    const stage=Math.floor(k/6),sub=k%6,g=buildFood('eomuk',stage,sub),again=buildFood('eomuk',stage,sub);
    if(g.userData.source!=='meshy'||g.userData.step!==k)throw Error('Procedural eomuk fallback');
    if(!g.children[0].material.map||g.children[0].geometry!==again.children[0].geometry)throw Error('Meshy texture/cache');
    const wood=g.getObjectByName('eomuk-skewer');
    if(!wood||wood.geometry!==stick.geometry)throw Error('Skewer was eaten');
    if(Math.abs(new T.Box3().setFromObject(wood).getSize(new T.Vector3()).y-.37)>.0001)throw Error('Skewer dimensions');
    g.traverse(o=>{if(o.isMesh&&!Array.from(o.geometry.attributes.position.array).every(Number.isFinite))throw Error('Invalid eomuk geometry')});
    if(k){
     const cap=g.getObjectByName('eomuk-cut-surface');
     if(!cap?.userData.contours||cap.userData.openContours||cap.material.transparent)throw Error('Hollow fish cake '+k);
     const p=cap.geometry.attributes.position;let area=0;
     const ray=new T.Raycaster(),stride=Math.max(1,Math.ceil(p.count/(3*32)))*3;
     g.updateMatrixWorld(true);
     for(let i=0;i<p.count;i+=3){
      const a=new T.Vector3().fromBufferAttribute(p,i),b=new T.Vector3().fromBufferAttribute(p,i+1),c=new T.Vector3().fromBufferAttribute(p,i+2);
      const triangle=Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;area+=triangle;
      if(i%stride||triangle<1e-10)continue;
      const center=a.add(b).add(c).multiplyScalar(1/3);ray.set(new T.Vector3(center.x,.5,center.z),new T.Vector3(0,-1,0));
      if(!ray.intersectObject(cap).length)throw Error('Open bite from above');
     }
     if(area<cap.userData.openingArea-1e-7||area>cap.userData.openingArea+1e-5)throw Error('Cut coverage');
    }
    steps.push({step:k,tip:g.userData.tip,triangles:g.children[0].geometry.attributes.position.count/3});
   }
   if(steps[17].tip>=steps[0].tip-.15||steps[17].triangles>=steps[0].triangles/2)throw Error('Food does not shrink');
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(340,340);renderer.setClearColor(0xe1d6c8);
   const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-1,2,2);scene.add(sun);
   const camera=new T.PerspectiveCamera(30,1,.01,30),panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:100000;background:#e1d6c8;padding:12px;display:grid;grid-template-columns:repeat(3,340px);gap:4px;align-content:start;color:#47321d;font:14px sans-serif';document.body.append(panel);
   function snap(label,obj,eye,target){scene.add(obj);camera.position.fromArray(eye);camera.lookAt(...target);renderer.render(scene,camera);const cell=document.createElement('div'),title=document.createElement('div'),img=new Image();title.textContent=label;img.src=renderer.domElement.toDataURL();cell.append(title,img);panel.append(cell);scene.remove(obj)}
   snap('Meshy eomuk / front',buildFood('eomuk',0),[.05,.34,.8],[0,.14,0]);
   snap('Rounded folds / three-quarter',buildFood('eomuk',0),[.46,.36,.62],[0,.14,0]);
   snap('Fold thickness / side',buildFood('eomuk',0),[.8,.34,.05],[0,.14,0]);
   snap('Eating / half remains',buildFood('eomuk',1,2),[.32,.32,.68],[0,.14,0]);
   snap('Last bite / bamboo retained',buildFood('eomuk',2,5),[.32,.32,.68],[0,.14,0]);
   snap('Closed fish-cake cut / above',buildFood('eomuk',1,2),[.04,.7,.3],[0,.12,0]);
   let cases=0;
   for(const kind of ['roller','curly','penguin','alpaca','sheep'])for(const side of ['left','right']){
    const model=buildPerson({...DEFAULT_LOOK,hair:kind}),h={item:MENU.get('eomuk'),side,stage:0};
    const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};
    for(let stage=0;stage<3;stage++){
     h.stage=stage;for(let i=0;i<60;i++)posePerson(c,1/60,0);
     if(model.food[side].anchor.children[0].userData.stage!==stage)throw Error('Hand food stage');
    }
    h.stage=0;for(let i=0;i<60;i++)posePerson(c,1/60,0);
    if(kind==='roller'&&side==='right')snap('Hold / Meshy eomuk',model.root,[1,1.5,2.8],[0,.92,.12]);
    if(kind==='penguin'&&side==='right')snap('Penguin / Meshy eomuk',model.root,[1,1.15,2.5],[0,.55,.12]);
    c.eating={h,t:0};let previous=0;
    for(let i=0;i<360;i++){
     c.eating.t=i/60;posePerson(c,1/60,i/60);const food=model.food[side].anchor.children[0];
     if(food.userData.step<previous)throw Error('Food regrows');previous=food.userData.step;
     if(!food.getObjectByName('eomuk-skewer'))throw Error('Skewer missing during eating');
     if(kind==='roller'&&side==='right'&&i===60)snap('Eat / Meshy eomuk',model.root,[1,1.5,2.8],[0,.92,.12]);
    }
    if(!previous)throw Error('No bites');
    c.hands=[];c.eating=null;posePerson(c,1/60,6);
    if(model.food[side].anchor.children.length)throw Error('Cleanup');cases++;
   }
   return {cases,steps};
  });
  assert.deepEqual(errors,[]);
  const folder='docs/food-remake/meshy-eomuk/';await page.screenshot({path:resolve(folder+'preview.png')});
  writeFileSync(resolve(folder+'check.json'),JSON.stringify({...report,errors},null,2)+'\n');console.log(JSON.stringify({cases:report.cases,stages:report.steps.length,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
