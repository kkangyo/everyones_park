// 크림색 브리티시 쇼트헤어 고양이(승인 레퍼런스 docs/park-cats/references/british-shorthair-cream-reference-v1.png)를 게임용 GLB 로 굽는다.
// 입력: Meshy 사족동물 리그의 동작 묶음(meshy-actions.glb)과 무료 걷기·뛰기(meshy-walk/run.glb). 원본은 고치지 않는다.
// - 게임 고양이 동작(CAT_ACTIONS) 16개를 모두 같은 58개 관절 키프레임으로 다시 굽는다. 프리셋을 그대로 쓰는 동작도
//   실제 스킨 변형 최저점을 바닥(GROUND)에 맞추고(뛰기·폴짝은 뜨는 구간 유지), 방향이 틀어진 프리셋은 root 를 돌려 바로잡는다.
// - 식빵·잠·그루밍·야옹·폴짝·하악질(제자리·걷기·뒷걸음)은 로컬 키프레임과 다리 IK 로 만든다. 추가 Meshy 크레딧은 쓰지 않는다.
// - 눈꺼풀(4단계 모프), 입 벌림(아래턱 + 입 안 어두운 면), 핥는 혀 모프를 더한다. 이빨·입 안 구조가 있는 본격적인 턱 리그는 아니다.
// node <도구폴더>/build-british-shorthair-cat-assets.mjs [출력.glb]   (build-tabby-cat-assets.mjs 와 같은 의존성 폴더에 복사해 저장소 루트에서 실행)
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { Rig: BaseRig, THREE, LEGS } = await import(pathToFileURL(path.resolve('scripts/lib/norwegian-forest-cat-rig.mjs')).href);
const { loveClips, loveLids, LOVE_SEATED } = await import(pathToFileURL(path.resolve('scripts/lib/cat-love-clips.mjs')).href);
// Canonical names for this model's extra leg/tail joints; source files stay intact.
class Rig extends BaseRig {
  constructor(doc) {
    const aliases={'rearLeg.L_01':'rearUpr.L','rearLeg.R_01':'rearUpr.R',tail2:'tail1',tail3:'tail2',tail_04:'tail3'};
    for(const n of doc.getRoot().listNodes()){const name=aliases[n.getName()];if(name)n.setName(name)}
    // The two eyeballs are separate connected parts. Bind each rigidly to
    // the skull so automatic jaw/ear helpers cannot distort the iris.
    const root=doc.getRoot(),meshNode=root.listNodes().find(n=>n.getMesh()&&n.getSkin());
    const head=meshNode.getSkin().listJoints().findIndex(n=>n.getName()==='head');
    const prim=meshNode.getMesh().listPrimitives()[0],P=prim.getAttribute('POSITION'),indices=prim.getIndices().getArray();
    const parents=Int32Array.from({length:P.getCount()},(_,i)=>i),weld=new Map();
    const find=i=>{while(parents[i]!==i)i=parents[i]=parents[parents[i]];return i};
    for(let i=0;i<P.getCount();i++){const key=P.getElement(i,[]).map(v=>v.toFixed(5)).join(',');if(weld.has(key))parents[find(i)]=find(weld.get(key));else weld.set(key,i)}
    for(let i=0;i<indices.length;i+=3){const a=find(indices[i]);parents[find(indices[i+1])]=a;parents[find(indices[i+2])]=a}
    const parts=new Map();for(let i=0;i<P.getCount();i++){const k=find(i);if(!parts.has(k))parts.set(k,[]);parts.get(k).push(i)}
    let eyeCount=0;
    for(const ids of parts.values()){
      if(ids.length<250||ids.length>600)continue;
      const points=ids.map(i=>P.getElement(i,[])),loY=Math.min(...points.map(p=>p[1])),hiY=Math.max(...points.map(p=>p[1])),loZ=Math.min(...points.map(p=>p[2]));
      if(loY<.43||hiY>.55||loZ<.25)continue;
      for(const i of ids){prim.getAttribute('JOINTS_0').setElement(i,[head,0,0,0]);prim.getAttribute('WEIGHTS_0').setElement(i,[1,0,0,0])}eyeCount++;
    }
    if(eyeCount!==2)throw Error('Expected two eyeball components');
    // Stabilize the paw surface independently of the wrist/shin bend.
    {
      const joints=meshNode.getSkin().listJoints(),J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0');
      for(let i=0;i<P.getCount();i++){
        const [,y]=P.getElement(i,[]);
        if(y<.055){
          const js=J.getElement(i,[]),ws=W.getElement(i,[]),name=joints[js[ws.indexOf(Math.max(...ws))]].getName(),m=name.match(/^front(?:Foot|Toe|Horselink)\.([LR])$/);if(!m)continue;
          const foot=joints.findIndex(n=>n.getName()==='frontFoot.'+m[1]),rigid=1-sm(.025,.055,y),map=new Map();for(let k=0;k<4;k++)if(ws[k])map.set(js[k],(map.get(js[k])||0)+ws[k]*(1-rigid));map.set(foot,(map.get(foot)||0)+rigid);const top=[...map].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((s,p)=>s+p[1],0);J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum));
        }
      }
    }
    // A shallow compressed pad gives a resting paw a real contact area.
    // Keep the sole on its paw bone; shin/toe helpers must not curl its edge.
    const joints=meshNode.getSkin().listJoints(),J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0'),N=prim.getAttribute('NORMAL');
    for(let i=0;i<P.getCount();i++){
      const p=P.getElement(i,[]),js=J.getElement(i,[]),ws=W.getElement(i,[]),name=joints[js[ws.indexOf(Math.max(...ws))]].getName();
      const match=name.match(/^rear(?:Leg\.([LR])_04|(?:Foot|Toe)\.([LR]))$/);
      if(!match||p[1]>=.025)continue;
      const side=match[1]||match[2],ankle=joints.findIndex(n=>n.getName()==='rearLeg.'+side+'_04'),y=p[1];
      const flat=1-sm(.006,.016,y),rigid=1-sm(.008,.025,y);
      p[1]=.001+(y-.001)*(1-flat);P.setElement(i,p);
      if(flat&&N){const n=new THREE.Vector3().fromArray(N.getElement(i,[])).lerp(new THREE.Vector3(0,-1,0),flat).normalize();N.setElement(i,n.toArray())}
      const weights=new Map();for(let k=0;k<4;k++)if(ws[k])weights.set(js[k],(weights.get(js[k])||0)+ws[k]*(1-rigid));
      weights.set(ankle,(weights.get(ankle)||0)+rigid);
      const top=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((a,p)=>a+p[1],0);
      J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum));
    }
    // 배 밑 가운데 정점들은 몸통(spine2)과 양 허벅지 가중치가 들쭉날쭉 섞여 있어, 다리를 접으면 몸통에만 붙은 정점 하나가
    // 이웃보다 2cm 아래로 처져 뾰족하게 튀어나온다. 배 밑 띠의 가중치를 이웃과 고르게 편다.
    {
      const J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0'),n=P.getCount(),key=new Map(),id=new Int32Array(n);
      for(let i=0;i<n;i++){const k=P.getElement(i,[]).map(v=>v.toFixed(5)).join(',');if(!key.has(k))key.set(k,key.size);id[i]=key.get(k)}
      const near=Array.from({length:key.size},()=>new Set());
      for(let i=0;i<indices.length;i+=3)for(const a of [0,1,2])for(const b of [0,1,2])if(a!==b)near[id[indices[i+a]]].add(id[indices[i+b]]);
      const rep=new Int32Array(key.size);for(let i=0;i<n;i++)rep[id[i]]=i;
      const belly=g=>{const [x,y,z]=P.getElement(rep[g],[]);return (1-sm(.15,.2,y))*(1-sm(.05,.08,Math.abs(x+.175)))*sm(-.2,-.15,z)*(1-sm(.03,.08,z))};
      let w=Array.from({length:key.size},(_,g)=>{const m=new Map(),js=J.getElement(rep[g],[]),ws=W.getElement(rep[g],[]);for(let k=0;k<4;k++)if(ws[k])m.set(js[k],(m.get(js[k])||0)+ws[k]);return m});
      for(let pass=0;pass<6;pass++)w=w.map((m,g)=>{const a=belly(g);if(!a)return m;const avg=new Map();for(const o of near[g])for(const [j,v] of w[o])avg.set(j,(avg.get(j)||0)+v/near[g].size);const out=new Map();for(const j of new Set([...m.keys(),...avg.keys()]))out.set(j,(m.get(j)||0)*(1-.6*a)+(avg.get(j)||0)*.6*a);return out});
      for(let i=0;i<n;i++){if(!belly(id[i]))continue;const top=[...w[id[i]]].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((s,p)=>s+p[1],0);J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum))}
    }
    super(doc);
  }
  // This cat's bind limbs run diagonally, so a local-X-only hinge cannot
  // reach planted targets. Solve in world space with bounded CCD rotations.
  solve(chain,end,target,iterations=18) {
    for(let it=0;it<iterations;it++){
      for(let i=chain.length-1;i>=0;i--){
        this.update();const joint=this.byName.get(chain[i]),at=this.world(chain[i]);
        const a=this.world(end).sub(at).normalize(),b=target.clone().sub(at).normalize();
        const q=new THREE.Quaternion().setFromUnitVectors(a,b);
        const angle=2*Math.acos(Math.min(1,Math.abs(q.w)));
        if(angle>.4)q.slerp(new THREE.Quaternion(),1-.4/angle);
        const world=joint.getWorldQuaternion(new THREE.Quaternion()),parent=joint.parent.getWorldQuaternion(new THREE.Quaternion());
        joint.quaternion.copy(parent.invert().multiply(q.multiply(world)));
      }
      this.update();if(this.world(end).distanceTo(target)<.0005)break;
    }
    return this.world(end).distanceTo(target);
  }
}
const dir = 'docs/park-cats/british-shorthair-v1', OUT = process.argv[2] ?? 'assets/models/cat-british-shorthair.glb';
// 바닥 = 쉬는 자세 스킨 최저점, 몸 중심선 x (리그가 메시 가운데보다 3cm 옆), 입선 위치 (승인 모델의 bind 좌표)
const FPS = 24, GROUND = 0, MID_X = -0.333, MOUTH = new THREE.Vector3(MID_X, 0.420, 0.370), TAU = Math.PI * 2;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(`${dir}/meshy-actions.glb`), root = doc.getRoot(), buffer = root.listBuffers()[0];
const rig = new Rig(doc), walkRig = new Rig(await io.read(`${dir}/meshy-walk.glb`)), runRig = new Rig(await io.read(`${dir}/meshy-run.glb`));
const nodeOf = new Map([...rig.objects].map(([node, o]) => [o, node]));
const source = (r, name) => {
  const a = r.doc.getRoot().listAnimations().find((x) => x.getName() === name);
  if (!a) throw new Error(`Missing Meshy animation ${name}`);
  return { r, a, dur: Math.max(...a.listSamplers().map((s) => s.getInput().getMax([])[0])) };
};
const SRC = {
  idle: source(rig, 'cat_idle'), eat: source(rig, 'dog_eat'), sit: source(rig, 'fox_sit'),
  stretch: source(rig, 'fox_stretch'), petted: source(rig, 'dog_petted_while_sitting'),
  back: source(rig, 'leopard_walk_fight_back'), walk: source(walkRig, 'Walking'), run: source(runRig, 'Running'),
};
/** 원본 클립 t 초 자세를 출력 리그에 */
function base(s, t) { s.r.pose(s.a, ((t % s.dur) + s.dur) % s.dur); if (s.r !== rig) rig.copyFrom(s.r); squareUp(); }
const feet = () => Object.fromEntries(Object.entries(LEGS).map(([k, l]) => [k, rig.world(l.end)]));
const plant = (targets, skip = []) => { for (const [k, l] of Object.entries(LEGS)) if (!skip.includes(k)) rig.solve(l.chain, l.end, targets[k]); };
const center = () => { const h = rig.world('hips'), c = rig.world('chest'); return new THREE.Vector3((h.x + c.x) / 2, 0, (h.z + c.z) / 2); };
rig.reset(); rig.update();
let REST_CENTER;

