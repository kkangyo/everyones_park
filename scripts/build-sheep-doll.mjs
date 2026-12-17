// 말 모자 쓴 양(assets/models/Meshy_AI_sheep_horse.glb, Meshy 리깅 · 동작은 Running 뿐 · 약 45MB)을 게임용 인형 GLB 로 굽는다.
// 알파카(scripts/meshy-alpaca.py)와 같은 구성:
// 1. 뼈 이름의 mixamorig: 를 뗀다 (게임 코드가 Head · LeftArm 같은 이름으로 찾는다)
// 2. 동작 idle · walk · sit 을 기본(A) 자세에서 뼈를 돌려 만든다. Running 은 버린다. 안녕은 게임이 팔 뼈를 돌려 흔든다 (DOLL_BONE_WAVE)
//    걷기 한 번 = 두 걸음 (게임이 걸은 거리로 장면을 고른다), 엉덩이 앞뒤 이동은 넣지 않는다
// 3. 게임 인형은 색 텍스처만 쓰므로(툰 재질로 바꿔 입힌다) 노멀·거칠기 텍스처는 버리고 색은 1024 WebP. meshopt 압축
// 키 약 1.2 (다리를 모아 세운 서 있기는 1.28), 발 = 원점, +z 를 본다. 뼈대(Armature)에 0.01 배율이 걸려 있어 뼈 좌표는 cm.
// node scripts/build-sheep-doll.mjs [입력.glb] [출력.glb]
// 필요한 패키지는 저장소 의존성에 없다. 따로 설치한 폴더에 이 파일을 복사해 저장소 루트에서 실행한다 (ESM 은 NODE_PATH 를 보지 않는다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const [IN = "assets/models/Meshy_AI_sheep_horse.glb", OUT = "assets/models/meshy-sheep.glb"] = process.argv.slice(2);
const FPS = 30, TAU = Math.PI * 2;

const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qaxis = (ax, an) => { const s = Math.sin(an / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)]; };
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(IN), root = doc.getRoot();

// ───────── 1. 이름 ─────────
for (const n of root.listNodes()) n.setName(n.getName().replace("mixamorig:", ""));
const nodes = new Map(root.listNodes().map((n) => [n.getName(), n]));
const joints = root.listSkins()[0].listJoints(), parent = new Map();
for (const n of root.listNodes()) for (const c of n.listChildren()) parent.set(c, n);
const REST = new Map(root.listNodes().map((n) => [n, n.getRotation()]));
const hips = nodes.get("Hips"), HIPS_T = hips.getTranslation();

// ───────── 1-1. 가중치: 큰 머리(말 모자·귀마개·얼굴)가 머리 뼈 말고 어깨·팔 뼈에도 걸려 있어, 팔을 들어 흔들면 얼굴이 일그러진다 ─────────
// 키 HEAD_Y(m) 위는 모두 머리 하나에, 그 아래 몸 가운데(|x| < MID_X, BODY_Y 위: 얼굴 아래쪽·목도리)에 걸린 어깨·팔은 머리(HEAD_Y 근처)나 가슴(Spine2)으로 옮긴다.
// 팔(위팔 관절 |x| 약 0.18 부터 바깥)은 그대로 둔다
const HEAD_Y = 0.62, BODY_Y = 0.4, MID_X = 0.15, NECK_Y = 0.56;
{
  const list = root.listSkins()[0].listJoints(), ix = (name) => list.indexOf(nodes.get(name)), head = ix("Head"), chest = ix("Spine2");
  const armish = new Set(["LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand"].map(ix));
  for (const prim of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    const P = prim.getAttribute("POSITION"), JS = prim.getAttribute("JOINTS_0"), WS = prim.getAttribute("WEIGHTS_0");
    for (let i = 0; i < P.getCount(); i++) {
      const [x, y] = P.getElement(i, []);
      if (y > HEAD_Y) { JS.setElement(i, [head, 0, 0, 0]); WS.setElement(i, [1, 0, 0, 0]); continue; }
      if (y < BODY_Y || Math.abs(x) > MID_X) continue;
      const j = JS.getElement(i, []), w = WS.getElement(i, []), to = y > NECK_Y ? head : chest;
      let moved = 0; j.forEach((k, q) => { if (armish.has(k) && w[q] > 0) { moved += w[q]; w[q] = 0; } });
      if (!moved) continue;
      const slot = j.findIndex((k, q) => k === to && w[q] > 0), free = slot >= 0 ? slot : w.indexOf(0);
      j[free] = to; w[free] += moved; JS.setElement(i, j); WS.setElement(i, w);
    }
  }
}

// ───────── 2. 동작: 뼈를 인형 기준 축(+x 왼쪽 · +y 위 · +z 앞)으로 더 돌린다 (부모 뼈부터 차례로) ─────────
const R = new Map();
const wq = (n) => { const p = parent.get(n), q = R.get(n) ?? REST.get(n); return p ? qmul(wq(p), q) : q; };
function turn(name, axis, ang) {
  const n = nodes.get(name), p = parent.get(n) ? wq(parent.get(n)) : [0, 0, 0, 1];
  R.set(n, qmul(qmul(qmul(qinv(p), qaxis(axis, ang)), p), R.get(n) ?? REST.get(n)));
}
// 기본 자세는 팔을 옆으로 벌린 A 자세. 짧은 팔을 내려 둥근 몸 옆에 붙인다
const ARM_DOWN = 0.95, FORE_DOWN = 0.2;
function arms(drop = 0, fwdL = 0, fwdR = fwdL) {
  turn("LeftArm", Z, -(ARM_DOWN + drop)); turn("RightArm", Z, ARM_DOWN + drop);
  turn("LeftArm", X, -fwdL); turn("RightArm", X, -fwdR);
  turn("LeftForeArm", Z, -FORE_DOWN); turn("RightForeArm", Z, FORE_DOWN);
}
/** 다리: 원본은 다리를 옆으로 벌리고 서 있어 허벅지를 안쪽으로 모은다(LEG_IN). 허벅지 a(− = 앞으로 들기), 무릎 b(+ = 정강이를 뒤로 접기),
 *  발은 땅과 나란하게 되돌린다(+ 발끝 f) */
