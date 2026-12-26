// 브라우저 안에서 도는 인형 동작 검토 도구. window.__dollrev (main.js 를 고쳐 내보낸 것) 를 쓴다.
(() => {
  const T = THREE, R = window.__dollrev, W = 220, H = 260;
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(W, H); renderer.shadowMap.enabled = false;
  const scene = new T.Scene(); scene.background = new T.Color(0xdfe6ee);
  scene.add(new T.HemisphereLight(0xffffff, 0x8890a0, 0.9)); const sun = new T.DirectionalLight(0xffffff, 0.8); sun.position.set(-3, 6, 4); scene.add(sun);
  // 반투명 바닥 + 격자: 발이 바닥 아래로 들어가면 보이게
  const ground = new T.Mesh(new T.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x8fb08a, transparent: true, opacity: 0.45, depthWrite: false }));
  scene.add(ground); const grid = new T.GridHelper(6, 30, 0x506050, 0x6f806f); grid.position.y = 0.001; scene.add(grid);
  const cam = new T.PerspectiveCamera(30, W / H, 0.02, 40);
  const VIEWS = [["front", 0, 0.25], ["right", 90, 0.25], ["back", 180, 0.25], ["left", 270, 0.25], ["top", 30, 1.25], ["low", 45, -0.05]];
  const SITV = [["front", 0, 0, 0.62], ["side", 90, 0, 0.5], ["front-low", 28, 0, 0.28], ["back-high", 150, 0, 1.7], ["side-high", 270, 0, 1.3], ["under", 60, 0, 0.12]];
  const FACEV = [["front", 0, 0, null], ["side-r", 90, 0, null], ["side-l", 270, 0, null], ["q", 35, 0, null], ["q-l", 320, 0, null], ["over", 20, 0.5]];
  const out = document.createElement("canvas");
  function benchClone(kind) {
    const s = R.SEATS.find((s) => s.kind === kind); if (!s) return null;
    const ud = s.group.userData; s.group.userData = {}; const g = s.group.clone(true); s.group.userData = ud; g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.updateMatrixWorld(true);
    return { ...s, group: g, yaw: 0, slots: [{ x: 0, z: 0.08 }] };
  }
  const seats = { bench: benchClone("bench"), stool: benchClone("stool") };
  const v = new T.Vector3();
  const nf = (a) => { if (!a.normalized) return 1; const arr = a.isInterleavedBufferAttribute ? a.data.array : a.array; return arr instanceof Int16Array ? 1 / 32767 : arr instanceof Uint16Array ? 1 / 65535 : arr instanceof Int8Array ? 1 / 127 : arr instanceof Uint8Array ? 1 / 255 : 1; };
  const sv = new T.Vector3(), acc = new T.Vector3(), mtx = new T.Matrix4();
  /** 스킨을 입힌 꼭짓점 (월드) 들을 하나씩 f 에 준다 */
  function eachVertex(root, f, stepN = 2) {
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (!o.isSkinnedMesh) return; const g = o.geometry.attributes, p = g.position, si = g.skinIndex, sw = g.skinWeight, k = nf(p), kw = nf(sw), sk = o.skeleton; sk.update();
      for (let i = 0; i < p.count; i += stepN) {
        sv.set(p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k).applyMatrix4(o.bindMatrix); acc.set(0, 0, 0);
        for (let j = 0; j < 4; j++) { const w = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)][j] * kw; if (!w) continue; const b = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)][j];
          mtx.multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]); acc.addScaledVector(v.copy(sv).applyMatrix4(mtx), w); }
        // bone.matrixWorld 는 이미 월드라 bindMatrixInverse·matrixWorld 대신 그대로 (bindMatrix 가 단위행렬)
        f(acc, i, o);
      } });
  }
  function lowestY(root) { let min = Infinity; eachVertex(root, (p) => { if (p.y < min) min = p.y; }); return min; }
  const baseC = (model) => ({ model, pos: new T.Vector3(), facing: "down", aimYaw: 0, yaw: 0, hop: 0, hands: [], eating: null, act: null, moving: false, walkT: 0, seat: null,
    snow: { s: "", t: 0 }, throwP: null, throwBig: false, rollBall: null, throwBall: null, give: null, pet: null, sled: false, dizzyT: null });
  const models = {};
  /** spec: { kinds, setup: (c, t, ctx) => void, times: [], dur (데우는 시간, 기본 1.5), seat, extra(scene objects) } */
  window.runScenario = function (specSrc, kinds) {
    const spec = eval("(" + specSrc + ")");
    const rows = [], metrics = [];
    const views = spec.views || VIEWS; out.width = W * views.length; out.height = H * kinds.length * spec.times.length;
    const g2 = out.getContext("2d"); g2.fillStyle = "#fff"; g2.fillRect(0, 0, out.width, out.height);
    let row = 0;
    for (const time of spec.times) for (const kind of kinds) {
      const m = R.buildPerson({ ...R.DEFAULT_LOOK, hair: kind });
      const c = baseC(m); scene.add(m.root);
      const seat = spec.seat ? seats[spec.seat] : null; if (seat) { if (!spec.hideSeat) scene.add(seat.group); c.seat = seat; }
      const ctx = { T, R, scene, objs: [], eachVertex };
      if (spec.init) spec.init(c, ctx);
      const dt = 1 / 60, start = time - (spec.warm ?? 1.5);
      for (let t = start; t <= time + 1e-6; t += dt) { spec.setup(c, Math.max(0, t), ctx, dt); R.posePerson(c, dt, t + 10); if (spec.after) spec.after(c, Math.max(0, t), ctx, dt); }
      m.root.updateMatrixWorld(true);
      // 측정: 몸 가장 낮은 점, 팔 IK 오차 (팔을 쓰는 동안)
      const low = lowestY(m.root), ik = {};
      for (const side of ["left", "right"]) { const a = m.doll.arm[side]; if (a.weight > 0.5) { const want = m.root.localToWorld(a.target.clone()), got = m.food[side].anchor.getWorldPosition(new T.Vector3()); ik[side] = +want.distanceTo(got).toFixed(3); } }
      const head = m.doll.bones.head.getWorldPosition(new T.Vector3()), hips = m.doll.bones.hips.getWorldPosition(new T.Vector3());
      let seatInfo = {};
      if (seat) { let bottom = Infinity, back = Infinity, kneeFront = -Infinity; eachVertex(m.root, (p, i, o) => { const hi = o.skeleton.bones.indexOf(m.doll.bones.hips), si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, kw = nf(sw); let hw = 0; for (let j = 0; j < 4; j++) if ([si.getX(i), si.getY(i), si.getZ(i), si.getW(i)][j] === hi) hw += [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)][j] * kw; if (Math.abs(p.x) < 0.13 && p.z > hips.z - 0.1 && p.z < hips.z + 0.03) bottom = Math.min(bottom, p.y); if (p.y > hips.y && p.y < hips.y + 0.35) back = Math.min(back, p.z); kneeFront = Math.max(kneeFront, p.z); }, 1);
        let inSeat = 0, deep = 0, inBack = 0, all = 0; const top = seat.kind === "stool" ? spec.stoolTop ?? 0.43 : 0.475; const legW = (o, i) => { const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, kw = nf(sw); let w = 0; for (let j = 0; j < 4; j++) { const b = o.skeleton.bones[[si.getX(i), si.getY(i), si.getZ(i), si.getW(i)][j]]; if (/Leg|Foot|Toe|Tail/.test(b.name)) w += [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)][j] * kw; } return w; };
        eachVertex(m.root, (p, i, o) => { all++; if (Math.abs(p.x) < 0.5 && p.z > -0.32 && p.z < 0.2 && p.y < top && p.y > top - 0.25 && legW(o, i) < 0.5) { inSeat++; deep = Math.max(deep, top - p.y); } if (seat.kind !== "stool" && Math.abs(p.x) < 0.5 && p.z < -0.295 && p.y > 0.45 && p.y < 0.83) inBack++; }, 1);
        let tailLow = Infinity, tailBack = Infinity; const tb = m.root.getObjectByName("Tail"); if (tb) eachVertex(m.root, (p, i, o) => { const si = o.geometry.attributes.skinIndex; if (o.skeleton.bones[si.getX(i)] === tb) { tailLow = Math.min(tailLow, p.y); tailBack = Math.min(tailBack, p.z); } }, 1);
        seatInfo = { tailLow: +tailLow.toFixed(3), tailBack: +tailBack.toFixed(3), inSeat: +(inSeat / all * 100).toFixed(1), deep: +deep.toFixed(3), inBack: +(inBack / all * 100).toFixed(1), bottom: +bottom.toFixed(3), back: +back.toFixed(3), front: +kneeFront.toFixed(3), hipsZ: +hips.z.toFixed(3) }; }
      const ov = window.overlapCheck && spec.ov !== false ? window.overlapCheck(m, kind, { seat: seat && !spec.hideSeat ? seat.group : null, animal: ctx.animal ? ctx.animal.model.root : null, objs: ctx.objs.filter((o) => !o.userData.proxy) }) : null;
      metrics.push({ kind, time, ov, ...seatInfo, low: +low.toFixed(3), hipsY: +hips.y.toFixed(3), headY: +head.y.toFixed(3), ik, ...(spec.measure ? spec.measure(c, m, ctx) : {}) });
      const focusY = spec.focusHead ? head.y + spec.focusHead : spec.focusY ?? (m.top * 0.5 + (seat ? 0.1 : 0)), dist = spec.dist ?? 3.6;
      views.forEach(([name, deg, el, abs], i) => {
        const a = deg * Math.PI / 180, h = abs != null ? abs : spec.views === FACEV ? focusY + (el || 0) : el === -0.05 ? 0.12 : focusY + el * dist * 0.9;
        cam.position.set(Math.sin(a) * dist, h, Math.cos(a) * dist); cam.lookAt(0, focusY, 0); cam.updateMatrixWorld();
        renderer.clippingPlanes = name.startsWith('cut') ? [new T.Plane(new T.Vector3(-1, 0, 0), 0.0)] : []; renderer.render(scene, cam); g2.drawImage(renderer.domElement, i * W, row * H);
        g2.fillStyle = "#222"; g2.font = "12px sans-serif"; g2.fillText(`${kind} t=${time} ${name}`, i * W + 4, row * H + 13);
      });
      scene.remove(m.root); if (seat) scene.remove(seat.group); for (const o of ctx.objs) scene.remove(o);
      row++;
    }
    return { png: out.toDataURL("image/png"), metrics };
  };
})();
