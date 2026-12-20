// Meshy cup geometry + existing Meshy rice/scallion components, normalized for drinks.
// External dependencies: @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp.
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {weld,prune,dedup,simplify,textureCompress} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),base=process.cwd()+'/';await MeshoptSimplifier.ready;
const bounds=(p,ids=Array.from({length:p.getCount()},(_,i)=>i))=>({min:[0,1,2].map(a=>Math.min(...ids.map(i=>p.getElement(i,[])[a]))),max:[0,1,2].map(a=>Math.max(...ids.map(i=>p.getElement(i,[])[a])))});
const quantile=(v,q)=>v.sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*q))];
async function cup(name,height){
 const doc=await io.read(base+'docs/food-remake/meshy-'+name+'/original.glb'),prim=doc.getRoot().listMeshes()[0].listPrimitives()[0],P=prim.getAttribute('POSITION'),N=prim.getAttribute('NORMAL'),I=prim.getIndices();
 const box=bounds(P),center=box.min.map((v,a)=>(v+box.max[a])/2),scale=[.17/Math.max(box.max[0]-box.min[0],box.max[2]-box.min[2]),height/(box.max[1]-box.min[1]),.17/Math.max(box.max[0]-box.min[0],box.max[2]-box.min[2])];
 for(let i=0;i<P.getCount();i++){
  const [x,y,z]=P.getElement(i,[]);P.setElement(i,[(x-center[0])*scale[0],(y-box.min[1])*scale[1]-.055,(z-center[2])*scale[2]]);
  const n=N.getElement(i,[]).map((v,a)=>v/scale[a]),l=Math.hypot(...n);N.setElement(i,n.map(v=>v/l));
 }
 const bottom=-.055,tip=height-.055,kept=[];let removed=0;
 for(let i=0;i<I.getCount();i+=3){
  const ids=[0,1,2].map(j=>I.getScalar(i+j)),vs=ids.map(i=>P.getElement(i,[])),ns=ids.map(i=>N.getElement(i,[]));
  const y=vs.reduce((s,v)=>s+v[1],0)/3,x=vs.reduce((s,v)=>s+v[0],0)/3,z=vs.reduce((s,v)=>s+v[2],0)/3,ny=ns.reduce((s,v)=>s+v[1],0)/3;
  if(y>tip-.018&&Math.hypot(x,z)<.063&&ny>.65){removed++;continue}
  kept.push(...ids);
 }
 I.setArray(new Uint32Array(kept));
 const floors=[];for(let i=0;i<P.getCount();i++){const v=P.getElement(i,[]),n=N.getElement(i,[]);if(v[1]<bottom+height*.28&&n[1]>.7)floors.push(v[1])}
 const floor=Math.max(bottom+.006,Math.min(bottom+height*.18,floors.length?quantile(floors,.7):bottom+.012));
 const profile=[];
 for(let bin=0;bin<=12;bin++){
  const y=floor+.002+(tip-.008-floor-.002)*bin/12,inner=[],shell=[];
  for(let i=0;i<P.getCount();i++){
   const v=P.getElement(i,[]),n=N.getElement(i,[]),r=Math.hypot(v[0],v[2]);if(Math.abs(v[1]-y)>height*.065||Math.abs(n[1])>.75||r<.01)continue;
   shell.push(r);if((n[0]*v[0]+n[2]*v[2])/r<-.3)inner.push(r);
  }
  const values=inner.length?inner:shell;
  const radius=values.length?quantile(values,.35)-(inner.length?.0015:.003):null;
  profile.push([y,radius===null?null:Math.max(.015,radius)]);
 }
 for(let i=0;i<profile.length;i++)if(profile[i][1]===null){
  let a=i-1,b=i+1;while(a>=0&&profile[a][1]===null)a--;while(b<profile.length&&profile[b][1]===null)b++;
  profile[i][1]=a>=0&&b<profile.length?profile[a][1]+(profile[b][1]-profile[a][1])*(profile[i][0]-profile[a][0])/(profile[b][0]-profile[a][0]):a>=0?profile[a][1]:b<profile.length?profile[b][1]:.06;
 }
 const rimValues=[];for(let i=0;i<P.getCount();i++){const v=P.getElement(i,[]);if(v[1]>tip-.009)rimValues.push(Math.hypot(v[0],v[2]))}
 const extras={profile,cupHeight:height,grip:.055,rimRadius:quantile(rimValues,.7),tip,floor};
 if(name==='sikhye')prim.getMaterial().setBaseColorTexture(null).setBaseColorFactor([.98,.99,1,.2]).setAlphaMode('BLEND').setRoughnessFactor(.2);
 for(const node of doc.getRoot().listNodes())if(node.getMesh()){node.setName(name+'-cup').setExtras(extras);node.getMesh().setName(name+'-cup')}
 await doc.transform(weld(),prune(),dedup(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:90}));
 await io.write(base+'assets/models/'+name+'.glb',doc);console.log(name,JSON.stringify({...extras,removedCapTriangles:removed}));
}
async function garnishes(){
 const doc=await io.read(base+'docs/food-remake/meshy-tteokbokki-piece/original.glb'),source=doc.getRoot().listMeshes()[0].listPrimitives()[0],P=source.getAttribute('POSITION'),N=source.getAttribute('NORMAL'),I=source.getIndices();
 const parent=Array.from({length:P.getCount()},(_,i)=>i),seen=new Map();
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
 for(let i=0;i<P.getCount();i++){const key=P.getElement(i,[]).map(v=>v.toFixed(5)).join(',');if(seen.has(key))parent[root(i)]=root(seen.get(key));else seen.set(key,i)}
 for(let i=0;i<I.getCount();i+=3){const a=root(I.getScalar(i));parent[root(I.getScalar(i+1))]=a;parent[root(I.getScalar(i+2))]=a}
 const groups=new Map();for(let i=0;i<P.getCount();i++){const r=root(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i)}
 const parts=[...groups.entries()].sort((a,b)=>b[1].length-a[1].length).slice(0,3),scene=doc.getRoot().listScenes()[0];for(const n of scene.listChildren())scene.removeChild(n);
 for(const [part,[r,ids]]of parts.entries()){
  const box=bounds(P,ids),size=box.max.map((v,a)=>v-box.min[a]),center=box.min.map((v,a)=>(v+box.max[a])/2),target=part===0?[.0075,.0028,.0028]:[.010,.0025,.008],scale=target.map((v,a)=>v/size[a]);
  for(const i of ids){P.setElement(i,P.getElement(i,[]).map((v,a)=>(v-center[a])*scale[a]));const n=N.getElement(i,[]).map((v,a)=>v/scale[a]),l=Math.hypot(...n);N.setElement(i,n.map(v=>v/l))}
  const kept=[];for(let i=0;i<I.getCount();i+=3)if(root(I.getScalar(i))===r)for(let j=0;j<3;j++)kept.push(I.getScalar(i+j));
  const name=part===0?'sikhye-rice':'broth-scallion-'+part,p=doc.createPrimitive();for(const semantic of source.listSemantics())p.setAttribute(semantic,source.getAttribute(semantic));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(P.getBuffer()));
  p.setMaterial(part===0?doc.createMaterial('cooked-white-rice').setBaseColorFactor([1,.94,.79,1]).setRoughnessFactor(.65):source.getMaterial());
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
 }
 await doc.transform(weld(),prune(),dedup(),simplify({simplifier:MeshoptSimplifier,ratio:.12,error:.004}),prune(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[512,512],quality:90}));
 await io.write(base+'assets/models/drink-garnishes.glb',doc);console.log('Meshy rice and scallions prepared');
}
for(const [name,height]of [['sikhye',.22],['eomuk-soup',.20]])await cup(name,height);
await garnishes();