// 방향이 틀어진 프리셋 (측정값): 여우 앉기는 어깨가 -6° 옆을 본다.
// 몸은 어깨 축(오른 어깨 → 왼 어깨)이 옆(+x)을 향하게 돌리고, 얼굴은 목 네 마디를 세로축으로 나눠 돌려 몸과 같은 정면을 보게 한다.
// 얼굴 방향은 목→머리 위치가 아니라 머리 관절의 정면 축(쉬는 자세 +z)으로 잰다 (자세에 따라 둘이 20° 넘게 어긋난다)
const UP = new THREE.Vector3(0, 1, 0), NECK = ['neck_01', 'neck1'];
const faceYaw = () => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.byName.get('head').getWorldQuaternion(new THREE.Quaternion())); return Math.atan2(f.x, f.z); };
function squareUp() {
  rig.yawRoot(Math.PI / 2 - rig.yawOf('clavicle.R', 'clavicle.L'), rig.world('hips'));
  for (let pass = 0; pass < 3; pass++) { const err = faceYaw(); for (const n of NECK) rig.turnWorld(n, UP, -err / NECK.length); }
}
// Pole-constrained IK fixes the elbow/knee side; a separate world rotation
// keeps the paw sole flat instead of letting an endpoint solver curl the wrist.
function worldQ(name,q) {
  rig.update(); const o=rig.byName.get(name);
  o.quaternion.copy(o.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));rig.update();
}
function aim(name,child,target) {
  const at=rig.world(name), a=rig.world(child).sub(at).normalize(), b=target.clone().sub(at).normalize();
  const q=new THREE.Quaternion().setFromUnitVectors(a,b).multiply(rig.byName.get(name).getWorldQuaternion(new THREE.Quaternion()));worldQ(name,q);
}
function twoBone(a,b,c,target,pole) {
  const A=rig.world(a),B=rig.world(b),C=rig.world(c), l1=A.distanceTo(B),l2=B.distanceTo(C);
  const delta=target.clone().sub(A),d=Math.max(.00001,Math.min(delta.length(),l1+l2-.0001)),axis=delta.normalize();
  const side=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize();
  const x=(l1*l1-l2*l2+d*d)/(2*d),y=Math.sqrt(Math.max(0,l1*l1-x*x));
  aim(a,b,A.clone().addScaledVector(axis,x).addScaledVector(side,y));aim(b,c,target);
}
const pawRest={}, pawVertices={};
function sole(key) {
  rig.update();const mats=rig.joints.map((j,i)=>new THREE.Matrix4().multiplyMatrices(j.matrixWorld,rig.ibm[i]));let low=Infinity;
  for(const {p,j,w} of pawVertices[key]){const at=new THREE.Vector3();for(let k=0;k<4;k++)if(w[k])at.addScaledVector(p.clone().applyMatrix4(mats[j[k]]),w[k]);low=Math.min(low,at.y)}return low;
}
function frontLeg(side,toe,pole=new THREE.Vector3(0,0,-1),q=pawRest['front.'+side],bindPaw=false) {
  for(const n of ['frontUpr.'+side,'frontLwr.'+side])rig.byName.get(n).quaternion.copy(standing.get(n).q);rig.update();
  const wrist='frontHorselink.'+side,end='frontToe.'+side;
  // Restore the paw and toe from the standing pose, including their local axes.
  for(const n of ['frontFoot.'+side,end]){const r=bindPaw?rig.byName.get(n).userData.rest:standing.get(n);rig.byName.get(n).quaternion.copy(r.q)}
  worldQ(wrist,q);const offset=rig.world(end).sub(rig.world(wrist));
  twoBone('frontUpr.'+side,'frontLwr.'+side,wrist,toe.clone().sub(offset),pole);worldQ(wrist,q);
}
function rearLeg(side,foot,kneePole=null) {
  const upper='rearUpr.'+side,knee='rearLwr.'+side,hock='rearHorselink.'+side,ankle='rearLeg.'+side+'_04',end='rearFoot.'+side;
  for(const n of [upper,knee,hock,ankle,end,'rearToe.'+side])rig.byName.get(n).quaternion.copy(standing.get(n).q);rig.update();
  const s=side==='L'?1:-1;
  // The generated mesh puts almost the entire rear paw on rearLeg_04,
  // not rearFoot. Keep that joint level; fold the hock above/behind it.
  worldQ(ankle,pawRest['rearAnkle.'+side]);
  const ankleAt=foot.clone().sub(rig.world(end).sub(rig.world(ankle)));
  const length=rig.world(hock).distanceTo(rig.world(ankle));
  const hockAt=ankleAt.clone().add(new THREE.Vector3(s*.012,.01,-Math.sqrt(length*length-.012*.012-.01*.01)));
  twoBone(upper,knee,hock,hockAt,kneePole?kneePole.clone().setX(s*kneePole.x):new THREE.Vector3(s*.2,0,1));
  aim(hock,ankle,ankleAt);worldQ(ankle,pawRest['rearAnkle.'+side]);
  worldQ(end,pawRest['rear.'+side]);worldQ('rearToe.'+side,pawRest['rearToe.'+side]);
}
// Match right-side joint directions in world space. Copying local angles
// twists this auto rig because the bind axes and torso attachments differ.
function mirrorRightRear(centerX,planted=true) {
  const names=['rearUpr','rearLwr','rearHorselink','rearLeg'];
  const joint=(name,side)=>name==='rearLeg'?'rearLeg.'+side+'_04':name+'.'+side;
  const left=names.map(n=>({p:rig.world(joint(n,'L')),q:rig.byName.get(joint(n,'L')).getWorldQuaternion(new THREE.Quaternion())}));
  const right=names.map(n=>rig.world(joint(n,'R'))),anchorZ=left[0].p.z-right[0].z;
  const mirrored=right.map(p=>new THREE.Vector3(2*centerX-p.x,p.y,p.z+anchorZ));
  for(let i=0;i<names.length;i++){
    const l=rig.byName.get(joint(names[i],'L')),q=left[i].q.clone();
    if(i<names.length-1){
      const a=left[i+1].p.clone().sub(left[i].p).normalize(),b=mirrored[i+1].clone().sub(mirrored[i]).normalize();
      q.premultiply(new THREE.Quaternion().setFromUnitVectors(a,b));
    }
    if(i===names.length-1)q.copy(pawRest['rearAnkle.L']);
    const local=new THREE.Matrix4().copy(l.parent.matrixWorld).invert().multiply(new THREE.Matrix4().compose(mirrored[i],q,new THREE.Vector3(1,1,1)));
    local.decompose(l.position,l.quaternion,l.scale);rig.update();
  }
  worldQ('rearFoot.L',pawRest['rear.L']);worldQ('rearToe.L',pawRest['rearToe.L']);
  // Keep the copied angles while compensating for small sole-shape differences.
  // (A tucked loaf paw is off the ground; lowering the hip there would roll the pelvis.)
  if(!planted)return;
  const l=rig.byName.get('rearUpr.L'),p=rig.world('rearUpr.L');p.y-=sole('rear.L');
  l.position.copy(l.parent.worldToLocal(p));rig.update();
}
function seatedTail(k) {
  const phase=k*TAU;
  for(const [n,a,lag] of [['tail_01',.09,0],['tail1',.07,.3],['tail2',.055,.6],['tail3',.04,.9]])rig.turnWorld(n,UP,a*Math.sin(phase-lag));
}
// The Meshy preset squares the shoulders while leaving the pelvis yawed.
// Align the pelvis first, then counter-align the chest, so the spine and
// bilateral hip/shoulder planes share one forward direction (as on the gray cat).
function straightenTorso() {
  for(const [parent,a,b] of [['hips','rearUpr.R','rearUpr.L'],['chest','clavicle.R','clavicle.L']]){
    const lateral=rig.world(b).sub(rig.world(a)).normalize();
    const q=new THREE.Quaternion().setFromUnitVectors(lateral,new THREE.Vector3(1,0,0));
    worldQ(parent,q.multiply(rig.byName.get(parent).getWorldQuaternion(new THREE.Quaternion())));
  }
  squareUp();
  const fore=rig.world('clavicle.L').add(rig.world('clavicle.R')).multiplyScalar(.5);
  const rear=rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  rig.moveRoot(new THREE.Vector3(REST_CENTER.x-(fore.x+rear.x)*.5,0,0));
}
function sitPose(t) {
  base(SRC.sit,0);straightenTorso();
  // Correct the fox preset's asymmetric hindquarters and floating forepaws.
  const c=rig.world('chest'),h=rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  for(const side of ['L','R']){
    const s=side==='L'?1:-1;
    aim('clavicle.'+side,'frontUpr.'+side,new THREE.Vector3(c.x+s*.09,c.y-.07,c.z+.025));
    const ft=new THREE.Vector3(c.x+s*.088,.025,c.z+.09);
    for(let i=0;i<8;i++){frontLeg(side,ft);ft.y-=sole('front.'+side)}
    const rt=new THREE.Vector3(h.x+s*.16,.033,h.z+.21);
    for(let i=0;i<5;i++){rearLeg(side,rt);rt.y-=sole('rear.'+side)}
  }
  mirrorRightRear(h.x);
  rig.turnWorld('tail_01',new THREE.Vector3(1,0,0),.18);
  rig.turn('neck1',0,.025*Math.sin(t*TAU/(SRC.sit.dur*2)));
}
base(SRC.idle,0); REST_CENTER=center();
const standing=rig.capture();
for(const side of ['L','R'])for(const kind of ['front','rear']){
  const key=kind+'.'+side,wrist=kind==='front'?'frontHorselink.'+side:'rearFoot.'+side;
  pawRest[key]=rig.byName.get(wrist).getWorldQuaternion(new THREE.Quaternion());
  if(kind==='rear')pawRest['rearAnkle.'+side]=rig.byName.get('rearLeg.'+side+'_04').getWorldQuaternion(new THREE.Quaternion());
  else pawRest[key].premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),.08));
  const names=kind==='front'?['frontHorselink.'+side,'frontFoot.'+side,'frontToe.'+side]:['rearLeg.'+side+'_04','rearFoot.'+side,'rearToe.'+side];
  pawVertices[key]=rig.verts.filter(v=>names.includes(rig.joints[v.j[v.w.indexOf(Math.max(...v.w))]].name));
}
// The bind mesh has level rear soles. The animated idle preset pitches
// them down onto their toes, so it is unsuitable as a flat-paw reference.
const bindWorld=name=>rig.ibm[rig.joints.indexOf(rig.byName.get(name))].clone().invert();
const bindLateral=new THREE.Vector3().setFromMatrixPosition(bindWorld('rearUpr.L')).sub(new THREE.Vector3().setFromMatrixPosition(bindWorld('rearUpr.R')));
const rearYaw=new THREE.Quaternion().setFromAxisAngle(UP,Math.atan2(bindLateral.z,bindLateral.x));
for(const side of ['L','R'])for(const [key,name] of [['rearAnkle','rearLeg.'+side+'_04'],['rear','rearFoot.'+side],['rearToe','rearToe.'+side]]){
  const q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(bindWorld(name)));
  pawRest[key+'.'+side]=rearYaw.clone().multiply(q);
}
// 엎드린 고양이(공원의 치즈 태비 식빵·잠도 같다)는 목을 움츠려 머리를 가슴 바로 위에 낮게 둔다. 목 두 마디를 앞으로 접어
// 머리 관절을 바닥 위 height 에 두고(서 있을 때 0.57), 머리는 얼굴 기울기 pitch(+ = 위를 봄)로 맞춘다
const SIDE = new THREE.Vector3(1, 0, 0);
const headForward = () => new THREE.Vector3(0, 0, 1).applyQuaternion(rig.byName.get('head').getWorldQuaternion(new THREE.Quaternion()));
const facePitch = () => { const f = headForward(); return Math.atan2(f.y, Math.hypot(f.x, f.z)); };
// 식빵 몸통 (회색 노르웨이 숲 고양이의 식빵과 같은 원칙): 서기 자세에서 몸을 내려 가슴·배를 바닥에 붙이고,
// 앞발은 손목을 접어 가슴 밑에, 뒷다리는 무릎을 바깥으로 벌려 배 옆에 납작하게 접어 발이 몸통에 덮이게 한다.
// 이 고양이는 엉덩이가 어깨보다 높아, 가슴을 축으로 몸을 뒤로 살짝 숙여(pitch) 배 뒤쪽까지 바닥에 닿게 한다.
// 발·무릎이 몸통보다 아래로 나오면 굽기의 최저점 맞춤이 몸 전체를 들어 올리므로 발 목표는 바닥 위 털 속에 둔다.
const LOAF = { drop: 0.18, pitch: -0.15, fore: { x: 0.08, y: 0.02, z: -0.04 }, curl: 1.2, elbow: new THREE.Vector3(0, -0.3, -1).normalize(),
  rear: { x: 0.12, y: 0.02, z: 0.10 }, knee: new THREE.Vector3(1, 0, 1), tail: 0.6 };
