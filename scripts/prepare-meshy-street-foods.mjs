// Prepare Meshy-generated trays, loose food pieces and wrapped hotteok.
// External dependencies match optimize-bungeoppang.mjs, plus meshoptimizer.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,weld,prune,simplify,textureCompress} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),base=process.cwd()+'/';
await MeshoptSimplifier.ready;
function bounds(p,ids=Array.from({length:p.getCount()},(_,i)=>i)){
 return {min:[0,1,2].map(a=>Math.min(...ids.map(i=>p.getElement(i,[])[a]))),max:[0,1,2].map(a=>Math.max(...ids.map(i=>p.getElement(i,[])[a])))};
}
function connected(p,index){
 const parent=Array.from({length:p.getCount()},(_,i)=>i),seen=new Map();
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
 for(let i=0;i<p.getCount();i++){const key=p.getElement(i,[]).map(v=>v.toFixed(5)).join(',');if(seen.has(key))parent[root(i)]=root(seen.get(key));else seen.set(key,i)}
 for(let i=0;i<index.getCount();i+=3){const a=root(index.getScalar(i));parent[root(index.getScalar(i+1))]=a;parent[root(index.getScalar(i+2))]=a}
 const groups=new Map();for(let i=0;i<p.getCount();i++){const r=root(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i)}
 return {groups:[...groups.entries()].sort((a,b)=>b[1].length-a[1].length),root};
}
function split(doc,source,parts){
 const scene=doc.getRoot().listScenes()[0];for(const n of scene.listChildren())scene.removeChild(n);
 for(const [name,ids]of parts){
  const p=doc.createPrimitive().setMaterial(source.getMaterial());
  for(const semantic of source.listSemantics())p.setAttribute(semantic,source.getAttribute(semantic));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ids)).setBuffer(source.getAttribute('POSITION').getBuffer()));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
 }
}
async function prepare(name){
 const doc=await io.read(base+'docs/food-remake/meshy-'+name+'/original.glb');
 const mesh=doc.getRoot().listMeshes()[0],prim=mesh.listPrimitives()[0],p=prim.getAttribute('POSITION'),n=prim.getAttribute('NORMAL'),idx=prim.getIndices(),box=bounds(p);
 const size=box.max.map((v,a)=>v-box.min[a]),center=box.min.map((v,a)=>(v+box.max[a])/2);
 const orient=v=>v;
 let rotate=orient,scale=[1,1,1],offset=[0,0,0],parts=null;
 if(name.endsWith('tray')){
  if(size[2]>size[0])rotate=([x,y,z])=>[z,y,-x];
  const lengths=size[2]>size[0]?[size[2],size[1],size[0]]:size;
  scale=[.34/lengths[0],.08/lengths[1],.235/lengths[2]];offset[1]=.04;
 }else if(name.endsWith('piece')){
  const axis=name.startsWith('tteokbokki')?size.indexOf(Math.max(...size)):size.indexOf(Math.min(...size));
  if(axis===0)rotate=([x,y,z])=>[-y,x,z];else if(axis===2)rotate=([x,y,z])=>[x,z,-y];
  const lengths=axis===0?[size[1],size[0],size[2]]:axis===2?[size[0],size[2],size[1]]:size;
  if(name.startsWith('tteokbokki'))scale.fill(.066/lengths[1]);
  else{const s=.058/Math.max(lengths[0],lengths[2]);scale=[s,.024/lengths[1],s]}
 }else{
  const {groups,root}=connected(p,idx);
  if(groups.length<2)throw Error('Wrapped hotteok must have a separate paper mesh: '+name);
  const paper=groups.slice(0,2).sort((a,b)=>bounds(p,a[1]).min[1]-bounds(p,b[1]).min[1])[0];
  const food=groups.filter(([r,ids])=>r!==paper[0]&&bounds(p,ids).max[1]>bounds(p,paper[1]).min[1]+.02).flatMap(([,ids])=>ids);
  const foodBox=bounds(p,food),paperBox=bounds(p,paper[1]),s=.24/(foodBox.max[0]-foodBox.min[0]);
  scale.fill(s);scale[2]*=name==='hotteok-seed'?.55:.65;offset[1]=-.055-(paperBox.min[1]-center[1])*s;
  const partIndices={food:[],paper:[]},foodRoots=new Set(food.map(root));
  for(let i=0;i<idx.getCount();i+=3){const r=root(idx.getScalar(i)),list=r===paper[0]?partIndices.paper:foodRoots.has(r)?partIndices.food:null;if(list)for(let j=0;j<3;j++)list.push(idx.getScalar(i+j))}
  parts=[[name+'-food',partIndices.food],[name+'-paper',partIndices.paper]];
  console.log(name,'connected parts',groups.length,'paper vertices',paper[1].length);
 }
 for(let i=0;i<p.getCount();i++){
  const v=rotate(p.getElement(i,[]).map((v,a)=>v-center[a]));p.setElement(i,v.map((v,a)=>v*scale[a]+offset[a]));
  const normal=rotate(n.getElement(i,[])).map((v,a)=>v/scale[a]),length=Math.hypot(...normal);n.setElement(i,normal.map(v=>v/length));
 }
 if(parts)split(doc,prim,parts);else{doc.getRoot().listNodes().filter(n=>n.getMesh()).forEach(n=>n.setName(name));mesh.setName(name)}
 const triangles=idx.getCount()/3,target=name==='tteokbokki-piece'?1500:name==='sundae-piece'?2200:null;
 await doc.transform(weld(),prune(),dedup());
 if(target)await doc.transform(simplify({simplifier:MeshoptSimplifier,ratio:Math.min(1,target/triangles),error:.002,lockBorder:true}),prune());
 await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:90}));
 await io.write(base+'assets/models/'+name+'.glb',doc);
 console.log(name,'prepared',JSON.stringify({scale,offset,triangles,target}));
}
for(const name of process.argv.slice(2).length?process.argv.slice(2):['tteokbokki-tray','tteokbokki-piece','sundae-tray','sundae-piece','hotteok-honey','hotteok-seed'])await prepare(name);
