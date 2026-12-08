// Meshy 눈사람 원본(assets/sprites/snowmen/Meshy_Snowman_*.glb, 각 1.6~5.2MB)을 게임용 GLB(assets/models/snowman-<종류>.glb)로 줄인다.
// 종류 id 는 packages/shared/src/snowplay.ts SNOWMAN_KINDS 와 같다. 원본은 키 1m · 가운데가 원점 · 텍스처 2048 한 장이다.
// 눈사람은 가까이서도 보이는 장식이라 텍스처는 1024 WebP, 삼각형은 많아야 TRIANGLES 개로, meshopt 압축. 크기·방향은 게임(buildSnowman)이 맞춘다.
// node scripts/optimize-snowmen.mjs
// 필요한 패키지는 저장소 의존성에 없다 (optimize-food-truck.mjs 와 같다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, weld, simplify, prune, textureCompress, meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const SRC = "assets/sprites/snowmen", OUT = "assets/models";
const KINDS = {
  chubby: "Meshy_Snowman_Chubby.glb",
  crochet: "Meshy_Snowman_Crochet.glb",
  "cute-pink": "Meshy_Snowman_Cute_Pink.glb",
  fabric: "Meshy_Snowman_Fabric.glb",
  "lowpoly-blue": "Meshy_Snowman_Lowpoly_Blue.glb",
  pixel: "Meshy_Snowman_Pixel.glb",
  steampunk: "Meshy_Snowman_Steampunk.glb",
  "tall-hat": "Meshy_Snowman_Tall_Hat.glb",
  wizard: "Meshy_Snowman_Wizard.glb",
  "red-hat": "Meshy_Snowman_red_hat.glb",
};
const TRIANGLES = 8000;
const TEXTURE = { size: 1024, quality: 82 };

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const tris = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3, 0), 0);
const report = [];
for (const [kind, file] of Object.entries(KINDS)) {
  const input = `${SRC}/${file}`, output = `${OUT}/snowman-${kind}.glb`, doc = await io.read(input), before = tris(doc);
  const ratio = Math.min(1, TRIANGLES / before);
  await doc.transform(
    dedup(), weld(),
    ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.002 })] : []),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.size, TEXTURE.size], quality: TEXTURE.quality, effort: 80 }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  await io.write(output, doc);
  report.push({ kind, input: file, kb: [Math.round(fs.statSync(input).size / 1024), Math.round(fs.statSync(output).size / 1024)], triangles: [before, tris(await io.read(output))] });
}
console.log(JSON.stringify(report, null, 1));