function loafBody(breath = 0) {
  base(SRC.idle, 0); straightenTorso();
  rig.moveRoot(new THREE.Vector3(0, -LOAF.drop, 0));
  const pivot = rig.world('chest'), T = (v) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
  rig.setRootWorld(T(pivot).multiply(new THREE.Matrix4().makeRotationX(LOAF.pitch)).multiply(T(pivot.clone().negate())).multiply(rig.byName.get('root').matrixWorld));
  const c = rig.world('chest'), h = rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  const foreX = (rig.world('clavicle.L').x + rig.world('clavicle.R').x) * .5;
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    const paw = pawRest['front.' + side].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(SIDE, LOAF.curl));
    frontLeg(side, new THREE.Vector3(foreX + s * LOAF.fore.x, LOAF.fore.y, c.z + LOAF.fore.z), LOAF.elbow, paw);
    rearLeg(side, new THREE.Vector3(h.x + s * LOAF.rear.x, LOAF.rear.y, h.z + LOAF.rear.z), LOAF.knee);
  }
  mirrorRightRear(h.x, false);
  rig.turn('spine2', -0.02 * breath); rig.turn('spine_03', 0.015 * breath);
  // 꼬리는 바닥으로 내려 몸 옆으로 감는다
  rig.turnWorld('tail_01', SIDE, LOAF.tail); rig.turnWorld('tail1', UP, 0.5); rig.turnWorld('tail2', UP, 0.45); rig.turnWorld('tail3', UP, 0.35);
}
function settleHead(height, pitch) {
  for (let i = 0; i < 30; i++) {
    const err = rig.world('head').y - (GROUND + height);
    if (Math.abs(err) < 0.0005) break;
    const a = Math.max(-0.12, Math.min(0.12, err * 3));
    rig.turnWorld('neck_01', SIDE, a * 0.6); rig.turnWorld('neck1', SIDE, a * 0.4);
  }
  for (let i = 0; i < 3; i++) rig.turnWorld('head', SIDE, facePitch() - pitch);
}
// 하악질: 등을 둥글게 세우고(엉덩이 관절은 앞을 들고 가슴은 숙여 가운데가 솟는다) 꼬리를 세우고 입을 벌린다. 발은 원래 자리에 둔다
function hissify(a = 1) {
  const targets = feet();
  rig.moveRoot(new THREE.Vector3(0, 0.03 * a, 0));
  rig.turn('hips', -0.2 * a); rig.turn('spine2', -0.08 * a); rig.turn('chest', 0.32 * a);
  rig.turn('neck_01', 0.06 * a); rig.turn('head', -0.12 * a);
  rig.turn('tail_01', 0.65 * a); rig.turn('tail1', 0.25 * a); rig.turn('tail2', -0.2 * a);
  plant(targets);
}
let groomMiss = 0;

