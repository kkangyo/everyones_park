// 얼음썰매 레이스 코스 선 (8-16): 바깥선(물가)·안쪽선(물가에서 코스 폭만큼)을 빨강·흰색 연석 무늬 띠로, 출발선을 체크무늬로,
// 달리는 쪽을 노란 이중 꺾쇠(»») 화살표로 얼음 위에 그린다.
// 진행 단계(내려갈 때·올라올 때)마다 그 단계에 갈 길만 보인다: 내려갈 때는 북쪽 연못 서쪽(귀환 길)을, 올라올 때는 이미 지난 길을 숨기고,
// 화살표도 그 단계 길에만. 물길 입구를 가로막는 곡선과 물길 안 화살표는 단계 색: 내려갈 때 보라, 올라올 때 연두.
// 선 자리는 shared IceRaceField (서버 판정과 같은 물가·폭·가로막는 선)
import { iceRaceDirection } from "@park/shared";

/** 경계 띠 폭(m) · 무늬 한 칸 길이(m) · 얼음 위로 띄우는 높이(m) · 출발선 체크 한 칸(m) */
const LINE = { width: 0.22, dash: 0.8, lift: 0.03, check: 0.3 };
/** 방향 화살표: 간격(px, scripts/check-ice-race.ts 와 같게) · 꺾쇠 하나의 너비·길이·굵기(m) · 두 꺾쇠 사이(m) */
const ARROW = { gap: 224, width: 0.9, length: 0.5, thick: 0.17, spacing: 0.42 };
const RED = [0.9, 0.22, 0.2], WHITE = [1, 1, 1], BLACK = [0.12, 0.13, 0.16], YELLOW = [1, 0.78, 0.2];
/** 진행 단계 색: 내려갈 때 보라, 올라올 때 연두 */
const PHASE_COLOR = { down: [0.56, 0.3, 0.95], up: [0.55, 0.93, 0.38] };

/**
 * @param THREE
 * @param iceHeightAt (x, z) → 얼음 표면 높이 (칸 단위 좌표)
 * @param field shared IceRaceField
 * @returns { group, setPhase(phase) } group 은 처음엔 숨김. setPhase("down" | "up") 로 그 단계의 가로막는 선·물길 화살표만 보인다
 */
export function buildRaceCourse(THREE, iceHeightAt, field) {
  const parts = { "": { pos: [], col: [] }, down: { pos: [], col: [] }, up: { pos: [], col: [] } };
  const quad = (part, a, b, c, d, color) => { for (const p of [a, b, c, a, c, d]) { parts[part].pos.push(p[0], iceHeightAt(p[0], p[1]) + LINE.lift, p[1]); parts[part].col.push(...color); } };
  // 선을 따라 폭 LINE.width 띠, LINE.dash 마다 color·흰색을 번갈아. part 가 함수면 조각마다 (가운데 점 px) → 넣을 곳 ("", down, up, null = 안 그림)
  const stripe = (part, line, color) => {
    const pts = line.map((p) => [p.x / 32, p.y / 32]);
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const nx = -(bz - az) / len * LINE.width / 2, nz = (bx - ax) / len * LINE.width / 2;
      const to = typeof part === "function" ? part({ x: (ax + bx) * 16, y: (az + bz) * 16 }) : part;
      if (to !== null) quad(to, [ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz], Math.floor(run / LINE.dash) % 2 ? WHITE : color);
      run += len;
    }
  };
  const { outer, inner } = field.lines();
  const partOf = (p) => { const s = field.trackShown(p); return s.down && s.up ? "" : s.down ? "down" : s.up ? "up" : null; };
  for (const line of [...outer, ...inner]) stripe(partOf, line, RED);
  const barriers = field.barriers();
  for (const phase of ["down", "up"]) for (const curve of barriers[phase]) stripe(phase, curve, PHASE_COLOR[phase]);
  // 출발선: 바깥선에서 안쪽선까지, 달리는 쪽으로 두 줄 체크무늬
  const [a, b] = field.startLine(), ax = a.x / 32, az = a.y / 32, ux = (b.x - a.x) / 32, uz = (b.y - a.y) / 32, width = Math.hypot(ux, uz);
  const course = field.course(), forward = iceRaceDirection(0, course), sign = Math.sign(-uz * forward.x + ux * forward.y) || 1;
  const tx = (-uz / width) * sign, tz = (ux / width) * sign, cells = Math.max(1, Math.round(width / LINE.check));
  for (let k = 0; k < cells; k++) for (let row = 0; row < 2; row++) {
    const u0 = k / cells, u1 = (k + 1) / cells, v0 = (row - 1) * LINE.check, v1 = v0 + LINE.check;
    const at = (u, v) => [ax + ux * u + tx * v, az + uz * u + tz * v];
    quad("", at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), (k + row) % 2 ? WHITE : BLACK);
  }
  // 방향 화살표: 중심선을 따라 ARROW.gap 마다 이중 꺾쇠, 그 단계에만. 연못은 노랑, 물길은 그 단계 색
  for (const { at, dir, phase, channel } of field.arrows(ARROW.gap)) {
    const fx = dir.x, fz = dir.y, sx = -fz, sz = fx, cx = at.x / 32, cz = at.y / 32;
    for (const shift of [-ARROW.spacing / 2, ARROW.spacing / 2]) {
      const tip = [cx + fx * (shift + ARROW.length / 2), cz + fz * (shift + ARROW.length / 2)];
      for (const side of [1, -1]) {
        const end = [tip[0] - fx * ARROW.length + sx * side * ARROW.width / 2, tip[1] - fz * ARROW.length + sz * side * ARROW.width / 2];
        const dx = end[0] - tip[0], dz = end[1] - tip[1], len = Math.hypot(dx, dz), nx = -dz / len * ARROW.thick / 2, nz = dx / len * ARROW.thick / 2;
        quad(phase, [tip[0] + nx, tip[1] + nz], [end[0] + nx, end[1] + nz], [end[0] - nx, end[1] - nz], [tip[0] - nx, tip[1] - nz], channel ? PHASE_COLOR[phase] : YELLOW);
      }
    }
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
