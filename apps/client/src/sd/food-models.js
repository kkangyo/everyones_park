// Hand-authored geometry matching the tteokbokki, eomuk and sundae HD sheets. All dimensions are metres.
// Opaque meshes share cached materials/geometries; camera rotation never changes their pose.
export function createFoodModels(T) {
  const material = (name, color, roughness = 0.6, extra = {}) => {
    const m = new T.MeshPhysicalMaterial({ color, roughness, metalness: 0, ...extra }); m.name = name; return m;
  };
  const paper = material('paper-ivory', 0xf5d9b2, .93, { side: T.DoubleSide });
  const folds = material('paper-folds', 0xd4a374, .96);
  const rim = material('paper-rolled-rim', 0xffe7c9, .85);
  const sauce = material('red-pepper-sauce', 0xc83b10, .25, { clearcoat: .65, clearcoatRoughness: .2 });
  const glaze = material('orange-glaze', 0xee6419, .2, { clearcoat: .8, clearcoatRoughness: .15 });
  const rice = material('glazed-rice-cake', 0xffffff, .28, { vertexColors: true, clearcoat: .45, clearcoatRoughness: .28 });
  const cut = material('rice-cut-face', 0xffd491, .48);
  const pore = material('rice-cut-pores', 0xc99762, .9);
  const seed = material('toasted-sesame', 0xffdca0, .65);
  const green = material('scallion-green', 0x4d8833, .45);
  const greenLight = material('scallion-core', 0xb4c665, .5);
  const wood = material('toothpick-wood', 0xdab273, .82);
  const woodLine = material('toothpick-grain', 0xa97b44, .9);
  // Fine, deterministic surface grain for close-ups; silhouettes remain actual geometry.
  const grainCanvas=document.createElement('canvas');grainCanvas.width=grainCanvas.height=128;
  const ctx=grainCanvas.getContext('2d'),pixels=ctx.createImageData(128,128);
  for(let i=0;i<128*128;i++){const v=128+Math.sin(i*12.9898)*Math.cos(i*.7823)*24;pixels.data.set([v,v,v,255],i*4);}ctx.putImageData(pixels,0,0);
  const grain=new T.CanvasTexture(grainCanvas);grain.wrapS=grain.wrapT=T.RepeatWrapping;
  paper.bumpMap=grain;paper.bumpScale=.0003;rice.bumpMap=grain;rice.bumpScale=.00012;
  const sphere = new T.SphereGeometry(1, 10, 7), cylinder = new T.CylinderGeometry(1, 1, 1, 10);
  const disc = new T.CircleGeometry(1, 20);
  function mesh(parent, geometry, mat, pos, scale = [1, 1, 1], rotation = [0, 0, 0]) {
    const o = new T.Mesh(geometry, mat); o.position.fromArray(pos);o.scale.fromArray(scale);o.rotation.fromArray(rotation);parent.add(o);return o;
  }
  // Round rectangular paper tray with a tapered open interior, not a textured box.
  function ringPoints(w, d, r) {
    const out = [];
    for (const [x,z,start] of [[w-r,d-r,0],[-w+r,d-r,Math.PI/2],[-w+r,-d+r,Math.PI],[w-r,-d+r,Math.PI*1.5]])
      for(let j=0;j<=5;j++){const a=start+j*Math.PI/10;out.push([x+Math.cos(a)*r,z+Math.sin(a)*r]);}
    return out;
  }
  function tray(parent) {
    const profiles = [[.127,.073,.013,.006],[.171,.112,.019,.081],[.166,.107,.017,.078],[.123,.070,.012,.018]];
    const loops=profiles.map(([w,d,r,y])=>ringPoints(w,d,r).map(([x,z])=>[x,y,z]));
    const p=[],uv=[];
    for(let ring=0;ring<loops.length-1;ring++)for(let i=0;i<loops[0].length;i++){
      const j=(i+1)%loops[0].length;
      for(const v of [loops[ring][i],loops[ring][j],loops[ring+1][j],loops[ring][i],loops[ring+1][j],loops[ring+1][i]]){p.push(...v);uv.push(v[0]*6,v[2]*8);}
    }
    const walls=new T.BufferGeometry();walls.setAttribute('position',new T.Float32BufferAttribute(p,3));walls.setAttribute('uv',new T.Float32BufferAttribute(uv,2));walls.computeVertexNormals();mesh(parent,walls,paper,[0,0,0]);
    mesh(parent,new T.BoxGeometry(.249,.012,.14),paper,[0,.012,0]);
    const lip=loops[1].map(v=>new T.Vector3(...v));lip.push(lip[0]);
    mesh(parent,new T.TubeGeometry(new T.CatmullRomCurve3(lip),96,.0025,5,false),rim,[0,0,0]);
    // Folded corner seams and subtle paper fibres along the four outside walls.
    for(const sx of [-1,1])for(const sz of [-1,1]){
      const a=new T.Vector3(sx*.125,.016,sz*.07),b=new T.Vector3(sx*.159,.078,sz*.099);
      const strip=new T.Mesh(new T.CylinderGeometry(.0009,.0013,a.distanceTo(b),5),folds);
      strip.position.copy(a).lerp(b,.5);strip.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize());parent.add(strip);
    }
    for(let i=0;i<26;i++){
      const x=-.13+i*.0101;
      mesh(parent,cylinder, i%4===0?rim:folds,[x,.039+(i%3)*.002,.090], [.00025,.007+(i%4)*.001,.00025],[.5,0,.2]);
    }
  }
  // A softly rounded cylinder with slight handmade asymmetry and sauce colour variation.
  function riceGeometry(length, radius) {
    const points=[new T.Vector2(0,-length/2),new T.Vector2(radius*.62,-length/2),new T.Vector2(radius*.94,-length/2+.003),new T.Vector2(radius,-length/2+.008),new T.Vector2(radius*1.025,0),new T.Vector2(radius,length/2-.008),new T.Vector2(radius*.94,length/2-.003),new T.Vector2(radius*.62,length/2),new T.Vector2(0,length/2)];
    const geometry=new T.LatheGeometry(points,20),positions=geometry.attributes.position,colors=[];
    for(let i=0;i<positions.count;i++){
      const y=positions.getY(i),x=positions.getX(i),z=positions.getZ(i);
      const t=Math.min(1,Math.abs(y)/(length*.5));
      const c=new T.Color().lerpColors(new T.Color(0xd8430c),new T.Color(0xf26a18),.25+t*.35+Math.sin(x*150+z*100)*.08);
      colors.push(c.r,c.g,c.b);
    }
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));return geometry;
  }
  const riceGeo=riceGeometry(.065,.0145);
  function riceCake(parent, pos, angle, variant = 0, detailed = false) {
    const g=new T.Group();g.position.fromArray(pos);g.rotation.set((variant%3-1)*.12,angle,Math.PI/2);parent.add(g);
    mesh(g,riceGeo,rice,[0,0,0],[1,1+(variant%4)*.06,1]);
    // Small pale cut centres are partly covered by sauce, rather than white plastic caps.
    for(const end of [-1,1]) {
      mesh(g,disc,cut,[0,end*(.033+(variant%4)*.0019),0],[.009,.009,1],[-end*Math.PI/2,0,0]);
      mesh(g,sphere,glaze,[.004,end*(.034+(variant%4)*.0019),.004],[.009,.0018,.007]);
    }
    mesh(g,sphere,glaze,[.007,-.009,.010],[.004,.014,.003]);
    for(let i=0;i<(detailed?6:2);i++){
      const a=.3+i*1.6+variant, y=(i%3-1)*.018;
      mesh(g,sphere,seed,[Math.cos(a)*.0146,y,Math.sin(a)*.0146],[.0012,.0025,.0007],[0,0,a]);
    }
    if(detailed){
      for(const end of [-1,1])for(let i=0;i<5;i++){
        const a=i*2.4;mesh(g,sphere,pore,[Math.cos(a)*.005,end*.035,Math.sin(a)*.005],[.00065,.00025,.00055]);
      }
      // Thick clinging sauce at the lower lip, tiny pepper flecks and a tapered drip.
      mesh(g,sphere,sauce,[-.009,-.014,.010],[.006,.012,.004]);
      mesh(g,sphere,glaze,[-.012,-.021,.009],[.0025,.006,.0025]);
      for(let i=0;i<4;i++)mesh(g,sphere,sauce,[.012, -.022+i*.013, .004],[.0011,.0016,.001]);
    }
    return g;
  }
  function scallion(parent,x,y,z,angle){
    const o=mesh(parent,new T.TorusGeometry(.003,.0012,5,8),green,[x,y,z],[1,1,1],[Math.PI/2+.15,angle,0]);
    mesh(parent,sphere,greenLight,[x+.002,y+.0005,z],[.0015,.001,.003]);return o;
  }
  // Bake the small details into material batches, keeping draw calls low per player.
  function batch(root){
    root.updateMatrixWorld(true);const buckets=new Map();root.traverse(o=>{
      if(!o.isMesh)return;const geometry=(o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()).applyMatrix4(o.matrixWorld);
      if(!buckets.has(o.material))buckets.set(o.material,[]);buckets.get(o.material).push(geometry);
    });
    root.clear();
    for(const [mat,geometries] of buckets){
      const combined=new T.BufferGeometry();
      for(const key of Object.keys(geometries[0].attributes)){
        const size=geometries[0].attributes[key].itemSize;
        const array=new Float32Array(geometries.reduce((n,g)=>n+g.attributes[key].array.length,0));let offset=0;
        for(const geometry of geometries){array.set(geometry.attributes[key].array,offset);offset+=geometry.attributes[key].array.length;}
        combined.setAttribute(key,new T.BufferAttribute(array,size));
      }
      combined.computeBoundingSphere();const o=new T.Mesh(combined,mat);o.name=mat.name;root.add(o);geometries.forEach(g=>g.dispose());
    }
    root.userData.nativeFood=true;return root;
  }
  // Layered, irregular arrangement follows the original sprite instead of a uniform grid.
  const layout=[[-.104,-.048,.35],[-.044,-.055,-.5],[.022,-.051,.45],[.094,-.047,-.65],[-.108,.009,-.4],[-.041,.004,.5],[.027,.005,-.5],[.100,.011,.3],[-.092,.055,.8],[-.023,.054,-.25],[.056,.055,.6],[-.059,-.021,-.3],[.007,.03,.85],[.070,-.019,-.1],[-.104,-.032,.8,.025],[-.038,-.037,-.5,.027],[.033,-.027,.5,.028],[.098,-.030,-.6,.025],[-.092,.036,-.4,.026],[-.028,.032,.5,.029],[.040,.035,-.6,.028],[.102,.035,.6,.025],[-.065,-.006,.7,.050],[.004,-.008,-.5,.052],[.066,.003,.6,.050],[-.018,.036,.2,.049]];
  const templates=new Map();
  function bowl(stage=0,sub=0){
    if(!Number.isInteger(stage)||stage<0||stage>2)throw Error('Invalid 3D food stage');
    const n=Math.min(5,Math.max(0,Math.floor(sub)||0)),key=`${stage}.${n}`;
    if(!templates.has(key)){
      const g=new T.Group();tray(g);
      const from=[26,14,5][stage],to=[14,5,0][stage],count=Math.max(1,Math.ceil(from+(to-from)*n/6));
      const level=.049-stage*.009-n*.0008;
      mesh(g,new T.BoxGeometry(.25,.009,.142),sauce,[0,level,0]);
      // Residual sauce on the inside and paper bottom remains even when nearly empty.
      for(let i=0;i<8;i++)mesh(g,sphere,sauce,[-.105+i*.03,.045,.082],[.012,.004,.0015]);
      for(let i=0;i<count;i++){
        const [x,z,a,layer]=layout[i];const height=layer??(i>10?.022:0);riceCake(g,[x,level+.017+height,z],a,i);
        if(i%3===0)scallion(g,x+.009,level+.034+height,z+.003,a);
      }
      // A few thin folded fish-cake strips sit among the cylinders, as in the source art.
      if(count>5)for(let i=0;i<2;i++)mesh(g,new T.BoxGeometry(.027,.004,.033),glaze,[-.07+i*.14,level+.022,.025],[1,1,1],[.25,i*.7,.3]);
      g.userData.riceCount=count;g.userData.stage=stage;g.userData.sub=n;
      g.userData.tip=level+.034+Math.max(...layout.slice(0,count).map((p,i)=>p[3]??(i>10?.022:0)));batch(g);templates.set(key,g);
    }
    const result=templates.get(key).clone(true);result.name=`food-tteokbokki:${stage}${n?'.'+n:''}`;return result;
  }
  function toothpick(g){
    mesh(g,new T.CylinderGeometry(.0003,.00165,.22,8),wood,[0,.09,0]);
    for(let i=0;i<5;i++)mesh(g,cylinder,woodLine,[.0012,.01+i*.03,0],[.00015,.018,.00015]);
    g.userData.toothpickLength=.22;g.userData.foodHeight=.18;
  }
  const picked=new T.Group();picked.name='picked-tteokbokki';toothpick(picked);
  riceCake(picked,[0,.18,0],.13,1,true);
  scallion(picked,.008,.195,.004,.2);batch(picked);picked.userData.riceCount=1;
  // A thick sheet threaded onto a skewer: flat runs joined by true semicircular bends.
  const fish=material('fish-cake-golden',0xffffff,.76,{vertexColors:true,clearcoat:.12,clearcoatRoughness:.55});
  const fishPore=material('fish-cake-pores',0xa9783e,.9);
  const fishLight=material('fish-cake-soft-grain',0xf2cf8c,.8);
  fish.emissive.setHex(0x321b06);fish.emissiveIntensity=.12;
  const fishCanvas=document.createElement('canvas');fishCanvas.width=fishCanvas.height=256;
  const fx=fishCanvas.getContext('2d');fx.fillStyle='#fff7e4';fx.fillRect(0,0,256,256);
  for(let i=0;i<1500;i++){
    const x=(i*73.31)%256,y=(i*127.13)%256,r=.25+(i%5)*.18;
    fx.globalAlpha=.12+(i%4)*.035;fx.fillStyle=i%5?'#bd9b62':'#ffffff';
    fx.beginPath();fx.ellipse(x,y,r,r*(.6+(i%3)*.3),i*.7,0,Math.PI*2);fx.fill();
  }
  fx.globalAlpha=1;
  for(let i=0;i<24;i++){
    const x=(i*93.31)%256,y=(i*47.13)%256,r=3+(i%5)*1.4;
    const toast=fx.createRadialGradient(x,y,0,x,y,r);toast.addColorStop(0,'rgba(162,105,43,0.12)');toast.addColorStop(1,'rgba(162,105,43,0)');
    fx.fillStyle=toast;fx.fillRect(x-r,y-r,r*2,r*2);
  }
  const fishGrain=new T.CanvasTexture(fishCanvas);fishGrain.encoding=T.LinearEncoding;fishGrain.wrapS=fishGrain.wrapT=T.RepeatWrapping;
  fish.map=fishGrain;fish.bumpMap=grain;fish.bumpScale=.00045;
  const FISH_WIDTH=.138,FISH_THICKNESS=.011,FISH_BOTTOM=.078,FISH_RUN=.025,FISH_RADIUS=.018;
  function fishAccordion(parent,foldCount,topFraction){
    const path=[],runHeights=[];
    let yy=FISH_BOTTOM;
    const leaves=foldCount*2;
    // Each turn has a vertical tangent at its farthest point, avoiding Z-shaped corners.
    for(let leaf=0;leaf<leaves;leaf++){
      const dir=leaf%2===0?1:-1,start=-dir*FISH_RUN;
      runHeights.push(yy);
      for(let j=0;j<=12;j++)path.push({y:yy,z:start+dir*2*FISH_RUN*j/12,ny:dir,nz:0});
      if(leaf===leaves-1)break;
      const radius=leaf>=leaves-3?.012+.006*topFraction:FISH_RADIUS;
      const edge=dir*FISH_RUN;
      for(let j=1;j<=24;j++){
        const a=j/24*Math.PI;
        path.push({y:yy+radius*(1-Math.cos(a)),z:edge+dir*radius*Math.sin(a),ny:dir*Math.cos(a),nz:-Math.sin(a)});
      }
      yy+=2*radius;
    }
    // Rounded rectangular cross-section gives the cut edges real soft thickness too.
    const section=ringPoints(FISH_WIDTH/2,FISH_THICKNESS/2,.0048),rows=path.length,cols=section.length;
    const positions=[],uv=[],colors=[],indices=[];
    function bow(x){return .0028*Math.cos(x/FISH_WIDTH*Math.PI*2);}
    function surface(p,x,t){
      return [x*(1+.012*Math.sin(p.y*180)+.008*Math.cos(p.z*220)),p.y+p.ny*t+bow(x)+.0006*Math.sin(x*126+p.z*93),p.z+p.nz*t+.0012*Math.sin(x/FISH_WIDTH*Math.PI*2)+.0006*Math.cos(x*94+p.y*110)];
    }
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const [x,t]=section[i],p=path[j];positions.push(...surface(p,x,t));uv.push(x/FISH_WIDTH+.5,j/(rows-1)*3);
      const edge=Math.abs(x)/(FISH_WIDTH/2),toast=.10+.16*edge+.035*Math.sin(x*185+j*.29)+.025*Math.cos(j*.47-x*91);
      const color=new T.Color().lerpColors(new T.Color(0xf0bd69),new T.Color(0xb87a31),toast);
      colors.push(color.r,color.g,color.b);
    }
    for(let j=0;j<rows-1;j++)for(let i=0;i<cols;i++){
      const a=j*cols+i,b=j*cols+(i+1)%cols,c=(j+1)*cols+(i+1)%cols,d=(j+1)*cols+i;
      indices.push(a,b,c,a,c,d);
    }
    // End faces are pale, porous cut surfaces; all model edges are closed.
    for(const end of [0,rows-1]){
      const p=path[end],center=positions.length/3;positions.push(...surface(p,0,0));uv.push(.5,end/(rows-1)*3);
      const c=new T.Color(0xe6b76c);colors.push(c.r,c.g,c.b);
      for(let i=0;i<cols;i++){
        const a=end*cols+i,b=end*cols+(i+1)%cols;
        indices.push(...(end===0?[center,b,a]:[center,a,b]));
      }
    }
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();mesh(parent,geo,fish,[0,0,0]);
    const noise=(i,k)=>{const v=Math.sin(i*k+3.17)*43758.5453;return v-Math.floor(v);};
    for(let i=0;i<foldCount*76;i++){
      const p=path[Math.floor(noise(i,127.1)*(rows-1))],x=(noise(i,311.7)-.5)*(FISH_WIDTH-.012),side=i%2?1:-1;
      const pos=surface(p,x,side*(FISH_THICKNESS/2+.00015));
      const o=mesh(parent,sphere,i%5?fishPore:fishLight,pos,[.0007+(i%3)*.00025,.0011,.00025]);
      o.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3(0,p.ny*side,p.nz*side));
    }
    // Small compressed collars make the skewer visibly pass through every layer.
    for(const y of runHeights)for(const side of [-1,1])mesh(parent,new T.TorusGeometry(.0025,.0004,4,10),fishPore,[0,y+.0028+side*.0056,0],[1,1,1],[Math.PI/2,0,0]);
    return yy+FISH_THICKNESS/2+.0028;
  }
  function phase(stage,sub){
    if(!Number.isInteger(stage)||stage<0||stage>2)throw Error('Invalid 3D food stage');
    return Math.min(5,Math.max(0,Math.floor(sub)||0));
  }
  const fishTemplates=new Map();
  function eomuk(stage=0,sub=0){
    const n=phase(stage,sub),key=`${stage}.${n}`;
    if(!fishTemplates.has(key)){
      const g=new T.Group();mesh(g,new T.CylinderGeometry(.00045,.0025,.37,10),wood,[0,.145,0]);
      for(let i=0;i<4;i++)mesh(g,cylinder,woodLine,[.0018,-.02+i*.018,.0002],[.0002,.014,.0002]);
      const foldsLeft=3-stage,topFraction=1-n/7;
      const tip=fishAccordion(g,foldsLeft,topFraction);
      g.userData.foldCount=foldsLeft;g.userData.stage=stage;g.userData.sub=n;
      g.userData.tip=tip;g.userData.sheetThickness=FISH_THICKNESS;g.userData.sheetWidth=FISH_WIDTH;g.userData.bendRadius=FISH_RADIUS;
      batch(g);fishTemplates.set(key,g);
    }
    const g=fishTemplates.get(key).clone(true);g.name=`food-eomuk:${stage}${n?'.'+n:''}`;return g;
  }
  // Sundae: glossy brown casing and maroon cut faces packed with glass noodles.
  const casing=material('sundae-casing',0x553a32,.36,{clearcoat:.38,clearcoatRoughness:.24});
  const filling=material('sundae-blood-filling',0x80534e,.58);
  const noodle=material('sundae-glass-noodle',0xafa28f,.36,{clearcoat:.25});
  const noodleShade=material('sundae-noodle-shadow',0x8c8276,.47);
  const fat=material('sundae-rice-fat',0xd4b69f,.65);
  const herb=material('sundae-herb',0x586044,.7);
  // Dense mottled filling and fine curved glass-noodle threads under the raised geometry.
  const fillingCanvas=document.createElement('canvas');fillingCanvas.width=fillingCanvas.height=128;
  const fg=fillingCanvas.getContext('2d');fg.fillStyle='#704740';fg.fillRect(0,0,128,128);
  for(let i=0;i<220;i++){
    const x=(i*47.37)%128,y=(i*73.13)%128,r=.6+(i%5)*.35;
    fg.fillStyle=i%3?'#5d3934':'#8a5d51';fg.globalAlpha=.45;fg.beginPath();fg.ellipse(x,y,r*1.6,r,i*.9,0,Math.PI*2);fg.fill();
  }
  for(let i=0;i<38;i++){
    const x=(i*31.7)%128,y=(i*57.1)%128;fg.strokeStyle=i%2?'#b3a18d':'#938573';fg.globalAlpha=.55;fg.lineWidth=.7+i%3*.4;
    fg.beginPath();fg.ellipse(x,y,2+i%3,1.5+i%2,i*.7,0,Math.PI*1.7);fg.stroke();
  }
  fg.globalAlpha=1;const fillingTexture=new T.CanvasTexture(fillingCanvas);fillingTexture.encoding=T.LinearEncoding;
  filling.color.setHex(0xffffff);filling.map=fillingTexture;
  casing.bumpMap=grain;casing.bumpScale=.00015;filling.bumpMap=grain;filling.bumpScale=.0003;
  const sliceCylinder=new T.CylinderGeometry(.029,.030,.025,32);
  const sliceDisc=new T.CircleGeometry(.0275,32),skinRing=new T.TorusGeometry(.0282,.0018,6,32);
  function sundaeSlice(parent,pos,rotation=[-.65,0,0],variant=0,detailed=false,neat=false){
    const g=new T.Group();g.position.fromArray(pos);g.rotation.fromArray(rotation);if(!neat)g.scale.set(1+(variant%3-1)*.035,1+(variant%4-1.5)*.025,1);parent.add(g);
    mesh(g,sliceCylinder,casing,[0,0,0],[1,1,1],[Math.PI/2,0,0]);
    for(const end of [-1,1]){
      mesh(g,sliceDisc,filling,[0,0,end*.0128],[1,1,1],[0,end===-1?Math.PI:0,0]);
      mesh(g,skinRing,casing,[0,0,end*.0125]);
      const density=detailed?26:18;
      for(let i=0;i<density;i++){
        const a=i*2.39996+variant*.43,r=.024*Math.sqrt((i+.5)/density),x=Math.cos(a)*r,y=Math.sin(a)*r;
        mesh(g,sphere,i%7===0?fat:i%5===0?noodleShade:noodle,[x,y,end*.0132],[.0013+(i%3)*.0003,.0025+(i%4)*.0003,.00065],[0,0,a+.5]);
        if(i%6===0)mesh(g,sphere,herb,[x+.002,y-.002,end*.0135],[.0012,.0018,.0004],[0,0,-a]);
      }
      // Curled noodle threads bridge the end-grain flecks in the detailed picked slice.
      for(let i=0;i<(detailed?8:3);i++){
        const a=i*2.4+variant,rr=.008+(i%3)*.004,cx=Math.cos(a)*rr,cy=Math.sin(a)*rr;
        const points=[];for(let j=0;j<10;j++){const t=j/9*Math.PI*1.6;points.push(new T.Vector3(cx+Math.cos(t+a)*.003,cy+Math.sin(t+a)*.0025,end*.0136));}
        mesh(g,new T.TubeGeometry(new T.CatmullRomCurve3(points),9,.0006,4,false),i%2?noodle:noodleShade,[0,0,0]);
      }
    }
    return g;
  }
  // Four tightly packed rows on the same floor height; preserve every slice's position as food is eaten.
  // 60 mm column pitch matches the casing diameter. 33 mm row pitch leaves ~1 mm between tilted faces.
  const sundaeLayout=Array.from({length:4},(_,row)=>
    Array.from({length:4},(_,col)=>[(col-1.5)*.060,.050,(1.5-row)*.033])
  ).flat();
  const sundaeTemplates=new Map();
  function sundae(stage=0,sub=0){
    const n=phase(stage,sub),key=`${stage}.${n}`;
    if(!sundaeTemplates.has(key)){
      const g=new T.Group();tray(g);
      const from=[16,8,4][stage],to=[8,4,0][stage],count=Math.max(1,Math.ceil(from+(to-from)*n/6));
      for(let i=0;i<count;i++)sundaeSlice(g,sundaeLayout[i],[-.65,0,0],i,false,true);
      g.userData.sliceCount=count;g.userData.stage=stage;g.userData.sub=n;
      g.userData.tip=.082;
      batch(g);sundaeTemplates.set(key,g);
    }
    const g=sundaeTemplates.get(key).clone(true);g.name=`food-sundae:${stage}${n?'.'+n:''}`;return g;
  }
  const pickedSundae=new T.Group();toothpick(pickedSundae);
  sundaeSlice(pickedSundae,[0,.18,0],[-.12,.1,.13],2,true);
  batch(pickedSundae);pickedSundae.userData.sliceCount=1;
  const builders={tteokbokki:bowl,eomuk,sundae};
  const caches={tteokbokki:templates,eomuk:fishTemplates,sundae:sundaeTemplates};
  const bites={tteokbokki:picked,sundae:pickedSundae};
  return {
    has:(id)=>Object.hasOwn(builders,id),
    build:(id,stage=0,sub=0)=>builders[id](stage,sub),
    picked:(id)=>bites[id]?.clone(true)??null,
    pickedReach:(id)=>bites[id] ? .04+bites[id].userData.foodHeight*Math.SQRT1_2 : .13,
    tip:(id,stage,sub=0)=>{
      const key=`${stage}.${phase(stage,sub)}`;
      if(!caches[id].has(key))builders[id](stage,sub);
      return caches[id].get(key).userData.tip;
    },
  };
}
