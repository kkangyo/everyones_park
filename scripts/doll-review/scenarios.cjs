// 검토할 상황들. setup(c, t, ctx, dt) 는 매 프레임 불려 c 상태를 정한다 (t = 상황 시작부터 흐른 시간)
const S = {};
S.idle = `{ times: [0.5], setup(c) {} }`;
S.walk = `{ times: [0.1, 0.225, 0.35, 0.475], warm: 0.6, setup(c, t) { c.moving = true; c.walkT = t * 0.8; } }`;
S.wave = `{ times: [0.4, 0.9, 1.4, 1.9], warm: 3, setup(c, t, x) { if (t > 0 && !x.act) { x.act = { kind: "wave", t: 0 }; } if (x.act) { x.act.t = t; c.act = x.act.t < 1.6 ? x.act : null; } } }`;
S.jump = `{ times: [0.1, 0.2, 0.3], warm: 0.5, setup(c, t, x) { x.act ??= { kind: "jump", t: 0 }; x.act.t = t; c.act = t < 0.76 ? x.act : null; } }`;
S.sitBench = `{ seat: "bench", times: [2], dist: 2.6, focusY: 0.6, views: SITV, setup(c) {} }`;
S.sitBare = `{ seat: "bench", times: [2], dist: 3.2, focusY: 0.45, views: [["side", 90, 0, 0.5], ["backside", 135, 0, 0.9], ["front", 0, 0, 0.55], ["q", 35, 0, 0.8], ["top", 60, 0, 1.8]], setup(c) {}, after(c, t, x) { if (x.R.hideBack) c.seat.group.children.forEach((o, i) => { o.visible = o.position.z > -0.3 || o.position.y < 0.3; }); } }`;
S.sitStool = `{ seat: "stool", times: [2], dist: 2.6, focusY: 0.55, views: SITV, setup(c) {} }`;
S.sitWave = `{ seat: "bench", times: [1.6, 1.65], warm: 2, setup(c, t, x) { x.act ??= { kind: "wave", t: 0 }; x.act.t = t; c.act = x.act; } }`;
// 한 손 음식(붕어빵): 한 번 먹는 동안 손을 입에 댄다. eating.t 를 여러 시점에
const eat = (id, seat, times) => `{ ${seat ? `seat: "${seat}",` : ""} times: ${JSON.stringify(times)}, warm: 3, init(c, x) { const item = x.R.MENU.get("${id}"); x.h = { item, side: "right", stage: 0 }; c.hands = [x.h]; }, setup(c, t, x) { c.eating = t > 0.2 ? { h: x.h, t: t } : null; } }`;
S.eatBread = eat("bungeoppang-red", null, [0.5, 4.2, 4.6, 5.2]);
S.eatBreadSit = eat("bungeoppang-red", "bench", [4.2, 4.6]);
S.eatSkewer = eat("dakkochi", null, [4.2, 4.6]);
S.drinkCup = eat("sikhye", null, [1, 4.5, 5.5, 25]);
S.drinkCupSit = eat("sikhye", "bench", [4.5, 25]);
S.drinkSoup = eat("eomuk-soup", null, [4.5, 20]);
S.drinkTwo = eat("yuja-tea", null, [1, 4.5, 30]);
S.eatBoth = eat("hotteok-honey", null, [1, 4.5]);
S.eatPick = eat("twigim", null, [1, 2, 3]);
S.peanut = eat("ttangkongppang", null, [1, 2, 3]);
S.toothpick = eat("tteokbokki", null, [0.5, 1.2, 2.2, 3]);
S.sundae = eat("sundae", null, [0.5, 1.2, 2.2, 3]);
S.sundaeSit = eat("sundae", "bench", [1.2, 2.2]);
S.carryBread = `{ times: [1], init(c, x) { c.hands = [{ item: x.R.MENU.get("bungeoppang-red"), side: "right", stage: 0 }, { item: x.R.MENU.get("sikhye"), side: "left", stage: 0 }]; }, setup(c) {} }`;
S.walkCarry = `{ times: [0.2, 0.45], warm: 1, init(c, x) { c.hands = [{ item: x.R.MENU.get("hotteok-honey"), side: "right", stage: 0 }]; }, setup(c, t) { c.moving = true; c.walkT = t * 0.8; } }`;
S.scoop = `{ times: [0.5, 1.5], setup(c, t) { c.snow = { s: "scoop", t }; } }`;
S.holdBall = `{ times: [1], setup(c, t) { c.snow = { s: "ball", t }; } }`;
S.throwSmall = `{ times: [-0.25, -0.1, 0, 0.2], warm: 1, setup(c, t, x) { const p = t - 1.0; c.snow = { s: p < 0 ? "ball" : "", t }; c.throwP = p < 0.6 ? p : null; } }`;
S.stamp = `{ times: [0.5, 0.8], setup(c, t) { c.snow = { s: "stamp", t }; } }`;
const ball = (r, mode) => `{ times: [1], init(c, x) { const b = new x.T.Mesh(new x.T.SphereGeometry(1, 20, 14), new x.T.MeshLambertMaterial({ color: 0xffffff })); b.scale.setScalar(${r}); x.scene.add(b); x.objs.push(b); x.ball = { pos: new x.T.Vector3(), r: ${r}, mesh: b }; },
  setup(c, t, x) { const r = ${r}; ${mode === "roll" ? `x.ball.pos.set(0, r, 0.32 + r); c.snow = { s: "roll", t }; c.rollBall = x.ball;` : `c.snow = { s: "carry", t }; c.rollBall = x.ball; x.ball.pos.set(0, r > 0.28 ? c.model.top * 0.95 + r : Math.max(0.55, 0.12 + r), r > 0.28 ? r * 0.25 : 0.12 + r);`} x.ball.mesh.position.copy(x.ball.pos); },
  after(c, t, x) {} }`;
