// Meshy 로 리깅한 치즈 태비(assets/models/Meshy_orange_tabby_cat.glb, 약 50MB · 애니메이션 없음)를 게임용 고양이 GLB 로 굽는다.
// - 원본 뼈대(joint_01~60, 걷는 도중 자세로 리깅됨)는 그대로 두고, 게임 고양이 동작(CAT_ACTIONS) 16개를 키프레임으로 만들어 넣는다.
//   다리는 관절 축(x) 경첩 IK 로 발목을 목표 자리에 두고, 몸통·목·머리·턱·귀·꼬리는 회전값으로 자세를 잡는다.
// - 발밑 = 원점, +z 를 보는 크기 약 0.55 짜리로 감싸고, 머리 관절은 쓰다듬기가 찾는 이름 CatHead 로 바꾼다.
// - 텍스처는 WebP(색 1024 · 노멀 512 · 거칠기 256)로 줄이고 meshopt 로 압축한다. 위치·가중치는 양자화하지 않는다
//   (three r128 의 CPU 쪽 getX · boneTransform 은 정규화 정수를 풀지 않아, 고양이 리뷰 검사가 틀린 값을 읽는다).
// node scripts/build-tabby-cat-assets.mjs [입력.glb] [출력.glb]   (자세 숫자만 보기: DEBUG_POSE=sit:0.5)
// 필요한 패키지는 저장소 의존성에 없다. 따로 설치한 폴더에 이 파일을 복사해 저장소 루트에서 실행한다 (ESM 은 NODE_PATH 를 보지 않는다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, textureCompress, reorder, quantize } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const [IN = "assets/models/Meshy_orange_tabby_cat.glb", OUT = "assets/models/cat-orange-tabby.glb"] = process.argv.slice(2);
const GROUND = -0.676, FLOOR = -0.645, SCALE = 0.42, FPS = 24;
const TEXTURE = { color: 1024, normal: 512, data: 256, quality: 86 };

// ───────── 작은 사원수 수학 (x, y, z, w) ─────────
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qaxis = (ax, an) => { const s = Math.sin(an / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)]; };
const qrot = (q, v) => { const p = qmul(qmul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [p[0], p[1], p[2]]; };
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], I = [0, 0, 0, 1];
/** 머리 숙임(x) · 돌림(y) · 갸웃(z) 순서의 회전 */
const rot = (x = 0, y = 0, z = 0) => qmul(qmul(qaxis(Y, y), qaxis(X, x)), qaxis(Z, z));
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, k) => a + (b - a) * k, TAU = Math.PI * 2, deg = Math.PI / 180;
const smooth = (k) => k * k * (3 - 2 * k);

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(IN), root = doc.getRoot(), scene = root.getDefaultScene() ?? root.listScenes()[0];
const nodes = new Map(root.listNodes().filter((n) => n.getName()).map((n) => [n.getName(), n]));
const J = (i) => nodes.get(`joint_${String(i).padStart(2, "0")}`);

// ───────── 뼈대: 쉬는 자세는 모든 관절 회전이 0 이라, 부모 기준 위치(t)만 기억한다 ─────────
const bones = new Map();
for (const [name, node] of nodes) if (name.startsWith("joint_")) bones.set(node, { node, t: node.getTranslation(), parent: null });
for (const b of bones.values()) for (const child of b.node.listChildren()) if (bones.has(child)) bones.get(child).parent = b;
for (const b of bones.values()) if (b.node.getRotation().some((v, i) => Math.abs(v - I[i]) > 1e-4)) throw new Error(`${b.node.getName()}: rest rotation is not identity`);
const B = (i) => bones.get(J(i));
const ROOT = B(1);

