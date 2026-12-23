export const PEANUT_COUNT = 9;
export const PEANUT_SCALE = 1.3;
// Overlapping layers, rotated around each bread's centre: x, z, centre y, pitch, yaw, roll.
const layout = [
  [-0.035, 0.043, 0.07, 0.25, 0.15, 1.3],
  [0.04, 0.043, 0.076, -0.2, -0.4, -1.05],
  [-0.042, -0.035, 0.078, 0.38, 0.8, 0.6],
  [0.045, -0.025, 0.095, -0.5, -1.0, -0.65],
  [0, -0.005, 0.075, 1.0, 0.4, 1.35],
  [-0.035, 0.009, 0.112, -0.35, 0.6, -0.6],
  [0.033, 0.004, 0.115, 0.5, -0.7, 0.65],
  [0, -0.03, 0.125, -0.65, 1.3, 0.25],
  [0, 0.028, 0.108, 0.4, -0.35, 1.2],
];

export function peanutPickPoint(piece) {
  const [x, z, y] = layout[Math.min(PEANUT_COUNT - 1, Math.max(0, piece))];
  return { x: x * PEANUT_SCALE, y: y * PEANUT_SCALE, z: z * PEANUT_SCALE };
}
const smooth = (x, from, to) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// 한 봉지를 아홉 번 집어 두 입씩 먹는다. 시간은 기존 메뉴의 eatSec를 따른다.
export function peanutMotion(eating) {
  const cycle = eating.t / (eating.h.item.eatSec / PEANUT_COUNT);
  const piece = Math.min(PEANUT_COUNT - 1, Math.floor(cycle));
  const phase = cycle - Math.floor(cycle);
  const first = smooth(phase, 0.18, 0.35) * (1 - smooth(phase, 0.43, 0.56));
  const second = smooth(phase, 0.58, 0.7) * (1 - smooth(phase, 0.77, 0.94));
  const between =
    0.5 * smooth(phase, 0.35, 0.43) * (1 - smooth(phase, 0.77, 0.94));
  return {
    phase,
    piece,
    half: phase >= 0.43,
    visible: phase >= 0.18 && phase < 0.77,
    reach: Math.max(first, second, between),
    grab: smooth(phase, 0, 0.08) * (1 - smooth(phase, 0.14, 0.22)),
    step: Math.min(
      17,
      piece * 2 + (phase >= 0.18 ? 1 : 0),
    ),
  };
}

// Geometry and textures come from Meshy. This module only places the imported
// bag/breads in the hand and selects the remaining pieces during eating.
export async function createPeanutBread(T) {
  const loader = new T.GLTFLoader();
  if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
  const [bagScene, wholeScene, halfScene] = await Promise.all(
    ["peanut-bread-bag", "peanut-bread", "peanut-bread-half"].map(async (name) =>
      (await loader.loadAsync(`/models/${name}.glb`)).scene,
    ),
  );
  for (const scene of [bagScene, wholeScene, halfScene]) {
    scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const material of [o.material].flat()) {
        if (material.map) material.map.encoding = T.LinearEncoding;
        material.metalness = 0;
        material.roughness = 0.9;
        material.side = T.DoubleSide;
        material.emissive.copy(material.map ? new T.Color(0xffffff) : material.color);
        material.emissiveMap = material.map || null;
        material.emissiveIntensity = !material.map ? 0.12 : scene === bagScene ? 0.22 : 0.32;
      }
    });
    scene.updateMatrixWorld(true);
  }
  const bagBounds = new T.Box3().setFromObject(bagScene);
  const breadBounds = new T.Box3().setFromObject(wholeScene);
  const bagScale = 0.2 * PEANUT_SCALE / (bagBounds.max.y - bagBounds.min.y);
  const breadScale = 0.09 * PEANUT_SCALE / (breadBounds.max.y - breadBounds.min.y);
  function fitted(scene, bounds, scale, bottom = 0) {
    const group = new T.Group(), model = scene.clone(true);
    model.scale.multiplyScalar(scale);
    model.position.set(
      -(bounds.min.x + bounds.max.x) * scale / 2,
      -bounds.min.y * scale + bottom,
      -(bounds.min.z + bounds.max.z) * scale / 2,
    );
    group.add(model);
    group.userData.nativeFood = true;
    group.userData.source = "meshy";
    return group;
  }
  const bag = fitted(bagScene, bagBounds, bagScale, -0.055 * PEANUT_SCALE);
  const bites = [wholeScene, halfScene].map((scene, i) => {
    const piece = fitted(scene, breadBounds, breadScale);
    piece.userData.half = !!i;
    return piece;
  });
  function placedBread([x, z, y, pitch, yaw, roll]) {
    const piece = new T.Group(), bread = bites[0].clone(true);
    bread.position.y = -0.045 * PEANUT_SCALE;
    piece.add(bread);
    piece.position.set(x * PEANUT_SCALE, y * PEANUT_SCALE, z * PEANUT_SCALE);
    piece.rotation.set(pitch, yaw, roll);
    return piece;
  }
  const tops = new Map(layout.map((slot) => [slot, new T.Box3().setFromObject(placedBread(slot)).max.y]));
  layout.sort((a, b) => tops.get(b) - tops.get(a));
  const cache = new Map();
  return {
    cache,
    build(stage, sub = 0) {
      const step = stage * 6 + sub, key = `${stage}.${sub}`;
      if (!cache.has(key)) {
        const group = bag.clone(true);
        const count = Math.max(0, PEANUT_COUNT - Math.ceil(step / 2));
        for (let i = PEANUT_COUNT - count; i < PEANUT_COUNT; i++) {
          const piece = placedBread(layout[i]);
          piece.name = `meshy-peanut-${i}`;
          group.add(piece);
        }
        group.userData = { nativeFood: true, source: "meshy", tip: 0.15 * PEANUT_SCALE, peanutCount: count, stage, sub };
        cache.set(key, group);
      }
      return cache.get(key).clone(true);
    },
    picked: (half = 0) => bites[half ? 1 : 0].clone(true),
  };
}