S.rollSmall = ball(0.12, "roll"); S.rollBig = ball(0.4, "roll");
S.carrySmall = ball(0.15, "carry"); S.carryMid = ball(0.25, "carry"); S.carryBig = ball(0.4, "carry");
S.sled = `{ times: [0.3, 1.0, 1.4, 2.6], warm: 1, focusY: 0.45, setup(c, t) { c.sled = true; c.pos.set(0, 0, 0); c.heading = 0; const k = Math.floor(t * 2); c.strokeVals = t > 0.9 && t < 1.8 ? [5, 5, 0] : t > 2.2 ? [0, 0, 5] : [0, 0, 0]; } }`;
const pet = (kind, times) => `{ times: ${JSON.stringify(times)}, warm: 0.3, init(c, x) { const a = { kind: "${kind}", pos: new x.T.Vector3(0, 0, 0.75), yaw: Math.PI }; const head = new x.T.Mesh(new x.T.SphereGeometry(0.09, 12, 8), new x.T.MeshLambertMaterial({ color: 0xd08040 })); head.position.set(0, ${kind === "dog" ? 0.42 : 0.3}, 0.62); x.scene.add(head); x.objs.push(head); x.head = head;
  const S = ${kind === "dog" ? `{ sec: 2.6, in: 0.3, out: 0.4, crouch: 0.45, nod: 0.06, top: 0.11, reach: 0.32, keep: 0.85, apart: 0.09, rub: 3.2, circle: 0.035 }` : `{ sec: 3.8, in: 0.9, out: 0.7, crouch: 0.35, nod: 0.05, top: 0.08, reach: 0.36, keep: 0.75, hover: 0.08, strokes: 2, stroke: 0.08 }`};
  c.pet = { t: 0, k: 0, style: S, animal: a, hands: ${kind === "dog" ? `{ right: new x.T.Vector3(), left: new x.T.Vector3() }` : `{ right: new x.T.Vector3() }`}, lean: new x.T.Vector3() }; x.S = S; x.a = a; },
  setup(c, t, x) { const p = c.pet, S = x.S, sm = (v, a, b) => { const q = Math.min(1, Math.max(0, (v - a) / (b - a))); return q * q * (3 - 2 * q); }; p.t = t; p.k = sm(t, 0, S.in) * (1 - sm(t, S.sec - S.out, S.sec));
    const head = x.head.position, fx = 0, fz = -1, rx = -1, rz = 0, top = head.y + S.top;
    for (const [side, hand] of Object.entries(p.hands)) {
      if ("${kind}" === "dog") { const sign = side === "right" ? 1 : -1, w = t * S.rub * Math.PI * 2 + (sign < 0 ? Math.PI : 0); hand.set(head.x + rx * sign * S.apart - fx * Math.cos(w) * S.circle, top - 0.04 + Math.sin(w) * S.circle * 0.6, head.z + rz * sign * S.apart - fz * Math.cos(w) * S.circle); }
      else { const hover = (1 - sm(t, S.in * 0.6, S.in + 0.4)) * S.hover, s = sm(t, S.in + 0.3, S.sec - S.out), sweep = Math.sin(s * S.strokes * Math.PI) ** 2 * S.stroke; hand.set(head.x - fx * sweep, top + hover + sweep * 0.2, head.z - fz * sweep); }
    }
    const far = Math.hypot(head.x, head.z), gap = Math.hypot(x.a.pos.x, x.a.pos.z); p.lean.set(0, 0, 1).multiplyScalar(Math.max(-0.6, Math.min(0.7, far - S.reach, gap - S.keep))); } }`;