/** 자세 하나: 관절별 회전(q), 뿌리 위치 */
function fk(pose) {
  const world = new Map();
  const of = (b) => {
    if (world.has(b)) return world.get(b);
    const q = pose.q.get(b) ?? I, t = b === ROOT ? pose.rootT : b.t;
    const w = b.parent ? (() => { const p = of(b.parent); return { p: add(p.p, qrot(p.r, t)), r: qmul(p.r, q) }; })() : { p: t, r: q };
    world.set(b, w); return w;
  };
  for (const b of bones.values()) of(b);
  return world;
}

// 다리: U(어깨/엉덩이) → M(팔꿈치/무릎) → L(손목/발목) → N(발). L 을 목표에 두고 L→N 을 정한 기울기로 세운다
const LEGS = {
  FR: { u: B(40), m: B(39), l: B(38), n: B(37), toes: [B(35), B(36)], front: true },
  FL: { u: B(48), m: B(47), l: B(46), n: B(45), toes: [B(43), B(44)], front: true },
  BR: { u: B(9), m: B(8), l: B(7), n: B(6), toes: [B(4), B(5)], front: false },
  BL: { u: B(16), m: B(15), l: B(14), n: B(13), toes: [B(11), B(12)], front: false },
};
const REST = fk({ q: new Map(), rootT: ROOT.t });
const yz = (a, b) => Math.hypot(b[1] - a[1], b[2] - a[2]);
for (const [key, leg] of Object.entries(LEGS)) {
  const [u, m, l] = [leg.u, leg.m, leg.l].map((b) => REST.get(b).p);
  Object.assign(leg, { key, x: l[0], upper: yz(u, m), lower: yz(m, l) });
}

/** 경첩(관절 x 축) 하나를 돌려 v1 방향을 v2 쪽으로 */
function hinge(pose, b, from, to) {
  const w = fk(pose), axis = qrot(w.get(b).r, X), pr = (v) => sub(v, axis.map((a) => a * dot(v, axis)));
  const v1 = pr(from(w)), v2 = pr(to(w)), an = Math.atan2(dot(axis, cross(v1, v2)), dot(v1, v2));
  pose.q.set(b, qmul(pose.q.get(b) ?? I, qaxis(X, an)));
}
/** sole = 발바닥이 땅에서 뜬 높이, z = 발목(L) 앞뒤 자리, tilt = L→N 방향 (0 = 똑바로 아래, + = 앞(+z)으로, π/2 = 앞으로 눕힘).
 *  다리마다 발목 아래 발 모양이 달라서(원본이 걷는 도중 자세), 한 번 풀어 발끝 높이를 재고 발목 높이를 고쳐 다시 푼다.
 *  두 마디 IK 는 옆에서 본 평면(y, z)에서 풀고, 앞다리 팔꿈치는 늘 뒤로 · 뒷다리 무릎은 늘 앞으로 굽힌다
 *  (반복 IK 는 원본 팔꿈치가 어깨 바로 아래인 앞다리에서 굽는 방향이 걸음마다 뒤집혔다) */
function solveLeg(pose, leg, [sole, z, tilt]) {
  let y = FLOOR + sole + 0.17;
  for (let pass = 0; pass < 3; pass++) {
    for (const b of [leg.u, leg.m, leg.l]) pose.q.delete(b);
    const T = [leg.x, y, z], U = fk(pose).get(leg.u).p, { upper: a, lower: b } = leg;
    const dy = T[1] - U[1], dz = T[2] - U[2], d = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 1e-4, Math.hypot(dy, dz)));
    const bend = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)))), [ny, nz] = [dy / Math.hypot(dy, dz), dz / Math.hypot(dy, dz)];
    const elbows = [bend, -bend].map((s) => [ny * Math.cos(s) - nz * Math.sin(s), ny * Math.sin(s) + nz * Math.cos(s)]);
    const [ey, ez] = elbows.sort((p, q) => (leg.front ? p[1] - q[1] : q[1] - p[1]))[0];
    hinge(pose, leg.u, (w) => sub(w.get(leg.m).p, w.get(leg.u).p), () => [0, ey, ez]);
    hinge(pose, leg.m, (w) => sub(w.get(leg.l).p, w.get(leg.m).p), (w) => sub(T, w.get(leg.m).p));
    hinge(pose, leg.l, (w) => sub(w.get(leg.n).p, w.get(leg.l).p), () => [0, -Math.cos(tilt), Math.sin(tilt)]);
    y += FLOOR + sole - lowestToe(fk(pose), leg);
  }
}
const lowestToe = (w, leg) => Math.min(...leg.toes.map((b) => w.get(b).p[1]));

