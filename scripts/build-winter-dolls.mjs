// 겨울 캐릭터 부엉이(호두)·친칠라 쥐(포근) Meshy GLB(output/meshy-winter-models-v1/*-animated.glb)와
// 담요 유령(포옥, output/po-ok-meshy-v1/pook-animated.glb)을 게임용 인형 GLB 로 굽는다.
// 원본은 Meshy 리깅(뼈 24개, 키 1m, 발 = 원점, +z) + 동작 idle · walk · run · sit(Chair Sit Idle, 11초 반복) · wave 이고,
// 머리 가중치 보정·안녕 팔 보정은 이미 되어 있다 (output/meshy-winter-models-v1/README.md · output/po-ok-meshy-v1/README.md).
// 1. 뼈 이름을 다른 인형(mixamorig 이름)에 맞춘다: Spine01 → Spine1 · Spine02 → Spine2 · neck → Neck · head_end → HeadTop_End
//    (게임은 Spine1·Spine2 로 허리를 숙이고, 앉기 보정(seated-pose.js)은 Spine·Hips 를 찾는다)
// 2. 게임이 쓰지 않는 run 은 버린다. sit(Chair Sit Idle)도 버린다: 무릎이 좌판 앞으로 처지고 엉덩이가 좌판에 묻혀서,
//    게임은 뼈 이름이 같은 마루(곱슬머리)의 앉기 자세를 빌린다 (main.js DOLL_KINDS sitFrom). SIT=1 이면 앉아서 숨 쉬는 동작의 한 장면(SIT_T 초)을 남긴다
// 3. 게임 인형은 색 텍스처만 쓰므로(툰 재질) 노멀·거칠기는 버리고 색은 1024 WebP. meshopt 압축
// node scripts/build-winter-dolls.mjs owl|mouse|ghost [입력.glb] [출력.glb]
// 필요한 패키지는 저장소 의존성에 없다. /tmp/onepark-model-tools 처럼 따로 설치한 폴더에 복사해 저장소 루트에서 실행한다:
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

// 종류별 원본
const SOURCES = { owl: "output/meshy-winter-models-v1/owl-animated.glb", mouse: "output/meshy-winter-models-v1/mouse-animated.glb", ghost: "output/po-ok-meshy-v1/pook-animated.glb" };
const [KIND, IN = SOURCES[KIND], OUT = `assets/models/meshy-${KIND}.glb`] = process.argv.slice(2);
if (!SOURCES[KIND]) throw new Error("사용법: build-winter-dolls.mjs owl|mouse|ghost [입력] [출력]");
// 앉기에서 남길 장면 (초): 숨 쉬기 동작의 처음 — 몸을 세우고 두 손을 무릎에 얹은 자세
const SIT_T = Number(process.env.SIT_T ?? 0);
const BONES = { Spine01: "Spine1", Spine02: "Spine2", neck: "Neck", head_end: "HeadTop_End" };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(IN), root = doc.getRoot(), buf = root.listBuffers()[0];

// ───────── 1. 뼈 이름 ─────────
for (const n of root.listNodes()) if (BONES[n.getName()]) n.setName(BONES[n.getName()]);