S.petDog = pet("dog", [0.8, 1.6]);
S.petCat = pet("cat", [1.2, 2.2]);
S.give = `{ times: [0.3, 1.0, 1.6], warm: 0.3, init(c, x) { x.h = { item: x.R.MENU.get("bungeoppang-red"), side: "right", stage: 0 }; c.hands = [x.h]; }, setup(c, t, x) { c.give = { t, side: "left", animal: {} }; } }`;
S.dizzy = `{ times: [0.6, 1.2], setup(c, t) { c.dizzyT = t; c.dizzyLen = 2.5; } }`;
S.knock = `{ times: [0.6, 1.2], setup(c, t) { c.dizzyT = t; c.dizzyLen = 2.5; c.knock = true; } }`;
S.shiver = `{ times: [0.5], setup(c, t, x) { x.act ??= { kind: "shiver", t: 0 }; x.act.t = t; c.act = x.act; } }`;
module.exports = S;
S.tailCheck = `{ times: [0.5], dist: 0.8, focusY: 0.2, views: [["back", 180, 0, 0.35], ["right", 90, 0, 0.3], ["left", 270, 0, 0.3], ["bq", 135, 0, 0.9], ["under", 200, 0, 0.05]], setup(c) {}, after(c, t, x) { const tb = c.model.root.getObjectByName("Tail"); if (tb && x.R.rot) tb.rotation.set(...x.R.rot); } }`;