const LEG_IN = 0.7;
function leg(side, a, b, f = 0) {
  const s = side === "Left" ? -1 : 1;
  turn(side + "UpLeg", Z, s * LEG_IN); turn(side + "UpLeg", X, a); turn(side + "Leg", X, b);
  turn(side + "Foot", X, -(a + b) + f); turn(side + "Foot", Z, -s * LEG_IN);
}
const CLIPS = {
  // 서 있기: 숨쉬듯 몸을 살짝 펴고, 큰 머리를 천천히 갸웃, 팔을 아주 조금 들썩
  idle: [3.2, (t) => {
    turn("Spine", X, -0.02 * Math.sin(TAU * t)); turn("Head", Z, 0.05 * Math.sin(TAU * t));
    arms(-0.04 * Math.max(0, Math.sin(TAU * t * 2)));
    leg("Left", 0, 0); leg("Right", 0, 0);
    return [0, 0, 0];
  }, true],
  // 걷기: 다리를 앞뒤로 흔들고 드는 다리는 무릎을 접는다. 팔은 반대로 흔들고, 몸은 디딘 발에 맞춰 오르내리며(땅 맞추기) 디딘 발 쪽으로 기운다
  walk: [1, (t) => {
    const s = Math.sin(TAU * t), c = Math.cos(TAU * t), swing = 0.6;
    leg("Left", -swing * s, 0.8 * Math.max(0, c) ** 1.5);
    leg("Right", swing * s, 0.8 * Math.max(0, -c) ** 1.5);
    turn("Hips", Z, 0.05 * s); turn("Spine", Z, -0.04 * s); turn("Hips", Y, 0.08 * s); turn("Spine1", Y, -0.08 * s);
    turn("Head", Z, -0.02 * s);
    arms(0, 0.45 * s, -0.45 * s);
    return [0, 0, 0];
  }, true],
  // 앉기: 허벅지를 앞으로 들어 짧은 다리를 내밀고, 정강이는 내려 발을 번갈아 까딱인다. 팔은 무릎 쪽으로 조금 앞으로
  sit: [3.2, (t) => {
    turn("Head", Z, 0.04 * Math.sin(TAU * t));
    arms(-0.1, 0.35);
    leg("Left", -1.45, 1.0, 0.2 + 0.15 * Math.sin(TAU * t * 2));
    leg("Right", -1.45, 1.0, 0.2 + 0.15 * Math.sin(TAU * (t * 2 + 0.5)));
    return [0, 0, 0];
  }],
};

// 땅 맞추기(grounded 동작): 벌어진 다리를 모으거나 앞뒤로 흔들면 다리가 아래로 길어져 발이 땅에 묻힌다.
// 장면마다 발끝(ToeBase) 높이를 재서 낮은 쪽 발끝이 기본 자세의 발끝 높이에 오게 엉덩이를 올린다 (아마추어 기준 cm)
const qrot = (q, v) => qmul(qmul(q, [...v, 0]), qinv(q)).slice(0, 3);
function worldPos(n) {
  const p = parent.get(n), t = n.getTranslation();
  if (!p || !joints.includes(p)) return t;
  return worldPos(p).map((v, i) => v + qrot(wq(p), t)[i]);
}
const toes = ["LeftToeBase", "RightToeBase"].map((name) => nodes.get(name)), lowToe = () => Math.min(...toes.map((n) => worldPos(n)[1]));
R.clear(); const GROUND_TOE = lowToe();

const buffer = root.listBuffers()[0];
for (const a of root.listAnimations()) a.dispose();
for (const [name, [dur, pose, grounded]] of Object.entries(CLIPS)) {
  const frames = Math.round(dur * FPS), times = [], rots = new Map(joints.map((j) => [j, []])), moves = [];
  for (let f = 0; f <= frames; f++) {
    R.clear(); const d = pose((f % frames) / frames);
    if (grounded) d[1] += GROUND_TOE - lowToe();
    times.push(f / FPS); moves.push(...HIPS_T.map((v, i) => v + d[i]));
    for (const j of joints) { const q = R.get(j) ?? REST.get(j), prev = rots.get(j).slice(-4); rots.get(j).push(...(prev.length && prev.reduce((s, v, i) => s + v * q[i], 0) < 0 ? q.map((v) => -v) : q)); }
  }
  const anim = doc.createAnimation(name), input = doc.createAccessor().setType("SCALAR").setArray(new Float32Array(times)).setBuffer(buffer);
  const track = (node, path, values, type) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer)).setInterpolation("LINEAR");
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  for (const j of joints) track(j, "rotation", rots.get(j), "VEC4");
  track(hips, "translation", moves, "VEC3");
}

// ───────── 3. 재질 · 텍스처 ─────────
for (const m of root.listMaterials()) m.setNormalTexture(null).setMetallicRoughnessTexture(null).setMetallicFactor(0);
await doc.transform(
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 88, effort: 80 }),
  meshopt({ encoder: MeshoptEncoder, level: "high" }),
);
await io.write(OUT, doc);
console.log(JSON.stringify({ input: IN, output: OUT, bytes: { before: fs.statSync(IN).size, after: fs.statSync(OUT).size }, clips: Object.fromEntries(Object.entries(CLIPS).map(([k, [d]]) => [k, d])) }));
