// Conservative collision checks against actual triangles, using measured pet poses.
// ASSET_TOOL_ROOT=/path/to/gltf-tools node scripts/check-winter-pet-house-access.mjs
import fs from 'node:fs';
import {loadTools,collisionMesh} from './lib/pet-house-tools.mjs';
const {io,THREE:T}=await loadTools(),base='output/meshy-pet-houses-winter-models-v1';
const catalog=JSON.parse(fs.readFileSync(`${base}/catalog.json`));
const animals=JSON.parse(fs.readFileSync(`${base}/animal-envelopes.json`)).profiles;
const entryZ=[.76,1.12,.78,.64,.88,.58];
const results=[];

function spatial(mesh){
 const p=mesh.geometry.attributes.position.array,cell=.20,bins=new Map(),triangles=[];
 for(let i=0;i<p.length;i+=9){
  const tri=new T.Triangle(new T.Vector3(p[i],p[i+1],p[i+2]),new T.Vector3(p[i+3],p[i+4],p[i+5]),new T.Vector3(p[i+6],p[i+7],p[i+8]));
  const box=new T.Box3().setFromPoints([tri.a,tri.b,tri.c]),index=triangles.length;triangles.push(tri);
  for(let x=Math.floor(box.min.x/cell);x<=Math.floor(box.max.x/cell);x++)for(let y=Math.floor(box.min.y/cell);y<=Math.floor(box.max.y/cell);y++)for(let z=Math.floor(box.min.z/cell);z<=Math.floor(box.max.z/cell);z++){
   const key=`${x},${y},${z}`;if(!bins.has(key))bins.set(key,[]);bins.get(key).push(index);
  }
 }
 return box=>{
  const candidates=new Set();for(let x=Math.floor(box.min.x/cell);x<=Math.floor(box.max.x/cell);x++)for(let y=Math.floor(box.min.y/cell);y<=Math.floor(box.max.y/cell);y++)for(let z=Math.floor(box.min.z/cell);z<=Math.floor(box.max.z/cell);z++)for(const i of bins.get(`${x},${y},${z}`)??[])candidates.add(i);
  for(const i of candidates)if(box.intersectsTriangle(triangles[i]))return true;return false;
 };
}

