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
   const T=window.THREE,api=window.__foodReview,renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
   renderer.setSize(256,256);renderer.setClearColor(0xe7edf0);document.body.replaceChildren(renderer.domElement);
   const scene=new T.Scene(),camera=new T.PerspectiveCamera(30,1,.1,30);scene.add(new T.HemisphereLight(0xffffff,0x999999,1));
   const pixels=new Uint8Array(256*256*4),results=[];
   const count=()=>{renderer.render(scene,camera);renderer.getContext().readPixels(0,0,256,256,renderer.getContext().RGBA,renderer.getContext().UNSIGNED_BYTE,pixels);let n=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>180&&pixels[i+1]<40&&pixels[i+2]>180)n++;return n;};
   const check=(ok,message)=>{if(!ok)throw Error(message);};
   const kinds=['roller','curly','penguin','alpaca'];
   for(const kind of kinds){
    const model=api.buildPerson({...api.DEFAULT_LOOK,hair:kind});scene.add(model.root);
    const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[],eating:null,act:null,moving:false,walkT:0,seat:null};
    for(const id of ['hot-choco','tteokbokki','gunbam']) for(const eating of [false,true]){
     c.hands=[{item:api.MENU.get(id),side:'right',stage:0}];c.eating=null;
     for(let j=0;j<90;j++)api.posePerson(c,1/60,0);
     if(eating){c.eating={h:c.hands[0],t:0};for(let j=0;j<65;j++){c.eating.t=j/60;api.posePerson(c,1/60,0);}}
     const sprite=model.food.right.anchor.children[0],parts=[],originals=[];
     sprite.traverse(o=>{if(o.isMesh||o.isSprite)parts.push(o);});
     for(const part of parts){
      const original=part.material;originals.push(original);
      if(part.isSprite){
       const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const g=canvas.getContext('2d');g.drawImage(original.map.image,0,0);g.globalCompositeOperation='source-in';g.fillStyle='#ffffff';g.fillRect(0,0,128,128);
       const mask=original.clone();mask.map=new T.CanvasTexture(canvas);mask.color.setHex(0xff00ff);part.material=mask;
      }else part.material=new T.MeshBasicMaterial({color:0xff00ff,side:original.side});
     }
     const meshes=[];model.root.traverse(o=>{if(o.isMesh&&o.visible&&!parts.includes(o))meshes.push(o);});
     for(const angle of [0,45,75,90,105,135,180,225,270,315]){
      const a=angle*Math.PI/180;camera.position.set(Math.sin(a)*3.5,1.65,Math.cos(a)*3.5);camera.lookAt(0,.65,0);
      sprite.updateWorldMatrix(true,false);const matrix=sprite.matrixWorld.clone();
      const visible=count();check(sprite.matrixWorld.equals(matrix),`Render moved attachment ${kind}/${id}/${angle}`);
      for(const mesh of meshes)mesh.visible=false;const total=count();for(const mesh of meshes)mesh.visible=true;
      check(parts.every(o=>o.material.depthTest),`Depth test leaked ${kind}/${id}`);
      results.push({kind,id,eating,angle,visible,total,ratio:total?visible/total:0});
     }
     // A foreground wall must still hide the food; the fix must not draw through the world.
     const wall=new T.Mesh(new T.PlaneGeometry(5,5),new T.MeshBasicMaterial({color:0x000000}));
     wall.position.copy(camera.position).lerp(new T.Vector3(0,.65,0),.5);wall.quaternion.copy(camera.quaternion);scene.add(wall);
     check(count()===0,`Food drawn through wall ${kind}/${id}`);scene.remove(wall);wall.geometry.dispose();wall.material.dispose();
     parts.forEach((part,i)=>{if(part.material.map)part.material.map.dispose();part.material.dispose();part.material=originals[i];});
    }
    scene.remove(model.root);
   }
   return results;
  });
  writeFileSync(process.env.PARK_VISIBILITY_REPORT||'/tmp/food-visibility-check.json',JSON.stringify(report,null,2));
  const frontSide=report.filter(x=>[0,45,75,90,270,315].includes(x.angle));
  for(const result of frontSide) assert.ok(result.ratio>=(result.eating ? .4 : .55),`Clipped food: ${JSON.stringify(result)}`);
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  console.log(JSON.stringify({cases:report.length,minimumHolding:Math.min(...frontSide.filter(x=>!x.eating).map(x=>x.ratio)),minimumEating:Math.min(...frontSide.filter(x=>x.eating).map(x=>x.ratio)),errors,failures}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