const mouth = (id, times, seat) => `{ ${seat ? `seat: "${seat}",` : ""} times: ${JSON.stringify(times)}, warm: 3, focusHead: 0.02, dist: 1.4, views: FACEV, init(c, x) { const item = x.R.MENU.get("${id}"); x.h = { item, side: "right", stage: 0 }; c.hands = [x.h]; }, setup(c, t, x) { c.eating = t > 0.2 ? { h: x.h, t: t } : null; const st = Math.min(2, Math.floor(t / x.h.item.eatSec * 3)); x.h.stage = st; } }`;
S.mBread = mouth("bungeoppang-red", [1.1, 13.1]);
S.mSkewer = mouth("dakkochi", [1.1, 30.3]);
S.mCup = mouth("sikhye", [1.29, 34.2]);
S.mSoup = mouth("eomuk-soup", [0.97, 25.7]);
S.mCupSit = mouth("sikhye", [1.29], "bench");
const mouth2 = (id, times) => `{ times: ${JSON.stringify(times)}, warm: 3, focusHead: 0.02, dist: 1.4, views: FACEV, init(c, x) { const item = x.R.MENU.get("${id}"); x.h = { item, side: "right", stage: 0 }; c.hands = [x.h]; }, setup(c, t, x) { c.eating = t > 0.2 ? { h: x.h, t: t } : null; x.h.stage = Math.min(2, Math.floor(t / x.h.item.eatSec * 3)); } }`;
S.mTea = mouth2("yuja-tea", [1.45, 38.5]);
S.mHotteok = mouth2("hotteok-honey", [1.1, 30]);
S.mTwigim = mouth2("twigim", [1.0, 1.5, 2.0]);
S.mTteok = mouth2("tteokbokki", [0.6, 1.2, 1.5]);
S.mSundae = mouth2("sundae", [0.6, 1.2, 1.5]);
S.mPeanut = mouth2("ttangkongppang", [0.8, 1.5, 2.2]);
S.face = `{ times: [0.5], setup(c) {}, measure(c, m, x) { const hb = m.doll.bones.head, hp = hb.getWorldPosition(new x.T.Vector3()); let best = null; x.eachVertex(m.root, (p) => { if (p.y > hp.y - 0.05 && Math.abs(p.x) < 0.05 && (!best || p.z > best.z)) best = p.clone(); }, 1);
  const prof = []; for (let y = hp.y - 0.05; y < hp.y + 0.35; y += 0.02) { let z = -1; x.eachVertex(m.root, (p) => { if (Math.abs(p.y - y) < 0.01 && Math.abs(p.x) < 0.03) z = Math.max(z, p.z); }, 2); prof.push([+(y - hp.y).toFixed(2), +(z - hp.z).toFixed(3)]); }
  return { extra: { head: hp.toArray().map((v) => +v.toFixed(3)), tip: best.toArray().map((v) => +(v).toFixed(3)), prof } }; } }`;

// 진짜 동물(강아지·고양이 모델)을 쓰다듬기: 게임의 updatePets 와 같은 식으로 손 목표·다가서기를 정한다. dist = 시작 거리(m), face = 동물이 보는 방향
const realPet = (kind, coat, dist, face, times) => `{ times: ${JSON.stringify(times)}, warm: 0.5, dist: 3.2, focusY: 0.4,
  init(c, x) { const R = x.R, model = "${kind}" === "dog" ? R.DOGS.create("${coat}") : R.buildCat("${coat}");
    const a = { id: "t", kind: "${kind}", model, pos: new x.T.Vector3(0, 0, ${dist}), facing: "${face}", yaw: 0, pp: { ...R.CP_SIT }, action: "petted", animT: 0 };
    model.root.userData.proxy = true; x.scene.add(model.root); x.objs.push(model.root); x.animal = a; R.poseCat(a, 1, 0);
    const style = R.PET["${kind}"], sides = "${kind}" === "dog" ? ["right", "left"] : ["right"];
    c.pet = { t: 0, k: 0, style, animal: a, hands: Object.fromEntries(sides.map((s) => [s, new x.T.Vector3()])), lean: new x.T.Vector3() }; },
  setup(c, t, x, dt) { const R = x.R, p = c.pet, S = p.style, a = x.animal, sm = (v, lo, hi) => { const q = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return q * q * (3 - 2 * q); };
    a.animT += dt; R.poseCat(a, dt, t + 10); a.model.root.updateMatrixWorld(true);
    p.t = t; p.k = sm(t, 0, S.in) * (1 - sm(t, S.sec - S.out, S.sec)); c.aimYaw = Math.atan2(a.pos.x - c.pos.x, a.pos.z - c.pos.z);
    const head = R.headOf(a).getWorldPosition(new x.T.Vector3()), fx = Math.sin(a.yaw), fz = Math.cos(a.yaw), rx = fz, rz = -fx, top = head.y + S.top;
    for (const [side, hand] of Object.entries(p.hands)) {
      if (a.kind === "dog") { const sign = Object.keys(p.hands).length > 1 ? (side === "right" ? 1 : -1) : 0, w = p.t * S.rub * Math.PI * 2 + (sign < 0 ? Math.PI : 0), along = Math.cos(w) * S.circle, up = Math.sin(w) * S.circle * 0.6;
        hand.set(head.x + rx * sign * S.apart - fx * along, top - Math.abs(sign) * 0.04 + up, head.z + rz * sign * S.apart - fz * along); }
      else { const hover = (1 - sm(p.t, S.in * 0.6, S.in + 0.4)) * S.hover, s = sm(p.t, S.in + 0.3, S.sec - S.out), sweep = Math.sin(s * S.strokes * Math.PI) ** 2 * S.stroke; hand.set(head.x - fx * sweep, top + hover + sweep * 0.2, head.z - fz * sweep); } }
    const far = Math.hypot(head.x - c.pos.x, head.z - c.pos.z), gap = Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z);
    p.lean.set(a.pos.x - c.pos.x, 0, a.pos.z - c.pos.z).normalize().multiplyScalar(Math.max(-R.PET.back, Math.min(R.PET.step, far - S.reach, gap - S.keep))); } }`;
