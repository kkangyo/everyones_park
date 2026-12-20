// Canonical 3D park scenery: the main game and map editor use this same builder.
(function () {
  function create(THREE, MAP, TRUCK_DEF, renderer, { snowPlay = null, fenceRing = null } = {}) {
    const root = new THREE.Group(), scene = root;
    const MW = MAP.width, MH = MAP.height;
    const layer = (n) => MAP.layers.find((l) => l.name === n);
    const GROUND = layer("ground").data, OBST = layer("obstacles").data;
    const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, tree: 7, fence: 8, rock: 9, wall: 10, benchDown: 11, benchUp: 12, benchLeft: 13, garden: 14, bridge: 15, stage: 16 };
    const prop = (o, k) => (o.properties || []).find((p) => p.name === k)?.value;
    const groundAt = (x, y) => GROUND[y * MW + x];
// ───────── 재질 ─────────
const ramp = new THREE.DataTexture(new Uint8Array([110, 110, 110, 172, 172, 172, 228, 228, 228]), 3, 1, THREE.RGBFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;
const mats = new Map();
const toon = (c) => { if (!mats.has(c)) mats.set(c, new THREE.MeshToonMaterial({ color: c, gradientMap: ramp })); return mats.get(c); };
const glowM = (c) => { const k = "g" + c; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color: c })); return mats.get(k); };
function M(geo, mat, x = 0, y = 0, z = 0, p) { const m = new THREE.Mesh(geo, typeof mat === "number" ? toon(mat) : mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; (p || scene).add(m); return m; }
const geos = new Map();
function rboxGeo(w, h, d, r = 0.05) {
  r = Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002); const k = [w, h, d, r].join(); if (geos.has(k)) return geos.get(k);
  const e = r * 0.05, x = w / 2 - r - e, y = h / 2 - r - e, s = new THREE.Shape();
  s.absarc(x, y, e, 0, Math.PI / 2); s.absarc(-x, y, e, Math.PI / 2, Math.PI); s.absarc(-x, -y, e, Math.PI, Math.PI * 1.5); s.absarc(x, -y, e, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 2 }); g.translate(0, 0, -(d - 2 * r) / 2);
  geos.set(k, g); return g;
}
const box = (w, h, d, c, x, y, z, p, r) => M(rboxGeo(w, h, d, r), c, x, y, z, p);
const SPH = new THREE.SphereGeometry(1, 16, 12);
const cyl = (rt, rb, h, c, x, y, z, p, seg = 10) => M(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, p);
const GLOW_TEX = (() => { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d"); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, "rgba(255,214,140,.9)"); gr.addColorStop(0.5, "rgba(255,180,100,.3)"); gr.addColorStop(1, "rgba(255,170,90,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
function glow(x, y, z, size, p, op = 0.8) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW_TEX, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending })); s.position.set(x, y, z); s.scale.set(size, size, 1); (p || scene).add(s); return s; }
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); const rr = (a, b) => a + (b - a) * rnd();
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ───────── 바닥 높이 (화면 전용, 충돌과 무관) ─────────
// 공원 전체가 큰 언덕으로 완만하게 오르내리고(길도 같이 오르내림), 길에서 먼 눈밭에는 작은 둔덕, 공원 밖 숲은 바깥으로 갈수록 솟은 산자락.
// 연못·광장·트럭·벤치 자리는 이어진 덩어리마다 평평한 단으로 고르고, 연못은 둑보다 낮게 판다
const TILE_H = { [G.snow]: 0.1, [G.snow2]: 0.1, [G.path]: 0, [G.plaza]: 0.02, [G.ice]: -0.32, [G.outside]: 0.18, [G.bridge]: 0.02, [G.stage]: 0.02 };
const SOFT = new Set([G.snow, G.snow2, G.outside]);
const clampX = (x) => Math.max(0, Math.min(MW - 1, x)), clampY = (y) => Math.max(0, Math.min(MH - 1, y));
const gAt = (x, y) => groundAt(clampX(x), clampY(y));
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function vnoise(x, z) { const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1); return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz; }
// 단단한 바닥(길·광장·연못…)에서 떨어진 거리 (칸)
const softDist = new Float32Array(MW * MH);
for (let i = 0; i < MW * MH; i++) softDist[i] = SOFT.has(GROUND[i]) ? 99 : 0;
for (const [s, e, d] of [[0, MW * MH, 1], [MW * MH - 1, -1, -1]]) for (let i = s; i !== e; i += d) {
  const x = i % MW, y = (i / MW) | 0; let v = softDist[i];
  for (const [dx, dy, c] of [[-d, 0, 1], [0, -d, 1], [-d, -d, 1.414], [d, -d, 1.414]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < MW && yy < MH) v = Math.min(v, softDist[yy * MW + xx] + c); }
  softDist[i] = v;
}
const fieldAt = (f, x, z) => { const fx = Math.max(0, Math.min(MW - 1.001, x - 0.5)), fz = Math.max(0, Math.min(MH - 1.001, z - 0.5)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = f[j * MW + i], b = f[j * MW + i + 1], c = f[(j + 1) * MW + i], d = f[(j + 1) * MW + i + 1]; return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
// 공원 안(바깥 숲이 아닌 칸)과, 바깥 칸이 공원 가장자리에서 몇 칸 떨어졌는지 (9칸까지)
const inside = new Uint8Array(MW * MH); for (let i = 0; i < MW * MH; i++) inside[i] = GROUND[i] !== G.outside ? 1 : 0;
const edgeDist = new Uint8Array(MW * MH).fill(255); { const q = []; for (let i = 0; i < MW * MH; i++) if (inside[i]) { edgeDist[i] = 0; q.push(i); } for (let h = 0; h < q.length; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0; if (edgeDist[i] >= 9) continue; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= MW || yy >= MH) continue; const j = yy * MW + xx; if (edgeDist[j] === 255) { edgeDist[j] = edgeDist[i] + 1; q.push(j); } } } }
// 칸마다 바탕 높이: 큰 언덕 + 잔물결 + 바깥 산자락 (지도 맨 끝에서는 다시 낮춰 바깥 바닥과 잇는다).
// 언덕·잔물결은 길·광장·물가에서 RELIEF.flat 칸 안에서는 없애고 RELIEF.full 칸까지 서서히 살린다:
// 길 위에서는 의미 없이 오르락내리락하지 않고, 길에서 떨어진 눈밭만 완만하게 구른다.
// 일부러 둔 높낮이(원형 무대 단, 목교 아치, 연못, 놀이마당 언덕 editor3d.heights)는 아래에서 따로 얹는다
const RELIEF = { flat: 2.5, full: 10 };
const BASE = new Float32Array(MW * MH);
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  const i = y * MW + x, border = Math.min(x, y, MW - 1 - x, MH - 1 - y);
  const relief = smooth(RELIEF.flat, RELIEF.full, softDist[i]);
  BASE[i] = (((vnoise(x * 0.055 + 3.7, y * 0.055 + 11.2) - 0.5) * 3 + (vnoise(x * 0.13 + 50, y * 0.13 + 20) - 0.5) * 0.4) * relief
    + smooth(0, 7, Math.min(9, edgeDist[i])) * (1.3 + vnoise(x * 0.08 + 7, y * 0.08) * 1.4)) * smooth(0, 5, border);
}
// 물(얼음 칸)은 둘레 땅보다 낮게. 이어진 물(얼음·목교)마다 물가 땅 바탕 높이의 아래쪽 WATER_BED.shoreRank 쯤으로 물 높이를 내리고,
// 그래도 물보다 낮은 물가 땅은 물에서 WATER_BED.reach 칸에 걸쳐 서서히 올린다 (물가만 둑처럼 솟지 않고 둘레가 넓게 높아지게). 물가 땅은 물 바탕보다 WATER_BED.rim 이상.
// 목교는 물 높이가 아니라 다리마다 양쪽 물가 땅 평균에 놓는다. WATER_LEVEL = 칸마다 가장 가까운 물의 높이 (물 표면을 평평하게 그린다)
const WATER_BED = { shoreRank: 0.3, rim: 0.05, reach: 10 };
const WATER_LEVEL = new Float32Array(MW * MH);
{
  const wet = (i) => GROUND[i] === G.ice || GROUND[i] === G.bridge, N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const near = (i, f) => { const x = i % MW, y = (i / MW) | 0; for (const [dx, dy] of N4) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < MW && yy < MH) f(yy * MW + xx); } };
  const done = new Uint8Array(MW * MH), levelOf = new Float32Array(MW * MH), from = [];
  for (let i0 = 0; i0 < MW * MH; i0++) {
    if (!wet(i0) || done[i0]) continue;
    const body = [i0]; done[i0] = 1;
    for (let h = 0; h < body.length; h++) near(body[h], (j) => { if (wet(j) && !done[j]) { done[j] = 1; body.push(j); } });
    const ice = body.filter((i) => GROUND[i] === G.ice), shore = new Set();
    for (const i of ice) near(i, (j) => { if (!wet(j) && inside[j]) shore.add(j); });
    const heights = [...shore].map((j) => BASE[j]).sort((a, b) => a - b);
    const avg = body.reduce((s, i) => s + BASE[i], 0) / body.length;
    const level = heights.length ? Math.min(avg, heights[Math.floor(WATER_BED.shoreRank * (heights.length - 1))] - WATER_BED.rim) : avg;
    // 물에서 떨어진 거리(칸)만큼 덜 올린다
    const dist = new Float32Array(MW * MH).fill(Infinity), queue = [...ice];
    for (const i of ice) dist[i] = 0;
    for (let h = 0; h < queue.length; h++) { const i = queue[h]; if (dist[i] >= WATER_BED.reach) continue; near(i, (j) => { if (!wet(j) && dist[j] === Infinity) { dist[j] = dist[i] + 1; queue.push(j); } }); }
    for (const i of queue) {
      if (wet(i)) continue;
      const need = level + WATER_BED.rim - BASE[i];
      if (need > 0) BASE[i] += need * (1 - smooth(1, WATER_BED.reach, dist[i]));
    }
    for (const i of body) { levelOf[i] = level; from.push(i); }
    for (const i of ice) BASE[i] = level;
    // 목교: 다리마다 닿는 물가 땅(올린 뒤) 평균
    const bridgeDone = new Uint8Array(MW * MH);
    for (const b0 of body) {
      if (GROUND[b0] !== G.bridge || bridgeDone[b0]) continue;
      const deck = [b0]; bridgeDone[b0] = 1; let sum = 0, n = 0;
      for (let h = 0; h < deck.length; h++) near(deck[h], (j) => { if (GROUND[j] === G.bridge && !bridgeDone[j]) { bridgeDone[j] = 1; deck.push(j); } else if (!wet(j) && inside[j]) { sum += BASE[j]; n++; } });
      for (const i of deck) BASE[i] = n ? Math.max(sum / n, level + WATER_BED.rim) : level + WATER_BED.rim;
    }
  }
  // 물 밖 칸은 가장 가까운 물의 높이를 이어받는다 (물 표면 가장자리가 땅 쪽으로 들뜨지 않게)
  const seen = new Uint8Array(MW * MH);
  for (const i of from) { seen[i] = 1; WATER_LEVEL[i] = levelOf[i]; }
  for (let h = 0; h < from.length; h++) { const i = from[h]; near(i, (j) => { if (!seen[j]) { seen[j] = 1; WATER_LEVEL[j] = WATER_LEVEL[i]; from.push(j); } }); }
}
// 평평하게 고를 덩어리: 1 = 연못(얼음), 3 = 목교, 2 = 광장·무대·트럭과 벤치 둘레.
// 연못·목교는 이어진 덩어리마다 바탕 높이를 평균으로 맞춘다. 광장 등(2)은 덩어리마다 언덕 기울기를 따르는 판판한 면(PAD_TILT 까지만 기울임)으로 고르고,
// 둘레 PAD_FEATHER 칸은 그 면에서 원래 언덕으로 서서히 이어 붙여 가장자리에 턱·웅덩이가 생기지 않게 한다
const PAD_TILT = 0.08, PAD_TILT_FURNITURE = 0.015, PAD_FEATHER = 5; // 트럭·벤치·식탁이 놓인 덩어리는 거의 수평으로 (가구가 한쪽으로 뜨지 않게)
{
  const cls = new Uint8Array(MW * MH), furniture = new Uint8Array(MW * MH);
  const pad = (l, t, r, b) => { for (let y = Math.max(0, t); y <= Math.min(MH - 1, b); y++) for (let x = Math.max(0, l); x <= Math.min(MW - 1, r); x++) cls[y * MW + x] = furniture[y * MW + x] = 2; };
  for (const o of layer("trucks").objects) pad(Math.floor(o.x / 32) - 2, Math.floor(o.y / 32) - 2, Math.ceil((o.x + o.width) / 32) + 2, Math.ceil((o.y + o.height) / 32) + 2);
  for (const o of [...layer("seats").objects, ...(layer("tables")?.objects || [])]) pad(Math.floor(o.x / 32) - 1, Math.floor(o.y / 32) - 1, Math.ceil((o.x + o.width) / 32), Math.ceil((o.y + o.height) / 32));
  for (let i = 0; i < MW * MH; i++) { const t = GROUND[i]; if (t === G.ice) cls[i] = 1; else if (t === G.bridge) cls[i] = 3; else if (t === G.plaza || t === G.stage) cls[i] = 2; }
  const seen = new Uint8Array(MW * MH), planes = [], owner = new Int32Array(MW * MH).fill(-1);
  for (let i0 = 0; i0 < MW * MH; i0++) {
    if (!cls[i0] || seen[i0]) continue;
    const q = [i0]; seen[i0] = 1;
    for (let h = 0; h < q.length; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= MW || yy >= MH) continue; const j = yy * MW + xx; if (!seen[j] && cls[j] === cls[i0]) { seen[j] = 1; q.push(j); } } }
    let mx = 0, my = 0, mh = 0;
    for (const i of q) { mx += i % MW; my += (i / MW) | 0; mh += BASE[i]; }
    mx /= q.length; my /= q.length; mh /= q.length;
    let bx = 0, by = 0;
    if (cls[i0] === 2) {
      // 최소제곱 평면 기울기, PAD_TILT 로 제한
      let sxx = 0, sxy = 0, syy = 0, sxh = 0, syh = 0;
      for (const i of q) { const x = i % MW - mx, y = ((i / MW) | 0) - my, h = BASE[i] - mh; sxx += x * x; sxy += x * y; syy += y * y; sxh += x * h; syh += y * h; }
      const det = sxx * syy - sxy * sxy;
      if (det > 1e-6) { bx = (sxh * syy - syh * sxy) / det; by = (syh * sxx - sxh * sxy) / det; }
      const limit = q.some((i) => furniture[i]) ? PAD_TILT_FURNITURE : PAD_TILT, tilt = Math.hypot(bx, by);
      if (tilt > limit) { bx *= limit / tilt; by *= limit / tilt; }
      planes.push({ mx, my, mh, bx, by });
      for (const i of q) owner[i] = planes.length - 1;
    }
    for (const i of q) BASE[i] = mh + bx * (i % MW - mx) + by * (((i / MW) | 0) - my);
  }
  // 덩어리 둘레: 가까운 덩어리 면들을 거리만큼 가중해 섞고, 멀어질수록 원래 높이로 (두 덩어리 사이에서도 턱이 지지 않게)
  const wsum = new Float32Array(MW * MH), hsum = new Float32Array(MW * MH), wmax = new Float32Array(MW * MH);
  const members = planes.map(() => []);
  for (let i = 0; i < MW * MH; i++) if (owner[i] >= 0) members[owner[i]].push(i);
  const dist = new Float32Array(MW * MH).fill(Infinity);
  planes.forEach((p, k) => {
    const queue = [...members[k]], touched = [...queue];
    for (const i of queue) dist[i] = 0;
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h], x = i % MW, y = (i / MW) | 0; if (dist[i] >= PAD_FEATHER) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= MW || yy >= MH) continue; const j = yy * MW + xx; if (cls[j] || dist[j] !== Infinity) continue; dist[j] = dist[i] + 1; queue.push(j); touched.push(j); }
    }
    for (const i of touched) {
      if (dist[i] > 0) { const w = 1 - smooth(0, PAD_FEATHER + 1, dist[i]); wsum[i] += w; hsum[i] += w * (p.mh + p.bx * (i % MW - p.mx) + p.by * (((i / MW) | 0) - p.my)); wmax[i] = Math.max(wmax[i], w); }
      dist[i] = Infinity;
    }
  });
  for (let i = 0; i < MW * MH; i++) if (wsum[i] > 0) BASE[i] += (hsum[i] / wsum[i] - BASE[i]) * wmax[i];
}
const baseAt = (x, y) => BASE[clampY(y) * MW + clampX(x)];
// Derive each bridge's length and direction from its connected tiles, including diagonal spans.
// The arch and short bank ramps feed the shared walking height as well as the visible timber.
const isBridgeRoad = (tile) => tile === G.path || tile === G.plaza || tile === G.stage;
const bridgeIds = new Int32Array(MW * MH).fill(-1), bridgeSpans = [];
for (let start = 0; start < GROUND.length; start++) {
  if (GROUND[start] !== G.bridge || bridgeIds[start] !== -1) continue;
  const id = bridgeSpans.length, cells = [start]; bridgeIds[start] = id;
  for (let head = 0; head < cells.length; head++) {
    const i = cells[head], x = i % MW, z = Math.floor(i / MW);
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, nz = z + dz, next = nz * MW + nx;
      if (nx < 0 || nz < 0 || nx >= MW || nz >= MH || GROUND[next] !== G.bridge || bridgeIds[next] !== -1) continue;
      bridgeIds[next] = id; cells.push(next);
    }
  }
  let cx = 0, cz = 0;
  for (const i of cells) { cx += i % MW + 0.5; cz += Math.floor(i / MW) + 0.5; }
  cx /= cells.length; cz /= cells.length;
  let xx = 0, xz = 0, zz = 0;
  for (const i of cells) { const x = i % MW + 0.5 - cx, z = Math.floor(i / MW) + 0.5 - cz; xx += x*x; xz += x*z; zz += z*z; }
  const angle = Math.atan2(2 * xz, xx - zz) / 2, dx = Math.cos(angle), dz = Math.sin(angle);
  let min = Infinity, max = -Infinity;
  for (const i of cells) for (const [ox, oz] of [[0,0],[1,0],[0,1],[1,1]]) {
    const projection = (i % MW + ox) * dx + (Math.floor(i / MW) + oz) * dz;
    min = Math.min(min, projection); max = Math.max(max, projection);
  }
  bridgeSpans.push({ dx, dz, min, length: max - min, rise: Math.min(1.8, (max - min) * 0.18) });
}
function bridgeLiftAt(x, z) {
  let nearest = 1, span;
  const tx = Math.floor(x), tz = Math.floor(z);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
    const nx = tx + ox, nz = tz + oz;
    if (nx < 0 || nz < 0 || nx >= MW || nz >= MH) continue;
    const id = bridgeIds[nz * MW + nx]; if (id === -1) continue;
    const distance = Math.hypot(Math.max(nx - x, 0, x - nx - 1), Math.max(nz - z, 0, z - nz - 1));
    if (distance < nearest) { nearest = distance; span = bridgeSpans[id]; }
  }
  if (!span || nearest >= 0.8) return 0;
  const t = Math.max(0, Math.min(1, (x * span.dx + z * span.dz - span.min) / span.length));
  return span.rise * Math.sin(Math.PI * t) ** 2 * (1 - smooth(0, 0.8, nearest));
}

