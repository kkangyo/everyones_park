// Publish local, reviewable assets and metadata; does not place objects in the park.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadTools} from './lib/pet-house-tools.mjs';
const {io}=await loadTools(),base='output/meshy-pet-houses-winter-models-v1';
const catalog=JSON.parse(fs.readFileSync(`${base}/catalog.json`));
const checks=JSON.parse(fs.readFileSync(`${base}/access-check.json`));
const animals=JSON.parse(fs.readFileSync(`${base}/animal-envelopes.json`)).profiles;
const bundle=`${base}/game-ready`,write=(p,j)=>fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n');
for(const dir of ['models','metadata','references','animals','textures','lib'])fs.mkdirSync(`${bundle}/${dir}`,{recursive:true});
for(const house of catalog.models){
 const check=checks.models.find(h=>h.id===house.id);
 for(const room of house.rooms){
  const validated=check.rooms.find(r=>r.id===room.id);
  room.profiles=validated.profiles.map(p=>{
   if(!p.sleep||!p.collisionSleep||!p.lod1Sleep||p.walkToSleep===false||p.collisionEntry===false||p.lod1Entry===false)throw Error(`Unresolved clearance: ${house.id}/${room.id}/${p.animal}`);
   const animal=animals.find(a=>a.id===p.animal),pose=animal.poses.sleep;
   const yaw=p.sleeping.yaw,c=Math.cos(yaw),s=Math.sin(yaw),cx=(pose.min[0]+pose.max[0])/2,cz=(pose.min[2]+pose.max[2])/2;
   return {id:p.animal,asset:animal.asset,scale:animal.scale,
    sleepAnchor:p.sleeping.anchor,sleepYaw:yaw,sleepRootOffset:[-c*cx-s*cz,-pose.min[1],s*cx-c*cz],
    sleepBounds:p.sleeping.box,entryToStagingVerified:p.walkToSleep,
    stagingAnchor:room.id==='main'?[p.sleeping.anchor[0],room.floorY+.012,p.stagingZ]:null,
    envelope:{walking:p.walkingEnvelope,sleeping:p.sleepingEnvelope},
    verification:{sleepMesh:true,entryMesh:p.walkToSleep,collisionSleep:p.collisionSleep,
     collisionEntry:p.collisionEntry,lod1Sleep:p.lod1Sleep,lod1Entry:p.lod1Entry},
   };
  });
  const p=room.profiles[0];room.anchors.sleep=p.sleepAnchor;room.sleepingYaw=p.sleepYaw;
  room.anchors.entry[0]=p.sleepAnchor[0];
  if(p.stagingAnchor)room.anchors.staging=p.stagingAnchor;
  room.route=[]; // Never export a straight route through the raised base as navigable.
  room.routePlan={status:'animation-integration-required',steps:room.id==='upper'?
   ['reserve-room','approach-stump','jump-to-upper-entry','crouch','settle-at-profile-anchor','sleep']:
   ['reserve-room','approach','hop-onto-deck-and-over-sill','walk-to-profile-staging','turn-and-curl','sleep'],
   note:'Only entrance corridor and sleeping volume are collision-verified. Jump arcs and pose transitions need runtime tests.'};
 }
 house.validation={status:'entrance-and-sleep-volume-verified',profiles:house.rooms.reduce((n,r)=>n+r.profiles.length,0),
  method:checks.method,limitations:['No exact guarantee of unseen rear surfaces from a single image.',
   'Jump arcs, turn/curl blends, room reservation, wake and exit are not installed in park AI.']};
 for(const url of [house.asset,house.lod1,house.collision.asset]){
  const file='assets'+url,doc=await io.read(file),nodes=doc.getRoot().listNodes();
  const interaction=nodes.find(n=>n.getName()==='PetHouseInteraction');
  if(!interaction)throw Error(file+': missing interaction nodes');
  interaction.setExtras({schemaVersion:1,unit:'meter',forward:'+Z',rooms:house.rooms});
  for(const room of house.rooms)for(const [name,position]of Object.entries(room.anchors)){
   let node=nodes.find(n=>n.getName()===`${room.id}_${name}`);
   if(!node){node=doc.createNode(`${room.id}_${name}`);interaction.addChild(node);}
   node.setTranslation(position);
  }
  await io.write(file,doc);
  fs.copyFileSync(file,`${bundle}/models/${path.basename(file)}`);
 }
 house.optimization.after.bytes=fs.statSync('assets'+house.asset).size;
 house.optimization.lod1.bytes=fs.statSync('assets'+house.lod1).size;
 house.optimization.collision.bytes=fs.statSync('assets'+house.collision.asset).size;
 write(`${base}/${house.id}/interaction.json`,house);
 write(`${bundle}/metadata/${house.id}.json`,house);
 fs.copyFileSync(`output/meshy-pet-houses-winter/${house.id}-winter.png`,`${bundle}/references/${house.id}-winter.png`);
}
for(const animal of animals)fs.copyFileSync('assets'+animal.asset,`${bundle}/animals/${path.basename(animal.asset)}`);
// Existing dog GLBs share these relative ../textures/ maps.
for(const name of ['puppy-fur-v2.webp','puppy-fur-normal-v2.webp'])fs.copyFileSync(`assets/textures/${name}`,`${bundle}/textures/${name}`);
for(const name of ['three.min.js','GLTFLoader.js','SkeletonUtils.js','meshopt_decoder.js'])fs.copyFileSync(`apps/client/park3d/${name}`,`${bundle}/lib/${name}`);
for(const name of ['noto-sans-kr.ttf','noto-sans-kr-OFL.txt'])fs.copyFileSync(`docs/park-pet-houses/${name}`,`${bundle}/lib/${name}`);
write(`${base}/catalog.json`,catalog);write(`${bundle}/catalog.json`,catalog);
write('assets/models/pet-house-winter-catalog.json',catalog);
write(`${bundle}/metadata/access-check.json`,checks);
write(`${bundle}/metadata/animal-envelopes.json`,{profiles:animals});
fs.copyFileSync('scripts/winter-pet-houses-viewer.html',`${bundle}/index.html`);
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
write(`${bundle}/metadata/provenance.json`,{provider:'Meshy',credits:180,models:catalog.models.map(h=>{
 const task=JSON.parse(fs.readFileSync(`${base}/${h.id}/task.json`));
 return {id:h.id,taskId:task.task_id,settings:task.settings,
  referenceSha256:hash(`output/meshy-pet-houses-winter/${h.id}-winter.png`),
  originalSha256:hash(`${base}/${h.id}/meshy-original.glb`),optimizedSha256:hash('assets'+h.asset)};
})});
fs.writeFileSync(`${bundle}/README.md`,'# 다운로드 패키지 사용\n\n이 폴더에서 `python3 -m http.server 8766 --bind 127.0.0.1`을 실행한 뒤 `http://127.0.0.1:8766/`을 열면 됩니다. 모델은 models/, 위치·검증 정보는 metadata/, 레퍼런스는 references/에 있습니다. animals/와 textures/는 수면 위치 검토에 사용하는 기존 공원 동물입니다.\n\n'+fs.readFileSync('docs/park-pet-houses/README.md','utf8'));
console.log(JSON.stringify({models:catalog.models.length,roomCount:catalog.models.reduce((n,h)=>n+h.rooms.length,0),
 nearBytes:catalog.models.reduce((n,h)=>n+h.optimization.after.bytes,0),
 originalBytes:catalog.models.reduce((n,h)=>n+h.optimization.before.bytes,0),bundle}));
