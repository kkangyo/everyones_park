// Review Meshy tteokbokki, sundae and both hotteok variants in the dev client.
const {chromium}=require('playwright');
const {resolve}=require('node:path');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.PARK_REVIEW_CHROMIUM,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1390}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&m.text().includes('Shader Error')||m.type()==='warning'&&m.text().includes('간식 GLB'))errors.push(m.text())});
  await page.route('**/src/sd/main.js*',async route=>{
   let code=await(await route.fetch()).text();code=code.replaceAll('requestAnimationFrame(frame);','/* review paused */').replace('window.__park =','window.__foodBatch={buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}; window.__park =');
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.goto(process.env.PARK_REVIEW_URL||'http://localhost:3100/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__foodBatch,null,{timeout:90000});
  const report=await page.evaluate(()=>{
   const T=THREE,{buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}=window.__foodBatch,ids=['tteokbokki','sundae','hotteok-honey','hotteok-seed'],steps=[],cases=[];
   const firstMesh=g=>{let found;g.traverse(o=>{if(o.isMesh&&!found)found=o});return found};
   for(const id of ids){
    let previous=Infinity;const initial=buildFood(id,0),tray=id==='tteokbokki'||id==='sundae',first=firstMesh(initial.children[0]);
    for(let k=0;k<18;k++){
     const g=buildFood(id,Math.floor(k/6),k%6),again=buildFood(id,Math.floor(k/6),k%6);
     if(!g.userData.nativeFood||g.userData.source!=='meshy')throw Error('Meshy fallback '+id);
     g.traverse(o=>{if(o.isMesh&&!Array.from(o.geometry.attributes.position.array).every(Number.isFinite))throw Error('Invalid geometry '+id)});
     if(firstMesh(g.children[0]).geometry!==firstMesh(again.children[0]).geometry)throw Error('Uncached food '+id);
     if(tray){
      const count=g.userData[id==='tteokbokki'?'riceCount':'sliceCount'];
      if(count>previous||count<1)throw Error('Food quantity '+id);previous=count;
      if(k===0&&count!==(id==='tteokbokki'?52:16))throw Error('Initial quantity '+id);
      if(firstMesh(g.children[0]).geometry!==first.geometry)throw Error('Container changes '+id);
      const picked=buildFood.picked(id);if(picked.userData.source!=='meshy'||picked.userData.foodHeight!==.052||!picked.getObjectByName(id+'-toothpick'))throw Error('Missing picked food '+id);
     }else{
      const paper=g.getObjectByName('hotteok-honey-paper');if(!paper||paper.geometry!==initial.getObjectByName('hotteok-honey-paper').geometry)throw Error('Paper eaten '+id);
      if(k){
       const cap=g.getObjectByName(id+'-cut');if(!cap?.userData.contours||cap.userData.openContours)throw Error('Hollow hotteok '+id+'/'+k);
       if(id==='hotteok-seed'&&!cap.userData.seedCount)throw Error('Missing seed filling');
       const P=cap.geometry.attributes.position,ray=new T.Raycaster();g.updateMatrixWorld(true);
       for(let i=0;i<P.count;i+=Math.max(1,Math.ceil(P.count/(3*32)))*3){
        const a=new T.Vector3().fromBufferAttribute(P,i),b=new T.Vector3().fromBufferAttribute(P,i+1),c=new T.Vector3().fromBufferAttribute(P,i+2);
        if(new T.Vector3().subVectors(b,a).cross(new T.Vector3().subVectors(c,a)).lengthSq()<1e-18)continue;
        const center=a.add(b).add(c).multiplyScalar(1/3);ray.set(new T.Vector3(center.x,.5,center.z),new T.Vector3(0,-1,0));
        if(!ray.intersectObject(cap).length)throw Error('Open filling from above '+id);
       }
      }
      if(g.userData.tip>previous+.003)throw Error('Hotteok regrew');previous=g.userData.tip;
     }
     steps.push({id,step:k,quantity:tray?previous:undefined,tip:buildFood.tip(id,Math.floor(k/6),k%6)});
    }
   }
   const scene=new T.Scene();scene.background=new T.Color(0xe1d6c8);scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-1,2,2);scene.add(sun);
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(340,320);const camera=new T.PerspectiveCamera(30,340/320,.01,30);
   const panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#e1d6c8;padding:12px;display:grid;grid-template-columns:repeat(4,340px);gap:4px;align-content:start;color:#47321d;font:14px sans-serif';document.body.append(panel);
   function snap(label,obj,eye,target){scene.add(obj);camera.position.fromArray(eye);camera.lookAt(...target);renderer.render(scene,camera);const cell=document.createElement('div'),title=document.createElement('div'),img=new Image();title.textContent=label;img.src=renderer.domElement.toDataURL();cell.append(title,img);panel.append(cell);scene.remove(obj)}
   for(const id of ids){
    const tray=['tteokbokki','sundae'].includes(id);
    snap(id+' / full',buildFood(id,0),tray?[.35,.42,.58]:[.12,.28,.64],tray?[0,.05,0]:[0,.09,0]);
    snap(id+' / half',buildFood(id,1,2),tray?[.35,.42,.58]:[.12,.3,.62],tray?[0,.05,0]:[0,.07,0]);
    if(tray)snap(id+' / Meshy picked bite',buildFood.picked(id),[.12,.25,.33],[0,.15,0]);
    else snap(id+' / filled cut, above',buildFood(id,1,2),[.02,.7,.18],[0,.08,0]);
    for(const kind of ['roller','curly','penguin','alpaca','sheep'])for(const side of ['left','right'])for(const seated of [false,true])for(const stage of [0,2]){
     const model=buildPerson({...DEFAULT_LOOK,hair:kind}),h={item:MENU.get(id),side,stage},seat=seated?{yaw:0,group:new T.Group(),slots:[{x:0,z:0}]}:null;
     const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat,snow:{s:'',t:0}};
     for(let i=0;i<60;i++)posePerson(c,1/60,0);c.eating={h,t:0};let before=stage*6;
     for(let i=0;i<145;i++){
      c.eating.t=i/60;posePerson(c,1/60,i/60);const food=model.food[side].anchor.children[0];
      if(!food?.userData.nativeFood||food.userData.source!=='meshy')throw Error('Holding fallback '+id);
      if(food.userData.step<before)throw Error('Eating regrew '+id);before=food.userData.step;
      if(tray&&model.biteFood?.visible&&model.biteFood.userData.source!=='meshy')throw Error('Procedural picked bite');
      if(!Number.isFinite(model.doll.bones.head.quaternion.w))throw Error('Invalid pose');
     }
     if(kind==='penguin'&&side==='right'&&!seated&&stage===0){
      c.eating.t=.9;for(let i=0;i<90;i++)posePerson(c,1/60,0);
      snap(id+' / penguin eating',model.root,[.9,1.2,2.5],[0,.65,.12]);
     }
     c.hands=[];c.eating=null;posePerson(c,1/60,3);if(model.food[side].anchor.children.length||model.biteFood?.visible)throw Error('Cleanup');
     cases.push({id,kind,side,seated,stage});
    }
   }
   return {steps,cases};
  });
  assert.deepEqual(errors,[]);await page.screenshot({path:resolve('docs/food-remake/meshy-street-foods/preview.png')});
  writeFileSync('docs/food-remake/meshy-street-foods/check.json',JSON.stringify({...report,errors},null,2)+'\n');console.log(JSON.stringify({steps:report.steps.length,cases:report.cases.length,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
