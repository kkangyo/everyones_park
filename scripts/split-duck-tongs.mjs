// Meshy 눈오리 집게(assets/sprites/Meshy_Duck_Maker_Split.glb, 약 21MB · 삼각형 72만)를 벌렸다 오므릴 수 있는 게임용 GLB 로 바꾼다.
// 원본은 앞(오리 틀)·뒤(손잡이) 두 덩어리라 팔을 따로 움직일 수 없다. 가위처럼 핀에서 X 자로 교차하는 두 팔로 다시 나눈다:
//   팔 L = 핀 앞쪽(오리 틀 쪽, -x)의 +z 반 + 핀 뒤쪽(손잡이 쪽)의 -z 반, 팔 R = 나머지.
//   핀 둘레(HINGE.zone 안)는 두 팔이 위아래로 겹쳐 있어 높이(HINGE.layerY)로 나눈다 (위가 L).
// 나온 GLB: 노드 jawL · jawR 이 핀 자리에 있고 (메시는 그 아래 자식 노드, 핀이 원점이 되게 옮겨 둔다) → jawL · jawR 을 y 축으로 돌리면 벌어진다 (L +, R -).
// 메시를 자식 노드에 두는 것은 압축(양자화)이 메시 노드의 위치·배율을 바꾸기 때문이다.
// 원본 좌표 그대로 오리 틀이 -x, 위가 +y. 게임(apps/client/src/sd/main.js buildTongs)이 오리 틀이 앞(+z)을 보게 돌린다.
// 삼각형은 팔마다 약 TRIANGLES 개로 줄이고, 법선을 새로 만들고(원본에 없음), 텍스처는 512 WebP, meshopt 압축.
// node scripts/split-duck-tongs.mjs [입력.glb] [출력.glb]
// 필요한 패키지는 저장소 의존성에 없다 (optimize-food-truck.mjs 와 같다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, weld, simplify, prune, normals, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const [IN = "assets/sprites/Meshy_Duck_Maker_Split.glb", OUT = "assets/models/snow-duck-tongs.glb"] = process.argv.slice(2);
// 핀 자리(m, 원본 좌표)는 두 팔이 교차해 z 폭이 가장 좁은 곳을 찾는다 (search 범위 안). zone = 높이로 나누는 핀 둘레 반경
const HINGE = { search: [-0.005, 0.015], zone: 0.005, layerY: 0.0118 };
const TRIANGLES = 9000;
const TEXTURE = { size: 512, quality: 85 };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(IN), root = doc.getRoot(), buffer = root.listBuffers()[0];
await doc.transform(weld());

// 1. 핀 찾기: x 1mm 칸마다 z 폭
const bins = new Map(), v = [];
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute("POSITION");
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v); if (v[0] < HINGE.search[0] || v[0] > HINGE.search[1]) continue;
    const b = Math.round(v[0] * 1000), e = bins.get(b) ?? { min: Infinity, max: -Infinity };
    e.min = Math.min(e.min, v[2]); e.max = Math.max(e.max, v[2]); bins.set(b, e);
  }
}
const [hingeBin, hingeZ] = [...bins].reduce((best, [b, e]) => (e.max - e.min < best[2] ? [b, (e.max + e.min) / 2, e.max - e.min] : best), [0, 0, Infinity]);
const hinge = [hingeBin / 1000, 0, hingeZ];

// 2. 삼각형을 두 팔로 나누고, 핀이 원점이 되게 옮긴다
const isL = (c) => {
  const dx = c[0] - hinge[0], dz = c[2] - hinge[2];
  if (Math.abs(dx) < HINGE.zone && Math.abs(dz) < HINGE.zone) return c[1] > HINGE.layerY;
  return Math.sign(dz) * Math.sign(-dx) > 0;
};
const jaws = { L: doc.createMesh("jawL"), R: doc.createMesh("jawR") }, count = { L: 0, R: 0 };
for (const mesh of root.listMeshes()) {
  if (mesh === jaws.L || mesh === jaws.R) continue;
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute("POSITION"), idx = p.getIndices().getArray(), out = { L: [], R: [] }, a = [], b = [], c = [];
    for (let t = 0; t < idx.length; t += 3) {
      pos.getElement(idx[t], a); pos.getElement(idx[t + 1], b); pos.getElement(idx[t + 2], c);
      out[isL([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]) ? "L" : "R"].push(idx[t], idx[t + 1], idx[t + 2]);
    }
    for (const k of ["L", "R"]) {
      const q = p.clone(); q.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(out[k])).setBuffer(buffer));
      jaws[k].addPrimitive(q); count[k] += out[k].length / 3;
    }
  }
}
// 위치는 두 팔이 함께 쓰므로 한 번만 옮긴다
const moved = new Set();
for (const mesh of [jaws.L, jaws.R]) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute("POSITION"); if (moved.has(pos)) continue; moved.add(pos);
  for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); pos.setElement(i, [v[0] - hinge[0], v[1] - hinge[1], v[2] - hinge[2]]); }
}
const scene = root.listScenes()[0];
for (const n of root.listNodes()) n.dispose();
const top = doc.createNode("duckTongs");
for (const k of ["L", "R"]) top.addChild(doc.createNode(`jaw${k}`).setTranslation(hinge).addChild(doc.createNode(`jaw${k}Mesh`).setMesh(jaws[k])));
scene.addChild(top);
await doc.transform(prune());

// 3. 줄이기 · 법선 · 텍스처 · 압축. 팔마다 따로 줄이려고 위치를 팔마다 따로 갖게 한다 (dedup 은 압축 뒤에)
for (const mesh of [jaws.L, jaws.R]) for (const p of mesh.listPrimitives()) for (const s of p.listSemantics()) p.setAttribute(s, p.getAttribute(s).clone());
await doc.transform(prune({ keepAttributes: false }), weld());
const tris = (mesh) => mesh.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0);
const ratio = Math.min(1, TRIANGLES / Math.max(tris(jaws.L), tris(jaws.R)));
await doc.transform(
  simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }),
  normals({ overwrite: true }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.size, TEXTURE.size], quality: TEXTURE.quality, effort: 80 }),
  dedup(), prune(),
  meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
);
await io.write(OUT, doc);
console.log(JSON.stringify({ input: IN, output: OUT, bytes: { before: fs.statSync(IN).size, after: fs.statSync(OUT).size }, hinge: hinge.map((x) => +(x * 1000).toFixed(1)), split: count, triangles: { L: tris(jaws.L), R: tris(jaws.R) } }, null, 2));