// ───────── 자세 정의 ─────────
// spec: body{pitch(+ = 앞이 숙임) roll yaw y z}(엉덩이 기준), back[20,19,18] 등 굽힘, neck(목 숙임) neckYaw, head[숙임, 돌림, 갸웃], jaw, ears[뒤로, 바깥으로],
//       tail{lift(+ 들기) curl(마디마다) sway swayCurl(좌우)}, legs{FR:[sole, z, tilt] ...}, snap(몸이 높아 발이 뜨면 내리기)
// 원본은 고개를 든 자세라 서 있을 때도 목·머리를 조금 숙인다 (NECK, HEAD)
const HIP = [0, -0.044, -0.351], NECK = 0.2, HEAD = 0.32;
const STAND_LEGS = { FR: [0, 0.44, 0], FL: [0, 0.5, 0], BR: [0, -0.56, -0.12], BL: [0, -0.52, -0.12] };
const STAND = { body: { pitch: 0, roll: 0, yaw: 0, y: 0, z: 0 }, back: [0, 0, 0], neck: NECK, neckYaw: 0, head: [HEAD, 0, 0], jaw: 0, ears: [0, 0], tail: { lift: 0, curl: 0, sway: 0, swayCurl: 0 }, legs: STAND_LEGS, snap: true };
const pose = (over = {}) => ({ ...STAND, ...over, body: { ...STAND.body, ...over.body }, tail: { ...STAND.tail, ...over.tail }, legs: { ...STAND_LEGS, ...over.legs } });

function build(spec) {
  const p = { q: new Map(), rootT: ROOT.t };
  const { body } = spec, R = rot(body.pitch, body.yaw, body.roll);
  p.q.set(ROOT, R);
  p.rootT = add(add(HIP, qrot(R, sub(ROOT.t, HIP))), [0, body.y, body.z]);
  [20, 19, 18].forEach((i, k) => p.q.set(B(i), rot(spec.back[k] ?? 0, 0, 0)));
  // 원본 가중치가 머리·귀를 목 위쪽 마디(31~29)와 머리(28)에 나눠 걸어서, 그 마디들을 따로 돌리면 귀가 늘어난다.
  // 그래서 목은 아래 마디(33)에서 굽히고, 머리는 32 에서 통째로 돌려 31 위쪽은 한 덩어리로 움직인다
  p.q.set(B(33), rot(spec.neck, spec.neckYaw, 0));
  p.q.set(B(32), rot(...spec.head));
  p.q.set(B(57), rot(spec.jaw, 0, 0));
  const [back, out] = spec.ears;
  p.q.set(B(54), rot(-back, 0, -out)); p.q.set(B(60), rot(-back, 0, out));
  const tl = spec.tail;
  [27, 26, 25, 24, 23, 22].forEach((i, k) => p.q.set(B(i), rot(k === 0 ? tl.lift : tl.curl, k === 0 ? tl.sway : tl.swayCurl, 0)));
  for (const [key, leg] of Object.entries(LEGS)) solveLeg(p, leg, spec.legs[key]);
  // 다리가 닿지 않을 만큼 몸이 높으면 가장 낮은 발이 땅에 닿게 내린다
  if (spec.snap) { const w = fk(p), low = Math.min(...Object.values(LEGS).map((leg) => lowestToe(w, leg))); if (low > FLOOR + 1e-3) p.rootT = add(p.rootT, [0, FLOOR - low, 0]); }
  return p;
}

