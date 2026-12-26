// 겹침 검사 (harness.js 다음에 넣는다): 닫힌 모양 안에 다른 모양의 점이 들어갔는지 광선 홀짝으로 세고, 몸 부위끼리(팔·다리·꼬리·몸통)는 가장 가까운 점의 법선으로 파고든 깊이를 잰다.
// window.overlapCheck(m, extra) → { seat, animal, animalIn, prop, self } 각 { n: 들어간 점 수, d: 가장 깊은 깊이(m) }
(() => {
  const T = THREE, R = window.__dollrev;
  const nf = (a) => { if (!a.normalized) return 1; const arr = a.isInterleavedBufferAttribute ? a.data.array : a.array; return arr instanceof Int16Array ? 1 / 32767 : arr instanceof Uint16Array ? 1 / 65535 : arr instanceof Int8Array ? 1 / 127 : arr instanceof Uint8Array ? 1 / 255 : 1; };
  const visible = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const v = new T.Vector3(), n = new T.Vector3(), mtx = new T.Matrix4(), tmp = new T.Matrix4(), nm = new T.Matrix3();
  /** 보이는 메시들을 지금 자세 그대로 월드 좌표 삼각형으로 (스킨 포함). 각 메시: { pos, nor, tri, bones(정점별 주 뼈 이름 그룹), box } */
  function soup(root, filter = () => true) {
    root.updateMatrixWorld(true); const out = [];
    root.traverse((o) => {
      if (!o.isMesh || !visible(o) || !filter(o)) return;
      const g = o.geometry, p = g.attributes.position; if (!p || p.count < 4) return;
      const k = nf(p), no = g.attributes.normal, kn = no ? nf(no) : 1, cnt = p.count, pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3), box = new T.Box3();
      const skin = o.isSkinnedMesh, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, kw = sw ? nf(sw) : 1, sk = o.skeleton; if (skin) sk.update();
      const group = skin ? new Array(cnt) : null, pure = skin ? new Float32Array(cnt) : null;
      for (let i = 0; i < cnt; i++) {
        const base = new T.Vector3(p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k), bn = no ? new T.Vector3(no.getX(i) * kn, no.getY(i) * kn, no.getZ(i) * kn) : new T.Vector3(0, 1, 0);
        if (skin) {
          base.applyMatrix4(o.bindMatrix); const acc = new T.Vector3(), an = new T.Vector3(), gw = {};
          for (let j = 0; j < 4; j++) { const w = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)][j] * kw; if (!w) continue; const b = sk.bones[[si.getX(i), si.getY(i), si.getZ(i), si.getW(i)][j]];
            mtx.multiplyMatrices(b.matrixWorld, sk.boneInverses[[si.getX(i), si.getY(i), si.getZ(i), si.getW(i)][j]]); acc.addScaledVector(v.copy(base).applyMatrix4(mtx), w); nm.setFromMatrix4(mtx); an.addScaledVector(n.copy(bn).applyMatrix3(nm), w);
            const gr = partOf(b.name); gw[gr] = (gw[gr] || 0) + w; }
          base.copy(acc); bn.copy(an); let best = "core", bw = 0; for (const [gr, w] of Object.entries(gw)) if (w > bw) { bw = w; best = gr; } group[i] = best; pure[i] = bw;
        } else { base.applyMatrix4(o.matrixWorld); nm.getNormalMatrix(o.matrixWorld); bn.applyMatrix3(nm); }
        bn.normalize(); pos.set([base.x, base.y, base.z], i * 3); nor.set([bn.x, bn.y, bn.z], i * 3); box.expandByPoint(base);
      }
      const tri = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: cnt }, (_, i) => i);
      out.push({ o, pos, nor, tri, box, group, pure });
    });
    return out;
  }
  function partOf(name) {
    const side = /Left/.test(name) ? "L" : /Right/.test(name) ? "R" : "";
    if (/Tail/.test(name)) return "tail";
    if (/Shoulder|Arm|Hand|Finger|Thumb|Index|Middle|Ring|Pinky/.test(name) && side) return "arm" + side;
    if (/UpLeg|Leg|Foot|Toe/.test(name) && side) return "leg" + side;
    return "core";
  }
  // 광선-삼각형 (Möller–Trumbore), 맞은 거리 목록
  function hits(s, ox, oy, oz, dx, dy, dz) {
    const P = s.pos, I = s.tri, ts = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det, tx = ox - P[a], ty = oy - P[a + 1], tz = oz - P[a + 2], u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, w = (dx * qx + dy * qy + dz * qz) * inv; if (w < 0 || u + w > 1) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) * inv; if (d > 1e-5) ts.push(d);
    }
    ts.sort((a, b) => a - b); const u = []; for (const d of ts) if (!u.length || d - u[u.length - 1] > 1e-4) u.push(d); return u;
  }
  const DIRS = [[0.577, 0.577, 0.577], [-0.7, 0.1, 0.707], [0.1, -0.99, 0.1]];
  function inside(soups, x, y, z) {
    for (const s of soups) { const b = s.box; if (x < b.min.x || y < b.min.y || z < b.min.z || x > b.max.x || y > b.max.y || z > b.max.z) continue;
      let odd = 0; for (const [dx, dy, dz] of DIRS) if (hits(s, x, y, z, dx, dy, dz).length % 2) odd++; if (odd >= 2) return s; }
    return null;
  }
  /** 가장 가까운 겉면(삼각형)까지 거리 = 파고든 깊이 */
  const ta = new T.Vector3(), tb = new T.Vector3(), tc = new T.Vector3(), tp = new T.Vector3(), tq = new T.Vector3(), tri3 = new T.Triangle();
  function nearest(s, x, y, z) { let b = Infinity; const P = s.pos, I = s.tri; tp.set(x, y, z);
    for (let t = 0; t < I.length; t += 3) { ta.fromArray(P, I[t] * 3); tb.fromArray(P, I[t + 1] * 3); tc.fromArray(P, I[t + 2] * 3); tri3.set(ta, tb, tc).closestPointToPoint(tp, tq); const d = tq.distanceToSquared(tp); if (d < b) b = d; }
    return Math.sqrt(b); }
  /** 모양들 합친 것 밖으로 나가려면 얼마나 움직여야 하나 (위·아래·앞·뒤·옆 6방향 중 가장 짧은 것) */
  const AX = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]], ray = new T.Ray();
  function exitDepth(B, x, y, z) {
    let best = Infinity;
    for (const [dx, dy, dz] of AX) {
      ray.origin.set(x, y, z); ray.direction.set(dx, dy, dz); const iv = [];
      for (const s of B) { if (!ray.intersectsBox(s.box) && !s.box.containsPoint(ray.origin)) continue; const h = hits(s, x, y, z, dx, dy, dz); if (!h.length) continue;
        let t0 = h.length % 2 ? 0 : null, k = 0; if (t0 === 0) { iv.push([0, h[0]]); k = 1; } for (; k + 1 < h.length; k += 2) iv.push([h[k], h[k + 1]]); }
      iv.sort((a, b) => a[0] - b[0]); let t = 0; for (const [a, b] of iv) { if (a > t + 1e-4) break; t = Math.max(t, b); } best = Math.min(best, t);
    }
    return best;
  }
  /** A 의 점들이 B 의 닫힌 모양들 안에 얼마나 들어갔나. step = 점 건너뛰기 */
  function pointsIn(A, B, step = 1, skip) {
    let cnt = 0, deep = 0, where = null; const by = {}; if (!B.length) return { n: 0, d: 0 };
    const all = new T.Box3(); for (const s of B) all.union(s.box);
    for (const a of A) for (let i = 0; i < a.pos.length / 3; i += step) {
      const x = a.pos[i * 3], y = a.pos[i * 3 + 1], z = a.pos[i * 3 + 2]; if (!all.containsPoint(v.set(x, y, z))) continue; if (skip && skip(a, i)) continue;
      const s = inside(B, x, y, z); if (!s) continue; cnt++;
      // 깊이: 스킨 모양은 가장 가까운 점까지, 상자 같은 소품은 상자 면까지
      const d = exitDepth(B, x, y, z);
      const g = a.group ? a.group[i] : (a.o.name || "prop"), e = by[g] || (by[g] = [0, 0]); e[0]++; e[1] = Math.max(e[1], +d.toFixed(3));
      if (d > deep) { deep = d; where = [x, y, z].map((q) => +q.toFixed(3)).concat(g + ">" + (s.o.name || s.o.geometry.type)); }
    }
    return { n: cnt, d: +deep.toFixed(3), at: where, by };
  }
  // 몸 부위끼리: A 부위 점마다 B 부위의 가장 가까운 점(6cm 안)의 법선 뒤로 들어간 깊이. 서 있는 자세(기준)보다 깊어진 것만
  const PAIRS = [["armL", "core"], ["armR", "core"], ["armL", "armR"], ["armL", "legL"], ["armR", "legR"], ["armL", "legR"], ["armR", "legL"], ["legL", "legR"], ["legL", "core"], ["legR", "core"], ["tail", "core"], ["tail", "legL"], ["tail", "legR"]];
  function selfDepths(s) {
    const cell = 0.06, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`, P = s.pos, N = s.nor, cnt = P.length / 3;
    for (let i = 0; i < cnt; i++) { if (s.pure[i] < 0.85) continue; const k = s.group[i] + ":" + key(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
    const depth = new Float32Array(cnt * PAIRS.length);
    for (let i = 0; i < cnt; i++) { if (s.pure[i] < 0.85) continue; const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      PAIRS.forEach(([ga, gb], pi) => { if (s.group[i] !== ga) return; let best = Infinity, bj = -1;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of grid.get(`${gb}:${cx + a},${cy + b},${cz + c}`) || []) { const d = (P[j * 3] - x) ** 2 + (P[j * 3 + 1] - y) ** 2 + (P[j * 3 + 2] - z) ** 2; if (d < best) { best = d; bj = j; } }
        if (bj < 0 || best > cell * cell) return; const dd = -((x - P[bj * 3]) * N[bj * 3] + (y - P[bj * 3 + 1]) * N[bj * 3 + 1] + (z - P[bj * 3 + 2]) * N[bj * 3 + 2]); if (dd > 0) depth[i * PAIRS.length + pi] = dd; }); }
    return depth;
  }
  const baseline = {};
  function selfCheck(m, kind) {
    const s = soup(m.root, (o) => o.isSkinnedMesh)[0]; if (!s) return {};
    const d = selfDepths(s), base = baseline[kind], res = {};
    PAIRS.forEach(([ga, gb], pi) => { let c = 0, deep = 0; for (let i = 0; i < s.pos.length / 3; i++) { const x = d[i * PAIRS.length + pi] - (base ? base[i * PAIRS.length + pi] : 0); if (x > 0.012) { c++; deep = Math.max(deep, x); } } if (c) res[ga + "/" + gb] = { n: c, d: +deep.toFixed(3) }; });
    return res;
  }
  /** 서 있는 자세에서 부위 사이 깊이를 기준으로 적어 둔다 (원래 모양이 붙어 있는 곳은 빼려고) */
  window.overlapBaseline = function (kind) {
    if (baseline[kind]) return; const m = R.buildPerson({ ...R.DEFAULT_LOOK, hair: kind });
    const c = { model: m, pos: new T.Vector3(), facing: "down", aimYaw: 0, yaw: 0, hop: 0, hands: [], eating: null, act: null, moving: false, walkT: 0, seat: null, snow: { s: "", t: 0 }, throwP: null, throwBig: false, rollBall: null, throwBall: null, give: null, pet: null, sled: false, dizzyT: null };
    for (let i = 0; i < 90; i++) R.posePerson(c, 1 / 60, 10 + i / 60);
    const s = soup(m.root, (o) => o.isSkinnedMesh)[0]; baseline[kind] = selfDepths(s);
  };
  /** extra: { seat (group), animal (root), objs (장면에 더한 공 등) } */
  window.__ov = { soup, inside, pointsIn };
  window.overlapCheck = function (m, kind, extra) {
    window.overlapBaseline(kind);
    const body = soup(m.root, (o) => o.isSkinnedMesh), props = soup(m.root, (o) => !o.isSkinnedMesh && !(o.material && o.material.transparent && o.material.opacity < 0.5));
    const res = { self: selfCheck(m, kind) };
    if (extra.seat) { const seat = soup(extra.seat); res.seat = pointsIn(body, seat, 1); res.seatIn = pointsIn(seat, body, 1); }
    if (extra.animal) { const an = soup(extra.animal); res.animal = pointsIn(body, an, 1); res.animalIn = pointsIn(an, body, 1); }
    if (props.length) { res.prop = pointsIn(props, body, 1); if (window.PROPIN) res.propIn = pointsIn(body, props, 1); }
    if (extra.objs && extra.objs.length) { const ob = []; for (const o of extra.objs) ob.push(...soup(o)); res.obj = pointsIn(body, ob, 1); }
    return res;
  };
})();
