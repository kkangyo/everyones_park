// Mesh-built winter shops. +Z is the service front; no camera-facing shop images.
(function () {
  function createLibrary(T) {
    const materials = new Map(), geometries = new Map();
    const C = { wood: 0xa96f3d, dark: 0x60452e, trim: 0xc89859, cream: 0xefe2c8,
      snow: 0xeaf1f7, mint: 0x8caa9a, olive: 0x81876a, red: 0xb75e48,
      metal: 0x7f898b, brass: 0xb59051, tire: 0x363d40, glass: 0x79999f, gold: 0xe7ad50 };
    function mat(color, kind = "paint") {
      const key = `${color}:${kind}`;
      if (!materials.has(key)) {
        const m = new T.MeshStandardMaterial({ color, roughness: kind === "metal" ? 0.4 : 0.88,
          metalness: kind === "metal" ? 0.55 : 0 });
        if (kind === "lamp") { m.emissive.setHex(color); m.emissiveIntensity = 0.7; }
        if (kind === "vinyl") { m.transparent = true; m.opacity = 0.32; m.depthWrite = false; m.side = T.DoubleSide; }
        materials.set(key, m);
      }
      return materials.get(key);
    }
    function geo(key, build) { if (!geometries.has(key)) geometries.set(key, build()); return geometries.get(key); }
    function mesh(parent, geometry, color, x, y, z, kind) {
      const m = new T.Mesh(geometry, typeof color === "number" ? mat(color, kind) : color);
      m.position.set(x, y, z); m.castShadow = kind !== "vinyl"; m.receiveShadow = true; parent.add(m); return m;
    }
    function box(p, w, h, d, color, x, y, z, kind) {
      return mesh(p, geo(`b:${w}:${h}:${d}`, () => new T.BoxGeometry(w, h, d)), color, x, y, z, kind);
    }
    function ball(p, x, y, z, sx, sy, sz, color, kind) {
      const m = mesh(p, geo("sphere", () => new T.SphereGeometry(1, 12, 8)), color, x, y, z, kind);
      m.scale.set(sx, sy, sz); return m;
    }
    function cylinder(p, r, h, color, x, y, z, kind) {
      return mesh(p, geo(`c:${r}:${h}`, () => new T.CylinderGeometry(r, r, h, 12)), color, x, y, z, kind);
    }
    function beam(p, a, b, width, color) {
      const from = new T.Vector3(...a), to = new T.Vector3(...b), delta = to.clone().sub(from);
      const m = box(p, width, delta.length(), width, color, ...from.add(to).multiplyScalar(0.5).toArray());
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()); return m;
    }
    function plankWall(p, width, height, z, color, y = 0.65) {
      const n = Math.ceil(width / 0.24);
      for (let i = 0; i < n; i++) box(p, width / n - 0.012, height, 0.075, i % 3 === 0 ? C.trim : color, -width / 2 + (i + 0.5) * width / n, y, z);
    }
    function cabinet(p, width, y = 0.58, z = 0.83, color = C.olive) {
      box(p, width, 0.88, 0.18, C.dark, 0, y, z);
      const n = Math.max(2, Math.round(width / 0.65));
      for (let i = 0; i < n; i++) {
        const x = -width / 2 + (i + 0.5) * width / n;
        box(p, width / n - 0.05, 0.74, 0.07, color, x, y, z + 0.12);
        box(p, width / n - 0.13, 0.57, 0.035, C.trim, x, y, z + 0.165);
        ball(p, x + width / n * 0.28, y, z + 0.21, 0.025, 0.025, 0.025, C.brass, "metal");
      }
      box(p, width + 0.18, 0.12, 0.63, C.wood, 0, 1.08, z - 0.08);
    }
    function windowFrame(p, x, y, z, side = false) {
      const g = new T.Group(); g.position.set(x, y, z); if (side) g.rotation.y = Math.PI / 2; p.add(g);
      box(g, 0.57, 0.63, 0.06, C.dark, 0, 0, 0);
      box(g, 0.46, 0.51, 0.065, 0xd8ac65, 0, 0, 0.02, "lamp");
      box(g, 0.035, 0.55, 0.08, C.wood, 0, 0, 0.06);
      box(g, 0.5, 0.035, 0.08, C.wood, 0, 0, 0.06);
      box(g, 0.67, 0.07, 0.2, C.wood, 0, -0.35, 0.01);
      box(g, 0.69, 0.05, 0.22, C.snow, 0, 0.36, 0.01);
    }
    function rearDoor(p, x = 0, y = 1.05, z = -0.87) {
      box(p, 0.68, 1.69, 0.07, C.dark, x, y, z);
      box(p, 0.56, 1.54, 0.08, C.wood, x, y, z - 0.045);
      box(p, 0.38, 0.41, 0.04, C.glass, x, y + 0.43, z - 0.1);
      ball(p, x - 0.17, y - 0.08, z - 0.13, 0.035, 0.035, 0.025, C.brass, "metal");
      box(p, 0.76, 0.13, 0.2, C.dark, x, 0.12, z - 0.07);
    }
    function lantern(p, x, y, z) {
      cylinder(p, 0.02, 0.18, C.dark, x, y + 0.22, z);
      cylinder(p, 0.115, 0.27, 0xffd58b, x, y, z, "lamp");
      for (const dy of [-0.16, 0.16]) cylinder(p, 0.15, 0.055, C.dark, x, y + dy, z);
      for (const dx of [-0.11, 0.11]) box(p, 0.02, 0.3, 0.02, C.brass, x + dx, y, z);
    }
    function awning(p, width, y, color, start = 0.62) {
      const n = 10;
      for (let i = 0; i < n; i++) {
        const x = -width / 2 + (i + 0.5) * width / n, c = i % 2 ? C.cream : color;
        const m = box(p, width / n, 0.045, 0.56, c, x, y, start + 0.23); m.rotation.x = 0.22;
        box(p, width / n - 0.006, 0.13, 0.045, c, x, y - 0.13, start + 0.5);
      }
      beam(p, [-width / 2, y - 0.4, start], [-width / 2, y - 0.1, start + 0.48], 0.035, C.brass);
      beam(p, [width / 2, y - 0.4, start], [width / 2, y - 0.1, start + 0.48], 0.035, C.brass);
    }
    function pitchedRoof(p, width, depth, y, rise, color, tent = false) {
      const span = depth / 2, len = Math.hypot(span, rise), angle = Math.atan2(rise, span);
      for (const s of [-1, 1]) {
        const roof = box(p, width, tent ? 0.055 : 0.1, len, color, 0, y + rise / 2, s * span / 2);
        roof.rotation.x = s * angle;
        // Thin snow follows the actual pitched surface; eaves stay readable.
        const cap = box(p, width + 0.02, 0.045, len * 0.97, C.snow, 0, y + rise / 2 + 0.07, s * span / 2);
        cap.rotation.x = s * angle;
        if (tent) {
          // Leave brick canvas exposed beneath a narrow snow ridge and eaves.
          cap.scale.z = 0.11; cap.position.z = s * span * 0.94;
          cap.position.y = y + rise * 0.07 + 0.055;
        } else {
          for (let i = 0; i < 12; i++) {
            const strip = box(p, 0.022, 0.018, len, C.trim, -width / 2 + (i + 0.5) * width / 12, y + rise / 2 + 0.057, s * span / 2);
            strip.rotation.x = s * angle;
          }
        }
        box(p, width + 0.04, 0.1, 0.1, C.dark, 0, y, s * span);
      }
      box(p, width + 0.07, 0.12, 0.13, C.wood, 0, y + rise, 0);
      box(p, width + 0.09, 0.065, 0.16, C.snow, 0, y + rise + 0.08, 0);
      if (!tent) for (const s of [-1, 1]) {
        beam(p, [s * width / 2, y, -span], [s * width / 2, y + rise, 0], 0.12, C.wood);
        beam(p, [s * width / 2, y + rise, 0], [s * width / 2, y, span], 0.12, C.wood);
      }
    }
    function fish(p, x, y, z, size, color = C.gold) {
      const g = new T.Group(); g.position.set(x, y, z); g.scale.setScalar(size); p.add(g);
      ball(g, 0, 0, 0, 0.32, 0.21, 0.07, color);
      const s = new T.Shape(); s.moveTo(0.22, 0); s.lineTo(0.46, 0.19); s.lineTo(0.43, -0.19); s.closePath();
      mesh(g, geo("fish-tail", () => new T.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false })), color, 0, 0, -0.05);
      for (const side of [-1, 1]) {
        ball(g, -0.18, 0.045, side * 0.071, 0.025, 0.025, 0.012, C.dark);
        for (let j = 0; j < 3; j++) {
          const line = box(g, 0.018, 0.23 - j * 0.03, 0.013, C.wood, -0.015 + j * 0.08, 0, side * 0.073);
          line.rotation.z = -0.2;
        }
      }
      return g;
    }
    function sign(p, id, width, y, color, name) {
      box(p, width, 0.36, 0.13, C.dark, 0, y, 0.03);
      // Labels are mounted on a solid sign, visible from front and rear.
      const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext("2d"), texture = new T.CanvasTexture(canvas);
      const paint = () => { ctx.fillStyle = "#efe2c8"; ctx.fillRect(0, 0, 512, 128); ctx.fillStyle = "#60452e";
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 52px sans-serif"; ctx.fillText(name, 256, 68, 470); texture.needsUpdate = true; };
      paint(); // System Korean font also works before the game's web font loads.
      const label = new T.MeshBasicMaterial({ map: texture });
      for (const s of [-1, 1]) {
        const m = mesh(p, geo(`label:${width}`, () => new T.PlaneGeometry(width - 0.08, 0.28)), label, 0, y, 0.03 + s * 0.071);
        if (s < 0) m.rotation.y = Math.PI; m.castShadow = false;
      }
      for (const x of [-width * 0.3, width * 0.3]) box(p, 0.055, 0.22, 0.055, color, x, y - 0.25, 0.03);
    }
    function cups(p, x, y, z) {
      for (let i = 0; i < 3; i++) cylinder(p, 0.045 + i * 0.003, 0.075, C.cream, x, y + i * 0.05, z);
    }
    function pan(p, x, z, food, skewers = false) {
      box(p, 0.76, 0.12, 0.43, C.metal, x, 1.19, z, "metal");
      box(p, 0.66, 0.012, 0.33, food, x, 1.256, z);
      for (let i = 0; i < 5; i++) {
        const sx = x - 0.24 + i * 0.12;
        if (skewers) {
          beam(p, [sx, 1.27, z - 0.04], [sx, 1.72, z - 0.17], 0.018, C.trim);
          for (let j = 0; j < 3; j++) ball(p, sx, 1.3 + j * 0.055, z - j * 0.016, 0.048, 0.03, 0.04, C.gold);
        } else for (let j = 0; j < 2; j++) {
          const rice = box(p, 0.085, 0.04, 0.045, 0xe39048, sx, 1.28, z - 0.09 + j * 0.16); rice.rotation.y = i * 0.7;
        }
      }
    }
    function griddle(p, id) {
      box(p, 0.95, 0.085, 0.43, C.tire, -0.43, 1.17, 0.71);
      if (id === "bungeoppang") {
        const lid = box(p, 0.95, 0.07, 0.43, C.metal, -0.43, 1.4, 0.47); lid.rotation.x = 1.12;
        for (let i = 0; i < 2; i++) {
          const pastry = fish(p, -0.68 + i * 0.42, 1.24, 0.73, 0.48); pastry.rotation.x = -Math.PI / 2;
          const display = fish(p, 0.42 + i * 0.27, 1.24, 0.74, 0.34); display.rotation.x = -Math.PI / 2;
        }
        box(p, 0.67, 0.055, 0.4, C.wood, 0.6, 1.17, 0.73);
      } else for (let i = 0; i < 4; i++) {
        if (id === "hotteok") cylinder(p, 0.105, 0.05, C.gold, -0.76 + i * 0.23, 1.24, 0.72);
        else { ball(p, -0.76 + i * 0.23, 1.25, 0.72, 0.09, 0.055, 0.13, C.gold); ball(p, -0.76 + i * 0.23, 1.29, 0.72, 0.048, 0.02, 0.06, C.cream); }
      }
      box(p, 0.13, 0.25, 0.12, C.cream, 1.02, 1.29, 0.64);
    }
    function kiosk(p, id, name) {
      box(p, 2.65, 0.15, 1.72, C.dark, 0, 0.12, 0);
      box(p, 2.55, 1.92, 0.12, C.cream, 0, 1.08, -0.78);
      for (const s of [-1, 1]) {
        box(p, 0.1, 1.94, 1.56, C.cream, s * 1.23, 1.08, 0);
        for (const z of [-0.79, 0.74]) box(p, 0.13, 2.06, 0.13, C.wood, s * 1.25, 1.1, z);
        box(p, 0.13, 0.12, 1.65, C.wood, s * 1.25, 0.24, 0);
        box(p, 0.13, 0.12, 1.65, C.wood, s * 1.25, 2.02, 0);
      }
      rearDoor(p, 0, 1.02, -0.86); windowFrame(p, 1.3, 1.35, -0.16, true);
      box(p, 2.4, 0.07, 0.32, C.wood, 0, 1.34, -0.57);
      for (let i = 0; i < 4; i++) box(p, 0.17, 0.14, 0.16, i % 2 ? C.cream : C.gold, -0.7 + i * 0.43, 1.45, -0.58);
      cabinet(p, 2.42); griddle(p, id);
      pitchedRoof(p, 2.85, 1.95, 2.08, 0.48, 0xb68c51);
      awning(p, 2.7, 2.03, id === "bungeoppang" ? C.gold : id === "hotteok" ? C.olive : C.red);
      lantern(p, -1, 1.72, 0.68);
      if (id === "bungeoppang") fish(p, 0, 2.91, 0.07, 1.18);
      else sign(p, id, 1.45, 2.91, C.wood, name);
      p.userData.shopStyle = "kiosk";
    }
    function tent(p, id, name) {
      box(p, 2.6, 0.13, 1.7, C.dark, 0, 0.1, 0);
      plankWall(p, 2.5, 0.85, -0.8, C.red, 0.59);
      box(p, 2.5, 0.99, 0.05, C.red, 0, 1.49, -0.8);
      // Rear opening and vinyl sidewalls have real depth and metal supports.
      rearDoor(p, 0, 0.97, -0.85);
      for (const s of [-1, 1]) {
        box(p, 0.055, 0.84, 1.59, C.red, s * 1.24, 0.58, 0);
        box(p, 0.025, 0.94, 1.5, 0xe6d5b4, s * 1.24, 1.47, 0, "vinyl");
        for (const z of [-0.78, 0.77]) {
          cylinder(p, 0.035, 2.05, C.dark, s * 1.25, 1.1, z);
          for (const y of [0.9, 1.85]) cylinder(p, 0.052, 0.065, C.brass, s * 1.25, y, z, "metal");
        }
        box(p, 0.055, 0.055, 1.6, C.dark, s * 1.25, 1.98, 0);
      }
      cabinet(p, 2.46, 0.58, 0.81, C.cream);
      if (id === "eomuk") { pan(p, -0.52, 0.69, 0xa87a3b, true); pan(p, 0.43, 0.69, 0x9b6d35, true); }
      else if (id === "bunsik") { pan(p, -0.54, 0.69, 0xb8432d); pan(p, 0.4, 0.69, 0x5c4037); }
      else {
        pan(p, -0.48, 0.69, C.tire);
        for (let i = 0; i < 4; i++) {
          const x = -0.74 + i * 0.17; beam(p, [x, 1.29, 0.44], [x, 1.29, 0.99], 0.018, C.trim);
          for (let j = 0; j < 3; j++) box(p, 0.11, 0.07, 0.08, 0xba713f, x, 1.3, 0.52 + j * 0.12);
        }
      }
      cups(p, 1, 1.2, 0.65);
      cylinder(p, 0.2, 0.28, C.metal, 0.65, 1.37, -0.48, "metal");
      cylinder(p, 0.22, 0.035, C.metal, 0.65, 1.53, -0.48, "metal");
      pitchedRoof(p, 2.85, 2.02, 2.07, 0.5, C.red, true);
      box(p, 2.83, 0.16, 0.045, C.red, 0, 1.98, 1.02);
      for (const x of [-0.9, 0, 0.9]) lantern(p, x, 1.81, 0.5);
      sign(p, id, 1.65, 2.86, C.dark, name);
      p.userData.shopStyle = "pojangmacha";
    }
    function truck(p, id, name) {
      const paint = id === "drink" ? C.mint : C.olive;
      box(p, 2.65, 0.12, 1.48, C.dark, 0, 0.4, 0);
      box(p, 2.65, 0.62, 1.5, paint, 0, 0.81, 0);
      box(p, 2.62, 1.1, 0.12, C.cream, 0, 1.64, -0.7);
      // Cab on the left; service opening on +Z, rear doors on +X.
      box(p, 0.76, 1.12, 1.47, C.cream, -0.92, 1.64, 0);
      box(p, 0.045, 0.53, 1.13, C.glass, -1.315, 1.68, 0);
      for (const s of [-1, 1]) {
        box(p, 0.56, 0.49, 0.035, C.glass, -0.92, 1.7, s * 0.749);
        box(p, 0.68, 0.035, 0.04, C.brass, -0.92, 1.4, s * 0.77);
        box(p, 0.12, 0.025, 0.025, C.dark, -0.73, 1.15, s * 0.77);
        for (const x of [-0.89, 0.91]) {
          const tire = cylinder(p, 0.29, 0.17, C.tire, x, 0.31, s * 0.74); tire.rotation.x = Math.PI / 2;
          const hub = cylinder(p, 0.145, 0.18, C.brass, x, 0.31, s * 0.77, "metal"); hub.rotation.x = Math.PI / 2;
        }
        ball(p, -1.355, 0.92, s * 0.5, 0.035, 0.1, 0.1, 0xffd58b, "lamp");
        box(p, 0.07, 0.13, 0.13, C.red, 1.35, 0.73, s * 0.56);
      }
      box(p, 0.08, 0.15, 1.62, C.brass, -1.36, 0.57, 0, "metal");
      box(p, 0.08, 0.12, 1.6, C.brass, 1.36, 0.57, 0, "metal");
      for (let j = 0; j < 3; j++) box(p, 0.026, 0.025, 0.56, C.dark, -1.373, 0.98 + j * 0.07, 0);
      for (const z of [-0.34, 0.34]) {
        box(p, 0.08, 1.12, 0.64, C.cream, 1.29, 1.63, z);
        box(p, 0.025, 0.07, 0.05, C.brass, 1.345, 1.4, z > 0 ? 0.1 : -0.1);
      }
      box(p, 0.1, 1.09, 0.1, paint, 1.26, 1.62, 0.7);
      box(p, 1.78, 0.1, 0.48, C.wood, 0.43, 1.11, 0.79);
      box(p, 1.69, 0.07, 0.28, C.wood, 0.4, 1.37, -0.49);
      box(p, 2.83, 0.15, 1.64, C.cream, 0, 2.21, 0);
      box(p, 2.78, 0.075, 1.59, C.snow, 0, 2.32, 0);
      const canopy = new T.Group(); canopy.position.x = 0.41; p.add(canopy); awning(canopy, 1.83, 2.03, paint);
      lantern(p, 0.62, 1.8, 0.3);
      if (id === "drink") {
        cylinder(p, 0.15, 0.41, C.metal, 0.02, 1.37, 0.66, "metal");
        cylinder(p, 0.17, 0.035, C.brass, 0.02, 1.59, 0.66, "metal");
        box(p, 0.05, 0.09, 0.09, C.dark, 0.02, 1.25, 0.86); cups(p, 0.42, 1.2, 0.72);
      } else {
        cylinder(p, 0.24, 0.44, C.tire, 0.02, 1.39, 0.57);
        cylinder(p, 0.26, 0.04, C.metal, 0.02, 1.63, 0.57, "metal");
      }
      box(p, 0.49, 0.07, 0.35, C.wood, 0.94, 1.19, 0.71);
      for (let i = 0; i < 3; i++) ball(p, 0.8 + i * 0.12, 1.27, 0.71, 0.075, 0.06, 0.13, 0x96634d);
      sign(p, id, 1.6, 2.64, C.brass, name);
      p.userData.shopStyle = "food-truck";
    }
    // Bake static pieces into one mesh per material. Eight detailed shops remain
    // inexpensive on mobile, and all merged surfaces still support ray picking.
    function bake(root) {
      root.updateMatrixWorld(true);
      const buckets = new Map();
      root.traverse((o) => { if (!o.isMesh) return; const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.applyMatrix4(o.matrixWorld); if (!buckets.has(o.material)) buckets.set(o.material, []); buckets.get(o.material).push(g); });
      root.clear();
      for (const [material, parts] of buckets) {
        const g = new T.BufferGeometry();
        for (const key of ["position", "normal", "uv"]) {
          const first = parts[0].getAttribute(key); if (!first) continue;
          const data = new Float32Array(parts.reduce((n, p) => n + p.getAttribute(key).array.length, 0));
          let offset = 0; for (const p of parts) { data.set(p.getAttribute(key).array, offset); offset += p.getAttribute(key).array.length; }
          g.setAttribute(key, new T.BufferAttribute(data, first.itemSize));
        }
        const m = mesh(root, g, material, 0, 0, 0); m.castShadow = !material.transparent; g.computeBoundingSphere(); parts.forEach((p) => p.dispose());
      }
    }
    return { create(id, name) {
      const root = new T.Group(); root.name = `winter-shop-${id}`;
      if (["bungeoppang", "hotteok", "gyeranppang"].includes(id)) kiosk(root, id, name);
      else if (["eomuk", "bunsik", "kkochi"].includes(id)) tent(root, id, name);
      else truck(root, id, name);
      bake(root); return root;
    }, dispose() { geometries.forEach((g) => g.dispose()); geometries.clear(); } };
  }
  window.ParkShops = { createLibrary };
})();