const CLIPS = {
  stand: [SRC.idle.dur * 2, (k) => base(SRC.idle, k * SRC.idle.dur * 2)],
  walk: [SRC.walk.dur, (k) => base(SRC.walk, k * SRC.walk.dur)],
  run: [SRC.run.dur, (k) => { base(SRC.run, k * SRC.run.dur); return { ground: 'lift' }; }],
  sit: [SRC.sit.dur * 2, (k) => sitPose(k * SRC.sit.dur * 2)],
  // 식빵: 엎드려 머리를 낮게 두고, 한 번씩 고개를 살짝 들어 둘러본다
  loaf: [6, (k) => {
    loafBody(0.5 - 0.5 * Math.cos(k * TAU * 2));
    const look = sm(0.42, 0.52, k) * (1 - sm(0.78, 0.9, k));
    settleHead(0.27 + 0.03 * look, -0.08 + 0.1 * look + 0.012 * Math.sin(k * TAU * 2));
    rig.turnWorld('head', UP, 0.22 * look * Math.sin((k - 0.42) / 0.48 * TAU));
  }],
  // 잠: 같은 엎드린 몸에서 고개를 앞발 위로 떨구고 살짝 갸웃한다. 숨쉬기는 등을 조금씩 부풀린다
  sleep: [4, (k) => {
    loafBody(0.5 - 0.5 * Math.cos(k * TAU));
    settleHead(0.24, -0.25);
    rig.turnWorld('head', headForward(), 0.22);
  }],
  // 그루밍: 앉아 왼 앞발을 펴서 들고 고개를 내려 발 옆을 핥은 뒤, 앞발을 바닥으로 내린다.
  groom: [4, (k) => {
    sitPose(0);
    // Lift from the elbow, keep the toes above the wrist, and lower the
    // muzzle to the side of the paw. Return the paw before the loop ends.
    const lift=sm(0,.14,k)*(1-sm(.82,1,k));
    const lick=Math.max(0,Math.sin((k-.16)*TAU*5))*sm(.14,.2,k)*(1-sm(.69,.76,k));
    rig.turnWorld('neck_01',SIDE,.18*lift);rig.turnWorld('neck1',SIDE,.16*lift);
    rig.turnWorld('head',SIDE,(.22+.055*lick)*lift);rig.turnWorld('head',UP,.12*lift);
    const start=rig.world('frontToe.L'),mouth=rig.skinPoint('head',MOUTH);
    const target=start.clone().lerp(mouth.clone().add(new THREE.Vector3(.018,-.022,.035)),lift);
    const q=pawRest['front.L'].clone();
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(SIDE,-1.45*lift));
    frontLeg('L',target,new THREE.Vector3(.7,-1,-.15),q);
    groomMiss=Math.max(groomMiss,rig.world('frontToe.L').distanceTo(target));
    return {mouth:.28*lick,tongue:lick};
  }],
  stretch: [SRC.stretch.dur, (k) => base(SRC.stretch, k * SRC.stretch.dur)],
  // 야옹: 앉아서 고개를 들고 두 번 운다
  meow: [1.4, (k) => {
    sitPose(k * SRC.sit.dur); rig.turn('neck_01', -0.1); rig.turn('neck1', -0.15); rig.turn('head', -0.25);
    return { mouth: Math.exp(-(((k - 0.25) / 0.09) ** 2)) + Math.exp(-(((k - 0.65) / 0.11) ** 2)) };
  }],
  // 폴짝: 뛰기 보폭을 늦추고 공중 구간을 더 띄운다
  hop: [SRC.run.dur * 1.3, (k) => { base(SRC.run, k * SRC.run.dur); rig.moveRoot(new THREE.Vector3(0, 0.05 * Math.sin(k * Math.PI) ** 2, 0)); return { ground: 'lift' }; }],
  hiss: [1.2, (k) => { base(SRC.idle, k * SRC.idle.dur); hissify(); return { mouth: 0.85 + 0.1 * Math.sin(k * TAU * 2) }; }],
  hissWalk: [SRC.walk.dur * 1.4, (k) => { base(SRC.walk, k * SRC.walk.dur); hissify(0.8); return { mouth: 0.7 + 0.1 * Math.sin(k * TAU) }; }],
  hissBackstep: [SRC.back.dur * 1.2, (k) => { base(SRC.back, k * SRC.back.dur); hissify(0.8); return { mouth: 0.7 + 0.1 * Math.sin(k * TAU) }; }],
  backstep: [SRC.back.dur, (k) => base(SRC.back, k * SRC.back.dur)],
  // 먹기: 고개를 숙인 구간에서 씹는다
  eat: [SRC.eat.dur, (k) => {
    base(SRC.eat, k * SRC.eat.dur);
    const down = sm(0.2, 0.3, k) * (1 - sm(0.85, 0.95, k));
    return { mouth: down * 0.35 * (0.5 - 0.5 * Math.cos(k * TAU * 7)) };
  }],
  petted: [3, (k) => {
    sitPose(k*3);rig.turnWorld('neck1',SIDE,-.1-.07*Math.sin(k*TAU));
    rig.turn('head',0,.1*Math.sin(k*TAU),.08*Math.sin(k*TAU));
  }],
  // 애정 동작 9개 (A-3b): scripts/lib/cat-love-clips.mjs
  ...loveClips({ rig, THREE, SRC, FPS, base, sitPose, loafBody, frontLeg, rearLeg, mirrorRightRear, feet, pawRest, sm }, { rear: 0.6, roll: 1.2 }),
};

