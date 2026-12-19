// 반사되는 밝은 창과 어두운 주변색. 시점이 움직이면 곡면을 따라 반사가 움직인다.
// 잔 속의 과육은 깊이를 기록하고 그 앞에 차, 유리 순서로 색을 겹친다.
function vesselMaterial(T, glass, side) {
  return new T.ShaderMaterial({
    name: glass ? "yuja-glass" : "yuja-infusion", transparent: true, depthWrite: false, side,
    uniforms: { glass: { value: glass }, rear: { value: side === T.BackSide } },
    vertexShader: `
      varying vec3 n, eye;
      varying float up, radius, cupY;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        n = normalMatrix * normal;
        up = normal.y;
        radius = length(position.xz);
        cupY = position.y;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      uniform bool glass, rear;
      varying vec3 n, eye;
      varying float up, radius, cupY;
      void main() {
        vec3 N = normalize(n), V = normalize(eye);
        float edge = pow(1. - abs(dot(N,V)), 2.4);
        vec3 R = reflect(-V,N);
        float strip = exp(-45. * pow(R.x + .63, 2.) - 3. * pow(R.y - .38, 2.));
        float glint = exp(-95. * pow(R.x - .49, 2.) - 6. * pow(R.y - .56, 2.));
        float shine = clamp(strip + glint, 0., 1.);
        if (glass) {
          float window = exp(-140.*pow(N.x+.69,2.) - 1.8*pow(N.y-.22,2.));
          float band = max(pow(shine, 2.), window);
          vec3 tint = mix(vec3(.50,.26,.095), vec3(1.,.99,.91), band);
          float lip = smoothstep(.180, .184, cupY);
          gl_FragColor = vec4(tint, min(.72, .018 + .68 * edge + .18 * band + .52 * lip));
        } else {
          float facing = abs(dot(N,V));
          float top = smoothstep(.65, .96, up);
          float thickness = smoothstep(.02, .82, facing);
          vec3 amber = mix(vec3(1.,.74,.055), vec3(.96,.47,.006), thickness);
          vec3 surface = mix(vec3(1.,.81,.16), vec3(1.,.58,.018), smoothstep(.04,.10,radius));
          vec3 tint = mix(amber, surface, top);
          // 둥근 바닥과 수면 가장자리에 모이는 황금빛. 차가 적어져도 수면을 읽을 수 있다.
          float heel = exp(-1700.*pow(cupY+.021, 2.));
          float lightArc = heel * smoothstep(.18,.72,N.y * -1.) * (.75+.25*R.x);
          float meniscus = smoothstep(.18,.65,up) * (1.-smoothstep(.65,.98,up));
          tint = mix(tint, vec3(1.,.89,.21), max(lightArc*.88,meniscus*.86));
          float density = rear ? .24 + .40*thickness : .27 + .16*edge + .17*top;
          gl_FragColor = vec4(tint, min(.98, density + .31*lightArc + .27*meniscus));
        }
      }
    `,
  });
}

