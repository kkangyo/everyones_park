// 노르웨이 숲 고양이 제작용 리그 도구. glTF-Transform 문서의 노드·스킨·애니메이션을 three.js 객체로 옮겨
// 클립 샘플링(FK), 실제 스킨 변형 최저점, 다리 IK 를 계산한다. 패키지 import 없이 게임과 같은 three r128 을 쓴다.
import fs from 'node:fs';
import vm from 'node:vm';

export function loadTHREE() {
  const context = {};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('apps/client/park3d/three.min.js', 'utf8'), context);
  return context.THREE;
}
const THREE = loadTHREE();
export { THREE };

/** 선형 보간 샘플링. rotation 은 slerp */
function sampleChannel(sampler, t, path) {
  const times = sampler.getInput().getArray(), out = sampler.getOutput(), n = out.getElementSize();
  if (t <= times[0]) return out.getElement(0, []);
  const last = times.length - 1;
  if (t >= times[last]) return out.getElement(last, []);
  let i = 0;
  while (times[i + 1] < t) i++;
  const k = (t - times[i]) / (times[i + 1] - times[i]), a = out.getElement(i, []), b = out.getElement(i + 1, []);
  if (path === 'rotation') {
    const q = new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b), k);
    return [q.x, q.y, q.z, q.w];
  }
  return a.map((v, j) => v + (b[j] - v) * k).slice(0, n);
}

