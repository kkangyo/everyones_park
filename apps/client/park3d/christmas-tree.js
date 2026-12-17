// 공원 가운데(지도 landmarks "central-garden") 큰 크리스마스 트리. world.js 가 만든다.
// 부품: assets/christmas-tree/Meshy_*.glb → scripts/optimize-christmas-tree.mjs → /models/xmas-<부품>.glb
// 모양은 레퍼런스 그림(assets/christmas-tree/tree-glb-reference-white-star.png, 992×1586)과 같게: 리본·볼 자리는 그 그림의 픽셀 좌표로 적고,
// 정면(+Z)에서 그 픽셀 자리에 보이도록 트리 겉면 위로 옮긴다. 뒤쪽(-Z)은 같은 배치를 반 바퀴 돌려 한 번 더 단다.
// 반짝이는 전구는 모델이 아니라 점(Points) + 셰이더로 그린다 (전구마다 깜빡이는 빠르기·때가 다르다)
(function () {
  // 레퍼런스 그림에서: 줄기 가운데 x, 잎 꼭대기 y, 맨 아래 가지 y, 가장 넓은 곳의 반폭
  const REF = { cx: 491, tip: 240, base: 1560, halfWidth: 365 };
  // 레퍼런스 트리 윤곽: [y, 가지 끝까지 반폭] (px, 그림에서 배경이 아닌 곳을 잰 값을 고른 것)
  const OUTLINE = [[240, 22], [300, 59], [400, 103], [500, 140], [600, 157], [700, 185], [800, 202], [900, 235], [1000, 255], [1100, 290], [1200, 325], [1300, 350], [1400, 368], [1480, 372], [1530, 360], [1560, 330]];
  const outline = (py) => {
    if (py <= OUTLINE[0][0]) return OUTLINE[0][1];
    for (let i = 1; i < OUTLINE.length; i++) if (py <= OUTLINE[i][0]) { const [y0, w0] = OUTLINE[i - 1], [y1, w1] = OUTLINE[i]; return w0 + ((w1 - w0) * (py - y0)) / (y1 - y0); }
    return OUTLINE[OUTLINE.length - 1][1];
  };
  // 볼: [x, y, 반지름(px), 종류] — 공 가운데. 종류 rg 빨강 유광 · rm 빨강 무광 · gg 골드 유광 · gm 골드 무광
  const BALLS = [
    [535, 357, 32, "rg"], [425, 473, 25, "rg"], [485, 507, 25, "gg"], [550, 491, 20, "rg"], [355, 567, 15, "gm"],
    [615, 579, 28, "rg"], [340, 643, 28, "rg"], [440, 652, 25, "rg"], [358, 687, 21, "rg"], [647, 719, 28, "gg"],
    [343, 785, 30, "gg"], [550, 810, 30, "rg"], [300, 830, 27, "rg"], [285, 873, 9, "rg"], [677, 823, 15, "gm"],
    [277, 910, 17, "gm"], [323, 937, 28, "rg"], [275, 957, 23, "rg"], [415, 950, 30, "gg"], [613, 903, 17, "rg"],
    [657, 917, 21, "rg"], [690, 910, 27, "rg"], [717, 1003, 13, "gm"], [590, 1060, 32, "rg"], [693, 1057, 30, "gg"],
    [741, 1080, 30, "gm"], [248, 1060, 27, "rg"], [292, 1110, 30, "rm"], [430, 1137, 30, "gg"], [739, 1133, 12, "rg"],
    [599, 1210, 25, "gg"], [741, 1203, 30, "rg"], [232, 1203, 21, "rg"], [453, 1257, 32, "rg"], [521, 1267, 22, "gm"],
    [203, 1240, 21, "gm"], [781, 1250, 20, "rg"], [263, 1297, 28, "rg"], [675, 1352, 30, "gg"], [723, 1350, 20, "rg"],
    [760, 1337, 21, "rg"], [790, 1303, 12, "gm"], [807, 1367, 13, "gm"], [823, 1420, 11, "gm"], [477, 1420, 30, "gg"],
    [173, 1420, 23, "rg"], [170, 1363, 12, "gm"], [295, 1497, 27, "gm"], [623, 1510, 27, "rg"],
  ];
  // 리본: [매듭 x, 매듭 y, 고리 폭(px), 매듭에서 꼬리 끝까지(px), 기울기(도)]
  const BOWS = [
    [453, 342, 93, 105, 0], [587, 417, 60, 90, 5], [370, 507, 63, 60, -5], [423, 530, 90, 135, 0], [563, 607, 95, 146, 0],
    [318, 715, 45, 70, 15], [447, 788, 107, 117, 0], [653, 773, 63, 107, 10], [520, 920, 103, 147, 0], [633, 923, 76, 150, 0],
    [262, 1085, 50, 90, 10], [373, 1097, 107, 140, 0], [580, 1133, 100, 120, 0], [670, 1180, 94, 100, 0], [337, 1347, 104, 126, 0],
    [487, 1380, 110, 120, 0], [590, 1313, 101, 125, 0], [205, 1300, 50, 120, -10], [800, 1390, 45, 60, 0],
  ];
  // 별: 가운데와 폭 (px)
  const STAR = { x: 493, y: 148, width: 200 };
  const BALL_FILES = { rg: "ball-red-gloss", rm: "ball-red-matte", gg: "ball-gold-gloss", gm: "ball-gold-matte" };
  // 부품 모델의 생김새 (모델 좌표): 볼은 공 반지름·공 가운데 높이, 리본은 고리 폭·매듭 높이·고리 아래 끝(여기부터 꼬리)·꼬리 끝
  const BALL_MODEL = { radius: 0.73, center: -0.22 }, BOW_MODEL = { width: 1.69, knot: 0.48, tails: 0.2, bottom: -0.95 };
  // 장식은 정면(레퍼런스 그대로)과, 그것을 반 바퀴 돌린 뒷면(정면과 똑같다)에 단다.
  // 정면 배치는 가장자리로 갈수록 성기므로(옆면이 빈다), 정면 가운데 띠(방향 |a| < SIDES.limit 라디안)의 장식을
  // 좌우 옆면(±90°)에 SIDES.spread 배 폭으로 한 벌씩 더 달아 둘레를 고르게 채운다
  const SIDES = { limit: 0.62, spread: 0.9 };
  // 리본을 눕히는 각도 (라디안): 레퍼런스 원뿔 옆면 기울기 (반폭 365px / 높이 1320px) 보다 조금 더
  const CONE_TILT = 0.32;
  // 레퍼런스에서 잰 고리 폭은 가려진 끝을 빼고 잰 것이라 조금 키운다
  const BOW_SCALE = 1.0, BALL_SCALE = 1.1;
  const LIGHTS = 820;
  // 밤에 볼·리본이 제 색으로 빛나는 세기 (낮에는 0)
  const NIGHT_GLOW = { ball: 0.28, bow: 0.7, velvet: 0.45 };
  // 전구 빛이 잎·장식을 비추는 범위: reach 잎까지 (m) · reachOrnament 볼·리본 가운데까지 (m) · most 여러 전구가 겹쳐도 이 배까지 · day/night 세기
  const BULB = { reach: 0.75, reachOrnament: 1.6, most: 1.2, day: 0.35, night: 1 };
  // 트리 옆 선물 상자 더미 (models/xmas-gift.glb): 트리 가운데에서 [앞(+z)에서 오른쪽으로 돈 각도(라디안), 거리(m), 높이(m), 제자리 돌림(라디안)]
  // 거리를 바꾸면 scripts/add-christmas-tree.ts 의 GIFTS 도 같이 바꾼다 (캐릭터가 상자 속으로 걸어 들어가지 않게 막는 칸)
  const GIFTS = [[0.6, 8.3, 5.7, -0.4], [0.6 + Math.PI, 8.3, 5.7, -0.4]];
  // 밤에 선물 상자가 제 색으로 빛나는 세기 (트리 전구 빛을 받는 느낌)
  const GIFT_NIGHT_GLOW = 0.35;
  // 안쪽 채움 겹: [돌림(라디안), 반지름 배율, 높이 이동(m)] — 본체 가지 층 사이 틈을 메운다
  const FILL = [[0.55, 0.9, -0.3], [1.25, 0.78, -0.15]];

  /** 0~1 사이 같은 값을 늘 내는 난수 (자리가 매번 같게) */
  function random(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }
  /** r128 은 정수로 줄여 저장한(normalized) 좌표를 getX 로 풀지 않는다 */
  function positionsOf(mesh) {
    const pos = mesh.geometry.attributes.position, arr = pos.isInterleavedBufferAttribute ? pos.data.array : pos.array;
    const k = !pos.normalized ? 1 : arr instanceof Int8Array ? 1 / 127 : arr instanceof Uint8Array ? 1 / 255 : arr instanceof Int16Array ? 1 / 32767 : arr instanceof Uint16Array ? 1 / 65535 : 1;
    return { count: pos.count, get: (i, v) => v.set(pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k).applyMatrix4(mesh.matrixWorld) };
  }

  function create(THREE, renderer, { height = 22 } = {}) {
    const root = new THREE.Group(); root.name = "christmas-tree";
    const mpp = height / (REF.base - REF.tip); // 레퍼런스 1px = mpp m
    const local = (px, py) => ({ x: (px - REF.cx) * mpp, y: (REF.base - py) * mpp });
    let disposed = false, lights = null, starGlow = null;
    const bulbGlow = { value: 0 }; // 전구 빛이 비치는 세기 (낮·밤, setNight)
    const tinted = []; // 밤에 더 밝게 빛나게 할 재질 { material, day, night }
    // 볼·별이 비칠 주변 (환경맵이 없으면 금속 볼이 검게 보인다): 따뜻한 방 + 밝은 창 몇 개
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8), new THREE.MeshBasicMaterial({ color: 0x3e3630, side: THREE.BackSide })));
    for (const [x, y, z, s, c] of [[4, 6, 6, 1.6, 0xffffff], [-6, 4, 5, 1.4, 0xfff1d8], [0, -7, 0, 8, 0x1a1512], [-3, 7, -5, 2.2, 0xffe9c4], [7, -1, 2, 1.2, 0xffd9a0], [0, 9, 0, 3, 0x9a8a78]]) {
      const panel = new THREE.Mesh(new THREE.SphereGeometry(s, 12, 8), new THREE.MeshBasicMaterial({ color: c })); panel.position.set(x, y, z); envScene.add(panel);
    }
    const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(envScene, 0.02).texture;
    pmrem.dispose(); envScene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });

    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const load = (name) => loader.loadAsync(`/models/xmas-${name}.glb`).then((g) => { g.scene.updateMatrixWorld(true); return g.scene; });
    const meshOf = (scene) => { let m = null; scene.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; };
    /** 모델의 한 메시를 월드 변환을 품은 geometry 로 (InstancedMesh 에 쓰려고). 좌표는 실수로 풀어 둔다 (노멀은 회전 없는 확대·이동이라 그대로) */
    const bake = (scene) => {
      const m = meshOf(scene), g = m.geometry.clone(), P = positionsOf(m), out = new Float32Array(P.count * 3), v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) P.get(i, v).toArray(out, i * 3);
      g.setAttribute("position", new THREE.BufferAttribute(out, 3)); g.computeBoundingSphere();
      return { geometry: g, material: m.material };
    };

    const ready = Promise.all([load("tree"), load("tree-fill"), load("star"), load("bow"), ...Object.values(BALL_FILES).map(load)]).then(([treeScene, fillScene, starScene, bowScene, ...ballScenes]) => {
      if (disposed) return;
      // ── 트리 본체: 맨 위 가지·맨 아래 가지를 레퍼런스에 맞추고, 높이마다 가지 끝이 레퍼런스 윤곽(OUTLINE)에 닿게 넓힌다.
      // 밑동 줄기는 땅에 묻히고, 맨 위 가지보다 높은 줄기 끝은 별 받침 속으로 들어간다
      const treeMesh = meshOf(treeScene), P = positionsOf(treeMesh), v = new THREE.Vector3(), NY = 56, NT = 36;
      let top = -Infinity, maxR = 0, bottom = Infinity;
      for (let i = 0; i < P.count; i++) { P.get(i, v); maxR = Math.max(maxR, Math.hypot(v.x, v.z)); }
      for (let i = 0; i < P.count; i++) { P.get(i, v); const r = Math.hypot(v.x, v.z); if (r > maxR * 0.5) bottom = Math.min(bottom, v.y); if (r > maxR * 0.08) top = Math.max(top, v.y); }
      const S = height / (top - bottom), binOf = (y) => Math.max(0, Math.min(NY - 1, Math.floor((y / height) * NY)));
      const reach = new Float32Array(NY); // 높이 칸마다 가장 먼 가지 끝 (m)
      for (let i = 0; i < P.count; i++) { P.get(i, v); const j = binOf((v.y - bottom) * S); reach[j] = Math.max(reach[j], Math.hypot(v.x, v.z) * S); }
      const widen = new Float32Array(NY);
      for (let j = 0; j < NY; j++) {
        let sum = 0, n = 0; for (let k = Math.max(0, j - 1); k <= Math.min(NY - 1, j + 1); k++) { sum += reach[k]; n++; }
        // 꼭대기 줄기 끝은 원래 굵기 그대로 (넓히면 잎 덩어리 기둥처럼 보인다)
        widen[j] = Math.max(0.5, Math.min(j > NY * 0.9 ? 1 : 2, (outline(REF.base - ((j + 0.5) / NY) * height / mpp) * mpp) / Math.max(0.05, sum / n)));
      }
      const widenAt = (y) => { const f = Math.max(0, Math.min(NY - 1.001, (y / height) * NY - 0.5)), j = Math.floor(f); return widen[j] + (widen[j + 1] - widen[j]) * (f - j); };
      const treeGeo = treeMesh.geometry.clone(), out = new Float32Array(P.count * 3), prof = new Float32Array(NY * NT);
      for (let i = 0; i < P.count; i++) {
        P.get(i, v); const y = (v.y - bottom) * S, k = S * widenAt(y), x = v.x * k, z = v.z * k;
        out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
        if (y < 0 || y >= height) continue;
        // 겉면 반지름 지도: 높이 NY칸 × 방향 NT칸마다 가장 바깥 가지까지
        const c = binOf(y) * NT + Math.floor(((Math.atan2(x, z) / (2 * Math.PI)) + 1) % 1 * NT) % NT;
        prof[c] = Math.max(prof[c], Math.hypot(x, z));
      }
      treeGeo.setAttribute("position", new THREE.BufferAttribute(out, 3)); treeGeo.computeBoundingSphere(); treeGeo.computeBoundingBox();
      const treeBody = new THREE.Mesh(treeGeo, treeMesh.material); treeBody.name = "christmas-tree-body";
      // 칸 둘레를 고르게: 전구·속 원뿔은 둘레 평균(MEAN), 장식은 잎에 묻히지 않게 둘레 평균과 최댓값의 가운데(OUTER)
      const MEAN = new Float32Array(NY * NT), OUTER = new Float32Array(NY * NT);
      for (let j = 0; j < NY; j++) for (let t = 0; t < NT; t++) {
        let sum = 0, n = 0, most = 0;
        for (let dj = -1; dj <= 1; dj++) for (let dt = -1; dt <= 1; dt++) { const jj = j + dj; if (jj < 0 || jj >= NY) continue; const r = prof[jj * NT + (t + dt + NT) % NT]; sum += r; n++; most = Math.max(most, r); }
        MEAN[j * NT + t] = sum / n; OUTER[j * NT + t] = (sum / n + most) / 2;
      }
      /** 높이 y(m)·방향 a(라디안, 0 = +Z 정면)의 겉면 반지름 (m). outer: 장식을 얹는 겉면 */
      const surface = (y, a, outer = false) => {
        const R = outer ? OUTER : MEAN;
        const fy = Math.max(0, Math.min(NY - 1.001, (y / height) * NY - 0.5)), j = Math.floor(fy), u = fy - j;
        const ft = (((a / (2 * Math.PI)) % 1) + 1) % 1 * NT - 0.5, t0 = Math.floor(ft), w = ft - t0, ta = (t0 + NT) % NT, tb = (t0 + 1) % NT;
        const r0 = R[j * NT + ta] * (1 - w) + R[j * NT + tb] * w, r1 = R[(j + 1) * NT + ta] * (1 - w) + R[(j + 1) * NT + tb] * w;
        return r0 * (1 - u) + r1 * u;
      };
      /** 정면에서 (x, y) 에 보이는 겉면에서 inset 만큼 안쪽 자리를 정면·뒷면·(가운데 띠면) 좌우 옆면에 하나씩.
       *  [{ pos, face: 그 면의 방향, a: 면 안에서의 방향 }] */
      const copiesOf = (x, y, inset = 0) => {
        const { a, front } = onSurface(x, y, inset), out = [{ pos: front, face: 0, a }, { pos: new THREE.Vector3(-front.x, y, -front.z), face: Math.PI, a }];
        if (Math.abs(a) < SIDES.limit) for (const face of [Math.PI / 2, -Math.PI / 2]) {
          const at = face + a * SIDES.spread, r = Math.max(0.05, surface(y, at, true) - inset);
          out.push({ pos: new THREE.Vector3(Math.sin(at) * r, y, Math.cos(at) * r), face, a: a * SIDES.spread });
        }
        return out;
      };
      /** 정면에서 (x, y) 에 보이는 겉면에서 inset 만큼 안쪽 자리(front)와 그 방향 a */
      const onSurface = (x, y, inset = 0) => {
        let a = 0;
        for (let k = 0; k < 4; k++) a = Math.asin(Math.max(-0.97, Math.min(0.97, x / Math.max(0.05, surface(y, a, true)))));
        const r = Math.max(Math.abs(x), surface(y, a, true) - inset);
        return { a, front: new THREE.Vector3(x, y, Math.sqrt(Math.max(0, r * r - x * x))) };
      };
      const needles = needleTexture(THREE);
      const lit = []; // 전구 빛을 받는 것: 잎 메시 { mesh } · 장식 { mesh, centers: 인스턴스마다 공 가운데·매듭 자리 }
      const foliage = (material, shade) => {
        material.metalness = 0; material.roughness = 1; material.metalnessMap = null; material.color.setScalar(shade);
        material.emissiveMap = material.map; material.emissive.setRGB(1, 0.72, 0.3); material.needsUpdate = true;
        needleDetail(material, needles); bulbLight(material, bulbGlow, true); srgbOutput(material, "xmas-foliage");
        tinted.push({ material, day: 0.1 * shade, night: 0.32 * shade });
      };
      foliage(treeMesh.material, 1);
      treeBody.castShadow = true; treeBody.receiveShadow = true;
      root.add(treeBody); treeMesh.geometry.dispose(); lit.push({ mesh: treeBody });
      // 채움 겹: 같은 나무(가벼운 판)를 본체와 똑같이 맞춘 뒤 돌리고 조금 작게
      const fillMesh = meshOf(fillScene), F = positionsOf(fillMesh), fillOut = new Float32Array(F.count * 3), fillGeo = fillMesh.geometry.clone();
      for (let i = 0; i < F.count; i++) { F.get(i, v); const y = (v.y - bottom) * S, k = S * widenAt(y); fillOut[i * 3] = v.x * k; fillOut[i * 3 + 1] = y; fillOut[i * 3 + 2] = v.z * k; }
      fillGeo.setAttribute("position", new THREE.BufferAttribute(fillOut, 3)); fillGeo.computeBoundingSphere(); fillMesh.geometry.dispose();
      foliage(fillMesh.material, 0.8);
      FILL.forEach(([turn, scale, lift], n) => {
        // 겹마다 전구 빛 받는 정도가 달라 geometry 를 따로 둔다
        const layer = new THREE.Mesh(n ? fillGeo.clone() : fillGeo, fillMesh.material); layer.rotation.y = turn; layer.scale.set(scale, 1, scale); layer.position.y = lift;
        layer.receiveShadow = true; root.add(layer); lit.push({ mesh: layer });
      });
      // 가지 사이 틈으로 뒤가 비치지 않게 속을 어두운 초록 원뿔로 채운다
      const core = [];
      for (let j = 0; j <= NY; j++) { const y = (j / NY) * height * 0.9; let r = 0; for (let t = 0; t < NT; t++) r += surface(y, (t / NT) * 2 * Math.PI); core.push(new THREE.Vector2(Math.max(0.02, (r / NT) * 0.6), y)); }
      core.push(new THREE.Vector2(0, height * 0.9));
      const coreMesh = new THREE.Mesh(new THREE.LatheGeometry(core, 24), new THREE.MeshLambertMaterial({ color: 0x030803 }));
      coreMesh.receiveShadow = true; root.add(coreMesh);

      // ── 별: 줄기 끝에 꽂는다
      const star = starScene, starBox = new THREE.Box3().setFromObject(star), starSize = starBox.getSize(new THREE.Vector3());
      const starScale = (STAR.width * mpp) / starSize.x, starAt = local(STAR.x, STAR.y);
      star.scale.setScalar(starScale);
      star.position.set(starAt.x - ((starBox.min.x + starBox.max.x) / 2) * starScale, starAt.y - ((starBox.min.y + starBox.max.y) / 2) * starScale, 0);
      star.traverse((o) => {
        if (!o.isMesh) return;
        o.material.envMap = env; o.material.metalness = 0; o.material.roughness = 0.7; o.material.color.setScalar(0.86);
        o.material.emissiveMap = o.material.map; o.material.emissive.setRGB(1, 0.9, 0.75); o.material.needsUpdate = true;
        tinted.push({ material: o.material, day: 0.03, night: 0.6 }); srgbOutput(o.material, "xmas-star");
      });
      root.add(star);
      starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(THREE), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
      starGlow.scale.setScalar(STAR.width * mpp * 0.9); starGlow.position.set(starAt.x, starAt.y - STAR.width * mpp * 0.05, STAR.width * mpp * 0.15);
      root.add(starGlow);

      // ── 볼: 종류마다 InstancedMesh 하나. 정면 자리 + 반 바퀴 돈 뒤쪽 자리
      // 장식·전구는 트리 전체에 흩어져 있어, 화면 밖 판정은 트리 전체를 감싸는 구로 한다
      const place = new THREE.Object3D(), rnd = random(11), whole = new THREE.Sphere(new THREE.Vector3(0, height / 2, 0), height * 0.62);
      const cullAsTree = (object) => { object.geometry.boundingSphere = whole.clone(); object.frustumCulled = true; };
      Object.keys(BALL_FILES).forEach((kind, i) => {
        const list = BALLS.filter((b) => b[3] === kind); if (!list.length) return;
        const { geometry, material } = bake(ballScenes[i]);
        material.envMap = env; material.envMapIntensity = 1.4; material.needsUpdate = true; bulbLight(material, bulbGlow, false); srgbOutput(material, "xmas-ball");
        // 밤에도 색이 보이게 제 색으로 은은하게 빛난다 (트리 전구에 비친 것처럼)
        material.emissiveMap = material.map; material.emissive.setRGB(1, 0.85, 0.7); tinted.push({ material, day: 0, night: NIGHT_GLOW.ball });
        if (kind[0] === "g") material.color.setRGB(1, 0.94, 0.78); // 텍스처 골드가 베이지에 가까워 금빛을 진하게
        const spots = list.flatMap(([px, py, pr]) => { const { x, y } = local(px, py), r = pr * BALL_SCALE * mpp; return copiesOf(x, y, r * 0.4).map((c) => ({ ...c, s: r / BALL_MODEL.radius })); });
        const mesh = new THREE.InstancedMesh(geometry, material, spots.length), centers = spots.map((c) => c.pos);
        spots.forEach(({ pos, s }, n) => {
          place.position.copy(pos).y -= BALL_MODEL.center * s;
          place.rotation.set(0, rnd() * Math.PI * 2, 0); place.scale.setScalar(s); place.updateMatrix();
          mesh.setMatrixAt(n, place.matrix);
        });
        cullAsTree(mesh); root.add(mesh); lit.push({ mesh, centers });
      });

      // ── 리본: 꼬리 길이가 제각각이라 매듭 아래만 늘인 모양 몇 가지(STRETCH 칸)로 나눠 InstancedMesh 로
      // 리본은 두 가지를 번갈아 단다: 짝수 번째는 코드로 만든 금선 벨벳 리본(velvetBow), 홀수 번째는 Meshy 리본. 같은 리본의 앞·뒤·옆 복제는 같은 종류
      const bow = bake(bowScene), velvet = velvetBow(THREE, { gold: true }), STRETCH = 0.25, groups = new Map();
      BOWS.forEach((b, i) => {
        const want = ((b[3] / b[2]) * BOW_MODEL.width - (BOW_MODEL.knot - BOW_MODEL.tails)) / (BOW_MODEL.tails - BOW_MODEL.bottom), k = Math.max(1, Math.round(want / STRETCH) * STRETCH);
        const kind = i % 2 ? "meshy" : "velvet", key = kind + ":" + k;
        if (!groups.has(key)) groups.set(key, { kind, k, list: [] }); groups.get(key).list.push(b);
      });
      bow.material.envMap = env; bow.material.envMapIntensity = 0.35; bow.material.metalness = 0; bow.material.color.setRGB(0.74, 0.5, 0.54); bow.material.needsUpdate = true; bulbLight(bow.material, bulbGlow, false); velvetShade(bow.material); srgbOutput(bow.material, "xmas-bow");
      bow.material.emissiveMap = bow.material.map; bow.material.emissive.setRGB(1, 0.8, 0.7); tinted.push({ material: bow.material, day: 0, night: NIGHT_GLOW.bow });
      velvet.material.envMap = env; velvet.material.envMapIntensity = 1; bulbLight(velvet.material, bulbGlow, false); velvetShade(velvet.material); srgbOutput(velvet.material, "xmas-velvet-bow");
      velvet.material.emissiveMap = velvet.material.map; velvet.material.emissive.setRGB(1, 1, 1); tinted.push({ material: velvet.material, day: 0, night: NIGHT_GLOW.velvet });
      for (const { kind, k, list } of groups.values()) {
        const source = kind === "velvet" ? velvet : bow, g = source.geometry.clone(), pos = g.attributes.position, from = BOW_MODEL.tails;
        for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < from) pos.setY(i, from + (y - from) * k); }
        pos.needsUpdate = true; g.computeBoundingSphere();
        const spots = list.flatMap(([px, py, w, , roll]) => { const { x, y } = local(px, py), s = (w * BOW_SCALE * mpp) / BOW_MODEL.width; return copiesOf(x, y, -s * 0.12).map((c) => ({ ...c, s, roll })); });
        const mesh = new THREE.InstancedMesh(g, source.material, spots.length), centers = spots.map((c) => c.pos);
        spots.forEach(({ pos, face, a, s, roll }, n) => {
          // 가장자리 리본도 옆으로 돌아 얇게 보이지 않게, 겉면 방향보다 덜 돌려 그 면의 앞을 보게 한다.
          // 꼬리가 잎 속에 묻히지 않게 원뿔 경사(CONE_TILT)만큼 아래를 바깥으로 눕힌다
          place.position.copy(pos).y -= BOW_MODEL.knot * s;
          place.rotation.set(-CONE_TILT, face + a * 0.35, (roll * Math.PI) / 180, "YXZ"); place.scale.setScalar(s); place.updateMatrix();
          mesh.setMatrixAt(n, place.matrix);
        });
        cullAsTree(mesh); mesh.castShadow = true; root.add(mesh); lit.push({ mesh, centers });
      }

      // ── 전구: 겉면(조금 안쪽까지)에 고르게. 넓은 아래쪽일수록 많이
      const lr = random(29), lp = new Float32Array(LIGHTS * 3), phase = new Float32Array(LIGHTS), speed = new Float32Array(LIGHTS), size = new Float32Array(LIGHTS);
      for (let i = 0; i < LIGHTS; i++) {
        let y; do { y = lr() * height * 0.97; } while (lr() > surface(y, 0) / (REF.halfWidth * mpp));
        const a = lr() * Math.PI * 2, r = surface(y, a) * (0.9 + lr() * 0.12);
        lp.set([Math.sin(a) * r, y, Math.cos(a) * r], i * 3);
        phase[i] = lr() * 100; speed[i] = 0.6 + lr() * 2.2; size[i] = 0.7 + lr() * 0.6;
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute("position", new THREE.BufferAttribute(lp, 3)); lg.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
      lg.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1)); lg.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
      lights = new THREE.Points(lg, lightMaterial(THREE, mpp * 88));
      cullAsTree(lights); lights.renderOrder = 3; lights.raycast = () => {};
      lights.onBeforeRender = (r, scene, camera) => {
        const u = lights.material.uniforms, h = r.getDrawingBufferSize(SIZE).y;
        u.uPx.value = (h / 2) * camera.projectionMatrix.elements[5]; u.uOrtho.value = camera.isOrthographicCamera ? 1 : 0;
      };
      root.add(lights);

      // ── 전구 빛이 비치는 곳: 전구를 실제 조명으로 켜면 수백 개라 무거우므로, 불러올 때 한 번만
      // 잎 정점마다·장식마다 BULB.reach m 안의 전구 빛을 거리만큼 줄여 모아(aBulb) 두고, 셰이더가 그만큼 따뜻하게 밝힌다.
      // 장식은 빛이 오는 쪽(aBulbDir)을 함께 두어 전구 쪽 면이 밝고, 유광 볼에는 전구가 비친 반짝임이 맺힌다
      const grid = new Map(), cellOf = (x) => Math.floor(x / BULB.reach), key = (i, j, k) => (i + 64) * 16384 + (j + 64) * 128 + (k + 64);
      for (let i = 0; i < LIGHTS; i++) { const k = key(cellOf(lp[i * 3]), cellOf(lp[i * 3 + 1]), cellOf(lp[i * 3 + 2])); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
      /** (x, y, z) 에 닿는 전구 빛 합. dir 이 있으면 빛이 오는 쪽을 더해 둔다 */
      const gather = (x, y, z, reach, dir) => {
        let sum = 0; const ci = cellOf(x), cj = cellOf(y), ck = cellOf(z), span = Math.ceil(reach / BULB.reach);
        for (let i = ci - span; i <= ci + span; i++) for (let j = cj - span; j <= cj + span; j++) for (let k = ck - span; k <= ck + span; k++) {
          for (const b of grid.get(key(i, j, k)) || []) {
            const dx = lp[b * 3] - x, dy = lp[b * 3 + 1] - y, dz = lp[b * 3 + 2] - z, d = Math.hypot(dx, dy, dz); if (d >= reach) continue;
            const w = (1 - d / reach) ** 3; sum += w; if (dir && d > 1e-4) dir.x += (dx / d) * w, dir.y += (dy / d) * w, dir.z += (dz / d) * w;
          }
        }
        return Math.min(BULB.most, sum);
      };
      for (const { mesh, centers } of lit) {
        if (!centers) {
          mesh.updateMatrix(); const pos = mesh.geometry.attributes.position, glow = new Float32Array(pos.count);
          for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix); glow[i] = gather(v.x, v.y, v.z, BULB.reach); }
          mesh.geometry.setAttribute("aBulb", new THREE.BufferAttribute(glow, 1));
          continue;
        }
        const glow = new Float32Array(centers.length), dirs = new Float32Array(centers.length * 3), dir = new THREE.Vector3();
        centers.forEach((c, i) => {
          dir.set(0, 0, 0); glow[i] = gather(c.x, c.y, c.z, BULB.reachOrnament, dir);
          if (dir.lengthSq() < 1e-6) dir.set(c.x, 0, c.z); dir.normalize().toArray(dirs, i * 3);
        });
        mesh.geometry.setAttribute("aBulb", new THREE.InstancedBufferAttribute(glow, 1)); mesh.geometry.setAttribute("aBulbDir", new THREE.InstancedBufferAttribute(dirs, 3));
      }
      setNight(0, 0);
    });
    // ── 선물 상자: 트리와 따로 불러온다 (늦게 와도 트리는 먼저 보인다). 바닥을 땅에 붙이고 높이를 맞춘다
    const gifts = load("gift").then((scene) => {
      if (disposed) return;
      const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3());
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        const m = o.material; m.envMap = env; m.envMapIntensity = 0.6; srgbOutput(m, "xmas-gift");
        if (m.map) { m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1); tinted.push({ material: m, day: 0, night: GIFT_NIGHT_GLOW }); }
      });
      GIFTS.forEach(([angle, dist, tall, turn], i) => {
        const k = tall / size.y, gift = i ? scene.clone() : scene, holder = new THREE.Group();
        gift.scale.setScalar(k); gift.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
        holder.add(gift); holder.name = "christmas-gift"; holder.position.set(Math.sin(angle) * dist, 0, Math.cos(angle) * dist); holder.rotation.y = angle + turn;
        root.add(holder);
      });
      setNight(0, 0);
    });
    const SIZE = new THREE.Vector2();
    function setNight(time, night) {
      for (const { material, day, night: n } of tinted) material.emissiveIntensity = day + (n - day) * night;
      if (lights) { lights.material.uniforms.uTime.value = time; lights.material.uniforms.uNight.value = night; }
      if (starGlow) starGlow.material.opacity = 0.12 + 0.7 * night;
      bulbGlow.value = BULB.day + (BULB.night - BULB.day) * night;
    }
    return {
      root, ready: Promise.all([ready, gifts]), local, REF,
      update(time, night = 0) { setNight(time, night); },
      dispose() {
        disposed = true;
        const geometries = new Set(), materials = new Set(), textures = new Set([env]);
        root.traverse((o) => { if (o.geometry) geometries.add(o.geometry); if (o.isInstancedMesh) o.dispose?.(); for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) materials.add(m); });
        materials.forEach((m) => { Object.values(m).forEach((v) => { if (v?.isTexture) textures.add(v); }); m.dispose(); });
        geometries.forEach((g) => g.dispose()); textures.forEach((t) => t.dispose());
        if (root.parent) root.parent.remove(root);
      },
    };
  }

  // Meshy 트리 텍스처는 얼룩진 초록뿐이라, 레퍼런스의 전나무 바늘 결을 따로 그린다:
  // 줄기 양옆으로 바늘이 난 잔가지를 이어 붙는(타일) 그림으로 그리고, 잎 표면에 월드 좌표 세 방향 투영(NEEDLE_TILE m 마다 반복)으로 입힌다.
  // 원래 텍스처의 밝기는 그대로 살려 가지 덩어리의 명암이 남는다
  const NEEDLE_TILE = 6;
  function needleTexture(THREE) {
    const N = 512, c = document.createElement("canvas"); c.width = c.height = N; const g = c.getContext("2d"), rnd = random(5);
    g.fillStyle = "#071407"; g.fillRect(0, 0, N, N); g.lineCap = "round";
    const line = (x0, y0, x1, y1, w, color) => { g.strokeStyle = color; g.lineWidth = w; for (const dx of [-N, 0, N]) for (const dy of [-N, 0, N]) { g.beginPath(); g.moveTo(x0 + dx, y0 + dy); g.lineTo(x1 + dx, y1 + dy); g.stroke(); } };
    for (let k = 0; k < 190; k++) {
      const x = rnd() * N, y = rnd() * N, a = rnd() * Math.PI * 2, len = 50 + rnd() * 70, light = 0.4 + rnd() * 0.6, dx = Math.cos(a), dy = Math.sin(a);
      line(x, y, x + dx * len, y + dy * len, 2, "#3a2a14");
      for (let t = 4; t < len; t += 3.2) {
        const f = t / len, px = x + dx * t, py = y + dy * t, nl = (9 + rnd() * 6) * (1 - f * 0.35);
        const r = Math.round(24 + (48 + 100 * f) * light), gg = Math.round(48 + (70 + 75 * f) * light), b = Math.round(14 + 22 * light * f);
        for (const side of [-1, 1]) { const na = a + side * (0.85 + rnd() * 0.25); line(px, py, px + Math.cos(na) * nl, py + Math.sin(na) * nl, 1.6, `rgb(${r},${gg},${b})`); }
      }
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
  }
  // 공원 화면은 툰 재질에 맞춰 출력 색 변환(sRGB)을 끄고 그린다. 그대로 두면 텍스처 재질(Meshy)이 어둡게 나오므로
  // 트리 재질만 스스로 sRGB 로 내보낸다 (강아지 dog.js 와 같은 방법). key: 셰이더 묶음 이름 (바꾼 셰이더가 다르면 달라야 한다)
  function srgbOutput(material, key) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace("#include <encodings_fragment>", "gl_FragColor = LinearTosRGB(gl_FragColor);");
    };
    material.customProgramCacheKey = () => key;
    material.needsUpdate = true;
  }
  // 전구 빛 받기 (aBulb · aBulbDir, 위 '전구 빛이 비치는 곳'). needle: 잎이면 바늘 색을 노랗게 밝히고, 장식이면 전구 쪽 면과 반짝임
  function bulbLight(material, glow, needle) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.uBulb = glow;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
          attribute float aBulb; varying float vBulb;${needle ? "" : " attribute vec3 aBulbDir; varying vec3 vBulbDir;"}`)
        .replace("#include <fog_vertex>", `#include <fog_vertex>
          vBulb = aBulb;${needle ? "" : " vBulbDir = normalize(mat3(modelViewMatrix) * aBulbDir);"}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform float uBulb; varying float vBulb;${needle ? "" : " varying vec3 vBulbDir;"}`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          ${needle ? "totalEmissiveRadiance += needle * vec3(2.6, 2.0, 0.7) * vBulb * uBulb;" : `{
            float facing = 0.25 + 0.75 * max(dot(normal, vBulbDir), 0.0);
            vec3 halfDir = normalize(vBulbDir + normalize(vViewPosition));
            float shine = pow(max(dot(normal, halfDir), 0.0), 70.0) * (1.0 - roughnessFactor) * 4.0;
            totalEmissiveRadiance += (diffuseColor.rgb * facing * 0.9 + vec3(shine)) * vec3(1.0, 0.75, 0.38) * vBulb * uBulb;
          }`}`);
    };
    material.needsUpdate = true;
  }
  // 리본 벨벳 음영: 비스듬히 보이는 면(고리 안쪽·접힌 곳)일수록 어둡게, 정면으로 보이는 볼록한 면은 살짝 밝게 → 주름이 또렷해진다
  function velvetShade(material) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        { float facing = max(dot(normal, normalize(vViewPosition)), 0.0);
          float fold = mix(0.42, 1.15, smoothstep(0.05, 0.85, facing));
          diffuseColor.rgb *= fold; totalEmissiveRadiance *= fold; }`);
    };
    material.needsUpdate = true;
  }
  function needleDetail(material, needles) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNeedles = { value: needles };
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vNeedlePos; varying vec3 vNeedleNormal;")
        .replace("#include <fog_vertex>", "#include <fog_vertex>\nvNeedlePos = (modelMatrix * vec4(transformed, 1.0)).xyz; vNeedleNormal = normalize(mat3(modelMatrix) * objectNormal);");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uNeedles; varying vec3 vNeedlePos; varying vec3 vNeedleNormal;")
        .replace("#include <map_fragment>", `#include <map_fragment>
          vec3 nw = pow(abs(normalize(vNeedleNormal)), vec3(4.0)); nw /= nw.x + nw.y + nw.z;
          vec3 p = vNeedlePos / ${NEEDLE_TILE.toFixed(2)};
          vec3 needle = texture2D(uNeedles, p.zy).rgb * nw.x + texture2D(uNeedles, p.xz).rgb * nw.y + texture2D(uNeedles, p.xy).rgb * nw.z;
          diffuseColor.rgb = needle * (0.3 + 1.3 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));`);
    };
    material.needsUpdate = true;
  }
  // ── 벨벳 리본 (코드로 만든다). 레퍼런스 리본처럼 납작하고 넓은 천 띠: 위로 들린 고리 둘 · 주름 잡힌 매듭 · 곧게 늘어지다 살짝 비틀린 꼬리 둘(끝은 V 컷).
  // 띠마다 가운데 선을 따라 천을 펴고, uv 는 u = 길이 0..1, v = 폭 0..1 (셰이더가 폭 가장자리를 안다). 크기·기준은 Meshy 리본 모델(BOW_MODEL)과 같다: 폭 1.69 · 매듭 높이 0.48 · 꼬리 끝 -0.95 · 앞 +Z
  const RIBBON = {
    // [가운데 선 점들, 폭 방향 점들(가운데 선과 같은 수, 직각이 아니어도 된다), 폭(u 따라: 시작·가운데·끝)]
    // 고리: 매듭에서 위쪽 띠로 나가 둥근 끝을 돌아 아래쪽 띠로 돌아온다 (가운데가 뚫려 안면이 보인다). 끝이 위로 LOOP_LIFT 만큼 들린다
    loop: (side) => {
      const line = [], across = [], lift = 0.2, cx = 0.45, cy = 0.55, rx = 0.41, ry = 0.15;
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2, x = cx - rx * Math.cos(a), y = cy + ry * Math.sin(a), z = 0.12 * Math.sin(a) + 0.03;
        const ox = x - 0.05, oy = y - 0.5; // 매듭 쪽을 축으로 끝을 들어 올린다
        line.push([(0.05 + ox * Math.cos(lift) - oy * Math.sin(lift)) * side, 0.5 + ox * Math.sin(lift) + oy * Math.cos(lift), z]);
        across.push([0, 0.72, -0.7]);
      }
      return [line, across, [0.19, 0.52, 0.19]];
    },
    tail: (side) => side < 0
      ? [[[-0.05, 0.44, 0.05], [-0.17, 0.2, 0.08], [-0.34, -0.17, 0.07], [-0.5, -0.56, 0.04], [-0.64, -0.95, 0.01]], [[1, 0.1, 0.35], [1, 0.38, 0.3], [1, 0.42, -0.3], [1, 0.4, 0.15], [1, 0.4, 0.4]], [0.2, 0.34, 0.35]]
      : [[[0.06, 0.44, 0.04], [0.12, 0.16, 0.07], [0.16, -0.24, 0.08], [0.2, -0.6, 0.05], [0.24, -0.95, 0.03]], [[1, -0.02, -0.35], [1, -0.1, -0.15], [1, -0.12, 0.35], [1, -0.1, 0.05], [1, -0.1, -0.35]], [0.2, 0.33, 0.34]],
  };
  /** 띠 하나를 편다. pleat: 매듭 쪽 주름 깊이 · wave: 천 물결 · notch: 끝 V 컷 깊이 */
  function ribbonStrip(THREE, [line, across, widths], { rows = 48, cols = 10, pleat = 0, wave = 0, notch = 0, closed = false } = {}) {
    const curve = new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(...p)), closed), dirs = new THREE.CatmullRomCurve3(across.map((p) => new THREE.Vector3(...p)), closed);
    const pos = [], uv = [], index = [], t = new THREE.Vector3(), w = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i <= rows; i++) {
      const u = i / rows; curve.getPointAt(u, c); curve.getTangentAt(u, t); dirs.getPoint(u, w);
      w.addScaledVector(t, -w.dot(t)).normalize(); n.crossVectors(t, w).normalize();
      const width = u < 0.5 ? widths[0] + (widths[1] - widths[0]) * Math.sin(u * Math.PI) : widths[2] + (widths[1] - widths[2]) * Math.sin(u * Math.PI);
      const ends = closed ? 0 : 1 - Math.sin(u * Math.PI); // 매듭에 가까울수록 1
      for (let j = 0; j <= cols; j++) {
        const v = j / cols, across = v - 0.5;
        p.copy(c).addScaledVector(w, across * width)
          .addScaledVector(n, pleat * ends ** 2 * Math.sin(v * Math.PI * 4) + wave * Math.sin(u * 9 + v * 2.5) * (1 - ends) + 0.04 * width * (1 - 4 * across * across)); // 천이 가운데로 살짝 볼록
        if (notch && i === rows) p.addScaledVector(t, -notch * (1 - Math.abs(across) * 2));
        else if (notch && i === rows - 1) p.addScaledVector(t, -notch * 0.5 * (1 - Math.abs(across) * 2));
        pos.push(p.x, p.y, p.z); uv.push(u, v);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + cols + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
    return { pos, uv, index };
  }
  // 벨벳 천 그림 (레퍼런스 리본 사진처럼): 눌린 벨벳의 크고 작은 밝고 어두운 얼룩(길이 방향으로 길쭉) + 아주 옅은 털 결 + 고운 섬유 점.
  // 가로 = 띠 길이(u), 세로 = 폭(v). 가장자리를 짙게 하는 건 셰이더가 한다
  function velvetTexture(THREE) {
    const W = 512, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), img = g.createImageData(W, H), rnd = random(17);
    const lattice = (n) => Array.from({ length: n * n }, () => rnd());
    const layers = [[lattice(64), 5, 2, 0.6], [lattice(64), 11, 3, 0.32], [lattice(64), 28, 5, 0.14]]; // [격자, 가로 칸, 세로 칸, 세기] — 길이 방향으로 길쭉한 얼룩
    const noise = ([grid, nx, ny], x, y) => {
      const fx = (x / W) * nx, fy = (y / H) * ny, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i, j) => grid[(((j % ny) + ny) % ny) * 64 + (((i % nx) + nx) % nx)];
      return at(x0, y0) * (1 - sx) * (1 - sy) + at(x0 + 1, y0) * sx * (1 - sy) + at(x0, y0 + 1) * (1 - sx) * sy + at(x0 + 1, y0 + 1) * sx * sy;
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let crush = 0; for (const l of layers) crush += (noise(l, x, y) - 0.5) * l[3];
      const streak = Math.sin((y / H) * Math.PI * 9 + noise(layers[1], x, y) * 6) * 0.012, fiber = (rnd() - 0.5) * 0.06;
      const k = Math.max(0.3, 1 + crush * 1.5 + streak + fiber), i = (y * W + x) * 4;
      // 밝은 곳은 붉은빛이 살짝 분홍으로, 어두운 곳은 와인색으로
      img.data[i] = Math.min(255, 128 * k + (k > 1 ? 30 * (k - 1) : 0)); img.data[i + 1] = Math.min(255, 14 * k * k + (k > 1 ? 18 * (k - 1) : 0)); img.data[i + 2] = Math.min(255, 26 * k * k); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
  }
  /** 벨벳 리본 geometry 와 재질. gold: 폭 가장자리 얇은 금선 */
  function velvetBow(THREE, { gold = false } = {}) {
    const parts = [
      ribbonStrip(THREE, RIBBON.tail(-1), { pleat: 0.012, wave: 0.018, notch: 0.13 }), ribbonStrip(THREE, RIBBON.tail(1), { pleat: 0.012, wave: 0.018, notch: 0.13 }),
      ribbonStrip(THREE, RIBBON.loop(-1), { rows: 64, pleat: 0.03, wave: 0.006 }), ribbonStrip(THREE, RIBBON.loop(1), { rows: 64, pleat: 0.03, wave: 0.006 }),
      // 매듭: 고리·꼬리를 모아 감싼 짧은 띠 (Y 축 둘레를 한 바퀴)
      ribbonStrip(THREE, [Array.from({ length: 8 }, (_, k) => { const a = (k / 8) * Math.PI * 2; return [Math.sin(a) * 0.13, 0.5, Math.cos(a) * 0.1 + 0.05]; }), Array.from({ length: 8 }, () => [0, 1, 0]), [0.26, 0.28, 0.26]], { rows: 32, cols: 8, pleat: 0, wave: 0.012, closed: true }),
    ];
    const pos = [], uv = [], index = [];
    for (const part of parts) { const base = pos.length / 3; pos.push(...part.pos); uv.push(...part.uv); index.push(...part.index.map((i) => i + base)); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({ map: velvetTexture(THREE), roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vRibbon;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvRibbon = uv;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vRibbon;")
        // 벨벳: 폭 가장자리로 갈수록 짙은 와인색, 고운 결(털 방향 잔무늬)
        .replace("#include <color_fragment>", `#include <color_fragment>
          float ribbonEdge = abs(vRibbon.y - 0.5) * 2.0;
          diffuseColor.rgb *= mix(1.0, 0.42, smoothstep(0.45, 1.0, ribbonEdge));
          ${gold ? "float ribbonGold = smoothstep(0.84, 0.88, ribbonEdge); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.5, 0.16), ribbonGold);" : ""}`)
        .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
          ${gold ? "metalnessFactor = mix(metalnessFactor, 1.0, ribbonGold); roughnessFactor = mix(roughnessFactor, 0.32, ribbonGold);" : ""}`)
        // 벨벳 광택: 비스듬히 보이는 면(천이 돌아 나가는 곳)에 붉은 빛이 은은하게 돈다. 정면으로 보이는 면은 그대로
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          { float facing = abs(dot(normal, normalize(vViewPosition)));
            totalEmissiveRadiance += diffuseColor.rgb * pow(1.0 - facing, 2.5) * 0.2 ${gold ? "* (1.0 - ribbonGold)" : ""}; }`);
    };
    material.customProgramCacheKey = () => (gold ? "velvet-bow-gold" : "velvet-bow");
    return { geometry, material };
  }
  function glowTexture(THREE) {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,246,220,1)"); gr.addColorStop(0.35, "rgba(255,214,150,.45)"); gr.addColorStop(1, "rgba(255,190,110,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  // 전구 한 알: 흰 심 + 노란 번짐 + 가끔 반짝일 때 십자 빛살. 더해 그리기(Additive)라 겹칠수록 밝다
  // size: 번짐까지 지름 (m)
  function lightMaterial(THREE, size) {
    return new THREE.ShaderMaterial({
      // 안개 속에서는 흐려진다 (더해 그리기라 안개 색으로 섞지 않고 밝기만 줄인다)
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uPx: { value: 500 }, uOrtho: { value: 0 }, uSize: { value: size } }]),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      vertexShader: `
        attribute float aPhase; attribute float aSpeed; attribute float aSize;
        uniform float uTime; uniform float uNight; uniform float uPx; uniform float uOrtho; uniform float uSize;
        varying float vGlow; varying float vSpark; varying float vDepth;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv; vDepth = -mv.z;
          float t = uTime * aSpeed + aPhase;
          vGlow = 0.62 + 0.38 * sin(t);                              // 천천히 밝아졌다 어두워졌다
          vSpark = pow(max(0.0, sin(t * 0.37 + aPhase * 1.7)), 28.0); // 가끔 번쩍
          float s = uSize * aSize * (1.0 + 0.6 * vSpark) * (0.9 + 0.1 * uNight);
          gl_PointSize = clamp(s * uPx / mix(-mv.z, 1.0, uOrtho), 1.5, 160.0);
        }`,
      fragmentShader: `
        uniform float uNight; uniform float fogNear; uniform float fogFar;
        varying float vGlow; varying float vSpark; varying float vDepth;
        void main() {
          vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0;
          float core = smoothstep(0.2, 0.05, d);
          float halo = exp(-d * d * 10.0) * 0.62 + exp(-d * d * 3.5) * 0.08;
          float ray = (exp(-abs(p.x) * 55.0) * exp(-abs(p.y) * 6.0) + exp(-abs(p.y) * 55.0) * exp(-abs(p.x) * 6.0)) * (0.8 + 1.4 * vSpark);
          float k = (core + halo + ray) * vGlow * (0.85 + 0.2 * uNight) * smoothstep(1.0, 0.8, d) * (1.0 - smoothstep(fogNear, fogFar, vDepth));
          vec3 c = mix(vec3(1.0, 0.6, 0.16), vec3(1.0, 0.96, 0.8), core);
          gl_FragColor = vec4(c * k, 1.0);
        }`,
    });
  }

  window.ParkChristmasTree = { create, REF, BALLS, BOWS, STAR, velvetBow };
})();
