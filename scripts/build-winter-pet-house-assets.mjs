// ASSET_TOOL_ROOT=/path/to/gltf-tools node scripts/build-winter-pet-house-assets.mjs
// Keep the Meshy originals; package meter-scale GLBs and explicit interaction anchors.
import fs from 'node:fs';
import {loadTools,collisionMesh,triangleCount} from './lib/pet-house-tools.mjs';
const tools=await loadTools();
const {io,THREE:T,getBounds,transformMesh,weld,dedup,prune,simplify,textureCompress,meshopt,
  MeshoptEncoder,MeshoptSimplifier,sharp}=tools;
const base='output/meshy-pet-houses-winter-models-v1';
const specs=[
 {id:'01-woodland-cabin',label:'숲속 오두막',width:2.6,rooms:[{x:0,z:0,entryZ:.76,species:['cat','dog']}]},
 {id:'02-mushroom-house',label:'버섯 하우스',width:3.1,rooms:[{x:.20,z:.62,entryZ:1.12,species:['cat','small-dog']}]},
 {id:'03-pebble-house',label:'조약돌 하우스',width:2.8,rooms:[{x:0,z:.24,entryZ:.78,species:['cat','dog']}]},
 {id:'04-camper-house',label:'미니 캠핑카',width:2.9,rooms:[{x:.30,z:0,entryZ:.64,species:['cat','dog']}]},
 {id:'05-log-house',label:'통나무 아지트',width:3.4,rooms:[{x:-.53,z:.20,entryZ:.88,species:['cat','small-dog']},{x:.93,z:-.75,entryZ:.12,upper:true,species:['cat']}]},
 {id:'06-leaf-house',label:'나뭇잎 하우스',width:2.8,rooms:[{x:.12,z:0,entryZ:.58,species:['cat','dog']}]},
];
const rounded=v=>v.map(n=>Math.round(n*10000)/10000);

function measureRoom(doc,spec,room,index){
 const mesh=collisionMesh(doc,T),bounds=mesh.geometry.boundingBox;
 const ray=new T.Raycaster(),origin=new T.Vector3(),direction=new T.Vector3();
 const hit=(p,dir)=>{ray.set(origin.fromArray(p),direction.fromArray(dir));return ray.intersectObject(mesh,false)[0]?.point.clone()??null};
 const startY=bounds.max.y*(room.upper?.70:.45);
 const floor=hit([room.x,startY,room.z],[0,-1,0]);
 if(!floor)throw Error(`${spec.id}: room ${index} has no support floor`);
 const floorY=floor.y;
 const center=[room.x,floorY+.28,room.z];
 const left=hit(center,[-1,0,0]),right=hit(center,[1,0,0]),back=hit(center,[0,0,-1]);
 const ceiling=hit([room.x,floorY+.03,room.z],[0,1,0]);
 if(!left||!right||!back||!ceiling)throw Error(`${spec.id}: room ${index} is not enclosed on expected sides`);
 const entryStart=[room.x,floorY+.28,bounds.max.z+.2];
 const entryBack=hit(entryStart,[0,0,-1]);
 const available={width:right.x-left.x,height:ceiling.y-floorY,depth:room.entryZ-back.z};
 const entryZ=room.entryZ;
 const sleep=[room.x,floorY+.008,room.z];
 const approach=[room.x,0,bounds.max.z+.65];
 const deck=[room.x,floorY+.008,bounds.max.z+.05];
 const threshold=[room.x,floorY+.008,entryZ];
 const result={id:index===0?'main':'upper',species:room.species,
  anchors:{approach:rounded(approach),deck:rounded(deck),entry:rounded(threshold),sleep:rounded(sleep)},
  floorY:rounded([floorY])[0],ceilingY:rounded([ceiling.y])[0],
  innerWalls:{left:rounded([left.x])[0],right:rounded([right.x])[0],back:rounded([back.z])[0]},
  measuredClearance:Object.fromEntries(Object.entries(available).map(([k,v])=>[k,Math.round(v*1000)/1000])),
  traversal:room.upper?'jump-via-stump':'hop-onto-deck-then-walk',
  frontRayReachesRear:!!entryBack&&Math.abs(entryBack.z-back.z)<.14,
  sleepingYaw:room.upper?0:Math.PI/2,capacity:1,
  route:room.upper?[]:[rounded(approach),rounded(deck),rounded(threshold),rounded(sleep)],
 };
 mesh.geometry.dispose();mesh.material.dispose();return result;
}

function addAnchors(doc,metadata){
 const scene=doc.getRoot().getDefaultScene();
 const root=doc.createNode('PetHouseInteraction').setExtras({schemaVersion:1,unit:'meter',forward:'+Z',rooms:metadata.rooms});
 for(const room of metadata.rooms){
  const group=doc.createNode('room_'+room.id).setExtras({species:room.species,capacity:1,traversal:room.traversal});
  for(const [name,pos]of Object.entries(room.anchors))group.addChild(doc.createNode(`${room.id}_${name}`).setTranslation(pos));
  root.addChild(group);
 }
 scene.addChild(root);
}

