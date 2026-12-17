// 공원 가운데 큰 크리스마스 트리 부품(assets/christmas-tree/Meshy_*.glb, 트리 본체 약 280MB · 나머지 45~63MB)을 게임용 GLB(assets/models/xmas-<부품>.glb)로 줄인다.
// 조립(어디에 몇 개, 크기·방향)은 apps/client/park3d/christmas-tree.js 가 한다. 볼·리본은 InstancedMesh 로 수십 개씩 복제하므로 삼각형을 적게,
// 트리 본체는 가까이서 올려다보는 큰 모델이라 많이 남긴다. 텍스처는 손실 WebP, meshopt 압축.
// node scripts/optimize-christmas-tree.mjs
// 필요한 패키지는 저장소 의존성에 없다 (optimize-snowmen.mjs 와 같다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, weld, simplify, prune, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const SRC = "assets/christmas-tree", OUT = "assets/models";
// triangles: 남길 삼각형 수 · error: 허용 오차(모델 크기 대비) · color/data: 색 텍스처 / 노멀·거칠기 텍스처 크기
const PARTS = {
  tree: { file: "Meshy_Pine_Christmas_Tree.glb", triangles: 160000, error: 0.01, color: 2048, data: 1024 },
  // 안쪽을 빽빽하게 채우는 겹 (같은 나무를 돌려 겹친다. 가려지는 곳이라 가볍게). 바늘 덩어리가 서로 떨어져 있어 보통 단순화로는 17만 개 밑으로 안 줄어 sloppy 로 줄인다
  "tree-fill": { file: "Meshy_Pine_Christmas_Tree.glb", triangles: 45000, error: 0.02, color: 1024, data: 512, sloppy: true },
  star: { file: "Meshy_Christmas_Tree_Topper_Star.glb", triangles: 6000, error: 0.004, color: 1024, data: 512 },
  // 리본은 가까이서 벨벳 결이 보이게 텍스처를 크게
  bow: { file: "Meshy_Red_Velvet_Christmas_Ribbon.glb", triangles: 4000, error: 0.004, color: 2048, data: 1024 },
  // 트리 옆 선물 상자 더미. 가까이 걸어가 보는 소품이라 리본·포장지 무늬가 보이게 (UV 이음매가 많아 오차를 올려도 10만 개 밑으로 잘 안 줄어든다)
  gift: { file: "Meshy_Festive_Gift_Tower.glb", triangles: 100000, error: 0.004, color: 2048, data: 1024 },
  "ball-red-gloss": { file: "Meshy_Red_Glossy_Ornament_Ball.glb", triangles: 900, error: 0.006, color: 512, data: 256 },
  "ball-red-matte": { file: "Meshy_Red_Matte_Ornament_Ball.glb", triangles: 900, error: 0.006, color: 512, data: 256 },
  "ball-gold-gloss": { file: "Meshy_Gold_Glossy_Ornament_Ball.glb", triangles: 900, error: 0.006, color: 512, data: 256 },
  "ball-gold-matte": { file: "Meshy_Gold_Matte_Ornament_Ball.glb", triangles: 900, error: 0.006, color: 512, data: 256 },
};
const QUALITY = 84;

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const tris = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), 0);
const only = process.argv.slice(2), report = [];


for (const [name, part] of Object.entries(PARTS)) {
  if (only.length && !only.includes(name)) continue;
  const input = `${SRC}/${part.file}`, output = `${OUT}/xmas-${name}.glb`, doc = await io.read(input), before = tris(doc);
  const ratio = Math.min(1, part.triangles / before);
  await doc.transform(dedup(), weld(), ...(ratio < 1 && !part.sloppy ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: part.error })] : []), prune());
  if (part.sloppy) for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const indices = p.getIndices(), position = p.getAttribute("POSITION");
    const [kept] = MeshoptSimplifier.simplifySloppy(new Uint32Array(indices.getArray()), new Float32Array(position.getArray()), 3, null, Math.floor(indices.getCount() * ratio / 3) * 3, part.error);
    indices.setArray(kept);
  }
  if (part.sloppy) await doc.transform(prune(), weld());
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [part.color, part.color], quality: QUALITY, effort: 80, slots: /baseColorTexture/ }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [part.data, part.data], quality: QUALITY, effort: 80, slots: /normalTexture|metallicRoughnessTexture/ }),
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  await io.write(output, doc);
  report.push({ name, kb: [Math.round(fs.statSync(input).size / 1024), Math.round(fs.statSync(output).size / 1024)], triangles: [before, tris(await io.read(output))] });
  console.log(JSON.stringify(report.at(-1)));
}