for (const [kind, coat] of [["dog", "retriever"], ["dog", "corgi"], ["dog", "golden-puppy"], ["cat", "tabby"], ["cat", "norwegian-forest"], ["cat", "british-shorthair"]])
  for (const [dist, face] of [[0.9, "up"], [1.3, "up"], [1.0, "left"]]) S[`pet_${coat}_${dist}_${face}`] = realPet(kind, coat, dist, face, kind === "dog" ? [0.8, 1.6] : [1.2, 2.2]);
S.benchInfo = `{ seat: "bench", times: [0], ov: false, setup(c) {}, measure(c, m, x) { const out = []; c.seat.group.updateMatrixWorld(true); c.seat.group.traverse((o) => { if (!o.isMesh) return; const b = new x.T.Box3().setFromObject(o); out.push([o.name || o.geometry.type, o.geometry.attributes.position.count, o.geometry.index ? o.geometry.index.count / 3 : 0, o.visible, b.min.toArray().map((v) => +v.toFixed(3)), b.max.toArray().map((v) => +v.toFixed(3))]); }); return { extra: out }; } }`;
S.stoolInfo = S.benchInfo.replace('"bench"', '"stool"');
S.parity = `{ seat: "bench", times: [2], ov: false, setup(c) {}, measure(c, m, x) { const B = window.__ov.soup(c.seat.group); const pts = [[0, 0.6, 0.5], [0, 0.44, 0], [0, 0.34, 0.043], [0.163, 0.34, 0.043], [0, 0.3, 0.3], [0.5, 0.36, -0.1]];
  const legs = []; x.eachVertex(m.root, (p, i, o) => { const b = o.skeleton.bones[o.geometry.attributes.skinIndex.getX(i)].name; if (/Foot|Toe/.test(b)) legs.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)]); }, 40);
  return { extra: { r: pts.map((p) => [p, (window.__ov.inside(B, ...p) || {}).o?.geometry.type || "-"]), feet: legs.slice(0, 12) } }; } }`;
S.parity2 = `{ seat: "bench", times: [2], ov: false, setup(c) {}, measure(c, m, x) { const s = window.__ov.soup(m.root, (o) => o.isSkinnedMesh)[0]; const out = []; const cmp = []; let k = 0;
  x.eachVertex(m.root, (p, i) => { if (k++ < 5) cmp.push([i, p.toArray().map((v) => +v.toFixed(3)), [s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]].map((v) => +v.toFixed(3))]); }, 997);
  for (let i = 0; i < s.pos.length / 3; i++) if (s.group[i] === "legL" && s.pos[i * 3 + 1] < 0.42 && s.pos[i * 3 + 2] < 0.2 && out.length < 6) out.push([i, s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]].map((v) => +v.toFixed(3)));
  return { extra: { cmp, out } }; } }`;
