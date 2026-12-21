// Resting-paw correction and a gentle seated tail loop. Local asset work only.
import { Rig, THREE as T } from './norwegian-forest-cat-rig.mjs';

export function correctGoldenPuppySeated(doc, { floatAccessor, weightChannel, bodyNode }) {
  const root=doc.getRoot(),skin=bodyNode.getSkin(),joints=skin.listJoints();
  const prim=bodyNode.getMesh().listPrimitives()[0],P=prim.getAttribute('POSITION'),J=prim.getAttribute('JOINTS_0'),W=prim.getAttribute('WEIGHTS_0'),N=prim.getAttribute('NORMAL');
  const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
  // Compress the small pad underside, preserving the rounded upper paw.
  for(let i=0;i<P.getCount();i++){
    const p=P.getElement(i,[]),js=J.getElement(i,[]),ws=W.getElement(i,[]);
    const match=joints[js[ws.indexOf(Math.max(...ws))]].getName().match(/^(front|rear)(?:Foot|Toe)\.([LR])$/);
    if(!match||p[1]>=.02)continue;
    const foot=joints.findIndex(n=>n.getName()===match[1]+'Foot.'+match[2]),y=p[1];
    const flat=1-smooth(.004,.012,y),rigid=1-smooth(.006,.02,y);
    p[1]=.001+(y-.001)*(1-flat);P.setElement(i,p);
    if(flat&&N)N.setElement(i,new T.Vector3().fromArray(N.getElement(i,[])).lerp(new T.Vector3(0,-1,0),flat).normalize().toArray());
    const map=new Map();for(let k=0;k<4;k++)if(ws[k])map.set(js[k],(map.get(js[k])||0)+ws[k]*(1-rigid));
    map.set(foot,(map.get(foot)||0)+rigid);
    const top=[...map].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((s,p)=>s+p[1],0);
    J.setElement(i,Array.from({length:4},(_,k)=>top[k]?.[0]||0));W.setElement(i,Array.from({length:4},(_,k)=>(top[k]?.[1]||0)/sum));
  }
  const r=new Rig(doc),up=new T.Vector3(0,1,0),source=root.listAnimations().find(a=>a.getName()==='sit');
  const bind=new Map(r.joints.map((j,i)=>[j.name,r.ibm[i].clone().invert()]));
  const bp=name=>new T.Vector3().setFromMatrixPosition(bind.get(name));
  const bq=name=>new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(bind.get(name)));
  const setQ=(name,q)=>{const o=r.byName.get(name);o.quaternion.copy(o.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(q));r.update()};
  const setP=(name,p)=>{const o=r.byName.get(name);o.position.copy(o.parent.worldToLocal(p.clone()));r.update()};
  const aim=(name,child,to)=>{
    const at=r.world(name),q=new T.Quaternion().setFromUnitVectors(r.world(child).sub(at).normalize(),to.clone().sub(at).normalize());
    setQ(name,q.multiply(r.byName.get(name).getWorldQuaternion(new T.Quaternion())));
  };
  function leg(a,b,c,target,pole){
    const A=r.world(a),l1=A.distanceTo(r.world(b)),l2=r.world(b).distanceTo(r.world(c));
    const dvec=target.clone().sub(A),d=Math.max(Math.abs(l1-l2)+.0001,Math.min(l1+l2-.0001,dvec.length())),axis=dvec.normalize();
    const side=pole.clone().addScaledVector(axis,-pole.dot(axis)).normalize();
    const x=(l1*l1-l2*l2+d*d)/(2*d),y=Math.sqrt(Math.max(0,l1*l1-x*x));
    aim(a,b,A.clone().addScaledVector(axis,x).addScaledVector(side,y));aim(b,c,target);
  }
  const keys=['front.L','front.R','rear.L','rear.R'];
  const padSets=Object.fromEntries(keys.map(key=>{
    const [kind,side]=key.split('.');return [key,r.verts.filter(v=>v.p.y<=.00101&&r.joints[v.j[v.w.indexOf(Math.max(...v.w))]].name===kind+'Foot.'+side)];
  }));
  function padBounds(key){
    r.update();const mats=r.joints.map((j,i)=>new T.Matrix4().multiplyMatrices(j.matrixWorld,r.ibm[i]));let lo=Infinity,hi=-Infinity;
    for(const v of padSets[key]){const at=new T.Vector3();for(let k=0;k<4;k++)if(v.w[k])at.addScaledVector(v.p.clone().applyMatrix4(mats[v.j[k]]),v.w[k]);lo=Math.min(lo,at.y);hi=Math.max(hi,at.y)}return {lo,hi};
  }
  const duration=3,frames=90,times=[],poses=new Map(r.joints.map(j=>[j.name,{p:[],q:[]}]));let maxPadGap=0;
  const seatVertices=r.verts.filter(v=>/^rearUpr\./.test(r.joints[v.j[v.w.indexOf(Math.max(...v.w))]].name));
  function place(t,drop){
    r.pose(source,t);r.moveRoot(new T.Vector3(0,-drop,0));
    const forward=r.world('chest').sub(r.world('hips'));forward.y=0;forward.normalize();
    const bindForward=bp('chest').sub(bp('hips'));bindForward.y=0;bindForward.normalize();
    const yaw=new T.Quaternion().setFromAxisAngle(up,Math.atan2(forward.x,forward.z)-Math.atan2(bindForward.x,bindForward.z));
    for(const key of keys){
      const [kind,side]=key.split('.'),front=kind==='front',a=(front?'clavicle':'rearUpr')+'.'+side,b=kind+'Lwr.'+side,c=kind+'Horselink.'+side,foot=kind+'Foot.'+side,toe=kind+'Toe.'+side;
      const targetFoot=r.world(foot);targetFoot.y=bp(foot).y-.001;
      const target=targetFoot.clone().sub(bp(foot).sub(bp(c)).applyQuaternion(yaw));
      if(!front){
        // A seated dog folds the hock back along the floor. Keeping the whole
        // hock upright plants the paw but turns the pose into a raised squat.
        const length=bp(foot).distanceTo(bp(c)),rise=.012;
        target.copy(targetFoot).addScaledVector(forward,-Math.sqrt(length*length-rise*rise));target.y-=rise;
      }
      // The petting preset places the shoulders too high for straight planted
      // forelegs. Lower their attachment to the reachable supporting posture.
      if(front){
        const A=r.world(a),reach=A.distanceTo(r.world(b))+r.world(b).distanceTo(r.world(c))-.0002;
        const dxz=Math.hypot(A.x-target.x,A.z-target.z),limit=target.y+Math.sqrt(Math.max(.0001,reach*reach-dxz*dxz));
        if(A.y>limit){A.y=limit;setP(a,A)}
      }
      const pole=front?forward.clone().negate():r.world(b).sub(r.world(a));
      leg(a,b,c,target,pole);
      if(front)setQ(c,yaw.clone().multiply(bq(c)));else aim(c,foot,targetFoot);
      for(const n of [foot,toe])setQ(n,yaw.clone().multiply(bq(n)));
      const bounds=padBounds(key);maxPadGap=Math.max(maxPadGap,Math.abs(bounds.lo),Math.abs(bounds.hi));
      if(bounds.hi-bounds.lo>.0002||Math.abs(bounds.hi)>.001)throw Error('Puppy seated sole is not planted: '+key+' '+JSON.stringify(bounds));
    }
    const mats=r.joints.map((j,i)=>new T.Matrix4().multiplyMatrices(j.matrixWorld,r.ibm[i]));let low=Infinity;
    for(const v of seatVertices){const p=new T.Vector3();for(let k=0;k<4;k++)if(v.w[k])p.addScaledVector(v.p.clone().applyMatrix4(mats[v.j[k]]),v.w[k]);low=Math.min(low,p.y)}return low;
  }
  // Find the supported seated height while the four soles stay anchored.
  let lower=0,upper=.1;
  for(let i=0;i<12;i++){const mid=(lower+upper)*.5;if(place(0,mid)>.005)lower=mid;else upper=mid}
  const seatDrop=(lower+upper)*.5;
  for(let f=0;f<=frames;f++){
    const t=duration*f/frames;place(t,seatDrop);
    const phase=2*Math.PI*f/frames;
    for(const [name,amp,lag] of [['tail1',.14,0],['tail2',.1,.25],['tail4',.07,.5],['tail_04',.045,.75]]){
      const q=new T.Quaternion().setFromAxisAngle(up,amp*Math.sin(phase-lag)).multiply(r.byName.get(name).getWorldQuaternion(new T.Quaternion()));setQ(name,q);
    }
    if(r.skinMin()<-.003)throw Error('Puppy seated body penetrates ground: '+r.skinMin());
    times.push(t);
    for(const j of r.joints){const out=poses.get(j.name),q=j.quaternion.toArray();if(out.q.length&&q.reduce((s,v,i)=>s+v*out.q[out.q.length-4+i],0)<0)q.forEach((v,i)=>q[i]=-v);out.p.push(...j.position.toArray());out.q.push(...q)}
  }
  const sourceSamplers=source.listSamplers();for(const c of source.listChannels())c.dispose();for(const s of sourceSamplers)s.dispose();source.dispose();
  const animation=doc.createAnimation('sit'),input=floatAccessor('','SCALAR',times),nodes=new Map(joints.map(n=>[n.getName(),n]));
  for(const [name,v] of poses)for(const [path,type,values] of [['translation','VEC3',v.p],['rotation','VEC4',v.q]]){
    const sampler=doc.createAnimationSampler().setInput(input).setOutput(floatAccessor('',type,values)).setInterpolation('LINEAR');
    animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(name)).setTargetPath(path).setSampler(sampler));
  }
  weightChannel(animation,bodyNode,times,times.map(()=>0));
  // Petting uses the same supported seated body, with a small head response.
  const oldPet=root.listAnimations().find(a=>a.getName()==='petted'),oldPetSamplers=oldPet.listSamplers();
  for(const c of oldPet.listChannels())c.dispose();for(const s of oldPetSamplers)s.dispose();oldPet.dispose();
  const petRotations=new Map(['neck2','head'].map(n=>[n,[]]));
  for(const t of times){
    r.pose(animation,t);const phase=t/duration*Math.PI*2,forward=r.world('chest').sub(r.world('hips'));forward.y=0;forward.normalize();
    const side=new T.Vector3().crossVectors(up,forward).normalize();
    setQ('neck2',new T.Quaternion().setFromAxisAngle(side,-.08-.035*Math.sin(phase)).multiply(r.byName.get('neck2').getWorldQuaternion(new T.Quaternion())));
    setQ('head',new T.Quaternion().setFromAxisAngle(forward,.045*Math.sin(phase)).multiply(r.byName.get('head').getWorldQuaternion(new T.Quaternion())));
    for(const [name,out] of petRotations)out.push(...r.byName.get(name).quaternion.toArray());
  }
  const petted=doc.createAnimation('petted');
  for(const ch of animation.listChannels()){
    const src=ch.getSampler(),rot=ch.getTargetPath()==='rotation'?petRotations.get(ch.getTargetNode().getName()):null;
    const sampler=doc.createAnimationSampler().setInput(src.getInput()).setOutput(rot?floatAccessor('','VEC4',rot):src.getOutput()).setInterpolation('LINEAR');
    petted.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(ch.getTargetNode()).setTargetPath(ch.getTargetPath()).setSampler(sampler));
  }
  // Pad edits slightly change the lowest surface in the remaining clips.
  // Recompute their existing vertical correction; preserve airborne running.
  for(const clip of root.listAnimations()){
    if(clip===animation||clip===petted)continue;
    const ch=clip.listChannels().find(c=>c.getTargetNode().getName()==='root'&&c.getTargetPath()==='translation');if(!ch)continue;
    const sampler=ch.getSampler(),accessor=sampler.getOutput(),values=accessor.getArray().slice(),ts=sampler.getInput().getArray();
    for(let i=0;i<ts.length;i++){
      r.pose(clip,ts[i]);const d=clip.getName()==='run'?Math.max(0,-r.skinMin()):-r.skinMin();r.moveRoot(new T.Vector3(0,d,0));
      values.set(r.byName.get('root').position.toArray(),i*3);
    }
    accessor.setArray(values);
  }
  return {duration,frames,seatDrop,maxPadGap,padVertices:Object.fromEntries(keys.map(k=>[k,padSets[k].length])),tail:'gentle phased world-Y sway',pettedSupported:true};
}
