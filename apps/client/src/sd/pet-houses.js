import { CAT_SPEED, DOG_BEHAVIOR, PET_HOUSE_FRONT_M, PET_HOUSE_MODELS, petHouseRooms, petHouseSize, petHousesFromTiled, petHouseYaw } from "@park/shared";

// 겨울 동물 쉼터 6채 (지도 "pet-houses", scripts/add-pet-houses.ts). 집 칸은 지도 obstacles 로 막혀 있다.
// 서버(systems/petHouses.ts)가 방을 예약하고 동물이 문 앞에 닿으면 AnimalState.house 에 "집id:방id" 를 적는다.
// 서버는 입구 정면(문 앞에서 입구 축을 따라 PET_HOUSE_FRONT_M 나간 곳)까지 걸어온다.
// 화면에서는 거기서 입구를 정면으로 보도록 몸을 돌리고 입구 축을 따라 곧게 문 앞 → 데크로 폴짝 → 문턱 → 안쪽 준비 자리까지 걸어 들어가 몸을 돌려 수면 자리에 눕고,
// house 가 비면 거꾸로 걸어 나와 문 앞에서 폴짝 내려온다 (그동안은 서버 동작 대신 걷기·폴짝을 보여 준다)

/** 걸음 빠르기 (m/s, 서버 px/s ÷ 32) · 데크로 뛰어오르는 시간 · 몸을 돌리는 시간 */
const WALK = { cat: CAT_SPEED.walk / 32, dog: DOG_BEHAVIOR.walk / 32 };
const HOP_SEC = 0.45, HOP_ARC = 0.22, TURN_SEC = 0.45;

