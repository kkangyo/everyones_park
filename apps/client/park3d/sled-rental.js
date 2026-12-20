// 얼어붙은 호수 양 끝의 썰매 대여소 (지도 landmarks type "sled-rental", scripts/add-sled-rentals.ts). world.js 가 만든다.
// 오두막은 지도에서 가로 3칸·세로 2칸을 막는다. 모델 좌표: 1 = 1칸(1m), 바닥 가운데가 원점, 정면(카운터)이 +Z.
// 왼쪽 2.1m 는 판자 오두막(눈 덮인 박공지붕·고드름·줄무늬 차양·카운터·"썰매 대여" 간판·랜턴),
// 오른쪽은 벽에 기대 세운 썰매 셋과 꼬챙이 꽂은 나무통, 왼쪽 앞에는 레이스 랭킹 게시판(8-20). 썰매·꼬챙이 모양은 buildSled·buildPick 으로 따로 꺼내 쓴다 (8-13 타기)
(function () {
  const SLED_COLORS = [0xd8475a, 0xe7799a, 0x4f86c6];

  /** 랭킹 게시판 자리 (오두막 가운데 기준 m, 정면 = +z): 왼쪽 앞, 카운터 쪽으로 살짝 돌려 세운다 */
  const RANK_BOARD = { x: -2.25, z: 0.45, yaw: 0.35 };

  function materials(T) {
    const ramp = new T.DataTexture(new Uint8Array([110, 110, 110, 172, 172, 172, 228, 228, 228]), 3, 1, T.RGBFormat);
    ramp.minFilter = ramp.magFilter = T.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;
    const cache = new Map(), owned = [ramp];
    const toon = (color, extra = {}) => {
      const key = color + JSON.stringify(Object.keys(extra));
      if (!extra.map && cache.has(key)) return cache.get(key);
      const m = new T.MeshToonMaterial({ color, gradientMap: ramp, ...extra }); owned.push(m);
      if (!extra.map) cache.set(key, m);
      return m;
    };
    return { toon, owned };
  }

  function box(T, parent, w, h, d, mat, x, y, z) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }
  function cyl(T, parent, r0, r1, h, mat, x, y, z, seg = 10) {
    const m = new T.Mesh(new T.CylinderGeometry(r0, r1, h, seg), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }

  /** 사진 같은 앉은뱅이 썰매: 낮은 나무 상자 + 쇠 날 두 줄. 원점 = 바닥 가운데, 앞 = +Z, 길이 0.7m */
  function buildSled(T, color = SLED_COLORS[0], mats = materials(T)) {
    const g = new T.Group(), body = mats.toon(color), dark = mats.toon(new T.Color(color).multiplyScalar(0.72).getHex()), steel = mats.toon(0xaab4c2), wood = mats.toon(0x8a5a3a);
    box(T, g, 0.44, 0.05, 0.64, body, 0, 0.13, 0);                       // 앉는 판
    for (const s of [-1, 1]) box(T, g, 0.04, 0.09, 0.64, dark, s * 0.2, 0.19, 0); // 옆 난간
    box(T, g, 0.44, 0.11, 0.04, dark, 0, 0.18, 0.3);                     // 앞 턱
    box(T, g, 0.44, 0.06, 0.04, dark, 0, 0.17, -0.3);                    // 뒤 턱
    for (const s of [-1, 1]) {
      box(T, g, 0.026, 0.026, 0.68, steel, s * 0.15, 0.013, -0.01);      // 쇠 날
      const tip = box(T, g, 0.026, 0.026, 0.12, steel, s * 0.15, 0.045, 0.36); tip.rotation.x = -0.75; // 앞쪽으로 휘어 오른 날
      for (const z of [-0.22, 0.18]) box(T, g, 0.05, 0.1, 0.05, wood, s * 0.15, 0.07, z); // 날과 판을 잇는 다리
    }
    g.name = "sled"; return g;
  }

  /** 얼음을 찍어 미는 꼬챙이: 나무 막대 + 빨간 손잡이 + 뾰족한 쇠끝. 원점 = 쇠끝, 위 = +Y, 길이 0.78m */
  function buildPick(T, mats = materials(T)) {
    const g = new T.Group();
    const spike = new T.Mesh(new T.ConeGeometry(0.016, 0.09, 8), mats.toon(0xc3ccd8)); spike.rotation.x = Math.PI; spike.position.y = 0.045; g.add(spike);
    cyl(T, g, 0.02, 0.02, 0.03, mats.toon(0x6d7684), 0, 0.1, 0, 8);   // 쇠 고리
    cyl(T, g, 0.017, 0.017, 0.56, mats.toon(0xa8774c), 0, 0.39, 0, 8); // 나무 막대
    cyl(T, g, 0.026, 0.024, 0.16, mats.toon(0xc8323c), 0, 0.7, 0, 10); // 손잡이
    g.name = "sled-pick"; return g;
  }

  function planks(T, base, line) {
    const c = document.createElement("canvas"); c.width = 128; c.height = 128; const g = c.getContext("2d");
    g.fillStyle = base; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `rgba(255,240,220,${0.04 + ((i * 37) % 5) * 0.015})`; g.fillRect(i * 16 + 2, 0, 12, 128);
      g.fillStyle = line; g.fillRect(i * 16, 0, 2, 128);
      g.fillStyle = "rgba(60,30,15,.35)"; g.beginPath(); g.arc(i * 16 + 8, 20 + ((i * 53) % 90), 1.6, 0, Math.PI * 2); g.fill();
    }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; return t;
  }

  function signTexture(T) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 160; const g = c.getContext("2d");
    g.fillStyle = "#6b4128"; g.fillRect(0, 0, 512, 160);
    g.fillStyle = "#83533a"; g.fillRect(10, 10, 492, 140);
    g.strokeStyle = "#f3e3c3"; g.lineWidth = 5; g.strokeRect(22, 22, 468, 116);
    // 썰매 그림 (왼쪽)
    g.fillStyle = "#e24f61"; g.fillRect(52, 70, 92, 26);
    g.strokeStyle = "#e9eef5"; g.lineWidth = 6; g.beginPath(); g.moveTo(44, 108); g.lineTo(150, 108); g.quadraticCurveTo(166, 108, 164, 92); g.stroke();
    g.fillStyle = "#fff6e6"; g.font = "bold 70px 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("썰매 대여", 330, 84);
    const t = new T.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  /** 랭킹 게시판 머리 글씨 (아래는 줄만: 실제 순위는 가까이서 '랭킹' 버튼으로 본다) */
  function rankTexture(T) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 192; const g = c.getContext("2d");
    g.fillStyle = "#f4e6c8"; g.fillRect(0, 0, 256, 192);
    g.fillStyle = "#2f5d8a"; g.fillRect(0, 0, 256, 54);
    g.fillStyle = "#fff6e6"; g.font = "bold 34px 'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("레이스 랭킹", 128, 29);
    const medals = ["#f2c230", "#c4ccd6", "#d08a4c"];
    for (let i = 0; i < 5; i++) {
      const y = 76 + i * 23;
      g.fillStyle = medals[i] ?? "#b9a789"; g.beginPath(); g.arc(30, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(90,60,40,.45)"; g.fillRect(48, y - 3, 120 - i * 8, 6); g.fillRect(190, y - 3, 44, 6);
    }
    const t = new T.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  /** 대여소 옆 레이스 랭킹 게시판 (8-20): 기둥 둘에 판, 작은 지붕과 눈 */
  function buildRankBoard(T, mats) {
    const { toon } = mats, g = new T.Group(), post = toon(0x5e3a24), wood = toon(0x8a5a3a), snow = toon(0xf6f9ff);
    for (const s of [-1, 1]) box(T, g, 0.09, 1.75, 0.09, post, s * 0.62, 0.875, 0);
    box(T, g, 1.38, 1.02, 0.08, wood, 0, 1.12, 0);
    const face = toon(0xffffff, { map: rankTexture(T) });
    box(T, g, 1.2, 0.9, 0.02, [wood, wood, wood, wood, face, wood], 0, 1.12, 0.05);
    const roof = box(T, g, 1.6, 0.06, 0.42, post, 0, 1.78, 0.02); roof.rotation.x = 0.18;
    const cap = box(T, g, 1.62, 0.08, 0.4, snow, 0, 1.84, 0.01); cap.rotation.x = 0.18;
    return g;
  }

  function create(T) {
    const mats = materials(T), { toon } = mats, root = new T.Group(); root.name = "sled-rental";
    const wallTex = planks(T, "#9b6a45", "#6e4429"), roofTex = planks(T, "#7b4a32", "#55301e");
    wallTex.repeat.set(2, 1);
    const wall = toon(0xffffff, { map: wallTex }), trim = toon(0x5e3a24), roofWood = toon(0xffffff, { map: roofTex }), snow = toon(0xf6f9ff), ice = toon(0xd9eefa);
    const hut = new T.Group(); hut.position.x = -0.42; root.add(hut);
    const W = 2.1, D = 1.6, H = 1.95, X0 = -W / 2, Z0 = -D / 2;
    // 받침 마루와 벽
    box(T, hut, W + 0.2, 0.14, D + 0.2, toon(0x7a5a44), 0, 0.07, 0);
    box(T, hut, W, H, 0.1, wall, 0, 0.14 + H / 2, Z0 + 0.05);               // 뒷벽
    for (const s of [-1, 1]) box(T, hut, 0.1, H, D, wall, s * (W / 2 - 0.05), 0.14 + H / 2, 0); // 옆벽
    const front = D / 2 - 0.05;
    box(T, hut, W, 0.86, 0.1, wall, 0, 0.14 + 0.43, front);                 // 카운터 아래 벽
    box(T, hut, W, 0.32, 0.1, wall, 0, 0.14 + H - 0.16, front);             // 창 위 벽
    for (const s of [-1, 1]) box(T, hut, 0.16, H, 0.14, trim, s * (W / 2 - 0.08), 0.14 + H / 2, front + 0.01); // 모서리 기둥
    box(T, hut, W - 0.1, 0.07, 0.34, trim, 0, 1.03, front + 0.12);         // 카운터 판
    // 창 안쪽: 밤엔 따뜻한 불빛
    const glowMat = new T.MeshBasicMaterial({ color: 0x3a2a24 }); mats.owned.push(glowMat);
    const inside = new T.Mesh(new T.PlaneGeometry(W - 0.2, H - 1.2), glowMat); inside.position.set(0, 0.14 + 0.86 + (H - 1.18) / 2, Z0 + 0.12); hut.add(inside);
    // 안쪽 선반에 걸린 꼬챙이 몇 자루
    for (let i = 0; i < 4; i++) { const p = buildPick(T, mats); p.position.set(-0.75 + i * 0.13, 1.05, Z0 + 0.2); p.rotation.z = 0.08; hut.add(p); }
    // 줄무늬 차양 (빨강·흰색)
    const awning = new T.Group(); awning.position.set(0, 0.14 + H - 0.3, front + 0.05); awning.rotation.x = 0.55; hut.add(awning);
    for (let i = 0; i < 8; i++) box(T, awning, (W + 0.1) / 8, 0.03, 0.55, toon(i % 2 ? 0xf6efe6 : 0xd8475a), -W / 2 - 0.05 + (i + 0.5) * (W + 0.1) / 8, 0, 0.27);
    for (let i = 0; i < 8; i++) { const flap = new T.Mesh(new T.ConeGeometry((W + 0.1) / 16, 0.12, 3), toon(i % 2 ? 0xf6efe6 : 0xd8475a)); flap.rotation.set(Math.PI - 0.55, 0, 0); flap.position.set(-W / 2 - 0.05 + (i + 0.5) * (W + 0.1) / 8, -0.03, 0.56); awning.add(flap); }
    // 박공지붕 + 눈 + 고드름
    const roofY = 0.14 + H, pitch = 0.62, half = (D + 0.5) / 2 / Math.cos(pitch);
    for (const s of [-1, 1]) {
      const r = box(T, hut, W + 0.45, 0.08, half, roofWood, 0, roofY + Math.sin(pitch) * half / 2, s * Math.cos(pitch) * half / 2); r.rotation.x = s * pitch;
      const cap = box(T, hut, W + 0.5, 0.12, half * 0.96, snow, 0, roofY + Math.sin(pitch) * half / 2 + 0.09, s * Math.cos(pitch) * half / 2); cap.rotation.x = s * pitch;
    }
    // 박공 삼각벽: 옆벽 위 삼각형
    for (const s of [-1, 1]) {
      const shape = new T.Shape(); shape.moveTo(-D / 2, 0); shape.lineTo(D / 2, 0); shape.lineTo(0, Math.tan(pitch) * D / 2); shape.closePath();
      const tri = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }), wall); tri.rotation.y = Math.PI / 2; tri.position.set(s * (W / 2 - 0.05) - 0.05, roofY, 0); tri.castShadow = true; hut.add(tri);
    }
    const ridge = cyl(T, hut, 0.09, 0.09, W + 0.5, snow, 0, roofY + Math.tan(pitch) * (D + 0.5) / 2 + 0.06, 0, 8); ridge.rotation.z = Math.PI / 2; ridge.scale.set(1, 1, 1.3);
    const eaveY = roofY - 0.02, eaveZ = (D + 0.5) / 2 - 0.02;
    for (let i = 0; i < 11; i++) {
      const len = 0.08 + ((i * 7) % 5) * 0.035, icicle = new T.Mesh(new T.ConeGeometry(0.025, len, 6), ice);
      icicle.rotation.x = Math.PI; icicle.position.set(-W / 2 - 0.1 + i * (W + 0.2) / 10, eaveY - len / 2, eaveZ); hut.add(icicle);
    }
    // 간판: 차양 위 지붕 처마에 매단다
    const signMat = toon(0xffffff, { map: signTexture(T) });
    const sign = box(T, hut, 1.5, 0.47, 0.06, [trim, trim, trim, trim, signMat, trim], 0, roofY + 0.5, eaveZ - 0.1); sign.rotation.x = -0.12;
    // 랜턴: 왼쪽 앞 기둥에 매달림
    const lanternGlass = new T.MeshBasicMaterial({ color: 0x8a7c66 }); mats.owned.push(lanternGlass);
    box(T, hut, 0.25, 0.04, 0.04, trim, -W / 2 - 0.08, 1.72, front + 0.05);
    const lantern = new T.Group(); lantern.position.set(-W / 2 - 0.18, 1.52, front + 0.05); hut.add(lantern);
    box(T, lantern, 0.16, 0.03, 0.16, toon(0x2f2a2a), 0, 0.11, 0); box(T, lantern, 0.14, 0.03, 0.14, toon(0x2f2a2a), 0, -0.11, 0);
    const bulb = new T.Mesh(new T.BoxGeometry(0.12, 0.19, 0.12), lanternGlass); lantern.add(bulb);
    cyl(T, lantern, 0.006, 0.006, 0.1, toon(0x2f2a2a), 0, 0.17, 0, 4);
    // 오른쪽: 벽에 기대 세운 썰매 셋 + 꼬챙이 꽂은 나무통
    const rackX = hut.position.x + W / 2;
    SLED_COLORS.forEach((color, i) => {
      const holder = new T.Group(); holder.position.set(rackX + 0.36, 0.02, -0.45 + i * 0.42); holder.rotation.y = -Math.PI / 2; root.add(holder);
      const sled = buildSled(T, color, mats); sled.rotation.x = -Math.PI / 2 + 0.3; sled.position.set(0, 0.32, 0.1); holder.add(sled);
    });
    const barrel = cyl(T, root, 0.2, 0.18, 0.42, toon(0x8b5b3a), rackX + 0.5, 0.21, 0.72, 12);
    for (const y of [0.08, 0.34]) cyl(T, root, 0.205, 0.205, 0.03, toon(0x4b4f58), rackX + 0.5, y, 0.72, 12);
    for (let i = 0; i < 5; i++) {
      const pick = buildPick(T, mats), a = i / 5 * Math.PI * 2;
      pick.position.set(rackX + 0.5 + Math.cos(a) * 0.08, 0.12, 0.72 + Math.sin(a) * 0.08); pick.rotation.set(Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.18); pick.scale.y = 0.95; root.add(pick);
    }
    // 왼쪽: 레이스 랭킹 게시판 (main.js 가 RANK_BOARD 로 가까이 왔는지 본다)
    const board = buildRankBoard(T, mats); board.position.set(RANK_BOARD.x, 0, RANK_BOARD.z); board.rotation.y = RANK_BOARD.yaw; root.add(board);
    // 둘레에 쌓인 눈
    for (const [x, z, s] of [[-1.5, -0.7, 0.5], [0.9, -0.95, 0.4], [1.35, 1.0, 0.3], [-0.6, -1.0, 0.45]]) {
      const drift = new T.Mesh(new T.SphereGeometry(1, 12, 8), snow); drift.scale.set(s, s * 0.32, s * 0.8); drift.position.set(x, 0, z); drift.receiveShadow = true; root.add(drift);
    }
    const OFF = new T.Color(0x3a2a24), ON = new T.Color(0xffc879), LOFF = new T.Color(0x8a7c66), LON = new T.Color(0xffe2a6);
    return {
      root,
      update(time, night) {
        glowMat.color.lerpColors(OFF, ON, night * (0.9 + Math.sin(time * 3.1) * 0.03));
        lanternGlass.color.lerpColors(LOFF, LON, night);
      },
      dispose() {
        const geometries = new Set(); root.traverse((o) => { if (o.geometry) geometries.add(o.geometry); });
        geometries.forEach((g) => g.dispose());
        for (const m of mats.owned) { if (m.map) m.map.dispose(); m.dispose(); }
        wallTex.dispose(); roofTex.dispose();
      },
    };
  }

  window.ParkSledRental = { create, buildSled, buildPick, SLED_COLORS, RANK_BOARD };
})();
