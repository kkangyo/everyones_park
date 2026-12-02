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
  const report=await page.evaluate(()=>{
   const T=window.THREE,api=window.__foodReview,checks=[],models=[];
   const countKey={tteokbokki:'riceCount',eomuk:'foldCount',sundae:'sliceCount'};
   for(const id of Object.keys(countKey)){
    let previous=Infinity;
    for(let stage=0;stage<3;stage++)for(let sub=0;sub<6;sub++){
     const food=api.buildFood(id,stage,sub),again=api.buildFood(id,stage,sub),count=food.userData[countKey[id]];
     if(!food.userData.nativeFood||!food.children.every(o=>o.isMesh))throw Error('Not 3D '+id);
     if(count>previous)throw Error('Food reappears '+id);previous=count;
     if(id==='eomuk'){
      if(food.userData.sheetWidth<.13||food.userData.sheetThickness<.01)throw Error('Eomuk size/thickness regression');
      if(food.userData.bendRadius<=food.userData.sheetThickness/2)throw Error('Self-intersecting eomuk bend');
     }
     if(food.children.length>12)throw Error('Draw-call budget '+id);
     food.children.forEach((mesh,i)=>{
      if(mesh.geometry!==again.children[i].geometry||mesh.material!==again.children[i].material)throw Error('Cache miss '+id);
      if(!mesh.material.depthTest||!mesh.material.depthWrite)throw Error('Depth hack '+id);
      if(![...mesh.geometry.attributes.position.array].every(Number.isFinite))throw Error('Invalid geometry '+id);
     });
     const size=new T.Box3().setFromObject(food).getSize(new T.Vector3());if(size.z<(id==='eomuk'?.04:.2))throw Error('Flat model '+id);
     checks.push({id,stage,sub,count,meshes:food.children.length,size:size.toArray()});
    }
   }
   if(api.buildFood('tteokbokki',0).userData.riceCount!==26)throw Error('Initial quantity');
   for(const id of ['tteokbokki','sundae']){
    const bite=api.buildFood.picked(id);if(!bite.userData.nativeFood||bite.userData[countKey[id]]!==1||bite.userData.toothpickLength<.22)throw Error('Detailed bite '+id);
   }
   const kinds=['roller','curly','penguin','alpaca'];
   for(const kind of kinds)for(const id of Object.keys(countKey)){
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});
    const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[{item:api.MENU.get(id),side:'right',stage:0}],eating:null,act:null,moving:false,walkT:0,seat:null};
    for(let i=0;i<90;i++)api.posePerson(c,1/60,0);
    for(const facing of ['down','left','up','right']){
     c.facing=facing;for(let i=0;i<30;i++)api.posePerson(c,1/60,0);
     const food=model.food.right.anchor.children[0];
     if(food.getWorldQuaternion(new T.Quaternion()).angleTo(model.root.getWorldQuaternion(new T.Quaternion()))>.002)throw Error('Wrist rotates '+kind+'/'+id);
     if(!food.getWorldScale(new T.Vector3()).toArray().every(x=>Math.abs(x-1)<.002))throw Error('Scale '+kind+'/'+id);
    }
    c.facing='down';c.yaw=0;c.eating={h:c.hands[0],t:0};let saw=false;
    for(let i=0;i<145;i++){
     c.eating.t=i/60;api.posePerson(c,1/60,0);if(model.biteFood?.visible)saw=true;
    }
    if(saw!==(id!=='eomuk'))throw Error('Eating mode '+kind+'/'+id);
    c.eating=null;c.hands[0].stage=2;api.posePerson(c,1/60,0);
    if(model.food.right.anchor.children[0].userData.stage!==2)throw Error('Stage transition '+id);
    // Native one-hand skewers can be held independently in both hands.
    if(id==='eomuk'){
     c.hands.push({item:api.MENU.get('eomuk'),side:'left',stage:0});for(let i=0;i<90;i++)api.posePerson(c,1/60,0);
     if(!model.food.left.anchor.children[0]?.userData.nativeFood)throw Error('Second skewer');
    }
    c.hands=[];api.posePerson(c,1/60,0);
    if(model.food.right.anchor.children.length||model.food.left.anchor.children.length||model.biteFood?.visible)throw Error('Cleanup '+id);
    models.push({kind,id});
   }
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(420,360);renderer.setClearColor(0xe8e1d6);
   const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x999999,.6));const sun=new T.DirectionalLight(0xffffff,.7);sun.position.set(-1,2,2);scene.add(sun);
   const camera=new T.PerspectiveCamera(28,420/360,.01,30);
   document.documentElement.style.cssText='height:auto;overflow:visible;background:#e8e1d6';document.body.replaceChildren();document.body.style.cssText='position:static!important;height:auto!important;overflow:visible!important;margin:0!important;padding:20px!important;box-sizing:border-box;background:#e8e1d6;color:#463326;font:16px sans-serif;display:grid;grid-template-columns:repeat(3,420px);gap:12px';
   const renderCell=(title,object,position,target)=>{
    scene.add(object);camera.position.fromArray(position);camera.lookAt(...target);renderer.render(scene,camera);
    const cell=document.createElement('div'),label=document.createElement('div'),img=document.createElement('img');label.textContent=title;label.style.cssText='padding:8px;font-weight:bold';img.src=renderer.domElement.toDataURL();cell.append(label,img);document.body.append(cell);scene.remove(object);
   };
   renderCell('Tteokbokki / full: 26 rice cakes',api.buildFood('tteokbokki',0),[.42,.44,.55],[0,.075,0]);
   renderCell('Tteokbokki / middle: 14 rice cakes',api.buildFood('tteokbokki',1),[.42,.44,.55],[0,.075,0]);
   renderCell('Longer toothpick / one glazed rice cake',api.buildFood.picked('tteokbokki'),[.14,.20,.23],[0,.18,0]);
   renderCell('Eomuk / front',api.buildFood('eomuk',0),[.17,.20,.62],[0,.13,0]);
   renderCell('Eomuk / three-quarter view',api.buildFood('eomuk',0),[.47,.29,.37],[0,.13,0]);
   renderCell('Eomuk / nearly finished',api.buildFood('eomuk',2),[.17,.20,.62],[0,.13,0]);
   renderCell('Sundae / full tray',api.buildFood('sundae',0),[.32,.37,.54],[0,.08,0]);
   renderCell('Sundae / nearly finished',api.buildFood('sundae',2),[.32,.37,.54],[0,.08,0]);
   renderCell('Sundae / casing and glass-noodle filling',api.buildFood.picked('sundae'),[.12,.20,.26],[0,.18,0]);
   renderCell('Long toothpick / complete rice-cake model',api.buildFood.picked('tteokbokki'),[.22,.22,.55],[0,.10,0]);
   renderCell('Long toothpick / complete sundae model',api.buildFood.picked('sundae'),[.22,.22,.55],[0,.10,0]);
   renderCell('Sundae / rear view',api.buildFood('sundae',0),[-.32,.37,-.54],[0,.08,0]);
   window.__streetFoodReview={api,renderCell};
   return {checks,models};
  });
  await page.setViewportSize({width:1348,height:1690});await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/street-food-3d-preview.png'),fullPage:true});
  await page.evaluate(()=>{
   const {api,renderCell}=window.__streetFoodReview;document.body.replaceChildren();
   renderCell('Sundae / 4 packed rows, 16 slices',api.buildFood('sundae',0),[.32,.37,.54],[0,.06,0]);
   renderCell('Top view / touching columns, close rows',api.buildFood('sundae',0),[.02,.65,.04],[0,.04,0]);
   renderCell('Side view / all slices at one height',api.buildFood('sundae',0),[.65,.18,.03],[0,.04,0]);
   renderCell('Rear view / no raised back rows',api.buildFood('sundae',0),[-.32,.32,-.54],[0,.06,0]);
   renderCell('Middle / two rows remaining',api.buildFood('sundae',1),[.32,.37,.54],[0,.06,0]);
   renderCell('Nearly finished / one row remaining',api.buildFood('sundae',2),[.32,.37,.54],[0,.06,0]);
  });
  await page.setViewportSize({width:1348,height:860});await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/sundae-packed-3d-preview.png'),fullPage:true});
  await page.evaluate(()=>{
   const {api,renderCell}=window.__streetFoodReview;document.body.replaceChildren();
   renderCell('Larger eomuk / front',api.buildFood('eomuk',0),[.12,.24,.83],[0,.145,0]);
   renderCell('Rounded accordion / three-quarter view',api.buildFood('eomuk',0),[.54,.30,.64],[0,.145,0]);
   renderCell('Rounded U bends / side',api.buildFood('eomuk',0),[.83,.25,.06],[0,.145,0]);
   renderCell('Rear / continuous thick fish-cake sheet',api.buildFood('eomuk',0),[-.20,.24,-.80],[0,.145,0]);
   renderCell('Thick, porous fish cake / close-up',api.buildFood('eomuk',2),[.14,.17,.22],[0,.096,0]);
   renderCell('Consumption / two folds left',api.buildFood('eomuk',1),[.12,.24,.83],[0,.145,0]);
  });
  await page.setViewportSize({width:1348,height:860});await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/eomuk-rounded-3d-preview.png'),fullPage:true});
  await page.evaluate(()=>{
   const {api,renderCell}=window.__streetFoodReview;document.body.replaceChildren();
   for(const kind of ['roller','curly','penguin','alpaca'])for(const id of ['eomuk','sundae']){
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});
    const c={model,pos:new window.THREE.Vector3(),facing:'down',yaw:0,hop:0,hands:[{item:api.MENU.get(id),side:'right',stage:0}],eating:null,act:null,moving:false,walkT:0,seat:null};
    for(let j=0;j<90;j++)api.posePerson(c,1/60,0);
    renderCell(kind+' / '+id+' / hold',model.root,[1.1,1.8,3.2],[0,.75,0]);
    renderCell(kind+' / '+id+' / side',model.root,[3.2,1.8,0],[0,.75,0]);
    c.eating={h:c.hands[0],t:0};for(let j=0;j<65;j++){c.eating.t=j/60;api.posePerson(c,1/60,0);}
    renderCell(kind+' / '+id+' / eat',model.root,[.5,1.6,3.2],[0,.75,0]);
   }
  });
  await page.setViewportSize({width:1348,height:4150});await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
  await page.screenshot({path:resolve('docs/food-remake/street-food-3d-in-game.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  writeFileSync(resolve('docs/food-remake/street-food-3d-check.json'),JSON.stringify({...report,errors,failures},null,2)+'\n');
  console.log(JSON.stringify({variants:report.checks.length,characterCases:report.models.length,errors,failures}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
