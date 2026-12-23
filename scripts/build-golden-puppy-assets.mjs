// Run with the asset-tool dependencies used by build-tabby-cat-assets.mjs:
// copy this script into that dependency directory, then run from the repo root.
// Keeps Meshy source files intact. Produces the movement-review asset only.
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const dir = 'docs/park-dogs/golden-puppy-v1';
// PUPPY_OUT: 미리 보기용으로 다른 곳에 굽기
const output = process.env.PUPPY_OUT || 'assets/models/dog-golden-puppy-animated-v1.glb';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression])
  .registerDependencies({'meshopt.encoder':MeshoptEncoder});
const doc = await io.read(`${dir}/meshy-actions.glb`);
const root = doc.getRoot(), buffer = root.listBuffers()[0];
const nodes = new Map(root.listNodes().map(n => [n.getName(), n]));
const floatAccessor = (name, type, values) => doc.createAccessor(name).setType(type)
  .setArray(new Float32Array(values)).setBuffer(buffer);
const weightChannel = (animation, node, times, values) => {
  const sampler=doc.createAnimationSampler().setInput(floatAccessor('', 'SCALAR', times))
    .setOutput(floatAccessor('', 'SCALAR', values)).setInterpolation('LINEAR');
  animation.addSampler(sampler).addChannel(doc.createAnimationChannel()
    .setTargetNode(node).setTargetPath('weights').setSampler(sampler));
};
const names = {
  dog_idle: 'stand', dog_eat: 'eat', dog_dog_squat: 'sit',
  dog_petted_while_sitting: 'petted', dog_wag_tail: 'wag',
};
for (const animation of root.listAnimations()) {
  const name = names[animation.getName()];
  if (!name) throw new Error(`Unexpected Meshy animation ${animation.getName()}`);
  animation.setName(name);
}
// The library's "squat" is mostly a standing gesture. Use the settled seated
// pose from the actual seated-petting clip for the game's persistent sit.
const oldSit=root.listAnimations().find(a=>a.getName()==='sit');
const oldSamplers=new Set(oldSit.listSamplers());
for(const channel of oldSit.listChannels())channel.dispose();
for(const sampler of oldSamplers)sampler.dispose();oldSit.dispose();
const seatedSource=root.listAnimations().find(a=>a.getName()==='petted');
const sit=doc.createAnimation('sit');
for(const channel of seatedSource.listChannels()){
  const source=channel.getSampler(),times=source.getInput().getArray(),values=source.getOutput();
  let nearest=0;for(let i=1;i<times.length;i++)if(Math.abs(times[i]-2.4)<Math.abs(times[nearest]-2.4))nearest=i;
  const pose=values.getElement(nearest,[]),out=[];
  for(let f=0;f<=4;f++){
    const v=pose.slice();
    if(channel.getTargetNode().getName()==='head'&&channel.getTargetPath()==='rotation'){
      const a=Math.sin(f*Math.PI/2)*.035,s=Math.sin(a/2),c=Math.cos(a/2),[x,y,z,w]=v;
      v.splice(0,4,c*x+s*z,c*y+s*w,c*z-s*x,c*w-s*y);
    }
    out.push(...v);
  }
  const sampler=doc.createAnimationSampler().setInput(floatAccessor('','SCALAR',[0,.75,1.5,2.25,3]))
    .setOutput(floatAccessor('',values.getType(),out)).setInterpolation('LINEAR');
  sit.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(channel.getTargetNode())
    .setTargetPath(channel.getTargetPath()).setSampler(sampler));
}

