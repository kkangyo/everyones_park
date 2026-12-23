// Locally authored clips for the approved Meshy puppy. No network/API calls.
import fs from 'node:fs';
import vm from 'node:vm';

export function addGoldenPuppyPoses(doc, {floatAccessor, weightChannel, bodyNode, lidNode}) {
  // Use the exact math implementation shipped by the game's renderer.
  const sandbox={exports:{}};sandbox.module={exports:sandbox.exports};
  vm.runInNewContext(fs.readFileSync('apps/client/park3d/three.min.js','utf8'),sandbox);
  const T=sandbox.module.exports, root=doc.getRoot(), skin=bodyNode.getSkin();
  const joints=skin.listJoints(), objects=new Map(), byName=new Map(), rest=new Map();
  for(const n of root.listNodes()){
    const o=new T.Object3D();o.position.fromArray(n.getTranslation());o.quaternion.fromArray(n.getRotation());o.scale.fromArray(n.getScale());
    objects.set(n,o);byName.set(n.getName(),o);rest.set(n,{p:o.position.clone(),q:o.quaternion.clone(),s:o.scale.clone()});
  }
  for(const n of root.listNodes())for(const c of n.listChildren())objects.get(n).add(objects.get(c));
  const scene=new T.Group();for(const n of root.getDefaultScene().listChildren())scene.add(objects.get(n));
  const Y=new T.Vector3(0,1,0),X=new T.Vector3(1,0,0),Z=new T.Vector3(0,0,1),TAU=Math.PI*2;
  const pos=name=>byName.get(name).getWorldPosition(new T.Vector3());
  scene.updateMatrixWorld(true);
  const forward=pos('chest').sub(pos('hips'));forward.y=0;forward.normalize();
  const side=new T.Vector3().crossVectors(Y,forward).normalize();
  const legs={};
  for(const [key,front,suffix] of [['FR',true,'R'],['FL',true,'L'],['BR',false,'R'],['BL',false,'L']]){
    const names=front?[`clavicle.${suffix}`,`frontLwr.${suffix}`,`frontHorselink.${suffix}`]:[`rearUpr.${suffix}`,`rearLwr.${suffix}`,`rearHorselink.${suffix}`];
    const [a,b,c]=names.map(pos);
    legs[key]={names,front,target:c.clone(),upper:a.distanceTo(b),lower:b.distanceTo(c),ankleQ:byName.get(names[2]).getWorldQuaternion(new T.Quaternion())};
  }
  function setWorldQ(o,q){const parent=o.parent?.getWorldQuaternion(new T.Quaternion())??new T.Quaternion();o.quaternion.copy(parent.invert().multiply(q));scene.updateMatrixWorld(true)}
  function turn(name,axis,angle){if(!angle)return;const o=byName.get(name),q=o.getWorldQuaternion(new T.Quaternion());setWorldQ(o,new T.Quaternion().setFromAxisAngle(axis,angle).multiply(q))}
  function translateRoot(v){const o=byName.get('root'),q=o.parent.getWorldQuaternion(new T.Quaternion()).invert();o.position.add(v.clone().applyQuaternion(q));scene.updateMatrixWorld(true)}
  function rotateToward(name,child,target){const a=pos(name),from=pos(child).sub(a).normalize(),to=target.clone().sub(a).normalize();const q=new T.Quaternion().setFromUnitVectors(from,to);setWorldQ(byName.get(name),q.multiply(byName.get(name).getWorldQuaternion(new T.Quaternion())))}
  function solveLeg(leg,target){
    const [u,m,l]=leg.names,a=pos(u),dvec=target.clone().sub(a);
    const d=Math.max(Math.abs(leg.upper-leg.lower)+.0001,Math.min(leg.upper+leg.lower-.0001,dvec.length()));
    const dir=dvec.normalize(),pole=forward.clone().multiplyScalar(leg.front?-1:1);
    pole.addScaledVector(dir,-pole.dot(dir));if(pole.lengthSq()<1e-8)pole.copy(side);pole.normalize();
    const cos=Math.max(-1,Math.min(1,(leg.upper**2+d*d-leg.lower**2)/(2*leg.upper*d)));
    const knee=a.clone().addScaledVector(dir,leg.upper*cos).addScaledVector(pole,leg.upper*Math.sqrt(1-cos*cos));
    rotateToward(u,m,knee);rotateToward(m,l,a.clone().addScaledVector(dir,d));
    // Keep paws oriented along their original sole plane after bending legs.
    setWorldQ(byName.get(l),leg.ankleQ.clone());
  }
  const pulse=t=>Math.exp(-(((t-.28)/.075)**2))+Math.exp(-(((t-.65)/.075)**2));
  // 애정 동작 (A-3b, shared DOG_LOVE_ACTIONS): wiggle·jumpGreet·belly·chinRest·spin
  const specs={curl:3.6,sleep:4.8,bark:1.2,paw:2.4,sniff:3.2,playBow:2.4,stretch:3,wiggle:1.2,jumpGreet:2.4,belly:3.2,chinRest:3.6,spin:1.6};
  const sm=(a,b,x)=>{const k=Math.max(0,Math.min(1,(x-a)/(b-a)));return k*k*(3-2*k)};
  /** root 를 pivot(월드 점)을 축으로 axis 둘레로 돌린다 (root 관절 자리가 아니라 pivot 이 제자리에 남는다) */
  function turnAbout(pivot,axis,angle){const o=pos('root');turn('root',axis,angle);const moved=o.clone().add(pivot.clone().sub(o).applyAxisAngle(axis,angle));translateRoot(pivot.clone().sub(moved))}
  const durations={};
  for(const [name,duration] of Object.entries(specs)){
    const frames=Math.round(duration*30),times=[],poses=new Map(joints.map(n=>[n,{rotation:[],translation:[],scale:[]}])) ,mouth=[];
    for(let f=0;f<=frames;f++){
      const t=f/frames,phase=TAU*t;
      for(const [n,o] of objects){const r=rest.get(n);o.position.copy(r.p);o.quaternion.copy(r.q);o.scale.copy(r.s)}
      scene.updateMatrixWorld(true);
      const targets=Object.fromEntries(Object.entries(legs).map(([k,l])=>[k,l.target.clone()]));
      let jaw=0;
      if(name==='curl'||name==='sleep'){
        const asleep=name==='sleep';
        translateRoot(new T.Vector3(0,-.100+(asleep?.0015:.002)*Math.sin(phase),0));
        turn('spine2',Y,.10);turn('neck1',Y,.12);
        turn('neck1',X,asleep?.64:.22);turn('neck2',X,asleep?.45:.10);
        turn('head',X,asleep?.18:-.10);turn('head',Z,asleep?-.10:.02*Math.sin(phase));
        // 엎드리기: 서 있을 때 발 자리 근처에 두면 네 발이 몸 밑에 모여 웅크려 선 것처럼 보인다.
        // 앞다리는 어깨에서 앞으로 뻗어 앞발을 바닥에 평평하게 내려놓고(발목 각도는 서기 그대로),
        // 뒷다리는 엉덩이 바로 밑 조금 바깥에 접어 넣는다. 발 높이는 발바닥이 바닥에 닿는 값(실측)
        const mid=pos('hips').add(pos('chest')).multiplyScalar(.5);
        for(const [k,leg] of Object.entries(legs)){
          const top=pos(leg.names[0]),out=Math.sign(top.clone().sub(mid).dot(side)),t=targets[k].copy(top);
          if(leg.front){t.y=.058;t.addScaledVector(forward,.12);}
          else{t.y=.03;t.addScaledVector(forward,-.03).addScaledVector(side,out*.02);}
        }
        turn('tail1',Y,-.65);turn('tail2',Y,-.55);turn('tail4',Y,-.35);
        byName.get('chest').scale.y*=1+.008*Math.sin(phase);
      }else if(name==='paw'){
        const lift=(1-Math.cos(phase))*.5;
        translateRoot(side.clone().multiplyScalar(-.012*lift).add(new T.Vector3(0,-.005*lift,0)));
        targets.FL.y+=.095*lift;targets.FL.addScaledVector(forward,.026*lift);
        turn('head',Z,-.10*lift);turn('tail1',Y,.20*Math.sin(phase*2));
      }else if(name==='sniff'){
        translateRoot(new T.Vector3(0,-.035,0));turn('spine2',side,.12);
        turn('neck1',X,.72);turn('neck2',X,.52);turn('head',X,.12+.035*Math.sin(phase*4));
        turn('head',Y,.10*Math.sin(phase));turn('tail1',Y,.08*Math.sin(phase));
      }else if(name==='playBow'||name==='stretch'){
        const amount=name==='stretch'?(1-Math.cos(phase))*.5:1;
        translateRoot(new T.Vector3(0,.005*amount,0));
        turn('root',side,.35*amount);turn('spine2',side,.15*amount);
        turn('neck1',X,.15*amount);turn('head',X,-.18*amount);
        for(const k of ['FR','FL'])targets[k].addScaledVector(forward,.055*amount);
        turn('tail1',Y,(name==='stretch'?.10:.25)*Math.sin(phase*2));
      }else if(name==='wiggle'){
        // 꼬리를 세게 흔들며 엉덩이까지 좌우로 흔든다 (발은 제자리)
        turn('hips',Y,.20*Math.sin(phase*4));turn('spine2',Y,-.08*Math.sin(phase*4));
        turn('tail1',Y,.9*Math.sin(phase*10));turn('tail2',Y,.35*Math.sin(phase*10-.6));turn('head',Z,.10*Math.sin(phase*4));jaw=.55;
      }else if(name==='jumpGreet'){
        // 뒷발로 서서 앞발을 들고 콩콩: 뒷발 사이를 축으로 몸을 세우고, 앞발은 가슴 앞에 들고, 고개는 사람 쪽으로
        const lift=sm(0,.2,t)*(1-sm(.85,1,t)),bounce=Math.abs(Math.sin(phase*3))*lift;
        const pivot=targets.BL.clone().add(targets.BR).multiplyScalar(.5);
        turnAbout(pivot,side,-.95*lift);translateRoot(new T.Vector3(0,.03*bounce,0));
        for(const k of ['FL','FR']){const top=pos(legs[k].names[0]);targets[k].lerp(top.clone().addScaledVector(forward,.07).add(new T.Vector3(0,-.11,0)),lift)}
        turn('neck1',side,.35*lift);turn('head',side,.15*lift);turn('tail1',Y,.8*Math.sin(phase*9));jaw=.6;
      }else if(name==='belly'){
        // 옆으로 누워 배를 보인다: 몸을 앞뒤 축으로 굴려 등이 바닥 가까이 오게 하고, 다리는 반쯤 굽혀 들고 꼼지락, 얼굴은 위를 본다
        const r=1.7+.12*Math.sin(phase*2),mid=pos('hips').add(pos('chest')).multiplyScalar(.5);
        turnAbout(mid,forward,r);translateRoot(new T.Vector3(0,.13-pos('spine2').y,0));
        for(const [k,leg] of Object.entries(legs)){const top=pos(leg.names[0]);targets[k].copy(top).add(new T.Vector3(0,.04+.015*Math.sin(phase*2+(leg.front?0:1)),0)).addScaledVector(forward,leg.front?.07:-.05)}
        turn('head',forward,-.9);turn('tail1',Y,.6*Math.sin(phase*6));jaw=.55;
      }else if(name==='chinRest'){
        // 엎드려 앞다리를 앞으로 뻗고 그 위에 턱을 괸다 (엎드리기와 같은 몸 높이, 옆으로 틀지 않는다)
        translateRoot(new T.Vector3(0,-.100+.002*Math.sin(phase),0));
        turn('neck1',X,.55);turn('neck2',X,.35);turn('head',X,-.05);
        const mid=pos('hips').add(pos('chest')).multiplyScalar(.5);
        for(const [k,leg] of Object.entries(legs)){
          const top=pos(leg.names[0]),out=Math.sign(top.clone().sub(mid).dot(side)),t=targets[k].copy(top);
          if(leg.front){t.y=.058;t.addScaledVector(forward,.19);}
          else{t.y=.03;t.addScaledVector(forward,-.03).addScaledVector(side,out*.02);}
        }
        turn('tail1',Y,-.65+.12*Math.sin(phase*2));turn('tail2',Y,-.55);turn('tail4',Y,-.35);
      }else if(name==='spin'){
        // 제자리에서 꼬리를 쫓듯 한 바퀴: 몸을 세로축으로 돌리고, 발 자리도 같이 돌리며 발을 차례로 살짝 든다
        const o=pos('root');turn('root',Y,-phase);
        Object.values(legs).forEach((leg,i)=>{const k=Object.keys(legs)[i];targets[k].sub(o).applyAxisAngle(Y,-phase).add(o);targets[k].y+=.025*Math.max(0,Math.sin(phase*4+i*Math.PI/2))});
        turn('tail1',Y,.7*Math.sin(phase*6));jaw=.5;
      }else if(name==='bark'){
        const p=pulse(t);translateRoot(new T.Vector3(0,.006*p,0));
        turn('spine2',side,-.025*p);turn('neck1',X,-.10);
        turn('head',X,-.12+.17*p);turn('tail1',Y,.10*Math.sin(phase*2));jaw=.95*p;
      }
      scene.updateMatrixWorld(true);
      for(const [k,leg] of Object.entries(legs))solveLeg(leg,targets[k]);
      if(name==='paw')turn('frontHorselink.L',side,-.45*(1-Math.cos(phase))*.5);
      // 접힌 뒷다리의 발등(horselink 아래)을 바닥에 눕힌다. 서기 각도 그대로면 발끝이 바닥을 5cm 뚫는다
      if(name==='curl'||name==='sleep'||name==='chinRest')for(const leg of Object.values(legs))if(!leg.front)turn(leg.names[2],side,-1.3);
      for(const n of joints){const o=objects.get(n),p=poses.get(n);p.rotation.push(...o.quaternion.toArray());p.translation.push(...o.position.toArray());p.scale.push(...o.scale.toArray())}
      times.push(duration*t);mouth.push(jaw);
    }
    const animation=doc.createAnimation(name),input=floatAccessor('','SCALAR',times);
    for(const [node,values] of poses)for(const path of ['rotation','translation','scale']){
      const sampler=doc.createAnimationSampler().setInput(input).setOutput(floatAccessor('',path==='rotation'?'VEC4':'VEC3',values[path])).setInterpolation('LINEAR');
      animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
    }
    weightChannel(animation,bodyNode,times,mouth);
    if(name==='sleep')weightChannel(animation,lidNode,[0,duration],[0,0,0,1,0,0,0,1]);
    // 턱 괴고 쉴 때는 눈을 반쯤 감는다
    if(name==='chinRest')weightChannel(animation,lidNode,[0,duration],[0,1,0,0,0,1,0,0]);
    durations[name]=duration;
  }
  return {method:'local keyframes and two-bone leg IK',meshyCredits:0,durations};
}
