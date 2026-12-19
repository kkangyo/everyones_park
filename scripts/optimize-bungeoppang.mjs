// Meshy 팥붕어빵 원본(assets/models/Meshy_bungeoppang_red.glb, 약 3MB · 삼각형 약 4천 · 텍스처 2048 PNG 한 장)을 게임용 GLB 로 줄인다.
// 원본은 길이 1(z) · 가운데가 원점이다. 크기·방향·먹은 자리 자르기는 게임(apps/client/src/sd/food-glb.js)이 맞춘다.
// 손에 드는 작은 간식이라 텍스처는 512 WebP. 게임이 먹은 만큼 정점 좌표로 삼각형을 잘라내므로 meshopt(좌표 정수 압축)는 쓰지 않고 삼각형도 그대로 둔다.
// node scripts/optimize-bungeoppang.mjs [입력.glb] [출력.glb] [텍스처 크기: 기본 512]
// 필요한 패키지는 저장소 의존성에 없다 (optimize-food-truck.mjs 와 같다):
//   npm i --no-save @gltf-transform/core@4 @gltf-transform/functions@4 @gltf-transform/extensions@4 meshoptimizer sharp
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, weld, prune, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";
import fs from "node:fs";

const [IN = "assets/models/Meshy_bungeoppang_red.glb", OUT = "assets/models/bungeoppang-red.glb", SIZE = "512"] = process.argv.slice(2);
const TEXTURE = { color: Number(SIZE), quality: 88 };
if (!Number.isInteger(TEXTURE.color) || TEXTURE.color < 128 || TEXTURE.color > 4096) throw Error("텍스처 크기는 128~4096 정수여야 함");

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(IN);
await doc.transform(
  dedup(), weld(), prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE.color, TEXTURE.color], quality: TEXTURE.quality, effort: 80 }),
);
await io.write(OUT, doc);
console.log(JSON.stringify({ input: IN, output: OUT, bytes: { before: fs.statSync(IN).size, after: fs.statSync(OUT).size }, texture: TEXTURE }));
