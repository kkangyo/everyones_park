// 노르웨이 숲 고양이(승인 레퍼런스 docs/park-cats/references/norwegian-forest-gray-reference-v1.png)를 게임용 GLB 로 굽는다.
// 입력: Meshy 사족동물 리그의 동작 묶음(meshy-actions.glb)과 무료 걷기·뛰기(meshy-walk/run.glb). 원본은 고치지 않는다.
// - 게임 고양이 동작(CAT_ACTIONS) 16개를 모두 같은 30여 개 관절 키프레임으로 다시 굽는다. 프리셋을 그대로 쓰는 동작도
//   실제 스킨 변형 최저점을 바닥(GROUND)에 맞추고(뛰기·폴짝은 뜨는 구간 유지), 방향이 틀어진 프리셋은 root 를 돌려 바로잡는다.
// - 식빵·잠·그루밍·야옹·폴짝·하악질(제자리·걷기·뒷걸음)은 로컬 키프레임과 다리 IK 로 만든다. 추가 Meshy 크레딧은 쓰지 않는다.
// - 눈꺼풀(4단계 모프), 입 벌림(아래턱 + 입 안 어두운 면), 핥는 혀 모프를 더한다. 이빨·입 안 구조가 있는 본격적인 턱 리그는 아니다.
// node <도구폴더>/build-norwegian-forest-cat-assets.mjs [출력.glb]   (build-tabby-cat-assets.mjs 와 같은 의존성 폴더에 복사해 저장소 루트에서 실행)
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { Rig, THREE, LEGS } = await import(pathToFileURL(path.resolve('scripts/lib/norwegian-forest-cat-rig.mjs')).href);
const { loveClips, loveLids } = await import(pathToFileURL(path.resolve('scripts/lib/cat-love-clips.mjs')).href);
const dir = 'docs/park-cats/norwegian-forest-v1', OUT = process.argv[2] ?? 'assets/models/cat-norwegian-forest.glb';
// 바닥 = 쉬는 자세 스킨 최저점, 몸 중심선 x (리그가 메시 가운데보다 3cm 옆), 입선 위치 (승인 모델의 bind 좌표)
const FPS = 24, GROUND = -0.3464, MID_X = -0.031, MOUTH = new THREE.Vector3(MID_X, 0.128, 0.452), TAU = Math.PI * 2;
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
function base(s, t) { s.r.pose(s.a, ((t % s.dur) + s.dur) % s.dur); if (s.r !== rig) rig.copyFrom(s.r); }
const feet = () => Object.fromEntries(Object.entries(LEGS).map(([k, l]) => [k, rig.world(l.end)]));
const plant = (targets, skip = []) => { for (const [k, l] of Object.entries(LEGS)) if (!skip.includes(k)) rig.solve(l.chain, l.end, targets[k]); };
const center = () => { const h = rig.world('hips'), c = rig.world('chest'); return new THREE.Vector3((h.x + c.x) / 2, 0, (h.z + c.z) / 2); };
rig.reset(); rig.update();
const REST_CENTER = center();

