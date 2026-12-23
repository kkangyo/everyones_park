// 삼색 고양이(승인 레퍼런스 docs/park-cats/references/calico-cat-reference-v2.png)를 게임용 GLB 로 굽는다.
// 입력: Meshy 사족동물 리그의 동작 묶음(meshy-actions.glb: cat_idle·dog_eat·fox_sit·fox_stretch·leopard_walk_fight_back)과
// 무료 걷기·뛰기(meshy-walk/run.glb). 원본은 고치지 않는다. 고등어 태비(build-mackerel-tabby-cat-assets.mjs)와 같은 방식이다.
// - 게임 고양이 동작(CAT_ACTIONS) 16개를 모두 같은 44개 관절 키프레임으로 다시 굽는다.
// - 레퍼런스 구도 때문에 메시의 얼굴이 몸보다 FACE_SIDE 각도(약 44°)만큼 왼쪽(+x)으로 돌아 있다. 메시는 그대로 두고
//   모든 동작에서 목을 돌려 얼굴이 몸 정면을 보게 한다. 입·혀·눈꺼풀도 이 얼굴 축 기준으로 붙인다.
// - 이 리그는 몸 가운데가 원점이라 bind 바닥이 FLOOR(y=-0.318)이고, 어깨뼈(clavicle)가 곧 위팔이며 앞발 뼈(frontFoot)가 없다.
// - 눈꺼풀(4단계 모프, 털색이 다른 두 눈 둘레에 맞춘 색), 입 벌림(아래턱 + 입 안 어두운 면), 핥는 혀 모프를 더한다.
// node <도구폴더>/build-calico-cat-assets.mjs [출력.glb]   (build-tabby-cat-assets.mjs 와 같은 의존성 폴더에 복사해 저장소 루트에서 실행)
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
// 브리티시 쇼트헤어 스크립트와 같은 관절 이름으로 맞춘다 (원본 파일은 그대로).
// 뒷발 전체가 rearFoot 에, 발끝이 rearToe 에 걸려 있어 브리티시의 rearLeg_04(발)·rearFoot(발끝)에 대응시킨다.
// 어깨뼈(clavicle)는 어깨에서 팔꿈치까지 이어지는 위팔이라 frontUpr 로 부르고, 어깨 위치도 이 관절로 잰다.
class Rig extends BaseRig {
  constructor(doc) {
    const aliases={spine_04:'spine_03',tail_03:'tail2',tail2:'tail3',tail3:'tail_04','clavicle.L':'frontUpr.L','clavicle.R':'frontUpr.R',
      'rearFoot.L':'rearLeg.L_04','rearFoot.R':'rearLeg.R_04','rearToe.L':'rearFoot.L','rearToe.R':'rearFoot.R'};
    const nodes=doc.getRoot().listNodes().map(n=>[n,aliases[n.getName()]]);
    for(const [n,name] of nodes)if(name)n.setName(name);
    const root=doc.getRoot(),meshNode=root.listNodes().find(n=>n.getMesh()&&n.getSkin());
    const prim=meshNode.getMesh().listPrimitives()[0],P=prim.getAttribute('POSITION');
    // Stabilize the paw surface independently of the wrist/shin bend.
    {
      const joints=meshNode.getSkin().listJoints(),J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0');
      for(let i=0;i<P.getCount();i++){
        const y=P.getElement(i,[])[1]-FLOOR;
        if(y<.055){
          const js=J.getElement(i,[]),ws=W.getElement(i,[]),name=joints[js[ws.indexOf(Math.max(...ws))]].getName(),m=name.match(/^front(?:Foot|Toe|Horselink)\.([LR])$/);if(!m)continue;
          const foot=joints.findIndex(n=>n.getName()==='frontHorselink.'+m[1]),rigid=1-sm(.025,.055,y),map=new Map();for(let k=0;k<4;k++)if(ws[k])map.set(js[k],(map.get(js[k])||0)+ws[k]*(1-rigid));map.set(foot,(map.get(foot)||0)+rigid);const top=[...map].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((s,p)=>s+p[1],0);J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum));
        }
      }
    }
    // A shallow compressed pad gives a resting paw a real contact area.
    // Keep the sole on its paw bone; shin/toe helpers must not curl its edge.
    // 이 모델의 뒷발바닥은 bind 바닥(FLOOR)보다 조금 위에 둥글게 있어, 발마다 가장 낮은 점을 기준으로 누른다.
    const joints=meshNode.getSkin().listJoints(),J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0'),N=prim.getAttribute('NORMAL');
    const rearPaw=i=>{const js=J.getElement(i,[]),ws=W.getElement(i,[]),m=joints[js[ws.indexOf(Math.max(...ws))]].getName().match(/^rear(?:Leg\.([LR])_04|Foot\.([LR]))$/);return m&&(m[1]||m[2])};
    const soleLow={L:Infinity,R:Infinity};for(let i=0;i<P.getCount();i++){const side=rearPaw(i);if(side)soleLow[side]=Math.min(soleLow[side],P.getElement(i,[])[1])}
    for(let i=0;i<P.getCount();i++){
      const p=P.getElement(i,[]),js=J.getElement(i,[]),ws=W.getElement(i,[]),side=rearPaw(i);
      if(!side||p[1]-soleLow[side]>=.025)continue;
      const ankle=joints.findIndex(n=>n.getName()==='rearLeg.'+side+'_04'),y=p[1]-soleLow[side];
      const flat=1-sm(.008,.02,y),rigid=1-sm(.008,.025,y);
      p[1]=FLOOR+.001+(y-.001)*(1-flat);P.setElement(i,p);
      if(flat&&N){const n=new THREE.Vector3().fromArray(N.getElement(i,[])).lerp(new THREE.Vector3(0,-1,0),flat).normalize();N.setElement(i,n.toArray())}
      const weights=new Map();for(let k=0;k<4;k++)if(ws[k])weights.set(js[k],(weights.get(js[k])||0)+ws[k]*(1-rigid));
      weights.set(ankle,(weights.get(ankle)||0)+rigid);
      const top=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((a,p)=>a+p[1],0);
      J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum));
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
const dir = 'docs/park-cats/calico-cat-v1', OUT = process.argv[2] ?? 'assets/models/cat-calico.glb';
// 바닥 = 쉬는 자세 스킨 최저점. 얼굴 축은 두 눈알 중심(bind 좌표, 왼눈은 따로 떨어진 안구 부품, 오른눈은 눈 뼈 head_02 위치)으로 잰다:
// FACE_SIDE = 오른눈 → 왼눈, FACE_N = 얼굴 정면, FACE_O = 두 눈 가운데. 입선은 눈 가운데에서 6cm 아래·4.4cm 앞
const FLOOR = -0.318, FPS = 24, GROUND = 0, TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const EYES_AT = [new THREE.Vector3(0.095, 0.151, 0.357), new THREE.Vector3(0.033, 0.152, 0.417)];
const FACE_SIDE = EYES_AT[0].clone().sub(EYES_AT[1]).setY(0).normalize(), FACE_N = new THREE.Vector3(-FACE_SIDE.z, 0, FACE_SIDE.x);
const FACE_O = EYES_AT[0].clone().add(EYES_AT[1]).multiplyScalar(0.5);
const MOUTH = FACE_O.clone().addScaledVector(FACE_N, 0.044).addScaledVector(UP, -0.060);
/** 얼굴 좌표(가로 x, 세로 y, 앞 z; FACE_O 기준) → bind 좌표 */
const face = (x, y, z, o = FACE_O) => o.clone().addScaledVector(FACE_SIDE, x).addScaledVector(UP, y).addScaledVector(FACE_N, z);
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
  stretch: source(rig, 'fox_stretch'),
  back: source(rig, 'leopard_walk_fight_back'), walk: source(walkRig, 'Walking'), run: source(runRig, 'Running'),
};
/** 원본 클립 t 초 자세를 출력 리그에 */
const JAW = ['jaw'];
function base(s, t) {
  s.r.pose(s.a, ((t % s.dur) + s.dur) % s.dur); if (s.r !== rig) rig.copyFrom(s.r);
  for (const n of JAW) { const j = rig.byName.get(n), r = j.userData.rest; j.position.copy(r.p); j.quaternion.copy(r.q); }
  // 몸 가운데가 원점인 리그라 프리셋 자세의 발이 y=FLOOR 에 있다. 바닥(GROUND=0)으로 올린다
  rig.moveRoot(new THREE.Vector3(0, GROUND - FLOOR, 0)); squareUp();
}
const feet = () => Object.fromEntries(Object.entries(LEGS).map(([k, l]) => [k, rig.world(l.end)]));
const plant = (targets, skip = []) => { for (const [k, l] of Object.entries(LEGS)) if (!skip.includes(k)) rig.solve(l.chain, l.end, targets[k]); };
const center = () => { const h = rig.world('hips'), c = rig.world('chest'); return new THREE.Vector3((h.x + c.x) / 2, 0, (h.z + c.z) / 2); };
rig.reset(); rig.update();
let REST_CENTER;