// The export's "jaw" chain is located in the floppy ear, not the muzzle.
// Use a small lower-muzzle morph for chewing instead of rotating that chain.
const bodyNode = root.listNodes().find(n => n.getMesh());
const bodyMesh = bodyNode.getMesh(), body = bodyMesh.listPrimitives()[0];
const positions = body.getAttribute('POSITION'), count = positions.getCount();
const smooth = (a,b,x) => {const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
const chewDelta = new Float32Array(count*3);let chewVertices=0;
for(let i=0;i<count;i++){
  const [x,y,z]=positions.getElement(i,[]);
  const w=Math.max(0,1-Math.abs(x+.15)/.065)*smooth(.28,.30,y)*(1-smooth(.335,.35,y))*smooth(.18,.21,z);
  if(w>0){chewVertices++;chewDelta[i*3+1]=-.008*w;chewDelta[i*3+2]=.001*w;}
}
body.addTarget(doc.createPrimitiveTarget('Chew').setAttribute('POSITION',floatAccessor('Chew','VEC3',chewDelta)));
bodyMesh.setWeights([0]).setExtras({...bodyMesh.getExtras(),targetNames:['Chew']});
bodyNode.setWeights([0]);
for(const animation of root.listAnimations()){
  const duration=Math.max(...animation.listSamplers().map(s=>s.getInput().getMax([])[0]));
  const times=[],values=[],frames=Math.ceil(duration*30);
  for(let f=0;f<=frames;f++){const t=duration*f/frames;times.push(t);values.push(animation.getName()==='eat'?(0.5-0.5*Math.cos(t*Math.PI*2*3.5))*smooth(0,.25,t)*(1-smooth(duration-.25,duration,t)):0)}
  weightChannel(animation,bodyNode,times,values);
}

// Two curved eyelid shells, with four intermediate shapes so that the lids
// travel over the eyeballs rather than cutting straight through them.
// Coordinates are for this approved Meshy puppy, in the original bind space.
const eyes=[{center:[-.18874,.38258,.16754],radius:[.026,.0257,.0195]},
  {center:[-.10891,.37840,.16723],radius:[.0266,.0257,.0205]}];
const lidMaterial=doc.createMaterial('Golden puppy eyelids').setBaseColorFactor([.75,.40,.13,1])
  .setMetallicFactor(0).setRoughnessFactor(.95).setDoubleSided(true);
const creaseMaterial=doc.createMaterial('Closed eyelid crease').setBaseColorFactor([.09,.035,.012,1])
  .setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
const skin=bodyNode.getSkin(),headIndex=skin.listJoints().findIndex(n=>n.getName()==='head');
if(headIndex<0)throw new Error('Missing head joint');
const lidMesh=doc.createMesh('Blink eyelids').setWeights([0,0,0,0])
  .setExtras({targetNames:['Blink25','Blink50','Blink75','Blink100']});
for(const {center:c,radius:r} of eyes){
  const rows=14,cols=28,indices=[],normals=[],weights=[],joints=[];
  function surface(closed){
    const out=[];
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
      const theta=(.006+(Math.PI-.006)*closed)*y/rows,phi=-Math.PI/2+Math.PI*x/cols;
      out.push(c[0]+r[0]*Math.sin(phi)*Math.sin(theta),c[1]+r[1]*Math.cos(theta),c[2]+r[2]*Math.cos(phi)*Math.sin(theta));
    }
    return out;
  }
  const base=surface(0);
  for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
    const theta=.006*y/rows,phi=-Math.PI/2+Math.PI*x/cols;
    normals.push(Math.sin(phi)*Math.sin(theta),Math.cos(theta),Math.cos(phi)*Math.sin(theta));
    weights.push(1,0,0,0);joints.push(headIndex,0,0,0);
    if(y<rows&&x<cols){const a=y*(cols+1)+x,b=a+cols+1;indices.push(a,b,a+1,a+1,b,b+1)}
  }
  const primitive=doc.createPrimitive().setMaterial(lidMaterial)
    .setAttribute('POSITION',floatAccessor('Lid','VEC3',base))
    .setAttribute('NORMAL',floatAccessor('Lid normals','VEC3',normals))
    .setAttribute('JOINTS_0',doc.createAccessor().setType('VEC4').setArray(new Uint16Array(joints)).setBuffer(buffer))
    .setAttribute('WEIGHTS_0',floatAccessor('Lid weights','VEC4',weights))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)).setBuffer(buffer));
  for(const closed of [.25,.5,.75,1]){
    const pose=surface(closed),normalDelta=[];
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
      const i=(y*(cols+1)+x)*3,theta=(.006+(Math.PI-.006)*closed)*y/rows,phi=-Math.PI/2+Math.PI*x/cols;
      normalDelta.push(Math.sin(phi)*Math.sin(theta)-normals[i],Math.cos(theta)-normals[i+1],Math.cos(phi)*Math.sin(theta)-normals[i+2]);
    }
    primitive.addTarget(doc.createPrimitiveTarget(`Blink${closed*100}`)
      .setAttribute('POSITION',floatAccessor('', 'VEC3',pose.map((v,i)=>v-base[i])))
      .setAttribute('NORMAL',floatAccessor('', 'VEC3',normalDelta)));
  }
  lidMesh.addPrimitive(primitive);
  // A closed eye needs a visible meeting line, rather than a blank gold ball.
  // Keep this strip behind the eye until the last quarter of the blink.
  const line=[],lineClosed=[],lineIndices=[],lineJoints=[],lineWeights=[];
  for(let i=0;i<=28;i++){
    const u=-.94+1.88*i/28;
    for(const side of [-1,1]){
      const x=c[0]+r[0]*u,y=c[1]-.004*(1-u*u)+side*.0007;
      const z=c[2]+r[2]*Math.sqrt(1-u*u)+.0005;
      line.push(x,y,z-.04);lineClosed.push(x,y,z);lineJoints.push(headIndex,0,0,0);lineWeights.push(1,0,0,0);
    }
    if(i<28){const a=i*2;lineIndices.push(a,a+2,a+1,a+1,a+2,a+3)}
  }
  const crease=doc.createPrimitive().setMaterial(creaseMaterial)
    .setAttribute('POSITION',floatAccessor('Closed eye line','VEC3',line))
    .setAttribute('NORMAL',floatAccessor('', 'VEC3',line.map((_,i)=>i%3===2?1:0)))
    .setAttribute('JOINTS_0',doc.createAccessor().setType('VEC4').setArray(new Uint16Array(lineJoints)).setBuffer(buffer))
    .setAttribute('WEIGHTS_0',floatAccessor('','VEC4',lineWeights))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(lineIndices)).setBuffer(buffer));
  for(const closed of [.25,.5,.75,1])crease.addTarget(doc.createPrimitiveTarget(`Blink${closed*100}`)
    .setAttribute('POSITION',floatAccessor('','VEC3',line.map((v,i)=>closed===1?lineClosed[i]-v:0))));
  lidMesh.addPrimitive(crease);
}
const lidNode=doc.createNode('PuppyEyelids').setMesh(lidMesh).setSkin(skin).setWeights([0,0,0,0]);
// Match the original skinned mesh node's transform and parent exactly.
lidNode.setTranslation(bodyNode.getTranslation()).setRotation(bodyNode.getRotation()).setScale(bodyNode.getScale());
const bodyParent=bodyNode.getParentNode();
if(bodyParent)bodyParent.addChild(lidNode);else for(const s of root.listScenes())if(s.listChildren().includes(bodyNode))s.addChild(lidNode);
const blink=doc.createAnimation('blink');
weightChannel(blink,lidNode,[0,2.5,2.54,2.58,2.62,2.66,2.70,2.74,2.78,4.8],
  [0,0,0,0, 0,0,0,0, 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1,
   0,0,1,0, 0,1,0,0, 0,0,0,0, 0,0,0,0]);