// 걷기 한 걸음: 위상 ph(0~1) 의 발 (닿아 있는 동안 뒤로 밀고, 드는 동안 들어 앞으로)
function stride(ph, len, lift, duty = 0.6) {
  ph = ((ph % 1) + 1) % 1;
  if (ph < duty) return { dz: lerp(len / 2, -len / 2, ph / duty), dy: 0, tilt: lerp(0.1, -0.35, ph / duty) };
  const k = (ph - duty) / (1 - duty);
  return { dz: lerp(-len / 2, len / 2, smooth(k)), dy: Math.sin(k * Math.PI) * lift, tilt: lerp(-0.6, 0.25, k) };
}
function gait(t, { len, lift, duty = 0.6, back = false, phases = { BL: 0, FL: 0.25, BR: 0.5, FR: 0.75 }, base = STAND_LEGS }) {
  const legs = {};
  for (const [key, ph] of Object.entries(phases)) {
    const s = stride(t + ph, len, lift, duty), [y, z, tilt] = base[key];
    legs[key] = [y + s.dy, z + (back ? -s.dz : s.dz), tilt + (back ? -s.tilt : s.tilt) * (key[0] === "F" ? 0.6 : 1)];
  }
  return legs;
}

// 앉기: 엉덩이를 땅에 대고 앞을 든다. 뒷다리는 발목부터 발바닥을 앞으로 눕혀 접는다
const SIT = pose({
  body: { pitch: -0.62, y: -0.37, z: 0.02 }, back: [0.05, 0.08, 0.08], neck: 0.42, head: [0.15, 0, 0],
  tail: { lift: -1.25, curl: -0.12, sway: 0.9, swayCurl: 0.32 },
  legs: { FR: [0, 0.25, 0], FL: [0, 0.27, 0], BR: [0, -0.42, 1.45], BL: [0, -0.42, 1.45] }, snap: false,
});
// 식빵: 배를 땅에 붙이고 앞발은 손목을 뒤로 꺾어(-2.4) 가슴 밑으로 접어 넣는다 (앞발이 가슴 앞으로 나와 보이지 않게).
// 고개는 하늘을 보지 않고 앞을 보게 살짝 숙인다. 앞발을 더 뒤(z 0.45 이하)로 당기면 팔꿈치가 등 위로 솟는다
const LOAF = pose({
  body: { pitch: 0.02, y: -0.37 }, neck: 0.05, head: [0.2, 0, 0],
  tail: { lift: -1.35, curl: -0.08, sway: 1.1, swayCurl: 0.35 },
  legs: { FR: [0, 0.6, -2.4], FL: [0, 0.62, -2.4], BR: [0, -0.5, 1.45], BL: [0, -0.5, 1.45] }, snap: false,
});
const HISS = pose({
  body: { pitch: 0.02, y: 0.04 }, back: [-0.5, 0.3, 0.4], neck: 0.15, head: [-0.25, 0, 0], jaw: 0.45, ears: [0.9, 0.5],
  tail: { lift: 0.25, curl: -0.03, sway: 0 }, legs: { FR: [0, 0.4, 0], FL: [0, 0.44, 0], BR: [0, -0.6, -0.1], BL: [0, -0.56, -0.1] },
});