// 좌판 단면: x=0 에서 잘라 옆에서 본다 (엉덩이·허벅지가 좌판 속으로 들어갔는지)
const CUTV = `[["cut-side", 90, 0, 0.55], ["cut-side-low", 90, 0, 0.35], ["cut-q", 60, 0, 0.7], ["front", 0, 0, 0.55], ["under", 60, 0, 0.12]]`;
S.cutBench = `{ seat: "bench", times: [2], dist: 1.8, focusY: 0.5, views: ${CUTV}, setup(c) {} }`;
S.cutStool = `{ seat: "stool", times: [2], dist: 1.8, focusY: 0.45, views: ${CUTV}, setup(c) {} }`;
// 좌판 윗면 아래로 들어간 점 (부위별 수·가장 깊은 깊이). 의자 = 긴 의자(윗면 0.475, 앞뒤 -0.32~0.2) · 둥근 의자(윗면 0.429, 반지름 0.2)
const seatSink = (kind) => `{ seat: "${kind}", times: [2], ov: false, setup(c) {}, measure(c, m, x) { const s = window.__ov.soup(m.root, (o) => o.isSkinnedMesh)[0], by = {}; let low = 9, lowAt = null;
  for (let i = 0; i < s.pos.length / 3; i++) { const px = s.pos[i * 3], py = s.pos[i * 3 + 1], pz = s.pos[i * 3 + 2];
    const inFoot = "${kind}" === "bench" ? Math.abs(px) < 0.85 && pz > -0.32 && pz < 0.17 && py > 0.26 : Math.hypot(px, pz) < 0.18 && py > 0.3, top = "${kind}" === "bench" ? 0.475 : 0.429;
    if (inFoot && py < top) { const g = s.group[i], e = by[g] || (by[g] = [0, 0]); e[0]++; e[1] = Math.max(e[1], +(top - py).toFixed(3)); } }
  const hips = m.doll.bones.hips.getWorldPosition(new x.T.Vector3()); return { extra: { by, hips: hips.toArray().map((v) => +v.toFixed(3)) } }; } }`;
S.sinkBench = seatSink("bench"); S.sinkStool = seatSink("stool");
// 엉덩이·허벅지와 좌판 사이 틈: 좌판 위 점들 중 가장 낮은 것 - 윗면 (음수 = 파묻힘), 부위별
const seatGap = (kind) => `{ seat: "${kind}", times: [2], ov: false, dist: 1.5, focusY: 0.5, views: [["side", 90, 0, 0.5], ["side-low", 90, 0, 0.43], ["q-low", 50, 0, 0.45], ["front", 0, 0, 0.5], ["back-low", 160, 0, 0.5]], setup(c) {}, measure(c, m, x) { const s = window.__ov.soup(m.root, (o) => o.isSkinnedMesh)[0], by = {};
  for (let i = 0; i < s.pos.length / 3; i++) { const px = s.pos[i * 3], py = s.pos[i * 3 + 1], pz = s.pos[i * 3 + 2];
    const inFoot = "${kind}" === "bench" ? Math.abs(px) < 0.85 && pz > -0.32 && pz < 0.17 : Math.hypot(px, pz) < 0.18, top = "${kind}" === "bench" ? 0.475 : 0.429;
    if (inFoot && py > top - 0.3) { const g = s.group[i]; by[g] = Math.min(by[g] ?? 9, +(py - top).toFixed(3)); } }
  return { extra: by }; } }`;
