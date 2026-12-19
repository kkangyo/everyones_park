// Run the client's camera visibility code with its bundled Three.js, without WebGL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const context = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, 'apps/client/park3d/three.min.js'), 'utf8'), context);
const source = fs.readFileSync(path.join(root, 'apps/client/src/sd/main.js'), 'utf8');
const start = source.indexOf('const occl =');
const end = source.indexOf('function updateCamera(', start);
assert.ok(start >= 0 && end > start, 'Camera visibility code must be found');
vm.runInContext(`const camTarget = new THREE.Vector3(0, .6, 0), trucks = [];\n${source.slice(start, end)}`, context);
const { THREE: T } = context;
const target = vm.runInContext('camTarget', context);
const trucks = vm.runInContext('trucks', context);
const view = (yaw = 0, pitch = .62) => context.occludedView(13, yaw, pitch);
function box(x, y, z, w, h, d) {
  const geometry = new T.BoxGeometry(w, h, d).translate(x, y, z);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  mesh.updateMatrixWorld(true);
  trucks.push({ group: new T.Group(), occMesh: mesh, occStatus: 'none' });
}
function reset() {
  for (const truck of trucks) { truck.occMesh.geometry.dispose(); truck.occMesh.material.dispose(); }
  trucks.length = 0; target.set(0, .6, 0);
}
function unchanged(message, yaw = 0) {
  const result = view(yaw);
  assert.equal(result.dist, 13, message);
  assert.equal(result.pitch, .62, message);
}

unchanged('Open space keeps the selected distance and pitch');
box(0, 2.2, -1, 4, .1, 2.4);
for (let z = .8; z >= -.7; z -= .05) {
  target.z = z;
  unchanged(`Approaching an open shop front at z=${z} keeps the camera steady`);
}
reset();
// This awning intersects the old parallel head ray, above the real sightline.
box(0, 3.34, 3, 2, .08, .08);
unchanged('Geometry above the actual head sightline causes no zoom');
reset();
box(0, 9, 12, 4, 6, .1);
unchanged('Geometry beyond the camera causes no zoom');
reset();
for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
  box(Math.sin(yaw) * 4, 3, Math.cos(yaw) * 4, 2, 6, 2);
  const result = view(yaw);
  assert.ok(result.dist >= 1.2 && result.dist < 6, 'An opaque wall still pulls the camera in');
  reset();
}
box(0, 2.2, 0, 6, .1, 6);
const underRoof = view();
assert.ok(underRoof.pitch < .62, 'A roof that actually blocks the view lowers the camera angle');
assert.ok(underRoof.dist >= 1.2 && underRoof.dist < 13, 'An obstructing roof still limits the camera distance');
reset();
console.log('OK: open shop approach, actual sightlines, camera endpoint, walls in four directions, and obstructing roof');
