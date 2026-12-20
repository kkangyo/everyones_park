import { prepareDrink } from "./yuja-tea.js";
import { prepareHotChocolate } from "./hot-choco.js";
import { filledFoodCut } from "./food-cut.js";
import { prepareCupDrink } from "./cup-drinks.js";

// Meshy GLB 간식. 손에 든 모습은 food-models.js 와 같다 (단위 m, 인형 기준 축: y 위 · +z 앞, 손 = 원점).
// 먹은 만큼 위에서부터 삼각형을 잘라내고(한 입 자국은 아래로 둥글게 파인다), 잘린 구멍으로 보이는 안쪽 면을 속(빵 → 팥/슈크림) 색으로 칠한다.
// 음료는 잔 GLB를 유지하고 내부의 내용물만 줄인다.
// 원본 GLB 는 길이 방향 = z (머리 +z), 등 = +y. scripts/optimize-bungeoppang.mjs 로 줄인다 (좌표 압축 없음: 정점을 직접 자른다)
const GLB_FOODS = {
  // length: 머리~꼬리 (m) · grip: 손 아래로 나오는 꼬리 길이 · keep: 다 먹었을 때 남는 높이 (손 위, m)
  // bite: 한 입 자국 반지름 · 깊이 (m) · crust: 잘린 면 둘레 빵 두께 (m) · glow: 겉면 밝기 더하기 (0 = 조명만) · bread / filling: 속 색
  "bungeoppang-red": { url: "/models/bungeoppang-red.glb", length: 0.32, grip: 0.058, keep: 0.058, bite: [0.032, 0.017], crust: 0.007, glow: 0.45, bread: 0xf2c27c, filling: 0x5c1d1f, fillingRoughness: 0.62, fillingGlow: 0.12, sealCut: true, fillingBeans: true },
  "bungeoppang-cream": { url: "/models/bungeoppang-cream.glb", length: 0.32, grip: 0.058, keep: 0.058, bite: [0.032, 0.017], crust: 0.009, glow: 0.28, bread: 0xffdfa5, filling: 0xffe692, fillingRoughness: 0.42, fillingGrain: 0.035, fillingGlow: 0.3, sealCut: true },
  "eomuk": { url: "/models/eomuk.glb", handSpace: true, meshName: "eomuk-fish-cake", keepMesh: "eomuk-skewer", keep: 0.12, bite: [0.028, 0.008], crust: 0.0025, glow: 0.2, skinRoughness: 0.55, bread: 0xf1cc91, filling: 0xf5d6a3, fillingRoughness: 0.7, fillingGrain: 0.025, fillingGlow: 0.1, sealCut: true, cutName: "eomuk-cut-surface", cutSeamTolerance: 0.003 },
  "hotteok-honey": { url: "/models/hotteok-honey.glb", handSpace: true, meshName: "hotteok-honey-food", keepMesh: "hotteok-honey-paper", keepFromRetained: true, bite: [.028,.012], crust: .006, glow: .15, bread: 0xffd899, filling: 0xb96c16, fillingRoughness: .26, fillingGlow: .16, sealCut: true, cutName: "hotteok-honey-cut", cutSeamTolerance: .003 },
  "hotteok-seed": { url: "/models/hotteok-seed.glb", handSpace: true, meshName: "hotteok-seed-food", keepMesh: "hotteok-honey-paper", keepUrl: "/models/hotteok-honey.glb", keepFromRetained: true, bite: [.028,.012], crust: .006, glow: .18, bread: 0xffd899, filling: 0x9d5c19, fillingRoughness: .42, fillingGlow: .12, sealCut: true, fillingSeeds: true, cutName: "hotteok-seed-cut", cutSeamTolerance: .003 },
  "yuja-tea": { url: "/models/yuja-tea.glb", cupHeight: 0.24, grip: 0.055, rimRadius: 0.092 },
  "sikhye": { url: "/models/sikhye.glb", cupHeight: .22, grip: .055, drinkKind: "sikhye" },
  "eomuk-soup": { url: "/models/eomuk-soup.glb", cupHeight: .20, grip: .055, drinkKind: "eomuk-soup" },
  "hot-choco": {
    url: "/models/hot-choco.glb", cupHeight: 0.19, grip: 0.055, centerX: -0.103, rimRadius: 0.099,
    profile: [[-0.24, 0.185], [-0.19, 0.225], [-0.13, 0.293], [-0.033, 0.316], [0.063, 0.323], [0.16, 0.326], [0.28, 0.334]],
  },
};
const STEPS = 3 * 6; // 단계 3 × 한 입 6

