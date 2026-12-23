// Meshy supplies the tray, sauce, rice cake and sundae geometry and textures.
// Placement and quantity are deterministic, so a bite removes the upper pieces.
// Toothpick (m): whole length, shaft radius, pointed end, and the skewered bite's centre from the grip.
export const TOOTHPICK = { length: .075, radius: .0032, point: .012, food: .052 };
export async function loadMeshyTrays(T) {
  const loader = new T.GLTFLoader();
  if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
  const names = ['tteokbokki-tray', 'tteokbokki-piece', 'sundae-tray', 'sundae-piece'];
  const scenes = new Map(await Promise.all(names.map(async name => [name, (await loader.loadAsync(`/models/${name}.glb`)).scene])));
  function materials(scene, roughness, glow) {
    scene.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (o.material.map) o.material.map.encoding = T.LinearEncoding;
      o.material.metalness = 0; o.material.roughness = roughness; o.material.side = T.DoubleSide;
      o.material.emissive.setHex(0xffffff); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = glow;
    });
  }
  for (const [name, scene] of scenes) {
    materials(scene, name.endsWith('tray') ? .8 : name.startsWith('tteokbokki') ? .32 : .52, name.endsWith('tray') ? .1 : .18);
  }
  // A short wooden toothpick with a pointed end. The grip is the origin and the point is along +y.
  // The bite is skewered near the point, so the point just shows through the food.
  const stickMaterial = new T.MeshStandardMaterial({ color: 0xe8cc98, roughness: .7, metalness: 0, emissive: 0x3a2c18 });
  const shaft = new T.CylinderGeometry(TOOTHPICK.radius, TOOTHPICK.radius * 1.1, TOOTHPICK.length - TOOTHPICK.point, 8).translate(0, (TOOTHPICK.length - TOOTHPICK.point) / 2, 0);
  const point = new T.ConeGeometry(TOOTHPICK.radius, TOOTHPICK.point, 8).translate(0, TOOTHPICK.length - TOOTHPICK.point / 2, 0);
  const foods = new Map();
  // Bake the placed instances per material, preserving Meshy's UVs and normals.
  // This keeps a full tray from requiring one draw call per rice cake or slice.
  function batch(instances) {
    instances.updateMatrixWorld(true);
    const groups = new Map(), v = new T.Vector3();
    instances.traverse(o => {
      if (!o.isMesh) return;
      if (!groups.has(o.material)) groups.set(o.material, { p: [], n: [], uv: [], index: [] });
      const out = groups.get(o.material), geometry = o.geometry, P = geometry.attributes.position, N = geometry.attributes.normal, U = geometry.attributes.uv;
      const offset = out.p.length / 3, normal = new T.Matrix3().getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < P.count; i++) {
        out.p.push(...v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray());
        out.n.push(...v.fromBufferAttribute(N, i).applyMatrix3(normal).normalize().toArray());
        out.uv.push(U.getX(i), U.getY(i));
      }
      for (let i = 0; i < (geometry.index?.count ?? P.count); i++) out.index.push(offset + (geometry.index ? geometry.index.getX(i) : i));
    });
    instances.clear();
    for (const [material, out] of groups) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(out.p, 3));
      geometry.setAttribute('normal', new T.Float32BufferAttribute(out.n, 3));
      geometry.setAttribute('uv', new T.Float32BufferAttribute(out.uv, 2));
      geometry.setIndex(out.index); geometry.computeBoundingSphere();
      instances.add(new T.Mesh(geometry, material));
    }
    return instances;
  }
  for (const id of ['tteokbokki', 'sundae']) {
    const tray = scenes.get(`${id}-tray`), piece = scenes.get(`${id}-piece`), cache = new Map();
    const layout = [];
    if (id === 'tteokbokki') {
      for (let row = 0; row < 4; row++) for (let col = 0; col < 5; col++) {
        const i = row * 5 + col;
        layout.push({ x: (col - 2) * .053 + Math.sin(i * 2.3) * .003, z: (row - 1.5) * .047, y: .039 + (i % 3) * .0015,
          rotation: [.1 * Math.sin(i), (i % 4 - 1.5) * .42, Math.PI / 2 + .08 * Math.cos(i)] });
      }
      for (let i = 0; i < 6; i++) layout.push({ x: [-.083,-.025,.04,.093,-.05,.05][i], z: [-.025,.04,-.055,.025,-.065,.065][i], y: .067 + (i % 3) * .004,
        rotation: [.12 * Math.sin(i), (i - 2.5) * .37, Math.PI / 2 + .15 * Math.cos(i)] });
      // A second overlapping layer doubles the serving without enlarging the tray.
      const upperLayer = layout.map((slot, i) => ({
        x: slot.x + Math.sin(i * 1.9) * .004,
        z: slot.z + Math.cos(i * 2.3) * .003,
        y: slot.y + .026 + Math.sin(i * 1.3) * .002,
        rotation: [slot.rotation[0] + .08 * Math.sin(i), slot.rotation[1] + .25 * Math.cos(i), slot.rotation[2] + .08 * Math.cos(i * 1.7)],
      }));
      layout.push(...upperLayer);
    } else {
      for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
        const i = row * 4 + col;
        layout.push({ x: (col - 1.5) * .059, z: (row - 1.5) * .047, y: .05 + (i % 3) * .001,
          rotation: [.42 + .08 * Math.sin(i * 1.7), i * 1.1, .06 * Math.cos(i)] });
      }
    }
    function placed(slot) {
      const p = piece.clone(true);
      p.position.set(slot.x, slot.y, slot.z); p.rotation.fromArray(slot.rotation);
      return p;
    }
    const heights = new Map(layout.map(slot => [slot, new T.Box3().setFromObject(placed(slot)).max.y]));
    layout.sort((a, b) => heights.get(b) - heights.get(a));
    const countKey = id === 'tteokbokki' ? 'riceCount' : 'sliceCount';
    const picked = new T.Group(), stick = new T.Group(), bite = piece.clone(true);
    stick.add(new T.Mesh(shaft, stickMaterial), new T.Mesh(point, stickMaterial));
    stick.name = `${id}-toothpick`;
    // Stabbed from above as it lies in the tray: across the rice cake, through the face of the sundae slice.
    bite.name = 'toothpick-food';
    bite.position.y = TOOTHPICK.food;
    if (id === 'tteokbokki') bite.rotation.z = Math.PI / 2;
    picked.add(stick, bite);
    picked.userData = { nativeFood: true, source: 'meshy', foodHeight: TOOTHPICK.food, toothpickLength: TOOTHPICK.length, [countKey]: 1 };
    foods.set(id, {
      cache,
      picked: () => picked.clone(true),
      build(stage, sub = 0) {
        if (!Number.isInteger(stage) || stage < 0 || stage > 2) throw Error('Invalid Meshy tray stage');
        const n = Math.min(5, Math.max(0, Math.floor(sub) || 0)), key = `${stage}.${n}`, step = stage * 6 + n;
        if (!cache.has(key)) {
          const g = new T.Group(); g.add(tray.clone(true));
          const count = Math.max(1, Math.ceil(layout.length * (1 - step / 18)));
          const pieces = new T.Group(); pieces.name = `${id}-pieces`;
          for (let i = layout.length - count; i < layout.length; i++) pieces.add(placed(layout[i]));
          g.add(batch(pieces));
          g.userData = { nativeFood: true, source: 'meshy', tip: .082, stage, sub: n, step, [countKey]: count };
          cache.set(key, g);
        }
        const g = cache.get(key).clone(true); g.name = `food-${id}:${stage}${n ? '.' + n : ''}`; return g;
      },
    });
  }
  return {
    has: id => foods.has(id),
    build: (id, stage, sub) => foods.get(id).build(stage, sub),
    picked: id => foods.get(id)?.picked() ?? null,
  };
}
