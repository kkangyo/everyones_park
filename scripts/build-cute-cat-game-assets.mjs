// 귀여운 고양이 3종(턱시도 양말·코코아 바이컬러·실버 모찌, docs/park-cats/basic-rigs-v1)을 게임용 GLB 로 굽는다.
// 동작은 이미 게임에서 쓰는 고등어 태비(assets/models/cat-mackerel-tabby.glb)의 25개 클립을 그대로 옮겨 온다 (리타깃).
// - 세 고양이는 Meshy 자동 리그라 본 수·이름·사슬 길이가 서로 다르다. 이름으로 local 회전을 복사하지 않고,
//   각 관절의 "쉬는 자세 대비 월드 회전 차이"를 몸통(엉덩이→가슴)·목(가슴→머리)·꼬리·네 다리 사슬 위의 같은 비율 지점에서 가져온다.
//   뼈 길이는 대상 고양이 것을 그대로 쓰고, 몸 가운데 이동만 다리 높이 비율로 옮긴다.
// - 레퍼런스 구도 때문에 메시 얼굴이 몸보다 옆(+x)으로 돌아 있다. 머리 메시의 좌우 대칭면으로 얼굴 방향을 재서,
//   원본(고등어)과의 차이를 목·머리에 나눠 돌려 얼굴이 원본과 같은 쪽을 보게 한다.
// - 매 프레임 실제 스킨 변형 최저점을 바닥에 맞춘다. 원본이 떠 있는 프레임(뛰기·폴짝)은 그 높이를 유지한다.
// - 발 디딤: 원본 발(발 관절에 붙은 정점)이 바닥 PLANT 안에 닿아 있는 프레임에서는, 새 고양이 발도 바닥에 닿게 다리 관절을
//   경첩(local x)으로 접고 편다 (CCD). 앉기 계열 동작에서 몸 비율 차이로 앞발이 6–11cm 떠 있던 것을 고친다 (2027-01-01).
// - 이 고양이들은 눈꺼풀이 없어, 그려진 눈 위에 털색 눈꺼풀 면을 더하고 원본의 눈꺼풀 값(잠·골골송·꾹꾹이·눈 깜빡이기·blink)을 그대로 쓴다.
//   입 안 메시가 없고 턱 본 영향이 눈 둘레까지 퍼져 있어 입은 벌리지 않는다.
// - 직선 보간으로 대신할 수 있는 키프레임은 지우고(resample, 허용 오차 1e-4), 텍스처는 1024 JPEG, 법선·UV·스킨 가중치는 양자화(위치는 그대로),
//   메시·애니메이션은 meshopt 로 압축한다.
// cp scripts/build-cute-cat-game-assets.mjs /tmp/onepark-model-tools/ && node --max-old-space-size=3000 /tmp/onepark-model-tools/build-cute-cat-game-assets.mjs [tuxedo|cocoa|silver ...]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, quantize, resample, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { Rig, THREE } = await import(pathToFileURL(path.resolve('scripts/lib/norwegian-forest-cat-rig.mjs')).href);
const SOURCE = 'assets/models/cat-mackerel-tabby.glb';
const CATS = {
  // iris: 텍스처의 홍채 색 (눈꺼풀 자리 찾기), lid: 보이는 홍채 대비 눈꺼풀 크기 (테두리·흰자까지 덮게),
  // lidUp: 눈꺼풀 중심을 반지름 비율만큼 위로 (큰 동공·윗속눈썹이 홍채 위쪽을 가려 잰 중심이 낮게 나온다). 여러 시점 렌더로 맞춘 값
  tuxedo: { file: 'cat-tuxedo-basic.glb', out: 'cat-tuxedo', wrap: 'TuxedoSocksCat', fur: 'Tuxedo socks fur', iris: (r, g, b) => r > 140 && g > 90 && b < 90 && r - b > 80, lid: 2.0, lidUp: 0.25 },
  cocoa: { file: 'cat-cocoa-basic.glb', out: 'cat-cocoa-bicolor', wrap: 'CocoaBicolorCat', fur: 'Cocoa bicolor fur', iris: (r, g, b) => b > 110 && b - r > 35, lid: 1.95, lidUp: 0.2 },
  silver: { file: 'cat-silver-basic.glb', out: 'cat-silver-shaded', wrap: 'SilverMochiCat', fur: 'Silver mochi fur', iris: (r, g, b) => g > 90 && g - r > 20 && g - b > 10, lid: 1.7, lidUp: 0.1 },
};
const OUT_DIR = process.env.CUTE_CAT_OUT ?? 'assets/models';
const UP = new THREE.Vector3(0, 1, 0);
/** 원본이 이 높이(m) 아래면 닿아 있다고 본다 */
const CONTACT = 0.004;
/** 원본 발이 몸 최저점에서 이 높이(m) 안이면, 새 고양이 발도 같은 높이(다리 비율만큼)로 맞춘다 (디딘 발·식빵 자세로 접어 넣은 발) */
const PLANT = 0.05;
/** 원본·대상 리그의 네 다리: 다리 시작 관절 아래 발(Foot) 관절까지, 발 정점은 발 바로 위 관절과 그 아래에 절반 넘게 붙은 정점 */
function legsOf(rig) {
  const mats = () => rig.joints.map((j, i) => new THREE.Matrix4().multiplyMatrices(j.matrixWorld, rig.ibm[i]));
  return ['front.L', 'front.R', 'rear.L', 'rear.R'].map((id) => {
    const [end, side] = id.split('.'), top = end === 'front' ? 'chest' : 'hips', foot = `${end}Foot.${side}`;
    const joints = chain(rig, top, foot).filter((j) => !j.name.startsWith('clavicle'));
    // 발바닥 정점이 발 관절 바로 위 관절에 붙은 리그도 있어(고등어 뒷발), 그 관절부터 아래를 발로 본다 (최저점만 쓰므로 발목이 섞여도 괜찮다)
    const under = new Set(); rig.byName.get(foot).parent.traverse((o) => under.add(rig.joints.indexOf(o)));
    const verts = rig.verts.filter((v) => v.j.reduce((s, ji, k) => s + (under.has(ji) ? v.w[k] : 0), 0) >= 0.5);
    /** 지금 자세에서 발 정점 최저 높이 */
    const low = () => {
      const m = mats(), a = new THREE.Vector3(), t = new THREE.Vector3(); let y = Infinity;
      for (const { p, j, w } of verts) { a.set(0, 0, 0); for (let k = 0; k < 4; k++) if (w[k] > 0) a.addScaledVector(t.copy(p).applyMatrix4(m[j[k]]), w[k]); y = Math.min(y, a.y); }
      return y;
    };
    return { id, foot, chain: joints.slice(0, -1).map((j) => j.name), low };
  });
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

/** from 아래 to 까지의 관절 (from 제외, to 포함) */
function chain(rig, from, to) {
  const out = [];
  for (let o = rig.byName.get(to); o && o.name !== from; o = o.parent) out.unshift(o);
  if (out[0]?.parent?.name !== from) throw new Error(`${to} is not under ${from}`);
  return out;
}
/** 사슬 관절마다 시작점에서의 누적 길이 비율 (0 = 첫 관절, 1 = 끝 관절) */
function fractions(joints) {
  const p = joints.map((j) => j.getWorldPosition(new THREE.Vector3()));
  const len = [0];
  for (let i = 1; i < p.length; i++) len.push(len[i - 1] + p[i].distanceTo(p[i - 1]));
  return len.map((l) => l / (len[len.length - 1] || 1));
}
const deepest = (rig, prefix, under) => {
  let best = null, depth = -1;
  rig.byName.get(under).traverse((o) => { if (!o.name.startsWith(prefix)) return; let d = 0; for (let p = o; p; p = p.parent) d++; if (d > depth) { depth = d; best = o.name; } });
  return best;
};

/** 머리 메시 좌우 대칭면으로 잰 얼굴 방향 (라디안, 0 = +z, + = +x 쪽) */
function faceYaw(rig, head) {
  rig.reset(); rig.update();
  const under = new Set(); rig.byName.get(head).traverse((o) => under.add(o));
  const mats = rig.joints.map((j, i) => new THREE.Matrix4().multiplyMatrices(j.matrixWorld, rig.ibm[i]));
  const pts = [];
  for (const v of rig.verts) {
    let hw = 0; for (let k = 0; k < 4; k++) if (under.has(rig.joints[v.j[k]])) hw += v.w[k];
    if (hw < 0.6) continue;
    const p = new THREE.Vector3(); for (let k = 0; k < 4; k++) if (v.w[k]) p.addScaledVector(v.p.clone().applyMatrix4(mats[v.j[k]]), v.w[k]);
    pts.push(p);
  }
  const query = pts.filter((_, i) => i % Math.ceil(pts.length / 700) === 0), r = new THREE.Vector3();
  const score = (deg) => {
    const th = deg * Math.PI / 180, n = new THREE.Vector3(Math.cos(th), 0, -Math.sin(th));
    const c = pts.reduce((a, p) => a + p.dot(n), 0) / pts.length;
    let s = 0;
    for (const p of query) { r.copy(p).addScaledVector(n, -2 * (p.dot(n) - c)); let best = Infinity; for (const o of pts) best = Math.min(best, o.distanceToSquared(r)); s += Math.sqrt(best); }
    return s / query.length;
  };
  let best = [Infinity, 0];
  for (let d = -80; d <= 80; d += 2) { const s = score(d); if (s < best[0]) best = [s, d]; }
  for (let d = best[1] - 2; d <= best[1] + 2; d += 0.25) { const s = score(d); if (s < best[0]) best = [s, d]; }
  return best[1] * Math.PI / 180;
}

/**
 * 눈꺼풀: 눈 위 털색 면이 4단계(Blink25~100 모프)로 위에서 내려와 눈을 덮고, 다 감으면 가운데에 어두운 선이 보인다 (고등어와 같은 모프 이름).
 * 눈은 텍스처에 그려져 있어, 머리 앞면을 촘촘히 표본 추출해 홍채 색 점 구름 두 덩어리의 테두리로 눈 중심·크기를 잰다.
 * 감은 눈꺼풀은 눈 타원 위 피부 표면(광선으로 잰 깊이)을 1.2mm 띄워 덮은 면이다. 뜬 눈에서는 머리 속 3cm 뒤에 숨어 있다.
 */
async function addEyelids(doc, rig, cat) {
  const root = doc.getRoot(), buffer = root.listBuffers()[0];
  rig.reset(); rig.update();
  const image = Buffer.from(root.listTextures()[0].getImage());
  const full = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const texel = (u, v) => { const W = full.info.width, H = full.info.height, x = Math.min(W - 1, Math.max(0, Math.floor(u * W))), y = Math.min(H - 1, Math.max(0, Math.floor(v * H))), o = (y * W + x) * full.info.channels; return [full.data[o], full.data[o + 1], full.data[o + 2]]; };
  // bind 자세의 정점 월드 위치
  const mats = rig.joints.map((j, i) => new THREE.Matrix4().multiplyMatrices(j.matrixWorld, rig.ibm[i]));
  const world = rig.verts.map(({ p, j, w }) => { const out = new THREE.Vector3(); for (let k = 0; k < 4; k++) if (w[k]) out.addScaledVector(p.clone().applyMatrix4(mats[j[k]]), w[k]); return out; });
  const UV = rig.prim.getAttribute('TEXCOORD_0'), I = rig.prim.getIndices().getArray();
  const faceDir = (() => { const y = FACE_OF.get(rig); return new THREE.Vector3(Math.sin(y), 0, Math.cos(y)); })();
  const headObj = rig.byName.get('head'), headIndex = rig.joints.indexOf(headObj);
  const under = new Set(); headObj.traverse((o) => under.add(rig.joints.indexOf(o)));
  const headW = rig.verts.map(({ j, w }) => j.reduce((s, ji, k) => s + (under.has(ji) ? w[k] : 0), 0));
  // 머리 앞면 삼각형 위를 0.6mm 간격 정도로 표본 추출해 홍채 색 점을 3D 로 모은다 (UV 조각 이음매와 성긴 정점에 상관없이)
  const iris = [];
  for (let t = 0; t < I.length; t += 3) {
    const ids = [I[t], I[t + 1], I[t + 2]];
    if (ids.some((i) => headW[i] < 0.5)) continue;
    const [A, B, C] = ids.map((i) => world[i]), cr = B.clone().sub(A).cross(C.clone().sub(A)), area = cr.length() / 2, n = cr.normalize();
    if (n.dot(faceDir) < 0.1 && n.dot(faceDir) > -0.1) continue;
    const [a, b, c] = ids.map((i) => UV.getElement(i, [])), count = Math.max(1, Math.round(area / 3.6e-7));
    for (let s = 0; s < count; s++) {
      let r1 = Math.random(), r2 = Math.random(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const u = a[0] + (b[0] - a[0]) * r1 + (c[0] - a[0]) * r2, v = a[1] + (b[1] - a[1]) * r1 + (c[1] - a[1]) * r2;
      if (!cat.iris(...texel(u, v))) continue;
      iris.push({ p: A.clone().addScaledVector(B.clone().sub(A), r1).addScaledVector(C.clone().sub(A), r2), n: n.dot(faceDir) < 0 ? n.clone().negate() : n.clone() });
    }
  }
  // 머리 앞면 삼각형 (광선 검사용)
  const headTris = [];
  for (let t = 0; t < I.length; t += 3) if ([I[t], I[t + 1], I[t + 2]].every((i) => headW[i] >= 0.5)) headTris.push([world[I[t]], world[I[t + 1]], world[I[t + 2]]]);
  /** o 에서 d 로 쏜 광선이 머리 삼각형에 처음 닿는 거리 (없으면 Infinity) */
  function rayHit(o, d, from = 0) {
    let best = Infinity;
    for (const [A, B, C] of headTris) {
      const e1 = B.clone().sub(A), e2 = C.clone().sub(A), pv = d.clone().cross(e2), det = e1.dot(pv);
      if (Math.abs(det) < 1e-12) continue;
      const tv = o.clone().sub(A), u = tv.dot(pv) / det; if (u < 0 || u > 1) continue;
      const qv = tv.cross(e1), v = d.dot(qv) / det; if (v < 0 || u + v > 1) continue;
      const t = e2.dot(qv) / det; if (t > from && t < best) best = t;
    }
    return best;
  }
  // 눈 안쪽(가려진 안구 면)에도 비슷한 색이 칠해져 있어, 정면 쪽으로 쏜 광선이 다른 면에 막히는 점은 버린다
  for (let i = iris.length - 1; i >= 0; i--) if (rayHit(iris[i].p, faceDir, 0.0008) < 0.2) iris.splice(i, 1);
  // 두 눈 = 얼굴 옆 축(faceDir 에 수직인 수평축)으로 나눈 두 덩어리. 덩어리 중심에서 먼 점(다른 곳에 묻은 같은 색)은 버린다
  const lateral = new THREE.Vector3(faceDir.z, 0, -faceDir.x);
  const mid = iris.reduce((s, e) => s + e.p.dot(lateral), 0) / iris.length;
  const eyeSets = [iris.filter((e) => e.p.dot(lateral) < mid), iris.filter((e) => e.p.dot(lateral) >= mid)].map((set) => {
    for (let pass = 0; pass < 3; pass++) {
      const c = set.reduce((s, e) => s.add(e.p), new THREE.Vector3()).multiplyScalar(1 / set.length);
      const d = set.map((e) => e.p.distanceTo(c)).sort((x, y) => x - y), lim = d[Math.floor(d.length * 0.9)] * 1.3;
      set = set.filter((e) => e.p.distanceTo(c) <= lim);
    }
    return set;
  });
  if (eyeSets.some((s) => s.length < 40)) throw new Error(`${cat.out}: eye samples ${eyeSets.map((s) => s.length)}`);
  const toMesh = new THREE.Matrix4().copy(mats[headIndex]).invert(), toMeshN = new THREE.Matrix3().setFromMatrix4(toMesh);
  const pct = (arr, q) => { const s = arr.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) * q)]; };
  const eyes = eyeSets.map((set) => {
    const c0 = set.reduce((s, e) => s.add(e.p), new THREE.Vector3()).multiplyScalar(1 / set.length), n = set.reduce((s, e) => s.add(e.n), new THREE.Vector3()).normalize();
    const up = UP.clone().addScaledVector(n, -UP.dot(n)).normalize(), side = up.clone().cross(n).normalize();
    // 홍채 테두리의 좌우·위아래 끝 (5–95%) 가운데를 눈 중심으로
    const xs = set.map((e) => e.p.clone().sub(c0).dot(side)), ys = set.map((e) => e.p.clone().sub(c0).dot(up));
    const [x0, x1, y0, y1] = [pct(xs, 0.03), pct(xs, 0.97), pct(ys, 0.03), pct(ys, 0.97)];
    // 표면 위 점: 중심 근처 홍채 점들의 깊이 평균
    const centre = c0.clone().addScaledVector(side, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    const s = { p: centre.addScaledVector(n, set.reduce((a, e) => a + e.p.clone().sub(c0).dot(n), 0) / set.length - centre.clone().sub(c0).dot(n)), n };

    const rx = cat.lid * (x1 - x0) / 2, ry = cat.lid * (y1 - y0) / 2;
    s.p.addScaledVector(up, cat.lidUp * ry);
    return { side, up, n: s.n, r: [rx, ry], surf: s.p };
  });
  // 눈 위 털색 (눈 위쪽 둘레 정점들의 텍스처 색 중앙값) → 선형 색
  const above = [];
  for (const e of eyes) world.forEach((p, i) => {
    const o = p.clone().sub(e.surf), a = o.dot(e.up), l = o.dot(e.side);
    if (a > e.r[1] * 1.35 && a < e.r[1] * 2.0 && Math.abs(l) < e.r[0] * 0.8 && Math.abs(o.dot(e.n)) < 0.02) above.push(i);
  });
  const cols = above.map((i) => texel(...UV.getElement(i, [])));
  const med = [0, 1, 2].map((k) => { const s = cols.map((c) => c[k]).sort((a, b) => a - b); return s[s.length >> 1] ?? 128; });
  const material = doc.createMaterial('eyelids').setBaseColorFactor([...med.map((c) => (c / 255) ** 2.2), 1]).setMetallicFactor(0).setRoughnessFactor(0.95).setDoubleSided(true);
  const crease = doc.createMaterial('Closed eyelid crease').setBaseColorFactor([0.03, 0.02, 0.015, 1]).setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true);
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);
  const ints = (arr) => doc.createAccessor().setType('VEC4').setArray(new Uint16Array(arr)).setBuffer(buffer);
  const mesh = doc.createMesh('Blink eyelids').setWeights([0, 0, 0, 0]).setExtras({ targetNames: ['Blink25', 'Blink50', 'Blink75', 'Blink100'] });
  /** 눈 좌표 (x, y: 반지름 비율) 자리의 피부 표면 깊이. 눈 앞 3cm 에서 -n 으로 쏜 광선이 처음 닿는 곳 */
  function skinDepth(e, x, y) {
    const o = e.surf.clone().addScaledVector(e.side, e.r[0] * x).addScaledVector(e.up, e.r[1] * y).addScaledVector(e.n, 0.03), t = rayHit(o, e.n.clone().negate());
    return t === Infinity ? null : 0.03 - t;
  }
  for (const e of eyes) {
    // 감은 눈꺼풀 = 눈 타원 위의 피부 표면을 1.2mm 띄워 덮은 면. 행 y 는 위(1)에서 아래(-1)로, 그 행의 가로 폭은 타원.
    // 피부 깊이는 41×41 격자에서 미리 재고, 광선이 빗나간 칸은 이웃 평균으로 메운 뒤 쌍선형 보간한다
    const rows = 14, colsN = 28, idx = [], joints = [], weights = [], G = 40;
    const depth = Array.from({ length: G + 1 }, (_, j) => Array.from({ length: G + 1 }, (_, i) => skinDepth(e, -1 + 2 * i / G, -1 + 2 * j / G)));
    for (let pass = 0; pass < G && depth.some((row) => row.includes(null)); pass++) {
      const prev = depth.map((row) => row.slice());
      for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) if (prev[j][i] === null) {
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => prev[j + b]?.[i + a]).filter((v) => v !== null && v !== undefined);
        if (near.length) depth[j][i] = near.reduce((x, y) => x + y, 0) / near.length;
      }
    }
    const lift = (x, y) => {
      const fx = (x + 1) / 2 * G, fy = (y + 1) / 2 * G, i = Math.min(G - 1, Math.floor(fx)), j = Math.min(G - 1, Math.floor(fy)), a = fx - i, b = fy - j;
      return (depth[j][i] * (1 - a) + depth[j][i + 1] * a) * (1 - b) + (depth[j + 1][i] * (1 - a) + depth[j + 1][i + 1] * a) * b;
    };
    const point = (x, y, off) => e.surf.clone().addScaledVector(e.side, e.r[0] * x).addScaledVector(e.up, e.r[1] * y).addScaledVector(e.n, (lift(x, y) ?? 0) + off);
    const shape = (k) => {
      const pos = [], normal = [];
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= colsN; c++) {
        const y = 1 - 2 * k * Math.max(0.003, r / rows), u = -1 + 2 * c / colsN, x = u * Math.sqrt(Math.max(0, 1 - y * y));
        const p = point(x, y, 0.0012), px = point(Math.min(1, x + 0.08), y, 0.0012).sub(point(Math.max(-1, x - 0.08), y, 0.0012)), py = point(x, Math.min(1, y + 0.08), 0.0012).sub(point(x, Math.max(-1, y - 0.08), 0.0012));
        const nn = px.cross(py); if (nn.dot(e.n) < 0) nn.negate();
        pos.push(...p.applyMatrix4(toMesh).toArray()); normal.push(...(nn.lengthSq() > 1e-14 ? nn.normalize() : e.n.clone()).applyMatrix3(toMeshN).normalize().toArray());
      }
      return { pos, normal };
    };
    // 뜬 눈: 다 올라간 눈꺼풀을 머리 속 3cm 뒤로 숨긴다 (모프는 이 자리에서 감은 모양까지의 차이)
    const open = shape(0), hide = e.n.clone().applyMatrix3(toMeshN).multiplyScalar(-0.03).toArray();
    open.pos = open.pos.map((v, i) => v + hide[i % 3]);
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= colsN; x++) {
      joints.push(headIndex, 0, 0, 0); weights.push(1, 0, 0, 0);
      if (y < rows && x < colsN) { const a = y * (colsN + 1) + x, b = a + colsN + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    const lid = doc.createPrimitive().setMaterial(material).setAttribute('POSITION', acc('VEC3', open.pos)).setAttribute('NORMAL', acc('VEC3', open.normal))
      .setAttribute('JOINTS_0', ints(joints)).setAttribute('WEIGHTS_0', acc('VEC4', weights))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer));
    for (const k of [0.25, 0.5, 0.75, 1]) {
      const s = shape(k);
      lid.addTarget(doc.createPrimitiveTarget(`Blink${k * 100}`).setAttribute('POSITION', acc('VEC3', s.pos.map((v, i) => v - open.pos[i]))).setAttribute('NORMAL', acc('VEC3', s.normal.map((v, i) => v - open.normal[i]))));
    }
    mesh.addPrimitive(lid);
    // 다 감은 눈의 어두운 선. 뜬 눈에서는 머리 속 깊이 숨어 있다가 Blink100 에서만 앞으로 나온다
    const line = [], closed = [], li = [], lj = [], lw = [];
    for (let i = 0; i <= 28; i++) {
      const u = -0.94 + 1.88 * i / 28;
      for (const side of [-1, 1]) {
        const y = -0.12 * (1 - u * u) + side * 0.045, p = point(u * Math.sqrt(1 - y * y), y, 0.0018);
        closed.push(...p.clone().applyMatrix4(toMesh).toArray()); line.push(...p.addScaledVector(e.n, -0.07).applyMatrix4(toMesh).toArray());
        lj.push(headIndex, 0, 0, 0); lw.push(1, 0, 0, 0);
      }
      if (i < 28) { const a = i * 2; li.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const nrm = e.n.clone().applyMatrix3(toMeshN).normalize().toArray();
    const creaseP = doc.createPrimitive().setMaterial(crease).setAttribute('POSITION', acc('VEC3', line)).setAttribute('NORMAL', acc('VEC3', line.map((_, i) => nrm[i % 3])))
      .setAttribute('JOINTS_0', ints(lj)).setAttribute('WEIGHTS_0', acc('VEC4', lw))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(li)).setBuffer(buffer));
    for (const k of [0.25, 0.5, 0.75, 1]) creaseP.addTarget(doc.createPrimitiveTarget(`Blink${k * 100}`).setAttribute('POSITION', acc('VEC3', line.map((v, i) => (k === 1 ? closed[i] - v : 0)))));
    mesh.addPrimitive(creaseP);
  }
  const body = rig.skinNode, node = doc.createNode('CatEyelids').setMesh(mesh).setSkin(rig.skin).setWeights([0, 0, 0, 0])
    .setTranslation(body.getTranslation()).setRotation(body.getRotation()).setScale(body.getScale());
  (body.getParentNode() ?? root.getDefaultScene() ?? root.listScenes()[0]).addChild(node);
  return { node, material, eyes: eyes.map((e) => ({ at: e.surf.toArray().map((v) => +v.toFixed(3)), r: e.r.map((v) => +v.toFixed(4)) })), lidColor: med };
}
const FACE_OF = new Map();

