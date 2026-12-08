// 지도 편집 모드 (/?edit · pnpm dev 에서만): 지금 게임 화면(같은 3D 공원) 위에서 지도를 고친다.
// 나무·바위·생울타리·울타리 칠하기/지우기, 선택·이동, 바닥 타일, 벤치·식탁·가로등 설치, 트럭 배치, 높이 올리기·내리기, 되돌리기, 점검·저장.
// 저장은 개발 서버의 /__mapedit/save (apps/client/map-edit-plugin.ts) 가 assets/maps/park.json 에 한다. 점검(scripts/lib/park-map-check.ts) 결과를 보여 준다.
// 화면·지도는 main.js 가 넘겨주는 ctx 로 다룬다: 지도를 고치면 ctx.rebuildWorld() 로 공원을 다시 세운다.

/**
 * @param ctx { THREE, $, scene, canvas, MAP, layer, prop, G, MW, MH, GROUND, OBST, inside(), heightAt, M, cyl, SPH, glowM, toast, TRUCK_DEF,
 *              rebuildWorld(), redrawMap(), setRay(x, y), groundPoint(), keys, VIEW_T, VIEW_R, focus, setPitch(deg) }
 * @returns { update(dt), key(k, e) → 편집기가 쓴 키면 true }
 */
export function startEditor(ctx) {
  const { THREE, $, scene, canvas, MAP, layer, prop, G, MW, MH, GROUND, OBST, heightAt, M, cyl, SPH, glowM, toast, TRUCK_DEF, keys, VIEW_T, VIEW_R } = ctx;
  const EDIT = { tool: "tree", brush: 1, grid: true, dirty: false, undo: [], redo: [], sel: null, needBuild: false, lastBuild: 0, focus: ctx.focus };
  const HR = 2; // 막힌 칸 격자를 땅 높이에 맞춰 휘는 세밀도 (칸마다)
  const TOOLS = [["tree", "🌲 나무", G.tree], ["rock", "🪨 바위", G.rock], ["hedge", "🌿 생울타리", G.garden], ["fence", "🪵 울타리", G.fence], ["erase", "🧽 삭제", 0], ["move", "✋ 선택·이동", null], ["tile", "▦ 바닥 타일", null], ["bench", "🪑 벤치 설치", null], ["table", "🧺 식탁 설치", null], ["lamp", "💡 가로등 설치", null], ["truck", "🚚 트럭 배치", null], ["raise", "⛰ 높이 올리기", null], ["lower", "⬇ 높이 내리기", null]];
  const DECOR = new Set([G.tree, G.rock, G.garden, G.fence]); // 칠하고 지울 수 있는 칸. 얼음·벤치·트럭·공원 밖 벽은 건드리지 않는다
  const BENCH_TILE = { down: G.benchDown, up: G.benchUp, left: G.benchLeft, right: G.benchLeft }, BENCH_TURN = { down: "right", right: "up", up: "left", left: "down" };
  const benchSide = (f) => f === "left" || f === "right";
  const seatFacing = (o) => prop(o, "facing") || "down";
  const TILE_NAME = { 0: "빈 땅", [G.tree]: "나무", [G.rock]: "바위", [G.garden]: "생울타리", [G.fence]: "울타리", [G.ice]: "강물", [G.wall]: "트럭·공원 밖", [G.benchDown]: "벤치", [G.benchUp]: "벤치", [G.benchLeft]: "벤치" };
  MAP.editor3d ||= { trees: {}, lamps: [], heights: {} };
  MAP.editor3d.treeScales ||= {};
  const details = () => MAP.editor3d;
  if (!layer("tables")) { const id = MAP.nextlayerid || Math.max(...MAP.layers.map((l) => l.id || 0)) + 1; MAP.layers.push({ id, name: "tables", type: "objectgroup", objects: [], visible: true, opacity: 1, x: 0, y: 0 }); MAP.nextlayerid = id + 1; }
  const OBJ_LAYERS = ["seats", "trucks", "tables", "landmarks", "spawns", "animals"];

  // 도구 막대
  const bar = document.createElement("div"); bar.className = "bar"; bar.id = "edit";
  bar.innerHTML = '<label>시점 높이 <output id="ePitchLabel">55°</output><input id="ePitch" type="range" min="35" max="85" step="5" value="55" aria-label="시점 높이"></label><hr>' + TOOLS.map(([id, label], i) => `<button data-tool="${id}" title="${i + 1}">${label}</button>`).join("") +
    '<hr><label>나무 종류<input id="eTree" type="hidden" value="pine"></label><label>나무 크기 <output id="eTreeSizeLabel">100%</output><input id="eTreeSize" type="range" min="50" max="200" step="1" value="100" aria-label="나무 크기"></label><button id="eTreeSizeApply" disabled>선택 나무 크기 적용</button><label>바닥 종류<input id="eTile" type="hidden" value="1"></label><label>벤치 방향<select id="eBenchFacing"><option value="down">↓ 아래 보기</option><option value="right">→ 오른쪽 보기</option><option value="up">↑ 위 보기</option><option value="left">← 왼쪽 보기</option></select></label><label>가로등 종류<input id="eLamp" type="hidden" value="copper"></label><button id="eLampApply">선택 가로등에 적용</button><button id="eDelete" title="삭제할 타일을 클릭하세요">🧽 삭제 모드</button><hr><button id="eBrush" title="B">붓 1칸</button><button id="eTurn" title="R" disabled>↻ 벤치·식탁 돌리기</button><button id="eGrid" title="G">▦ 막힌 칸</button>' +
    '<hr><button id="eUndo" title="Ctrl+Z" disabled>↶ 되돌리기</button><button id="eRedo" title="Ctrl+Shift+Z" disabled>↷ 다시</button><button id="eCheck">🔎 점검</button><button id="eSave" class="save clean" title="Ctrl+S">💾 저장</button>';
  document.body.append(bar);
  $("ePitch").oninput = () => {
    const deg = Math.max(35, Math.min(85, Number($("ePitch").value)));
    $("ePitchLabel").textContent = `${deg}°`; ctx.setPitch(deg);
  };
  $("ePitch").addEventListener("keydown", (event) => event.stopPropagation());
  ctx.setPitch(55);
  $("eTile").onchange = () => { setTool("tile"); };
  const treeScale = () => Number($("eTreeSize").value) / 100;
  const showTreeScale = (scale) => { $("eTreeSize").value = Math.round(scale * 100); $("eTreeSizeLabel").textContent = `${$("eTreeSize").value}%`; };
  $("eTreeSize").oninput = () => showTreeScale(treeScale());
  $("eTreeSizeApply").onclick = () => {
    const sel = EDIT.sel; if (sel?.kind !== "decor") return;
    const i = sel.o.y / 32 * MW + sel.o.x / 32; if (OBST[i] !== G.tree || (details().treeScales?.[i] ?? 1) === treeScale()) return;
    mark(); (details().treeScales ||= {})[i] = treeScale(); rebuildAll();
  };
  $("eBenchFacing").onchange = () => { if (EDIT.sel?.kind === "seat") { turnBench($("eBenchFacing").value); $("eBenchFacing").value = seatFacing(EDIT.sel.o); } else setTool("bench"); };
  $("eLamp").onchange = () => { if (EDIT.sel?.kind !== "lamp") setTool("lamp"); };
  $("eLampApply").onclick = () => { if (EDIT.sel?.kind !== "lamp") return toast("선택·이동 도구로 가로등을 먼저 선택해 주세요", 2200); if ((EDIT.sel.o.style || "basic") === $("eLamp").value) return; mark(); EDIT.sel.o.style = $("eLamp").value; rebuildAll(); };
  const truckSelect = document.createElement("select"); truckSelect.id = "eTruck";
  for (const o of layer("trucks").objects) { const option = document.createElement("option"); option.value = o.name; option.textContent = TRUCK_DEF.get(o.name)?.name.ko || o.name; truckSelect.append(option); }
  bar.querySelector('[data-tool="truck"]').after(truckSelect);
  const info = document.createElement("div"); info.id = "editInfo"; document.body.append(info);
  const result = document.createElement("div"); result.id = "editResult"; result.className = "modal hidden";
  result.innerHTML = '<div class="sheet"><header><span id="erTitle"></span><button id="erClose" aria-label="닫기">✕</button></header><ul id="erList"></ul><small id="erNote"></small></div>';
  document.body.append(result); $("erClose").onclick = () => result.classList.add("hidden");
  const showResult = (title, list, note = "") => { $("erTitle").textContent = title; $("erList").innerHTML = list.map((m) => `<li>${m}</li>`).join("") || "<li>문제 없음</li>"; $("erNote").textContent = note; result.classList.remove("hidden"); };

  // 표시: 가리킨 칸 · 막힌 칸 격자 · 고른 물건 · 점 물건(시작 위치·고양이 집·랜드마크) 표지
  const flat = (w, h) => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
  const hover = new THREE.Mesh(flat(1, 1), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.5, depthWrite: false })); hover.visible = false; scene.add(hover);
  const selBox = new THREE.Mesh(flat(1, 1), new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.45, depthWrite: false })); selBox.visible = false; scene.add(selBox);
  const gridCv = document.createElement("canvas"); gridCv.width = MW; gridCv.height = MH; const gridTex = new THREE.CanvasTexture(gridCv); gridTex.magFilter = gridTex.minFilter = THREE.NearestFilter;
  const gridGeo = new THREE.PlaneGeometry(MW, MH, MW * HR, MH * HR).rotateX(-Math.PI / 2);
  const gridMesh = new THREE.Mesh(gridGeo, new THREE.MeshBasicMaterial({ map: gridTex, transparent: true, depthWrite: false })); gridMesh.position.set(MW / 2, 0, MH / 2); scene.add(gridMesh);
  function drawGrid() {
    const gp = gridGeo.attributes.position; for (let k = 0; k < gp.count; k++) gp.setY(k, heightAt(gp.getX(k) + MW / 2, gp.getZ(k) + MH / 2) + 0.04); gp.needsUpdate = true;
    const g = gridCv.getContext("2d"), img = g.createImageData(MW, MH), inside = ctx.inside();
    for (let i = 0; i < MW * MH; i++) { const o = OBST[i]; if (!o || (o === G.wall && !inside[i])) continue; const c = DECOR.has(o) ? [226, 72, 72, 90] : o === G.ice ? [70, 140, 220, 60] : [240, 150, 40, 110]; img.data.set(c, i * 4); }
    g.putImageData(img, 0, 0); gridTex.needsUpdate = true; gridMesh.visible = EDIT.grid;
  }
  let markRoot = null;
  function drawMarkers() {
    if (markRoot) scene.remove(markRoot); markRoot = new THREE.Group(); scene.add(markRoot);
    for (const [n, c] of [["landmarks", 0x4d7dff], ["spawns", 0x3fbf6f], ["animals", 0xff9a3d]]) for (const o of layer(n).objects) { const x = o.x / 32, z = o.y / 32; cyl(0.04, 0.04, 1.4, c, x, heightAt(x, z) + 0.7, z, markRoot, 6); const b = M(SPH, glowM(c), x, heightAt(x, z) + 1.45, z, markRoot); b.scale.setScalar(0.18); }
  }

  // 되돌리기: 칸과 물건 층을 통째로 저장해 둔다 (지도 하나에 25k 칸이라 가볍다)
  const snap = () => ({ ground: GROUND.slice(), details: JSON.stringify(details()), obst: OBST.slice(), objs: JSON.stringify(OBJ_LAYERS.map((n) => layer(n).objects)) });
  const restore = (sn) => { GROUND.splice(0, GROUND.length, ...sn.ground); MAP.editor3d = JSON.parse(sn.details); for (let i = 0; i < OBST.length; i++) OBST[i] = sn.obst[i]; JSON.parse(sn.objs).forEach((objs, k) => { layer(OBJ_LAYERS[k]).objects = objs; }); EDIT.sel = null; rebuildAll(); };
  const setDirty = (d) => { EDIT.dirty = d; $("eSave").classList.toggle("clean", !d); $("eUndo").disabled = !EDIT.undo.length; $("eRedo").disabled = !EDIT.redo.length; };
  const mark = () => { EDIT.undo.push(snap()); if (EDIT.undo.length > 80) EDIT.undo.shift(); EDIT.redo.length = 0; setDirty(true); };
  const undo = () => { if (!EDIT.undo.length) return; EDIT.redo.push(snap()); restore(EDIT.undo.pop()); setDirty(true); };
  const redo = () => { if (!EDIT.redo.length) return; EDIT.undo.push(snap()); restore(EDIT.redo.pop()); setDirty(true); };
  addEventListener("beforeunload", (e) => { if (EDIT.dirty) { e.preventDefault(); e.returnValue = ""; } });

  function rebuildAll() { ctx.rebuildWorld(); ctx.redrawMap(); drawGrid(); drawMarkers(); showSel(); EDIT.needBuild = false; }

  // 칠하기: 클릭한 칸 하나씩. 지도 가장자리 한 줄은 늘 막혀 있어야 하므로 건드리지 않는다
  function paint(tx, tz) {
    if (tx <= 0 || tz <= 0 || tx >= MW - 1 || tz >= MH - 1) return;
    const i = tz * MW + tx, key = String(i), cur = OBST[i], tool = EDIT.tool;
    let changed = false;
    if (tool === "tile") {
      if (cur && cur !== G.ice) return;
      const style = window.ParkGround.byId.get($("eTile").value); if (!style) return;
      const id = style.base, custom = style.id !== String(style.base), previous = details().groundStyles?.[key];
      changed = GROUND[i] !== id || previous !== (custom ? style.id : undefined);
      GROUND[i] = id; OBST[i] = id === G.ice ? G.ice : 0;
      if (custom) (details().groundStyles ||= {})[key] = style.id;
      else if (details().groundStyles) delete details().groundStyles[key];
    } else if (tool === "raise" || tool === "lower") {
      const old = details().heights[key] || 0;
      const next = Math.max(-2, Math.min(3, old + (tool === "raise" ? 0.25 : -0.25)));
      details().heights[key] = next; changed = old !== next;
    } else {
      const id = TOOLS.find((t) => t[0] === tool)[2];
      if (id === null || (cur !== 0 && !DECOR.has(cur))) return;
      changed = cur !== id || (tool === "tree" && (details().trees[key] !== $("eTree").value || (details().treeScales?.[key] ?? 1) !== treeScale()));
      OBST[i] = id; delete details().trees[key]; if (details().treeScales) delete details().treeScales[key];
      if (tool === "tree") { details().trees[key] = $("eTree").value; (details().treeScales ||= {})[key] = treeScale(); }
    }
    if (changed) { EDIT.needBuild = true; if (drag) drag.changed = true; }
  }

  // 물건: 벤치·트럭·식탁은 사각형(칸을 막음), 랜드마크·시작 위치·고양이 집은 점
  const rectOf = (o) => ({ l: Math.round(o.x / 32), t: Math.round(o.y / 32), w: Math.round(o.width / 32), h: Math.round(o.height / 32) });
  const blockId = (sel) => (sel.kind === "seat" ? BENCH_TILE[seatFacing(sel.o)] : G.wall);
  const fillRect = (o, id, from, to) => { const r = rectOf(o); let clash = 0; for (let y = r.t; y < r.t + r.h; y++) for (let x = r.l; x < r.l + r.w; x++) { const i = y * MW + x; if (OBST[i] === from) OBST[i] = to; else if (to) clash++; } return clash; };
  function pick(p) {
    for (const [kind, n] of [["seat", "seats"], ["truck", "trucks"], ["table", "tables"]]) for (const o of layer(n).objects) { const r = rectOf(o); if (p.x >= r.l && p.x < r.l + r.w && p.z >= r.t && p.z < r.t + r.h) return { kind, o }; }
    for (const [kind, n] of [["spawn", "spawns"], ["animal", "animals"], ["landmark", "landmarks"]]) for (const o of layer(n).objects) if (Math.hypot(o.x / 32 - p.x, o.y / 32 - p.z) < 1) return { kind, o };
    const lamp = details().lamps.find((o) => Math.floor(o.x / 32) === p.x && Math.floor(o.y / 32) === p.z);
    if (lamp) return { kind: "lamp", o: lamp };
    if (DECOR.has(OBST[p.z * MW + p.x])) return { kind: "decor", o: { x: p.x * 32, y: p.z * 32 } };
    return null;
  }
  const KIND_NAME = { decor: "장식", lamp: "가로등", seat: "벤치", table: "식탁", truck: "트럭", spawn: "시작 위치", animal: "고양이 집", landmark: "랜드마크" };
  const selName = (sel) => `${KIND_NAME[sel.kind]} ${sel.kind === "truck" ? TRUCK_DEF.get(sel.o.name)?.name.ko || sel.o.name : prop(sel.o, "label") || sel.o.name || ""}`;
  function showSel(dx = 0, dz = 0) {
    const sel = EDIT.sel; $("eTreeSizeApply").disabled = sel?.kind !== "decor" || OBST[sel.o.y / 32 * MW + sel.o.x / 32] !== G.tree; $("eTurn").disabled = !["seat", "table"].includes(sel?.kind); if (!sel) { selBox.visible = false; return; }
    const isRect = ["seat", "truck", "table"].includes(sel.kind), r = isRect ? rectOf(sel.o) : { l: Math.floor(sel.o.x / 32), t: Math.floor(sel.o.y / 32), w: 1, h: 1 };
    const cx = r.l + dx + r.w / 2, cz = r.t + dz + r.h / 2; selBox.scale.set(r.w, 1, r.h); selBox.position.set(cx, heightAt(cx, cz) + 0.08, cz); selBox.visible = true;
  }
  function moveSel(dx, dz) {
    const sel = EDIT.sel; if (!dx && !dz) return;
    const nx = Math.floor(sel.o.x / 32) + dx, nz = Math.floor(sel.o.y / 32) + dz;
    const rr = ["seat", "truck", "table"].includes(sel.kind) ? rectOf(sel.o) : { w: 1, h: 1 };
    if (!canPlace(nx, nz, rr.w, rr.h, sel)) return toast("다른 물건과 겹치거나 지도 밖이에요", 2000);
    mark();
    if (sel.kind === "decor") { const old = sel.o.y / 32 * MW + sel.o.x / 32, next = nz * MW + nx; OBST[next] = OBST[old]; OBST[old] = 0; if (details().trees[old]) details().trees[next] = details().trees[old]; delete details().trees[old]; if (details().treeScales?.[old] !== undefined) { details().treeScales[next] = details().treeScales[old]; delete details().treeScales[old]; } }
    const o = sel.o;
    if (["seat", "truck", "table"].includes(sel.kind)) {
      const id = blockId(sel), r = rectOf(o); dx = Math.max(1 - r.l, Math.min(MW - 1 - r.l - r.w, dx)); dz = Math.max(1 - r.t, Math.min(MH - 1 - r.t - r.h, dz));
      fillRect(o, id, id, 0); o.x += dx * 32; o.y += dz * 32; const clash = fillRect(o, id, 0, id); if (clash) toast(`${selName(sel)}이(가) 다른 장애물 ${clash}칸과 겹쳐요`, 2600);
    } else { o.x += dx * 32; o.y += dz * 32; if (sel.kind === "landmark") for (const k of ["accessX", "accessY"]) { const q = o.properties.find((p) => p.name === k); if (q) q.value += (k === "accessX" ? dx : dz) * 32; } }
    rebuildAll();
  }
  function turnBench(facing) {
    const sel = EDIT.sel; if (!["seat", "table"].includes(sel?.kind)) return;
    if (sel.kind === "table") {
      const o = sel.o, r = rectOf(o);
      if (!canPlace(r.l, r.t, r.h, r.w, sel)) return toast("식탁을 돌릴 공간이 없어요", 2000);
      mark(); fillRect(o, G.wall, G.wall, 0); [o.width, o.height] = [o.height, o.width]; fillRect(o, G.wall, 0, G.wall); rebuildAll(); return;
    }
    const o = sel.o, f0 = seatFacing(o), f1 = typeof facing === "string" ? facing : BENCH_TURN[f0];
    if (f0 === f1) return;
    const r = rectOf(o), swap = benchSide(f0) !== benchSide(f1);
    if (!canPlace(r.l, r.t, swap ? r.h : r.w, swap ? r.w : r.h, sel)) return toast("벤치를 돌릴 공간이 없어요", 2000);
    mark();
    fillRect(o, BENCH_TILE[f0], BENCH_TILE[f0], 0);
    if (swap) { const w = o.width; o.width = o.height; o.height = w; }
    o.properties.find((p) => p.name === "facing").value = f1; $("eBenchFacing").value = f1;
    const clash = fillRect(o, BENCH_TILE[f1], 0, BENCH_TILE[f1]); if (clash) toast(`벤치가 다른 장애물 ${clash}칸과 겹쳐요`, 2600); rebuildAll();
  }
  function canPlace(x, z, w, h, own = null) {
    const r = own && (["seat", "truck", "table"].includes(own.kind)) ? rectOf(own.o) : null;
    for (let y = z; y < z + h; y++) for (let xx = x; xx < x + w; xx++) {
      if (xx <= 0 || y <= 0 || xx >= MW - 1 || y >= MH - 1) return false;
      if (r && xx >= r.l && xx < r.l + r.w && y >= r.t && y < r.t + r.h) continue;
      if (OBST[y * MW + xx] || details().lamps.some((o) => o !== own?.o && Math.floor(o.x / 32) === xx && Math.floor(o.y / 32) === y)) return false;
    }
    return true;
  }
  function install(p) {
    const bench = EDIT.tool === "bench", table = EDIT.tool === "table", facing = $("eBenchFacing").value;
    const side = bench && benchSide(facing), w = table ? 3 : bench ? (side ? 1 : 2) : 1, h = side ? 2 : 1;
    if (!canPlace(p.x, p.z, w, h)) return toast("빈 땅에 설치해 주세요", 1800);
    mark();
    if (bench || table) {
      const id = Math.max(MAP.nextobjectid || 1, ...MAP.layers.flatMap((l) => (l.objects || []).map((o) => (o.id || 0) + 1)));
      MAP.nextobjectid = id + 1;
      const o = { id, name: (table ? "table-" : "bench-") + id, type: table ? "picnic-table" : "seat", x: p.x * 32, y: p.z * 32, width: w * 32, height: h * 32, rotation: 0, visible: true, properties: table ? [] : [{ name: "kind", type: "string", value: "bench" }, { name: "facing", type: "string", value: facing }, { name: "slots", type: "int", value: 2 }] };
      layer(table ? "tables" : "seats").objects.push(o); const block = table ? G.wall : BENCH_TILE[facing]; fillRect(o, block, 0, block); EDIT.sel = { kind: table ? "table" : "seat", o };
    } else { const o = { x: p.x * 32, y: p.z * 32, style: $("eLamp").value }; details().lamps.push(o); EDIT.sel = { kind: "lamp", o }; }
    rebuildAll();
  }
  function deleteObject(sel) {
    if (!sel || !["seat", "table", "lamp", "decor"].includes(sel.kind)) return false;
    mark();
    if (["seat", "table"].includes(sel.kind)) { fillRect(sel.o, blockId(sel), blockId(sel), 0); const objects = layer(sel.kind === "table" ? "tables" : "seats"); objects.objects = objects.objects.filter((o) => o !== sel.o); }
    else if (sel.kind === "lamp") details().lamps = details().lamps.filter((o) => o !== sel.o);
    else { const i = sel.o.y / 32 * MW + sel.o.x / 32; OBST[i] = 0; delete details().trees[i]; if (details().treeScales) delete details().treeScales[i]; }
    EDIT.sel = null; rebuildAll();
    return true;
  }
  function deleteAt(p) {
    if (p.x <= 0 || p.z <= 0 || p.x >= MW - 1 || p.z >= MH - 1) return;
    // 표지(점 물건)는 같은 칸의 장식을 가리지 않는다. 벤치는 어느 칸을 눌러도 통째로 지운다
    const seat = layer("seats").objects.find((o) => { const r = rectOf(o); return p.x >= r.l && p.x < r.l + r.w && p.z >= r.t && p.z < r.t + r.h; });
    const table = layer("tables").objects.find((o) => { const r = rectOf(o); return p.x >= r.l && p.x < r.l + r.w && p.z >= r.t && p.z < r.t + r.h; });
    const lamp = details().lamps.find((o) => Math.floor(o.x / 32) === p.x && Math.floor(o.y / 32) === p.z);
    const sel = table ? { kind: "table", o: table } : seat ? { kind: "seat", o: seat } : lamp ? { kind: "lamp", o: lamp } : DECOR.has(OBST[p.z * MW + p.x]) ? { kind: "decor", o: { x: p.x * 32, y: p.z * 32 } } : null;
    if (!deleteObject(sel)) toast("이 칸에는 삭제할 나무나 소품이 없어요", 1600);
  }

  // 저장·점검
  async function send(path) { const r = await fetch("/__mapedit/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(MAP) }); return [r.ok, await r.json()]; }
  async function save() {
    $("eSave").disabled = true;
    try {
      const [ok, j] = await send("save"); if (!ok) return showResult("저장하지 못했어요", j.errors || [j.error]);
      setDirty(false); showResult(j.problems.length ? `저장했어요 · 점검 문제 ${j.problems.length}개` : "저장했어요 · 점검 통과", j.problems, `assets/maps/park.json · 이전 파일 ${j.backup}. 게임 서버는 다시 띄워야 바뀐 길을 알아요`);
    } catch (e) { showResult("저장하지 못했어요", [String(e)]); } finally { $("eSave").disabled = false; }
  }
  async function check() { try { const [, j] = await send("check"); showResult(j.errors?.length ? "지도 형식이 잘못됐어요" : j.problems.length ? `점검 문제 ${j.problems.length}개` : "점검 통과", [...(j.errors || []), ...j.problems], "저장하지 않았어요"); } catch (e) { showResult("점검하지 못했어요", [String(e)]); } }

  // 도구 막대 동작
  const setTool = (t) => { EDIT.tool = t; bar.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t)); $("eDelete").classList.toggle("on", t === "erase"); hover.material.color.setHex(t === "erase" ? 0xff6262 : 0xffd34d); if (t !== "move") { EDIT.sel = null; showSel(); } if (t === "erase") info.textContent = "삭제 모드 · 지울 나무·벤치·가로등의 타일을 클릭하세요"; };
  $("eDelete").onclick = () => setTool("erase");
  bar.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $("eBrush").textContent = "클릭으로 하나씩 배치"; $("eBrush").disabled = true;
  $("eGrid").onclick = () => { EDIT.grid = !EDIT.grid; $("eGrid").classList.toggle("on", EDIT.grid); gridMesh.visible = EDIT.grid; };
  $("eTurn").onclick = turnBench; $("eUndo").onclick = undo; $("eRedo").onclick = redo; $("eSave").onclick = save; $("eCheck").onclick = check;
  function key(k, e) {
    if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); save(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return true; }
    if (/^[1-6]$/.test(k)) { setTool(TOOLS[+k - 1][0]); return true; }
    if (k === "delete" || k === "backspace") { e.preventDefault(); if (!deleteObject(EDIT.sel)) setTool("erase"); return true; }
    if (k === "g") { $("eGrid").click(); return true; }
    if (k === "r") { turnBench(); return true; }
    if (k === "escape") { EDIT.sel = null; showSel(); result.classList.add("hidden"); return false; }
    return ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k);
  }

  // 마우스: 왼쪽 = 도구, 오른쪽·가운데로 끌기 = 화면 옮기기, 휠 = 확대 (게임 화면의 휠 처리 그대로). 게임 화면의 누르기·끌기 처리보다 먼저 받는다
  const tileAt = (e) => { ctx.setRay(e.clientX, e.clientY); const g = ctx.groundPoint(); return g && { x: Math.floor(g.x), z: Math.floor(g.z), fx: g.x, fz: g.z }; };
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    e.stopImmediatePropagation(); canvas.setPointerCapture(e.pointerId); result.classList.add("hidden");
    const p = tileAt(e); if (!p) return;
    if (e.button === 1 || e.button === 2) { drag = { pan: true, at: new THREE.Vector3(p.fx, 0, p.fz) }; return; }
    if (e.button !== 0) return;
    if (EDIT.tool === "erase") { deleteAt(p); return; }
    if (EDIT.tool === "move") {
      EDIT.sel = pick(p); showSel(); drag = EDIT.sel && { move: true, from: p, dx: 0, dz: 0 };
      if (EDIT.sel?.kind === "decor" && OBST[p.z * MW + p.x] === G.tree) showTreeScale(details().treeScales?.[p.z * MW + p.x] ?? 1);
      if (EDIT.sel?.kind === "seat") $("eBenchFacing").value = seatFacing(EDIT.sel.o);
      if (EDIT.sel?.kind === "lamp") { $("eLamp").value = EDIT.sel.o.style || "basic"; $("eLamp").dispatchEvent(new Event("change")); }
      if (EDIT.sel) info.textContent = selName(EDIT.sel);
      return;
    }
    if (EDIT.tool === "truck") { const o = layer("trucks").objects.find((q) => q.name === $("eTruck").value); EDIT.sel = { kind: "truck", o }; moveSel(p.x - o.x / 32, p.z - o.y / 32); return; }
    if (EDIT.tool === "bench" || EDIT.tool === "lamp" || EDIT.tool === "table") { install(p); return; }
    const was = EDIT.dirty; mark(); drag = { paint: true, last: p, was }; paint(p.x, p.z);
  }, true);
  canvas.addEventListener("pointermove", (e) => {
    e.stopImmediatePropagation(); const p = tileAt(e); if (!p) { hover.visible = false; return; }
    if (drag?.pan) { EDIT.focus.x += drag.at.x - p.fx; EDIT.focus.z += drag.at.z - p.fz; return; }
    hover.visible = EDIT.tool !== "move"; hover.position.set(p.x + 0.5, heightAt(p.x + 0.5, p.z + 0.5) + 0.06, p.z + 0.5);
    const o = OBST[p.z * MW + p.x], under = pick(p);
    info.textContent = `칸 (${p.x}, ${p.z}) · ${TILE_NAME[o] ?? "장애물 " + o}${under ? " · " + selName(under) : ""}${EDIT.dirty ? "\n저장 안 됨" : ""}`;
    if (drag?.move) { drag.dx = p.x - drag.from.x; drag.dz = p.z - drag.from.z; showSel(drag.dx, drag.dz); }
  }, true);
  // 아무것도 안 바뀐 획은 되돌리기에 남기지 않는다
  const end = (e) => { e.stopImmediatePropagation(); if (drag?.move) moveSel(drag.dx, drag.dz); if (drag?.paint && !drag.changed) { EDIT.undo.pop(); setDirty(drag.was); } drag = null; };
  canvas.addEventListener("pointerup", end, true); canvas.addEventListener("pointercancel", end, true);

  // 매 프레임: 방향키로 화면 옮기기, 칠하는 동안 공원은 0.15초마다 다시 세운다
  function update(dt) {
    const f = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0), rg = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0), v = 16 * dt;
    if (f || rg) { EDIT.focus.x += (-VIEW_T.x * f + VIEW_R.x * rg) * v; EDIT.focus.z += (-VIEW_T.y * f + VIEW_R.y * rg) * v; }
    EDIT.focus.x = Math.max(0, Math.min(MW, EDIT.focus.x)); EDIT.focus.z = Math.max(0, Math.min(MH, EDIT.focus.z)); EDIT.focus.y = heightAt(EDIT.focus.x, EDIT.focus.z);
    const now = performance.now(); if (EDIT.needBuild && (!drag?.paint || now - EDIT.lastBuild > 150)) { rebuildAll(); EDIT.needBuild = false; EDIT.lastBuild = now; }
  }

  window.ParkEditorPickers.install(THREE, setTool);
  setTool("tree"); $("eGrid").classList.add("on"); drawGrid(); drawMarkers(); setDirty(false);
  return { update, key };
}