// ───────── 1-1. 쥐 꼬리: 자동 리깅이 꼬리를 왼쪽 허벅지(LeftUpLeg)에 붙여서, 걸으면 꼬리가 왼다리를 따라 휘젓고 앉으면 다리를 따라 좌판 밑으로 들어간다.
// 꼬리 뼈(Tail, Hips 아래)를 새로 만들어 꼬리만 거기에 붙인다. 게임은 앉을 때 이 뼈를 돌려 꼬리를 좌판 위 몸 뒤로 눕힌다 (main.js DOLL_KINDS.mouse.sitFix).
// 꼬리 = 몸 뒤 아래(TAIL_BOX)에서 회색 털(안쪽은 분홍빛 회색) 색인 꼭짓점 중, 꼬리 끝(가장 뒤)에서 삼각형으로 이어진 것. 꼬리는 꼬리 뼈에만 붙인다
const TAIL_BOX = { maxY: 0.33, maxZ: -0.08 };
const inv4 = (m) => { // 4x4 역행렬 (열 우선)
  const a = m, b = new Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  b[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; b[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; b[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; b[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
  b[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; b[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; b[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; b[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
  b[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; b[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; b[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; b[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
  b[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; b[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; b[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; b[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
  return b; };
const mulP = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
let tailInfo = null;
if (KIND === "mouse" && !process.env.NO_TAIL) {
  const skin = root.listSkins()[0], prim = root.listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute("POSITION"), UV = prim.getAttribute("TEXCOORD_0"), JS = prim.getAttribute("JOINTS_0"), WS = prim.getAttribute("WEIGHTS_0"), idx = prim.getIndices().getArray();
  const tex = prim.getMaterial().getBaseColorTexture(), { data, info } = await sharp(Buffer.from(tex.getImage())).raw().toBuffer({ resolveWithObject: true });
  const grey = (i) => { const [u, v] = UV.getElement(i, []), x = Math.min(info.width - 1, Math.max(0, Math.floor(u * info.width))), y = Math.min(info.height - 1, Math.max(0, Math.floor(v * info.height))), o = (y * info.width + x) * info.channels;
    const c = [data[o], data[o + 1], data[o + 2]], m = (c[0] + c[1] + c[2]) / 3; return c[0] - c[2] < 60 && m > 95 && m < 215; };
  const n = P.getCount(), pos = Array.from({ length: n }, (_, i) => P.getElement(i, []));
  const cand = pos.map((p, i) => p[1] < TAIL_BOX.maxY && p[2] < TAIL_BOX.maxZ && grey(i));
  // 같은 자리 꼭짓점(텍스처 이음매)은 하나로 본다
  const key = (p) => p.map((v) => Math.round(v * 1e4)).join(","), same = new Map();
  pos.forEach((p, i) => { const k = key(p); if (!same.has(k)) same.set(k, []); same.get(k).push(i); });
  const nb = Array.from({ length: n }, () => []);
  for (let t = 0; t < idx.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) nb[idx[t + a]].push(idx[t + b]);
  let seed = -1; pos.forEach((p, i) => { if (cand[i] && (seed < 0 || p[2] < pos[seed][2])) seed = i; });
  const tail = new Set([seed]), queue = [seed];
  while (queue.length) { const i = queue.pop(); for (const j of [...nb[i], ...same.get(key(pos[i]))]) if (cand[j] && !tail.has(j)) { tail.add(j); queue.push(j); } }
  // 뿌리 = 꼬리에서 가장 앞(몸 쪽) 꼭짓점들의 가운데
  const rootZ = Math.max(...[...tail].map((i) => pos[i][2])), near = [...tail].filter((i) => pos[i][2] > rootZ - 0.02);
  const base = [0, 1, 2].map((k) => near.reduce((s, i) => s + pos[i][k], 0) / near.length);
  // 꼬리 뼈: Hips 의 자식. 월드(스킨 바인드) 기준 위치 base, 방향은 Hips 와 같게
  const hips = root.listNodes().find((x) => x.getName() === "Hips"), Hw = hips.getWorldMatrix();
  // 스킨 메시의 꼭짓점 좌표 = 바인드 공간. 뼈 월드 행렬도 같은 공간(메시 노드가 원점·단위)이라 그대로 쓴다
  const hipIbm = skin.getInverseBindMatrices().getElement(skin.listJoints().indexOf(hips), []), hipInv = inv4(Hw);
  if (hipIbm.some((v, i) => Math.abs(v - hipInv[i]) > 1e-3 * Math.max(1, Math.abs(v)))) throw new Error("Hips 바인드 행렬이 월드 행렬의 역과 다르다: 메시 노드가 원점이 아님");
  const local = mulP(inv4(Hw), base);
  const tailBone = doc.createNode("Tail").setTranslation(local).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
  hips.addChild(tailBone);
  const Tw = tailBone.getWorldMatrix(), ibm = skin.getInverseBindMatrices(), old = ibm.getArray();
  const arr = new Float32Array(old.length + 16); arr.set(old); arr.set(inv4(Tw), old.length);
  skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(arr).setBuffer(buf));
  skin.addJoint(tailBone);
  const ti = skin.listJoints().indexOf(tailBone), hi = skin.listJoints().indexOf(hips);
  for (const i of tail) { JS.setElement(i, [ti, 0, 0, 0]); WS.setElement(i, [1, 0, 0, 0]); }
  // 꼬리 뿌리 둘레(RING m 안)의 옷 꼭짓점은 다리 뼈 무게를 가까울수록 꼬리 뼈로 옮긴다 (꼬리를 돌려도 뿌리와 옷 사이가 벌어지지 않게)
  const RING = 0.04, FULL = 0.02, legs = new Set(["LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg"].map((x) => skin.listJoints().findIndex((j) => j.getName() === x)));
  const rootPts = [...tail].filter((i) => pos[i][2] > rootZ - 0.04).map((i) => pos[i]);
  let ringN = 0;
  for (let i = 0; i < n; i++) {
    if (tail.has(i)) continue;
    const d = Math.min(...rootPts.map((p) => Math.hypot(p[0] - pos[i][0], p[1] - pos[i][1], p[2] - pos[i][2])));
    if (d >= RING) continue;
    const f = Math.min(1, (RING - d) / (RING - FULL)), j = JS.getElement(i, []), w = WS.getElement(i, []);
    let moved = 0; j.forEach((k, q) => { if (legs.has(k) && w[q] > 0) { moved += w[q] * f; w[q] *= 1 - f; } });
    if (!moved) continue;
    let slot = j.findIndex((k, q) => k === ti && w[q] > 0); if (slot < 0) { slot = w.indexOf(Math.min(...w)); moved += w[slot]; w[slot] = 0; j[slot] = ti; }
    w[slot] += moved; JS.setElement(i, j); WS.setElement(i, w); ringN++;
  }
  // 서 있기에서 꼬리가 원래(왼쪽 허벅지를 따라가던) 자리에 오도록, 꼬리 뼈의 자세를 서 있기 장면의 왼쪽 허벅지 변형으로 정한다:
  // 꼬리 월드 = (허벅지 서 있기 월드 · 허벅지 바인드 월드⁻¹) · 꼬리 바인드 월드 → Hips 기준 지역 변환
  const parentOf = new Map(); for (const x of root.listNodes()) for (const c of x.listChildren()) parentOf.set(c, x);
  const idle = root.listAnimations().find((x) => x.getName() === "idle");
  const animTRS = (node, path, fallback) => { const ch = idle.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === path); return ch ? sampleAt(ch.getSampler(), 0) : fallback; };
  const compose = (t, q, sc) => { const [x, y, z, w] = q, [sx, sy, sz] = sc;
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1]; };
  const mul = (A, B) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3]; return o; };
  const idleWorld = (node) => { const m = compose(animTRS(node, "translation", node.getTranslation()), animTRS(node, "rotation", node.getRotation()), animTRS(node, "scale", node.getScale())); const p = parentOf.get(node); return p ? mul(idleWorld(p), m) : m; };
  const thigh = root.listNodes().find((x) => x.getName() === "LeftUpLeg");
  const L = mul(inv4(idleWorld(hips)), mul(mul(idleWorld(thigh), inv4(thigh.getWorldMatrix())), Tw));
  const sx = Math.hypot(L[0], L[1], L[2]), sy = Math.hypot(L[4], L[5], L[6]), sz = Math.hypot(L[8], L[9], L[10]);
  const m00 = L[0] / sx, m10 = L[1] / sx, m20 = L[2] / sx, m01 = L[4] / sy, m11 = L[5] / sy, m21 = L[6] / sy, m02 = L[8] / sz, m12 = L[9] / sz, m22 = L[10] / sz, tr = m00 + m11 + m22;
  let restQ;
  if (tr > 0) { const k = 0.5 / Math.sqrt(tr + 1); restQ = [(m21 - m12) * k, (m02 - m20) * k, (m10 - m01) * k, 0.25 / k]; }
  else if (m00 > m11 && m00 > m22) { const k = 2 * Math.sqrt(1 + m00 - m11 - m22); restQ = [0.25 * k, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k]; }
  else if (m11 > m22) { const k = 2 * Math.sqrt(1 + m11 - m00 - m22); restQ = [(m01 + m10) / k, 0.25 * k, (m12 + m21) / k, (m02 - m20) / k]; }
  else { const k = 2 * Math.sqrt(1 + m22 - m00 - m11); restQ = [(m02 + m20) / k, (m12 + m21) / k, 0.25 * k, (m10 - m01) / k]; }
  const restT = [L[12], L[13], L[14]];
  tailInfo = { vertices: tail.size, ring: ringN, base: base.map((v) => +v.toFixed(3)), restScale: [sx, sy, sz].map((v) => +v.toFixed(4)) };
  // 꼬리 뼈 자세는 모든 동작에 넣는다 (동작이 없으면 앉기에서 돌린 각이 남는다). 걷기는 좌우로 살랑
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  for (const a of root.listAnimations()) {
    const s0 = a.listSamplers()[0].getInput(), times = s0.getArray(), dur = times[times.length - 1] || 1, rot = [], tra = [];
    for (const t of times) { const ang = a.getName() === "walk" ? Math.sin((t / dur) * Math.PI * 2) * 0.18 : 0; rot.push(...qmul([0, Math.sin(ang / 2), 0, Math.cos(ang / 2)], restQ)); tra.push(...restT); }
    for (const [path, type, vals] of [["rotation", "VEC4", rot], ["translation", "VEC3", tra]]) {
      const s = doc.createAnimationSampler().setInput(s0).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(vals)).setBuffer(buf)).setInterpolation("LINEAR");
      a.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(tailBone).setTargetPath(path).setSampler(s));
    }
  }
}

// ───────── 1-2. 담요 밑단 뼈: 담요 유령은 허리 아래 담요가 다리 중간까지 딱딱한 통처럼 내려와, 앉으면 밑단이 좌판을 뚫거나(엉덩이를 좌판에 대면) 엉덩이가 뜬다(밑단을 좌판에 대면).
// 허벅지 아래면 높이(HEM_Y) 아래 담요를 새 뼈 Hem(Hips 아래, 바인드 때 월드 축과 나란)에 서서히 옮겨 붙인다. 게임은 앉을 때 이 뼈를 세로로 눌러 담요를 좌판 위에 퍼지게 한다 (main.js DOLL_KINDS.ghost.hem)
// 서 있을 때 Hem 은 Hips 와 똑같이 움직이므로 다른 동작의 모양은 그대로다
const HEM_Y = 0.21, HEM_FADE = 0.04;
let hemInfo = null;
if (KIND === "ghost") {
  const skin = root.listSkins()[0], prim = root.listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute("POSITION"), JS = prim.getAttribute("JOINTS_0"), WS = prim.getAttribute("WEIGHTS_0");
  const hips = root.listNodes().find((x) => x.getName() === "Hips"), Hw = hips.getWorldMatrix(), joints = skin.listJoints();
  const hp = [Hw[12], Hw[13], Hw[14]], origin = [hp[0], HEM_Y, hp[2]];
  // Hem 월드 = 평행이동(origin) 만 → Hips 기준 지역 변환 = Hips⁻¹ · T(origin)
  const L = inv4(Hw); const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...origin, 1];
  const mul = (A, B) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = A[r] * B[c * 4] + A[4 + r] * B[c * 4 + 1] + A[8 + r] * B[c * 4 + 2] + A[12 + r] * B[c * 4 + 3]; return o; };
  const M = mul(L, T), sx = Math.hypot(M[0], M[1], M[2]), sy = Math.hypot(M[4], M[5], M[6]), sz = Math.hypot(M[8], M[9], M[10]);
  const m00 = M[0] / sx, m10 = M[1] / sx, m20 = M[2] / sx, m01 = M[4] / sy, m11 = M[5] / sy, m21 = M[6] / sy, m02 = M[8] / sz, m12 = M[9] / sz, m22 = M[10] / sz, tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const k = 0.5 / Math.sqrt(tr + 1); q = [(m21 - m12) * k, (m02 - m20) * k, (m10 - m01) * k, 0.25 / k]; }
  else if (m00 > m11 && m00 > m22) { const k = 2 * Math.sqrt(1 + m00 - m11 - m22); q = [0.25 * k, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k]; }
  else if (m11 > m22) { const k = 2 * Math.sqrt(1 + m11 - m00 - m22); q = [(m01 + m10) / k, 0.25 * k, (m12 + m21) / k, (m02 - m20) / k]; }
  else { const k = 2 * Math.sqrt(1 + m22 - m00 - m11); q = [(m02 + m20) / k, (m12 + m21) / k, 0.25 * k, (m10 - m01) / k]; }
  const hem = doc.createNode("Hem").setTranslation([M[12], M[13], M[14]]).setRotation(q).setScale([sx, sy, sz]);
  hips.addChild(hem);
  const ibm = skin.getInverseBindMatrices(), old = ibm.getArray(), arr = new Float32Array(old.length + 16);
  arr.set(old); arr.set(inv4(hem.getWorldMatrix()), old.length);
  skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(arr).setBuffer(buf));
  skin.addJoint(hem);
  const hi = skin.listJoints().indexOf(hem), body = new Set(["Hips", "Spine", "Spine1", "Spine2"].map((n) => joints.findIndex((j) => j.getName() === n)).filter((k) => k >= 0));
  let moved = 0;
  for (let i = 0; i < P.getCount(); i++) {
    const y = P.getElement(i, [])[1]; if (y >= HEM_Y) continue;
    const t = Math.min(1, (HEM_Y - y) / HEM_FADE), f = t * t * (3 - 2 * t), j = JS.getElement(i, []), w = WS.getElement(i, []);
    let take = 0; j.forEach((k, s) => { if (body.has(k) && w[s] > 0) { take += w[s] * f; w[s] *= 1 - f; } });
    if (!take) continue;
    let slot = w.findIndex((v) => v === 0); if (slot < 0) { slot = w.indexOf(Math.min(...w)); take += w[slot]; }
    j[slot] = hi; w[slot] = take; JS.setElement(i, j); WS.setElement(i, w); moved++;
  }
  hemInfo = { y: HEM_Y, vertices: moved, restScale: [sx, sy, sz].map((v) => +v.toFixed(3)) };
}

// ───────── 2. 동작 ─────────
/** 시각 t 의 값 (선형 보간, 회전은 nlerp) */
function sampleAt(s, t) {
  const times = s.getInput().getArray(), out = s.getOutput(), k = out.getElementSize();
  let i = 0; while (i < times.length - 1 && times[i + 1] <= t) i++;
  const a = out.getElement(i, []); if (i >= times.length - 1) return a;
  const b = out.getElement(i + 1, []), f = Math.min(1, Math.max(0, (t - times[i]) / (times[i + 1] - times[i])));
  if (k === 4 && a.reduce((s, v, j) => s + v * b[j], 0) < 0) for (let j = 0; j < 4; j++) b[j] = -b[j];
  const v = a.map((x, j) => x + (b[j] - x) * f);
  if (k === 4) { const l = Math.hypot(...v); return v.map((x) => x / l); }
  return v;
}
const kept = [];
for (const a of root.listAnimations()) {
  const name = a.getName();
  if (name === "run" || (name === "sit" && !process.env.SIT)) { a.dispose(); continue; }
  if (name === "sit") for (const ch of a.listChannels()) {
    const s = ch.getSampler(), out = s.getOutput(), v = sampleAt(s, SIT_T);
    s.setInput(doc.createAccessor().setType("SCALAR").setArray(new Float32Array([0])).setBuffer(buf));
    s.setOutput(doc.createAccessor().setType(out.getType()).setArray(new Float32Array(v)).setBuffer(buf)).setInterpolation("LINEAR");
  }
  kept.push(name);
}

// ───────── 3. 재질 · 텍스처 ─────────
for (const m of root.listMaterials()) m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null).setMetallicFactor(0);
await doc.transform(
  prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 88, effort: 80 }),
  meshopt({ encoder: MeshoptEncoder, level: "high" }),
);
await io.write(OUT, doc);
console.log(JSON.stringify({ input: IN, output: OUT, sitT: SIT_T, clips: kept, tail: tailInfo, hem: hemInfo, bytes: { before: fs.statSync(IN).size, after: fs.statSync(OUT).size } }));
