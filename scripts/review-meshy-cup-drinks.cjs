// Review Meshy sikhye and eomuk broth: levels, containers, garnishes, sipping and poses.
const {chromium}=require('playwright');
const {resolve}=require('node:path');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.PARK_REVIEW_CHROMIUM,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1400,height:1080}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&m.text().includes('Shader Error')||m.type()==='warning'&&m.text().includes('간식 GLB'))errors.push(m.text())});
  await page.route('**/src/sd/main.js*',async route=>{let code=await(await route.fetch()).text();code=code.replaceAll('requestAnimationFrame(frame);','/* paused review */').replace('window.__park =','window.__cupReview={buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}; window.__park =');await route.fulfill({body:code,contentType:'text/javascript'})});
  await page.goto(process.env.PARK_REVIEW_URL||'http://localhost:3100/',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__cupReview,null,{timeout:90000});
  const report=await page.evaluate(()=>{
   const T=THREE,{buildFood,buildPerson,posePerson,MENU,DEFAULT_LOOK}=window.__cupReview,ids=['sikhye','eomuk-soup'],steps=[],cases=[],sipReports=[];
   for(const id of ids){
    const first=buildFood(id,0),sourceCup=first.getObjectByName(id+'-cup'),tip=buildFood.tip(id,0);let previous=Infinity,previousCount=Infinity;
    if(!sourceCup||buildFood.rimRadius(id)<.07)throw Error('Missing Meshy cup '+id);
    for(let k=0;k<18;k++){
     const g=buildFood(id,Math.floor(k/6),k%6),again=buildFood(id,Math.floor(k/6),k%6),cup=g.getObjectByName(id+'-cup'),liquid=g.getObjectByName(id+'-liquid');
     if(g.userData.source!=='meshy'||!liquid||cup.geometry!==sourceCup.geometry||cup.geometry!==again.getObjectByName(id+'-cup').geometry)throw Error('Cup changes/fallback '+id);
     if(g.userData.liquidLevel>=previous||g.userData.garnishCount>previousCount)throw Error('Drink refills '+id);
     if(buildFood.tip(id,Math.floor(k/6),k%6)!==tip)throw Error('Cup rim changes');
     previous=g.userData.liquidLevel;previousCount=g.userData.garnishCount;
     const cupBox=new T.Box3().setFromObject(cup),liquidBox=new T.Box3().setFromObject(liquid);
     if(liquidBox.min.y<cupBox.min.y||liquidBox.max.y>cupBox.max.y||liquidBox.max.x>cupBox.max.x+.001||liquidBox.min.x<cupBox.min.x-.001)throw Error('Liquid outside cup');
     const garnish=g.children.filter(o=>o.isInstancedMesh&&!['sikhye-ice','sikhye-pine-nuts'].includes(o.name));if(garnish.reduce((n,o)=>n+o.count,0)!==g.userData.garnishCount)throw Error('Garnish quantity');
     const matrix=new T.Matrix4(),point=new T.Vector3();
     for(const mesh of garnish)for(let i=0;i<mesh.count;i++){mesh.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);if(!point.toArray().every(Number.isFinite)||point.y<liquidBox.min.y-.002||point.y>g.userData.liquidLevel+.003)throw Error('Floating rice/scallion outside liquid')}
     if(id==='sikhye'){
      if(!cup.material.transparent||cup.material.depthWrite)throw Error('Plastic cup opaque');
      const ice=g.getObjectByName('sikhye-ice');
      if(!ice?.isInstancedMesh||ice.count!==g.userData.iceCount||k===0&&ice.count<14||ice.material.depthWrite||!ice.material.transparent)throw Error('Iced sikhye missing ice');
      ice.geometry.computeBoundingBox();
      for(let i=0;i<ice.count;i++){
       ice.getMatrixAt(i,matrix);
       for(const x of [ice.geometry.boundingBox.min.x,ice.geometry.boundingBox.max.x])for(const y of [ice.geometry.boundingBox.min.y,ice.geometry.boundingBox.max.y])for(const z of [ice.geometry.boundingBox.min.z,ice.geometry.boundingBox.max.z]){
        point.set(x,y,z).applyMatrix4(matrix);
        const profile=cup.userData.profile;
        let radius=profile[profile.length-1][1];
        for(let j=0;j<profile.length-1;j++)if(point.y<=profile[j+1][0]){const [a,r]=profile[j],[b,t]=profile[j+1];radius=r+(t-r)*Math.max(0,Math.min(1,(point.y-a)/(b-a)));break}
        if(point.y<g.userData.cupFloor||point.y>tip||Math.hypot(point.x,point.z)>radius+.001)throw Error('Ice outside cup');
       }
      }
      if(k===0&&g.userData.garnishCount!==360)throw Error('Rice count');
      const grain=garnish[0];grain.geometry.computeBoundingBox();if(grain.geometry.boundingBox.getSize(new T.Vector3()).z<.006)throw Error('Rice too small');
      let drifting=0;for(let i=0;i<grain.count;i++){grain.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);if(point.y>g.userData.cupFloor+.02)drifting++}if(g.userData.liquidLevel>g.userData.cupFloor+.1&&drifting<grain.count*.15)throw Error('Rice not spread through drink');
      if(k===0&&g.getObjectByName('sikhye-pine-nuts')?.count!==g.userData.pineCount||k===0&&g.userData.pineCount<4)throw Error('Pine nuts missing');
     }else{
      let submerged=0;
      for(const mesh of garnish)for(let i=0;i<mesh.count;i++){mesh.getMatrixAt(i,matrix);point.setFromMatrixPosition(matrix);if(point.y<g.userData.liquidLevel-.002)submerged++}
      if(submerged<g.userData.garnishCount*.4)throw Error('Submerged scallions missing');
     }
     steps.push({id,step:k,level:previous,garnishes:previousCount,ice:g.userData.iceCount,tip});
    }
   }
   const scene=new T.Scene();scene.background=new T.Color(0xe1d6c8);scene.add(new T.HemisphereLight(0xffffff,0x999999,.7));const sun=new T.DirectionalLight(0xffffff,.8);sun.position.set(-1,2,2);scene.add(sun);
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(340,340);const camera=new T.PerspectiveCamera(30,1,.01,30);
   const panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#e1d6c8;padding:12px;display:grid;grid-template-columns:repeat(4,340px);gap:4px;align-content:start;color:#47321d;font:14px sans-serif';document.body.append(panel);
   function snap(label,obj,eye,target){scene.add(obj);camera.position.fromArray(eye);camera.lookAt(...target);renderer.render(scene,camera);const cell=document.createElement('div'),title=document.createElement('div'),img=new Image();title.textContent=label;img.src=renderer.domElement.toDataURL();cell.append(title,img);panel.append(cell);scene.remove(obj)}
   for(const id of ids){
    for(const [stage,sub,label]of [[0,0,'full'],[1,2,'half'],[2,5,'last sip']])snap(id+' / '+label,buildFood(id,stage,sub),id==='eomuk-soup'?[.16,.47,.39]:[.19,.28,.48],[0,.055,0]);
    for(const kind of ['roller','curly','penguin','alpaca','sheep'])for(const side of ['left','right'])for(const seated of [false,true])for(const stage of [0,2]){
     const model=buildPerson({...DEFAULT_LOOK,hair:kind}),h={item:MENU.get(id),side,stage},seat=seated?{yaw:0,group:new T.Group(),slots:[{x:0,z:0}]}:null;
     const c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat,snow:{s:'',t:0}};
     for(let i=0;i<70;i++)posePerson(c,1/60,0);c.eating={h,t:stage*h.item.eatSec/3};
     for(let i=0;i<150;i++){c.eating.t=stage*h.item.eatSec/3+i/60;posePerson(c,1/60,i/60);const food=model.food[side].anchor.children[0];if(food?.userData.source!=='meshy')throw Error('Drink holding fallback');if(!Number.isFinite(model.doll.bones.head.quaternion.w))throw Error('Invalid sipping pose')}
     if(kind==='penguin'&&side==='right'&&!seated&&stage===0){c.eating.t=h.item.eatSec/17*.6;for(let i=0;i<90;i++)posePerson(c,1/60,0);snap(id+' / penguin sipping',model.root,[.8,1.15,2.5],[0,.63,.12])}
     if(id==='eomuk-soup'){
      const steam=model.drinkSteam?.get(side);
      if(!steam?.visible||steam.children.filter(p=>p.visible).length<16||Math.max(...steam.children.map(p=>p.material.opacity))<.45)throw Error('Visible warm broth steam missing');
     }else if(model.drinkSteam?.get(side)?.visible)throw Error('Iced sikhye has steam');
     c.hands=[];c.eating=null;posePerson(c,1/60,3);if(model.food[side].anchor.children.length)throw Error('Cleanup');cases.push({id,kind,side,seated,stage});
    }
   }
   for(const id of ids){
    const model=buildPerson({...DEFAULT_LOOK,hair:'penguin'}),h={item:MENU.get(id),side:'right',stage:0},c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};
    for(let i=0;i<90;i++)posePerson(c,1/60,0);c.eating={h,t:0};let last=0,changes=0;
    for(let i=0;i<h.item.eatSec*60;i++){const time=i/60;h.stage=Math.min(2,Math.floor(time/h.item.eatSec*3));c.eating.t=time;posePerson(c,1/60,time);const k=model.food.right.anchor.children[0].userData.step;if(k<last)throw Error('Sip reset');if(k!==last){changes++;last=k}}
    if(last!==17||changes!==17)throw Error('Not 18 sip levels '+id+'/'+last+'/'+changes);sipReports.push({id,changes,last});
   }
   snap('Sikhye / visible rice, above',buildFood('sikhye',0),[.04,.65,.18],[0,.04,0]);
   snap('Broth / scallions, above',buildFood('eomuk-soup',0),[.04,.65,.18],[0,.04,0]);
   for(const id of ids){const model=buildPerson({...DEFAULT_LOOK,hair:'roller'}),h={item:MENU.get(id),side:'right',stage:0},c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};for(let i=0;i<90;i++)posePerson(c,1/60,0);snap(id+' / holding',model.root,[1,1.5,2.8],[0,.9,.12])}
   return {steps,cases,sipReports};
  });
  assert.deepEqual(errors,[]);await page.screenshot({path:resolve('docs/food-remake/meshy-cup-drinks/preview.png')});writeFileSync('docs/food-remake/meshy-cup-drinks/check.json',JSON.stringify({...report,errors},null,2)+'\n');console.log(JSON.stringify({steps:report.steps.length,cases:report.cases.length,sips:report.sipReports,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