fs.mkdirSync('assets/models',{recursive:true});
const catalog=[];
for(const spec of specs){
 const input=`${base}/${spec.id}/meshy-original.glb`,doc=await io.read(input),root=doc.getRoot();
 const before={bytes:fs.statSync(input).size,triangles:triangleCount(doc)};
 const bounds=getBounds(root.getDefaultScene()),scale=spec.width/(bounds.max[0]-bounds.min[0]);
 const matrix=new T.Matrix4().makeScale(scale,scale,scale);
 matrix.setPosition(-(bounds.min[0]+bounds.max[0])*scale/2,-bounds.min[1]*scale,-(bounds.min[2]+bounds.max[2])*scale/2);
 for(const mesh of root.listMeshes())transformMesh(mesh,matrix.toArray());
 for(const node of root.listNodes())if(node.getMesh())node.setName('PetHouse_'+spec.id.slice(3));
 for(const material of root.listMaterials())material.setMetallicFactor(0).setRoughnessFactor(.88);
 const stem=`pet-house-winter-${spec.id.slice(3)}`;
 const originalRooms=spec.rooms.map((r,i)=>measureRoom(doc,spec,r,i));
 await doc.transform(weld(),dedup(),simplify({simplifier:MeshoptSimplifier,ratio:Math.min(1,24000/before.triangles),error:.001,lockBorder:true}),prune());
 const rooms=spec.rooms.map((r,i)=>measureRoom(doc,spec,r,i));
 const metadata={id:spec.id,label:spec.label,source:'Meshy 7.1 / image-to-3d',
  reference:`../meshy-pet-houses-winter/${spec.id}-winter.png`,
  asset:`/models/${stem}.glb`,lod1:`/models/${stem}-lod1.glb`,unit:'meter',forward:'+Z',origin:'base-center',
  bounds:getBounds(root.getDefaultScene()),rooms,
  collision:{type:'triangle-mesh',asset:`/models/${stem}-collision.glb`,
   description:'Static concave triangle collision; do not replace with a single convex hull or whole-house box.'},
  occupancy:{perRoom:1,reserveBeforeApproach:true,releaseAfterExit:true},
  animation:{enter:'walk',elevatedEntry:'hop',settle:['sit','curl','sleep'],exit:['stretch','walk'],
   note:'Anchors are prepared. Park AI reservation and enter/sleep/exit state transitions are not installed.'},
  needsUpperRouteCalibration:rooms.some(r=>r.id==='upper'),
 };
 addAnchors(doc,metadata);
 await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:91,slots:/baseColorTexture/}),
  prune({keepExtras:true,keepLeaves:true}),dedup(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:14}));
 const output=`assets/models/${stem}.glb`;await io.write(output,doc);
 const optimized=await io.read(output),after={bytes:fs.statSync(output).size,triangles:triangleCount(optimized)};
 const rereadRooms=spec.rooms.map((r,i)=>measureRoom(optimized,spec,r,i));
 const comparison=rooms.map((r,i)=>({room:r.id,floorDelta:Math.abs(rereadRooms[i].floorY-r.floorY),
  frontRay:rereadRooms[i].frontRayReachesRear,originalFrontRay:originalRooms[i].frontRayReachesRear}));
 // A separate, uncompressed collision GLB has no textures or render materials.
 // It uses the full near geometry so narrow doors are never filled by a convex hull.
 const collider=await io.read(output);
 for(const material of collider.getRoot().listMaterials())material.dispose();
 for(const m of collider.getRoot().listMeshes())for(const p of m.listPrimitives()){
  p.setMaterial(null);for(const s of p.listSemantics())if(s!=='POSITION')p.setAttribute(s,null);
 }
 // NodeIO retains declared extensions; prune removes all texture payloads.
 const colliderBefore=triangleCount(collider);
 await collider.transform(prune({keepExtras:true,keepLeaves:true}),dedup(),weld(),
  simplify({simplifier:MeshoptSimplifier,ratio:Math.min(1,5000/colliderBefore),error:.002,lockBorder:false}),prune({keepExtras:true,keepLeaves:true}));
 for(const ext of collider.getRoot().listExtensionsUsed())ext.dispose();
 await io.write(`assets/models/${stem}-collision.glb`,collider);
 const lod=await io.read(output);
 await lod.transform(simplify({simplifier:MeshoptSimplifier,ratio:Math.min(1,8000/after.triangles),error:.002,lockBorder:false}),
  textureCompress({encoder:sharp,targetFormat:'webp',resize:[512,512],quality:87,slots:/baseColorTexture/}),prune({keepExtras:true,keepLeaves:true}));
 await io.write(`assets/models/${stem}-lod1.glb`,lod);
 const lodDoc=await io.read(`assets/models/${stem}-lod1.glb`);
 metadata.optimization={before,after,lod1:{bytes:fs.statSync(`assets/models/${stem}-lod1.glb`).size,triangles:triangleCount(lodDoc)},
  collision:{bytes:fs.statSync(`assets/models/${stem}-collision.glb`).size,triangles:triangleCount(collider)},
  texture:'1024 WebP quality 91 / LOD1 512 WebP',geometry:'meshopt, 16-bit position',comparison};
 fs.writeFileSync(`${base}/${spec.id}/interaction.json`,JSON.stringify(metadata,null,2)+'\n');
 catalog.push(metadata);
 console.log(JSON.stringify({id:spec.id,before,after,rooms:rooms.map(r=>({id:r.id,anchor:r.anchors.sleep,clearance:r.measuredClearance,front:r.frontRayReachesRear}))}));
}
fs.writeFileSync(`${base}/catalog.json`,JSON.stringify({schemaVersion:1,models:catalog},null,2)+'\n');
