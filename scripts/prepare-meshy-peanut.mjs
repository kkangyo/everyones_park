// Prepare Meshy-generated peanut bread for the game: extract the paper bag,
// compress textures, and slice the generated bread for its bitten state.
// Run from the repository root. External tools (same as optimize-bungeoppang.mjs):
// @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions sharp
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,prune,weld,textureCompress} from '@gltf-transform/functions';
import sharp from 'sharp';
const base=process.cwd()+'/';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const bag=await io.read(base+'docs/food-remake/meshy-peanut/bag-original.glb');
const p=bag.getRoot().listMeshes()[0].listPrimitives()[0],pos=p.getAttribute('POSITION'),idx=p.getIndices();
const parent=Array.from({length:pos.getCount()},(_,i)=>i),seen=new Map();
function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
for(let i=0;i<pos.getCount();i++){let key=pos.getElement(i,[]).map(x=>x.toFixed(5)).join(',');if(seen.has(key))parent[root(i)]=root(seen.get(key));else seen.set(key,i)}
for(let i=0;i<idx.getCount();i+=3){const a=root(idx.getScalar(i));parent[root(idx.getScalar(i+1))]=a;parent[root(idx.getScalar(i+2))]=a}
const groups=new Map();for(let i=0;i<pos.getCount();i++){let r=root(i);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(i)}
const largest=[...groups.entries()].sort((a,b)=>b[1].length-a[1].length)[0][0];
const kept=[];for(let i=0;i<idx.getCount();i+=3)if(root(idx.getScalar(i))===largest)for(let j=0;j<3;j++)kept.push(idx.getScalar(i+j));
idx.setArray(new Uint32Array(kept));bag.getRoot().listMeshes()[0].setName('meshy-kraft-bag');
await bag.transform(weld(),prune(),dedup(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:90}));
await io.write(base+'assets/models/peanut-bread-bag.glb',bag);
const whole=await io.read(base+'docs/food-remake/meshy-peanut/piece-original.glb');
whole.getRoot().listMeshes()[0].setName('meshy-peanut-waffle');
await whole.transform(dedup(),prune(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:90}));
await io.write(base+'assets/models/peanut-bread.glb',whole);
// Slice the generated bread at the waist, retaining its crust, UVs and lower lobe.
const half=await io.read(base+'assets/models/peanut-bread.glb'),prim=half.getRoot().listMeshes()[0].listPrimitives()[0];
const attrs=['POSITION','NORMAL','TEXCOORD_0'],src=attrs.map(a=>prim.getAttribute(a)),ind=prim.getIndices();
const output=attrs.map(()=>[]),boundary=[];
const vertex=i=>src.map(a=>a.getElement(i,[]));
function mix(a,b,t){return a.map((v,k)=>v.map((x,j)=>x+(b[k][j]-x)*t))}
function push(v){v.forEach((a,k)=>output[k].push(...a))}
for(let i=0;i<ind.getCount();i+=3){
 const tri=[0,1,2].map(j=>vertex(ind.getScalar(i+j))),poly=[],cross=[];
 for(let j=0;j<3;j++){
  const a=tri[j],b=tri[(j+1)%3],ya=a[0][1],yb=b[0][1];
  if(ya<=0)poly.push(a);
  if((ya<=0)!==(yb<=0)){const v=mix(a,b,-ya/(yb-ya));poly.push(v);cross.push(v[0])}
 }
 for(let j=1;j+1<poly.length;j++)[poly[0],poly[j],poly[j+1]].forEach(push);
 if(cross.length===2)boundary.push(cross);
}
attrs.forEach((a,k)=>prim.setAttribute(a,half.createAccessor().setType(k===2?'VEC2':'VEC3').setArray(new Float32Array(output[k])).setBuffer(src[0].getBuffer())));prim.setIndices(null);
// The cut face is bounded by the actual Meshy waist, rather than a substitute bread shape.
const unique=new Map();for(const seg of boundary)for(const v of seg)unique.set(v.map(x=>x.toFixed(6)).join(','),v);
const ring=[...unique.values()].sort((a,b)=>Math.atan2(a[2],a[0])-Math.atan2(b[2],b[0]));const caps=[],norms=[];
for(let i=0;i<ring.length;i++)for(const v of [[0,0,0],ring[(i+1)%ring.length],ring[i]]){caps.push(...v);norms.push(0,1,0)}
const material=half.createMaterial('baked-crumb').setBaseColorFactor([.88,.66,.36,1]).setRoughnessFactor(1).setDoubleSided(true);
const cap=half.createPrimitive().setAttribute('POSITION',half.createAccessor().setType('VEC3').setArray(new Float32Array(caps)).setBuffer(src[0].getBuffer())).setAttribute('NORMAL',half.createAccessor().setType('VEC3').setArray(new Float32Array(norms)).setBuffer(src[0].getBuffer())).setMaterial(material);
half.getRoot().listMeshes()[0].addPrimitive(cap).setName('meshy-peanut-waffle-half');
await half.transform(weld(),prune(),dedup());await io.write(base+'assets/models/peanut-bread-half.glb',half);
console.log(JSON.stringify({bagComponents:groups.size,bagTriangles:kept.length/3,wholeTriangles:ind.getCount()/3,halfTriangles:output[0].length/9,cutBoundary:ring.length}));
