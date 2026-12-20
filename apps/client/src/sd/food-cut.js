// Close the actual cut boundary of an imported food mesh. Each contour retains
// the curved bite height; its bread rim surrounds an opaque filling surface.
export function filledFoodCut(T, segments, crust, bread, filling, material, options = {}) {
  const points = new Map(), edges = new Set(), buckets = new Map();
  const epsilon = 0.00000001;
  // UV seams can duplicate a vertex with a tiny position difference. Search
  // adjacent buckets rather than splitting one boundary at a rounding edge.
  function key(p) {
    const cell = p.map((x) => Math.floor(x / epsilon));
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const candidates = buckets.get([cell[0] + x, cell[1] + y, cell[2] + z].join(",")) || [];
      for (const id of candidates) {
        const q = points.get(id).p;
        if (p.reduce((d, v, i) => d + (v - q[i]) ** 2, 0) <= epsilon ** 2) return id;
      }
    }
    const id = String(points.size), bucket = cell.join(",");
    points.set(id, { p, neighbors: new Set() });
    if (!buckets.has(bucket)) buckets.set(bucket, []);
    buckets.get(bucket).push(id);
    return id;
  }
  const edgeKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
  for (const [a, b] of segments) {
    const ka = key(a), kb = key(b);
    if (ka === kb) continue;
    points.get(ka).neighbors.add(kb);
    points.get(kb).neighbors.add(ka);
    edges.add(edgeKey(ka, kb));
  }
  // Repair small gaps already present in the generated shell, without
  // merging nearby detail along the rest of its boundary.
  const ends = new Set([...points.keys()].filter((id) => points.get(id).neighbors.size % 2));
  for (const a of ends) {
    let closest, distance = (options.seamTolerance ?? 0.0002) ** 2;
    for (const b of ends) {
      if (a === b || points.get(a).neighbors.has(b)) continue;
      const d = points.get(a).p.reduce((n, v, i) => n + (v - points.get(b).p[i]) ** 2, 0);
      if (d < distance) { closest = b; distance = d; }
    }
    if (closest !== undefined) {
      points.get(a).neighbors.add(closest); points.get(closest).neighbors.add(a);
      edges.add(edgeKey(a, closest)); ends.delete(a); ends.delete(closest);
    }
  }
  const positions = [], colors = [];
  let loops = 0, openContours = 0, openingArea = 0, beanCount = 0, maxRelief = 0;
  function triangle(a, b, c, ca, cb, cc) {
    // Consistent upward winding, including the narrow bread rim.
    if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) {
      [b, c] = [c, b]; [cb, cc] = [cc, cb];
    }
    positions.push(...a, ...b, ...c);
    for (const color of [ca, cb, cc]) colors.push(color.r, color.g, color.b);
  }
  while (edges.size) {
    const [first, second] = edges.values().next().value.split("|");
    const contour = [points.get(first).p];
    let at = first, next = second;
    while (next !== undefined) {
      edges.delete(edgeKey(at, next));
      at = next;
      if (at === first) break;
      contour.push(points.get(at).p);
      next = [...points.get(at).neighbors].find((n) => edges.has(edgeKey(at, n)));
    }
    if (at !== first || contour.length < 3) { openContours++; continue; }
    openingArea += Math.abs(contour.reduce((area, p, i) => {
      const q = contour[(i + 1) % contour.length];
      return area + p[0] * q[2] - q[0] * p[2];
    }, 0)) / 2;
    const shades = new Map();
    const random = (x, z, salt) => {
      const n = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
      return n - Math.floor(n);
    };
    function edgeDistance(p) {
      let distance = Infinity;
      for (let i = 0; i < contour.length; i++) {
        const a = contour[i], b = contour[(i + 1) % contour.length];
        const dx = b[0] - a[0], dz = b[2] - a[2], length = dx * dx + dz * dz;
        const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / length)) : 0;
        distance = Math.min(distance, Math.hypot(p[0] - a[0] - t * dx, p[2] - a[2] - t * dz));
      }
      return distance;
    }
    const beans = [];
    if (options.beans || options.seeds) {
      const spacing = options.seeds ? .012 : .014;
      const minX = Math.min(...contour.map(p => p[0])), maxX = Math.max(...contour.map(p => p[0]));
      const minZ = Math.min(...contour.map(p => p[2])), maxZ = Math.max(...contour.map(p => p[2]));
      for (let x = Math.floor(minX / spacing); x <= Math.ceil(maxX / spacing); x++)
        for (let z = Math.floor(minZ / spacing); z <= Math.ceil(maxZ / spacing); z++) {
          const center = [(x + 0.2 + random(x, z, 1) * 0.6) * spacing, 0, (z + 0.2 + random(x, z, 2) * 0.6) * spacing];
          let within = false;
          for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
            const a = contour[i], b = contour[j];
            if ((a[2] > center[2]) !== (b[2] > center[2]) && center[0] < (b[0] - a[0]) * (center[2] - a[2]) / (b[2] - a[2]) + a[0]) within = !within;
          }
          if (!within || edgeDistance(center) < crust + 0.001) continue;
          const angle = random(x, z, 3) * Math.PI;
          const variety = random(x, z, 7);
          beans.push({ x: center[0], z: center[2], rx: options.seeds ? .0018 + random(x,z,4)*.0012 : 0.0038 + random(x, z, 4) * 0.0016,
            rz: options.seeds ? .0035 + random(x,z,5)*.0025 : 0.005 + random(x, z, 5) * 0.002,
            sin: Math.sin(angle), cos: Math.cos(angle), height: options.seeds ? .001 + random(x,z,6)*.001 : 0.002 + random(x, z, 6) * 0.002,
            color: options.seeds ? new T.Color(variety < .3 ? 0x6d8831 : variety < .7 ? 0xe4ce93 : 0xc79742) : new T.Color().lerpColors(new T.Color(0x66232b), new T.Color(0x9e4a43), variety) });
        }
    }
    beanCount += beans.length;
    function surface(p) {
      const id = [p[0], p[2]].map((v) => v.toFixed(8)).join(",");
      if (shades.has(id)) return shades.get(id);
      const distance = edgeDistance(p), base = filling.clone();
      let height = 0;
      if (options.beans || options.seeds) {
        base.multiplyScalar(0.88 + 0.12 * Math.sin(p[0] * 670 + p[2] * 310) ** 2);
        for (const bean of beans) {
          const dx = p[0] - bean.x, dz = p[2] - bean.z;
          const r2 = ((dx * bean.cos + dz * bean.sin) / bean.rx) ** 2 + ((dz * bean.cos - dx * bean.sin) / bean.rz) ** 2;
          if (r2 >= 1) continue;
          const dome = 1 - r2;
          height = Math.max(height, bean.height * dome);
          base.lerp(bean.color, Math.min(1, dome * 5));
          // A darker crease distinguishes bean skin from the surrounding paste.
          if (Math.abs(dx * bean.cos + dz * bean.sin) < (options.seeds ? .0003 : .0007)) base.multiplyScalar(options.seeds ? .88 : .8);
        }
      }
      const color = bread.clone().lerp(base, Math.min(1, distance / crust));
      maxRelief = Math.max(maxRelief, height);
      const result = { color, height };
      shades.set(id, result); return result;
    }
    function fill(a, b, c, depth = 0) {
      const lengths = [[a, b], [b, c], [c, a]].map(([p, q]) => (p[0] - q[0]) ** 2 + (p[2] - q[2]) ** 2);
      const longest = lengths.indexOf(Math.max(...lengths));
      if (depth < (options.beans || options.seeds ? 9 : 6) && lengths[longest] > (options.beans || options.seeds ? 0.004 : 0.012) ** 2) {
        if (longest === 1) [a, b, c] = [b, c, a];
        else if (longest === 2) [a, b, c] = [c, a, b];
        const mid = a.map((v, i) => (v + b[i]) / 2);
        fill(a, mid, c, depth + 1); fill(mid, b, c, depth + 1);
      } else {
        const samples = [a, b, c].map(surface);
        const raised = [a, b, c].map((p, i) => [p[0], p[1] + samples[i].height, p[2]]);
        triangle(...raised, ...samples.map(s => s.color));
      }
    }
    const faces = T.ShapeUtils.triangulateShape(contour.map((p) => new T.Vector2(p[0], p[2])), []);
    for (const [a, b, c] of faces) fill(contour[a], contour[b], contour[c]);
    loops++;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new T.Mesh(geometry, material);
  mesh.name = options.name ?? (options.beans ? "red-bean-cut-surface" : "custard-cut-surface");
  mesh.userData.beanRelief = !!options.beans;
  if (options.beans) { mesh.userData.beanCount = beanCount; mesh.userData.maxRelief = maxRelief; }
  if (options.seeds) { mesh.userData.seedCount = beanCount; mesh.userData.maxRelief = maxRelief; }
  mesh.userData.contours = loops;
  mesh.userData.openContours = openContours;
  mesh.userData.openingArea = openingArea;
  return mesh;
}
