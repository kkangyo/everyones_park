// Meshy 가게 모델(음료 트럭 원본 약 85MB, 포장마차 약 36MB)을 게임용 GLB 로 줄인다.
// 공원 카메라(약 13m 거리)에서 가게는 화면에 수백 px 로만 보이므로: 삼각형 많아야 약 5만 개, 텍스처 1024(색) · 512(노멀·거칠기) 손실 WebP, meshopt 압축.
// node scripts/optimize-food-truck.mjs [입력.glb] [출력.glb]
// 필요한 패키지는 저장소 의존성에 없다. 따로 설치해서 쓴다:
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, weld, simplify, prune, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const [IN = "assets/models/Meshy_winter_Food_Truck_tea.glb", OUT = "assets/models/winter-food-truck-tea-optimized.glb"] = process.argv.slice(2);
// 남길 삼각형 수와 허용 오차(모델 크기 대비). 오차를 넘게 깎아야 하면 덜 줄인다. 이미 적으면 깎지 않는다
const SIMPLIFY = { triangles: 52000, error: 0.003 };
const TEXTURE = { color: 1024, data: 512, quality: 85 };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const stats = (doc) => {
  let vertices = 0, triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    vertices += p.getAttribute("POSITION").getCount();
    triangles += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  }
  return { vertices, triangles, textures: doc.getRoot().listTextures().map((t) => ({ size: t.getSize(), bytes: t.getImage().byteLength, mime: t.getMimeType() })) };
};

const doc = await io.read(IN), before = stats(doc);
const ratio = Math.min(1, SIMPLIFY.triangles / before.triangles);
await doc.transform(dedup(), weld(), ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: SIMPLIFY.error })] : []), prune());
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.color, TEXTURE.color], quality: TEXTURE.quality, effort: 80, slots: /baseColorTexture/ }),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.data, TEXTURE.data], quality: TEXTURE.quality, effort: 80, slots: /normalTexture|metallicRoughnessTexture/ }),
  meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
);
await io.write(OUT, doc);
const after = stats(await io.read(OUT));
console.log(JSON.stringify({ input: IN, output: OUT, before: { bytes: fs.statSync(IN).size, ...before }, after: { bytes: fs.statSync(OUT).size, ...after }, settings: { ...SIMPLIFY, ratio, texture: TEXTURE, compression: "meshopt high + webp" } }, null, 2));