for(const [index,house]of catalog.models.entries()){
 const file='assets'+house.asset,doc=await io.read(file),mesh=collisionMesh(doc,T),blocked=spatial(mesh),ray=new T.Raycaster();
 const colliderDoc=await io.read('assets'+house.collision.asset),colliderMesh=collisionMesh(colliderDoc,T),colliderBlocked=spatial(colliderMesh);
 const lodDoc=await io.read('assets'+house.lod1),lodMesh=collisionMesh(lodDoc,T),lodBlocked=spatial(lodMesh);
 const floorAt=(x,z,expected)=>{ray.set(new T.Vector3(x,expected+.22,z),new T.Vector3(0,-1,0));const p=ray.intersectObject(mesh,false)[0]?.point;return p&&p.y>expected-.25?p.y:null};
 const report={id:house.id,rooms:[]};
 for(const room of house.rooms){
  const roomResult={id:room.id,profiles:[]};
  for(const animal of animals.filter(a=>room.species.includes(a.species)||a.species==='small-dog'&&room.species.includes('dog'))){
   const sleepPose=animal.poses.sleep,walking=animal.poses.walk;
   const yaw=room.id==='upper'?0:room.sleepingYaw;
   const s=sleepPose.size,half=[(Math.abs(Math.cos(yaw))*s[0]+Math.abs(Math.sin(yaw))*s[2])/2,s[1],(Math.abs(Math.sin(yaw))*s[0]+Math.abs(Math.cos(yaw))*s[2])/2];
   const start=room.anchors.sleep;let sleeping=null;
   const offsets=[0,-.06,.06,-.12,.12,-.18,.18,-.24,.24];
   for(const dx of offsets){for(const dz of offsets){
    const x=start[0]+dx,z=start[2]+dz,y=floorAt(x,z,room.floorY);
    if(y===null||z-half[2]<room.innerWalls.back+.025||z+half[2]>(room.id==='upper'?.12:entryZ[index])+.03)continue;
    const box=new T.Box3(new T.Vector3(x-half[0]-.01,y+.045,z-half[2]-.01),new T.Vector3(x+half[0]+.01,y+s[1]+.025,z+half[2]+.01));
    if(!blocked(box)){sleeping={anchor:[x,y+.012,z],yaw,box:{min:box.min.toArray(),max:box.max.toArray()}};break;}
   }if(sleeping)break;}
   const walkSize=walking.size,pathFailures=[],colliderFailures=[],lodFailures=[];
   // Main doors are tested continuously from the facade through the interior.
   // Raised decks use a separate jump leg, never a straight line through the base.
   const stagingZ=sleeping?Math.max(sleeping.anchor[2]+.30,room.innerWalls.back+walkSize[2]/2+.18):null;
   if(sleeping&&room.id==='main')for(let i=0;i<=32;i++){
    const t=i/32,x=sleeping.anchor[0],z=(entryZ[index]+.55)*(1-t)+stagingZ*t;
    // The jump leg clears the raised deck and sill before walking begins.
    // Test at the interior floor elevation, not below the upcoming step.
    const y=Math.max(room.floorY,floorAt(x,z,room.floorY)??room.floorY);
    const box=new T.Box3(new T.Vector3(x-walkSize[0]/2-.008,y+.055,z-walkSize[2]/2-.008),new T.Vector3(x+walkSize[0]/2+.008,y+walkSize[1]+.02,z+walkSize[2]/2+.008));
    if(blocked(box))pathFailures.push({t,x,y,z});
    if(colliderBlocked(box))colliderFailures.push({t,x,y,z});
    if(lodBlocked(box))lodFailures.push({t,x,y,z});
   }
   const sleepBox=sleeping?new T.Box3(new T.Vector3(...sleeping.box.min),new T.Vector3(...sleeping.box.max)):null;
   roomResult.profiles.push({animal:animal.id,sleep:!!sleeping,sleeping,walkToSleep:room.id==='main'?!!sleeping&&!pathFailures.length:null,
    collisionSleep:!!sleepBox&&!colliderBlocked(sleepBox),lod1Sleep:!!sleepBox&&!lodBlocked(sleepBox),
    collisionEntry:room.id==='main'?!!sleeping&&!colliderFailures.length:null,lod1Entry:room.id==='main'?!!sleeping&&!lodFailures.length:null,
    walkingEnvelope:walkSize,sleepingEnvelope:sleepPose.size,stagingZ,pathFailures,colliderFailures,lodFailures});
  }
  report.rooms.push(roomResult);
 }
 results.push(report);for(const m of [mesh,colliderMesh,lodMesh]){m.geometry.dispose();m.material.dispose();}
 console.log(JSON.stringify({id:report.id,rooms:report.rooms.map(r=>({id:r.id,profiles:r.profiles.map(p=>({animal:p.animal,sleep:p.sleep,walk:p.walkToSleep,failures:p.pathFailures.length,anchor:p.sleeping?.anchor}))}))}));
}
fs.writeFileSync(`${base}/access-check.json`,JSON.stringify({method:'Conservative animated-pose AABBs against actual mesh triangles; 33 entrance corridor samples at interior floor elevation after a deck/sill hop; .055m foot contact tolerance. Sleep AABBs checked separately. Settling transitions and upper jump route remain unvalidated.',models:results},null,2)+'\n');
if(results.some(h=>h.rooms.some(r=>r.profiles.some(p=>!p.sleep||p.walkToSleep===false||!p.collisionSleep||!p.lod1Sleep||p.collisionEntry===false||p.lod1Entry===false))))process.exitCode=1;