/** 사슬 위 비율 f 지점의 원본 월드 회전 차이 (사슬 관절 사이를 slerp) */
function deltaAt(list, f) {
  if (f <= list[0].f) return list[0].d.clone();
  for (let i = 1; i < list.length; i++) if (f <= list[i].f) {
    const k = (f - list[i - 1].f) / ((list[i].f - list[i - 1].f) || 1);
    return list[i - 1].d.clone().slerp(list[i].d, k);
  }
  return list[list.length - 1].d.clone();
}

// ───────── 원본 고등어 ─────────
const srcDoc = await io.read(SOURCE), src = new Rig(srcDoc);
src.reset(); src.update();
const srcBind = new Map(src.joints.map((j) => [j.name, j.getWorldQuaternion(new THREE.Quaternion())]));
const legHeight = (rig, upper) => (rig.world(upper.front).y + rig.world(upper.rear).y) / 2;
const SRC_CENTER = src.world('hips').add(src.world('chest')).multiplyScalar(0.5);
const SRC_LEG = legHeight(src, { front: 'frontUpr.L', rear: 'rearUpr.L' });
const SRC_FACE = faceYaw(src, 'CatHead');
// 원본 쪽 사슬. 몸통은 엉덩이 z → 가슴 z 비율, 나머지는 누적 길이 비율
const zFrac = (rig, z) => { const h = rig.world('hips').z, c = rig.world('chest').z; return Math.max(0, Math.min(1, (z - h) / (c - h))); };
src.reset(); src.update();
const SRC_CHAINS = {
  trunk: [...new Set([...chain(src, 'purebind_armature', 'chest'), ...chain(src, 'purebind_armature', 'hips')])].map((j) => ({ j, f: zFrac(src, j.getWorldPosition(new THREE.Vector3()).z) })).sort((a, b) => a.f - b.f),
  neck: ((js) => js.map((j, i, a) => ({ j, f: fractions(a)[i] })))(chain(src, 'chest', 'CatHead')),
  tail: ((js) => js.map((j, i, a) => ({ j, f: fractions(a)[i] })))(chain(src, 'hips', 'tail_07')),
};
for (const s of ['L', 'R']) {
  SRC_CHAINS['front' + s] = ((js) => js.map((j, i, a) => ({ j, f: fractions(a)[i] })))(chain(src, 'chest', 'frontToe.' + s));
  SRC_CHAINS['rear' + s] = ((js) => js.map((j, i, a) => ({ j, f: fractions(a)[i] })))(chain(src, 'hips', 'rearFoot.' + s));
}
const srcClips = srcDoc.getRoot().listAnimations().filter((a) => a.getName() !== 'blink');
const SRC_LEGS = legsOf(src);
const report = {};
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CATS)) {
  const cat = CATS[name];
  if (!cat) throw new Error(`Unknown cat: ${name}`);
  const doc = await io.read(`docs/park-cats/basic-rigs-v1/${cat.file}`), root = doc.getRoot(), buffer = root.listBuffers()[0];
  const rig = new Rig(doc), nodeOf = new Map([...rig.objects].map(([node, o]) => [o, node]));
  rig.reset(); rig.update();
  const bind = new Map(rig.joints.map((j) => [j.name, j.getWorldQuaternion(new THREE.Quaternion())]));
  const BIND_CENTER = rig.world('hips').add(rig.world('chest')).multiplyScalar(0.5);
  const SCALE = legHeight(rig, { front: 'frontUpr.L', rear: 'rearUpr.L' }) / SRC_LEG;
  const FACE = faceYaw(rig, 'head'), TURN = SRC_FACE - FACE;
  FACE_OF.set(rig, FACE);
  rig.reset(); rig.update();
  // 대상 관절 → 어느 원본 사슬의 어느 비율에서 회전을 가져올지. 목은 얼굴 보정 몫(w)도 함께
  const plan = new Map();
  const tailTip = deepest(rig, 'tail', 'hips');
  for (const j of [...chain(rig, 'purebind_armature', 'chest'), ...chain(rig, 'purebind_armature', 'hips')])
    plan.set(j, { list: 'trunk', f: zFrac(rig, j.getWorldPosition(new THREE.Vector3()).z) });
  const along = (list, js, skipFirst = false) => { const f = fractions(js); js.forEach((j, i) => { if (!(skipFirst && i === 0)) plan.set(j, { list, f: i < js.length - 1 ? (f[i] + f[i + 1]) / 2 : 1 }); }); };
  const neck = chain(rig, 'chest', 'head'), neckF = fractions(neck);
  neck.forEach((j, i) => plan.set(j, { list: 'neck', f: neckF[i], w: neck.length === 1 ? 1 : 0.35 + 0.65 * neckF[i] }));
  along('tail', chain(rig, 'hips', tailTip));
  for (const s of ['L', 'R']) { along('front' + s, chain(rig, 'chest', 'frontToe.' + s)); along('rear' + s, chain(rig, 'hips', 'rearToe.' + s)); }
  // 원본 사슬 비율도 같은 방식(뼈 가운데)으로 쓴다
  const srcLists = Object.fromEntries(Object.entries(SRC_CHAINS).map(([k, list]) => [k, list.map((e, i) => ({ ...e, f: k === 'trunk' || k === 'neck' || i === list.length - 1 ? e.f : (e.f + list[i + 1].f) / 2 }))]));
  const order = []; rig.byName.get('purebind_armature').traverse((o) => { if (plan.has(o)) order.push(o); });
  const LEGS = legsOf(rig), NECK = chain(rig, 'chest', 'head')[0].name;
  const FRONT_TOP = ['L', 'R'].map((sd) => chain(rig, 'chest', `frontFoot.${sd}`)[0].name);
  // 엉덩이와 가슴의 공통 조상 아래, 가슴까지 이어진 등뼈 (가슴 제외). 여기를 나눠 굽히면 엉덩이·뒷다리는 그대로 두고 가슴만 낮아진다
  const SPINE = (() => { const up = new Set(); for (let o = rig.byName.get('hips'); o; o = o.parent) up.add(o); let a = rig.byName.get('chest'); while (!up.has(a)) a = a.parent; return chain(rig, a.name, 'chest').slice(0, -1).map((j) => j.name); })();
  const ground = (lowSrc) => { rig.update(); rig.moveRoot(new THREE.Vector3(0, (lowSrc < CONTACT ? 0 : lowSrc * SCALE) - rig.skinMin(), 0)); };

  /** 원본 클립 t 초 자세를 대상 리그에 옮긴다 */
  function retarget(clip, t) {
    src.pose(clip, t);
    const lists = Object.fromEntries(Object.entries(srcLists).map(([k, list]) => [k, list.map((e) => ({ f: e.f, d: e.j.getWorldQuaternion(new THREE.Quaternion()).multiply(srcBind.get(e.j.name).clone().invert()) }))]));
    rig.reset(); rig.update();
    for (const j of order) {
      const p = plan.get(j), d = deltaAt(lists[p.list], p.f);
      if (p.w) d.multiply(new THREE.Quaternion().setFromAxisAngle(UP, TURN * p.w));
      const world = d.multiply(bind.get(j.name));
      j.quaternion.copy(j.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
      j.updateMatrixWorld(true);
    }
    rig.update();
    const centre = src.world('hips').add(src.world('chest')).multiplyScalar(0.5).sub(SRC_CENTER).multiplyScalar(SCALE).add(BIND_CENTER);
    rig.moveRoot(centre.sub(rig.world('hips').add(rig.world('chest')).multiplyScalar(0.5)));
    const lowSrc = src.skinMin();
    ground(lowSrc);
    // 원본이 디딘 발은 새 고양이도 바닥에: 발 높이 차이만큼 발 관절을 위아래로 옮기는 다리 IK.
    // 앞다리가 다 펴져도 못 닿으면(앉기에서 앞다리가 짧은 고양이) 등뼈를 앞으로 굽혀 가슴만 낮추고(엉덩이는 바닥에 그대로), 목·앞다리는 같은 만큼 되돌려 얼굴 방향과 곧게 선 앞다리를 지킨다
    const planted = SRC_LEGS.map((l) => l.low() - lowSrc < PLANT ? (l.low() - lowSrc) * SCALE : null);
    const gapOf = (i) => LEGS[i].low() - rig.skinMin() - planted[i];
    for (let pass = 0; pass < 8; pass++) {
      LEGS.forEach((leg, i) => {
        if (planted[i] === null || Math.abs(gapOf(i)) < 0.002) return;
        rig.solve(leg.chain, leg.foot, rig.world(leg.foot).add(new THREE.Vector3(0, -gapOf(i), 0)));
      });
      ground(lowSrc);
      const front = [0, 1].filter((i) => planted[i] !== null);
      const gap = Math.max(0, ...front.map(gapOf));
      if (pass === 7 || gap < 0.004) break;
      const pivot = rig.world(SPINE[0]);
      const paw = front.map((i) => rig.world(LEGS[i].foot)).reduce((a, b) => a.add(b)).multiplyScalar(1 / front.length);
      const fwd = paw.clone().sub(pivot).setY(0), d = fwd.length();
      if (d < 0.05) break;
      fwd.normalize();
      const axis = new THREE.Vector3().crossVectors(UP, fwd).normalize(), angle = Math.atan2(gap, d);
      for (const j of SPINE) rig.turnWorld(j, axis, angle / SPINE.length);
      for (const j of [NECK, ...FRONT_TOP]) rig.turnWorld(j, axis, -angle);
      ground(lowSrc);
    }
    return lowSrc;
  }

  for (const a of root.listAnimations().slice()) a.dispose();
  const acc = (type, data) => doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
  const clipReport = {};
  for (const clip of srcClips) {
    const times = [...new Set(clip.listSamplers().flatMap((s) => [...s.getInput().getArray()]))].sort((a, b) => a - b);
    const tracks = new Map(rig.joints.map((j) => [j, { p: [], q: [] }]));
    let minY = Infinity, airborne = 0;
    for (const t of times) {
      if (retarget(clip, t) >= CONTACT) airborne++;
      minY = Math.min(minY, rig.skinMin());
      for (const j of rig.joints) {
        const tr = tracks.get(j), q = j.quaternion.toArray();
        if (tr.q.length && q.reduce((s, v, k) => s + v * tr.q[tr.q.length - 4 + k], 0) < 0) q.forEach((v, k) => (q[k] = -v));
        tr.p.push(...j.position.toArray()); tr.q.push(...q);
      }
    }
    const out = doc.createAnimation(clip.getName()), input = acc('SCALAR', times);
    for (const [j, tr] of tracks) {
      const r = j.userData.rest;
      const moved = (vals, rest, eps) => vals.some((v, i) => Math.abs(v - rest[i % rest.length]) > eps);
      for (const [pathName, type, vals, rest] of [['rotation', 'VEC4', tr.q, r.q.toArray()], ['translation', 'VEC3', tr.p, r.p.toArray()]]) {
        if (!moved(vals, rest, 1e-5) && j.name !== 'root') continue;
        const sampler = doc.createAnimationSampler().setInput(input).setOutput(acc(type, vals)).setInterpolation('LINEAR');
        out.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodeOf.get(j)).setTargetPath(pathName).setSampler(sampler));
      }
    }
    clipReport[clip.getName()] = { frames: times.length, seconds: +times[times.length - 1].toFixed(3), minY: +minY.toFixed(4), airborne };
  }

  // ───────── 눈꺼풀 ─────────
  const lids = await addEyelids(doc, rig, cat);
  for (const clip of [...srcClips, srcDoc.getRoot().listAnimations().find((a) => a.getName() === 'blink')]) {
    const ch = clip.listChannels().find((c) => c.getTargetPath() === 'weights' && c.getTargetNode().getName() === 'CatEyelids');
    if (!ch) continue;
    const s = ch.getSampler(), out = root.listAnimations().find((a) => a.getName() === clip.getName()) ?? doc.createAnimation(clip.getName());
    const sampler = doc.createAnimationSampler().setInput(acc('SCALAR', s.getInput().getArray())).setOutput(acc('SCALAR', s.getOutput().getArray())).setInterpolation(s.getInterpolation());
    out.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(lids.node).setTargetPath('weights').setSampler(sampler));
  }

  // ───────── 이름 · 재질 · 압축 ─────────
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const wrap = doc.createNode(cat.wrap);
  for (const child of scene.listChildren().slice()) { scene.removeChild(child); wrap.addChild(child); }
  scene.addChild(wrap);
  // 쓰다듬는 손·음식 입 기준점은 CatHead 를 찾는다
  root.listNodes().find((n) => n.getName() === 'head').setName('CatHead');
  for (const m of root.listMaterials()) m.setName(cat.fur).setMetallicFactor(0).setRoughnessFactor(Math.max(0.9, m.getRoughnessFactor()));
  lids.material.setName(cat.fur + ' eyelids');
  root.getAsset().extras = { license: 'One Park asset (Meshy model and rig; clips retargeted from cat-mackerel-tabby.glb by scripts/build-cute-cat-game-assets.mjs)', animations: [...srcClips.map((c) => c.getName()), 'blink'] };
  await doc.transform(resample({ tolerance: 1e-4 }), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 90, slots: /baseColorTexture/ }), quantize({ pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 14, quantizeWeight: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const file = `${OUT_DIR}/${cat.out}.glb`;
  await io.write(file, doc);
  report[name] = { file, bytes: fs.statSync(file).size, faceYawDeg: +(FACE * 180 / Math.PI).toFixed(2), sourceFaceYawDeg: +(SRC_FACE * 180 / Math.PI).toFixed(2), scale: +SCALE.toFixed(3), eyes: lids.eyes, lidColor: lids.lidColor, clips: clipReport };
  console.log(JSON.stringify(report[name]));
}
