// Extract Meshy's fish-cake and bamboo parts, retain the skewer while eating,
// and bake the hand coordinates. Requires the same packages as optimize-bungeoppang.mjs.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {weld,prune,dedup,textureCompress} from '@gltf-transform/functions';
import sharp from 'sharp';
const base=process.cwd()+'/',io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc=await io.read(base+'docs/food-remake/meshy-eomuk/original.glb');
const source=doc.getRoot().listMeshes()[0].listPrimitives()[0],p=source.getAttribute('POSITION'),n=source.getAttribute('NORMAL'),indices=source.getIndices();
const parent=Array.from({length:p.getCount()},(_,i)=>i),seen=new Map();
function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
for(let i=0;i<p.getCount();i++){const key=p.getElement(i,[]).map(x=>x.toFixed(5)).join(',');if(seen.has(key))parent[root(i)]=root(seen.get(key));else seen.set(key,i)}
for(let i=0;i<indices.getCount();i+=3){const a=root(indices.getScalar(i));parent[root(indices.getScalar(i+1))]=a;parent[root(indices.getScalar(i+2))]=a}
const groups=new Map();for(let i=0;i<p.getCount();i++){const r=root(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i)}
const parts=[...groups.entries()].sort((a,b)=>b[1].length-a[1].length),fishRoot=parts[0][0];
const woods=parts.slice(1).flatMap(([,ids])=>ids);
if(parts.length!==3||!woods.length)throw Error('Expected Meshy fish cake plus upper and lower bamboo parts');
const bounds=ids=>({min:[0,1,2].map(a=>Math.min(...ids.map(i=>p.getElement(i,[])[a]))),max:[0,1,2].map(a=>Math.max(...ids.map(i=>p.getElement(i,[])[a]))) });
const woodBounds=bounds(woods),lower=parts.slice(1).sort((a,b)=>bounds(a[1]).min[1]-bounds(b[1]).min[1])[0],lowerBounds=bounds(lower[1]);
const upper=parts.slice(1).find(a=>a[0]!==lower[0]),upperBounds=bounds(upper[1]);
// Extend the generated handle through the previously occluded region; keep the
// original pointed top. No replacement cylinder or newly modelled food geometry.
const stretch=(upperBounds.min[1]+.009-lowerBounds.min[1])/(lowerBounds.max[1]-lowerBounds.min[1]);
for(const i of lower[1]){
 const v=p.getElement(i,[]);v[1]=lowerBounds.min[1]+(v[1]-lowerBounds.min[1])*stretch;p.setElement(i,v);
 const normal=n.getElement(i,[]);normal[1]/=stretch;const length=Math.hypot(...normal);n.setElement(i,normal.map(v=>v/length));
}
const scale=.37/(woodBounds.max[1]-woodBounds.min[1]),cx=(woodBounds.min[0]+woodBounds.max[0])/2,cz=(woodBounds.min[2]+woodBounds.max[2])/2;
for(let i=0;i<p.getCount();i++){const [x,y,z]=p.getElement(i,[]);p.setElement(i,[(x-cx)*scale,(y-woodBounds.min[1])*scale-.04,(z-cz)*scale])}
const scene=doc.getRoot().listScenes()[0];for(const node of scene.listChildren())scene.removeChild(node);
for(const [name,isFish] of [['eomuk-fish-cake',true],['eomuk-skewer',false]]){
 const kept=[];for(let i=0;i<indices.getCount();i+=3)if((root(indices.getScalar(i))===fishRoot)===isFish)for(let j=0;j<3;j++)kept.push(indices.getScalar(i+j));
 const prim=doc.createPrimitive().setMaterial(source.getMaterial());for(const semantic of source.listSemantics())prim.setAttribute(semantic,source.getAttribute(semantic));
 prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(p.getBuffer()));
 scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
await doc.transform(weld(),prune(),dedup(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:90}));
await io.write(base+'assets/models/eomuk.glb',doc);
console.log(JSON.stringify({components:parts.length,fishVertices:parts[0][1].length,woodVertices:woods.length,height:.37,grip:.04,stretch}));
