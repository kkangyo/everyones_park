// Review Meshy assets in the running dev client; NODE_PATH may point to external Playwright.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
 const page=await browser.newPage({viewport:{width:1080,height:696}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error' && m.text().includes("Shader Error"))errors.push(m.text()); if(m.type()==='warning' && m.text().includes('간식 GLB'))errors.push(m.text())});
 await page.route('**/src/sd/main.js*',async route=>{
  let code=await (await route.fetch()).text();
  code=code.replaceAll('requestAnimationFrame(frame);','/* paused */').replace('window.__park =','window.__yuja = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
  await route.fulfill({body:code,contentType:'text/javascript'});
 });
 await page.goto(process.env.PARK_REVIEW_URL || 'http://localhost:3100/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__yuja,null,{timeout:90000});

 const report=await page.evaluate(()=>{
  const T=window.THREE,{buildPerson,posePerson,buildFood,MENU,DEFAULT_LOOK}=window.__yuja;
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(310,340);renderer.setClearColor(0xe1d6c8);
  const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-1,2,2);scene.add(sun);
  const camera=new T.PerspectiveCamera(30,310/340,.01,30);
  const panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:100000;background:#e1d6c8;padding:12px;display:grid;grid-template-columns:repeat(3,310px);gap:4px;align-content:start;color:#47321d;font:14px sans-serif';document.body.append(panel);
  const snap=(title,object,eye,target)=>{
   scene.add(object);camera.position.fromArray(eye);camera.lookAt(...target);renderer.render(scene,camera);
   const cell=document.createElement('div'),label=document.createElement('div'),img=new Image();label.textContent=title;img.src=renderer.domElement.toDataURL();cell.append(label,img);panel.append(cell);scene.remove(object);
  };
  let cases=0;
  for(let stage=0;stage<3;stage++)for(let sub=0;sub<6;sub++){
   const g=buildFood('ttangkongppang',stage,sub),again=buildFood('ttangkongppang',stage,sub);
   if(g.userData.source!=='meshy')throw Error('Procedural fallback');
   g.traverse(o=>{
    if(!o.isMesh)return;
    if(![...o.geometry.attributes.position.array].every(Number.isFinite))throw Error('Invalid Meshy vertices');
    if(!o.material.map)throw Error('Missing Meshy texture');
   });
   if(g.children[0].children[0].geometry!==again.children[0].children[0].geometry)throw Error('Mesh cache miss');
  }
  const removalOrder=[];
  let previous=buildFood('ttangkongppang',0,0);
  const fullHeight=new T.Box3().setFromObject(previous.children[0]).getSize(new T.Vector3()).y;
  const breadHeight=new T.Box3().setFromObject(buildFood.picked('ttangkongppang')).getSize(new T.Vector3()).y;
  if(Math.abs(fullHeight-.26)>.0001||Math.abs(breadHeight-.117)>.0001)throw Error('30 percent scale');
  for(let step=1;step<18;step++){
   const next=buildFood('ttangkongppang',Math.floor(step/6),step%6);
   const remaining=new Set(next.children.map(o=>o.name));
   const pieces=previous.children.filter(o=>o.name.startsWith('meshy-peanut-'));
   const removed=pieces.filter(o=>!remaining.has(o.name));
   for(const piece of removed){
    const top=new T.Box3().setFromObject(piece).max.y;
    if(pieces.some(o=>new T.Box3().setFromObject(o).max.y>top+.0005))throw Error('Lower bread removed first');
    removalOrder.push(top);
   }
   previous=next;
  }
  if(removalOrder.length!==9)throw Error('Incomplete removal order');
  for(const kind of ['roller','curly','penguin','alpaca','sheep'])for(const side of ['left','right']){
   const model=buildPerson({...DEFAULT_LOOK,hair:kind}),h={item:MENU.get('ttangkongppang'),side,stage:0};
   const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};
   for(let i=0;i<90;i++)posePerson(c,1/60,0);
   if(model.food[side].anchor.children[0].userData.peanutCount!==9)throw Error('Initial bag');
   if(kind==='roller'&&side==='right')snap('Paper bag / nine breads',model.root,[1,1.5,2.8],[0,.92,.12]);
   c.eating={h,t:0};let prior=9,removed=0,bites=0,wasHalf=false,wasVisible=false;
   for(let i=0;i<2400;i++){
    const t=i/60;h.stage=Math.min(2,Math.floor(t/40*3));c.eating.t=t;posePerson(c,1/60,t);
    const bag=model.food[side].anchor.children[0],bite=model.biteFood,count=bag.userData.peanutCount;
    if(count>prior)throw Error('Bag refills');
    if(count<prior){removed+=prior-count;prior=count;}
    if(bite.visible&&bite.userData.half&&!wasHalf)bites++;
    if(wasVisible&&!bite.visible){if(!wasHalf)throw Error('Skipped second bite');bites++;}
    wasHalf=bite.visible&&!!bite.userData.half;wasVisible=bite.visible;
    if(kind==='roller'&&side==='right'){
     const shots=[[.10,'Reach into bag'],[.26,'Take one bread'],[.40,'First bite'],[.53,'Half remains'],[.72,'Second bite']];
     for(const [phase,label]of shots)if(i===Math.floor(40/9*phase*60))snap(label,model.root,[1.0,1.5,2.8],[0,.92,.12]);
    }
    if(!Number.isFinite(model.doll.bones.head.quaternion.w))throw Error('Invalid pose');
   }
   if(removed!==9||bites!==18||prior!==0)throw Error('Consumption count '+JSON.stringify({kind,side,removed,bites,prior}));
   c.hands=[];c.eating=null;posePerson(c,1/60,40);
   if(model.biteFood.visible||model.food[side].anchor.children.length)throw Error('Cleanup');
   cases++;
  }
  snap('Open bag / full',buildFood('ttangkongppang',0,0),[.3,.37,.48],[0,.065,0]);
  snap('Peanut waffle / whole',buildFood.picked('ttangkongppang'),[.156,.143,.247],[0,.0598,0]);
  snap('Peanut waffle / bitten crumb',buildFood.picked('ttangkongppang',1),[.143,.169,.208],[0,.0455,0]);
  return {cases,bagPieces:9,bitesPerBag:18,bagHeight:fullHeight,breadHeight,removalOrder};
 });
 await page.setViewportSize({width:970,height:1110});await page.screenshot({path:require('node:path').resolve('docs/food-remake/meshy-peanut/preview.png')});
 assert.deepEqual(errors,[]);require('node:fs').writeFileSync('docs/food-remake/meshy-peanut/check.json',JSON.stringify({...report,errors},null,2)+'\n');console.log(JSON.stringify({...report,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