for (const [file, name] of [['walk', 'walk'], ['run', 'run']]) {
  const source = await io.read(`${dir}/meshy-${file}.glb`);
  const animation = doc.createAnimation(name);
  const copies = new Map();
  const copyAccessor = a => {
    if (!copies.has(a)) copies.set(a, doc.createAccessor(a.getName())
      .setType(a.getType()).setArray(a.getArray().slice())
      .setNormalized(a.getNormalized()).setBuffer(buffer));
    return copies.get(a);
  };
  for (const channel of source.getRoot().listAnimations()[0].listChannels()) {
    const node = nodes.get(channel.getTargetNode().getName());
    if (!node) throw new Error(`Unmapped joint: ${channel.getTargetNode().getName()}`);
    const s = channel.getSampler();
    const copiedOutput = copyAccessor(s.getOutput());
    // Meshy's bundled actions use a +90° X armature parent, whereas its
    // free walk/run exports are Y-up. Convert the root into the bundle's
    // parent frame; copying it by name alone tips the puppy onto its nose.
    if (node.getName() === 'root') {
      const values = copiedOutput.getArray().slice();
      const k = Math.SQRT1_2;
      for (let i = 0; i < values.length;) {
        if (channel.getTargetPath() === 'translation') {
          const y = values[i + 1], z = values[i + 2];
          values[i + 1] = z; values[i + 2] = -y; i += 3;
        } else if (channel.getTargetPath() === 'rotation') {
          const [x,y,z,w] = values.slice(i,i+4);
          values.set([k*(x-w),k*(y+z),k*(z-y),k*(w+x)],i); i += 4;
        } else i += 3;
      }
      copiedOutput.setArray(values);
    }
    const sampler = doc.createAnimationSampler().setInterpolation(s.getInterpolation())
      .setInput(copyAccessor(s.getInput())).setOutput(copiedOutput);
    animation.addSampler(sampler).addChannel(doc.createAnimationChannel()
      .setTargetNode(node).setTargetPath(channel.getTargetPath()).setSampler(sampler));
  }
}