S.gapBench = seatGap("bench"); S.gapStool = seatGap("stool");
// 입 자리 찾기: 머리 뼈 기준 높이마다 얼굴 앞면에 작은 점(빨강=짝수 cm·노랑=홀수 2cm 간격), 지금 입 자리(mouth)는 파란 점
S.mouthMark = `{ times: [0.5], dist: 0.9, focusHead: 0.1, views: [["front", 0, 0, null], ["side-r", 90, 0, null], ["q", 35, 0, null]], setup(c) {}, after(c, t, x) { if (x.done) return; x.done = 1; const m = c.model; m.root.updateMatrixWorld(true); const hp = m.doll.bones.head.getWorldPosition(new x.T.Vector3());
  const prof = []; for (let dy = -0.04; dy <= 0.3; dy += 0.02) { let z = -1; x.eachVertex(m.root, (p) => { if (Math.abs(p.y - hp.y - dy) < 0.008 && Math.abs(p.x) < 0.02) z = Math.max(z, p.z); }, 1); prof.push([+dy.toFixed(2), +(z - hp.z).toFixed(3)]);
    const s = new x.T.Mesh(new x.T.SphereGeometry(0.006, 8, 6), new x.T.MeshBasicMaterial({ color: Math.round(dy * 50) % 2 ? 0xffdd00 : 0xff0000 })); s.position.set(0.03, hp.y + dy, z + 0.005); x.scene.add(s); x.objs.push(s); }
  const mo = m.doll.mouth, b = new x.T.Mesh(new x.T.SphereGeometry(0.01, 8, 6), new x.T.MeshBasicMaterial({ color: 0x0044ff })); b.position.set(0, hp.y + mo.y, hp.z + mo.z); x.scene.add(b); x.objs.push(b); x.prof = prof; },
  measure(c, m, x) { return { extra: x.prof }; } }`;
// 입 높이 눈금: 머리 뼈에서 dy = 0.04 빨강, 0.08 초록, 0.12 파랑, 0.16 분홍, 0.20 검정 (얼굴 앞면 가로 막대), 하늘색 공 = 지금 mouth 자리를 앞면까지 당긴 것
S.mouthRuler = `{ times: [0.5], dist: 1.3, focusHead: 0.12, views: [["front", 0, 0, null], ["side-r", 90, 0, null], ["q", 35, 0, null]], setup(c) {}, after(c, t, x) { if (x.done) return; x.done = 1; const m = c.model; m.root.updateMatrixWorld(true); const hp = m.doll.bones.head.getWorldPosition(new x.T.Vector3());
  const front = (dy) => { let z = -1; x.eachVertex(m.root, (p) => { if (Math.abs(p.y - hp.y - dy) < 0.015 && Math.abs(p.x) < 0.04) z = Math.max(z, p.z); }, 1); return z; };
  [[0.04, 0xff0000], [0.08, 0x00cc00], [0.12, 0x0000ff], [0.16, 0xff00ff], [0.2, 0x000000]].forEach(([dy, col]) => { const s = new x.T.Mesh(new x.T.BoxGeometry(0.12, 0.004, 0.004), new x.T.MeshBasicMaterial({ color: col })); s.position.set(0.1, hp.y + dy, front(dy) + 0.004); x.scene.add(s); x.objs.push(s); });
  const mo = m.doll.mouth, b = new x.T.Mesh(new x.T.SphereGeometry(0.008, 8, 6), new x.T.MeshBasicMaterial({ color: 0x00ccff })); b.position.set(0, hp.y + mo.y, Math.max(hp.z + mo.z, front(mo.y) + 0.005)); x.scene.add(b); x.objs.push(b);
  x.info = { head: hp.toArray().map((v) => +v.toFixed(3)), mouthZ: +(hp.z + mo.z).toFixed(3), faceZ: +front(mo.y).toFixed(3) }; },
  measure(c, m, x) { return { extra: x.info }; } }`;
S.mGunbam = mouth2("gunbam", [0.8, 1.2, 1.6]);
S.sitLook = `{ seat: "bench", times: [2], ov: false, dist: 2.0, focusY: 0.55, views: [["front-low", 15, 0, 0.5], ["q-low", 45, 0, 0.5], ["side-low", 75, 0, 0.5], ["front", 0, 0, 0.8], ["back-q", 130, 0, 0.6]], setup(c) {} }`;
S.sitLookStool = S.sitLook.replace('"bench"', '"stool"');