const CLIPS = {
  stand: [2.4, (t) => pose({ tail: { lift: 0, sway: Math.sin(t * TAU) * 0.15, swayCurl: Math.sin(t * TAU - 1) * 0.06 }, head: [HEAD, Math.sin(t * TAU) * 0.08, 0] })],
  walk: [0.7, (t) => pose({ body: { y: -Math.abs(Math.sin(t * TAU * 2)) * 0.01, roll: Math.sin(t * TAU) * 0.03 }, legs: gait(t, { len: 0.36, lift: 0.07 }), neck: 0.06 + Math.sin(t * TAU * 2) * 0.03,
    tail: { lift: -0.05, sway: Math.sin(t * TAU) * 0.15, swayCurl: Math.sin(t * TAU - 1) * 0.08 } })],
  // 뛰기: 앞뒤 다리가 짝지어 번갈아 뛰는 바운드, 등이 접혔다 펴진다
  run: [0.38, (t) => { const s = Math.sin(t * TAU); return pose({
    body: { pitch: s * 0.1, y: 0.03 + Math.max(0, Math.sin(t * TAU + 1.2)) * 0.06 }, back: [-s * 0.18, s * 0.1, s * 0.1], neck: 0.2,
    legs: gait(t, { len: 0.6, lift: 0.14, duty: 0.42, phases: { BL: 0, BR: 0.08, FL: 0.5, FR: 0.58 } }),
    tail: { lift: -0.9, curl: 0.05, sway: s * 0.08 }, ears: [0.25, 0], snap: true }); }],
  sit: [3.2, (t) => ({ ...SIT, head: [0.15, Math.sin(t * TAU) * 0.12, Math.sin(t * TAU) * 0.08], tail: { ...SIT.tail, swayCurl: 0.32 + Math.sin(t * TAU) * 0.05 } })],
  loaf: [3.6, (t) => ({ ...LOAF, body: { ...LOAF.body, y: LOAF.body.y + Math.sin(t * TAU) * 0.006 }, head: [0.2 + Math.sin(t * TAU) * 0.03, 0, 0] })],
  // 자기: 식빵에서 고개를 옆으로 돌려 땅에 묻고 꼬리를 몸에 감는다
  sleep: [4, (t) => ({ ...LOAF, body: { ...LOAF.body, y: -0.39 + Math.sin(t * TAU) * 0.008, roll: 0.06 }, neck: 0.6, neckYaw: 0.7, head: [0.4, 0.3, 0.25], ears: [0.15, 0.1],
    tail: { lift: -1.4, curl: -0.05, sway: 1.25, swayCurl: 0.45 } })],
  // 그루밍: 앉아서 앞발 하나를 입가로 들어 핥고, 그 발로 얼굴을 쓴다
  // (FR = x+ 다리. 고개를 그 발 쪽으로 돌리고, 발바닥이 입을 향하게 젖혀 입이 손목~발바닥 사이에 오게 한다. 끄덕임은 작게)
  groom: [1.4, (t) => { const lick = Math.sin(t * TAU * 2); return { ...SIT, neck: 0.85 + lick * 0.03, head: [0.6 + lick * 0.05, 0.3, 0.1], jaw: 0.1 + Math.max(0, lick) * 0.15,
    legs: { ...SIT.legs, FR: [0.8 + lick * 0.02, 0.58, 2.6] } }; }],
  // 기지개: 앞다리를 쭉 뻗고 가슴을 낮추고 엉덩이를 든다
  stretch: [2.8, (t) => { const k = smooth(Math.min(1, Math.sin(t * Math.PI) * 1.6)); return pose({
    body: { pitch: 0.32 * k, y: -0.03 * k }, back: [0.08 * k, 0.05 * k, -0.15 * k], neck: NECK - 0.85 * k, head: [HEAD - 0.4 * k, 0, 0], jaw: 0.35 * Math.max(0, Math.sin(t * TAU * 1.5)) * k,
    legs: { FR: [0, 0.44 + 0.32 * k, -0.2 - 1.2 * k], FL: [0, 0.5 + 0.32 * k, -0.2 - 1.2 * k] }, tail: { lift: 0.25 * k, curl: -0.08 * k } }); }],
  meow: [1.2, (t) => { const m = Math.max(0, Math.sin(t * TAU * 1.5)); return { ...SIT, neck: 0.3, head: [-0.2, 0, 0], jaw: 0.5 * m }; }],
  hop: [0.42, (t) => { const air = Math.sin(t * Math.PI), tuck = Math.sin(t * TAU); return pose({
    body: { pitch: -0.25 * Math.cos(t * TAU), y: 0.22 * air }, legs: { FR: [0.12 * air, 0.5 + 0.1 * tuck, -0.5 * air], FL: [0.12 * air, 0.54 + 0.1 * tuck, -0.5 * air],
      BR: [0.1 * air, -0.6 - 0.08 * tuck, -0.5 * air], BL: [0.1 * air, -0.56 - 0.08 * tuck, -0.5 * air] },
    tail: { lift: -0.4 + 0.3 * air }, snap: false }); }],
  hiss: [0.6, (t) => ({ ...HISS, body: { ...HISS.body, y: HISS.body.y + Math.sin(t * TAU) * 0.005 }, jaw: 0.4 + Math.sin(t * TAU * 2) * 0.06, tail: { ...HISS.tail, sway: Math.sin(t * TAU) * 0.05 } })],
  hissWalk: [1.1, (t) => ({ ...HISS, legs: gait(t, { len: 0.18, lift: 0.05, base: HISS.legs }) })],
  hissBackstep: [1.1, (t) => ({ ...HISS, legs: gait(t, { len: 0.18, lift: 0.05, back: true, base: HISS.legs }) })],
  backstep: [0.9, (t) => pose({ neck: -0.05, ears: [0.35, 0.2], tail: { lift: -0.4 }, legs: gait(t, { len: 0.22, lift: 0.06, back: true }) })],
  // 바닥 간식 먹기: 앞을 낮추고 코를 바닥에 대고 냠냠
  eat: [0.9, (t) => { const n = Math.max(0, Math.sin(t * TAU * 2)); return pose({ body: { pitch: 0.2 }, neck: 1.25 + n * 0.08, head: [0.45, 0, 0], jaw: 0.25 * n,
    legs: { FR: [0, 0.4, 0], FL: [0, 0.46, 0], BR: [0, -0.6, -0.15], BL: [0, -0.56, -0.15] }, tail: { lift: -0.3, sway: Math.sin(t * TAU) * 0.1 } }); }],
  // 쓰다듬 받기: 앉아서 고개를 들고 손에 기대어 천천히 좌우로
  petted: [2.2, (t) => ({ ...SIT, neck: 0.25, head: [-0.3, Math.sin(t * TAU) * 0.2, Math.sin(t * TAU) * 0.18], ears: [0.15, 0.1], tail: { ...SIT.tail, swayCurl: 0.32 + Math.sin(t * TAU) * 0.12 } })],
};