// ───────── 굽기 ─────────
const acc = (type, values) => doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);
const bodyNode = rig.skinNode, report = {};
function weightChannel(animation, node, times, values) {
  const sampler = doc.createAnimationSampler().setInput(acc('SCALAR', times)).setOutput(acc('SCALAR', values)).setInterpolation('LINEAR');
  animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('weights').setSampler(sampler));
}
const baked = [];
for (const [name, [dur, fn, fps = FPS]] of Object.entries(CLIPS)) {
  // 빠르게 돌리는 클립(종종걸음)은 원본 걷기와 같은 프레임 수로 굽는다
  const frames = Math.max(2, Math.round(dur * fps)), times = [], mouth = [], q = new Map(rig.joints.map((j) => [j, []])), p = new Map(rig.joints.map((j) => [j, []]));
  const hips = [], lows = [];
  for (let f = 0; f <= frames; f++) {
    const out = fn((f % frames) / frames) ?? {};
    if(['sit','petted','groom','meow',...LOVE_SEATED].includes(name))seatedTail((f%frames)/frames);
    const at=rig.world('hips');
    if(hips.length)rig.moveRoot(new THREE.Vector3(hips[0].x-at.x,0,hips[0].z-at.z));
    const low = rig.skinMin(), d = GROUND - low, mode = out.ground ?? 'snap';
    if (mode === 'snap' || d > 0) rig.moveRoot(new THREE.Vector3(0, d, 0));
    lows.push(low); hips.push(rig.world('hips'));
    for (const j of rig.joints) {
      const values = q.get(j), v = j.quaternion.toArray();
      if (values.length && values.at(-4) * v[0] + values.at(-3) * v[1] + values.at(-2) * v[2] + values.at(-1) * v[3] < 0) v.forEach((x, i) => { v[i] = -x; });
      values.push(...v); p.get(j).push(...j.position.toArray());
    }
    times.push(dur * f / frames); mouth.push(Math.min(1, out.mouth ?? 0), Math.min(1, out.tongue ?? 0));
  }
  baked.push({ name, times, q, p, mouth });
  const drift = Math.max(...hips.map((h) => Math.hypot(h.x - hips[0].x, h.z - hips[0].z)));
  report[name] = { duration: +dur.toFixed(2), groundFix: +Math.max(...lows.map((l) => Math.abs(GROUND - l))).toFixed(3), hipsDrift: +drift.toFixed(3) };
}
for (const a of root.listAnimations()) { for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
for (const { name, times, q, p, mouth } of baked) {
  const animation = doc.createAnimation(name), input = acc('SCALAR', times);
  for (const j of rig.joints) for (const [pathName, type, values] of [['rotation', 'VEC4', q.get(j)], ['translation', 'VEC3', p.get(j)]]) {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(acc(type, values)).setInterpolation('LINEAR');
    animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodeOf.get(j)).setTargetPath(pathName).setSampler(sampler));
  }
  weightChannel(animation, bodyNode, times, mouth);
}