export async function loadGlbFoods(T) {
  const loader = new T.GLTFLoader();
  if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
  const foods = new Map();
  const scenes = new Map();
  const sceneAt = (url) => {
    if (!scenes.has(url)) scenes.set(url, loader.loadAsync(url).then(gltf => gltf.scene));
    return scenes.get(url);
  };
  await Promise.all(Object.entries(GLB_FOODS).map(async ([id, def]) => {
    try {
      const scene = await sceneAt(def.url);
      const settings = def.keepUrl ? { ...def, keepScene: await sceneAt(def.keepUrl) } : def;
      if (def.drinkKind) {
        const garnishes = await sceneAt("/models/drink-garnishes.glb");
        foods.set(id, prepareCupDrink(T, scene, settings, STEPS, garnishes));
      }
      else {
        const prepareFood = id === "hot-choco" ? prepareHotChocolate : def.cupHeight ? prepareDrink : prepare;
        foods.set(id, prepareFood(T, scene, settings, STEPS));
      }
    }
    catch (err) { console.warn("[park] 간식 GLB 를 불러오지 못해 그림으로 대신한다", def.url, err); }
  }));
  const phase = (stage, sub) => {
    if (!Number.isInteger(stage) || stage < 0 || stage > 2) throw Error("Invalid 3D food stage");
    return Math.min(5, Math.max(0, Math.floor(sub) || 0));
  };
  const template = (id, stage, sub) => {
    const food = foods.get(id), n = phase(stage, sub), key = `${stage}.${n}`;
    if (!food.cache.has(key)) food.cache.set(key, food.build(stage * 6 + n, n + stage * 3));
    return food.cache.get(key);
  };
  return {
    has: (id) => foods.has(id),
    rimRadius: (id) => foods.has(id) ? foods.get(id).rimRadius ?? GLB_FOODS[id].rimRadius ?? 0 : 0,
    build: (id, stage = 0, sub = 0) => { const g = template(id, stage, sub).clone(true); const n = phase(stage, sub); g.name = `food-${id}:${stage}${n ? "." + n : ""}`; return g; },
    tip: (id, stage, sub = 0) => template(id, stage, sub).userData.tip,
  };
}