if (process.env.DEBUG_POSE) {
  const [clip, t = 0] = process.env.DEBUG_POSE.split(":"), w = fk(build(CLIPS[clip][1](+t))), f = (v) => v.map((n) => n.toFixed(3)).join(" ");
  for (const [key, leg] of Object.entries(LEGS)) console.log(key, "u", f(w.get(leg.u).p), "m", f(w.get(leg.m).p), "l", f(w.get(leg.l).p), "n", f(w.get(leg.n).p), "toes", leg.toes.map((b) => f(w.get(b).p)).join(" | "));
  console.log("mouth", f(w.get(B(55)).p), "head", f(w.get(B(28)).p));
  process.exit(0);
}
// ───────── 애니메이션 굽기: 쓰는 관절은 모든 클립에 넣어 클립끼리 섞어도 남는 자세가 없게 한다 ─────────
const buffer = root.listBuffers()[0];
const animated = [ROOT, ...[2, 20, 19, 18, 33, 32, 57, 54, 60, 27, 26, 25, 24, 23, 22].map(B), ...Object.values(LEGS).flatMap((l) => [l.u, l.m, l.l])];
for (const anim of root.listAnimations()) anim.dispose();
for (const [name, [dur, fn]] of Object.entries(CLIPS)) {
  const frames = Math.round(dur * FPS), times = [], poses = [];
  for (let f = 0; f <= frames; f++) { times.push(f / FPS * (dur * FPS / frames)); poses.push(build(fn((f % frames) / frames))); }
  const anim = doc.createAnimation(name), input = doc.createAccessor().setType("SCALAR").setArray(new Float32Array(times)).setBuffer(buffer);
  const track = (node, path, values, type) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer)).setInterpolation("LINEAR");
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  for (const b of animated) {
    // 이웃한 사원수가 반대 부호면 보간이 크게 돈다
    let prev = null; const values = [];
    for (const p of poses) { let q = p.q.get(b) ?? I; if (prev && dot4(prev, q) < 0) q = q.map((v) => -v); values.push(...q); prev = q; }
    track(b.node, "rotation", values, "VEC4");
  }
  track(ROOT.node, "translation", poses.flatMap((p) => p.rootT), "VEC3");
}
function dot4(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; }