// 방향이 틀어진 프리셋 (측정값): 여우 앉기는 어깨가 -6° 옆을 본다.
// 몸은 어깨 축(오른 어깨 → 왼 어깨)이 옆(+x)을 향하게 돌리고, 얼굴은 목 네 마디를 세로축으로 나눠 돌려 몸과 같은 정면을 보게 한다.
// 얼굴 방향은 목→머리 위치가 아니라 머리 관절의 정면 축(쉬는 자세 +z)으로 잰다 (자세에 따라 둘이 20° 넘게 어긋난다)
// 머리가 몸과 떨어진 부품이라, 얼굴 방향을 목에서 돌리면 목덜미 피부가 비틀려 머리 뒷단과 벌어진다. 머리 관절만 돌린다
const NECK = ['head'];
// 머리 관절 축이 아니라 메시 얼굴 축(FACE_N)을 머리에 붙여 따라간다
const headForward = () => rig.skinPoint('head', FACE_O.clone().add(FACE_N)).sub(rig.skinPoint('head', FACE_O)).normalize();
const faceYaw = () => { const f = headForward(); return Math.atan2(f.x, f.z); };
function squareUp() {
  rig.yawRoot(Math.PI / 2 - rig.yawOf('frontUpr.R', 'frontUpr.L'), rig.world('hips'));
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
  for(const n of ['frontFoot.'+side,end].filter(n=>rig.byName.has(n))){const r=bindPaw?rig.byName.get(n).userData.rest:standing.get(n);rig.byName.get(n).quaternion.copy(r.q)}
  worldQ(wrist,q);const offset=rig.world(end).sub(rig.world(wrist));
  twoBone('frontUpr.'+side,'frontLwr.'+side,wrist,toe.clone().sub(offset),pole);worldQ(wrist,q);
}
function rearLeg(side,foot,kneePole=null) {
  const upper='rearUpr.'+side,knee='rearLwr.'+side,hock='rearHorselink.'+side,ankle='rearLeg.'+side+'_04',end='rearFoot.'+side;
  for(const n of [upper,knee,hock,ankle,end])rig.byName.get(n).quaternion.copy(standing.get(n).q);rig.update();
  const s=side==='L'?1:-1;
  // The generated mesh puts almost the entire rear paw on rearLeg_04,
  // not rearFoot. Keep that joint level; fold the hock above/behind it.
  worldQ(ankle,pawRest['rearAnkle.'+side]);
  const ankleAt=foot.clone().sub(rig.world(end).sub(rig.world(ankle)));
  const length=rig.world(hock).distanceTo(rig.world(ankle));
  const hockAt=ankleAt.clone().add(new THREE.Vector3(s*.012,.01,-Math.sqrt(length*length-.012*.012-.01*.01)));
  twoBone(upper,knee,hock,hockAt,kneePole?kneePole.clone().setX(s*kneePole.x):new THREE.Vector3(s*.2,0,1));
  aim(hock,ankle,ankleAt);worldQ(ankle,pawRest['rearAnkle.'+side]);
  worldQ(end,pawRest['rear.'+side]);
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
  worldQ('rearFoot.L',pawRest['rear.L']);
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
  for(const [parent,a,b] of [['hips','rearUpr.R','rearUpr.L'],['chest','frontUpr.R','frontUpr.L']]){
    const lateral=rig.world(b).sub(rig.world(a)).normalize();
    const q=new THREE.Quaternion().setFromUnitVectors(lateral,new THREE.Vector3(1,0,0));
    worldQ(parent,q.multiply(rig.byName.get(parent).getWorldQuaternion(new THREE.Quaternion())));
  }
  // 이 리그의 고양이 쉬기 프리셋은 등을 옆으로 휘어 가슴이 엉덩이보다 4cm 옆에 온다. 등 두 마디를 세로축으로 돌려 가슴을 골반 앞에 두고,
  // 어깨 방향은 그대로 두도록 가슴 관절에서 되돌린다 (어깨가 돌면 squareUp 이 몸 전체를 반대로 돌린다)
  for(let pass=0;pass<4;pass++){
    const rearX=(rig.world('rearUpr.L').x+rig.world('rearUpr.R').x)*.5,c=rig.world('chest'),dz=c.z-rig.world('spine2').z;
    const a=Math.atan2(rearX-c.x,dz)*.5;rig.turnWorld('spine2',UP,a);rig.turnWorld('spine_03',UP,a);rig.turnWorld('chest',UP,-2*a);
  }
  squareUp();
  const fore=rig.world('frontUpr.L').add(rig.world('frontUpr.R')).multiplyScalar(.5);
  const rear=rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  rig.moveRoot(new THREE.Vector3(REST_CENTER.x-(fore.x+rear.x)*.5,0,0));
}
// 앉기: 이 고양이 비율에서 여우 앉기 프리셋은 엉덩이를 바닥 아래로 넣어, 먼저 몸 최저점을 바닥에 올린 뒤 발을 디딘다.
// 발 목표는 몸 중심선에서 옆(x)·어깨(frontUpr)/엉덩이 관절에서 앞(z) 거리. 숲이처럼 앞다리가 어깨에서 수직으로 내려와 앞발이 가슴 밑에 오게 한다
const SIT = { fore: { x: 0.055, z: 0.01 }, rear: { x: 0.09, z: 0.15 } };
function sitPose(t) {
  base(SRC.sit,0);straightenTorso();rig.moveRoot(new THREE.Vector3(0,GROUND-rig.skinMin(),0));
  // 어깨뼈 없이 위팔이 몸통에 바로 붙은 리그라, 프리셋의 어깨 높이에서는 앞다리를 다 펴도 바닥에 닿지 않는다.
  // 앞다리 길이의 92% 로 닿을 때까지 엉덩이를 축으로 상체를 앞으로 숙인다
  {
    const len=(a,b)=>rig.world(a).distanceTo(rig.world(b)),reach=(len('frontUpr.L','frontLwr.L')+len('frontLwr.L','frontHorselink.L')+len('frontHorselink.L','frontToe.L'))*.92+.025;
    for(let i=0;i<12;i++){
      const pivot=rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5),over=Math.max(rig.world('frontUpr.L').y,rig.world('frontUpr.R').y)-reach;if(over<.001)break;
      const T=v=>new THREE.Matrix4().makeTranslation(v.x,v.y,v.z),a=over/Math.max(.05,rig.world('frontUpr.L').z-pivot.z);
      rig.setRootWorld(T(pivot).multiply(new THREE.Matrix4().makeRotationX(a)).multiply(T(pivot.clone().negate())).multiply(rig.byName.get('root').matrixWorld));
    }
    rig.moveRoot(new THREE.Vector3(0,GROUND-rig.skinMin(),0));
  }
  // Correct the fox preset's asymmetric hindquarters and floating forepaws.
  const c=rig.world('chest'),h=rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  for(const side of ['L','R']){
    const s=side==='L'?1:-1;
    const ft=new THREE.Vector3(c.x+s*SIT.fore.x,.025,rig.world('frontUpr.'+side).z+SIT.fore.z);
    for(let i=0;i<8;i++){frontLeg(side,ft);ft.y-=sole('front.'+side)}
    const rt=new THREE.Vector3(h.x+s*SIT.rear.x,.033,h.z+SIT.rear.z);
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
  const names=kind==='front'?['frontHorselink.'+side,'frontFoot.'+side,'frontToe.'+side]:['rearLeg.'+side+'_04','rearFoot.'+side];
  pawVertices[key]=rig.verts.filter(v=>names.includes(rig.joints[v.j[v.w.indexOf(Math.max(...v.w))]].name));
}
// The bind mesh has level rear soles. The animated idle preset pitches
// them down onto their toes, so it is unsuitable as a flat-paw reference.
const bindWorld=name=>rig.ibm[rig.joints.indexOf(rig.byName.get(name))].clone().invert();
const bindLateral=new THREE.Vector3().setFromMatrixPosition(bindWorld('rearUpr.L')).sub(new THREE.Vector3().setFromMatrixPosition(bindWorld('rearUpr.R')));
const rearYaw=new THREE.Quaternion().setFromAxisAngle(UP,Math.atan2(bindLateral.z,bindLateral.x));
for(const side of ['L','R'])for(const [key,name] of [['rearAnkle','rearLeg.'+side+'_04'],['rear','rearFoot.'+side]]){
  const q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(bindWorld(name)));
  pawRest[key+'.'+side]=rearYaw.clone().multiply(q);
}
// 엎드린 고양이(공원의 치즈 태비 식빵·잠도 같다)는 목을 움츠려 머리를 가슴 바로 위에 낮게 둔다. 목 두 마디를 앞으로 접어
// 머리 관절을 바닥 위 height 에 두고(서 있을 때 0.57), 머리는 얼굴 기울기 pitch(+ = 위를 봄)로 맞춘다
const SIDE = new THREE.Vector3(1, 0, 0);
const facePitch = () => { const f = headForward(); return Math.atan2(f.y, Math.hypot(f.x, f.z)); };
// 식빵 몸통 (회색 노르웨이 숲 고양이의 식빵과 같은 원칙): 서기 자세에서 몸을 내려 가슴·배를 바닥에 붙이고,
// 앞발은 손목을 접어 가슴 밑에, 뒷다리는 무릎을 바깥으로 벌려 배 옆에 납작하게 접어 발이 몸통에 덮이게 한다.
// 새끼 고양이라 다리가 길어, 배를 바닥에 대도 어깨가 높다. 팔꿈치를 뒤로 접으면 등 위로 솟으므로
// 팔꿈치는 어깨 아래 앞쪽으로 내리고 앞발을 가슴 밑 안쪽으로 접어 넣는다.
// 뒷발은 벌리지 않고 엉덩이 밑에 모아, 무릎도 바깥보다 앞을 향해 접는다.
// 발·무릎이 몸통보다 아래로 나오면 굽기의 최저점 맞춤이 몸 전체를 들어 올리므로 발 목표는 바닥 위 털 속에 둔다.
const LOAF = { drop: 0.20, pitch: 0, fore: { x: 0.04, y: 0.02, z: 0.02 }, curl: 0.6, elbow: new THREE.Vector3(0, -1, 0.6).normalize(),
  rear: { x: 0.065, y: 0.02, z: 0.12 }, knee: new THREE.Vector3(0.3, 0, 1), tail: 0.6 };