/** GLB 를 손에 든 자세로 옮기고, 먹은 단계(k)마다 잘린 모델을 만드는 함수를 돌려준다 */
function prepare(T, scene, def) {
  scene.updateMatrixWorld(true);
  let source = null;
  scene.traverse((o) => { if (o.isMesh && !source && (!def.meshName || o.name === def.meshName)) source = o; });
  if (!source) throw Error("메시가 없음");
  // GLB 정점은 한 버퍼에 섞여(interleaved) 있어 toNonIndexed() 가 잘못 푼다: 인덱스를 따라 정점을 하나씩 읽는다
  const G = source.geometry, P = G.attributes.position, N = G.attributes.normal, U = G.attributes.uv;
  const count = G.index ? G.index.count : P.count, at = (i) => (G.index ? G.index.getX(i) : i);
  const normalMatrix = new T.Matrix3().getNormalMatrix(source.matrixWorld), v = new T.Vector3();
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const j = at(i);
    pos.set(v.fromBufferAttribute(P, j).applyMatrix4(source.matrixWorld).toArray(), i * 3);
    nor.set(v.fromBufferAttribute(N, j).applyMatrix3(normalMatrix).normalize().toArray(), i * 3);
    uv.set([U.getX(j), U.getY(j)], i * 2);
  }
  const box = new T.Box3().setFromArray(pos), s = def.handSpace ? 1 : def.length / (box.max.z - box.min.z);
  const cy = (box.min.y + box.max.y) / 2, cx = (box.min.x + box.max.x) / 2;
  // 꼬리를 쥐고 머리를 위로 세운다: 길이(z) → 위(y), 등(y) → 옆(x), 옆면(x) → 앞(z). 회전이라 법선도 같은 축으로 옮긴다
  for (let i = 0; !def.handSpace && i < count * 3; i += 3) {
    const [x, y, z] = pos.subarray(i, i + 3), [nx, ny, nz] = nor.subarray(i, i + 3);
    pos.set([(y - cy) * s, (z - box.min.z) * s - def.grip, (x - cx) * s], i);
    nor.set([ny, nz, nx], i);
  }
  const top = def.handSpace ? box.max.y : def.length - def.grip;
  const map = source.material.map;
  // 렌더러가 선형 출력이라 텍스처도 선형으로 읽어야 색이 그대로 나온다 (인형과 같다)
  if (map) map.encoding = T.LinearEncoding;
  // 그늘진 쪽도 구운 빵 색이 보이게 텍스처를 스스로 조금 빛나게 한다 (glow)
  const skin = new T.MeshStandardMaterial({ map, color: 0xffffff, roughness: def.skinRoughness ?? 0.62, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: def.glow });
  const inside = new T.MeshStandardMaterial({ vertexColors: true, roughness: def.fillingRoughness ?? 0.85, metalness: 0, side: T.BackSide, emissive: def.fillingGlow ? def.filling : 0x000000, emissiveIntensity: def.fillingGlow ?? 0 });
  skin.name = "food-glb-skin"; inside.name = "food-glb-inside";
  const cutMaterial = def.sealCut ? inside.clone() : null;
  if (cutMaterial) { cutMaterial.side = T.DoubleSide; cutMaterial.name = def.cutName ?? (def.fillingBeans ? "red-bean-cut" : "custard-cut"); }
  const bread = new T.Color(def.bread), filling = new T.Color(def.filling);
  const retained = def.keepMesh ? (def.keepScene ?? scene).getObjectByName(def.keepMesh) : null;
  if (def.keepMesh && !retained?.isMesh) throw Error("Meshy 꼬치 메시가 없음");
  if (retained) {
    retained.material = retained.material.clone();
    if (retained.material.map) retained.material.map.encoding = T.LinearEncoding;
    retained.material.metalness = 0; retained.material.roughness = 0.8;
  }
  const keep = def.keepFromRetained ? new T.Box3().setFromObject(retained).max.y + .016 : def.keep;

  return {
    cache: new Map(),
    build(k, seed) {
      const [R, D] = def.bite;
      // 먹은 높이 h 아래만 남긴다. 한 입 자국: 폭 2R 마다 깊이 D 반원으로 파인다 (seed 로 자국 자리를 바꾼다)
      const h = top - ((top - keep) * k) / (STEPS - 1);
      const cut = k === 0 ? () => Infinity : (x) => {
        const dx = ((((x + seed * 0.009) % (2 * R)) + 2 * R) % (2 * R)) - R;
        return h - D * Math.sqrt(Math.max(0, 1 - (dx / R) ** 2));
      };
      const out = { p: [], n: [], u: [] }, boundary = [];
      const f = new Float32Array(3);
      for (let t = 0; t < count; t += 3) {
        for (let j = 0; j < 3; j++) f[j] = cut(pos[(t + j) * 3]) - pos[(t + j) * 3 + 1];
        if (f[0] < 0 && f[1] < 0 && f[2] < 0) continue;
        if (f[0] >= 0 && f[1] >= 0 && f[2] >= 0) { for (let j = 0; j < 3; j++) push(out, t + j, t + j, 0); continue; }
        // 걸친 삼각형: 남는 쪽 다각형(점 3~4개)을 만들어 부채꼴로 나눈다
        const poly = [], crossings = [];
        for (let j = 0; j < 3; j++) {
          const a = j, b = (j + 1) % 3;
          if (f[a] >= 0) poly.push([t + a, t + a, 0]);
          if ((f[a] >= 0) !== (f[b] >= 0)) {
            const ratio = f[a] / (f[a] - f[b]);
            poly.push([t + a, t + b, ratio]);
            if (def.sealCut) crossings.push([0, 1, 2].map((axis) => pos[(t + a) * 3 + axis] + (pos[(t + b) * 3 + axis] - pos[(t + a) * 3 + axis]) * ratio));
          }
        }
        for (let j = 1; j + 1 < poly.length; j++) for (const v of [poly[0], poly[j], poly[j + 1]]) push(out, ...v);
        if (crossings.length === 2) boundary.push(crossings);
      }
      const g = new T.Group();
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(out.p, 3));
      geometry.setAttribute("normal", new T.Float32BufferAttribute(out.n, 3));
      geometry.setAttribute("uv", new T.Float32BufferAttribute(out.u, 2));
      geometry.computeBoundingSphere();
      g.add(new T.Mesh(geometry, skin));
      let tip = -Infinity;
      for (let i = 1; i < out.p.length; i += 3) tip = Math.max(tip, out.p[i]);
      if (k > 0) {
        // 안쪽 면: 잘린 자리 가까이는 빵, 더 깊이는 속. 슈크림은 팥보다 밝기 변화를 줄인다.
        const colors = new Float32Array(out.p.length), c = new T.Color();
        for (let i = 0; i < out.p.length; i += 3) {
          const [x, y, z] = [out.p[i], out.p[i + 1], out.p[i + 2]], depth = cut(x) - y;
          const variation = def.fillingGrain ?? 0.15;
          const grain = 1 - variation + 2 * variation * Math.abs(Math.sin(x * 913 + z * 577) * Math.cos(y * 701));
          c.copy(filling).multiplyScalar(grain).lerp(bread, Math.max(0, Math.min(1, 1 - (depth - def.crust) / def.crust)));
          colors.set([c.r, c.g, c.b], i);
        }
        const back = geometry.clone();
        back.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
        g.add(new T.Mesh(back, inside));
        if (def.sealCut) g.add(filledFoodCut(T, boundary, def.crust, bread, filling, cutMaterial, { beans: def.fillingBeans, seeds: def.fillingSeeds, name: def.cutName, seamTolerance: def.cutSeamTolerance }));
      }
      if (retained) g.add(retained.clone(true));
      g.userData.nativeFood = true; g.userData.step = k; g.userData.tip = tip;
      if (def.handSpace) { g.userData.source = "meshy"; g.userData.stage = Math.floor(k / 6); g.userData.sub = k % 6; }
      return g;
    },
  };
  /** 정점 a 와 b 사이 t 자리의 점을 넣는다 (t = 0 이면 a 그대로) */
  function push(out, a, b, t) {
    for (let j = 0; j < 3; j++) {
      out.p.push(pos[a * 3 + j] + (pos[b * 3 + j] - pos[a * 3 + j]) * t);
      out.n.push(nor[a * 3 + j] + (nor[b * 3 + j] - nor[a * 3 + j]) * t);
    }
    for (let j = 0; j < 2; j++) out.u.push(uv[a * 2 + j] + (uv[b * 2 + j] - uv[a * 2 + j]) * t);
  }
}
