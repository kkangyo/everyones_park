// 동물 쉼터를 얼마나 줄일 수 있는지: 집 모델(일반 GLB)의 실제 삼각형을 배율 k 로 줄여 놓고,
// 게임이 쓰는 길(데크 → 문턱 → 준비 자리, apps/client/src/sd/pet-houses.js)을 따라 걷는 자세 상자와 수면 자세 상자가 부딪히지 않는 가장 작은 k 를 찾는다.
// 상자는 측정한 동물 자세(output/.../animal-envelopes.json: 고등어 1.1 · 시바 1.25 · 리트리버 1.25)의 AABB, 발 닿는 5.5cm 는 봐준다 (scripts/check-winter-pet-house-access.mjs 와 같은 방식).
// 데크로 뛰어오르는 구간과 안에서 몸을 돌리는 짧은 순간은 검사하지 않는다.
// 결과는 assets/models/pet-house-winter-fit.json → scripts/add-pet-houses.ts 가 읽는다.
//   ASSET_TOOL_ROOT=/tmp/onepark-model-tools node scripts/fit-pet-house-scale.mjs
import fs from 'node:fs';
import { loadTools, collisionMesh } from './lib/pet-house-tools.mjs';

const { io, THREE: T } = await loadTools();
const catalog = JSON.parse(fs.readFileSync('assets/models/pet-house-winter-catalog.json', 'utf8'));
const envelopes = JSON.parse(fs.readFileSync('output/meshy-pet-houses-winter-models-v1/animal-envelopes.json', 'utf8')).profiles;
const FOOT = 0.055, PAD = 0.008, STEPS = [0.5, 0.52, 0.54, 0.56, 0.58, 0.6, 0.62, 0.64, 0.66, 0.68, 0.7, 0.72, 0.74, 0.76, 0.78, 0.8, 0.82, 0.84, 0.86, 0.88, 0.9, 0.92, 0.94, 0.96, 0.98, 1];

function spatial(tris) {
  const cell = 0.15, bins = new Map();
  tris.forEach((tri, i) => {
    const b = new T.Box3().setFromPoints([tri.a, tri.b, tri.c]);
    for (let x = Math.floor(b.min.x / cell); x <= Math.floor(b.max.x / cell); x++) for (let y = Math.floor(b.min.y / cell); y <= Math.floor(b.max.y / cell); y++) for (let z = Math.floor(b.min.z / cell); z <= Math.floor(b.max.z / cell); z++) {
      const k = `${x},${y},${z}`; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(i);
    }
  });
  return (box) => {
    for (let x = Math.floor(box.min.x / cell); x <= Math.floor(box.max.x / cell); x++) for (let y = Math.floor(box.min.y / cell); y <= Math.floor(box.max.y / cell); y++) for (let z = Math.floor(box.min.z / cell); z <= Math.floor(box.max.z / cell); z++)
      for (const i of bins.get(`${x},${y},${z}`) ?? []) if (box.intersectsTriangle(tris[i])) return true;
    return false;
  };
}
/** 자세 AABB(동물 원점 기준)를 yaw 만큼 돌려 at 에 둔 상자 */
function poseBox(pose, at, yaw, floorY) {
  const c = Math.cos(yaw), s = Math.sin(yaw), xs = [], zs = [];
  for (const x of [pose.min[0], pose.max[0]]) for (const z of [pose.min[2], pose.max[2]]) { xs.push(at[0] + x * c + z * s); zs.push(at[2] - x * s + z * c); }
  return new T.Box3(new T.Vector3(Math.min(...xs) - PAD, floorY + FOOT, Math.min(...zs) - PAD), new T.Vector3(Math.max(...xs) + PAD, floorY + pose.max[1] + 0.02, Math.max(...zs) + PAD));
}

const out = {};
for (const house of catalog.models) {
  const mesh = collisionMesh(await io.read('assets' + house.asset), T), p = mesh.geometry.attributes.position.array, base = [];
  for (let i = 0; i < p.length; i += 9) base.push([p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5], p[i + 6], p[i + 7], p[i + 8]]);
  const room = house.rooms.find((r) => r.id === 'main');
  out[house.id] = {};
  for (const profile of room.profiles) {
    const env = envelopes.find((e) => e.id === profile.id), walk = env.poses.walk, sleep = env.poses.sleep ?? env.poses.curl;
    let best = null;
    for (const k of STEPS) {
      const tris = base.map((q) => new T.Triangle(new T.Vector3(q[0] * k, q[1] * k, q[2] * k), new T.Vector3(q[3] * k, q[4] * k, q[5] * k), new T.Vector3(q[6] * k, q[7] * k, q[8] * k)));
      const hit = spatial(tris), a = room.anchors, floor = room.floorY * k;
      const at = profile.sleepAnchor.map((n, i) => n * k + profile.sleepRootOffset[i]);
      // 데크 → 문턱 → (준비 자리): 게임과 같은 순서의 직선 구간, 동물은 구간 방향을 본다. 준비 자리에서 몸을 돌려 수면 자리에 눕는다 (수면 상자로 검사)
      const pts = [a.deck, a.entry, a.staging].filter(Boolean).map((q) => q.map((n) => n * k));
      let ok = true;
      for (let i = 0; i < pts.length - 1 && ok; i++) {
        const [p0, p1] = [pts[i], pts[i + 1]], yaw = Math.atan2(p1[0] - p0[0], p1[2] - p0[2]);
        for (let t = 0; t <= 1 && ok; t += 1 / 12) if (hit(poseBox(walk, [p0[0] + (p1[0] - p0[0]) * t, 0, p0[2] + (p1[2] - p0[2]) * t], yaw, floor))) ok = false;
      }
      if (ok && hit(poseBox(sleep, at, profile.sleepYaw, floor))) ok = false;
      if (ok) { best = k; break; }
    }
    out[house.id][profile.id] = best;
    console.log(house.id.padEnd(18), profile.id.padEnd(10), best === null ? '원래 크기에서도 부딪힘' : `×${best}`);
  }
}
fs.writeFileSync('assets/models/pet-house-winter-fit.json', JSON.stringify({ method: 'scripts/fit-pet-house-scale.mjs: 줄인 집 삼각형 vs 걷기(데크→문턱→준비 자리)·수면 자세 AABB, 발 5.5cm 허용', minScale: out }, null, 2) + '\n');