export class Rig {
  constructor(doc) {
    const root = doc.getRoot(), scene = root.getDefaultScene() ?? root.listScenes()[0];
    this.doc = doc;
    this.objects = new Map();
    this.byName = new Map();
    this.scene = new THREE.Object3D();
    const add = (node, parent) => {
      const o = new THREE.Object3D();
      o.name = node.getName();
      o.position.fromArray(node.getTranslation());
      o.quaternion.fromArray(node.getRotation());
      o.scale.fromArray(node.getScale());
      o.userData.rest = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() };
      parent.add(o);
      this.objects.set(node, o);
      this.byName.set(o.name, o);
      for (const child of node.listChildren()) add(child, o);
    };
    for (const node of scene.listChildren()) add(node, this.scene);
    const skinNode = root.listNodes().find((n) => n.getSkin() && n.getMesh());
    this.skinNode = skinNode;
    this.skin = skinNode.getSkin();
    this.joints = this.skin.listJoints().map((n) => this.objects.get(n));
    const ibm = this.skin.getInverseBindMatrices();
    this.ibm = this.joints.map((_, i) => new THREE.Matrix4().fromArray(ibm.getElement(i, [])));
    const prim = skinNode.getMesh().listPrimitives()[0];
    this.prim = prim;
    const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    this.verts = [];
    for (let i = 0; i < P.getCount(); i++) this.verts.push({ p: new THREE.Vector3().fromArray(P.getElement(i, [])), j: J.getElement(i, []), w: W.getElement(i, []) });
  }
  reset() {
    for (const o of this.objects.values()) { const r = o.userData.rest; o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s); }
  }
  /** 클립 하나의 t 시점 자세를 적용한다 */
  pose(animation, t) {
    this.reset();
    for (const channel of animation.listChannels()) {
      const o = this.objects.get(channel.getTargetNode()), path = channel.getTargetPath();
      if (!o || path === 'weights') continue;
      const v = sampleChannel(channel.getSampler(), t, path);
      if (path === 'rotation') o.quaternion.fromArray(v); else if (path === 'translation') o.position.fromArray(v); else o.scale.fromArray(v);
    }
    this.update();
  }
  update() { this.scene.updateMatrixWorld(true); }
  world(name) { return this.byName.get(name).getWorldPosition(new THREE.Vector3()); }
  /**
   * 다른 파일(같은 리그)의 자세를 옮긴다. root 는 armature 부모 회전이 파일마다 달라(묶음 동작 +90° X, 걷기·뛰기 Y-up)
   * 이름만 맞춰 복사하면 고양이가 앞으로 넘어진다. 그래서 root 는 월드 변환을 맞추고, 나머지는 local 값을 그대로 쓴다.
   */
  copyFrom(source) {
    this.update();
    for (const j of this.joints) {
      const s = source.byName.get(j.name);
      if (!s) throw new Error(`Missing joint ${j.name}`);
      if (j.name === 'root') new THREE.Matrix4().copy(j.parent.matrixWorld).invert().multiply(s.matrixWorld).decompose(j.position, j.quaternion, new THREE.Vector3());
      else { j.position.copy(s.position); j.quaternion.copy(s.quaternion); }
      j.scale.set(1, 1, 1);
    }
    this.update();
  }
  capture() { return new Map(this.joints.map((j) => [j.name, { p: j.position.clone(), q: j.quaternion.clone() }])); }
  /** 두 자세를 k 로 섞는다 (b 가 없으면 a 그대로) */
  apply(a, b = null, k = 0) {
    for (const j of this.joints) {
      const x = a.get(j.name), y = b?.get(j.name);
      j.position.copy(x.p); j.quaternion.copy(x.q);
      if (y) { j.position.lerp(y.p, k); j.quaternion.slerp(y.q, k); }
    }
    this.update();
  }
  /** root 의 월드 변환을 m 으로 */
  setRootWorld(m) {
    const root = this.byName.get('root');
    this.update();
    new THREE.Matrix4().copy(root.parent.matrixWorld).invert().multiply(m).decompose(root.position, root.quaternion, new THREE.Vector3());
    this.update();
  }
  moveRoot(v) { this.setRootWorld(new THREE.Matrix4().makeTranslation(v.x, v.y, v.z).multiply(this.byName.get('root').matrixWorld)); }
  /** 세로축(월드 y) 둘레로 pivot 을 중심으로 돌린다 */
  yawRoot(angle, pivot) {
    const T = (x, z) => new THREE.Matrix4().makeTranslation(x, 0, z);
    this.setRootWorld(T(pivot.x, pivot.z).multiply(new THREE.Matrix4().makeRotationY(angle)).multiply(T(-pivot.x, -pivot.z)).multiply(this.byName.get('root').matrixWorld));
  }
  /** 스킨 공간의 점 v 를 관절 name 에 100% 붙어 있다고 보고 현재 월드 위치로 */
  skinPoint(name, v) {
    const i = this.joints.indexOf(this.byName.get(name));
    return v.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(this.joints[i].matrixWorld, this.ibm[i]));
  }
  /** 실제 스킨 변형 후 정점 최저 높이 */
  skinMin() {
    const mats = this.joints.map((j, i) => new THREE.Matrix4().multiplyMatrices(j.matrixWorld, this.ibm[i]));
    const v = new THREE.Vector3(), acc = new THREE.Vector3();
    let low = Infinity;
    for (const { p, j, w } of this.verts) {
      acc.set(0, 0, 0);
      for (let k = 0; k < 4; k++) if (w[k] > 0) acc.addScaledVector(v.copy(p).applyMatrix4(mats[j[k]]), w[k]);
      if (acc.y < low) low = acc.y;
    }
    return low;
  }
  /** 관절 local 회전에 offset 을 뒤에 곱한다(관절 자신의 축 기준) */
  turn(name, x = 0, y = 0, z = 0) {
    const o = this.byName.get(name);
    o.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')));
  }
  /** 관절을 월드 축 둘레로 돌린다 (자식들도 함께) */
  turnWorld(name, axis, angle) {
    const o = this.byName.get(name);
    this.update();
    const parent = o.parent.getWorldQuaternion(new THREE.Quaternion()), world = o.getWorldQuaternion(new THREE.Quaternion());
    o.quaternion.copy(parent.invert().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle).multiply(world)));
    this.update();
  }
  /** 수평면에서 a → b 방향 각도 (0 = +z 정면, + = +x 쪽) */
  yawOf(a, b) { const d = this.world(b).sub(this.world(a)); return Math.atan2(d.x, d.z); }
  /**
   * 다리 IK: chain 관절들을 각자 local x 축(경첩)으로만 돌려 end 관절을 target(월드)으로 옮긴다 (CCD).
   * Meshy 사족 리그는 쉬는 자세 회전이 모두 0 이라 local x 가 다리를 앞뒤로 접는 축이다.
   */
  solve(chain, end, target, iterations = 12) {
    const axisW = new THREE.Vector3(), jp = new THREE.Vector3(), e = new THREE.Vector3(), q = new THREE.Quaternion(), wq = new THREE.Quaternion();
    for (let it = 0; it < iterations; it++) {
      for (let c = chain.length - 1; c >= 0; c--) {
        const o = this.byName.get(chain[c]);
        this.update();
        o.getWorldPosition(jp); this.byName.get(end).getWorldPosition(e);
        o.getWorldQuaternion(wq);
        axisW.set(1, 0, 0).applyQuaternion(wq).normalize();
        const a = e.clone().sub(jp), b = target.clone().sub(jp);
        a.addScaledVector(axisW, -a.dot(axisW)); b.addScaledVector(axisW, -b.dot(axisW));
        if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) continue;
        const angle = Math.atan2(axisW.dot(a.clone().cross(b)), a.dot(b));
        o.quaternion.multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle));
      }
      this.update();
      if (this.world(end).distanceTo(target) < 1e-4) break;
    }
    return this.world(end).distanceTo(target);
  }
}

export const LEGS = {
  'front.L': { chain: ['frontUpr.L', 'frontLwr.L', 'frontHorselink.L'], end: 'frontToe.L' },
  'front.R': { chain: ['frontUpr.R', 'frontLwr.R', 'frontHorselink.R'], end: 'frontToe.R' },
  'rear.L': { chain: ['rearUpr.L', 'rearLwr.L', 'rearHorselink.L'], end: 'rearFoot.L' },
  'rear.R': { chain: ['rearUpr.R', 'rearLwr.R', 'rearHorselink.R'], end: 'rearFoot.R' },
};
