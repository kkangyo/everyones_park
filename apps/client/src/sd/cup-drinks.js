// Meshy cups and garnish meshes stay intact. Only the simulated drink level
// and the placement of rice/scallions change between sips.
function plasticMaterial(T, bottom, top) {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.FrontSide,
    uniforms: { bottom: { value: bottom }, top: { value: top } },
    vertexShader: `varying vec3 n,eye; varying float y;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.);eye=-p.xyz;n=normalMatrix*normal;y=position.y;gl_Position=projectionMatrix*p;}`,
    fragmentShader: `uniform float bottom,top;varying vec3 n,eye;varying float y;
      void main(){vec3 N=normalize(n),V=normalize(eye);float edge=pow(1.-abs(dot(N,V)),2.4);
        vec3 R=reflect(-V,N);float shine=exp(-65.*pow(R.x+.55,2.)-4.*pow(R.y-.25,2.));
        float lip=smoothstep(top-.009,top-.001,y),base=1.-smoothstep(bottom+.004,bottom+.017,y);
        gl_FragColor=vec4(mix(vec3(.83,.88,.93),vec3(1.),max(shine,lip)),min(.72,.045+.34*edge+.27*lip+.09*base+.1*shine));}`,
  });
}
function liquidMaterial(T, rice) {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.FrontSide,
    uniforms: {
      body: { value: new T.Color(rice ? 0xd9a246 : 0xb77925) },
      surface: { value: new T.Color(rice ? 0xefc576 : 0xe6b04c) },
      bodyAlpha: { value: rice ? .46 : .80 },
      surfaceAlpha: { value: rice ? .5 : .82 },
    },
    vertexShader: `varying vec3 n,eye,p;varying float up;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;eye=-v.xyz;p=position;up=normal.y;gl_Position=projectionMatrix*v;}`,
    fragmentShader: `uniform vec3 body,surface;uniform float bodyAlpha,surfaceAlpha;varying vec3 n,eye,p;varying float up;
      void main(){vec3 N=normalize(n),V=normalize(eye);float top=smoothstep(.45,.95,up);
        float sheen=pow(max(0.,dot(reflect(-normalize(vec3(-.45,.8,.6)),N),V)),48.);
        float ripple=.015*sin(p.x*160.+sin(p.z*110.)*1.4)*sin(p.z*140.);
        vec3 tint=mix(body,surface,top)+vec3(sheen*.28+ripple*top);
        gl_FragColor=vec4(tint,mix(bodyAlpha,surfaceAlpha,top));}`,
  });
}
// Clear ice: the body stays see-through and only bevels, rims and glints catch light.
function iceMaterial(T) {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: `varying vec3 n,eye,lp;
      void main(){mat4 m=modelViewMatrix*instanceMatrix;vec4 v=m*vec4(position,1.);lp=position;n=normalize(mat3(m)*normal);eye=-v.xyz;gl_Position=projectionMatrix*v;}`,
    fragmentShader: `varying vec3 n,eye,lp;
      void main(){vec3 N=normalize(n),V=normalize(eye);if(!gl_FrontFacing)N=-N;
        float fres=pow(1.-abs(dot(N,V)),2.6);vec3 a=abs(lp)*2.;
        float hi=max(a.x,max(a.y,a.z)),lo=min(a.x,min(a.y,a.z)),mid=a.x+a.y+a.z-hi-lo,edge=smoothstep(.78,.96,mid);
        float spec=pow(max(0.,dot(reflect(-normalize(vec3(-.45,.85,.55)),N),V)),70.);
        float flaw=smoothstep(.985,1.,sin(lp.x*31.+lp.y*19.-lp.z*23.))*(1.-hi)*.9;
        float back=gl_FrontFacing?1.:.45,glow=clamp(edge*.75+fres+spec*1.6+flaw,0.,1.);
        gl_FragColor=vec4(mix(vec3(.80,.90,.97),vec3(1.),glow),back*clamp(.11+.38*edge+.5*fres+.9*spec+.3*flaw,0.,.85));}`,
  });
}
// A unit cube with rounded bevels; normals follow the bevel so edges catch soft highlights.
function iceGeometry(T) {
  const geometry = new T.BoxGeometry(1, 1, 1, 5, 5, 5), position = geometry.attributes.position, normal = geometry.attributes.normal;
  const v = new T.Vector3(), core = new T.Vector3(), out = new T.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i); core.copy(v).clampScalar(-.36, .36); out.subVectors(v, core);
    if (out.lengthSq() > 1e-8) { out.setLength(.14); normal.setXYZ(i, ...out.clone().normalize().toArray()); }
    position.setXYZ(i, ...core.add(out).toArray());
  }
  return geometry;
}
// Pine nuts: small creamy teardrops floating on the surface.
function pineNutGeometry(T) {
  const geometry = new T.SphereGeometry(.5, 10, 8), position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), taper = 1 - .45 * Math.max(0, y * 2);
    position.setXYZ(i, position.getX(i) * .5 * taper, y, position.getZ(i) * .34 * taper);
  }
  geometry.computeVertexNormals();
  return geometry;
}
// Cooked rice grain: a plump oval about 9mm long.
function riceGeometry(T) {
  const geometry = new T.SphereGeometry(1, 8, 6);
  geometry.scale(.0031, .0027, .0046);
  return geometry;
}
export function prepareCupDrink(T, scene, def, steps, garnishScene) {
  const source = scene.getObjectByName(`${def.drinkKind}-cup`);
  if (!source?.isMesh || !source.userData.profile) throw Error('Meshy cup or inner profile missing');
  const { profile, tip, floor, rimRadius } = source.userData;
  const cup = source.clone(true);
  if (def.drinkKind === 'sikhye') {
    cup.material = plasticMaterial(T, -def.grip, tip); cup.renderOrder = 4;
  } else {
    cup.material = cup.material.clone();
    if (cup.material.map) cup.material.map.encoding = T.LinearEncoding;
    cup.material.metalness = 0; cup.material.roughness = .9; cup.material.side = T.DoubleSide;
    cup.material.emissive.setHex(0xffffff); cup.material.emissiveMap = cup.material.map; cup.material.emissiveIntensity = .08;
  }
  const rice = def.drinkKind === 'sikhye', liquidSkin = liquidMaterial(T, rice);
  const ice = rice ? { geometry: iceGeometry(T), material: iceMaterial(T), size: .047 } : null;
  const pineNuts = rice ? { geometry: pineNutGeometry(T), material: new T.MeshStandardMaterial({ color: 0xf6e2b4, roughness: .5, emissive: 0x9a7a45, emissiveIntensity: .12 }) } : null;
  const sourceGarnishes = rice ? [garnishScene.getObjectByName('sikhye-rice')] : [1,2].map(i => garnishScene.getObjectByName(`broth-scallion-${i}`));
  if (sourceGarnishes.some(o => !o?.isMesh)) throw Error('Meshy drink garnishes missing');
  const grainMaterial = new T.MeshStandardMaterial({color:0xfffaf0,roughness:.55,emissive:0xb8a88a,emissiveIntensity:.22});
  const garnishMaterials = sourceGarnishes.map(mesh => {
    if (rice) return grainMaterial;
    const mat = mesh.material.clone();if(mat.map)mat.map.encoding=T.LinearEncoding;
    mat.roughness=.58;mat.metalness=0;mat.side=T.DoubleSide;
    mat.emissive.setHex(0xffffff);mat.emissiveMap=mat.map;mat.emissiveIntensity=.12;return mat;
  });
  const radiusAt = y => {
    for (let i=0;i<profile.length-1;i++) {
      const [a,r]=profile[i],[b,s]=profile[i+1];if(y<=b)return r+(s-r)*Math.max(0,Math.min(1,(y-a)/(b-a)));
    }
    return profile[profile.length-1][1];
  };
  const random = (i,salt) => { const v=Math.sin(i*127.1+salt*311.7)*43758.5453;return v-Math.floor(v); };
  const corners = [-.5,.5].flatMap(x => [-.5,.5].flatMap(y => [-.5,.5].map(z => new T.Vector3(x,y,z))));
  // Ice floats: a packed raft from the surface downward, which settles on the floor as the drink runs low.
  const packIce = level => {
    const placed = [], matrix = new T.Matrix4(), quaternion = new T.Quaternion(), scale = new T.Vector3(), position = new T.Vector3(), corner = new T.Vector3();
    const high = Math.min(tip - .024, level + .012), low = Math.max(floor + .024, level - .165);
    for (let i = 0; i < 6000 && placed.length < 60; i++) {
      const y = low + (high - low) * Math.pow(random(i,21), .7), angle = random(i,22) * Math.PI * 2;
      const r = (radiusAt(y) - .025) * Math.pow(random(i,23), .3);
      const size = ice.size * (.88 + random(i,24) * .2);
      position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      if (placed.some(p => p.position.distanceTo(position) < (p.size + size) * .42)) continue;
      // Turn a flat face toward the wall so outer cubes can sit snugly against the cup.
      quaternion.setFromEuler(new T.Euler((random(i,25)-.5)*.45, -angle + (random(i,26)-.5)*.5, (random(i,27)-.5)*.45));
      scale.set(size*(.92+random(i,28)*.16), size*(.86+random(i,29)*.14), size*(.92+random(i,30)*.16));
      matrix.compose(position, quaternion, scale);
      if (!corners.every(c => { corner.copy(c).applyMatrix4(matrix); return corner.y > floor && corner.y < tip - .004 && Math.hypot(corner.x, corner.z) < radiusAt(corner.y) - .002; })) continue;
      placed.push({ position: position.clone(), size, matrix: matrix.clone() });
    }
    return placed;
  };
  return {
    cache: new Map(), rimRadius,
    build(step) {
      const group = new T.Group();group.add(cup.clone(true));
      const remaining=1-step/(steps-1),bottom=profile[0][0],full=profile[profile.length-1][0]-.004;
      const level=bottom+.014+(full-bottom-.014)*remaining;
      const points=[new T.Vector2(0,bottom),new T.Vector2(profile[0][1],bottom)];
      for (let i=1;i<profile.length;i++) {
        const [y,r]=profile[i];if(y>=level)break;points.push(new T.Vector2(r,y));
      }
      points.push(new T.Vector2(radiusAt(level),level),new T.Vector2(0,level));
      const liquid=new T.Mesh(new T.LatheGeometry(points,64),liquidSkin);liquid.name=def.drinkKind+'-liquid';liquid.renderOrder=2;group.add(liquid);
      const cubes = rice ? packIce(level) : [];
      const count=rice?Math.round(90+270*remaining):Math.round(4+20*remaining),counts=sourceGarnishes.map((_,i)=>Math.ceil((count-i)/sourceGarnishes.length));
      const clouds=sourceGarnishes.map((mesh,i)=>{const instanced=new T.InstancedMesh(rice?riceGeometry(T):mesh.geometry,garnishMaterials[i],Math.max(0,counts[i]));instanced.name=rice?'sikhye-rice-grains':'broth-scallions';instanced.frustumCulled=false;group.add(instanced);return instanced});
      const used=sourceGarnishes.map(()=>0),matrix=new T.Matrix4(),quaternion=new T.Quaternion(),position=new T.Vector3();
      for(let i=0;i<count;i++){
        const variant=i%sourceGarnishes.length;
        // Rice: a soft bed on the floor plus plenty of grains drifting through the whole drink, kept out of the ice.
        for(let tries=0;tries<8;tries++){
          const salt=tries*40;
          const y=rice ? Math.min(level-.0035,Math.max(floor+.0035,i%20<11?floor+.0035+random(i,1+salt)*.016:bottom+.005+Math.pow(random(i,2+salt),2.2)*(level-bottom-.008))) : i%2===0 ? level+.001 : Math.max(bottom+.003,level-.005-random(i,9)*Math.min(.025,(level-bottom)*.55));
          const angle=random(i,3+salt)*Math.PI*2,r=(radiusAt(y)-.007)*Math.sqrt(random(i,4+salt))*.94;
          position.set(Math.cos(angle)*r,y,Math.sin(angle)*r);
          if(!cubes.some(c=>c.position.distanceTo(position)<c.size*.5))break;
        }
        quaternion.setFromEuler(new T.Euler(rice?random(i,5)*Math.PI:random(i,5)*.2,random(i,6)*Math.PI*2,rice?random(i,7)*Math.PI:random(i,7)*.35));
        const size=.85+random(i,8)*.3;matrix.compose(position,quaternion,new T.Vector3(size,size,size));
        clouds[variant].setMatrixAt(used[variant]++,matrix);
      }
      clouds.forEach(mesh=>{mesh.instanceMatrix.needsUpdate=true});
      let pineCount = 0;
      if (rice) {
        const iceMesh = new T.InstancedMesh(ice.geometry, ice.material, cubes.length);
        iceMesh.name = 'sikhye-ice'; iceMesh.renderOrder = 3; iceMesh.frustumCulled = false;
        cubes.forEach((c, i) => iceMesh.setMatrixAt(i, c.matrix));
        iceMesh.instanceMatrix.needsUpdate = true; group.add(iceMesh);
        // A few pine nuts float in the gaps between ice cubes while the drink is still deep.
        const nuts = [];
        for (let i = 0; i < 60 && nuts.length < (remaining > .3 ? 6 : 0); i++) {
          const angle = random(i,31) * Math.PI * 2, r = (radiusAt(level) - .012) * Math.sqrt(random(i,32));
          position.set(Math.cos(angle) * r, level + .001, Math.sin(angle) * r);
          if (cubes.some(c => c.position.distanceTo(position) < c.size * .62) || nuts.some(p => p.distanceTo(position) < .012)) continue;
          nuts.push(position.clone());
        }
        const pine = new T.InstancedMesh(pineNuts.geometry, pineNuts.material, nuts.length);
        pine.name = 'sikhye-pine-nuts'; pine.frustumCulled = false; pineCount = nuts.length;
        nuts.forEach((p, i) => {
          quaternion.setFromEuler(new T.Euler(Math.PI / 2, 0, random(i,33) * Math.PI * 2));
          matrix.compose(p, quaternion, new T.Vector3(.013, .013, .013)); pine.setMatrixAt(i, matrix);
        });
        pine.instanceMatrix.needsUpdate = true; group.add(pine);
      }
      group.userData={nativeFood:true,source:'meshy',step,stage:Math.floor(step/6),sub:step%6,tip,liquidLevel:level,garnishCount:count,cupFloor:floor,iceCount:cubes.length,pineCount};
      return group;
    },
  };
}
