// Approved mackerel reference v2 -> Meshy quadruped rig, with included walk/run.
// No network calls. Run from repo root using the external glTF tool environment.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const {Rig,THREE:T}=await import(pathToFileURL(path.resolve('scripts/lib/norwegian-forest-cat-rig.mjs')));
const input='docs/park-cats/mackerel-tabby-v1',output='assets/models/cat-mackerel-tabby-rigged-v1.glb';
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(`${input}/meshy-rigged.glb`),r=new Rig(doc),root=doc.getRoot(),buffer=root.listBuffers()[0];
const nodeOf=new Map([...r.objects].map(([n,o])=>[o,n]));
const acc=(type,data)=>doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
const manifest={sourceReference:'docs/park-cats/references/mackerel-tabby-gray-reference-v2.png',output,joints:r.joints.length,clips:{}};
for(const name of ['hips','chest','head','neck1','neck2',...['L','R'].flatMap(s=>['frontUpr','frontLwr','frontHorselink','frontFoot','frontToe','rearUpr','rearLwr','rearHorselink','rearFoot','rearToe'].map(n=>`${n}.${s}`))])if(!r.byName.has(name))throw Error(`Missing anatomical joint ${name}`);
for(const v of r.verts){if(v.j.some(i=>i>=r.joints.length)||Math.abs(v.w.reduce((a,b)=>a+b,0)-1)>.001)throw Error('Invalid skin weights')}
r.reset();r.update();const initialCenter=r.world('hips').add(r.world('chest')).multiplyScalar(.5);initialCenter.y=0;
const sources=[['stand',null],['walk',`${input}/meshy-walk.glb`],['run',`${input}/meshy-run.glb`]];
for(const [name,file] of sources){
  const source=file?new Rig(await io.read(file)):null,clip=source?.doc.getRoot().listAnimations()[0];
  const duration=clip?Math.max(...clip.listSamplers().map(s=>s.getInput().getMax([])[0])):3;
  const frames=clip?Math.max(2,Math.round(duration*90)):2,times=[],data=new Map(r.joints.map(j=>[j,{p:[],q:[]}]));
  let anchor=null,lowest=Infinity,maxGroundFix=0;
  for(let f=0;f<=frames;f++){
    if(source){source.pose(clip,(f%frames)*duration/frames);r.copyFrom(source)}else{r.reset();r.update()}
    const hips=r.world('hips');if(!anchor)anchor=hips.clone();r.moveRoot(new T.Vector3(anchor.x-hips.x,0,anchor.z-hips.z));
    const min=r.skinMin(),correction=name==='run'?Math.max(0,-min):-min;maxGroundFix=Math.max(maxGroundFix,Math.abs(correction));r.moveRoot(new T.Vector3(0,correction,0));lowest=Math.min(lowest,r.skinMin());
    for(const j of r.joints){const out=data.get(j),q=j.quaternion.toArray();if(out.q.length&&q.reduce((s,v,i)=>s+v*out.q[out.q.length-4+i],0)<0)q.forEach((v,i)=>q[i]=-v);out.p.push(...j.position.toArray());out.q.push(...q)}
    times.push(duration*f/frames);
  }
  const animation=doc.createAnimation(name),time=acc('SCALAR',times);
  for(const [joint,v] of data)for(const [p,t,values] of [['translation','VEC3',v.p],['rotation','VEC4',v.q]]){
    const sampler=doc.createAnimationSampler().setInput(time).setOutput(acc(t,values)).setInterpolation('LINEAR');animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodeOf.get(joint)).setTargetPath(p).setSampler(sampler));
  }
  manifest.clips[name]={duration,frames,lowest,maxGroundFix};
}
// Recenter the source without changing the approved shape or its bind matrices.
const scene=root.getDefaultScene(),children=scene.listChildren().slice(),wrapper=doc.createNode('MackerelTabbyRig').setTranslation([-initialCenter.x,0,-initialCenter.z]);
for(const child of children){scene.removeChild(child);wrapper.addChild(child)}scene.addChild(wrapper);
for(const m of root.listMaterials())m.setMetallicFactor(0).setRoughnessFactor(.9);
await doc.transform(prune(),textureCompress({encoder:sharp,targetFormat:'jpeg',resize:[1024,1024],quality:92,slots:/baseColorTexture/}));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await io.write(output,doc);manifest.bytes=fs.statSync(output).size;
manifest.triangles=root.listMeshes().reduce((n,m)=>n+m.listPrimitives().reduce((a,p)=>a+(p.getIndices()?.getCount()??p.getAttribute('POSITION').getCount())/3,0),0);
manifest.bones=r.joints.map(j=>({name:j.name,parent:j.parent.name}));console.log(JSON.stringify(manifest,null,2));