const {addGoldenPuppyPoses}=await import(pathToFileURL(path.resolve('scripts/lib/golden-puppy-poses.mjs')).href);
const localPoses=addGoldenPuppyPoses(doc,{floatAccessor,weightChannel,bodyNode,lidNode});

// Horizontal movement belongs to the game server. Keep vertical gait motion.
const rootMotion = [];
for (const animation of root.listAnimations()) {
  for (const channel of animation.listChannels()) {
    if (channel.getTargetNode().getName() !== 'root' || channel.getTargetPath() !== 'translation') continue;
    const a = channel.getSampler().getOutput(), values = a.getArray().slice();
    // The armature parent rotates local XY into the horizontal world plane.
    const first = [values[0], values[1]];
    let maxTravel = 0;
    for (let i = 0; i < values.length; i += 3) {
      maxTravel = Math.max(maxTravel, Math.hypot(values[i] - first[0], values[i + 1] - first[1]));
      values[i] = first[0]; values[i + 1] = first[1];
    }
    a.setArray(values); rootMotion.push({ animation: animation.getName(), removedTravel: maxTravel });
  }
}
const groundingPath=process.argv.includes('--grounded')?`${dir}/grounding.json`:null;
if(groundingPath){
  for(const correction of JSON.parse(fs.readFileSync(groundingPath,'utf8'))){
    const animation=root.listAnimations().find(a=>a.getName()===correction.name);
    const channel=animation?.listChannels().find(c=>c.getTargetNode().getName()==='root'&&c.getTargetPath()==='translation');
    if(!channel)throw new Error(`Missing grounding channel: ${correction.name}`);
    const sampler=channel.getSampler(),times=sampler.getInput().getArray(),a=sampler.getOutput();
    if(times.length!==correction.times.length||times.some((v,i)=>Math.abs(v-correction.times[i])>1e-5))throw new Error('Grounding data does not match animation samples');
    const values=a.getArray().slice();
    for(let i=0;i<times.length;i++)values[i*3+2]-=correction.corrections[i];
    a.setArray(values);
  }
}
const {correctGoldenPuppySeated}=await import(pathToFileURL(path.resolve('scripts/lib/golden-puppy-seated.mjs')).href);
const seated=correctGoldenPuppySeated(doc,{floatAccessor,weightChannel,bodyNode});
for (const material of root.listMaterials()) material.setMetallicFactor(0).setRoughnessFactor(0.9);
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg',
  resize: [1024, 1024], quality: 90, slots: /baseColorTexture/ }));
doc.createExtension(EXTMeshoptCompression).setRequired(true)
  .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await io.write(output, doc);
const report = { output, bytes: fs.statSync(output).size,
  animations: root.listAnimations().map(a => ({name:a.getName(), channels:a.listChannels().length})), rootMotion, chewVertices,
  grounding:groundingPath,
  localPoses, seated,
  facialControls:{chew:'lower muzzle morph, not an open-mouth rig',blink:'two curved eyelid shells, four intermediate morph shapes'} };
console.log(JSON.stringify(report));