// 방향이 틀어진 프리셋 (측정값): 여우 앉기는 어깨가 -6° 옆을 본다.
// 몸은 어깨 축(오른 어깨 → 왼 어깨)이 옆(+x)을 향하게 돌리고, 얼굴은 목 네 마디를 세로축으로 나눠 돌려 몸과 같은 정면을 보게 한다.
// 얼굴 방향은 목→머리 위치가 아니라 머리 관절의 정면 축(쉬는 자세 +z)으로 잰다 (자세에 따라 둘이 20° 넘게 어긋난다)
const UP = new THREE.Vector3(0, 1, 0), NECK = ['neck_01', 'neck_02', 'neck1', 'neck2'];
const faceYaw = () => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.byName.get('head').getWorldQuaternion(new THREE.Quaternion())); return Math.atan2(f.x, f.z); };
function squareUp() {
  rig.yawRoot(Math.PI / 2 - rig.yawOf('clavicle.R', 'clavicle.L'), rig.world('hips'));
  for (let pass = 0; pass < 3; pass++) { const err = faceYaw(); for (const n of NECK) rig.turnWorld(n, UP, -err / NECK.length); }
}
function sitPose(t) { base(SRC.sit, t); squareUp(); }
// 엎드린 고양이(공원의 치즈 태비 식빵·잠도 같다)는 목을 움츠려 머리를 가슴 바로 위에 낮게 둔다. 목 두 마디를 앞으로 접어
// 머리 관절을 바닥 위 height 에 두고(서 있을 때 0.57), 머리는 얼굴 기울기 pitch(+ = 위를 봄)로 맞춘다
const SIDE = new THREE.Vector3(1, 0, 0);
const headForward = () => new THREE.Vector3(0, 0, 1).applyQuaternion(rig.byName.get('head').getWorldQuaternion(new THREE.Quaternion()));
const facePitch = () => { const f = headForward(); return Math.atan2(f.y, Math.hypot(f.x, f.z)); };
// 식빵 몸통: 서기 자세에서 몸을 내려 가슴·배를 바닥에 붙이고, 앞발은 가슴 밑으로 접어 넣고 뒷다리는 배 옆으로 납작하게 접는다.
// 발과 접힌 무릎·팔꿈치가 몸통보다 아래로 나오면 굽기의 최저점 맞춤이 몸 전체를 들어 올려 배가 뜬다. 그래서 몸을 충분히 내리고(0.26),
// 허리를 살짝 들고 가슴을 숙여(0.1) 가슴 털·배·뒷다리가 같은 높이에 닿게 하고, 발은 바닥 위 털 속에 둔다.
// 서기 프리셋이 좌우 비대칭이라 오른 앞발을 조금 더 앞에 둬야 두 팔꿈치 높이가 맞는다.
// (Meshy 표범 엎드리기·고양이 잠은 각각 몸이 옆으로 25~32°, 90° 누운 자세라 쓰지 않는다.) 실제로 바닥에 닿는 높이는 굽기 단계의 스킨 최저점 맞춤이 정한다
const LOAF = { drop: 0.26, arch: 0.1, front: { L: 0.04, R: 0.08 }, foreY: 0.03, rearY: 0.06, rearZ: 0.07, tail: 0.5 };
function loafBody(breath = 0) {
  base(SRC.idle, 0);
  const targets = feet();
  rig.moveRoot(new THREE.Vector3(0, -LOAF.drop, 0));
  rig.turnWorld('spine2', SIDE, -LOAF.arch); rig.turnWorld('chest', SIDE, LOAF.arch);
  const chest = rig.world('chest'), hips = rig.world('hips');
  for (const side of ['L', 'R']) {
    targets[`front.${side}`].set(targets[`front.${side}`].x, GROUND + LOAF.foreY, chest.z + LOAF.front[side]);
    targets[`rear.${side}`].set(targets[`rear.${side}`].x, GROUND + LOAF.rearY, hips.z + LOAF.rearZ);
  }
  plant(targets);
  rig.turn('spine2', -0.02 * breath); rig.turn('spine_03', 0.015 * breath);
  // 꼬리는 바닥으로 내려 몸 옆으로 감는다
  rig.turnWorld('tail_01', SIDE, LOAF.tail); rig.turnWorld('tail1', UP, 0.5); rig.turnWorld('tail2', UP, 0.45); rig.turnWorld('tail3', UP, 0.35);
}
function settleHead(height, pitch) {
  for (let i = 0; i < 30; i++) {
    const err = rig.world('head').y - (GROUND + height);
    if (Math.abs(err) < 0.0005) break;
    const a = Math.max(-0.12, Math.min(0.12, err * 3));
    rig.turnWorld('neck_01', SIDE, a * 0.6); rig.turnWorld('neck_02', SIDE, a * 0.4);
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
// 쓰다듬기: 앉아서 쓰다듬받는 구간(1.8~4.8초)만 반복하고, 끝 0.5초는 시작 자세로 이어 붙인다
const PET = { from: 1.8, len: 3, blend: 0.5 };
// 애정 동작(scripts/lib/cat-love-clips.mjs)이 쓰는 다리 도우미. 이 리그엔 삼색이 같은 두 관절 IK 가 없어 CCD 로 푼다:
// 발목(chain 마지막 관절)을 바닥에 평평한 방향 q 로 두고, 그만큼 뺀 자리로 위쪽 두 관절만 풀어 발끝을 목표에 맞춘다 (발바닥이 비틀리지 않게)
const worldQ = (name, q) => { rig.update(); const o = rig.byName.get(name); o.quaternion.copy(o.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); rig.update(); };
const pawRest = {};
base(SRC.idle, 0); for (const [k, l] of Object.entries(LEGS)) pawRest[k] = rig.byName.get(l.chain[2]).getWorldQuaternion(new THREE.Quaternion());
// 리그의 solve 는 관절을 로컬 x 축(경첩)으로만 돌려, 몸을 옆으로 기울이면 발을 옆으로 옮기지 못한다. 삼색이처럼 월드 공간 CCD(한 번에 0.4 rad 까지)로 푼다
function solveWorld(chain, end, target, iterations = 24) {
  for (let it = 0; it < iterations; it++) {
    for (let i = chain.length - 1; i >= 0; i--) {
      rig.update(); const joint = rig.byName.get(chain[i]), at = rig.world(chain[i]);
      const a = rig.world(end).sub(at).normalize(), b = target.clone().sub(at).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(a, b), angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
      if (angle > .4) q.slerp(new THREE.Quaternion(), 1 - .4 / angle);
      const world = joint.getWorldQuaternion(new THREE.Quaternion()), parent = joint.parent.getWorldQuaternion(new THREE.Quaternion());
      joint.quaternion.copy(parent.invert().multiply(q.multiply(world)));
    }
    rig.update(); if (rig.world(end).distanceTo(target) < .0005) break;
  }
}
function legTo(key, target, q = pawRest[key]) {
  const { chain, end } = LEGS[key];
  worldQ(chain[2], q);
  const offset = rig.world(end).sub(rig.world(chain[2]));
  solveWorld(chain.slice(0, 2), chain[2], target.clone().sub(offset)); worldQ(chain[2], q);
}
const frontLeg = (side, toe, _pole, q) => legTo('front.' + side, toe, q);
const rearLeg = (side, foot, _pole, q) => legTo('rear.' + side, foot, q);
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
    settleHead(0.15, -0.42);
    rig.turnWorld('head', headForward(), 0.22);
  }],
  // 그루밍: 앉아서 왼 앞발(+x)을 턱 앞(가슴 털 바깥)으로 들어 혀로 몇 번 핥고, 그 발로 뺨에서 귀 쪽으로 얼굴을 쓸어 넘긴다
  groom: [3.2, (k) => {
    sitPose(0); const targets = feet();
    const wipe = sm(0.6, 0.7, k) * (1 - sm(0.9, 1, k)), licking = (1 - sm(0.55, 0.62, k)) * sm(0, 0.08, k);
    const lick = Math.max(0, Math.sin(k * TAU * 6)) * licking, sweep = sm(0.62, 0.88, k);
    rig.turnWorld('neck_01', SIDE, 0.3 + 0.02 * wipe); rig.turnWorld('neck1', UP, 0.28 - 0.1 * wipe);
    rig.turn('head', 0.5 * (1 - wipe) + 0.2 * lick + 0.35 * wipe, 0.08, 0.08 + 0.3 * wipe);
    plant(targets, ['front.L']);
    const mouth = rig.skinPoint('head', MOUTH), f = headForward(); f.y = 0; f.normalize();
    const lickAt = mouth.clone().addScaledVector(f, 0.025).add(new THREE.Vector3(0.006, -0.022 + 0.008 * lick, 0));
    const wipeAt = mouth.clone().add(new THREE.Vector3(0.035, 0.015 + 0.075 * sweep, 0.004 - 0.03 * sweep));
    const miss = rig.solve(['clavicle.L', ...LEGS['front.L'].chain], LEGS['front.L'].end, lickAt.lerp(wipeAt, wipe), 40);
    groomMiss = Math.max(groomMiss, miss);
    return { mouth: 0.35 * lick, tongue: lick };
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
  petted: [PET.len, (k) => {
    const t = k * PET.len, at = (x) => { base(SRC.petted, PET.from + x); return rig.capture(); };
    const now = at(t);
    if (t > PET.len - PET.blend) rig.apply(now, at(t - PET.len), sm(PET.len - PET.blend, PET.len, t)); else rig.apply(now);
    rig.turn('neck1', 0, 0.12 * Math.sin(k * TAU), 0.15 * Math.sin(k * TAU));
  }],
  // 애정 동작 9개 (A-3b): scripts/lib/cat-love-clips.mjs. 이 리그는 좌우 다리를 각자 풀어 맞추므로 거울 맞춤은 하지 않는다
  ...loveClips({ rig, THREE, SRC, FPS, base, sitPose, loafBody, frontLeg, rearLeg, mirrorRightRear: () => {}, feet, pawRest, sm }),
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
    if (vs.some((v) => v.distanceTo(C) < 0.05)) tris.push({ ids, vs, uv: ids.map((i) => UVS.getElement(i, [])) });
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
    if (!best) throw new Error(`face ray missed at ${lx.toFixed(3)}, ${ly.toFixed(3)}`);
    return best;
  };
}
const ints = (values) => doc.createAccessor().setType('VEC4').setArray(new Uint16Array(values)).setBuffer(buffer);
const faceSkin = (skins) => ({ joints: ints(skins.flatMap(([j]) => j)), weights: acc('VEC4', skins.flatMap(([, w]) => w)) });

