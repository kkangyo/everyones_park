// 3D 간식 GLB 의 메시 데이터를 meshopt 로 무손실 압축한다 (EXT_meshopt_compression).
// 게임이 먹은 만큼 정점 좌표로 삼각형을 잘라내므로 좌표 정수화(quantize)·정점 순서 바꾸기·삼각형 줄이기는 하지 않는다:
// 압축을 풀면 정점·법선·UV 가 원본과 비트 단위로 같고, 삼각형도 같은 순서·같은 감는 방향이다 (meshopt 인덱스 압축은
// 삼각형 안에서 시작 꼭짓점만 돌릴 수 있다: a,b,c → b,c,a). 쓰기 전에 다시 풀어 그것을 확인한다.
// Meshy 가 남긴 쓰지 않는 face_material(삼각형마다 -1) 메타데이터도 지운다.
// Caddy 는 GLB(application/octet-stream)를 압축해 보내지 않으므로 파일 크기가 그대로 내려받는 양이다.
// node scripts/optimize-food-glbs.mjs [모델 이름 ...]   (기본: 아래 FOODS 전부, assets/models/<이름>.glb 를 덮어쓴다)
// 필요한 패키지는 저장소 의존성에 없다:
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import fs from "node:fs";

const FOODS = [
  "bungeoppang-red", "bungeoppang-cream", "eomuk", "hotteok-honey", "hotteok-seed",
  "yuja-tea", "sikhye", "eomuk-soup", "hot-choco", "drink-garnishes",
  "tteokbokki-tray", "tteokbokki-piece", "sundae-tray", "sundae-piece",
  "peanut-bread-bag", "peanut-bread", "peanut-bread-half",
];
const names = process.argv.slice(2).length ? process.argv.slice(2) : FOODS;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

// 메시마다 이름 · 속성 · 인덱스 · extras 를 비교할 수 있는 형태로 꺼낸다
// 인덱스는 삼각형마다 가장 작은 번호가 앞에 오게 돌려(감는 방향은 그대로) 값만 비교한다
const bytesOf = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const triangles = (index) => {
  const out = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]], r = t.indexOf(Math.min(...t));
    for (let k = 0; k < 3; k++) out[i + k] = t[(r + k) % 3];
  }
  return out;
};
const snapshot = (doc) => doc.getRoot().listMeshes().map((mesh) => ({
  name: mesh.getName(),
  extras: JSON.stringify(mesh.getExtras()),
  prims: mesh.listPrimitives().map((p) => ({
    index: p.getIndices() ? bytesOf(triangles(p.getIndices().getArray())) : null,
    attrs: Object.fromEntries(p.listSemantics().map((s) => [s, bytesOf(p.getAttribute(s).getArray())])),
  })),
}));
const same = (a, b) => a.length === b.length && a.every((m, i) => m.name === b[i].name && m.extras === b[i].extras
  && m.prims.length === b[i].prims.length && m.prims.every((p, j) => {
    const q = b[i].prims[j];
    return (p.index === null ? q.index === null : q.index !== null && p.index.equals(q.index))
      && Object.keys(p.attrs).length === Object.keys(q.attrs).length
      && Object.entries(p.attrs).every(([s, v]) => q.attrs[s]?.equals(v));
  }));

const report = [];
for (const name of names) {
  const file = `assets/models/${name}.glb`, before = fs.statSync(file).size;
  const doc = await io.read(file);
  for (const mesh of doc.getRoot().listMeshes()) {
    const extras = { ...mesh.getExtras() };
    if ("face_material" in extras) { delete extras.face_material; mesh.setExtras(extras); }
  }
  const expected = snapshot(doc);
  // "quantize" 방식은 이미 정수화된 데이터를 가정하고 필터 없이 그대로 압축한다 → float 좌표를 바꾸지 않는다
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const bytes = await io.writeBinary(doc);
  if (!same(expected, snapshot(await io.readBinary(bytes)))) throw Error(`${name}: 압축을 풀면 원본과 다름`);
  fs.writeFileSync(file, bytes);
  report.push({ name, before, after: bytes.length });
}
console.log(JSON.stringify(report.map((r) => ({ ...r, ratio: +(r.after / r.before).toFixed(2) }))));
console.log(JSON.stringify({ before: report.reduce((n, r) => n + r.before, 0), after: report.reduce((n, r) => n + r.after, 0) }));
