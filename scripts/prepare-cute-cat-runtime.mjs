// Package the approved basic rigs for the game; preserve the source handoff files.
// Run from repo root with the project's external glTF tool dependencies.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,
});
for(const [name,target] of [['tuxedo','cat-tuxedo'],['cocoa','cat-cocoa-bicolor'],['silver','cat-silver-shaded']]){
  const input=`docs/park-cats/basic-rigs-v1/cat-${name}-basic.glb`,output=`assets/models/${target}.glb`;
  const doc=await io.read(input);
  for(const clip of ['stand','walk','run'])if(!doc.getRoot().listAnimations().some(a=>a.getName()===clip))throw Error(`${input}: missing ${clip}`);
  await doc.transform(prune(),textureCompress({encoder:sharp,targetFormat:'jpeg',resize:[1024,1024],quality:92,slots:/baseColorTexture/}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await io.write(output,doc);
  console.log(JSON.stringify({input,output,sourceBytes:fs.statSync(input).size,bytes:fs.statSync(output).size,clips:doc.getRoot().listAnimations().map(a=>a.getName())}));
}
