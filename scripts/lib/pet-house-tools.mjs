// The asset pipeline shares the glTF tools already used by other model builders.
// Set ASSET_TOOL_ROOT to a folder with package.json and the installed dependencies.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';

export async function loadTools() {
  const require = createRequire(path.resolve(process.env.ASSET_TOOL_ROOT || '.', 'package.json'));
  const load = (name) => import(pathToFileURL(require.resolve(name)).href);
  const [core, extensions, functions, meshopt, sharp] = await Promise.all([
    load('@gltf-transform/core'), load('@gltf-transform/extensions'),
    load('@gltf-transform/functions'), load('meshoptimizer'), load('sharp'),
  ]);
  const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = meshopt;
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new core.NodeIO().registerExtensions(extensions.ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
  });
  const sandbox = { exports: {} };
  sandbox.module = { exports: sandbox.exports };
  vm.runInNewContext(fs.readFileSync('apps/client/park3d/three.min.js', 'utf8'), sandbox);
  return { ...core, ...functions, ...meshopt, io, THREE: sandbox.module.exports, sharp: sharp.default };
}

export function triangleCount(doc) {
  return doc.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce(
    (n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
}

// Build a world-space, double-sided raycast mesh directly from the GLB geometry.
export function collisionMesh(doc, THREE) {
  const vertices = [];
  const v = new THREE.Vector3();
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    const matrix = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const p of node.getMesh().listPrimitives()) {
      const position = p.getAttribute('POSITION'), indices = p.getIndices();
      const count = indices?.getCount() ?? position.getCount();
      for (let i = 0; i < count; i++) {
        v.fromArray(position.getElement(indices ? indices.getScalar(i) : i, [])).applyMatrix4(matrix);
        vertices.push(v.x, v.y, v.z);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.updateMatrixWorld(true);
  return mesh;
}