// ───────── 이름 · 크기 · 재질 · 텍스처 ─────────
J(28).setName("CatHead");
// 귀 가중치 다듬기: 귀 높이(EAR_Y 위) 정점에 걸린 턱(57)·뺨(50)은 머리로 (입을 벌리면 귀가 끌려 내려온다),
// 그 아래 얼굴 정점에 걸린 귀(52~54, 58~60)도 머리로 (귀를 젖히면 얼굴이 끌려간다)
const EAR_Y = 0.36;
{
  const joints = root.listSkins()[0].listJoints(), ix = (n) => joints.indexOf(J(n)), head = ix(28);
  const jawCheek = new Set([57, 50].map(ix)), ear = new Set([52, 53, 54, 58, 59, 60].map(ix));
  for (const prim of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    const P = prim.getAttribute("POSITION"), JS = prim.getAttribute("JOINTS_0"), WS = prim.getAttribute("WEIGHTS_0");
    for (let i = 0; i < P.getCount(); i++) {
      const move = P.getElement(i, [])[1] > EAR_Y ? jawCheek : ear, j = JS.getElement(i, []), w = WS.getElement(i, []);
      let moved = 0; j.forEach((k, q) => { if (move.has(k) && w[q] > 0) { moved += w[q]; w[q] = 0; } });
      if (!moved) continue;
      const slot = j.findIndex((k, q) => k === head && w[q] > 0), free = slot >= 0 ? slot : w.indexOf(0);
      j[free] = head; w[free] += moved; JS.setElement(i, j); WS.setElement(i, w);
    }
  }
}
const wrap = doc.createNode("OrangeTabbyCat").setScale([SCALE, SCALE, SCALE]).setTranslation([0, -GROUND * SCALE, 0]);
for (const child of scene.listChildren()) { scene.removeChild(child); wrap.addChild(child); }
scene.addChild(wrap);
for (const m of root.listMaterials()) m.setMetallicFactor(0).setName("Orange tabby fur");
doc.getRoot().getAsset().extras = { license: "One Park asset (Meshy model, animation baked by scripts/build-tabby-cat-assets.mjs)", animations: Object.keys(CLIPS) };

await doc.transform(
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.color, TEXTURE.color], quality: TEXTURE.quality, effort: 80, slots: /baseColorTexture/ }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.normal, TEXTURE.normal], quality: TEXTURE.quality, effort: 80, slots: /normalTexture/ }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.data, TEXTURE.data], quality: TEXTURE.quality, effort: 80, slots: /metallicRoughnessTexture/ }),
  reorder({ encoder: MeshoptEncoder, target: "size" }),
  quantize({ pattern: /^(TEXCOORD|JOINTS)(_\d+)?$/, quantizeTexcoord: 12 }),
);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(OUT, doc);
console.log(JSON.stringify({ input: IN, output: OUT, bytes: { before: fs.statSync(IN).size, after: fs.statSync(OUT).size }, clips: Object.fromEntries(Object.entries(CLIPS).map(([k, [d]]) => [k, d])) }, null, 2));
