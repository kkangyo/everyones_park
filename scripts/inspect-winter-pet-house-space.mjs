import fs from 'node:fs';
import {loadTools,collisionMesh} from './lib/pet-house-tools.mjs';
const {io,THREE:T,getBounds,transformMesh}=await loadTools();
const base='output/meshy-pet-houses-winter-models-v1';
for(const name of fs.readdirSync(base).filter(n=>/^0\d-/.test(n))){
 const d=await io.read(`${base}/${name}/meshy-original.glb`),b=getBounds(d.getRoot().getDefaultScene());
 const scale=(name.includes('log-house')?3.4:2.6)/(b.max[0]-b.min[0]);
 const matrix=new T.Matrix4().makeScale(scale,scale,scale);matrix.setPosition(-(b.min[0]+b.max[0])*scale/2,-b.min[1]*scale,-(b.min[2]+b.max[2])*scale/2);
 for(const m of d.getRoot().listMeshes())transformMesh(m,matrix.toArray());
 const mesh=collisionMesh(d,T),box=mesh.geometry.boundingBox,ray=new T.Raycaster();
 const hit=(p,v)=>{ray.set(new T.Vector3(...p),new T.Vector3(...v));return ray.intersectObject(mesh,false)[0]?.point.toArray()??null};
 const h=box.max.y,rows=[];
 for(const x of [-.8,-.4,0,.4,.8]){
  const floor=hit([x,h*.5,0],[0,-1,0]);
  rows.push({x,floor:floor?.[1],frontDepth:[.2,.35,.5].map(y=>hit([x,h*y,box.max.z+.1],[0,0,-1])?.[2])});
 }
 console.log(JSON.stringify({name,size:box.getSize(new T.Vector3()).toArray(),rows}));
}
