// Close the jacket openings left where Dreamer's hair was detached from the coat.
// Run in the asset-tool environment used by meshy-doll-clips.mjs:
// node seal-dreamer-jacket.mjs <original.glb> <output.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Specify input and output GLB paths');
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
if (doc.getRoot().listMaterials().some(m => m.getName() === 'dreamer-jacket-lining')) throw Error('The jacket is already sealed');
await doc.transform(dequantize());
const root = doc.getRoot(), joints = root.listSkins()[0].listJoints(), buffer = root.listBuffers()[0];
const inverseBind = root.listSkins()[0].getInverseBindMatrices();
// A joint's bind position in mesh space: the translation of its inverse bind matrix's inverse (-A⁻¹t).
const bindPosition = j => {
  const m = inverseBind.getElement(j, []), [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g), t = [m[12], m[13], m[14]];
  const inverse = [[e * i - f * h, c * h - b * i, b * f - c * e], [f * g - d * i, a * i - c * g, c * d - a * f], [d * h - e * g, b * g - a * h, a * e - b * d]];
  return inverse.map(row => -(row[0] * t[0] + row[1] * t[1] + row[2] * t[2]) / det);
};
// The nearest point to p on the bone from the joint to any of its children: inside the body or limb.
const boneAxisPoint = (j, p) => {
  const head = bindPosition(j), tails = joints.map((node, k) => node.getParentNode?.() === joints[j] || joints[j].listChildren().includes(node) ? bindPosition(k) : null).filter(Boolean);
  let best = head, bestDistance = Infinity;
  for (const tail of tails.length ? tails : [head]) {
    const axis = tail.map((v, k) => v - head[k]), length = axis.reduce((s, v) => s + v * v, 0) || 1;
    const s = Math.max(0, Math.min(1, axis.reduce((sum, v, k) => sum + v * (p[k] - head[k]), 0) / length)), q = head.map((v, k) => v + axis[k] * s);
    const distance = q.reduce((sum, v, k) => sum + (v - p[k]) ** 2, 0);
    if (distance < bestDistance) [best, bestDistance] = [q, distance];
  }
  return best;
};
let patches = 0, triangles = 0;
for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
  const position = primitive.getAttribute('POSITION'), normal = primitive.getAttribute('NORMAL');
  const uv = primitive.getAttribute('TEXCOORD_0'), joint = primitive.getAttribute('JOINTS_0'), weight = primitive.getAttribute('WEIGHTS_0');
  const texture = primitive.getMaterial().getBaseColorTexture();
  const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const color = ([u, v]) => {
    const x = Math.round(Math.max(0, Math.min(1, u)) * (info.width - 1)), y = Math.round(Math.max(0, Math.min(1, v)) * (info.height - 1));
    return data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 3);
  };
  const skin = i => joint.getElement(i, []).map((j, k) => [j, weight.getElement(i, [])[k]]).filter(([, w]) => w > .0001);
  const key = i => position.getElement(i, []).map(v => v.toFixed(5)).join(',');
  const indices = primitive.getIndices().getArray(), edges = new Map();
  // Classify faces, not individual texels on UV seams: brown hair must retain its
  // own weights and remain detached, otherwise lifting an arm stretches the hair.
  for (let t = 0; t < indices.length; t += 3) {
    const face = Array.from(indices.subarray(t, t + 3)), texels = face.map(i => uv.getElement(i, []));
    const [r, g, b] = color([0, 1].map(k => texels.reduce((sum, p) => sum + p[k], 0) / 3));
    if (!(b > r + 20 && b > g + 20)) continue;
    for (let k = 0; k < 3; k++) {
      const a = face[k], b = face[(k + 1) % 3], edgeKey = [key(a), key(b)].sort().join('|');
      if (!edges.has(edgeKey)) edges.set(edgeKey, []);
      edges.get(edgeKey).push([a, b]);
    }
  }
  const boundary = [...edges.values()].filter(list => list.length === 1).map(list => list[0]), adjacent = new Map();
  for (const [a, b] of boundary) for (const [from, to] of [[a, b], [b, a]]) {
    if (!adjacent.has(key(from))) adjacent.set(key(from), []);
    adjacent.get(key(from)).push([from, to]);
  }
  const visited = new Set(), components = [];
  for (const start of adjacent.keys()) {
    if (visited.has(start)) continue;
    const pending = [start], ring = [];
    while (pending.length) {
      const current = pending.pop();
      if (visited.has(current)) continue;
      visited.add(current);
      const neighbors = adjacent.get(current); ring.push(neighbors[0][0]);
      for (const [, to] of neighbors) if (!visited.has(key(to))) pending.push(key(to));
    }
    components.push(ring);
  }
  const arrays = { position: [], normal: [], uv: [], joint: [], weight: [] };
  const normalize = v => { const length = Math.hypot(...v) || 1; return v.map(x => x / length); };
  for (const ring of components) {
    const armShare = ring.reduce((sum, i) => sum + skin(i).reduce((s, [j, w]) => s + (/Arm/.test(joints[j].getName()) ? w : 0), 0), 0) / ring.length;
    const width = Math.max(...ring.map(i => position.getElement(i, [])[0])) - Math.min(...ring.map(i => position.getElement(i, [])[0]));
    // Repair the shoulder/back opening and the three exposed sleeve openings.
    // Flat cuff borders, the zipper, collar and lower body keep their surfaces.
    if (armShare < .1 || width < .02) continue;
    const keys = new Set(ring.map(key)), rim = boundary.filter(([a]) => keys.has(key(a)));
    const blue = ring.find(i => { const [r, g, b] = color(uv.getElement(i, [])); return b > r + 35 && b > g + 25; }) ?? ring[0];
    const liningUV = uv.getElement(blue, []);
    // Each rim vertex sinks to the axis of its strongest bone and stays rigid to it.
    // One shared centre for the wide shoulder/back opening spread a flat sheet outside
    // the body whenever an arm moved; a wall sunk into the bones stays inside it.
    const inner = new Map();
    for (const i of ring) {
      const [j] = skin(i).sort((a, b) => b[1] - a[1])[0], p = position.getElement(i, []), q = boneAxisPoint(j, p);
      inner.set(key(i), { position: q, normal: normalize(p.map((v, k) => v - q[k])), joint: [j, 0, 0, 0], weight: [1, 0, 0, 0] });
    }
    const vertex = v => {
      arrays.position.push(...v.position); arrays.normal.push(...v.normal); arrays.uv.push(...liningUV);
      arrays.joint.push(...v.joint); arrays.weight.push(...v.weight);
    };
    // The lining's outer edge shares the rim's exact bind positions and joint weights,
    // so it follows the sleeve/body in every pose instead of reopening.
    const outer = i => ({ position: position.getElement(i, []), normal: normal.getElement(i, []), joint: joint.getElement(i, []), weight: weight.getElement(i, []) });
    for (const [a, b] of rim) {
      const A = inner.get(key(a)), B = inner.get(key(b));
      [outer(b), outer(a), A, outer(b), A, B].forEach(vertex);
      triangles += 2;
    }
    patches++;
  }
  if (!arrays.position.length) continue;
  const lining = doc.createPrimitive().setMaterial(primitive.getMaterial().clone().setName('dreamer-jacket-lining').setDoubleSided(true));
  for (const [semantic, name, type, ArrayType] of [
    ['POSITION', 'position', 'VEC3', Float32Array], ['NORMAL', 'normal', 'VEC3', Float32Array],
    ['TEXCOORD_0', 'uv', 'VEC2', Float32Array], ['JOINTS_0', 'joint', 'VEC4', Uint16Array], ['WEIGHTS_0', 'weight', 'VEC4', Float32Array],
  ]) lining.setAttribute(semantic, doc.createAccessor('lining-' + name).setType(type).setArray(ArrayType.from(arrays[name])).setBuffer(buffer));
  mesh.addPrimitive(lining);
}
if (patches !== 4) throw Error(`Expected four jacket openings, found ${patches}`);
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(output, doc);
console.log(JSON.stringify({ patches, triangles }));