// ───────── 얼굴 표면 투영: 점 (가로, 세로) 에서 방향 n 으로 얼굴 메시에 광선을 쏴 표면 위치·법선·UV·텍스처 밝기를 얻는다 ─────────
const skin = bodyNode.getSkin(), headIndex = skin.listJoints().findIndex((n) => n.getName() === 'head');
const bodyMesh = bodyNode.getMesh(), body = bodyMesh.listPrimitives()[0], P = body.getAttribute('POSITION'), UVS = body.getAttribute('TEXCOORD_0'), IDX = body.getIndices();
const JOINTS = body.getAttribute('JOINTS_0'), WEIGHTS = body.getAttribute('WEIGHTS_0');
const texture = await sharp(Buffer.from(body.getMaterial().getBaseColorTexture().getImage())).raw().toBuffer({ resolveWithObject: true });
const brightness = ([u, v]) => {
  const { data, info } = texture, x = Math.min(info.width - 1, Math.max(0, Math.floor(u * info.width))), y = Math.min(info.height - 1, Math.max(0, Math.floor(v * info.height))), o = (y * info.width + x) * info.channels;
  return (data[o] + data[o + 1] + data[o + 2]) / 3;
};
function projector(center, n) {
  const C = new THREE.Vector3(...center), side = new THREE.Vector3(n.z, 0, -n.x).normalize(), up = new THREE.Vector3(0, 1, 0), tris = [];
  for (let t = 0; t < IDX.getCount(); t += 3) {
    const ids = [0, 1, 2].map((k) => IDX.getScalar(t + k)), vs = ids.map((i) => new THREE.Vector3(...P.getElement(i, [])));
    if (vs.some((v) => v.distanceTo(C) < 0.10)) tris.push({ ids, vs, uv: ids.map((i) => UVS.getElement(i, [])) });
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  return (lx, ly) => {
    ray.origin.copy(C).addScaledVector(side, lx).addScaledVector(up, ly).addScaledVector(n, 0.05); ray.direction.copy(n).negate();
    let best = null;
    for (const { ids, vs, uv } of tris) {
      if (!ray.intersectTriangle(vs[0], vs[1], vs[2], false, hit)) continue;
      const d = ray.origin.distanceTo(hit);
      if (best && d >= best.d) continue;
      const bc = THREE.Triangle.getBarycoord(hit, vs[0], vs[1], vs[2], new THREE.Vector3());
      const normal = new THREE.Triangle(...vs).getNormal(new THREE.Vector3());
      // 얼굴 피부는 머리·목 관절에 나눠 걸려 있어, 붙이는 면도 가장 가까운 정점의 가중치를 그대로 받아야 자세가 바뀌어도 어긋나지 않는다
      const near = ids[[bc.x, bc.y, bc.z].indexOf(Math.max(bc.x, bc.y, bc.z))];
      best = { d, p: hit.clone(), normal: normal.dot(n) < 0 ? normal.negate() : normal, uv: [0, 1].map((k) => uv[0][k] * bc.x + uv[1][k] * bc.y + uv[2][k] * bc.z), skin: [JOINTS.getElement(near, []), WEIGHTS.getElement(near, [])] };
    }
    if (!best) {
      // At the seam of the separate eyeball and socket, a ray can pass
      // through a sub-millimeter gap. Project that rim onto the closest
      // actual facial triangle instead of leaving a hole in the eyelid.
      const probe=C.clone().addScaledVector(side,lx).addScaledVector(up,ly).addScaledVector(n,.012);
      for(const {ids,vs,uv} of tris){
        const triangle=new THREE.Triangle(...vs),point=triangle.closestPointToPoint(probe,new THREE.Vector3()),d=point.distanceTo(probe);
        if(best&&d>=best.d)continue;
        const bc=triangle.getBarycoord(point,new THREE.Vector3()),normal=triangle.getNormal(new THREE.Vector3());
        const near=ids[[bc.x,bc.y,bc.z].indexOf(Math.max(bc.x,bc.y,bc.z))];
        best={d,p:point,normal:normal.dot(n)<0?normal.negate():normal,uv:[0,1].map(k=>uv[0][k]*bc.x+uv[1][k]*bc.y+uv[2][k]*bc.z),skin:[JOINTS.getElement(near,[]),WEIGHTS.getElement(near,[])]};
      }
      if(!best||best.d>.035)throw Error(`No facial surface near ${lx}, ${ly}`);
    }
    return best;
  };
}
const ints = (values) => doc.createAccessor().setType('VEC4').setArray(new Uint16Array(values)).setBuffer(buffer);
const faceSkin = (skins) => ({ joints: ints(skins.flatMap(([j]) => j)), weights: acc('VEC4', skins.flatMap(([, w]) => w)) });

// ───────── 입: 텍스처의 'ㅅ' 입선(가장 어두운 줄)을 찾아, 그 아래 턱을 내리고 입선 뒤의 어두운 면을 함께 연다 ─────────
const MOUTH_W = 0.023, mouthAt = projector([MID_X, 0.420, 0.36], new THREE.Vector3(0, 0, 1));
const mouthLine = [];
for (let i = 0; i <= 16; i++) {
  const u = -1 + i / 8, lx = MOUTH_W * u;
  let best = { y: 0.414, b: Infinity };
  for (let y = 0.428; y >= 0.402; y -= 0.0005) { const b = brightness(mouthAt(lx, y - 0.420).uv); if (b < best.b) best = { y, b }; }
  mouthLine.push({ u, lx, y: best.y });
}
const lineY = (x) => { const u = Math.max(-1, Math.min(1, (x - MID_X) / MOUTH_W)), k = (u + 1) * 8, i = Math.min(15, Math.floor(k)); return mouthLine[i].y + (mouthLine[i + 1].y - mouthLine[i].y) * (k - i); };
const jaw = new Float32Array(P.getCount() * 3);
let jawVertices = 0;
for (let i = 0; i < P.getCount(); i++) {
  const [x, y, z] = P.getElement(i, []), top = lineY(x) - 0.001;
  const w = (1 - sm(0.035, 0.065, Math.abs(x - MID_X))) * (1 - sm(top - 0.006, top, y)) * sm(0.35, 0.38, y) * sm(0.31, 0.34, z);
  if (w > 0) { jawVertices++; jaw[i * 3 + 1] = -0.011 * w; jaw[i * 3 + 2] = -0.003 * w; }
}
body.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', jaw)));
body.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', new Float32Array(P.getCount() * 3))));

{
  // 닫혀 있을 땐 입선 위의 한 줄(넓이 0 → 안 보임), 열리면 내려간 아래턱까지 벌어진다
  const closed = [], open = [], idx = [], skins = [];
  mouthLine.forEach(({ u, lx, y }, i) => {
    const hit = mouthAt(lx, y - 0.420), top = hit.p.add(new THREE.Vector3(0, 0, 0.0008)), drop = 0.0105 * Math.sqrt(Math.max(0, 1 - u * u));
    closed.push(...top.toArray(), ...top.toArray()); skins.push(hit.skin, hit.skin);
    open.push(...top.toArray(), top.x, top.y - drop, top.z - 0.002 * (1 - u * u));
    if (i < mouthLine.length - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  });
  const count = closed.length / 3, { joints, weights } = faceSkin(skins);
  const inside = doc.createPrimitive().setMaterial(doc.createMaterial('Mouth interior').setBaseColorFactor([0.07, 0.02, 0.025, 1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true))
    .setAttribute('POSITION', acc('VEC3', closed)).setAttribute('NORMAL', acc('VEC3', Array.from({ length: count }, () => [0, 0, 1]).flat()))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Array(count * 2).fill(0))).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  inside.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', open.map((v, i) => v - closed[i]))));
  inside.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', new Float32Array(closed.length))));
  bodyMesh.addPrimitive(inside);
}
{
  // 혀: 입선 1.4cm 뒤(얼굴 속)에 숨어 있다가 Tongue 로 앞으로 나와 입술 밖으로 끝이 보인다. 아래턱(Mouth)을 따라 함께 내려간다
  const mid = mouthLine[8], hit = mouthAt(0, mid.y - 0.420 - 0.004), baseZ = hit.p.z - 0.014, pos = [], idx = [], cols = 6, rows = 8;
  for (let v = 0; v <= rows; v++) for (let c = 0; c <= cols; c++) {
    const u = -1 + 2 * c / cols, t = v / rows;
    pos.push(MID_X + u * 0.0065 * Math.sqrt(Math.max(0, 1 - t ** 3)), mid.y - 0.0045 - 0.0012 * (1 - u * u), baseZ + t * 0.013);
    if (v < rows && c < cols) { const a = v * (cols + 1) + c, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const count = pos.length / 3, { joints, weights } = faceSkin(Array.from({ length: count }, () => hit.skin));
  const tongue = doc.createPrimitive().setMaterial(doc.createMaterial('Cat tongue').setBaseColorFactor([0.72, 0.26, 0.32, 1]).setMetallicFactor(0).setRoughnessFactor(0.7).setDoubleSided(true))
    .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', Array.from({ length: count }, () => [0, 1, 0]).flat()))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Array(count * 2).fill(0))).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  tongue.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', Array.from({ length: count }, () => [0, -0.009, -0.002]).flat())));
  tongue.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', Array.from({ length: count }, () => [0, -0.002, 0.011]).flat())));
  bodyMesh.addPrimitive(tongue);
}
bodyMesh.setWeights([0, 0]).setExtras({ ...bodyMesh.getExtras(), targetNames: ['Mouth', 'Tongue'] });
bodyNode.setWeights([0, 0]);