export function createPetHouses(THREE, scene, map, heightAt) {
  const houses = petHousesFromTiled(map), rooms = new Map(petHouseRooms(houses).map((r) => [r.key, r]));
  const views = new Map(), owned = [], routes = new Map(), _Y = new THREE.Vector3(0, 1, 0);
  for (const house of houses) {
    const x = house.x / 32, z = house.y / 32, model = PET_HOUSE_MODELS[house.model];
    // 받침 네 모서리 중 가장 낮은 땅에 맞춘다 (언덕에서 받침이 뜨지 않게)
    const yaw = petHouseYaw(house), c = Math.cos(yaw), s = Math.sin(yaw);
    const ys = [[model.min[0], model.min[2]], [model.min[0], model.max[2]], [model.max[0], model.min[2]], [model.max[0], model.max[2]]]
      .map(([lx, lz]) => heightAt(x + lx * c + lz * s, z - lx * s + lz * c));
    const root = new THREE.Group(); root.name = `pet-house:${house.id}`;
    root.position.set(x, Math.min(heightAt(x, z), ...ys) - 0.02, z); root.rotation.y = yaw; scene.add(root);
    views.set(house.id, { house, root });
  }
  // 모델은 집마다 따로 불러온다 (같은 모델은 두 번 쓰지 않는다). 표준 glTF 재질이라 강아지·고양이처럼 sRGB 로 내보낸다
  const ready = Promise.all([...views.values()].map(async ({ house, root }) => {
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const gltf = await loader.loadAsync(PET_HOUSE_MODELS[house.model].asset);
    gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <encodings_fragment>", "gl_FragColor = LinearTosRGB(gl_FragColor);"); };
        material.customProgramCacheKey = () => "park-pet-house-srgb-v1";
        owned.push(material);
      }
    });
    gltf.scene.scale.setScalar(PET_HOUSE_MODELS[house.model].scale ?? 1); // 길·수면 자리 수치는 이미 줄인 값이라 모델만 줄인다
    root.add(gltf.scene);
  }));

  /** 집 로컬 점 [x, y, z] → 월드 */
  function world(house, p) {
    const v = views.get(house.id).root;
    return new THREE.Vector3(p[0], p[1], p[2]).applyAxisAngle(_Y, v.rotation.y).add(v.position);
  }
  /** 들어가는 길 (월드): 문 앞 바닥 → 데크 → 문턱 → (준비 자리) → 수면 자리, 그리고 누운 방향 */
  function route(room, size) {
    const id = `${room.key}/${size}`;
    if (!routes.has(id)) routes.set(id, buildRoute(room, size));
    return routes.get(id);
  }
  function buildRoute(room, size) {
    const spot = room.room.sleep[size] ?? room.room.sleep.cat;
    const ground = (v) => v.setY(heightAt(v.x, v.z));
    const p0 = room.room.path[0], front = ground(world(room.house, [p0[0], 0, p0[2] + PET_HOUSE_FRONT_M]));
    const pts = [front, ...room.room.path.map((p, i) => i === 0 ? ground(world(room.house, p)) : world(room.house, p))];
    const end = world(room.house, spot.at);
    return { pts: [...pts, end], yaw: views.get(room.house.id).root.rotation.y + spot.yaw };
  }

  /** 한 번 걸어 들어가거나 나오는 길: 구간마다 [시작, 끝, 걸리는 초, 폴짝?] */
  function makeRun(room, size, kind, dir, fromYaw) {
    const { pts, yaw } = route(room, size), speed = WALK[kind === "dog" ? "dog" : "cat"] * (dir === "out" ? 1.6 : 1);
    const legs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], hop = Math.abs(b.y - a.y) > 0.12;
      legs.push({ a, b, sec: hop ? HOP_SEC : Math.max(0.05, Math.hypot(b.x - a.x, b.z - a.z) / speed), hop });
    }
    if (dir === "out") legs.reverse().forEach((l) => { [l.a, l.b] = [l.b, l.a]; });
    // 들어갈 때: 걸어온 방향에서 입구 쪽으로 먼저 몸을 돌린다 · 나올 때: 수면 자세에서 문 쪽으로 몸을 돌린다. 끝에 한 번 더 (눕는 방향 / 정면)
    return { legs, yaw, dir, fromYaw, t: 0, total: legs.reduce((s, l) => s + l.sec, 0) + TURN_SEC * 2 };
  }
  const _p = new THREE.Vector3();
  function sample(run) {
    const first = run.legs[0], last = run.legs[run.legs.length - 1];
    // 처음: 제자리에서 몸 돌리기 (들어갈 때는 걸어온 방향 → 입구 축, 나올 때는 누운 방향 → 문 쪽)
    if (run.t < TURN_SEC) {
      const from = run.dir === "in" ? run.fromYaw ?? headingOf(first) : run.yaw;
      return { pos: _p.copy(first.a), yaw: lerpYaw(from, headingOf(first), run.t / TURN_SEC), action: run.dir === "in" ? "walk" : "stand" };
    }
    let t = run.t - TURN_SEC;
    for (const leg of run.legs) {
      if (t > leg.sec) { t -= leg.sec; continue; }
      const k = t / leg.sec;
      _p.lerpVectors(leg.a, leg.b, k);
      if (leg.hop) _p.y += Math.sin(Math.PI * k) * HOP_ARC;
      return { pos: _p, yaw: headingOf(leg), action: leg.hop ? "hop" : "walk" };
    }
    // 끝: 들어갔으면 몸을 돌려 눕는 방향으로, 나왔으면 입구 정면에 선 채로
    const k = Math.min(1, t / TURN_SEC);
    return { pos: _p.copy(last.b), yaw: run.dir === "in" ? lerpYaw(headingOf(last), run.yaw, k) : headingOf(last), action: "stand" };
  }

  return {
    ready,
    /** 지금 house 값으로 이 동물을 어디에 어떻게 그릴지. 쉼터와 상관없으면 null. a = main.js 동물 { kind, coat, denKey, denRun } */
    place(a, key, dt) {
      const size = petHouseSize(a.kind, a.coat || "");
      if (a.denKey === undefined) a.denKey = key; // 처음 볼 때 이미 안에 있으면 걸어 들어가는 모습 없이
      else if (key !== a.denKey) {
        const room = rooms.get(key || a.denKey);
        a.denRun = room ? makeRun(room, size, a.kind, key ? "in" : "out", a.yaw) : null;
        a.denKey = key;
      }
      const run = a.denRun;
      if (run) {
        run.t += dt;
        if (run.t < run.total) return sample(run);
        a.denRun = null;
      }
      const room = key && rooms.get(key);
      if (!room) return null;
      const { pts, yaw } = route(room, size);
      return { pos: _p.copy(pts[pts.length - 1]), yaw, action: null };
    },
    dispose() {
      for (const { root } of views.values()) { root.traverse((o) => o.geometry?.dispose()); scene.remove(root); }
      for (const m of owned) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
    },
  };
}
function headingOf(leg) { return Math.atan2(leg.b.x - leg.a.x, leg.b.z - leg.a.z); }
function lerpYaw(a, b, k) { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + d * Math.min(1, Math.max(0, k)); }