function loafBody(breath = 0) {
  base(SRC.idle, 0); straightenTorso();
  rig.moveRoot(new THREE.Vector3(0, -LOAF.drop, 0));
  const pivot = rig.world('chest'), T = (v) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
  rig.setRootWorld(T(pivot).multiply(new THREE.Matrix4().makeRotationX(LOAF.pitch)).multiply(T(pivot.clone().negate())).multiply(rig.byName.get('root').matrixWorld));
  const c = rig.world('chest'), h = rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  const foreX = (rig.world('frontUpr.L').x + rig.world('frontUpr.R').x) * .5;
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
// 엎드린 머리 관절 높이·얼굴 숙임·갸웃. 머리가 따로 떨어진 부품이라 고개를 많이 숙이거나 갸웃하면 머리 뒷단이 목덜미에서 들려
// 틈이 보인다. 버터(식빵 27·잠 24cm, 숙임 -0.25, 갸웃 0.22)보다 식빵 머리를 높이고 잠의 숙임·갸웃을 줄인다
const HEAD = { loaf: 0.33, sleep: 0.23, sleepPitch: -0.1, sleepTilt: 0.1 };
function settleHead(height, pitch) {
  for (let i = 0; i < 30; i++) {
    const err = rig.world('head').y - (GROUND + height);
    if (Math.abs(err) < 0.0005) break;
    const a = Math.max(-0.12, Math.min(0.12, err * 3));
    rig.turnWorld('neck_01', SIDE, a * 0.6); rig.turnWorld('neck1', SIDE, a * 0.4);
    // 목이 닿지 않는 높이면 목이 뒤로 넘어가 머리가 뒤집힌다. 더 가까워지지 않으면 되돌리고 멈춘다
    if (Math.abs(rig.world('head').y - (GROUND + height)) > Math.abs(err)) { rig.turnWorld('neck1', SIDE, -a * 0.4); rig.turnWorld('neck_01', SIDE, -a * 0.6); break; }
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
    settleHead(HEAD.loaf + 0.03 * look, -0.08 + 0.1 * look + 0.012 * Math.sin(k * TAU * 2));
    rig.turnWorld('head', UP, 0.22 * look * Math.sin((k - 0.42) / 0.48 * TAU));
  }],
  // 잠: 같은 엎드린 몸에서 고개를 앞발 위로 떨구고 살짝 갸웃한다. 숨쉬기는 등을 조금씩 부풀린다
  sleep: [4, (k) => {
    loafBody(0.5 - 0.5 * Math.cos(k * TAU));
    settleHead(HEAD.sleep, HEAD.sleepPitch);
    rig.turnWorld('head', headForward(), HEAD.sleepTilt);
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
  ...loveClips({ rig, THREE, SRC, FPS, base, sitPose, loafBody, frontLeg, rearLeg, mirrorRightRear, feet, pawRest, sm }),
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
  // 빠르게 돌리는 클립(종종걸음)은 원본 걷기와 같은 프레임 수로 구워, 프레임 사이 보간에 발이 바닥을 파고들지 않게 한다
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
// 가로 lx 는 얼굴 가로축(FACE_SIDE) 거리, 세로 y 는 bind 높이. 광선은 얼굴 정면(FACE_N) 반대로 쏜다
const MOUTH_W = 0.019, MOUTH_Y = MOUTH.y, mouthAt = projector(face(0, MOUTH_Y - FACE_O.y, 0.02).toArray(), FACE_N);
const mouthLine = [];
for (let i = 0; i <= 16; i++) {
  const u = -1 + i / 8, lx = MOUTH_W * u;
  let best = { y: MOUTH_Y, b: Infinity };
  for (let y = MOUTH_Y + 0.010; y >= MOUTH_Y - 0.014; y -= 0.0005) { const b = brightness(mouthAt(lx, y - MOUTH_Y).uv); if (b < best.b) best = { y, b }; }
  mouthLine.push({ u, lx, y: best.y });
}
const lineY = (x) => { const u = Math.max(-1, Math.min(1, x / MOUTH_W)), k = (u + 1) * 8, i = Math.min(15, Math.floor(k)); return mouthLine[i].y + (mouthLine[i + 1].y - mouthLine[i].y) * (k - i); };
const jaw = new Float32Array(P.getCount() * 3);
let jawVertices = 0;
for (let i = 0; i < P.getCount(); i++) {
  const p = new THREE.Vector3(...P.getElement(i, [])), q = p.clone().sub(FACE_O), x = q.dot(FACE_SIDE), z = q.dot(FACE_N), y = p.y, top = lineY(x) - 0.001;
  const w = (1 - sm(0.035, 0.065, Math.abs(x))) * (1 - sm(top - 0.006, top, y)) * sm(MOUTH_Y - 0.064, MOUTH_Y - 0.034, y) * sm(-0.016, 0.014, z);
  if (w > 0) { jawVertices++; const d = new THREE.Vector3().addScaledVector(UP, -0.011 * w).addScaledVector(FACE_N, -0.003 * w); jaw.set(d.toArray(), i * 3); }
}
body.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', jaw)));
body.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', new Float32Array(P.getCount() * 3))));

{
  // 닫혀 있을 땐 입선 위의 한 줄(넓이 0 → 안 보임), 열리면 내려간 아래턱까지 벌어진다
  const closed = [], open = [], idx = [], skins = [];
  mouthLine.forEach(({ u, lx, y }, i) => {
    const hit = mouthAt(lx, y - MOUTH_Y), top = hit.p.addScaledVector(FACE_N, 0.0008), drop = 0.0105 * Math.sqrt(Math.max(0, 1 - u * u));
    closed.push(...top.toArray(), ...top.toArray()); skins.push(hit.skin, hit.skin);
    open.push(...top.toArray(), ...top.clone().addScaledVector(UP, -drop).addScaledVector(FACE_N, -0.002 * (1 - u * u)).toArray());
    if (i < mouthLine.length - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  });
  const count = closed.length / 3, { joints, weights } = faceSkin(skins);
  const inside = doc.createPrimitive().setMaterial(doc.createMaterial('Mouth interior').setBaseColorFactor([0.07, 0.02, 0.025, 1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true))
    .setAttribute('POSITION', acc('VEC3', closed)).setAttribute('NORMAL', acc('VEC3', Array.from({ length: count }, () => FACE_N.toArray()).flat()))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Array(count * 2).fill(0))).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  inside.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', open.map((v, i) => v - closed[i]))));
  inside.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', new Float32Array(closed.length))));
  bodyMesh.addPrimitive(inside);
}
{
  // 혀: 입선 1.4cm 뒤(얼굴 속)에 숨어 있다가 Tongue 로 앞으로 나와 입술 밖으로 끝이 보인다. 아래턱(Mouth)을 따라 함께 내려간다
  const mid = mouthLine[8], hit = mouthAt(0, mid.y - MOUTH_Y - 0.004), back = hit.p.clone().addScaledVector(FACE_N, -0.014), pos = [], idx = [], cols = 6, rows = 8;
  for (let v = 0; v <= rows; v++) for (let c = 0; c <= cols; c++) {
    const u = -1 + 2 * c / cols, t = v / rows;
    pos.push(...back.clone().setY(mid.y - 0.0045 - 0.0012 * (1 - u * u)).addScaledVector(FACE_SIDE, u * 0.0065 * Math.sqrt(Math.max(0, 1 - t ** 3))).addScaledVector(FACE_N, t * 0.013).toArray());
    if (v < rows && c < cols) { const a = v * (cols + 1) + c, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const count = pos.length / 3, { joints, weights } = faceSkin(Array.from({ length: count }, () => hit.skin));
  const tongue = doc.createPrimitive().setMaterial(doc.createMaterial('Cat tongue').setBaseColorFactor([0.72, 0.26, 0.32, 1]).setMetallicFactor(0).setRoughnessFactor(0.7).setDoubleSided(true))
    .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', Array.from({ length: count }, () => [0, 1, 0]).flat()))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Array(count * 2).fill(0))).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  tongue.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', Array.from({ length: count }, () => [...new THREE.Vector3().addScaledVector(UP, -0.009).addScaledVector(FACE_N, -0.002).toArray()]).flat())));
  tongue.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', Array.from({ length: count }, () => [...new THREE.Vector3().addScaledVector(UP, -0.002).addScaledVector(FACE_N, 0.011).toArray()]).flat())));
  bodyMesh.addPrimitive(tongue);
}
bodyMesh.setWeights([0, 0]).setExtras({ ...bodyMesh.getExtras(), targetNames: ['Mouth', 'Tongue'] });
bodyNode.setWeights([0, 0]);

// ───────── 눈꺼풀: 눈 위 가장자리에 접혀 있던 털 면이 4단계로 내려와 눈을 덮고, 다 감으면 아래 가장자리에 어두운 선이 보인다 ─────────
// 안구(지름 6.3cm 구) 둘레에 같은 bind 좌표의 타원체 눈꺼풀과 닫힌 눈 선을 붙여 4단계로 움직인다. 얼굴이 돌아 있어 얼굴 축 기준으로 만든다.
// UV 아틀라스의 다른 조각 색이 섞이지 않도록 눈꺼풀은 눈 위 털의 평균색(회색) 단색 재질을 쓴다.
// 왼눈(+x) 둘레는 검은 털, 오른눈 둘레는 주황 털이라 눈꺼풀 색을 눈마다 따로 둔다
const EYES = [{ c: EYES_AT[0], r: [.044, .043, .044], color: [.05, .045, .045, 1] }, { c: EYES_AT[1], r: [.044, .043, .044], color: [.7, .24, .05, 1] }];
const creaseMaterial=doc.createMaterial('Closed eyelid crease').setBaseColorFactor([.08,.035,.015,1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
const lidMesh=doc.createMesh('Blink eyelids').setWeights([0,0,0,0]).setExtras({targetNames:['Blink25','Blink50','Blink75','Blink100']});
for(const {c,r,color} of EYES){
  const lidMaterial=doc.createMaterial('Calico eyelids').setBaseColorFactor(color).setMetallicFactor(0).setRoughnessFactor(.95).setDoubleSided(true);
  const rows=14,cols=28,idx=[],joints=[],weights=[];
  const shape=k=>{
    const pos=[],normal=[];
    for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
      const theta=(.006+(Math.PI-.006)*k)*y/rows,phi=-Math.PI/2+Math.PI*x/cols;
      const sx=Math.sin(phi)*Math.sin(theta),sy=Math.cos(theta),sz=Math.cos(phi)*Math.sin(theta);
      pos.push(...face(r[0]*sx,r[1]*sy,r[2]*sz+.001,c).toArray());normal.push(...face(sx,sy,sz,new THREE.Vector3()).toArray());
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
      const at=face(r[0]*u,-.005*(1-u*u)+side*.001,r[2]*Math.sqrt(1-u*u)+.002,c);
      line.push(...at.clone().addScaledVector(FACE_N,-.07).toArray());closed.push(...at.toArray());lj.push(headIndex,0,0,0);lw.push(1,0,0,0);
    }
    if(i<28){const a=i*2;li.push(a,a+2,a+1,a+1,a+2,a+3)}
  }
  const crease=doc.createPrimitive().setMaterial(creaseMaterial).setAttribute('POSITION',acc('VEC3',line))
    .setAttribute('NORMAL',acc('VEC3',line.map((_,i)=>FACE_N.getComponent(i%3))))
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
const wrap = doc.createNode('CalicoCat').setTranslation([-REST_CENTER.x, -GROUND, -REST_CENTER.z]);
for (const child of scene.listChildren()) { scene.removeChild(child); wrap.addChild(child); }
scene.addChild(wrap);
rig.byName.get('head') && root.listNodes().find((n) => n.getName() === 'head').setName('CatHead');
for (const m of root.listMaterials()) if (!m.getName() || m.getName().startsWith('Material') || m.getName() === 'material_0') m.setName('Calico fur');
for (const m of root.listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(Math.max(0.9, m.getRoughnessFactor()));
root.getAsset().extras = { license: 'One Park asset (Meshy model and rig, animation baked by scripts/build-calico-cat-assets.mjs)', animations: [...Object.keys(CLIPS), 'blink'] };
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 90, slots: /baseColorTexture/ }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
console.log(JSON.stringify({ output: OUT, bytes: fs.statSync(OUT).size, jawVertices, mouthLine: mouthLine.map((m) => +m.y.toFixed(4)), groomPawMiss: +groomMiss.toFixed(3), materials: root.listMaterials().map((m) => m.getName()), clips: report }, null, 1));