// 반달 모양 유자청 한 조각. 바깥 노란 껍질, 흰 속껍질, 반투명해 보이는 과육의 결.
function citronPiece(T, variant) {
  const positions = [], colors = [], indices = [];
  const along = 52;
  const rind = new T.Color(0xef8a09), pith = new T.Color(0xffe597), pulp = new T.Color(0xffbc38);
  // (바깥 껍질 → 속살 거리 비율, 단면 깊이). 잘린 양끝과 단면에도 두께가 있다.
  const section = [[0,0], [.025,.85], [.10,1], [.18,.95], [.26,.89], [.55,.86],
    [.84,.71], [1,.28], [1,-.28], [.84,-.71], [.55,-.86], [.26,-.89],
    [.18,-.95], [.10,-1], [.025,-.85]];
  const count = section.length;
  for (let i = 0; i <= along; i++) {
    const t = i / along, a = (t - .5) * [2.85, 3.25, 2.45][variant];
    const belly = Math.sin(Math.PI*t);
    const radius = .052 + .003*Math.sin(2*a + variant);
    const width = variant === 1 ? .005 + .018*belly : .005 + .012*belly;
    const twist = [.4, .12, 1.15][variant] * Math.sin(1.8*a + variant);
    const depth = variant === 0 ? .0085 : .006;
    for (let j = 0; j < count; j++) {
      const [u, v] = section[j];
      const scallop = .0008*Math.sin(8*a + variant) + .0005*Math.cos(16*a);
      const cross = (.40-u)*width;
      const r = radius + cross*Math.cos(twist) - v*depth*Math.sin(twist) + scallop;
      const z = cross*Math.sin(twist) + v*depth*Math.cos(twist);
      positions.push(Math.sin(a)*r, radius*.55 - Math.cos(a)*r + .004*Math.sin(3*a+variant),
        z + .013*Math.sin(2*a + variant));
      const membrane = Math.pow(.5 + .5*Math.cos(2*Math.PI*(7*t + .14*u)), 16);
      const c = u < .10 ? rind.clone() : u < .26 ? pith.clone() : pulp.clone().lerp(pith,.36*membrane);
      c.multiplyScalar(.91 + .09*Math.sin(i*7.13+j*3.93+variant));
      colors.push(c.r,c.g,c.b);
      if (i < along) {
        const v0 = i*count+j, v1 = i*count+(j+1)%count;
        indices.push(v0,v0+count,v1, v1,v0+count,v1+count);
      }
    }
  }
  for (let j = 1; j < count-1; j++) {
    const end = along*count;
    indices.push(0,j,j+1, end,end+j+1,end+j);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Meshy 유리잔의 안쪽 단면을 따라 차를 채우고, 마실 때마다 수면을 낮춘다. */
export function prepareDrink(T, scene, def, steps) {
  scene.updateMatrixWorld(true);
  let source = null;
  scene.traverse((o) => { if (o.isMesh && !source) source = o; });
  if (!source) throw Error("유리잔 메시가 없음");
  const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  const box = geometry.boundingBox, minY = box.min.y, scale = def.cupHeight / (box.max.y - minY);
  // 원본은 y 위, 손잡이 +x, 잔의 중심은 x = -0.12. 양손 사이에 잔 몸통을 놓는다.
  const height = (y) => (y - minY) * scale - def.grip;
  geometry.translate(0.12, -minY, 0).scale(scale, scale, scale).translate(0, -def.grip, 0);
  const glass = vesselMaterial(T, true, T.FrontSide);
  const infusionBack = vesselMaterial(T, false, T.BackSide);
  const infusionFront = vesselMaterial(T, false, T.FrontSide);
  const peel = new T.MeshStandardMaterial({
    vertexColors: true, side: T.DoubleSide, roughness: 0.36,
    emissive: 0xec9918, emissiveIntensity: 0.12,
  });
  // GLB 단면의 y와 내벽 반지름(원본 단위). 내벽과 겹치지 않도록 여유를 둔다.
  const profile = [
    [-0.33, 0.18], [-0.30, 0.245], [-0.25, 0.287], [-0.20, 0.309],
    [-0.10, 0.322], [0, 0.315], [0.10, 0.300], [0.20, 0.285], [0.28, 0.274],
  ];
  const pieces = [0,1,2].map((i) => citronPiece(T, i));
  // x, z, 수면까지의 높이 비율, 회전(y,z), 크기, 몇 번째 모금까지 남는지.
  const fruit = [
    [ .003, .008, .12,  .4, -.25, .83, 18],
    [-.010, .046, .30,  .1,  .25, 1.15, 14],
    [ .045, .013, .43, -1.1, .58,  .88, 12],
    [-.045, .012, .56,  .9,-.66,  .94, 10],
    [ .002,-.043, .38, 2.9,  .36, 1.02, 11],
    [-.025,-.030, .74, 2.1, -.48, .92,  8],
    [ .022, .027, .69, -.6,  .72, .95,  9],
    [ .036,-.030, .87,-1.2, -.32, .81,  6],
    [-.026,-.003, .96,  .92,  .26, 1.04, 17],
    [ .016, .039, .49,  .35, -.62, .85, 15],
    [-.032, .030, .65, -.55,  .42, .80, 13],
    [ .027,-.024, .26, 2.35, -.34, .79, 16],
    [-.029,-.026, .47, 2.80,  .67, .87, 12],
    [ .006, .012, .59, 1.45, -.45, .78, 11],
    [ .013,-.035, .82, 2.65,  .35, .76,  9],
  ];
  const tip = def.cupHeight - def.grip;
  return {
    cache: new Map(),
    build(k) {
      const group = new T.Group();
      const cup = new T.Mesh(geometry, glass);
      cup.name = "yuja-cup";
      cup.renderOrder = 3; // 내용물과 뒤쪽 불투명 물체 위로 유리가 비친다.
      group.add(cup);
      const remaining = 1 - k / (steps - 1);
      const bottom = profile[0][0], top = profile[profile.length - 1][0];
      const level = Math.min(top, bottom + (top - bottom) * (.065 + .935 * remaining));
      const points = [new T.Vector2(0, height(profile[0][0]))];
      for (let i = 0; i < profile.length - 1; i++) {
        const [y, r] = profile[i], [nextY, nextR] = profile[i + 1];
        points.push(new T.Vector2(r * scale, height(y)));
        if (level <= nextY) {
          const radius = r + (nextR - r) * (level - y) / (nextY - y);
          const rTop = radius * scale, yTop = height(level);
          points.push(new T.Vector2(rTop, yTop), new T.Vector2(rTop-.001, yTop+.0005),
            new T.Vector2(rTop-.003, yTop-.0012), new T.Vector2(0, yTop-.0012));
          break;
        }
      }
      const volume = new T.LatheGeometry(points, 48);
      const back = new T.Mesh(volume, infusionBack);
      const front = new T.Mesh(volume, infusionFront);
      front.name = "yuja-liquid";
      back.renderOrder = 1;
      front.renderOrder = 2;
      group.add(back, front);
      const depth = height(level) - height(bottom);
      fruit.forEach(([x,z,layer,yaw,roll,size,last], i) => {
        if (k >= last) return;
        const piece = new T.Mesh(pieces[i % pieces.length], peel);
        const spread = .55 + .45 * remaining;
        const shrink = Math.min(1, (last - k) / 4);
        piece.scale.setScalar(size * (.50 + .50 * shrink) * (.83 + .17 * remaining));
        piece.rotation.order = "YXZ";
        piece.rotation.set(-Math.PI/2 + Math.min(1, depth/.10) * (layer > .8 ? .47 : 1.36), yaw, roll);
        piece.position.set(x*spread, height(bottom) + .004 + layer*(depth-.009), z*spread);
        group.add(piece);
      });
      group.userData = { nativeFood: true, step: k, tip, liquidLevel: height(level) };
      return group;
    },
  };
}

