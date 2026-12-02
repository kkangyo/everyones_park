// Run against the dev client; NODE_PATH may point to an external Playwright install.
// Covers all menus, four rigged dolls, with walk/sit and four views.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {writeFileSync} = require('node:fs');
(async () => {
 const browser = await chromium.launch({headless:true, executablePath:process.env.PARK_REVIEW_CHROMIUM, args:['--no-sandbox']});
 try {
  const page = await browser.newPage({viewport:{width:1280,height:900}}), errors=[], failures=[];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('response', r=>{if(r.url().includes('/sprites/food-hd/') && r.status()!==200)failures.push(r.url());});
  await page.route('**/src/sd/main.js*', async route => {
   let code = await (await route.fetch()).text();
   code = code.replaceAll('requestAnimationFrame(frame);','/* paused for deterministic review */');
   code = code.replace('if (import.meta.env.DEV) window.__park =', 'window.__foodReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; if (import.meta.env.DEV) window.__park =');
   // Accept both Vite's transformed and untransformed dev flag.
   if (!code.includes('window.__foodReview')) code = code.replace('window.__park =', 'window.__foodReview = { buildFood, buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
   await route.fulfill({body:code,contentType:'text/javascript'});
  });
  await page.goto(process.env.PARK_REVIEW_URL || 'http://127.0.0.1:5191/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__foodReview,null,{timeout:60000});
  await page.waitForTimeout(600);
  const report = await page.evaluate(() => {
   const T=window.THREE,api=window.__foodReview,checks=[];
   let previous=Infinity;
   for(let stage=0;stage<3;stage++)for(let sub=0;sub<6;sub++){
    const bowl=api.buildFood('tteokbokki',stage,sub),again=api.buildFood('tteokbokki',stage,sub);
    if(!bowl.userData.nativeFood||!bowl.children.every(o=>o.isMesh))throw Error('Not true 3D');
    if(bowl.userData.riceCount>previous)throw Error('Food reappears');previous=bowl.userData.riceCount;
    if(bowl.children.length>12)throw Error('Too many draw calls');
    const bounds=new T.Box3().setFromObject(bowl),size=bounds.getSize(new T.Vector3());
    if(size.z<.2||size.y<.07||size.x<.3)throw Error('Flat bowl');
    bowl.children.forEach((mesh,i)=>{
     if(mesh.geometry!==again.children[i].geometry||mesh.material!==again.children[i].material)throw Error('Cache miss');
     if(!mesh.material.depthTest||!mesh.material.depthWrite)throw Error('Depth hack in 3D');
     if(![...mesh.geometry.attributes.position.array].every(Number.isFinite))throw Error('Invalid geometry');
    });checks.push({stage,sub,count:bowl.userData.riceCount,drawCalls:bowl.children.length,size:size.toArray()});
   }
   const bite=api.buildFood.picked('tteokbokki');if(!bite.userData.nativeFood||bite.userData.riceCount!==1)throw Error('Invalid picked rice cake');
   const kinds=['roller','curly','penguin','alpaca'];
   const models=[];
   for(const kind of kinds){
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});
    const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[{item:api.MENU.get('tteokbokki'),side:'right',stage:0}],eating:null,act:null,moving:false,walkT:0,seat:null};
    for(let i=0;i<90;i++)api.posePerson(c,1/60,0);
    const food=model.food.right.anchor.children[0];
    for(const facing of ['down','left','up','right']){
     c.facing=facing;for(let i=0;i<45;i++)api.posePerson(c,1/60,0);
     if(food.getWorldQuaternion(new T.Quaternion()).angleTo(model.root.getWorldQuaternion(new T.Quaternion()))>.001)throw Error('Wrist rotates bowl '+kind);
     if(!food.getWorldScale(new T.Vector3()).toArray().every(x=>Math.abs(x-1)<.001))throw Error('Bowl scale changes '+kind);
    }
    c.facing='down';c.yaw=0;c.eating={h:c.hands[0],t:0};let saw=false,depth=0;
    for(let i=0;i<145;i++){
     c.eating.t=i/60;api.posePerson(c,1/60,0);
     if(model.biteFood?.visible){saw=true;model.biteFood.children.forEach(o=>{if(!o.material.depthTest)throw Error('Picked food depth');});}
    }
    if(!saw)throw Error('Missing picking animation');
    c.eating=null;c.hands[0].stage=2;api.posePerson(c,1/60,0);if(model.food.right.anchor.children[0].userData.stage!==2)throw Error('Stage mismatch');
    c.hands=[];api.posePerson(c,1/60,0);if(model.food.right.anchor.children.length||model.biteFood.visible)throw Error('Cleanup');
    models.push(kind);
   }
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(420,360);renderer.setClearColor(0xe8e1d6);
   const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.7);sun.position.set(-1,2,2);scene.add(sun);
   const camera=new T.PerspectiveCamera(28,420/360,.01,30);
   document.documentElement.style.cssText='height:auto;overflow:visible;background:#e8e1d6';document.body.replaceChildren();document.body.style.cssText='height:auto;overflow:visible;margin:0;padding:20px;box-sizing:border-box;background:#e8e1d6;color:#463326;font:16px sans-serif;display:grid;grid-template-columns:repeat(3,420px);gap:12px';
   const renderCell=(title,object,position,target)=>{
    scene.add(object);camera.position.fromArray(position);camera.lookAt(...target);renderer.render(scene,camera);
    const cell=document.createElement('div'),label=document.createElement('div'),img=document.createElement('img');label.textContent=title;label.style.cssText='padding:8px;font-weight:bold';img.src=renderer.domElement.toDataURL();cell.append(label,img);document.body.append(cell);scene.remove(object);
   };
   renderCell('Full tray / front',api.buildFood('tteokbokki',0),[.42,.44,.55],[0,.055,0]);
   renderCell('Full tray / side',api.buildFood('tteokbokki',0),[.65,.35,-.2],[0,.055,0]);
   renderCell('Full tray / back',api.buildFood('tteokbokki',0),[-.4,.4,-.6],[0,.055,0]);
   renderCell('Consumption / middle',api.buildFood('tteokbokki',1),[.42,.44,.55],[0,.055,0]);
   renderCell('Consumption / nearly finished',api.buildFood('tteokbokki',2,4),[.42,.44,.55],[0,.055,0]);
   renderCell('Single glazed rice cake + toothpick',api.buildFood.picked('tteokbokki'),[.22,.22,.55],[0,.10,0]);
   window.__tteokReview={renderer,scene,camera,renderCell,api};
   return {checks,models,pickedMeshes:bite.children.length};
  });
  await page.setViewportSize({width:1348,height:860});
  await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/tteokbokki-3d-preview.png'),fullPage:true});
  await page.evaluate(()=>{
   const {api,renderCell}=window.__tteokReview;document.body.replaceChildren();
   for(const kind of ['roller','curly','penguin','alpaca']){
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});
    const c={model,pos:new window.THREE.Vector3(),facing:'down',yaw:0,hop:0,hands:[{item:api.MENU.get('tteokbokki'),side:'right',stage:0}],eating:null,act:null,moving:false,walkT:0,seat:null};
    for(let j=0;j<90;j++)api.posePerson(c,1/60,0);
    renderCell(kind+' / hold front',model.root,[1.1,1.8,3.2],[0,.75,0]);
    renderCell(kind+' / hold side',model.root,[3.2,1.8,0],[0,.75,0]);
    c.eating={h:c.hands[0],t:0};for(let j=0;j<65;j++){c.eating.t=j/60;api.posePerson(c,1/60,0);}
    renderCell(kind+' / eating',model.root,[.5,1.6,3.2],[0,.75,0]);
   }
  });
  await page.setViewportSize({width:1348,height:2120});
  await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/tteokbokki-3d-in-game.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  writeFileSync(resolve('docs/food-remake/tteokbokki-3d-check.json'),JSON.stringify({...report,errors,failures},null,2)+'\n');
  console.log(JSON.stringify({variants:report.checks.length,models:report.models,pickedMeshes:report.pickedMeshes,errors,failures}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
