// 얼음썰매 레이스 코스 선 (8-16, 꾸미기 8-21): 안쪽선(물가에서 코스 폭만큼)을 얼음 위에 살짝 솟은 얇은 빨강·흰색 연석으로,
// 출발선을 세 줄 체크무늬로, 달리는 쪽을 흰 테두리 이중 꺾쇠(»») 화살표로 그린다. 바깥선(물가)은 둑이 벽 노릇을 하니 그리지 않는다.
// 바깥 물가(땅 쪽)에는 낮은 깃대 사이에 삼각 깃발 줄을 건다 (좁은 물길은 빼고). 모두 보기만 하는 것: 판정은 shared IceRaceField 그대로.
// 진행 단계(내려갈 때·올라올 때)마다 그 단계에 갈 길만 보인다: 내려갈 때는 북쪽 연못 서쪽(귀환 길)을, 올라올 때는 이미 지난 길을 숨기고,
// 화살표·깃발도 그 단계 길에만. 물길 입구를 가로막는 곡선과 물길 안 화살표는 단계 색: 내려갈 때 보라, 올라올 때 연두.
// 선 자리는 shared IceRaceField (서버 판정과 같은 물가·폭·가로막는 선)
import { ICE_RACE_CHANNEL, iceRaceDirection } from "@park/shared";

/** 연석: 폭·무늬 한 칸 길이·얼음 위로 띄우는 높이·솟은 높이·바깥 테두리 폭(m) */
const CURB = { width: 0.14, dash: 0.8, lift: 0.02, raise: 0.04, rim: 0.035 };
/** 출발선 체크 한 칸(m)·줄 수 */
const CHECK = { size: 0.3, rows: 3 };
/** 방향 화살표: 간격(px, scripts/check-ice-race.ts 와 같게) · 꺾쇠 하나의 너비·길이·굵기(m) · 두 꺾쇠 사이(m) · 흰 테두리 굵기(m) */
const ARROW = { gap: 224, width: 1.0, length: 0.55, thick: 0.2, spacing: 0.46, rim: 0.07, lift: 0.03 };
/** 깃발 줄: 깃대 사이(m)·깃대 높이·땅 쪽으로 물러나는 거리(m)·처짐(m)·깃발 사이·크기(m) · 물길 가운데에서 이 칸 안은 안 건다 */
const FLAG = { gap: 4.5, pole: 1.15, back: 0.45, sag: 0.22, every: 0.32, w: 0.2, h: 0.26, channelTiles: 3.2 };

const RED = [0.9, 0.2, 0.18], WHITE = [1, 1, 1], BLACK = [0.12, 0.13, 0.16], YELLOW = [1, 0.8, 0.18], POLE = [0.86, 0.88, 0.92];
/** 연석 둘레 (얼음 위 얇은 그림자 선) */
const RIM = [0.36, 0.45, 0.56];
/** 깃발 색 (돌아가며) */
const FLAGS = [[0.93, 0.24, 0.22], [1, 0.8, 0.2], [0.24, 0.56, 0.95], [0.35, 0.8, 0.42], [1, 1, 1]];
/** 진행 단계 색: 내려갈 때 보라, 올라올 때 연두 */
const PHASE_COLOR = { down: [0.56, 0.3, 0.95], up: [0.55, 0.93, 0.38] };
const shade = (c, k) => c.map((v) => v * k);

/**
 * @param THREE
 * @param iceHeightAt (x, z) → 얼음 표면 높이 (칸 단위 좌표)
 * @param field shared IceRaceField
 * @param groundHeightAt (x, z) → 땅 높이 (칸 단위). 물가 깃대를 세울 때. 없으면 얼음 높이
 * @returns { group, setPhase(phase) } group 은 처음엔 숨김. setPhase("down" | "up") 로 그 단계의 가로막는 선·물길 화살표만 보인다
 */
