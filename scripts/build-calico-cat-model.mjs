// Local packaging of the Meshy model made from calico-cat-reference-v2.png.
// Run from the repository root with the external glTF tool dependencies.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { getBounds, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';

const input = 'docs/park-cats/calico-cat-v1/meshy-original.glb';
const output = 'assets/models/cat-calico-model-v1.glb';
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const doc = await io.read(input), root = doc.getRoot(), scene = root.getDefaultScene();
const bounds = getBounds(scene), height = bounds.max[1] - bounds.min[1];
if (!Number.isFinite(height) || height <= 0) throw new Error('Invalid model bounds');
const scale = .65 / height;
const wrapper = doc.createNode('CalicoModel').setScale([scale, scale, scale]).setTranslation([
  -(bounds.min[0] + bounds.max[0]) * .5 * scale,
  -bounds.min[1] * scale,
  -(bounds.min[2] + bounds.max[2]) * .5 * scale,
]);
for (const child of scene.listChildren().slice()) { scene.removeChild(child); wrapper.addChild(child); }
scene.addChild(wrapper);
for (const material of root.listMaterials()) material.setMetallicFactor(0).setRoughnessFactor(.9);
await doc.transform(prune(), textureCompress({
  encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], quality: 92, slots: /baseColorTexture/,
}));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
  method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
});
await io.write(output, doc);
console.log(JSON.stringify({
  reference: 'docs/park-cats/references/calico-cat-reference-v2.png', input, output,
  originalBytes: fs.statSync(input).size, bytes: fs.statSync(output).size,
  triangles: root.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce(
    (n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0),
  bounds: getBounds(scene), skins: root.listSkins().length, clips: root.listAnimations().length,
}, null, 2));