// ───────── 입: 텍스처의 'ㅅ' 입선(가장 어두운 줄)을 찾아, 그 아래 턱을 내리고 입선 뒤의 어두운 면을 함께 연다 ─────────
const MOUTH_W = 0.014, mouthAt = projector([MID_X, 0.135, 0.44], new THREE.Vector3(0, 0, 1));
const mouthLine = [];
for (let i = 0; i <= 16; i++) {
  const u = -1 + i / 8, lx = MOUTH_W * u;
  let best = { y: 0.132, b: Infinity };
  for (let y = 0.14; y >= 0.122; y -= 0.0005) { const b = brightness(mouthAt(lx, y - 0.135).uv); if (b < best.b) best = { y, b }; }
  mouthLine.push({ u, lx, y: best.y });
}
const lineY = (x) => { const u = Math.max(-1, Math.min(1, (x - MID_X) / MOUTH_W)), k = (u + 1) * 8, i = Math.min(15, Math.floor(k)); return mouthLine[i].y + (mouthLine[i + 1].y - mouthLine[i].y) * (k - i); };
const jaw = new Float32Array(P.getCount() * 3);
let jawVertices = 0;
for (let i = 0; i < P.getCount(); i++) {
  const [x, y, z] = P.getElement(i, []), top = lineY(x) - 0.001;
  const w = (1 - sm(0.02, 0.032, Math.abs(x - MID_X))) * (1 - sm(top - 0.006, top, y)) * sm(0.085, 0.1, y) * sm(0.4, 0.43, z);
  if (w > 0) { jawVertices++; jaw[i * 3 + 1] = -0.011 * w; jaw[i * 3 + 2] = -0.003 * w; }
}
body.addTarget(doc.createPrimitiveTarget('Mouth').setAttribute('POSITION', acc('VEC3', jaw)));
body.addTarget(doc.createPrimitiveTarget('Tongue').setAttribute('POSITION', acc('VEC3', new Float32Array(P.getCount() * 3))));
{
  // 닫혀 있을 땐 입선 위의 한 줄(넓이 0 → 안 보임), 열리면 내려간 아래턱까지 벌어진다
  const closed = [], open = [], idx = [], skins = [];
  mouthLine.forEach(({ u, lx, y }, i) => {
    const hit = mouthAt(lx, y - 0.135), top = hit.p.add(new THREE.Vector3(0, 0, 0.0008)), drop = 0.0105 * Math.sqrt(Math.max(0, 1 - u * u));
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
  const mid = mouthLine[8], hit = mouthAt(0, mid.y - 0.135 - 0.004), baseZ = hit.p.z - 0.014, pos = [], idx = [], cols = 6, rows = 8;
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
// 이 고양이 눈은 볼록한 안구가 아니라 얼굴 곡면에 그려져 있고 바깥쪽으로 약 0.4rad 돌아 있어, 타원체 껍질은 얼굴 속에 묻힌다.
// 그래서 눈꺼풀 격자 점을 얼굴 표면 1.5mm 앞에 붙이고, 색은 눈 바로 위 얇은 털 띠의 UV 를 늘려 쓴다.
// 눈 중심·반지름은 승인 모델 텍스처의 눈 테두리 위치(bind 좌표)
const EYES = [{ c: [-0.0015, 0.1895, 0.428], r: [0.0195, 0.0175], yaw: 0.4 }, { c: [-0.0635, 0.1895, 0.428], r: [0.0195, 0.0175], yaw: -0.4 }];
const lidMaterial = body.getMaterial().clone().setName('Norwegian forest eyelids').setDoubleSided(true).setRoughnessFactor(1).setBaseColorFactor([0.88, 0.88, 0.9, 1]);
const creaseMaterial = doc.createMaterial('Closed eyelid crease').setBaseColorFactor([0.03, 0.03, 0.035, 1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
const lidMesh = doc.createMesh('Blink eyelids').setWeights([0, 0, 0, 0]).setExtras({ targetNames: ['Blink25', 'Blink50', 'Blink75', 'Blink100'] });
for (const { c, r, yaw } of EYES) {
  const n = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), surface = projector(c, n);
  const rows = 10, cols = 20, cells = [];
  for (let x = 0; x <= cols; x++) { const u = -1 + 2 * x / cols; cells.push({ u, lx: r[0] * u, h: r[1] * Math.sqrt(Math.max(0, 1 - u * u)) }); }
  const lidY = (h, y, k) => h - (y / rows) * k * 2 * h;
  const shape = (k) => {
    const pos = [], nor = [], skins = [];
    for (let y = 0; y <= rows; y++) for (const { u, lx, h } of cells) { const s = surface(lx, lidY(h, y, k)); pos.push(...s.p.addScaledVector(s.normal, 0.0015 + 0.0006 * (1 - u * u)).toArray()); nor.push(...s.normal.toArray()); skins.push(s.skin); }
    return { pos, nor, skins };
  };
  const open = shape(0), shut = shape(1), uvs = [], idx = [];
  for (let y = 0; y <= rows; y++) for (const [x, { lx, h }] of cells.entries()) {
    uvs.push(...surface(lx * 0.9, r[1] + 0.006 + 0.005 * y / rows).uv);
    if (y < rows && x < cols) { const a = y * (cols + 1) + x, b = a + cols + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  // 다 감았을 때 덮는 자리의 피부 가중치를 쓴다
  const { joints, weights } = faceSkin(shut.skins);
  const lid = doc.createPrimitive().setMaterial(lidMaterial).setAttribute('POSITION', acc('VEC3', open.pos)).setAttribute('NORMAL', acc('VEC3', open.pos.map((_, i) => n.getComponent(i % 3))))
    .setAttribute('TEXCOORD_0', acc('VEC2', uvs)).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
  for (const k of [0.25, 0.5, 0.75, 1]) { const s = k === 1 ? shut : shape(k); lid.addTarget(doc.createPrimitiveTarget(`Blink${k * 100}`).setAttribute('POSITION', acc('VEC3', s.pos.map((v, i) => v - open.pos[i])))); }
  lidMesh.addPrimitive(lid);
  // 다 감았을 때만 보이는 아래로 휜 선(ᴗ). 그 전에는 얼굴 속에 숨어 있다
  const line = [], closedLine = [], lineIdx = [], lineSkins = [];
  cells.forEach(({ lx, h }, i) => {
    for (const s of [-1, 1]) {
      const hit = surface(lx * 0.94, -r[1] * (0.15 + 0.35 * (1 - (lx / r[0]) ** 2)) + s * 0.0012), q = hit.p.addScaledVector(hit.normal, 0.0032);
      lineSkins.push(hit.skin); closedLine.push(...q.toArray()); line.push(...q.addScaledVector(n, -0.04).toArray());
    }
    if (i < cols) { const a = i * 2; lineIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const lineSkin = faceSkin(lineSkins);
  const crease = doc.createPrimitive().setMaterial(creaseMaterial).setAttribute('POSITION', acc('VEC3', line)).setAttribute('NORMAL', acc('VEC3', line.map((_, i) => n.getComponent(i % 3))))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Array(line.length / 3 * 2).fill(0))).setAttribute('JOINTS_0', lineSkin.joints).setAttribute('WEIGHTS_0', lineSkin.weights)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(lineIdx)).setBuffer(buffer));
  for (const k of [0.25, 0.5, 0.75, 1]) crease.addTarget(doc.createPrimitiveTarget(`Blink${k * 100}`).setAttribute('POSITION', acc('VEC3', line.map((v, i) => (k === 1 ? closedLine[i] - v : 0)))));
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
const wrap = doc.createNode('NorwegianForestCat').setTranslation([-MID_X, -GROUND, -REST_CENTER.z]);
for (const child of scene.listChildren()) { scene.removeChild(child); wrap.addChild(child); }
scene.addChild(wrap);
rig.byName.get('head') && root.listNodes().find((n) => n.getName() === 'head').setName('CatHead');
for (const m of root.listMaterials()) if (!m.getName() || m.getName().startsWith('Material') || m.getName() === 'material_0') m.setName('Norwegian forest fur');
for (const m of root.listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(Math.max(0.9, m.getRoughnessFactor()));
root.getAsset().extras = { license: 'One Park asset (Meshy model and rig, animation baked by scripts/build-norwegian-forest-cat-assets.mjs)', animations: [...Object.keys(CLIPS), 'blink'] };
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 90, slots: /baseColorTexture/ }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
console.log(JSON.stringify({ output: OUT, bytes: fs.statSync(OUT).size, jawVertices, mouthLine: mouthLine.map((m) => +m.y.toFixed(4)), groomPawMiss: +groomMiss.toFixed(3), materials: root.listMaterials().map((m) => m.getName()), clips: report }, null, 1));