// ───────── 눈꺼풀: 눈 위 가장자리에 접혀 있던 털 면이 4단계로 내려와 눈을 덮고, 다 감으면 아래 가장자리에 어두운 선이 보인다 ─────────
// 이 모델의 눈은 별도 안구 메시다. 원래 안구를 머리 관절에 붙이고,
// 같은 bind 좌표의 타원체 눈꺼풀과 닫힌 눈 선을 4단계로 움직인다.
// UV 아틀라스의 다른 조각 색이 섞이지 않도록 눈꺼풀은 단색 크림 재질을 쓴다.
const EYES = [
  {c:[-.275845,.492599,.312188],r:[.0431,.0431,.0411]},
  {c:[-.389320,.492076,.301468],r:[.0452,.0442,.0434]},
];
const lidMaterial=doc.createMaterial('British shorthair eyelids').setBaseColorFactor([.88,.73,.50,1]).setMetallicFactor(0).setRoughnessFactor(.95).setDoubleSided(true);
const creaseMaterial=doc.createMaterial('Closed eyelid crease').setBaseColorFactor([.08,.035,.015,1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
const lidMesh=doc.createMesh('Blink eyelids').setWeights([0,0,0,0]).setExtras({targetNames:['Blink25','Blink50','Blink75','Blink100']});
for(const {c,r} of EYES){
  const rows=14,cols=28,idx=[],joints=[],weights=[];
  const shape=k=>{
    const pos=[],normal=[];
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
      const theta=(.006+(Math.PI-.006)*k)*y/rows,phi=-Math.PI/2+Math.PI*x/cols;
      const sx=Math.sin(phi)*Math.sin(theta),sy=Math.cos(theta),sz=Math.cos(phi)*Math.sin(theta);
      pos.push(c[0]+r[0]*sx,c[1]+r[1]*sy,c[2]+r[2]*sz+.001);normal.push(sx,sy,sz);
    }
    return {pos,normal};
  };
  const open=shape(0);
  for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
    joints.push(headIndex,0,0,0);weights.push(1,0,0,0);
    if(y<rows&&x<cols){const a=y*(cols+1)+x,b=a+cols+1;idx.push(a,b,a+1,a+1,b,b+1)}
  }
  const lid=doc.createPrimitive().setMaterial(lidMaterial)
    .setAttribute('POSITION',acc('VEC3',open.pos)).setAttribute('NORMAL',acc('VEC3',open.normal))
    .setAttribute('JOINTS_0',ints(joints)).setAttribute('WEIGHTS_0',acc('VEC4',weights))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  for(const k of [.25,.5,.75,1]){const s=shape(k);lid.addTarget(doc.createPrimitiveTarget(`Blink${k*100}`)
    .setAttribute('POSITION',acc('VEC3',s.pos.map((v,i)=>v-open.pos[i])))
    .setAttribute('NORMAL',acc('VEC3',s.normal.map((v,i)=>v-open.normal[i]))));}
  lidMesh.addPrimitive(lid);
  const line=[],closed=[],li=[],lj=[],lw=[];
  for(let i=0;i<=28;i++){
    const u=-.94+1.88*i/28;
    for(const side of [-1,1]){
      const x=c[0]+r[0]*u,y=c[1]-.005*(1-u*u)+side*.001,z=c[2]+r[2]*Math.sqrt(1-u*u)+.002;
      line.push(x,y,z-.07);closed.push(x,y,z);lj.push(headIndex,0,0,0);lw.push(1,0,0,0);
    }
    if(i<28){const a=i*2;li.push(a,a+2,a+1,a+1,a+2,a+3)}
  }
  const crease=doc.createPrimitive().setMaterial(creaseMaterial).setAttribute('POSITION',acc('VEC3',line))
    .setAttribute('NORMAL',acc('VEC3',line.map((_,i)=>i%3===2?1:0)))
    .setAttribute('JOINTS_0',ints(lj)).setAttribute('WEIGHTS_0',acc('VEC4',lw))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(li)).setBuffer(buffer));
  for(const k of [.25,.5,.75,1])crease.addTarget(doc.createPrimitiveTarget(`Blink${k*100}`)
    .setAttribute('POSITION',acc('VEC3',line.map((v,i)=>k===1?closed[i]-v:0))));
  lidMesh.addPrimitive(crease);
}
const lidNode = doc.createNode('CatEyelids').setMesh(lidMesh).setSkin(skin).setWeights([0, 0, 0, 0])
  .setTranslation(bodyNode.getTranslation()).setRotation(bodyNode.getRotation()).setScale(bodyNode.getScale());