export function buildRaceCourse(THREE, iceHeightAt, field, groundHeightAt = iceHeightAt) {
  const parts = { "": { pos: [], col: [] }, down: { pos: [], col: [] }, up: { pos: [], col: [] } };
  /** 3D 점 네 개 (x, y, z) 사각형 */
  const face = (part, a, b, c, d, color) => { for (const p of [a, b, c, a, c, d]) { parts[part].pos.push(p[0], p[1], p[2]); parts[part].col.push(...color); } };
  const tri = (part, a, b, c, color) => { for (const p of [a, b, c]) { parts[part].pos.push(p[0], p[1], p[2]); parts[part].col.push(...color); } };
  /** 얼음 위 평평한 사각형 ([x, z] 네 개, 얼음에서 lift 만큼) */
  const flat = (part, lift, pts, color) => face(part, ...pts.map(([x, z]) => [x, iceHeightAt(x, z) + lift, z]), color);
  const standAt = (x, z) => Math.max(iceHeightAt(x, z), groundHeightAt(x, z));
  /** 바닥 [x, z] 사각형(네 점) 기둥: y0 ~ y1, 옆면은 color 를 방향마다 조금씩 어둡게 */
  const prism = (part, base, y0, y1, color) => {
    base.forEach((p, i) => { const q = base[(i + 1) % 4]; face(part, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], shade(color, 0.72 + 0.08 * i)); });
    face(part, ...base.map(([x, z]) => [x, y1, z]), color);
  };

  // 연석: 선을 따라 폭 CURB.width, CURB.raise 만큼 솟은 띠. CURB.dash 마다 color·흰색을 번갈아, 옆면은 어둡게, 둘레에 얇은 그림자 선.
  // part 가 함수면 조각마다 (가운데 점 px) → 넣을 곳 ("", down, up, null = 안 그림)
  // 물가 선은 칸 격자에서 나와 계단처럼 꺾이니, 그릴 때만 이웃 점 평균으로 두 번 다듬고(몇 cm), 이음매는 꺾인 곳에서 맞물리게(miter) 잇는다
  const curb = (part, line, color) => {
    let pts = line.map((p) => [p.x / 32, p.y / 32]).filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-4);
    if (pts.length < 2) return;
    const closed = pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1e-3;
    if (closed) pts.pop();
    const n = pts.length, at = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
    for (let pass = 0; pass < 2; pass++) pts = pts.map((p, i) => (!closed && (i === 0 || i === n - 1) ? p : [(at(i - 1)[0] + 2 * p[0] + at(i + 1)[0]) / 4, (at(i - 1)[1] + 2 * p[1] + at(i + 1)[1]) / 4]));
    const segNormal = (i) => { const a = at(i), b = at(i + 1), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]; };
    // 점마다 양쪽 선분 수직의 평균 방향, 꺾인 만큼 길게 (너무 뾰족하면 2배까지)
    const miter = pts.map((_, i) => {
      const prev = closed || i > 0 ? segNormal(i - 1) : segNormal(i), next = closed || i < n - 1 ? segNormal(i) : segNormal(i - 1);
      let mx = prev[0] + next[0], mz = prev[1] + next[1]; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
      const k = 1 / Math.max(0.5, mx * next[0] + mz * next[1]);
      return [mx * k, mz * k];
    });
    let run = 0;
    for (let s = 0; s < (closed ? n : n - 1); s++) {
      const i0 = s, i1 = (s + 1) % n, [ax, az] = pts[i0], [bx, bz] = pts[i1], len = Math.hypot(bx - ax, bz - az);
      const to = typeof part === "function" ? part({ x: (ax + bx) * 16, y: (az + bz) * 16 }) : part;
      if (to !== null) {
        const h = CURB.width / 2, o = h + CURB.rim, top = Math.floor(run / CURB.dash) % 2 ? WHITE : color;
        const ya = iceHeightAt(ax, az) + CURB.lift, yb = iceHeightAt(bx, bz) + CURB.lift, r = CURB.raise, [max, maz] = miter[i0], [mbx, mbz] = miter[i1];
        const L = (s) => [[ax + max * s, ya, az + maz * s], [bx + mbx * s, yb, bz + mbz * s]];
        const [al, bl] = L(h), [ar, br] = L(-h), [ao, bo] = L(o), [ai, bi] = L(-o);
        const up = (p) => [p[0], p[1] + r, p[2]];
        face(to, ao, bo, bl, al, RIM); face(to, ar, br, bi, ai, RIM); // 그림자 선
        face(to, al, bl, up(bl), up(al), shade(top, 0.68)); face(to, ar, br, up(br), up(ar), shade(top, 0.8)); // 옆면
        face(to, up(al), up(bl), up(br), up(ar), top);
      }
      run += len;
    }
  };
  const { outer, inner } = field.lines();
  const partOf = (p) => { const s = field.trackShown(p); return s.down && s.up ? "" : s.down ? "down" : s.up ? "up" : null; };
  for (const line of inner) curb(partOf, line, RED);
  const barriers = field.barriers();
  for (const phase of ["down", "up"]) for (const curve of barriers[phase]) curb(phase, curve, PHASE_COLOR[phase]);

  // 출발선: 바깥선에서 안쪽선까지, 달리는 쪽으로 CHECK.rows 줄 체크무늬 (가운데 줄이 출발선)
  const [a, b] = field.startLine(), ax = a.x / 32, az = a.y / 32, ux = (b.x - a.x) / 32, uz = (b.y - a.y) / 32, width = Math.hypot(ux, uz);
  const course = field.course(), forward = iceRaceDirection(0, course), sign = Math.sign(-uz * forward.x + ux * forward.y) || 1;
  const tx = (-uz / width) * sign, tz = (ux / width) * sign, cells = Math.max(1, Math.round(width / CHECK.size));
  for (let k = 0; k < cells; k++) for (let row = 0; row < CHECK.rows; row++) {
    const u0 = k / cells, u1 = (k + 1) / cells, v0 = (row - CHECK.rows / 2) * CHECK.size, v1 = v0 + CHECK.size;
    const at = (u, v) => [ax + ux * u + tx * v, az + uz * u + tz * v];
    flat("", CURB.lift + 0.005, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], (k + row) % 2 ? WHITE : BLACK);
  }

  // 방향 화살표: 중심선을 따라 ARROW.gap 마다 흰 테두리 이중 꺾쇠, 그 단계에만. 연못은 노랑, 물길은 그 단계 색
  // 꺾쇠 팔 하나 = 꼭짓점에서 뒤 양옆으로 뻗은 굵은 띠. pad 만큼 사방으로 키우면 테두리 (팔 양 끝을 pad 씩 늘이고 굵기도 pad*2)
  const chevron = (part, cx, cz, fx, fz, shift, pad, lift, color) => {
    const sx = -fz, sz = fx, half = ARROW.length / 2, tip = [cx + fx * (shift + half), cz + fz * (shift + half)], thick = ARROW.thick + pad * 2;
    for (const side of [1, -1]) {
      const end = [tip[0] - fx * ARROW.length + sx * side * ARROW.width / 2, tip[1] - fz * ARROW.length + sz * side * ARROW.width / 2];
      const dx = end[0] - tip[0], dz = end[1] - tip[1], len = Math.hypot(dx, dz), ex = dx / len, ez = dz / len, nx = -ez * thick / 2, nz = ex * thick / 2;
      // 꼭짓점 쪽은 굵기 반만큼 앞으로 내서 두 팔이 뾰족하게 만나게
      const back = ARROW.thick * 0.5 + pad, t0 = [tip[0] - ex * back, tip[1] - ez * back], t1 = [end[0] + ex * pad, end[1] + ez * pad];
      flat(part, lift, [[t0[0] + nx, t0[1] + nz], [t1[0] + nx, t1[1] + nz], [t1[0] - nx, t1[1] - nz], [t0[0] - nx, t0[1] - nz]], color);
    }
  };
  for (const { at, dir, phase, channel } of field.arrows(ARROW.gap)) {
    const cx = at.x / 32, cz = at.y / 32;
    for (const shift of [-ARROW.spacing / 2, ARROW.spacing / 2]) {
      chevron(phase, cx, cz, dir.x, dir.y, shift, ARROW.rim, ARROW.lift, WHITE);
      chevron(phase, cx, cz, dir.x, dir.y, shift, 0, ARROW.lift + 0.012, channel ? PHASE_COLOR[phase] : YELLOW);
    }
  }

  // 깃발 줄: 바깥선을 따라 FLAG.gap 마다 땅 쪽으로 FLAG.back 물러난 깃대, 이웃 깃대 사이에 처진 줄과 삼각 깃발. 물길 근처는 뺀다
  const nearChannel = (x, z) => ICE_RACE_CHANNEL.some(([c, r]) => Math.hypot(c + 0.5 - x, r + 0.5 - z) < FLAG.channelTiles);
  let colorAt = 0;
  for (const line of outer) {
    const pts = line.map((p) => [p.x / 32, p.y / 32]), poles = [];
    let run = FLAG.gap / 2;
    for (let i = 1; i < pts.length; i++) {
      const [qx, qz] = pts[i - 1], [rx, rz] = pts[i], len = Math.hypot(rx - qx, rz - qz);
      if (len < 1e-6) continue;
      for (; run < len; run += FLAG.gap) {
        const t = run / len, x = qx + (rx - qx) * t, z = qz + (rz - qz) * t, nx = -(rz - qz) / len, nz = (rx - qx) / len;
        // 땅 쪽 (signedDistance 가 음수인 쪽) 으로 물러난다
        const land = field.signedDistance({ x: (x + nx * FLAG.back) * 32, y: (z + nz * FLAG.back) * 32 }) < field.signedDistance({ x: (x - nx * FLAG.back) * 32, y: (z - nz * FLAG.back) * 32 }) ? 1 : -1;
        const px = x + nx * FLAG.back * land, pz = z + nz * FLAG.back * land, part = partOf({ x: x * 32, y: z * 32 });
        poles.push(part === null || nearChannel(px, pz) ? null : { x: px, z: pz, y: standAt(px, pz), part });
      }
      run -= len;
    }
    poles.forEach((p, i) => {
      if (!p) return;
      const w = 0.03, base = [[p.x - w, p.z - w], [p.x + w, p.z - w], [p.x + w, p.z + w], [p.x - w, p.z + w]];
      prism(p.part, base, p.y, p.y + FLAG.pole, POLE);
      const q = poles[(i + 1) % poles.length];
      if (!q || i === poles.length - 1 || Math.hypot(q.x - p.x, q.z - p.z) > FLAG.gap * 1.6) return;
      // 두 깃대 꼭대기 사이 포물선 줄 위에 FLAG.every 마다 아래로 늘어진 삼각 깃발
      const dx = q.x - p.x, dz = q.z - p.z, span = Math.hypot(dx, dz), n = Math.max(1, Math.floor(span / FLAG.every));
      const rope = (t) => [p.x + dx * t, p.y + (q.y - p.y) * t + FLAG.pole - 0.04 - FLAG.sag * 4 * t * (1 - t), p.z + dz * t];
      for (let k = 0; k < n; k++) {
        const t0 = (k + 0.15) / n, t1 = (k + 0.85) / n, r0 = rope(t0), r1 = rope(t1), mid = rope((t0 + t1) / 2);
        tri(p.part, r0, r1, [mid[0], mid[1] - FLAG.h, mid[2]], FLAGS[colorAt++ % FLAGS.length]);
        const line0 = rope(k / n), line1 = rope((k + 1) / n);
        face(p.part, line0, line1, [line1[0], line1[1] + 0.025, line1[2]], [line0[0], line0[1] + 0.025, line0[2]], POLE);
      }
    });
  }

  const group = new THREE.Group(), meshes = {};
  for (const [part, { pos, col }] of Object.entries(parts)) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    mesh.name = `ice-race-course${part && "-" + part}`; mesh.renderOrder = 1; mesh.receiveShadow = false;
    group.add(mesh); meshes[part] = mesh;
  }
  group.visible = false;
  const setPhase = (phase) => { meshes.down.visible = phase === "down"; meshes.up.visible = phase === "up"; };
  setPhase("down");
  return { group, setPhase };
}
