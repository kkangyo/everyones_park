// Verify standing penguin meals in both hands; NODE_PATH may point to external Playwright.
const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});try{
const page=await browser.newPage({viewport:{width:1020,height:1420}});
await page.route('**/src/sd/main.js*',async route=>{let code=await(await route.fetch()).text();code=code.replaceAll('requestAnimationFrame(frame);','/* paused */').replace('window.__park =','window.__arms={buildPerson,posePerson,MENU,DEFAULT_LOOK}; window.__park =');await route.fulfill({body:code,contentType:'text/javascript'})});
await page.goto(process.env.PARK_REVIEW_URL||'http://localhost:3100/',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__arms,null,{timeout:90000});
const result=await page.evaluate(()=>{const T=THREE,{buildPerson,posePerson,MENU,DEFAULT_LOOK}=window.__arms,model=buildPerson({...DEFAULT_LOOK,hair:'penguin'}),h={item:MENU.get('eomuk'),side:'right',stage:0},c={model,pos:new T.Vector3(),facing:'down',yaw:0,hop:0,hands:[h],eating:null,act:null,moving:false,walkT:0,seat:null,snow:{s:'',t:0}};
const scene=new T.Scene();scene.background=new T.Color(0xe1d6c8);scene.add(new T.HemisphereLight(0xffffff,0x888888,.8));const sun=new T.DirectionalLight(0xffffff,.7);sun.position.set(-3,5,4);scene.add(sun);scene.add(model.root);
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(340,340);const camera=new T.PerspectiveCamera(30,1,.01,30);
const panel=document.createElement('div');panel.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#e1d6c8;display:grid;grid-template-columns:repeat(3,340px);align-content:start;font:14px sans-serif';document.body.append(panel);
const local=bone=>model.root.worldToLocal(bone.getWorldPosition(new T.Vector3()));let reports=[],cases=0;
for(const side of ['left','right'])for(const item of MENU.values())for(const stage of [0,2]){
 const held={item,side,stage};c.hands=[held];c.eating=null;for(let i=0;i<90;i++)posePerson(c,1/60,0);
 c.eating={h:held,t:0};
 const period=['hot-choco','yuja-tea'].includes(item.id)?item.eatSec/17:item.id==='ttangkongppang'?item.eatSec/9:item.kind==='drink'?3:2.4;
 for(let i=0;i<=90;i++){
  c.eating.t=period*i/90;posePerson(c,1/60,0);
  for(const armSide of ['left','right']){
   if(model.doll.arm[armSide].weight<.99)continue;
   const hand=local(model.root.getObjectByName(armSide==='left'?'LeftHand':'RightHand'));
   const shoulder=local(model.doll.bones.arms[armSide]);
   if(!hand.toArray().every(Number.isFinite))throw Error('Invalid penguin arm');
   if(hand.y<shoulder.y+.04&&Math.abs(hand.x)<.23&&hand.z<.13)throw Error('Penguin hand enters coat '+JSON.stringify({id:item.id,stage,side,armSide,hand:hand.toArray()}));
  }
 }
 cases++;
}
c.hands=[h];c.eating=null;for(let i=0;i<90;i++)posePerson(c,1/60,0);
for(const time of [null,.3,.8,1.3]){c.eating=time===null?null:{h,t:time};for(let i=0;i<120;i++)posePerson(c,1/60,0);
const bones=model.doll.bones,recs={time,head:local(bones.head).toArray(),mouth:model.doll.mouth,shoulder:local(bones.arms.right).toArray(),elbow:local(bones.fore.right).toArray(),hand:local(model.root.getObjectByName('RightHand')).toArray(),grip:local(model.food.right.anchor).toArray(),target:model.doll.arm.right.target.toArray(),reach:model.doll.arm.right.reach};
reports.push(recs);
for(const angle of [0,Math.PI/2,Math.PI/4]){camera.position.set(Math.sin(angle)*2,1.0,Math.cos(angle)*2);camera.lookAt(0,.65,.05);r.render(scene,camera);const box=document.createElement('div'),label=document.createElement('div'),img=new Image();label.textContent=`${time===null?'hold':time+' sec'} / ${Math.round(angle*180/Math.PI)}°`;img.src=r.domElement.toDataURL();box.append(label,img);panel.append(box)}
}return {cases,reports}});console.log(JSON.stringify(result));
const fs=require('node:fs'),path=require('node:path'),out=path.resolve('output/penguin-eating');fs.mkdirSync(out,{recursive:true});
await page.screenshot({path:path.join(out,'after.png')});fs.writeFileSync(path.join(out,'review.json'),JSON.stringify(result,null,2)+'\n');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