const scene = root.getDefaultScene() ?? root.listScenes()[0];
(bodyNode.getParentNode() ?? scene).addChild(lidNode);
const lidOf = (name) => root.listAnimations().find((a) => a.getName() === name);
weightChannel(lidOf('sleep'), lidNode, [0, CLIPS.sleep[0]], [0, 0, 0, 1, 0, 0, 0, 1]);
loveLids(weightChannel, lidOf, lidNode, CLIPS);
weightChannel(doc.createAnimation('blink'), lidNode, [0, 2.5, 2.54, 2.58, 2.62, 2.66, 2.7, 2.74, 2.78, 4.8],
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

// ───────── 이름 · 위치 · 재질 · 압축 ─────────
// 발밑 = 원점, 몸 중심선 x = 0, 엉덩이~가슴 가운데가 원점 위에 오게 감싼다. 쓰다듬는 손은 CatHead 를 찾는다
const wrap = doc.createNode('BritishShorthairCat').setTranslation([-REST_CENTER.x, -GROUND, -REST_CENTER.z]);
for (const child of scene.listChildren()) { scene.removeChild(child); wrap.addChild(child); }
scene.addChild(wrap);
rig.byName.get('head') && root.listNodes().find((n) => n.getName() === 'head').setName('CatHead');
for (const m of root.listMaterials()) if (!m.getName() || m.getName().startsWith('Material') || m.getName() === 'material_0') m.setName('British shorthair fur');
for (const m of root.listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(Math.max(0.9, m.getRoughnessFactor()));
root.getAsset().extras = { license: 'One Park asset (Meshy model and rig, animation baked by scripts/build-british-shorthair-cat-assets.mjs)', animations: [...Object.keys(CLIPS), 'blink'] };
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 90, slots: /baseColorTexture/ }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
console.log(JSON.stringify({ output: OUT, bytes: fs.statSync(OUT).size, jawVertices, mouthLine: mouthLine.map((m) => +m.y.toFixed(4)), groomPawMiss: +groomMiss.toFixed(3), materials: root.listMaterials().map((m) => m.getName()), clips: report }, null, 1));
