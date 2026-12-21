// 고양이·강아지 GLB 에 두르는 검은 외곽선 (SD 고양이 인형 외곽선과 같은 굵기)
// main.js 인형 외곽선과 같은 뒤집은 껍질인데, 뼈대를 따라 움직이도록 스키닝을 넣었다
// 노멀 방향으로 부풀리면 시점마다 화면 폭이 달라지므로, 화면에서 노멀의 2D 방향으로 일정한 폭(uW, 화면 높이 기준)만큼 민다
// 털결로 울퉁불퉁한 표면 골짜기에 껍질이 비치지 않게, 깊이만 카메라 반대쪽(uP)으로 밀어 실루엣 바깥에만 선이 남게 한다
function outlineMaterial(THREE, skinning) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, skinning, morphTargets: true, uniforms: { uW: { value: 0.002 }, uP: { value: 0.017 }, uC: { value: new THREE.Color(0x111111) } },
    vertexShader: `uniform float uW, uP;
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
void main(){
#include <skinbase_vertex>
#include <beginnormal_vertex>
#include <skinnormal_vertex>
#include <begin_vertex>
#include <morphtarget_vertex>
#include <skinning_vertex>
vec4 vp = modelViewMatrix * vec4(transformed, 1.0); vec4 c = projectionMatrix * vp;
vec2 d = (normalMatrix * objectNormal).xy; d = length(d) > 1e-5 ? normalize(d) : vec2(0.0); d.x *= projectionMatrix[0][0] / projectionMatrix[1][1];
c.xy += d * uW * c.w;
vp.z -= uP * max(-vp.z, 2.0); vec4 back = projectionMatrix * vp; c.z = back.z / back.w * c.w;
gl_Position = c; }`,
    fragmentShader: "uniform vec3 uC; void main(){ gl_FragColor = vec4(uC, 1.0); }",
  });
}
// UV 이음새마다 노멀이 갈라져 있으면 껍질이 몸을 뚫고 줄무늬로 비친다. 같은 자리 정점끼리 노멀을 평균 내 껍질만 매끈하게 부풀린다
const hullGeometries = new WeakMap();
function hullGeometry(THREE, geometry) {
  if (hullGeometries.has(geometry)) return hullGeometries.get(geometry);
  const pos = geometry.attributes.position, nor = geometry.attributes.normal, sums = new Map(), keys = [], n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    keys.push(key); n.fromBufferAttribute(nor, i);
    const sum = sums.get(key); if (sum) sum.add(n); else sums.set(key, n.clone());
  }
  const smooth = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) n.copy(sums.get(keys[i])).normalize().toArray(smooth, i * 3);
  const hull = new THREE.BufferGeometry();
  for (const name of ["position", "skinIndex", "skinWeight"]) if (geometry.attributes[name]) hull.setAttribute(name, geometry.attributes[name]);
  if (geometry.morphAttributes.position) {
    hull.morphAttributes.position = geometry.morphAttributes.position;
    hull.morphTargetsRelative = geometry.morphTargetsRelative;
  }
  hull.setAttribute("normal", new THREE.BufferAttribute(smooth, 3)); hull.setIndex(geometry.index);
  hullGeometries.set(geometry, hull); return hull;
}

const materials = new Map();
// keep(mesh) 가 참인 메시마다 외곽선 껍질을 자식으로 붙인다. 스키닝 메시는 같은 뼈대에 묶어 동작을 따라가게 한다
export function addOutline(THREE, asset, keep) {
  if (!materials.has(THREE)) materials.set(THREE, [outlineMaterial(THREE, false), outlineMaterial(THREE, true)]);
  const [plain, skinned] = materials.get(THREE), list = [];
  asset.traverse((mesh) => { if (mesh.isMesh && keep(mesh)) list.push(mesh); });
  for (const mesh of list) {
    const geometry = hullGeometry(THREE, mesh.geometry), hull = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, skinned) : new THREE.Mesh(geometry, plain);
    if (mesh.morphTargetInfluences) hull.morphTargetInfluences = mesh.morphTargetInfluences;
    if (mesh.isSkinnedMesh) { hull.bind(mesh.skeleton, mesh.bindMatrix); hull.frustumCulled = false; }
    hull.raycast = () => {}; mesh.add(hull);
  }
}
