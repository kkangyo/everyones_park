// 가루 위치를 고정해 마시는 단계가 바뀌어도 무늬가 유지된다.
function sprinkleCocoa(context, count, seed, grainSize = 1) {
  const width = context.canvas.width, height = context.canvas.height;
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const x = random() * width, y = random() * height;
    const cluster = 0.5 + 0.5 * Math.sin(x * .075 + Math.sin(y * .06) * 2);
    const radius = (.35 + random() * 1.4) * width / 128 * grainSize;
    context.fillStyle = `rgba(61,25,10,${.45 + random() * .45})`;
    context.beginPath();
    context.ellipse(x, y, radius, radius * (.45 + random() * .45), random() * Math.PI, 0, Math.PI * 2);
    if (random() < .35 + .6 * cluster) context.fill();
  }
}

// Meshy 도자기 잔에 초콜릿과 마시멜로를 따로 넣어 마신 양을 표현한다.
export function prepareHotChocolate(T, scene, def, steps) {
  scene.updateMatrixWorld(true);
  let source = null;
  scene.traverse((object) => { if (object.isMesh && !source) source = object; });
  if (!source) throw Error("핫초코 컵 메시가 없음");
  const cupGeometry = source.geometry.clone().applyMatrix4(source.matrixWorld);
  cupGeometry.computeBoundingBox();
  const box = cupGeometry.boundingBox, minY = box.min.y;
  const scale = def.cupHeight / (box.max.y - minY);
  const height = (y) => (y - minY) * scale - def.grip;
  cupGeometry.translate(def.centerX * -1, -minY, 0).scale(scale, scale, scale).translate(0, -def.grip, 0);
  cupGeometry.computeVertexNormals();
  const cupPositions = cupGeometry.attributes.position, cupNormals = cupGeometry.attributes.normal;
  const cupColors = [];
  for (let i = 0; i < cupPositions.count; i++) {
    const x = cupPositions.getX(i), z = cupPositions.getZ(i), y = cupPositions.getY(i);
    const r = Math.hypot(x,z), inward = (cupNormals.getX(i)*x+cupNormals.getZ(i)*z)/Math.max(r,.001);
    const angle = Math.atan2(z,x);
    const low = 1-T.MathUtils.smoothstep(y, .035, .12);
    const streak = Math.exp(-Math.pow((y-.045-.008*Math.sin(3*angle))/.0035,2.)) +
      .7*Math.exp(-Math.pow((y-.085-.010*Math.sin(2*angle+.7))/.004,2.));
    const stain = inward < -.35 ? Math.min(.50, low*.18+streak*.28) : 0;
    const rimTint = T.MathUtils.smoothstep(y, def.cupHeight-def.grip-.006, def.cupHeight-def.grip-.001);
    const color = new T.Color(0xffffff).lerp(new T.Color(0x763a1b),Math.max(stain,.35*rimTint));
    cupColors.push(color.r,color.g,color.b);
  }
  cupGeometry.setAttribute("color",new T.Float32BufferAttribute(cupColors,3));
  const cupMaterial = new T.MeshPhysicalMaterial({
    vertexColors: true, color: 0xa98c6b, roughness: 0.40, clearcoat: 0.35, clearcoatRoughness: 0.28,
    emissive: 0x9f6d3d, emissiveIntensity: 0.04,
  });
  cupMaterial.name = "hot-choco-ceramic";

  const cocoaCanvas = document.createElement("canvas");
  cocoaCanvas.width = cocoaCanvas.height = 256;
  const context = cocoaCanvas.getContext("2d");
  const brown = context.createRadialGradient(105, 93, 4, 128, 128, 154);
  brown.addColorStop(0, "#8a5031");
  brown.addColorStop(0.45, "#67351f");
  brown.addColorStop(1, "#3c1b0f");
  context.fillStyle = brown;
  context.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) {
    context.beginPath();
    context.ellipse(128, 128, 48+i*20, 43+i*20, .3, .2+i*.8, 4.8+i*.5);
    context.strokeStyle = "rgba(213,153,102,.24)";
    context.lineWidth = 2+i%2;
    context.stroke();
  }
  sprinkleCocoa(context, 2400, 7241, 1.15);
  const cocoaMap = new T.CanvasTexture(cocoaCanvas);
  const cocoaMaterial = new T.MeshLambertMaterial({
    color: 0xffffff, map: cocoaMap,
    emissive: 0x451b0a, emissiveIntensity: 0.13,
  });
  cocoaMaterial.name = "hot-choco-liquid";

  const marshmallowGeometry = new T.BoxGeometry(1, 1, 1, 8, 8, 8);
  const positions = marshmallowGeometry.attributes.position, v = new T.Vector3(), center = new T.Vector3();
  for (let i = 0; i < positions.count; i++) {
    v.fromBufferAttribute(positions, i);
    center.copy(v).clampScalar(-0.32, 0.32);
    v.sub(center).normalize().multiplyScalar(0.18).add(center);
    positions.setXYZ(i, v.x, v.y, v.z);
  }
  marshmallowGeometry.computeVertexNormals();
  const marshmallowCanvas = document.createElement("canvas");
  marshmallowCanvas.width = marshmallowCanvas.height = 128;
  const dust = marshmallowCanvas.getContext("2d");
  dust.fillStyle = "#fff0d8";
  dust.fillRect(0, 0, 128, 128);
  for (const [x, y] of [[38, 45], [88, 79]]) {
    const powder = dust.createRadialGradient(x, y, 4, x, y, 31);
    powder.addColorStop(0, "rgba(85,37,14,.42)");
    powder.addColorStop(1, "rgba(85,37,14,0)");
    dust.fillStyle = powder;
    dust.fillRect(0, 0, 128, 128);
  }
  sprinkleCocoa(dust, 540, 3917, 1.6);
  const marshmallowMaterial = new T.MeshStandardMaterial({
    color: 0xbfb29c, map: new T.CanvasTexture(marshmallowCanvas), roughness: 0.62,
    emissive: 0x9b7b53, emissiveIntensity: 0.12,
  });
  const toppings = [[-.032,.023,-.2,.35,18],[.030,.020,.2,-.4,12],[.008,-.035,-.12,.6,6]];
  const tip = def.cupHeight - def.grip;

  return {
    cache: new Map(),
    build(step) {
      const group = new T.Group();
      const cup = new T.Mesh(cupGeometry, cupMaterial);
      cup.name = "hot-choco-cup";
      group.add(cup);

      const remaining = 1-step/(steps-1);
      const profile = def.profile, bottom = profile[0][0], top = profile[profile.length-1][0];
      const level = Math.min(top, bottom + (top-bottom)*(.12+.88*remaining));
      const points = [new T.Vector2(0,height(bottom))];
      for (let i = 0; i < profile.length-1; i++) {
        const [y,r] = profile[i], [nextY,nextR] = profile[i+1];
        points.push(new T.Vector2(r*scale,height(y)));
        if (level <= nextY) {
          const radius = (r+(nextR-r)*(level-y)/(nextY-y))*scale;
          points.push(new T.Vector2(radius,height(level)), new T.Vector2(radius-.002,height(level)-.001),
            new T.Vector2(0,height(level)-.001));
          break;
        }
      }
      const liquidGeometry = new T.LatheGeometry(points,64);
      const vertices = liquidGeometry.attributes.position, uv = liquidGeometry.attributes.uv;
      for (let i = 0; i < vertices.count; i++) {
        uv.setXY(i, .5+vertices.getX(i)/.24, .5+vertices.getZ(i)/.24);
      }
      const liquid = new T.Mesh(liquidGeometry,cocoaMaterial);
      liquid.name = "hot-choco-liquid";
      group.add(liquid);
      toppings.forEach(([x,z,pitch,yaw,last],i) => {
        if (step >= last) return;
        const marshmallow = new T.Mesh(marshmallowGeometry,marshmallowMaterial);
        marshmallow.name = "hot-choco-marshmallow";
        const size = .048 * Math.min(1,.50+(last-step)/8);
        marshmallow.scale.set(size,size*.84,size*.92);
        const spread = .55+.45*remaining;
        const towardBack = i === 0 ? (1-remaining)*-.065 : 0;
        marshmallow.position.set(x*spread,height(level)-size*.10,(z+towardBack)*spread);
        marshmallow.rotation.set(pitch,yaw,(i-1)*.15);
        group.add(marshmallow);
      });
      group.userData = { nativeFood: true, step, tip, liquidLevel: height(level) };
      return group;
    },
  };
}
