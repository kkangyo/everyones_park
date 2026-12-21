// Lossless Meshopt compression for the five dogs loaded by the game.
// Run from repo root with the same external tool dependencies as the asset builder.
// node <tool-directory>/optimize-animal-glbs.mjs [model names without .glb]
// Meshes, skin weights, morphs, clips and textures are compared after decoding.
import { NodeIO, Format } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const names=process.argv.slice(2);
if(!names.length)names.push('dog-shiba','dog-retriever','dog-corgi','dog-dalmatian','dog-golden-puppy-animated-v1');
const backup=fs.mkdtempSync(path.join(os.tmpdir(),'onepark-animal-originals-'));
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function accessor(a){return a?{type:a.getType(),normalized:a.getNormalized(),values:Buffer.from(bytes(a.getArray()))}:null}
function triangles(a){
  if(!a)return null;
  const v=a.getArray(),out=new Uint32Array(v.length);
  for(let i=0;i<v.length;i+=3){const t=[v[i],v[i+1],v[i+2]],start=t.indexOf(Math.min(...t));for(let j=0;j<3;j++)out[i+j]=t[(start+j)%3]}
  return Buffer.from(bytes(out));
}
function snapshot(doc){
  const r=doc.getRoot(),attributes=p=>Object.fromEntries(p.listSemantics().sort().map(s=>[s,accessor(p.getAttribute(s))]));
  return {
    meshes:r.listMeshes().map(m=>({name:m.getName(),weights:m.getWeights(),extras:m.getExtras(),primitives:m.listPrimitives().map(p=>({
      mode:p.getMode(),indices:triangles(p.getIndices()),attributes:attributes(p),
      targets:p.listTargets().map(t=>({name:t.getName(),attributes:attributes(t)}))
    }))})),
    nodes:r.listNodes().map(n=>({name:n.getName(),matrix:n.getMatrix(),weights:n.getWeights(),children:n.listChildren().map(c=>c.getName())})),
    skins:r.listSkins().map(s=>({joints:s.listJoints().map(j=>j.getName()),bind:accessor(s.getInverseBindMatrices())})),
    animations:r.listAnimations().map(a=>({name:a.getName(),channels:a.listChannels().map(c=>({node:c.getTargetNode().getName(),path:c.getTargetPath(),
      interpolation:c.getSampler().getInterpolation(),input:accessor(c.getSampler().getInput()),output:accessor(c.getSampler().getOutput())}))})),
    textures:r.listTextures().map(t=>({mime:t.getMimeType(),image:Buffer.from(t.getImage())})),
    materials:r.listMaterials().map(m=>({name:m.getName(),color:m.getBaseColorFactor(),metallic:m.getMetallicFactor(),roughness:m.getRoughnessFactor(),alpha:m.getAlphaMode(),doubleSided:m.getDoubleSided()}))
  };
}
const report=[];
async function encode(doc,externalImages){
  if(!externalImages)return io.writeBinary(doc);
  // Three older dogs share external fur maps. Preserve those URLs instead
  // of embedding the same 3.65 MB texture pair in each compressed dog.
  const packed=await io.writeJSON(doc,{format:Format.GLTF}),json=packed.json;
  const data=packed.resources[json.buffers[0].uri];
  assert.ok(data,'missing main buffer');
  assert.equal(json.buffers.filter(b=>b.uri).length,1,'expected one real buffer');
  delete json.buffers[0].uri;
  const text=Buffer.from(JSON.stringify(json)),jsonBytes=Buffer.alloc(Math.ceil(text.length/4)*4,32),bin=Buffer.alloc(Math.ceil(data.length/4)*4);
  text.copy(jsonBytes);Buffer.from(data).copy(bin);
  const out=Buffer.alloc(28+jsonBytes.length+bin.length);
  out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
  out.writeUInt32LE(jsonBytes.length,12);out.writeUInt32LE(0x4e4f534a,16);jsonBytes.copy(out,20);
  out.writeUInt32LE(bin.length,20+jsonBytes.length);out.writeUInt32LE(0x004e4942,24+jsonBytes.length);bin.copy(out,28+jsonBytes.length);
  return out;
}
for(const name of names){
  if(!/^[a-z0-9-]+$/.test(name))throw Error(`Invalid model name: ${name}`);
  const file=`assets/models/${name}.glb`,original=fs.readFileSync(file),doc=await io.read(file),expected=snapshot(doc);
  const originalJSON=JSON.parse(original.subarray(20,20+original.readUInt32LE(12)).toString());
  // QUANTIZE here is the codec mode; no quantize() transform is applied.
  // Float positions, joint weights and animation values retain their exact bits.
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  const compressed=await encode(doc,originalJSON.images?.some(i=>i.uri));
  const candidate=`assets/models/.${name}-${process.pid}.glb`;
  try{
    fs.writeFileSync(candidate,compressed);
    assert.deepEqual(snapshot(await io.read(candidate)),expected,`${name}: decoded model changed`);
  }finally{fs.rmSync(candidate,{force:true})}
  const used=compressed.length<original.length;
  if(used){fs.writeFileSync(path.join(backup,`${name}.glb`),original);fs.writeFileSync(file,compressed)}
  report.push({name,before:original.length,after:used?compressed.length:original.length,savedPercent:used?+(100*(1-compressed.length/original.length)).toFixed(1):0});
}
console.log(JSON.stringify({backup,models:report,totalBefore:report.reduce((s,r)=>s+r.before,0),totalAfter:report.reduce((s,r)=>s+r.after,0)},null,2));