const HR = 2, HW = MW * HR + 1, HH = MH * HR + 1, HEIGHT = new Float32Array(HW * HH);
const RAISED = { [G.stage]: 0.36, [G.bridge]: 0.16 }; // 덩어리 바탕 높이에서 이만큼 올린 단
for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
  const x = i / HR, z = j / HR; let sum = 0, ws = 0;
  for (let ty = Math.floor(z - 1.8); ty <= Math.floor(z + 1.8); ty++) for (let tx = Math.floor(x - 1.8); tx <= Math.floor(x + 1.8); tx++) {
    const r = Math.hypot(tx + 0.5 - x, ty + 0.5 - z); if (r > 1.8) continue; const w = (1 - r / 1.8) ** 2; sum += (TILE_H[gAt(tx, ty)] + baseAt(tx, ty)) * w; ws += w;
  }
  let h = sum / ws;
  h += (vnoise(x * 0.07, z * 0.07) * 0.65 + vnoise(x * 0.19 + 31, z * 0.19 + 7) * 0.35 - 0.42) * 0.5 * smooth(2, 7, fieldAt(softDist, x, z));
  // 무대·목교는 가장자리만 살짝 깎은 단으로 (칸 경계의 꼭짓점은 반 높이)
  for (const t of [G.stage, G.bridge]) { let k = 0, b = 0; for (const [dx, dz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) if (gAt(Math.floor(x + dx), Math.floor(z + dz)) === t) { k++; b = baseAt(Math.floor(x + dx), Math.floor(z + dz)); } if (k) h = h + (b + RAISED[t] - h) * (k / 4); }
  HEIGHT[j * HW + i] = h + bridgeLiftAt(x, z);
}
// 입구 앞 광장은 평지: 시작 위치에서 낮은 담·입구 문 줄을 넘지 않고 닿는 칸(scripts/decorate-entrance.ts 의 담 안)을 그 평균 높이로 고른다.
// 높이 점마다 둘레 네 칸 중 광장 칸 비율만큼 섞어 가장자리는 부드럽게 이어진다
{
  const spawn = layer("spawns")?.objects?.find((o) => o.name === "entrance"), gate = layer("entrance-design")?.objects?.find((o) => o.type === "entrance-gate");
  if (spawn && gate) {
    const gateRow = Math.floor(gate.y / 32), yard = new Uint8Array(MW * MH), queue = [Math.floor(spawn.y / 32) * MW + Math.floor(spawn.x / 32)];
    yard[queue[0]] = 1;
    for (let n = 0; n < queue.length; n++) {
      const t = queue[n], tx = t % MW, ty = (t / MW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = tx + dx, ny = ty + dy, k = ny * MW + nx;
        if (nx >= 0 && nx < MW && ny > gateRow && ny < MH && !yard[k] && GROUND[k] !== G.outside && OBST[k] !== G.fence) { yard[k] = 1; queue.push(k); }
      }
    }
    const share = (x, z) => { let k = 0; for (const [ox, oz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) { const tx = Math.floor(x + ox), ty = Math.floor(z + oz); if (tx >= 0 && ty >= 0 && tx < MW && ty < MH && yard[ty * MW + tx]) k++; } return k / 4; };
    let sum = 0, n = 0;
    for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) if (share(i / HR, j / HR) === 1) { sum += HEIGHT[j * HW + i]; n++; }
    const level = n ? sum / n : 0;
    // 담 너머 공원 쪽도 YARD_FEATHER 칸에 걸쳐 광장 높이에서 원래 언덕으로 서서히 이어 붙인다 (담을 따라 턱이 지지 않게)
    const YARD_FEATHER = 6, yardDist = new Float32Array(MW * MH).fill(Infinity), ring = [...queue];
    for (const t of ring) yardDist[t] = 0;
    for (let n = 0; n < ring.length; n++) {
      const t = ring[n], tx = t % MW, ty = (t / MW) | 0; if (yardDist[t] >= YARD_FEATHER) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + dx, ny = ty + dy, k = ny * MW + nx; if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || yardDist[k] !== Infinity || GROUND[k] === G.ice || GROUND[k] === G.bridge) continue; yardDist[k] = yardDist[t] + 1; ring.push(k); }
    }
    for (let k = 0; k < MW * MH; k++) yardDist[k] = Math.min(yardDist[k], YARD_FEATHER + 1);
    for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
      const w = Math.max(share(i / HR, j / HR), 1 - smooth(0, YARD_FEATHER + 1, fieldAt(yardDist, i / HR, j / HR)));
      if (w) HEIGHT[j * HW + i] += (level - HEIGHT[j * HW + i]) * w;
    }
  }
}
function editHeightAt(x, z) {
  const xx = x - 0.5, zz = z - 0.5, ix = Math.floor(xx), iz = Math.floor(zz), u = xx - ix, v = zz - iz;
  const h = (dx, dz) => MAP.editor3d?.heights?.[(iz + dz) * MW + ix + dx] || 0;
  return h(0, 0) * (1-u) * (1-v) + h(1, 0) * u * (1-v) + h(0, 1) * (1-u) * v + h(1, 1) * u * v;
}
function heightAt(x, z) {
  const fx = Math.max(0, Math.min(HW - 1.001, x * HR)), fz = Math.max(0, Math.min(HH - 1.001, z * HR)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = HEIGHT[j * HW + i], b = HEIGHT[j * HW + i + 1], c = HEIGHT[(j + 1) * HW + i], d = HEIGHT[(j + 1) * HW + i + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v + editHeightAt(x, z);
}

// Collision/character height stays on the deck; the rendered riverbed is below the water.
const isWaterTile = (tile) => tile === G.ice || tile === G.bridge;
function waterHeightAt(x, z) {
  return fieldAt(WATER_LEVEL, x, z) - 0.32 + editHeightAt(x, z);
}
function terrainHeightAt(x, z) {
  const touching = [-0.01, 0.01].flatMap((dx) => [-0.01, 0.01].map((dz) => gAt(Math.floor(x + dx), Math.floor(z + dz))));
  // The abutment meets the full width of the road; excavating it into the riverbed
  // would leave a visible gap and a drop at the bridge entrance.
  if (touching.includes(G.bridge) && touching.some(isBridgeRoad)) return heightAt(x, z);
  return touching.some(isWaterTile) ? Math.min(heightAt(x, z), waterHeightAt(x, z) - 0.22) : heightAt(x, z);
}

// ───────── 바닥 텍스처 (1칸 = 8px): 눈·길·얼음 경계는 칸 모양 대신 둥글게 섞고, 광장·목교·무대만 반듯하게 ─────────
{
  const S = 8, CW = MW * S, CH = MH * S, c = document.createElement("canvas"); c.width = CW; c.height = CH; const g = c.getContext("2d");
  const img = g.createImageData(CW, CH), px = img.data;
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const C = { snow: hex("#eef2fb"), snowB: hex("#e4eaf7"), snowW: hex("#fbfcff"), out: hex("#e6ebf6"), path: hex("#ddd3cc"), pathD: hex("#cfc4bc"), pathL: hex("#e9e1db"), ice: hex("#bcdcf0"), iceL: hex("#e2f2fb"), iceRim: hex("#d6eaf6"),
    pz: [hex("#e9dfd6"), hex("#dfd3c8"), hex("#e4d6c6")], pzLine: hex("#cbbdb1"), plank: hex("#b69b72"), plankD: hex("#94795a"), stage: hex("#c9c2b6"), stageD: hex("#b4ab9d") };
  const NAT = (t) => t === G.ice ? 2 : t === G.path || t === G.plaza || t === G.bridge || t === G.stage ? 1 : 0; // 0 눈 1 다져진 길 2 얼음
  const sc = [0, 0, 0];
  // 비탈 음영을 무늬에 살짝 굽는다: 위에서 내려다봐도 언덕이 읽히게 (해가 오는 서·남쪽 비탈은 밝게, 반대쪽은 어둡게)
  const SHADE = new Float32Array(HW * HH);
  for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
    const hx = HEIGHT[j * HW + Math.min(i + 1, HW - 1)] - HEIGHT[j * HW + Math.max(i - 1, 0)], hz = HEIGHT[Math.min(j + 1, HH - 1) * HW + i] - HEIGHT[Math.max(j - 1, 0) * HW + i];
    SHADE[j * HW + i] = Math.max(0.8, Math.min(1.08, 1 + (hx - hz) * 0.3));
  }
  const shadeAt = (pxl, py) => { const u = Math.min(HW - 1.001, (pxl + 0.5) / S * HR), v = Math.min(HH - 1.001, (py + 0.5) / S * HR), i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * HW + i;
    return SHADE[k] + (SHADE[k + 1] - SHADE[k]) * fu + (SHADE[k + HW] - SHADE[k]) * fv + (SHADE[k] - SHADE[k + 1] - SHADE[k + HW] + SHADE[k + HW + 1]) * fu * fv; };
  for (let py = 0; py < CH; py++) for (let pxl = 0; pxl < CW; pxl++) {
    const tx = (pxl / S) | 0, ty = (py / S) | 0, lx = pxl % S, ly = py % S, own = gAt(tx, ty), hp = hash(pxl, py);
    let col;
    if (own === G.plaza) { const k = (lx >> 2) + (ly >> 2) * 2, hk = hash(tx * 2 + (lx >> 2), ty * 2 + (ly >> 2)); col = (lx & 3) === 3 || (ly & 3) === 3 ? C.pzLine : hk > 0.9 && (ly & 3) < 2 ? C.snowW : C.pz[(hk * 3) | 0]; }
    else if (own === G.bridge) col = ly === 3 || ly === 7 ? C.plankD : C.plank;
    else if (own === G.stage) col = lx === 3 ? C.stageD : C.stage;
    else {
      // 주변 네 칸 중심에서 이중선형으로 섞고 노이즈로 흔들어 가장 센 종류를 고른다
      const u = pxl / S + 0.5 / S - 0.5, v = py / S + 0.5 / S - 0.5, i0 = Math.floor(u), j0 = Math.floor(v), fu = u - i0, fv = v - j0;
      sc[0] = sc[1] = sc[2] = 0;
      sc[NAT(gAt(i0, j0))] += (1 - fu) * (1 - fv); sc[NAT(gAt(i0 + 1, j0))] += fu * (1 - fv); sc[NAT(gAt(i0, j0 + 1))] += (1 - fu) * fv; sc[NAT(gAt(i0 + 1, j0 + 1))] += fu * fv;
      const wob = (vnoise(pxl * 0.09, py * 0.09) - 0.5) * 0.34 + (hp - 0.5) * 0.08;
      sc[1] += wob; sc[2] -= wob * 0.6;
      const k = sc[2] > sc[0] && sc[2] > sc[1] ? 2 : sc[1] > sc[0] ? 1 : 0, margin = k === 2 ? sc[2] - Math.max(sc[0], sc[1]) : 1;
      if (k === 2) col = margin < 0.07 ? C.iceRim : vnoise(pxl * 0.05 + py * 0.02, py * 0.4) > 0.78 ? C.iceL : C.ice;
      else if (k === 1) col = hp < 0.06 ? C.pathD : hp > 0.95 ? C.pathL : C.path;
      else { const base = own === G.outside ? C.out : C.snow, n = vnoise(pxl * 0.03 + 9, py * 0.03); col = hp < 0.004 ? C.snowW : n < 0.3 ? C.snowB : base; }
    }
    const o = (py * CW + pxl) * 4, sh = shadeAt(pxl, py); px[o] = Math.min(255, col[0] * sh); px[o + 1] = Math.min(255, col[1] * sh); px[o + 2] = Math.min(255, col[2] * sh); px[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(window.ParkGround.compose(c, MAP, shadeAt)); tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const geo = new THREE.PlaneGeometry(MW, MH, MW * HR, MH * HR).rotateX(-Math.PI / 2), gp = geo.attributes.position;
  for (let k = 0; k < gp.count; k++) gp.setY(k, terrainHeightAt(gp.getX(k) + MW / 2, gp.getZ(k) + MH / 2));
  geo.computeVertexNormals();
  // 바닥은 계단 음영 대신 부드러운 음영 (눈 언덕이 매끈하게 보이도록)
  const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
  ground.name = "park-terrain";
  ground.position.set(MW / 2, 0, MH / 2); ground.receiveShadow = true; scene.add(ground);
  // 지도 바깥 바닥: 지도를 둘러싼 네 장 (지도 안의 낮은 땅을 뚫고 올라오지 않게 가운데는 비운다)
  for (const [w, d, x, z] of [[MW + 60, 30, MW / 2, -15], [MW + 60, 30, MW / 2, MH + 15], [30, MH, -15, MH / 2], [30, MH, MW + 15, MH / 2]]) {
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), toon(0xcfd6ea)); rim.position.set(x, 0.05, z); scene.add(rim);
  }
}

// ───────── 얼어붙은 호수: 목교 밑까지 이어진 한 장의 얼음 ─────────
// 마스크 R = 물 칸, G = 물가에서 떨어진 칸 수 / ICE_DEPTH (물 안쪽만, 8방향 거리). 가운데로 갈수록 깊고 맑은 청록 얼음,
// 물가는 하얀 서리·눈 가루. 금·스케이트 자국·얼어붙은 기포는 칸 좌표로 정해져 늘 같은 자리에 있다
const ICE_DEPTH = 8;
const waterPositions = [], waterIndices = [], wetPixels = new Uint8Array(MW * MH * 4);
{
  const dist = new Float32Array(MW * MH).fill(Infinity), queue = [];
  for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
    const i = z * MW + x; if (!isWaterTile(GROUND[i])) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !isWaterTile(gAt(x + dx, z + dz)))) { dist[i] = 0.5; queue.push(i); }
  }
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h], x = i % MW, z = (i - x) / MW;
    for (const [dx, dz, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [-1, 1, 1.41], [1, -1, 1.41], [-1, -1, 1.41]]) {
      const nx = x + dx, nz = z + dz, j = nz * MW + nx;
      if (nx < 0 || nz < 0 || nx >= MW || nz >= MH || !isWaterTile(GROUND[j]) || dist[j] <= dist[i] + w) continue;
      dist[j] = dist[i] + w; queue.push(j);
    }
  }
  for (let i = 0; i < MW * MH; i++) {
    const wet = isWaterTile(GROUND[i]) ? 255 : 0, deep = wet ? Math.round(Math.min(1, dist[i] / ICE_DEPTH) * 255) : 0;
    wetPixels.set([wet, deep, 0, 255], i * 4);
  }
}
const waterMask = new THREE.DataTexture(wetPixels, MW, MH, THREE.RGBAFormat);
waterMask.minFilter = waterMask.magFilter = THREE.LinearFilter; waterMask.needsUpdate = true;
for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
  if (![-1, 0, 1].some((dx) => [-1, 0, 1].some((dz) => isWaterTile(gAt(x + dx, z + dz))))) continue;
  const start = waterPositions.length / 3;
  for (const [dx, dz] of [[0, 0], [0, 1], [1, 0], [1, 1]]) waterPositions.push(x + dx, waterHeightAt(x + dx, z + dz), z + dz);
  waterIndices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
}
const waterGeometry = new THREE.BufferGeometry();
waterGeometry.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3)); waterGeometry.setIndex(waterIndices);
waterGeometry.computeVertexNormals();
const waterMaterial = new THREE.ShaderMaterial({
  uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uNight: { value: 0 }, uMask: { value: waterMask }, uMapSize: { value: new THREE.Vector2(MW, MH) } }, fog: true,
  vertexShader: `
    varying vec2 vWater; varying vec3 vWorld;
    #include <fog_pars_vertex>
    void main() {
      vWater = position.xz;
      vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz;
      vec4 mvPosition = viewMatrix * world;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `
    uniform float uTime; uniform float uNight; uniform sampler2D uMask; uniform vec2 uMapSize; varying vec2 vWater; varying vec3 vWorld;
    #include <fog_pars_fragment>
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
    // 얼음 금: 보로노이 칸 경계(가장 가까운 두 점의 거리 차)가 가는 선이 된다. 칸마다 선이 있거나 없거나
    float cracks(vec2 p, float width) {
      vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0; vec2 c1 = vec2(0.0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y)), o = hash2(i + g), r = g + o - f; float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; c1 = i + g; } else if (d < d2) d2 = d;
      }
      float edge = sqrt(d2) - sqrt(d1);
      return (1.0 - smoothstep(0.0, width, edge)) * step(0.72, hash(c1 * 1.7));
    }
    void main() {
      vec2 p = vWater;
      vec4 mask = texture2D(uMask, p / uMapSize);
      float wet = mask.r;
      float shore = 0.48 + sin(p.x * 7.0 + sin(p.y * 5.0)) * 0.045;
      if (wet < shore) discard;
      float deep = smoothstep(0.0, 1.0, mask.g);
      float cloud = fbm(p * 0.35);
      // 깊은 얼음(청록) → 얕은 얼음(하늘색) → 물가 서리(흰색). 구름 같은 얼룩으로 경계를 흐트린다
      vec3 color = mix(vec3(0.66, 0.84, 0.91), vec3(0.30, 0.56, 0.68), clamp(deep * 1.15 - 0.1 + (cloud - 0.5) * 0.5, 0.0, 1.0));
      color = mix(color, vec3(0.80, 0.91, 0.95), smoothstep(0.55, 0.85, fbm(p * 0.9 + 3.0)) * 0.45);
      // 얼음 속에 갇힌 하얀 기포: 깊은 곳 몇 군데에만 작은 무리로
      vec2 bc = floor(p * 2.5), bf = fract(p * 2.5) - 0.5 - (hash2(bc) - 0.5) * 0.6;
      float bubble = (1.0 - smoothstep(0.03, 0.08, length(bf))) * step(0.9, hash(bc + 4.0)) * smoothstep(0.62, 0.8, fbm(p * 0.4 + 21.0)) * smoothstep(0.25, 0.7, deep);
      color = mix(color, vec3(0.86, 0.94, 0.98), bubble * 0.55);
      // 금: 큰 금(칸 약 3m)과 잔금. 얼음 속 금은 하얗게, 가장자리는 살짝 어둡게
      float crack = max(cracks(p * 0.22, 0.03), cracks(p * 0.7 + 9.0, 0.04) * 0.5 * smoothstep(0.55, 0.75, fbm(p * 0.3 + 2.0))) * smoothstep(0.42, 0.7, fbm(p * 0.45 + 7.0));
      color = mix(color, vec3(0.93, 0.97, 1.0), crack * 0.6);
      // 스케이트 자국: 길게 휘어진 가는 선이 군데군데 끊겨 지나간다
      float scratch = 0.0;
      for (int k = 0; k < 3; k++) {
        float a = float(k) * 2.1 + 0.4; vec2 dir = vec2(cos(a), sin(a)), nrm = vec2(-dir.y, dir.x);
        float u = dot(p, nrm) * 1.6 + sin(dot(p, dir) * 0.45 + float(k) * 3.0) * 1.2;
        float line = 1.0 - smoothstep(0.0, 0.03, abs(fract(u * 0.5) - 0.5));
        scratch += line * smoothstep(0.7, 0.8, noise(vec2(dot(p, dir) * 0.35, floor(u * 0.5) * 3.1 + float(k) * 11.0)));
      }
      color = mix(color, vec3(0.90, 0.96, 0.99), min(scratch, 1.0) * 0.22);
      // 물가 서리·눈 가루: 물가 1~2칸이 눈이 날려 쌓인 듯 하얗고 고르지 않다
      float frost = 1.0 - smoothstep(0.02, 0.22 + fbm(p * 1.3) * 0.18, mask.g);
      float drift = smoothstep(0.45, 0.75, fbm(p * 2.2 + 5.0)) * smoothstep(0.5, 0.0, mask.g);
      color = mix(color, vec3(0.94, 0.97, 1.0), clamp(frost * 0.85 + drift * 0.5, 0.0, 1.0));
      float rim = 1.0 - smoothstep(shore, shore + 0.12, wet);
      color = mix(color, vec3(0.97, 0.98, 1.0), rim * 0.8);
      // 윤기: 비스듬히 볼수록 하늘이 비치고, 해가 비치는 쪽엔 반짝임. 잔 요철로 반사가 고르지 않게
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 N = normalize(vec3((noise(p * 4.0) - 0.5) * 0.12, 1.0, (noise(p * 4.0 + 31.0) - 0.5) * 0.12));
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 sky = mix(vec3(0.86, 0.92, 1.0), vec3(0.22, 0.27, 0.42), uNight);
      color = mix(color, sky, fresnel * 0.45 * (1.0 - frost));
      vec3 L = normalize(vec3(-3.0, 7.0, 5.0));
      float spec = pow(max(dot(N, normalize(L + V)), 0.0), 90.0) * (1.0 - frost) * (1.0 - uNight);
      vec2 sc = floor(p * 6.0), sf = fract(p * 6.0) - 0.5 - (hash2(sc + 8.0) - 0.5) * 0.7;
      float sparkle = (1.0 - smoothstep(0.0, 0.06, length(sf))) * step(0.97, hash(sc)) * (0.5 + 0.5 * sin(uTime * 2.5 + hash(sc + 3.0) * 6.28)) * (1.0 - deep * 0.6);
      color += vec3(1.0, 0.98, 0.92) * (spec * 0.55 + sparkle * 0.35);
      gl_FragColor = vec4(color * mix(vec3(1.0), vec3(0.42, 0.47, 0.60), uNight), 1.0);
      #include <fog_fragment>
    }`,
});
const water = new THREE.Mesh(waterGeometry, waterMaterial); water.name = 'frozen-lake'; water.receiveShadow = false; scene.add(water);

// Separate timber slabs have visible thickness, gaps and an open water channel below.
const deckPositions = [], deckColors = [];
const faces = [[0, 2, 1, 1, 2, 3], [4, 5, 6, 5, 7, 6], [0, 1, 4, 1, 5, 4], [2, 6, 3, 3, 6, 7], [0, 4, 2, 2, 4, 6], [1, 3, 5, 3, 7, 5]];
for (let z = 0; z < MH; z++) for (let x = 0; x < MW; x++) {
  if (gAt(x, z) !== G.bridge) continue;
  for (let plank = 0; plank < 4; plank++) {
    const x0 = x + 0.008, x1 = x + 0.992, z0 = z + plank / 4 + 0.008, z1 = z + (plank + 1) / 4 - 0.008;
    const corners = [[x0,z0], [x1,z0], [x0,z1], [x1,z1]];
    const vertices = [0, 1].flatMap((bottom) => corners.map(([px,pz]) => [px, heightAt(px,pz) - bottom * 0.12, pz]));
    const color = new THREE.Color().setHSL(0.095, 0.29, 0.44 + hash(x * 4 + plank, z) * 0.10);
    for (const face of faces) for (const i of face) { deckPositions.push(...vertices[i]); deckColors.push(color.r, color.g, color.b); }
  }
}
const deckGeometry = new THREE.BufferGeometry();
deckGeometry.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
deckGeometry.setAttribute('color', new THREE.Float32BufferAttribute(deckColors, 3)); deckGeometry.computeVertexNormals();
const deck = new THREE.Mesh(deckGeometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
deck.name = 'bridge-deck'; deck.castShadow = deck.receiveShadow = true; scene.add(deck);

// ───────── 장애물: 나무·바위·생울타리·울타리 (인스턴싱) ─────────
// 공원 전체를 한 덩어리로 그리면 화면·그림자 밖 나무(1,500그루)까지 매 프레임 그린다.
// CHUNK 칸 구역마다 따로 묶고 구역을 감싸는 구를 주어, 카메라·그림자 범위 밖 구역은 통째로 건너뛴다
const CHUNK = 16;
function instanced(geo, color, items, fn, mat) {
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const chunks = new Map(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), sph = new THREE.Sphere();
  for (const it of items) {
    q.setFromAxisAngle(up, it.rot || 0); fn(it, p, s, q);
    const k = Math.floor(p.x / CHUNK) + "," + Math.floor(p.z / CHUNK); if (!chunks.has(k)) chunks.set(k, []);
    chunks.get(k).push(m4.compose(p, q, s).clone());
  }
  return [...chunks.values()].map((list) => {
    // 구역마다 경계 구가 달라서 BufferGeometry 껍데기만 새로 만들고 정점 버퍼는 함께 쓴다 (GPU 메모리는 그대로)
    const g = new THREE.BufferGeometry(), box = new THREE.Box3(); g.setIndex(geo.index); for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
    for (const m of list) { sph.copy(geo.boundingSphere).applyMatrix4(m); box.expandByPoint(p.copy(sph.center).addScalar(sph.radius)).expandByPoint(p.copy(sph.center).addScalar(-sph.radius)); }
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const im = new THREE.InstancedMesh(g, mat || toon(color), list.length); list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = im.receiveShadow = true; im.frustumCulled = true; scene.add(im); return im; // r128 InstancedMesh 는 기본값이 false
  });
}
const SNOWM = new THREE.MeshLambertMaterial({ color: 0xf6f8fd });
const BARE = window.ParkTrees.styles.filter((s) => s.id.startsWith("bare"));
const trees = [], rocks = [], hedges = [], fences = [], pines = [], spruces = [], bare = BARE.map(() => []);
// 남쪽 입구 울타리: landmarks "entrance" 점에서 ENTRANCE_FENCE.radius 칸 안의 공원 경계(밖 칸 중 상하좌우에 공원 안 칸이 있는 것).
// 그 둘레 ENTRANCE_FENCE.clear 칸에는 바깥 숲 나무를 심지 않고, 아래에서 경계를 따라 돌기둥·철 난간 울타리를 세운다 (scripts/decorate-entrance.ts 와 같은 반지름)
const ENTRANCE_FENCE = { radius: 30, clear: 9 };
const entranceAt = layer("landmarks")?.objects?.find((o) => o.name === "entrance");
const entranceFence = [];
if (entranceAt) {
  const ex = entranceAt.x / 32, ey = entranceAt.y / 32;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (inside[y * MW + x] || Math.hypot(x + 0.5 - ex, y + 0.5 - ey) > ENTRANCE_FENCE.radius) continue;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => inside[(y + dy) * MW + x + dx]);
    if (near.length) entranceFence.push({ x, y, nx: near.reduce((a, [dx]) => a + dx, 0) / near.length, ny: near.reduce((a, [, dy]) => a + dy, 0) / near.length, a: Math.atan2(y + 0.5 - ey, x + 0.5 - ex) });
  }
}
// 입구 앞 광장과 공원 안을 나누는 낮은 담: 같은 구역 안의 울타리 칸 (놀이마당 둘레 울타리는 빼고). 아래에서 돌담으로 그린다
const isEntranceWall = (x, y) => !!entranceAt && OBST[y * MW + x] === G.fence && !fenceRing?.has(y * MW + x) && Math.hypot(x + 0.5 - entranceAt.x / 32, y + 0.5 - entranceAt.y / 32) <= ENTRANCE_FENCE.radius;
const nearEntranceFence = (x, y) => entranceFence.some((f) => Math.abs(f.x - x) <= ENTRANCE_FENCE.clear && Math.abs(f.y - y) <= ENTRANCE_FENCE.clear && Math.hypot(f.x - x, f.y - y) <= ENTRANCE_FENCE.clear);
// 공원 바깥에 놓인 가게(호떡 수레 등) 칸과 그 둘레 2칸에는 바깥 숲 나무를 심지 않는다 (가게 모델과 겹치지 않게)
const TRUCK_CLEAR = 2;
const nearTruck = (x, y) => layer("trucks").objects.some((o) => x >= o.x / 32 - TRUCK_CLEAR && x < (o.x + o.width) / 32 + TRUCK_CLEAR && y >= o.y / 32 - TRUCK_CLEAR && y < (o.y + o.height) / 32 + TRUCK_CLEAR);
const entranceStones = (layer("entrance-design")?.objects || []).filter((o) => o.type === "entrance-stone");
const inEntranceStone = (x, z) => entranceStones.some((o) => x >= o.x / 32 && x < (o.x + o.width) / 32 && z >= o.y / 32 && z < (o.y + o.height) / 32);
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  if (inEntranceStone(x, y)) continue; // Its blocked tiles use the custom stone below.
  const o = OBST[y * MW + x], h = hash(x, y), h2 = hash(y * 3 + 7, x * 5 + 1), h3 = hash(x + 101, y + 57);
  let t = null, park = false;
  if (o === G.tree) { t = { x: x + 0.5 + (h - 0.5) * 0.4, z: y + 0.5 + (h2 - 0.5) * 0.4 }; park = true; }
  else if (o === G.wall && !inside[y * MW + x] && edgeDist[y * MW + x] <= 8 && h < 0.22 && !nearTruck(x, y) && !nearEntranceFence(x, y)) t = { x: x + 0.5 + (h2 - 0.5) * 0.7, z: y + 0.5 + (h - 0.5) * 0.7 };
  if (t) {
    const chosen = park && MAP.editor3d?.trees?.[y * MW + x];
    t.rot = chosen ? 0 : h3 * 6.28; t.v = chosen ? 0.5 : h2; trees.push(t);
    if (!park) {
      // A more open perimeter with larger silhouettes and a mix of all winter species.
      // Coordinate hashes keep the grove stable across reloads and editor rebuilds.
      const pick = hash(x + 307, y + 911);
      t.s = 1.3 + hash(x + 503, y + 701) * 0.6; t.sy = 1;
      if (pick < 0.22) pines.push(t);
      else if (pick < 0.42) spruces.push(t);
      else bare[Math.min(BARE.length - 1, Math.floor(hash(x + 887, y + 199) * BARE.length))].push(t);
      continue;
    }
    if (chosen) {
      t.x = x + 0.5; t.z = y + 0.5; t.s = MAP.editor3d?.treeScales?.[y * MW + x] ?? 1; t.sy = 1;
      if (chosen === "pine") pines.push(t);
      else if (chosen === "spruce") spruces.push(t);
      else bare[Math.min(BARE.length - 1, Number(chosen.slice(4)) || 0)].push(t);
      continue;
    }
    const pick = h3; // Interior automatic trees retain the original species balance.
    if (pick < 0.28) { t.s = 0.8 + h * 0.5; t.sy = (0.85 + h2 * 0.4) * 1.06; pines.push(t); }
    else if (pick < 0.4) { t.s = 0.75 + h * 0.35; t.sy = (1.1 + h2 * 0.5) * 1.06; spruces.push(t); }
    else { const k = Math.floor(hash(x * 7, y * 13) * BARE.length); t.s = 0.85 + h * 0.35; t.sy = (0.9 + h2 * 0.2) * 1.06; bare[k].push(t); }
    if (park) t.s *= MAP.editor3d?.treeScales?.[y * MW + x] ?? 1;
    continue;
  }
  if (o === G.rock) rocks.push({ x: x + 0.5, z: y + 0.5, s: 0.7 + h * 0.4, rot: h * 6 });
  else if (o === G.garden) hedges.push({ x: x + 0.5 + (h2 - 0.5) * 0.3, z: y + 0.5 + (h3 - 0.5) * 0.3, s: 0.75 + h * 0.45, sy: 0.7 + h3 * 0.6, rot: h2 * 6.28, v: h3 });
  else if (o === G.fence && !fenceRing?.has(y * MW + x) && !isEntranceWall(x, y)) fences.push({ x: x + 0.5, z: y + 0.5, rot: 0 }); // 놀이마당 둘레 울타리는 아래에서 따로
}
// Merge the branches of each species once, then instance the complete tree.
const treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
const treeLists = new Map([["pine", pines], ["spruce", spruces], ...BARE.map((s, i) => [s.id, bare[i]])]);
for (const [id, list] of treeLists) {
  if (!list.length) continue;
  const parts = window.ParkTrees.geometry(THREE, id, 7919 + window.ParkTrees.styles.findIndex((s) => s.id === id) * 101);
  for (const part of parts) {
    for (const mesh of instanced(part.geometry, 0, list, (t, p, s) => { p.set(t.x, heightAt(t.x, t.z), t.z); s.set(t.s, t.s * t.sy, t.s); }, treeMaterial)) { mesh.userData.treeStyle = id; mesh.userData.treePart = part.part; }
  }
}
const SBALL = new THREE.IcosahedronGeometry(1, 2), CAP = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
// 나무 밑동에 쌓인 눈
const MOUND = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
instanced(MOUND, 0, trees, (t, p, s) => { p.set(t.x, heightAt(t.x, t.z) - 0.02, t.z); s.set(0.42 * t.s, 0.1, 0.36 * t.s); }, SNOWM);
// 바위: 둥근 조약돌 + 눈 모자
instanced(SBALL, 0xa9a6b8, rocks, (t, p, s) => { p.set(t.x, 0.16 * t.s + heightAt(t.x, t.z), t.z); s.set(0.4 * t.s, 0.3 * t.s, 0.36 * t.s); });
instanced(CAP, 0, rocks, (t, p, s) => { p.set(t.x, 0.24 * t.s + heightAt(t.x, t.z), t.z); s.set(0.34 * t.s, 0.17 * t.s, 0.3 * t.s); }, SNOWM);
// 생울타리 덤불: 크기·높이·색을 섞어 줄 맞춘 공처럼 보이지 않게
const BUSH = SBALL;
[0x5a9e7e, 0x4d9073, 0x6aa77f].forEach((c, k) => { const l = hedges.filter((t) => Math.floor(t.v * 3) === k); if (!l.length) return;
  instanced(BUSH, c, l, (t, p, s) => { p.set(t.x, 0.26 * t.sy + heightAt(t.x, t.z), t.z); s.set(0.58 * t.s, 0.36 * t.sy, 0.5 * t.s); }); });
instanced(MOUND, 0, hedges, (t, p, s) => { p.set(t.x, 0.42 * t.sy + heightAt(t.x, t.z), t.z); s.set(0.4 * t.s, 0.16, 0.34 * t.s); }, SNOWM);
instanced(new THREE.CylinderGeometry(0.1, 0.11, 0.5, 10), 0xb89070, fences, (t, p, s) => { p.set(t.x, 0.25 + heightAt(t.x, t.z), t.z); s.setScalar(1); });
instanced(SBALL, 0xffffff, fences, (t, p, s) => { p.set(t.x, 0.53 + heightAt(t.x, t.z), t.z); s.set(0.12, 0.08, 0.12); });

// ───────── 남쪽 입구 큰 울타리 ─────────
// 경계 칸을 입구 점에서 본 각도 순으로 이어, 공원 쪽 칸 끝(nx·ny 쪽으로 0.45칸)에 놓고 부드럽게 다듬는다.
// 돌기둥(눈 모자) 사이에 낮은 돌담 + 짙은 철 난간(창끝 살). 기둥은 ENTRANCE_WALL.pillar m 마다
if (entranceFence.length > 1) {
  const ENTRANCE_WALL = { pillar: 3.2, bar: 0.17, h: 1.55, stone: 0xd8cab6, cap: 0xb9a78f, iron: 0x2e3838 };
  const chain = entranceFence.sort((p, q) => q.a - p.a).map((f) => ({ x: f.x + 0.5 + f.nx * 0.45, z: f.y + 0.5 + f.ny * 0.45 }));
  // 계단처럼 꺾인 경계를 이웃 평균으로 다듬는다 (양 끝은 그대로)
  let line = chain;
  for (let pass = 0; pass < 3; pass++) line = line.map((p, i) => i === 0 || i === line.length - 1 ? p : { x: (line[i - 1].x + p.x * 2 + line[i + 1].x) / 4, z: (line[i - 1].z + p.z * 2 + line[i + 1].z) / 4 });
  // 고르게 다시 나눈다: 난간 살 간격으로 점을 찍고, 기둥 간격마다 기둥
  const pts = [line[0]];
  for (let i = 1, carry = 0; i < line.length; i++) {
    const a = line[i - 1], b = line[i], len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = ENTRANCE_WALL.bar - carry; d <= len; d += ENTRANCE_WALL.bar) pts.push({ x: a.x + (b.x - a.x) * d / len, z: a.z + (b.z - a.z) * d / len });
    carry = (carry + len) % ENTRANCE_WALL.bar;
  }
  const every = Math.round(ENTRANCE_WALL.pillar / ENTRANCE_WALL.bar), pillars = [], bars = [], spans = [];
  pts.forEach((p, i) => { p.y = heightAt(p.x, p.z); if (i % every === 0 || i === pts.length - 1) pillars.push(p); else bars.push(p); });
  for (let i = 1; i < pts.length; i++) spans.push([pts[i - 1], pts[i]]);
  const yawOf = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const span = (h, sx, sy, color, mat) => instanced(BOX1, color, spans, ([a, b], p, s, q) => {
    p.set((a.x + b.x) / 2, (a.y + b.y) / 2 + h, (a.z + b.z) / 2); q.setFromAxisAngle(UPV, yawOf(a, b)); s.set(sx, sy, Math.hypot(b.x - a.x, b.z - a.z) + 0.01);
  }, mat);
  const BOX1 = new THREE.BoxGeometry(1, 1, 1), UPV = new THREE.Vector3(0, 1, 0);
  // 돌담 + 눈
  span(0.14, 0.3, 0.28, ENTRANCE_WALL.stone); span(0.3, 0.34, 0.05, 0, SNOWM);
  // 철 난간: 살 + 창끝, 위·아래 가로대
  instanced(new THREE.CylinderGeometry(0.022, 0.022, 1, 6), ENTRANCE_WALL.iron, bars, (t, p, s) => { p.set(t.x, t.y + 0.28 + (ENTRANCE_WALL.h - 0.28) / 2, t.z); s.set(1, ENTRANCE_WALL.h - 0.28, 1); });
  instanced(new THREE.ConeGeometry(0.045, 0.12, 6), ENTRANCE_WALL.iron, bars, (t, p, s) => { p.set(t.x, t.y + ENTRANCE_WALL.h + 0.06, t.z); s.setScalar(1); });
  span(0.5, 0.04, 0.04, ENTRANCE_WALL.iron); span(ENTRANCE_WALL.h - 0.08, 0.04, 0.05, ENTRANCE_WALL.iron);
  // 돌기둥 + 갓돌 + 눈 모자 + 동그란 꼭지
  instanced(BOX1, ENTRANCE_WALL.stone, pillars, (t, p, s) => { p.set(t.x, t.y + 0.95, t.z); s.set(0.44, 1.9, 0.44); });
  instanced(BOX1, ENTRANCE_WALL.cap, pillars, (t, p, s) => { p.set(t.x, t.y + 1.96, t.z); s.set(0.56, 0.12, 0.56); });
  instanced(CAP, 0, pillars, (t, p, s) => { p.set(t.x, t.y + 2.02, t.z); s.set(0.3, 0.12, 0.3); }, SNOWM);
  instanced(SBALL, ENTRANCE_WALL.cap, pillars, (t, p, s) => { p.set(t.x, t.y + 2.16, t.z); s.setScalar(0.1); });
}

// ───────── 입구 앞 광장 낮은 돌담 ─────────
// 담 칸을 이웃(8방향)끼리 이어 줄로 만들고, 꺾이는 곳과 끝에는 작은 돌기둥. 큰 울타리와 같은 돌 색
{
  const LOW = { h: 0.62, t: 0.36, stone: 0xd8cab6, cap: 0xb9a78f, post: 4 };
  const cells = new Set();
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (isEntranceWall(x, y)) cells.add(y * MW + x);
  const nb = (i) => { const x = i % MW, y = (i / MW) | 0, out = []; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const j = (y + dy) * MW + x + dx; if (cells.has(j) && !(dx && dy && (cells.has(y * MW + x + dx) || cells.has((y + dy) * MW + x)))) out.push(j); } return out; };
  const seen = new Set(), lines = [];
  for (const start of [...cells].sort((a, b) => nb(a).length - nb(b).length)) {
    if (seen.has(start)) continue;
    const line = [start]; seen.add(start);
    for (let cur = start, next; (next = nb(cur).find((j) => !seen.has(j))) !== undefined; cur = next) { line.push(next); seen.add(next); }
    lines.push(line.map((i) => ({ x: (i % MW) + 0.5, z: ((i / MW) | 0) + 0.5 })));
  }
  const walls = [], posts = [], BOX1 = new THREE.BoxGeometry(1, 1, 1), UPV = new THREE.Vector3(0, 1, 0);
  for (const line of lines) {
    // 같은 방향으로 이어지는 칸은 한 덩어리로, 꺾이는 곳마다 기둥
    let from = line[0]; posts.push(from);
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], c = line[k + 1], turn = !c || Math.sign(c.x - b.x) !== Math.sign(b.x - a.x) || Math.sign(c.z - b.z) !== Math.sign(b.z - a.z);
      if (turn || k % LOW.post === 0) { walls.push([from, b]); posts.push(b); from = b; }
    }
  }
  for (const p of posts) p.y = heightAt(p.x, p.z);
  const along = (h, sx, sy, color, mat) => instanced(BOX1, color, walls, ([a, b], p, s, q) => {
    const ya = heightAt(a.x, a.z), yb = heightAt(b.x, b.z); p.set((a.x + b.x) / 2, (ya + yb) / 2 + h, (a.z + b.z) / 2);
    q.setFromAxisAngle(UPV, Math.atan2(b.x - a.x, b.z - a.z)); s.set(sx, sy, Math.hypot(b.x - a.x, b.z - a.z));
  }, mat);
  along(LOW.h / 2, LOW.t, LOW.h, LOW.stone); along(LOW.h + 0.035, LOW.t + 0.1, 0.07, LOW.cap); along(LOW.h + 0.09, LOW.t + 0.02, 0.05, 0, SNOWM);
  instanced(BOX1, LOW.stone, posts, (t, p, s) => { p.set(t.x, t.y + 0.43, t.z); s.set(0.5, 0.86, 0.5); });
  instanced(BOX1, LOW.cap, posts, (t, p, s) => { p.set(t.x, t.y + 0.9, t.z); s.set(0.6, 0.09, 0.6); });
  instanced(CAP, 0, posts, (t, p, s) => { p.set(t.x, t.y + 0.94, t.z); s.set(0.3, 0.1, 0.3); }, SNOWM);
}

// ───────── 공원 입구 문 (entrance-design 레이어 "entrance-gate") ─────────
// 담이 끊긴 통로 양옆에 높은 돌기둥, 그 위를 잇는 짙은 철 아치. 기둥 위에 등불 (공원 이름은 문 앞 표지석에)
for (const o of (layer("entrance-design")?.objects || []).filter((g) => g.type === "entrance-gate")) {
  const x0 = o.x / 32 - 0.5, x1 = (o.x + o.width) / 32 + 0.5, z = (o.y + o.height / 2) / 32, gate = new THREE.Group();
  gate.name = "entrance-gate"; scene.add(gate);
  const stone = 0xd8cab6, cap = 0xb9a78f, iron = 0x2e3838, H = 3.1;
  for (const x of [x0, x1]) {
    const y = heightAt(x, z);
    box(0.84, 0.3, 0.84, cap, x, y + 0.15, z, gate, 0.05);
    box(0.7, H, 0.7, stone, x, y + H / 2, z, gate, 0.08);
    box(0.86, 0.14, 0.86, cap, x, y + H + 0.07, z, gate, 0.04);
    M(CAP, SNOWM, x, y + H + 0.14, z, gate).scale.set(0.42, 0.14, 0.42);
    // 기둥 위 등불
    cyl(0.05, 0.07, 0.3, iron, x, y + H + 0.3, z, gate, 8);
    box(0.24, 0.3, 0.24, iron, x, y + H + 0.58, z, gate, 0.03);
    const lamp = M(SPH, glowM(0xffdc96), x, y + H + 0.58, z, gate); lamp.scale.setScalar(0.1); lamp.castShadow = false;
    M(CAP, SNOWM, x, y + H + 0.74, z, gate).scale.set(0.17, 0.07, 0.17);
    glow(x, y + H + 0.58, z, 0.7, gate, 0.6).raycast = () => {};
  }
  // 철 아치: 두 기둥 꼭대기 사이를 위로 살짝 휜 두 줄
  const yTop = Math.max(heightAt(x0, z), heightAt(x1, z)) + H - 0.05, mid = (x0 + x1) / 2;
  for (const [dy, r] of [[0, 0.05], [-0.32, 0.035]]) {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, yTop + dy, z), new THREE.Vector3(mid, yTop + dy + 1.1, z), new THREE.Vector3(x1, yTop + dy, z));
    M(new THREE.TubeGeometry(curve, 24, r, 6, false), iron, 0, 0, 0, gate);
  }
}

// ───────── 놀이마당(Play ground) 둘레 울타리 (8-8) ─────────
// 지도의 둘레 울타리 칸(scripts/add-playground-fence.ts)마다 말뚝 하나. 말뚝은 칸 가운데를 타원 위로 옮겨 매끈한 고리로 잇고,
// 이웃한 칸끼리만 가로대로 잇는다. 비어 있는 둘레 칸(입구) 양옆은 키 큰 문기둥. 나무·바위가 선 둘레 칸은 말뚝 없이 비워 둔다
if (snowPlay && fenceRing) {
  const T = MAP.tilewidth, cx = snowPlay.cx / T, cy = snowPlay.cy / T, rx = snowPlay.rx / T, ry = snowPlay.ry / T, IN = 0.55;
  const ring = [...fenceRing].map((i) => {
    const c = i % MW, r = (i / MW) | 0, a = Math.atan2((r + 0.5 - cy) / ry, (c + 0.5 - cx) / rx);
    return { c, r, a, o: OBST[i], x: cx + (rx - IN) * Math.cos(a), z: cy + (ry - IN) * Math.sin(a) };
  }).sort((p, q) => p.a - q.a);
  const POST_COLORS = [0xb0825a, 0xa0734d, 0xbb8e64]; // 나무색 (말뚝마다 결이 조금씩 다르게)
  const posts = [], gatePosts = [], bars = [], dir = new THREE.Vector3();
  ring.forEach((p, k) => {
    if (p.o !== G.fence) return;
    const prev = ring[(k + ring.length - 1) % ring.length], next = ring[(k + 1) % ring.length];
    const gate = [prev, next].some((n) => n.o === 0);
    p.y = heightAt(p.x, p.z);
    (gate ? gatePosts : posts).push({ x: p.x, z: p.z, y: p.y, color: POST_COLORS[(p.c + p.r) % POST_COLORS.length] });
    if (next.o === G.fence && Math.abs(next.c - p.c) <= 1 && Math.abs(next.r - p.r) <= 1) bars.push([p, next]);
  });
  // 말뚝: 둥근 기둥 + 같은 색 동그란 머리 + 눈 모자. 문기둥은 더 크고 굵다
  const POST = new THREE.CylinderGeometry(0.065, 0.075, 1, 10);
  for (const [list, h, r] of [[posts, 0.62, 0.11], [gatePosts, 0.9, 0.16]]) for (const color of POST_COLORS) {
    const l = list.filter((t) => t.color === color); if (!l.length) continue;
    instanced(POST, color, l, (t, p, s) => { p.set(t.x, t.y + h / 2, t.z); s.set(r / 0.11, h, r / 0.11); });
    instanced(SBALL, color, l, (t, p, s) => { p.set(t.x, t.y + h + r * 0.35, t.z); s.setScalar(r); });
    instanced(CAP, 0, l, (t, p, s) => { p.set(t.x, t.y + h + r * 0.75, t.z); s.set(r * 0.85, r * 0.55, r * 0.85); }, SNOWM);
  }
  // 가로대 두 줄(나무색)과 위 가로대에 얹힌 눈. 기울어진 땅을 따라 두 말뚝 사이를 잇는다
  const BAR = new THREE.CylinderGeometry(1, 1, 1, 8).rotateZ(Math.PI / 2), from = new THREE.Vector3(1, 0, 0);
  const barAt = (h, rad) => (b, p, s, q) => {
    const [a, c] = b; dir.set(c.x - a.x, c.y - a.y, c.z - a.z); const len = dir.length();
    p.set((a.x + c.x) / 2, (a.y + c.y) / 2 + h, (a.z + c.z) / 2); q.setFromUnitVectors(from, dir.normalize()); s.set(len, rad, rad);
  };
  instanced(BAR, 0xc99a6b, bars, barAt(0.22, 0.035));
  instanced(BAR, 0xc99a6b, bars, barAt(0.45, 0.035));
  instanced(BAR, 0, bars, barAt(0.49, 0.03), SNOWM);
}

// 바람에 쌓인 낮은 눈둔덕 (길에서 떨어진 넓은 눈밭에만 드문드문)·마른 풀 덤불·목교 난간
const drifts = [], grass = [], rails = [], railBeams = [], railPosts = new Set(), tilt = new THREE.Quaternion(), ax = new THREE.Vector3();
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  const t = groundAt(x, y), h = hash(x * 3 + 1, y * 7 + 2), h2 = hash(y + 11, x + 5), d = softDist[y * MW + x];
  if (!OBST[y * MW + x] && SOFT.has(t) && t !== G.outside) {
    if (d >= 2.5 && h < 0.03) drifts.push({ x: x + h2, z: y + 0.5, s: 0.9 + h2 * 1.1, rot: h2 * 6.28 });
    if (d >= 1.5 && h2 < 0.025) for (let k = 0; k < 5; k++) grass.push({ x: x + 0.5 + (hash(x, y + k) - 0.5) * 0.25, z: y + 0.5 + (hash(y, x + k) - 0.5) * 0.25, s: 0.7 + hash(x + k, y) * 0.6, rot: k * 1.26 + h, lean: 0.25 + hash(k, x) * 0.35 });
  }
  if (t === G.bridge) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const neighbor = gAt(x + dx, y + dy);
    const span = bridgeSpans[bridgeIds[y * MW + x]], sideEdge = Math.abs(dx * span.dx + dy * span.dz) < 0.6;
    if (isBridgeRoad(neighbor) || neighbor === G.bridge || (neighbor !== G.ice && !sideEdge && bridgeLiftAt(x + 0.5, y + 0.5) < 0.4)) continue;
    const endpoints = dx ? [[x + (dx > 0 ? 1 : 0), y], [x + (dx > 0 ? 1 : 0), y + 1]] : [[x, y + (dy > 0 ? 1 : 0)], [x + 1, y + (dy > 0 ? 1 : 0)]];
    for (const [px, pz] of endpoints) {
      const key = px + "," + pz;
      if (!railPosts.has(key)) { railPosts.add(key); rails.push({ x: px, z: pz, rot: 0 }); }
    }
    railBeams.push({ x: (endpoints[0][0] + endpoints[1][0]) / 2, z: (endpoints[0][1] + endpoints[1][1]) / 2, along: dx ? "z" : "x" });
  }
}
instanced(MOUND, 0, drifts, (t, p, s) => { p.set(t.x, heightAt(t.x, t.z) - 0.03, t.z); s.set(t.s, 0.12 + t.s * 0.04, t.s * 0.55); }, SNOWM);
instanced(new THREE.ConeGeometry(0.055, 0.3, 5).translate(0, 0.15, 0), 0xb59a72, grass, (t, p, s, q) => { p.set(t.x, heightAt(t.x, t.z) - 0.03, t.z); s.setScalar(t.s); q.multiply(tilt.setFromAxisAngle(ax.set(1, 0, 0), t.lean)); });
// 다리 밑 얼음으로 썰매가 지나가도록(8-13) 물속까지 내려가던 받침 기둥은 두지 않는다. 난간 기둥은 다리 바닥 위에만 선다
const bridgeParts = [deck];
bridgeParts.push(...instanced(new THREE.CylinderGeometry(0.07, 0.08, 0.8, 8), 0x8f7556, rails, (t, p, s) => { p.set(t.x, heightAt(t.x, t.z) + 0.4, t.z); s.setScalar(1); }));
bridgeParts.push(...instanced(SBALL, 0xffffff, rails, (t, p, s) => { p.set(t.x, heightAt(t.x, t.z) + 0.82, t.z); s.set(0.09, 0.06, 0.09); }));
for (const r of railBeams) {
  const dx = r.along === "x" ? 0.5 : 0, dz = r.along === "z" ? 0.5 : 0;
  const start = new THREE.Vector3(r.x - dx, heightAt(r.x - dx, r.z - dz), r.z - dz);
  const end = new THREE.Vector3(r.x + dx, heightAt(r.x + dx, r.z + dz), r.z + dz);
  const direction = end.clone().sub(start), center = start.clone().add(end).multiplyScalar(0.5);
  // Upper/lower rails and underside beams all follow the arch instead of staying horizontal.
  for (const [offset, thickness, color] of [[0.77, 0.09, 0x8f7556], [0.35, 0.065, 0x8f7556], [-0.22, 0.18, 0x72553d], [0.83, 0.025, 0xfafcff]]) {
    const beam = box(direction.length(), thickness, 0.10, color, center.x, center.y + offset, center.z, null, Math.min(0.025, thickness * 0.3));
    beam.name = offset === 0.77 ? "bridge-rail" : "bridge-structure"; bridgeParts.push(beam);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), direction.clone().normalize());
  }
}

// 썰매를 타고 다리 밑에 들어가면 다리(바닥·난간)를 반투명하게 해서 내 캐릭터가 보이게 한다. 다리 재질은 다른 것과 함께 쓰지 않게 복제해 둔다
const bridgeMats = new Map();
for (const o of bridgeParts) o.material = bridgeMats.get(o.material) ?? bridgeMats.set(o.material, o.material.clone()).get(o.material);
let bridgeSee = 0, bridgeSeeWant = 0;
// 다리를 감싸는 상자 (main.js 가 카메라와 캐릭터 사이를 다리가 가리는지 볼 때)
const bridgeBox = new THREE.Box3(); for (const o of bridgeParts) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); o.updateMatrixWorld(true); if (o.isInstancedMesh) bridgeBox.union(o.geometry.boundingBox); else bridgeBox.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); }
function updateBridgeSee(dt) {
  bridgeSee += (bridgeSeeWant - bridgeSee) * Math.min(1, dt * 6);
  const opacity = 1 - 0.7 * bridgeSee, clear = opacity < 0.995;
  for (const m of bridgeMats.values()) { if (m.transparent !== clear) { m.transparent = clear; m.needsUpdate = true; } m.opacity = opacity; m.depthWrite = !clear; }
  for (const o of bridgeParts) o.castShadow = !clear;
}

// ───────── 낮은 입구 표지석: 길을 가리지 않는 크림색 석재 ─────────
for (const o of entranceStones) {
  const x = (o.x + o.width / 2) / 32, z = (o.y + o.height / 2) / 32;
  const w = o.width / 32 - 0.12, d = o.height / 32 - 0.12;
  const stone = new THREE.Group(); stone.name = "entrance-stone";
  stone.position.set(x, heightAt(x, z), z); scene.add(stone);
  box(w, 0.16, d, 0xbab1a0, 0, 0.08, 0, stone, 0.07);
  box(w - 0.12, 1.35, d - 0.14, 0xe3d9c5, 0, 0.78, 0, stone, 0.27);
  box(w - 0.3, 0.09, d - 0.22, SNOWM, 0, 1.46, 0, stone, 0.04);
  const canvas = document.createElement("canvas"); canvas.width = 1536; canvas.height = 640;
  const ctx = canvas.getContext("2d"); ctx.fillStyle = "#354c3f"; ctx.textAlign = "center";
  // Three simple evergreen silhouettes, followed by the exact requested name.
  for (const [px, py, scale] of [[700, 140, 0.85], [768, 125, 1], [836, 140, 0.85]]) {
    ctx.save(); ctx.translate(px, py); ctx.scale(scale, scale);
    for (let n = 0; n < 3; n++) { ctx.beginPath(); ctx.moveTo(0, -75 + n * 30); ctx.lineTo(-30 - n * 7, -20 + n * 30); ctx.lineTo(30 + n * 7, -20 + n * 30); ctx.closePath(); ctx.fill(); }
    ctx.fillRect(-6, 40, 12, 25); ctx.restore();
  }
  ctx.font = '600 128px Arial, sans-serif'; ctx.fillText(prop(o, "label") || "EVERYONE's PARK", 768, 355, 1390);
  ctx.fillRect(665, 405, 206, 3);
  ctx.font = '500 70px "Noto Sans KR", "Malgun Gothic", sans-serif'; ctx.fillText(prop(o, "subtitle") || "공원 입구", 768, 515);
  const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const lettering = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.38, 1.04), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  lettering.name = "entrance-stone-lettering"; lettering.position.set(0, 0.83, (d - 0.14) / 2 + 0.006); stone.add(lettering);
  // A narrow paving seam marks entry without adding a raised step.
  for (let n = 0; n < 10; n++) {
    const px = (o.x + o.width) / 32 + 0.25 + n * 0.5, pz = z + 0.5;
    const seam = box(0.47, 0.025, 0.24, 0xc3bba9, px, heightAt(px, pz) + 0.012, pz, null, 0.009);
    seam.name = "entrance-paving-seam"; seam.castShadow = false;
  }
}

// ───────── 벤치 (seats 레이어: slots 칸 수) ─────────
// Bench geometry, seated characters and server-facing data share all four orientations.
const SEATS = [];
for (const o of layer("seats").objects) {
  const f0 = prop(o, "facing") || "down", side = f0 === "left" || f0 === "right", x = o.x / 32, z = o.y / 32, w = o.width / 32, h = o.height / 32, n = prop(o, "slots") || 2;
  const long = side ? h : w;
  const b = new THREE.Group(); b.position.set(x + w / 2, heightAt(x + w / 2, z + h / 2), z + h / 2); b.rotation.y = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 }[f0]; scene.add(b);
  const kind = prop(o, "kind") === "stool" ? "stool" : "bench";
  if (kind === "stool") buildStool(b);
  else {
    // 좌판 앞 끝은 유지하고 뒤쪽을 넓혀, 서 있을 때의 두꺼운 외투도 등받이 앞에 들어가게 한다.
    box(long - 0.12, 0.16, 0.64, 0xc8946a, 0, 0.34, -0.08, b, 0.07); box(long - 0.12, 0.34, 0.13, 0xc8946a, 0, 0.62, -0.36, b, 0.06);
    for (const s of [-1, 1]) for (const z of [-0.29, 0.13]) cyl(0.07, 0.08, 0.28, 0x55607a, s * (long / 2 - 0.28), 0.14, z, b, 10);
    // 둥근 금속 팔걸이와 나뭇결 이음선을 더해 작은 공원 가구처럼 보이게
    for (const s of [-1, 1]) {
      box(0.12, 0.12, 0.66, 0xb9825c, s * (long / 2 - 0.04), 0.52, -0.08, b, 0.055);
      box(0.1, 0.42, 0.1, 0x55607a, s * (long / 2 - 0.04), 0.34, -0.08, b, 0.045);
    }
    box(long - 0.3, 0.035, 0.018, 0xa86f4f, 0, 0.36, 0.04, b, 0.008); box(long - 0.3, 0.07, 0.52, 0xfafcff, 0, 0.44, -0.06, b, 0.035); box(long - 0.3, 0.06, 0.12, 0xfafcff, 0, 0.81, -0.36, b, 0.03);
    // 등받이 꼭대기의 작고 불규칙한 눈 뭉치
    for (const s of [-1, 0, 1]) { const cap = M(SPH, SNOWM, s * (long / 2 - 0.2), 0.82, -0.36, b); cap.scale.set(0.12, 0.045, 0.075); cap.castShadow = false; }
  }
  const front = { down: [0,1], up: [0,-1], left: [-1,0], right: [1,0] }[f0];
  const slots = Array.from({ length: n }, (_, i) => ({ x: (side ? x + w / 2 : x + (i + 0.5) * w / n) + front[0] * 0.08, z: (side ? z + (i + 0.5) * h / n : z + h / 2) + front[1] * 0.08 }));
  // 골반은 간이의자 중앙, 벤치는 등받이 앞에 둔다. 눈 덮인 벤치 좌판은 4.6cm 더 높다.
  const seat = { id: o.name, kind, sitForward: kind === "stool" ? 0 : 0.13, sitLift: kind === "stool" ? 0 : 0.046, side, facing: f0, yaw: b.rotation.y, box: { l: x, t: z, r: x + w, b: z + h }, slots, group: b, obj: o };
  b.userData.seat = seat; SEATS.push(seat);
}

// 포장마차 천막 밑 1인용 간이의자: 좌판 위가 0.429m인 빨간 플라스틱 둥근 의자.
function buildStool(b) {
  cyl(0.2, 0.19, 0.06, 0xd9473c, 0, 0.39, 0, b, 16);
  cyl(0.17, 0.17, 0.012, 0xe86a5c, 0, 0.423, 0, b, 16);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const leg = cyl(0.03, 0.04, 0.38, 0xc93c32, sx * 0.12, 0.19, sz * 0.12, b, 6); leg.rotation.set(sz * 0.12, 0, -sx * 0.12); }
  cyl(0.15, 0.15, 0.03, 0xc93c32, 0, 0.12, 0, b, 12);
}
// 포장마차 간이식탁: 둥근 은색 철판 상판 하나에 다리 하나 (1칸, 막힌 칸)
function buildStallTable(x, z) {
  const t = new THREE.Group(); t.name = "stall-table"; t.position.set(x, heightAt(x, z), z); scene.add(t);
  cyl(0.36, 0.36, 0.035, 0xc9ced6, 0, 0.6, 0, t, 20);
  cyl(0.37, 0.37, 0.02, 0x9aa1ab, 0, 0.58, 0, t, 20);
  cyl(0.04, 0.04, 0.56, 0x6f7681, 0, 0.3, 0, t, 8);
  cyl(0.2, 0.24, 0.04, 0x6f7681, 0, 0.02, 0, t, 14);
  // 상판 위 물컵 두 개와 휴지 통
  for (const s of [-1, 1]) cyl(0.035, 0.03, 0.08, 0xeef4fb, s * 0.16, 0.66, 0.05, t, 8);
  box(0.12, 0.08, 0.08, 0xf4efe6, 0, 0.66, -0.16, t, 0.015);
}

// Picnic tables occupy their own blocked footprint; the benches remain real, usable seats.
for (const o of layer("tables")?.objects || []) {
  if (o.type === "stall-table") { buildStallTable(o.x / 32 + o.width / 64, o.y / 32 + o.height / 64); continue; }
  const x = o.x / 32, z = o.y / 32, w = o.width / 32, h = o.height / 32, side = h > w, long = Math.max(w, h);
  const table = new THREE.Group(); table.name = "picnic-table";
  table.position.set(x + w / 2, heightAt(x + w / 2, z + h / 2), z + h / 2); table.rotation.y = side ? Math.PI / 2 : 0; scene.add(table);
  for (let i = 0; i < 4; i++) box(long - 0.08, 0.10, 0.205, i % 2 ? 0xb68b61 : 0xc59a6d, 0, 0.72, (i - 1.5) * 0.22, table, 0.025);
  for (const sx of [-1,1]) {
    box(0.12, 0.64, 0.62, 0x76563f, sx * (long / 2 - 0.36), 0.35, 0, table, 0.025);
    box(0.32, 0.10, 0.83, 0x76563f, sx * (long / 2 - 0.36), 0.08, 0, table, 0.025);
  }
  box(long - 0.52, 0.12, 0.12, 0x8c694a, 0, 0.30, 0, table, 0.025);
  box(long - 0.35, 0.025, 0.08, 0xfafcff, 0, 0.785, -0.35, table, 0.01);
}

const streetLampEffects = [];
// 랜턴에서 땅으로 퍼지는 은은한 빛줄기(원뿔). 모든 가로등 원뿔을 한 덩어리로 합쳐 한 번에 그린다 (mergeLampBeams)
const lampBeamParts = [];
const lampBeamMaterial = new THREE.ShaderMaterial({
  uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0xffd49a) } }, fog: true,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `
    varying vec3 vNormal; varying vec3 vView; varying float vTop; varying float vDepth;
    void main() {
      vTop = uv.y;
      vec4 world = modelMatrix * vec4(position, 1.0);
      vNormal = normalize(mat3(modelMatrix) * normal); vView = normalize(cameraPosition - world.xyz);
      vec4 mvPosition = viewMatrix * world; vDepth = -mvPosition.z;
      gl_Position = projectionMatrix * mvPosition;
    }`,
  fragmentShader: `
    uniform float uOpacity; uniform vec3 uColor; uniform float fogNear; uniform float fogFar;
    varying vec3 vNormal; varying vec3 vView; varying float vTop; varying float vDepth;
    void main() {
      float facing = abs(dot(normalize(vNormal), normalize(vView)));
      // 경계선이 보이지 않게: 원뿔 가운데(정면)만 진하고 옆 가장자리로 갈수록 0 까지 부드럽게,
      // 랜턴 바로 밑에서 진하다가 땅으로 갈수록 옅어진다. 안개 속에서는 사라진다 (덧그리기라 안개 색으로 섞지 않는다)
      float side = smoothstep(0.0, 1.0, facing); side *= side * side;
      float fall = pow(vTop, 2.4) * smoothstep(1.0, 0.94, vTop);
      float a = uOpacity * side * fall * (1.0 - smoothstep(fogNear, fogFar, vDepth));
      gl_FragColor = vec4(uColor, a);
    }`,
});
let lampBeams = null;
function mergeLampBeams() {
  const parts = lampBeamParts.map((g) => g.toNonIndexed()), merged = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const size = parts[0]?.attributes[name].itemSize || 3, data = new Float32Array(parts.reduce((n, g) => n + g.attributes[name].array.length, 0));
    let offset = 0; for (const g of parts) { data.set(g.attributes[name].array, offset); offset += g.attributes[name].array.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  lampBeamParts.forEach((g) => g.dispose()); parts.forEach((g) => g.dispose()); lampBeamParts.length = 0;
  merged.computeBoundingSphere();
  lampBeams = new THREE.Mesh(merged, lampBeamMaterial); lampBeams.name = "street-lamp-beams"; lampBeams.raycast = () => {}; lampBeams.renderOrder = 2;
  scene.add(lampBeams);
}
/** 가로등이 밝히는 넓이: 빛 웅덩이 지름 (m) */
const LAMP_POOL_SIZE = 16;
// 비탈을 따라가는 빛 웅덩이와 전구마다 작은 후광. 포장마차 장식 전구와는 별개다.
// bulbs: 전구 자리 (월드 좌표)
function addStreetLampEffect(x, y, z, bulbs) {
  const halos = bulbs.map((b) => {
    const halo = glow(b.x, b.y, b.z, bulbs.length > 1 ? 1.5 : 1.8, scene, 0);
    halo.name = "street-lamp-halo"; halo.raycast = () => {}; return halo;
  });
  const geometry = new THREE.PlaneGeometry(LAMP_POOL_SIZE, LAMP_POOL_SIZE, 24, 24).rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) positions.setY(i, heightAt(x + positions.getX(i), z + positions.getZ(i)) - y + 0.035);
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({ map: GLOW_TEX, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const pool = new THREE.Mesh(geometry, material); pool.name = "street-lamp-pool";
  pool.position.set(x, y, z); pool.raycast = () => {}; scene.add(pool);
  for (const b of bulbs) {
    const ground = heightAt(b.x, b.z), h = b.y - 0.12 - ground;
    if (h > 0.5) lampBeamParts.push(new THREE.CylinderGeometry(0.1, 2.3, h, 28, 6, true).translate(b.x, ground + h / 2, b.z));
  }
  const center = bulbs.reduce((sum, b) => sum.add(b), new THREE.Vector3()).divideScalar(bulbs.length);
  streetLampEffects.push({ position: center.setY(center.y - 0.15), halos, pool, distance: 0 });
}
// 지도 editor3d.lamps 가로등. 같은 종류·기둥 길이(lift)는 부품마다 InstancedMesh 하나로 그린다 (큰 길가 가로등 수십 개 · scripts/place-street-lamps.ts)
let lampRoot = null;
const lampBulbMaterials = [];
function buildLamps() {
  if (lampRoot) { scene.remove(lampRoot); window.ParkLamps.dispose(lampRoot); }
  lampRoot = new THREE.Group(); scene.add(lampRoot);
  lampBulbMaterials.length = 0;
  const byStyle = new Map(), place = new THREE.Object3D(), matrix = new THREE.Matrix4();
  for (const o of MAP.editor3d?.lamps || []) {
    const style = window.ParkLamps.styles.some((s) => s.id === o.style) ? o.style : "basic", key = style + ":" + (o.lift || 0);
    if (!byStyle.has(key)) byStyle.set(key, { style, lift: o.lift || 0, list: [] });
    byStyle.get(key).list.push(o);
  }
  for (const { style, lift, list } of byStyle.values()) {
    const template = window.ParkLamps.create(THREE, style, lift);
    lampBulbMaterials.push(template.userData.bulbMaterials);
    const placements = list.map((o) => {
      const x = o.x / 32 + 0.5, z = o.y / 32 + 0.5, y = heightAt(x, z);
      place.position.set(x, y, z); place.rotation.set(0, (o.rotation || 0) * Math.PI / 180, 0); place.updateMatrix();
      addStreetLampEffect(x, y, z, template.userData.bulbs.map((b) => new THREE.Vector3(...b).applyMatrix4(place.matrix)));
      return place.matrix.clone();
    });
    for (const part of template.children) {
      part.updateMatrix();
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      placements.forEach((m, i) => mesh.setMatrixAt(i, matrix.multiplyMatrices(m, part.matrix)));
      mesh.castShadow = part.castShadow; mesh.receiveShadow = part.receiveShadow;
      mesh.frustumCulled = false; // 인스턴스가 공원 전체에 흩어져 있어 원본 부품 크기로는 가려 낼 수 없다
      lampRoot.add(mesh);
    }
  }
}
buildLamps();

// ───────── 간식 가게 4곳 (trucks 레이어 + shared/data/trucks.json) ─────────
const TRUCK_COLOR = { eomuk: 0x82b6e3, bungeoppang: 0x8fd8c4, hotteok: 0xf0b25a, drink: 0x89cfe6 };
const trucks = [];
let disposed = false;
const truckModelLoads = [];
// Meshy 가게(scripts/optimize-food-truck.mjs)는 원래 비율 그대로, 앞 = +Z. 모두 음료 트럭과 같은 높이(SHOP_H)로 맞춰 크기를 통일한다.
// 지도의 가게 칸은 몸체만 막는다: 포장마차는 가운데 수레(6×5)만 가게 칸이고, 양옆 천막(식사 자리)이 칸 밖으로 wings 만큼씩 나온다
// width 가 있으면 높이 대신 폭으로 맞춘다 (호떡 수레는 음료 트럭 폭 7.1m 에 맞춰 전체 크기를 비슷하게).
// lamps: 가게 안을 밝히는 전구 [x, y, z] (가게 폭·높이·깊이 대비 비율, 가운데 0 · 바닥 0 · 앞 +0.5)
// metalness: Meshy 재질의 금속성을 이 배율로 낮춘다 (금속성이 높으면 환경맵이 없어 전구를 켜도 검게 보인다)
const SHOP_H = 6.15;
const TRUCK_MODELS = {
  drink: { url: "/models/winter-food-truck-tea-optimized.glb", interior: true },
  bungeoppang: { url: "/models/winter-bungeoppang-shop-optimized.glb", selfLitInterior: { x: 0.38, y: [0.15, 0.8], z: [-0.8, 0.05], color: [0.42, 0.3, 0.18], lift: 0.45, night: 0.6 } },
  eomuk: { url: "/models/winter-street-food-stall-optimized.glb", wings: 4.45, stringLights: true, selfLitInterior: true, vinylCurtains: true },
  hotteok: { url: "/models/winter-hotteok-cart-optimized.glb", width: 7.1, metalness: 0.35, lamps: [[-0.25, 0.62, 0.15], [0, 0.62, 0.05], [0.25, 0.62, 0.15]] },
};
// Clear windbreaks hang from the rear and outer side canopy edges; the front stays open.
function addStallVinylCurtains(parent, size) {
  const root = new THREE.Group(); root.name = "stall-vinyl-curtains"; parent.add(root);
  const vinyl = new THREE.MeshStandardMaterial({ color: 0xe4eeeb, transparent: true, opacity: 0.23, roughness: 0.24, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
  const edging = new THREE.MeshStandardMaterial({ color: 0x855b42, roughness: 0.8, transparent: true, opacity: 0.8, depthWrite: false });
  const glint = new THREE.MeshBasicMaterial({ color: 0xf2fcff, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  const top = size.y * 0.605, bottom = 0.10, height = top - bottom;
  const left = -size.x * 0.47, right = size.x * 0.47, back = -size.z * 0.47, front = size.z * 0.47;
  function add(geometry, material, name) {
    const mesh = new THREE.Mesh(geometry, material); mesh.name = name;
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.raycast = () => {}; root.add(mesh); return mesh;
  }
  function panel(ax, az, bx, bz, name) {
    const width = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / width, nz = (bx - ax) / width;
    // Slightly uneven folds and a soft lower edge suggest flexible vinyl rather than glass.
    function point(u, v, offset = 0) {
      const fold = Math.sin(u * Math.PI * 16 + v * 1.4) * 0.025 * Math.sin(Math.PI * v) + offset;
      const sag = Math.sin(Math.PI * u) * 0.045;
      return new THREE.Vector3(ax + (bx - ax) * u + nx * fold, bottom + height * v - sag * (1 - v), az + (bz - az) * u + nz * fold);
    }
    const geo = new THREE.PlaneGeometry(width, height, 32, 24), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const uv = geo.attributes.uv, p = point(uv.getX(i), uv.getY(i)); pos.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals(); geo.computeBoundingSphere(); add(geo, vinyl, name);
    function seam(points, thickness, material, label) {
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, thickness, 4, false), material, label);
    }
    for (const v of [0, 1]) seam(Array.from({ length: 17 }, (_, i) => point(i / 16, v)), 0.018, edging, "vinyl-horizontal-hem");
    for (const u of [0, 1]) seam([point(u, 0), point(u, 0.5), point(u, 1)], 0.012, edging, "vinyl-vertical-seam");
    for (const u of [0.19, 0.53, 0.81]) seam(Array.from({ length: 13 }, (_, i) => point(u + Math.sin(i * 0.5) * 0.004, 0.08 + i / 12 * 0.84, 0.006)), 0.008, glint, "vinyl-fold-highlight");
  }
  const anchors = [left, -size.x * 0.17, size.x * 0.17, right];
  for (let i = 0; i < 3; i++) panel(anchors[i], back, anchors[i + 1], back, `vinyl-rear-${i}`);
  panel(left, front, left, back, "vinyl-side-left");
  panel(right, back, right, front, "vinyl-side-right");
}
// 천막 앞뒤 기둥 사이로 늘어진 캠핑 전구. 가게 로컬 좌표에 붙여 회전·높이를 함께 따른다.
function addStallStringLights(parent, size) {
  const lights = new THREE.Group(); lights.name = "stall-string-lights"; parent.add(lights);
  const cableMaterial = new THREE.MeshLambertMaterial({ color: 0x302b24 });
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffdc91 });
  const bulbScale = 2 / 5;
  const bulbGeometry = new THREE.SphereGeometry(0.105 * bulbScale, 10, 8);
  const socketGeometry = new THREE.CylinderGeometry(0.048 * bulbScale, 0.055 * bulbScale, 0.10 * bulbScale, 8);
  const edgeZ = size.z * 0.49, height = size.y * 0.62;
  const anchors = [-0.47, -0.17, 0.17, 0.47].map((x) => x * size.x);
  function decoration(geometry, material, position) {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.copy(position);
    mesh.raycast = () => {}; lights.add(mesh); return mesh;
  }
  for (const z of [edgeZ, -edgeZ]) {
    for (let span = 0; span < anchors.length - 1; span++) {
      const start = anchors[span], end = anchors[span + 1], sag = (end - start) * 0.14;
      const point = (t) => new THREE.Vector3(start + (end - start) * t, height - 4 * sag * t * (1 - t), z);
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => point(i / 24)));
      decoration(new THREE.TubeGeometry(curve, 32, 0.018, 5, false), cableMaterial, new THREE.Vector3());
      const count = Math.max(4, Math.round((end - start) / 0.62));
      for (let i = 0; i < count; i++) {
        const p = point((i + 0.5) / count);
        p.y -= 0.07 * bulbScale; decoration(socketGeometry, cableMaterial, p);
        p.y -= 0.13 * bulbScale; const bulb = decoration(bulbGeometry, bulbMaterial, p); bulb.scale.y = 1.2;
        const halo = glow(p.x, p.y, p.z, 0.58 * bulbScale, lights, 0.42); halo.raycast = () => {};
      }
    }
  }
}
// 어두운 가게 속을 밝히는 따뜻한 전구들. 그림자는 만들지 않는다 (가게마다 몇 개뿐이라 가볍다)
function lightShopInterior(model, parent, size, { lamps, metalness = 1 }) {
  if (metalness !== 1) model.traverse((mesh) => {
    if (mesh.isMesh) for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) if (material?.isMeshStandardMaterial) material.metalness *= metalness;
  });
  for (const [fx, fy, fz] of lamps) {
    const lamp = new THREE.PointLight(0xffd59a, 1.6, Math.max(size.x, size.z) * 0.75, 1.6);
    lamp.name = "shop-interior-lamp";
    lamp.position.set(fx * size.x, fy * size.y, fz * size.z);
    parent.add(lamp);
  }
}
// 포장마차 내부만 자체 발광으로 채운다. 실제 광원을 쓰지 않아 손님·주변은 밝아지지 않는다.
// area: 밝힐 곳 (가게 크기 대비. x = 좌우 절반 폭, y·z = [시작, 끝], color = 더할 빛, lift = 거의 검은 색을 밝게 끌어올리기 0~1,
// night = 밤에 빛을 이만큼 더 (해·하늘빛이 빠져 어두워지는 만큼 채운다)). true 면 어묵 포장마차 기본값
const STALL_INTERIOR = { x: 1, y: [0.22, 0.65], z: [-0.35, 0.05], color: [0.65, 0.42, 0.2], lift: 0, night: 0 };
const stallNight = { value: 0 }; // 0 낮 ~ 1 밤 (update 가 바꾼다)
function lightStallInterior(model, parent, size, area) {
  const { x, y, z, color, lift = 0, night = 0 } = area === true ? STALL_INTERIOR : area, f = (v) => v.toFixed(3);
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      if (!material?.isMeshStandardMaterial) continue;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.stallOrigin = { value: parent.position };
        shader.uniforms.stallSize = { value: size };
        shader.uniforms.stallYaw = { value: parent.rotation.y };
        shader.uniforms.stallNight = stallNight;
        shader.vertexShader = `uniform vec3 stallOrigin; uniform vec3 stallSize; uniform float stallYaw; varying vec3 vStallPosition;\n${shader.vertexShader}`
          .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
            vec3 stallOffset = (modelMatrix * vec4(transformed, 1.0)).xyz - stallOrigin;
            vStallPosition = vec3(stallOffset.x * cos(stallYaw) - stallOffset.z * sin(stallYaw), stallOffset.y,
              stallOffset.x * sin(stallYaw) + stallOffset.z * cos(stallYaw)) / stallSize;`);
        shader.fragmentShader = `uniform float stallNight; varying vec3 vStallPosition;\n${shader.fragmentShader}`
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
            float stallInterior = smoothstep(${f(y[0])}, ${f(y[0] + 0.13)}, vStallPosition.y)
              * (1.0 - smoothstep(${f(y[1] - 0.1)}, ${f(y[1])}, vStallPosition.y))
              * smoothstep(${f(z[0])}, ${f(z[1])}, vStallPosition.z)
              * (1.0 - smoothstep(${f(x - 0.04)}, ${f(x)}, abs(vStallPosition.x)));
            diffuseColor.rgb = mix(diffuseColor.rgb, sqrt(diffuseColor.rgb) + vec3(0.1, 0.06, 0.035), ${f(lift)} * stallInterior);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(${color.map(f).join(", ")}) * stallInterior * (1.0 + ${f(night)} * stallNight);`);
      };
      material.customProgramCacheKey = () => `winter-stall-self-lit-interior-v3-${x}-${y}-${z}-${color}-${lift}-${night}`;
      material.needsUpdate = true;
    }
  });
}
function lightTruckInterior(model, parent, width) {
  const unit = width / 7.075;
  // Meshy merged the lamp, food and body into one mesh. Restrict the fill to
  // the service opening in truck coordinates so the cream roof stays unchanged.
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
      if (!material?.isMeshStandardMaterial) continue;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.truckOrigin = { value: parent.position };
        shader.uniforms.truckLightScale = { value: unit };
        shader.uniforms.truckYaw = { value: parent.rotation.y };
        shader.vertexShader = `uniform vec3 truckOrigin; uniform float truckLightScale; uniform float truckYaw; varying vec3 vTruckPosition;\n${shader.vertexShader}`
          .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
            vec3 truckOffset = (modelMatrix * vec4(transformed, 1.0)).xyz - truckOrigin;
            vTruckPosition = vec3(truckOffset.x * cos(truckYaw) - truckOffset.z * sin(truckYaw), truckOffset.y,
              truckOffset.x * sin(truckYaw) + truckOffset.z * cos(truckYaw)) / truckLightScale;`);
        shader.fragmentShader = `varying vec3 vTruckPosition;\n${shader.fragmentShader}`
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
            float truckInterior = smoothstep(-1.25, -0.85, vTruckPosition.x)
              * (1.0 - smoothstep(2.9, 3.25, vTruckPosition.x))
              * smoothstep(2.15, 2.45, vTruckPosition.y)
              * (1.0 - smoothstep(3.85, 4.18, vTruckPosition.y))
              * smoothstep(-0.2, 0.2, vTruckPosition.z);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(0.75, 0.58, 0.36) * truckInterior;
            metalnessFactor *= 1.0 - 0.55 * truckInterior;
            float truckBulb = 1.0 - smoothstep(0.7, 1.0,
              length((vTruckPosition - vec3(0.45, 3.35, 1.3)) / vec3(0.23, 0.19, 0.23)));
            totalEmissiveRadiance += vec3(2.0, 1.25, 0.4) * truckBulb;`);
      };
      material.customProgramCacheKey = () => "winter-truck-interior-v2";
      material.needsUpdate = true;
    }
  });
  const lamp = new THREE.PointLight(0xffcf83, 1.1, 4.5 * unit, 2);
  lamp.name = "truck-interior-lamp";
  lamp.position.set(0.45 * unit, 3.23 * unit, 1.3 * unit);
  parent.add(lamp);
  const halo = glow(0.45 * unit, 3.35 * unit, 1.3 * unit, 0.8 * unit, parent, 0.48);
  halo.name = "truck-lamp-glow";
  halo.raycast = () => {}; // The glow is decoration; clicks should hit the truck.
}
function disposeModel(model) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  model.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    for (const material of (Array.isArray(o.material) ? o.material : [o.material])) if (material) materials.add(material);
  });
  materials.forEach((m) => { Object.values(m).forEach((v) => { if (v?.isTexture) textures.add(v); }); m.dispose(); });
  geometries.forEach((g) => g.dispose()); textures.forEach((t) => t.dispose());
}
const shopLibrary = window.ParkShops.createLibrary(THREE);
// 가게 앞(주문 창)이 보는 방향 = 지도 트럭 오브젝트의 facing 속성 (없으면 down = +Z). 모델은 앞이 +Z 라 그만큼 돌린다
const TRUCK_YAW = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };
for (const o of layer("trucks").objects) {
  const def = TRUCK_DEF.get(o.name); if (!def) continue;
  const yaw = TRUCK_YAW[o.properties?.find((p) => p.name === "facing")?.value] ?? 0, side = Math.abs(Math.sin(yaw)) > 0.5;
  // w = 가게 폭(좌우), d = 깊이(앞뒤): 옆을 보는 가게는 지도 칸의 가로·세로가 바뀐다
  const cx = (o.x + o.width / 2) / 32, cz = (o.y + o.height / 2) / 32, w = (side ? o.height : o.width) / 32, d = (side ? o.width : o.height) / 32, C = TRUCK_COLOR[o.name] || 0x8fd8c4;
  // 가게 기준 좌표(오른쪽 lx, 앞쪽 lz) → 지도 좌표
  const at = (lx, lz) => ({ x: cx + lx * Math.cos(yaw) + lz * Math.sin(yaw), z: cz - lx * Math.sin(yaw) + lz * Math.cos(yaw) });
  const name = def.name.ko;
  const t = new THREE.Group(), fallback = shopLibrary.create(o.name, name);
  t.add(fallback);
  // Keep the map footprint and server's ordering approach when resized.
  fallback.scale.set(w / 3, TRUCK_MODELS[o.name] ? w / 3 : 1, d / 2);
  const modelDef = TRUCK_MODELS[o.name], modelUrl = modelDef?.url;
  const ground = at(0, d / 2 + 0.5);
  t.position.set(cx, heightAt(ground.x, ground.z), cz); t.rotation.y = yaw;
  t.userData.truck = o.name; scene.add(t);
  if (modelUrl) {
    t.userData.modelStatus = "loading";
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    truckModelLoads.push(loader.loadAsync(modelUrl).then((gltf) => {
      const model = gltf.scene;
      if (disposed) { disposeModel(model); return; }
      model.name = `winter-truck-${o.name}-glb`;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
      if (!(size.x > 0 && size.y > 0 && size.z > 0)) { disposeModel(model); throw new Error("Empty truck model bounds"); }
      const scale = modelDef.width ? modelDef.width / size.x : SHOP_H / size.y;
      model.scale.multiplyScalar(scale);
      model.position.set(-(bounds.min.x + bounds.max.x) * scale / 2, -bounds.min.y * scale, -(bounds.min.z + bounds.max.z) * scale / 2);
      model.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      t.add(model); fallback.visible = false;
      if (modelDef.interior) lightTruckInterior(model, t, size.x * scale);
      if (modelDef.lamps) lightShopInterior(model, t, size.clone().multiplyScalar(scale), modelDef);
      if (modelDef.selfLitInterior) lightStallInterior(model, t, size.clone().multiplyScalar(scale), modelDef.selfLitInterior);
      if (modelDef.stringLights) addStallStringLights(t, size.clone().multiplyScalar(scale));
      if (modelDef.vinylCurtains) addStallVinylCurtains(t, size.clone().multiplyScalar(scale));
      t.userData.labelHeight = size.y * scale + 0.3;
      const truck = trucks.find((entry) => entry.group === t);
      if (truck) truck.steam.y = t.position.y + size.y * scale * 0.45;
      t.userData.modelStatus = "ready";
    }).catch((error) => {
      if (!disposed) { t.userData.modelStatus = "error"; console.error(`Failed to load truck model: ${modelUrl}`, error); }
    }));
  }
  // 가로등: 가게 앞 왼쪽 (옆으로 넓은 가게는 그 바깥에)
  const { x: lx, z: lz } = at(-w / 2 - 0.5 - (modelDef?.wings ?? 0), d / 2 + 0.4);
  const ly = heightAt(lx, lz);
  cyl(0.08, 0.12, 1.8, 0x55607a, lx, ly + 0.9, lz, null, 10); cyl(0.17, 0.2, 0.14, 0x55607a, lx, ly + 0.07, lz, null, 12);
  const lb = M(SPH, glowM(0xffdc96), lx, ly + 2.02, lz); lb.scale.setScalar(0.22); lb.castShadow = false; cyl(0.15, 0.2, 0.1, 0x55607a, lx, ly + 2.24, lz, null, 12); M(SPH, 0xffffff, lx, ly + 2.3, lz).scale.set(0.15, 0.07, 0.15);
  addStreetLampEffect(lx, ly, lz, [new THREE.Vector3(lx, ly + 2.02, lz)]);
  const front = at(0, d / 2 + 0.55), steam = at(-0.4, 0.5);
  trucks.push({ id: o.name, def, name, group: t, front: new THREE.Vector3(front.x, 0, front.z), steam: new THREE.Vector3(steam.x, 1.2 + t.position.y, steam.z), color: C, obj: o });
}

mergeLampBeams();
// ───────── 공원 가운데 큰 크리스마스 트리 (christmas-tree.js) ─────────
// 지도 landmarks "central-garden"(겨울 원형 정원) 가운데. 레퍼런스 그림과 같은 정면은 남쪽 입구 쪽(+Z)을 본다.
// 밑동 둘레는 지도 obstacles 로 막혀 있다 (scripts/add-christmas-tree.ts). 아래 가지가 땅에 닿게 조금 묻는다
const xmasAt = layer("landmarks")?.objects?.find((o) => o.name === "central-garden");
const christmasTree = xmasAt && window.ParkChristmasTree && renderer ? window.ParkChristmasTree.create(THREE, renderer) : null;
if (christmasTree) {
  const x = xmasAt.x / 32, z = xmasAt.y / 32;
  christmasTree.root.position.set(x, heightAt(x, z) - 0.12, z); scene.add(christmasTree.root);
  christmasTree.ready.catch((error) => { if (!disposed) console.error("Failed to load christmas tree", error); });
}
// ───────── 얼어붙은 호수 양 끝 썰매 대여소 (sled-rental.js) ─────────
// 지도 landmarks type "sled-rental" (scripts/add-sled-rentals.ts). 오두막 칸은 지도 obstacles 로 막혀 있고, 정면(카운터)은 front 쪽 = 호수 반대쪽
const FACING_YAW = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
const sledRentals = window.ParkSledRental ? (layer("landmarks")?.objects || []).filter((o) => o.type === "sled-rental").map((o) => {
  const rental = window.ParkSledRental.create(THREE), x = o.x / 32, z = o.y / 32;
  rental.root.position.set(x, heightAt(x, z) - 0.04, z); rental.root.rotation.y = FACING_YAW[prop(o, "front")] ?? 0; scene.add(rental.root);
  return rental;
}) : [];
// 가로등은 실제 조명(PointLight)을 쓰지 않는다: 가까운 몇 개만 켜면 다가갈 때 빛이 바뀌어 보이고 캐릭터가 하얗게 뜬다.
// 밤 공원의 밝기는 땅에 깔린 빛 웅덩이와 빛나는 랜턴·후광이 맡아, 어디서 보든 모든 가로등이 똑같이 보인다
/** 후광·빛 웅덩이를 그리는 거리 (m). 그보다 먼 가로등은 안개에 묻힌다 */
const LAMP_EFFECT_RANGE = 100;
const BULB_OFF = new THREE.Color(0xb7b2a6), BULB_ON = new THREE.Color(0xffe4af);
let nextLampUpdate = 0;
function updateStreetLights(time, night, focus) {
  for (const { light, glass } of lampBulbMaterials) {
    light.color.lerpColors(BULB_OFF, BULB_ON, night);
    glass.emissiveIntensity = 0.03 + 0.92 * night; // 밤엔 유리 전체가 전구처럼 빛난다
  }
  if (time >= nextLampUpdate || time < nextLampUpdate - 0.5) {
    nextLampUpdate = time + 0.5;
    for (const effect of streetLampEffects) effect.distance = focus ? (effect.position.x - focus.x) ** 2 + (effect.position.z - focus.z) ** 2 : 0;
  }
  lampBeams.visible = night > 0.001; lampBeamMaterial.uniforms.uOpacity.value = 0.42 * night;
  for (const effect of streetLampEffects) {
    const shown = night > 0.001 && effect.distance < LAMP_EFFECT_RANGE ** 2;
    effect.pool.visible = shown; effect.pool.material.opacity = 0.45 * night;
    for (const halo of effect.halos) { halo.visible = shown; halo.material.opacity = 0.75 * night; }
  }
}

    // 눈덩이가 맞은 자리를 줄기·바위 겉면에 붙이려고 (main.js splatSnow) 나무·바위 자리와 크기를 내보낸다
    const treeSpots = trees.map((t) => ({ x: t.x, z: t.z, s: t.s })), rockSpots = rocks.map((r) => ({ x: r.x, z: r.z, s: r.s }));
    let lastTime = null;
    return { root, heightAt, editHeightAt, iceHeightAt: waterHeightAt, setBridgeSeeThrough(on) { bridgeSeeWant = on ? 1 : 0; }, bridgeBox, treeSpots, rockSpots, inside, SEATS, trucks, modelsReady: Promise.all(truckModelLoads), update(time, night = 0, focus) {
      updateBridgeSee(Math.max(0, time - (lastTime ?? time))); lastTime = time;
      waterMaterial.uniforms.uTime.value = time;
      waterMaterial.uniforms.uNight.value = night;
      stallNight.value = night;
      updateStreetLights(time, night, focus);
      christmasTree?.update(time, night);
      for (const rental of sledRentals) rental.update(time, night);
    }, dispose() {
      disposed = true;
      christmasTree?.dispose();
      for (const rental of sledRentals) rental.dispose();
      shopLibrary.dispose();
      const geometries = new Set(), materials = new Set(), textures = new Set();
      root.traverse((o) => { if (o.geometry) geometries.add(o.geometry); if (o.isInstancedMesh) o.dispose(); for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m) materials.add(m); });
      geos.forEach((g) => geometries.add(g)); mats.forEach((m) => materials.add(m));
      materials.forEach((m) => { Object.values(m).forEach((v) => { if (v?.isTexture) textures.add(v); }); m.dispose(); });
      textures.add(waterMask);
      geometries.forEach((g) => g.dispose()); textures.forEach((t) => t.dispose());
      if (root.parent) root.parent.remove(root);
    } };
  }
  const trees = window.ParkTrees.styles;
  window.ParkWorld = { create, trees };
})();
