// Package only neutral stand + Meshy's included quadruped walk/run.
// Run from the repo root in the existing external glTF tool environment.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const { Rig, THREE: T } = await import(pathToFileURL(path.resolve('scripts/lib/norwegian-forest-cat-rig.mjs')));
const cats = { tuxedo:'tuxedo-socks-v1', cocoa:'cocoa-bicolor-v1', silver:'silver-mochi-v1' };
const selected = process.argv[2] ? [process.argv[2]] : Object.keys(cats);
const output = path.resolve('docs/park-cats/basic-rigs-v1');
fs.mkdirSync(output, {recursive:true});
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

for (const name of selected) {
  if (!cats[name]) throw Error('Unknown cat: '+name);
  const sourceDir = path.resolve('docs/park-cats', cats[name]);
  const doc = await io.read(path.join(sourceDir, 'meshy-rigged.glb'));
  const root = doc.getRoot(), buffer = root.listBuffers()[0], rig = new Rig(doc);
  if (root.listMeshes().flatMap(m=>m.listPrimitives()).length !== 1) throw Error('Review multi-primitive skin before packaging');
  for (const joint of ['root','hips','chest','head','frontUpr.L','frontUpr.R','rearUpr.L','rearUpr.R']) {
    if (!rig.byName.has(joint)) throw Error('Missing anatomical joint: '+joint);
  }
  for (const v of rig.verts) {
    if (v.j.some((j,k)=>v.w[k]>0 && (j<0 || j>=rig.joints.length)) ||
        v.w.some(w=>!Number.isFinite(w)||w<0) || Math.abs(v.w.reduce((a,b)=>a+b,0)-1)>.001)
      throw Error('Invalid skin weights');
  }
  const positionBefore = rig.prim.getAttribute('POSITION').getArray().slice();
  const normalsBefore = rig.prim.getAttribute('NORMAL')?.getArray().slice();
  const uvBefore = rig.prim.getAttribute('TEXCOORD_0')?.getArray().slice();
  const indicesBefore = rig.prim.getIndices().getArray().slice();
  const jointsBefore = rig.prim.getAttribute('JOINTS_0').getArray().slice();
  const weightsBefore = rig.prim.getAttribute('WEIGHTS_0').getArray().slice();
  const nodes = new Map([...rig.objects].map(([node,object])=>[object,node]));
  const acc=(type,data)=>doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
  for (const clip of root.listAnimations().slice()) clip.dispose();
  const manifest = {name, sourceDir:path.relative(process.cwd(),sourceDir),
    rigType:'quadruped', requestedHeightMeters:.65, joints:rig.joints.length,
    geometryChanged:false, weightsChanged:false, clips:{},
    bones:rig.joints.map(j=>({name:j.name,parent:j.parent.name,translation:j.position.toArray(),rotation:j.quaternion.toArray()}))};
  rig.reset();rig.update();
  const center=rig.world('hips').add(rig.world('chest')).multiplyScalar(.5);center.y=0;
  const forward=rig.world('chest').sub(rig.world('hips'));
  const yaw=-Math.atan2(forward.x,forward.z);
  const orientation=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),yaw);
  manifest.normalization={forwardAxis:'+Z (hips to chest in bind pose)',yawRadians:yaw,
    center: center.toArray(), uniformScale:1};
  for(const clipName of ['stand','walk','run']) {
    const source=clipName==='stand'?null:new Rig(await io.read(path.join(sourceDir,'meshy-'+clipName+'.glb')));
    const original=source?.doc.getRoot().listAnimations()[0];
    if (source && !original) throw Error('No animation in source: '+clipName);
    const duration=original?Math.max(...original.listSamplers().map(s=>s.getInput().getMax([])[0])):1;
    if (!(duration>0 && Number.isFinite(duration))) throw Error('Invalid clip duration');
    const frames=source?Math.max(2,Math.ceil(duration*60)):1;
    const tracks=new Map(rig.joints.map(j=>[j,{p:[],q:[]}])),times=[];
    let anchor, maxGroundCorrection=0, maxBoneLengthError=0, minY=Infinity;
    const restLengths=new Map(rig.joints.filter(j=>j.name!=='root').map(j=>[j.name,j.position.length()]));
    for(let frame=0;frame<=frames;frame++) {
      // Included cycles have a repeated first pose at the end for repeat playback.
      if(source){source.pose(original,(frame%frames)*duration/frames);rig.copyFrom(source)}
      else {rig.reset();rig.update()}
      const hips=rig.world('hips');anchor??=hips.clone();
      rig.moveRoot(new T.Vector3(anchor.x-hips.x,0,anchor.z-hips.z));
      const low=rig.skinMin();
      const correction=clipName==='run'?Math.max(0,-low):-low;
      rig.moveRoot(new T.Vector3(0,correction,0));
      maxGroundCorrection=Math.max(maxGroundCorrection,Math.abs(correction));minY=Math.min(minY,rig.skinMin());
      for(const j of rig.joints) {
        if(j.name!=='root')maxBoneLengthError=Math.max(maxBoneLengthError,Math.abs(j.position.length()-restLengths.get(j.name)));
        const data=tracks.get(j),q=j.quaternion.toArray();
        if(data.q.length&&q.reduce((sum,v,k)=>sum+v*data.q[data.q.length-4+k],0)<0)q.forEach((v,k)=>q[k]=-v);
        data.p.push(...j.position.toArray());data.q.push(...q);
      }
      times.push(frame*duration/frames);
    }
    const clip=doc.createAnimation(clipName),time=acc('SCALAR',times);
    for(const [joint,data] of tracks)for(const [type,size,values] of [['translation','VEC3',data.p],['rotation','VEC4',data.q]]) {
      const sampler=doc.createAnimationSampler().setInput(time).setOutput(acc(size,values)).setInterpolation('LINEAR');
      clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(joint)).setTargetPath(type).setSampler(sampler));
    }
    manifest.clips[clipName]={duration,frames,minimumSkinnedY:minY,maxGroundCorrection,maxBoneLengthError,
      source:original?.getName()||'static bind pose',inPlace:true};
  }
  const scene=root.getDefaultScene()||root.listScenes()[0], wrapper=doc.createNode('CatBasicRig')
    .setRotation(orientation.toArray()).setTranslation(center.clone().negate().applyQuaternion(orientation).toArray());
  // Joint world transforms perform normalization; keep skinned mesh nodes at scene
  // root as specified by glTF so their parent transforms are not ambiguous.
  for(const child of scene.listChildren().slice()){
    if(child.getSkin())continue;
    scene.removeChild(child);wrapper.addChild(child);
  }
  scene.addChild(wrapper);
  // Keep Meshy's original geometry, UVs, textures, material and skin weights intact.
  for(const [before,accessor] of [[positionBefore,rig.prim.getAttribute('POSITION')],
    [normalsBefore,rig.prim.getAttribute('NORMAL')],[uvBefore,rig.prim.getAttribute('TEXCOORD_0')],
    [indicesBefore,rig.prim.getIndices()],[jointsBefore,rig.prim.getAttribute('JOINTS_0')],
    [weightsBefore,rig.prim.getAttribute('WEIGHTS_0')]]) {
    if(before && !before.every((v,k)=>v===accessor.getArray()[k]))throw Error('Source mesh or skin was changed');
  }
  // Meshy's unused influence slots may contain a nonzero joint index. These
  // indices have exactly zero weight; canonicalize them without changing skinning.
  const J=rig.prim.getAttribute('JOINTS_0').getArray(),W=rig.prim.getAttribute('WEIGHTS_0').getArray();
  let cleared=0;
  for(let i=0;i<J.length;i++)if(W[i]===0&&J[i]!==0){J[i]=0;cleared++}
  manifest.zeroWeightJointSlotsCleared=cleared;
  manifest.effectiveSkinningChanged=false;
  root.getAsset().extras={source:'Meshy AI quadruped rig; basic stand/walk/run packaged locally',reference:cats[name],clips:['stand','walk','run']};
  await doc.transform(prune());
  const target=path.join(output,'cat-'+name+'-basic.glb');
  await io.write(target,doc);
  manifest.output=path.relative(process.cwd(),target);manifest.bytes=fs.statSync(target).size;
  manifest.triangles=root.listMeshes().reduce((sum,m)=>sum+m.listPrimitives().reduce((n,p)=>n+(p.getIndices()?.getCount()||p.getAttribute('POSITION').getCount())/3,0),0);
  manifest.vertices=rig.prim.getAttribute('POSITION').getCount();
  fs.writeFileSync(path.join(output,name+'-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify({name,joints:manifest.joints,clips:manifest.clips,bytes:manifest.bytes}));
}
