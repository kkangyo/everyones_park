// 애정 동작 9개 (A-3b, shared CAT_LOVE_ACTIONS) — Meshy 사족 리그 고양이(삼색이·고등어·브리티시) 굽기 스크립트가 같이 쓴다.
// 각 스크립트의 자세 도우미(base·sitPose·loafBody·frontLeg·rearLeg·mirrorRightRear)를 받아, 그 고양이 비율에 맞춘 자세를 만든다.
// 앉은 앞발 위치는 고정값 대신 그 고양이의 sitPose 결과에서 잰다 (어깨 구조가 고양이마다 다르다).
// 여러 시점 렌더·발 측정으로 확인한 원칙: 몸을 기울이거나 굴린 뒤에는 발 위치뿐 아니라 발바닥 방향까지 다시 디디고(frontLeg/rearLeg),
// 굴린 자세에서는 꼬리를 바닥에 눕혀 바닥 맞추기가 꼬리 끝을 기준으로 잡지 않게 한다.

/** 눈꺼풀(Blink 모프)을 스스로 움직이는 애정 클립 */
export const LOVE_LID_CLIPS = ['purrSit', 'slowBlink', 'knead'];
/** 앉은 꼬리 살랑(seatedTail)을 얹는 애정 클립 */
export const LOVE_SEATED = ['purrSit', 'slowBlink', 'knead', 'headBump'];

/**
 * tune: 고양이마다 덩치가 달라 다르게 둘 값.
 *   rear: 상체 들기 각도 배율 (통통하고 앞다리가 짧은 브리티시는 덜 든다), roll: 뒹굴 때 몸을 굴리는 각도(라디안, 1.55 ≈ 등이 바닥)
 */
export function loveClips({ rig, THREE, SRC, FPS, base, sitPose, loafBody, frontLeg, rearLeg, mirrorRightRear, feet, pawRest, sm }, tune = {}) {
  const REAR = tune.rear ?? 1, ROLL = tune.roll ?? 1.55;
  const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0), FWD = new THREE.Vector3(0, 0, 1);
  const T = (v) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
  const rotateRoot = (pivot, m) => rig.setRootWorld(T(pivot).multiply(m).multiply(T(pivot.clone().negate())).multiply(rig.byName.get('root').matrixWorld));
  const hipsMid = () => rig.world('rearUpr.L').add(rig.world('rearUpr.R')).multiplyScalar(.5);
  // 몸 비율 기준 길이 (엉덩이 관절 → 가슴). 삼색이 약 0.38. 고양이마다 덩치가 달라 앞발 드는 자리 같은 거리는 이 길이에 비례시킨다
  const bodyLen = () => hipsMid().distanceTo(rig.world('chest'));
  // 지금 자세의 앞발목 방향 (앉은 자세의 발바닥 방향은 고양이마다 서 있을 때와 달라, 앉은 동작에서 앞발을 다시 디딜 때 이걸 쓴다)
  const wristQ = () => Object.fromEntries(['L', 'R'].map((s) => [s, rig.byName.get('frontHorselink.' + s).getWorldQuaternion(new THREE.Quaternion())]));
  // 관절 name 에서 child 로 가는 뼈가 월드 방향 dir 을 보게 돌린다
  function aimWorld(name, child, dir) {
    const d = rig.world(child).sub(rig.world(name)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(d, dir.clone().normalize());
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w))); if (angle < 1e-4) return;
    const axis = new THREE.Vector3(q.x, q.y, q.z).normalize().multiplyScalar(Math.sign(q.w) || 1);
    rig.turnWorld(name, axis, angle);
  }
  // 꼬리를 곧게 세우고 끝을 앞으로 살짝 만다 (반가울 때). 걸음에 맞춰 끝이 조금 흔들린다
  function tailUp(k, a = 1) {
    rig.turn('tail_01', 1.15 * a); rig.turn('tail1', -0.12 * a); rig.turn('tail2', -0.25 * a + 0.06 * Math.sin(k * TAU)); rig.turn('tail3', -0.45 * a + 0.1 * Math.sin(k * TAU));
  }
  return {
    // 꼬리 세우고 걷기: 걷기 그대로 꼬리를 곧게 세우고 끝만 앞으로 살짝 말며, 고개를 조금 든다
    tailUpWalk: [SRC.walk.dur, (k) => { base(SRC.walk, k * SRC.walk.dur); tailUp(k); rig.turn('head', -0.1); }],
    // 냐옹하며 종종걸음: 걷기를 빠르게(0.65배 길이) 돌리고 꼬리를 세운 채 고개를 들어 두 번 운다.
    // 원본 걷기와 같은 프레임 수로 구워, 프레임 사이 보간에 발이 바닥을 파고들지 않게 한다
    trotMeow: [SRC.walk.dur * 0.65, (k) => {
      base(SRC.walk, k * SRC.walk.dur); tailUp(k); rig.turn('neck1', -0.1); rig.turn('head', -0.18);
      return { mouth: 0.9 * (Math.exp(-(((k - 0.2) / 0.08) ** 2)) + Math.exp(-(((k - 0.7) / 0.08) ** 2))) };
    }, FPS / 0.65],
    // 몸 비비기: 선 채로 발은 디딘 자리에 두고, 몸통을 옆(사람 다리 쪽)으로 기울여 밀고 볼·머리를 옆으로 문지른다. 꼬리는 세워 감는다
    rub: [2.4, (k) => {
      base(SRC.idle, 0); const targets = feet(), w = 0.5 - 0.5 * Math.cos(k * TAU);
      rig.turnWorld('hips', FWD, 0.2 * w); rig.turnWorld('chest', FWD, 0.3 * w);
      rig.turnWorld('neck1', UP, 0.45 * w); rig.turnWorld('head', FWD, 0.45 * w); rig.turnWorld('head', SIDE, -0.1 * w);
      // 발은 디딘 자리에, 발바닥은 바닥과 평평하게 (위치만 맞추면 몸을 기울인 만큼 발이 비틀려 발바닥이 보인다)
      for (const s of ['L', 'R']) { frontLeg(s, targets['front.' + s]); rearLeg(s, targets['rear.' + s]); }
      tailUp(k, 1.35);
    }],
    // 상체 들어 냐옹: 앉은 자세에서 엉덩이를 축으로 상체를 세우고 앞발을 가슴 앞에 모아 들고, 고개를 들어 사람 얼굴 쪽으로 운다
    rearMeow: [2.2, (k) => {
      sitPose(0); const lift = 0.55 * REAR * sm(0, 0.25, k) * (1 - sm(0.8, 1, k)), sat = feet(), satQ = wristQ(), len = bodyLen();
      const rearQ = Object.fromEntries(['L', 'R'].map((s) => [s, rig.byName.get('rearHorselink.' + s).getWorldQuaternion(new THREE.Quaternion())]));
      const pivot = hipsMid();
      rotateRoot(pivot, new THREE.Matrix4().makeRotationX(-0.8 * lift));
      // 뒷발도 앉았을 때 발목 방향으로 (서 있을 때 방향으로 디디면 발바닥이 바닥을 파고들어 바닥 맞추기가 몸을 띄운다).
      // 삼색이 같은 두 관절 IK 스크립트는 네 번째 인자를 쓰지 않고 자기 발 방향을 쓴다
      for (const s of ['L', 'R']) rearLeg(s, sat['rear.' + s], undefined, rearQ[s]);
      mirrorRightRear(pivot.x);
      const c = rig.world('chest');
      for (const s of ['L', 'R']) {
        // 앞발은 바닥에서 떼어 가슴 앞으로 들고, 발목을 접어 발바닥이 아래·앞을 보게 한다
        const paw = satQ[s].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(SIDE, 1.6 * lift));
        // 가슴 앞 몸길이의 0.45 (덩치 큰 브리티시는 더 앞으로 내야 앞발이 가슴에 묻히지 않는다)
        const held = new THREE.Vector3(c.x + (s === 'L' ? 1 : -1) * 0.12 * len, c.y - 0.18 * len, c.z + 0.45 * len);
        frontLeg(s, sat['front.' + s].clone().lerp(held, lift / (0.55 * REAR)), new THREE.Vector3(0, -1, 0.4).normalize(), paw);
      }
      rig.turn('neck1', -0.25 * lift); rig.turn('head', -0.4 * lift);
      return { mouth: 0.9 * (Math.exp(-(((k - 0.42) / 0.07) ** 2)) + Math.exp(-(((k - 0.6) / 0.08) ** 2))) };
    }],
    // 골골송: 앉아서 눈을 거의 감고(눈꺼풀은 loveLids) 숨쉬듯 몸을 잘게 들썩이며 고개를 천천히 기울인다. 앞발은 그 자리에
    purrSit: [3, (k) => {
      sitPose(k * 3); const fore = feet(), satQ = wristQ();
      rig.turn('spine2', -0.012 * Math.sin(k * TAU * 9)); rig.turn('chest', 0.01 * Math.sin(k * TAU * 9));
      for (const s of ['L', 'R']) frontLeg(s, fore['front.' + s], undefined, satQ[s]);
      rig.turnWorld('neck1', SIDE, 0.06); rig.turn('head', 0, 0.05 * Math.sin(k * TAU), 0.12 * Math.sin(k * TAU));
    }],
    // 천천히 눈 깜빡이기: 앉아서 사람을 보며 눈을 천천히 감았다 뜬다. 감을 때 고개를 살짝 숙인다
    slowBlink: [3, (k) => { sitPose(k * 3); const d = sm(0.18, 0.35, k) * (1 - sm(0.55, 0.72, k)); rig.turnWorld('head', SIDE, 0.08 * d); }],
    // 꾹꾹이: 앉아서 앞발을 번갈아 들었다 눌러 바닥을 주무른다. 눈은 반쯤 감는다
    knead: [2, (k) => {
      sitPose(0); const sat = feet(), satQ = wristQ();
      for (const s of ['L', 'R']) {
        const up = Math.max(0, Math.sin(k * TAU * 2 + (s === 'L' ? 0 : Math.PI)));
        frontLeg(s, sat['front.' + s].clone().add(new THREE.Vector3(0, 0.09 * up, 0.045 * up)), undefined, satQ[s]);
      }
      rig.turnWorld('head', SIDE, 0.06);
    }],
    // 머리 박치기: 앉아서 고개를 앞·위로 두 번 밀어 손에 머리를 비빈다
    headBump: [1.6, (k) => {
      sitPose(k * 1.6); const b = Math.exp(-(((k - 0.28) / 0.1) ** 2)) + Math.exp(-(((k - 0.68) / 0.1) ** 2));
      rig.turnWorld('neck_01', SIDE, -0.2 * b); rig.turnWorld('neck1', SIDE, -0.3 * b); rig.turn('head', 0.35 * b, 0, 0.2 * b);
    }],
    // 배 보이며 뒹굴기: 식빵 몸에서 몸통을 앞뒤 축으로 옆으로 굴려 배를 보이고, 앞발은 가슴 앞에 말아 들며 몸을 좌우로 흔든다
    roll: [3.2, (k) => {
      loafBody(0); const h = hipsMid(), c = rig.world('chest');
      const axis = c.clone().sub(h).normalize(), a = ROLL + 0.3 * Math.sin(k * TAU * 2);
      rotateRoot(h.clone().lerp(c, 0.5), new THREE.Matrix4().makeRotationAxis(axis, a));
      rig.turnWorld('head', axis, -0.9); rig.turnWorld('head', UP, -0.25);
      for (const s of ['L', 'R']) rig.turnWorld('frontLwr.' + s, SIDE, -0.5);
      // 꼬리는 바닥을 따라 뒤로 눕혀 옆으로 감는다 (굴린 몸을 따라가면 꼬리가 바닥으로 늘어져 몸이 뜨거나, 굵은 꼬리가 몸 위로 솟는다)
      const back = axis.clone().negate().setY(0).normalize(), wag = 0.3 * Math.sin(k * TAU * 2);
      // 꼬리 마디 수가 고양이마다 달라(노르웨이 숲은 더 길다) tail_01 부터 끝까지 이어진 꼬리 관절을 모두 눕힌다
      const tail = ['tail_01'];
      for (;;) { const next = rig.byName.get(tail.at(-1)).children.find((c) => /tail/i.test(c.name) && rig.byName.has(c.name)); if (!next) break; tail.push(next.name); }
      tail.slice(0, -1).map((n, i) => [n, tail[i + 1]]).forEach(([n, ch], i) => {
        // 첫 마디만 바닥 쪽으로 내리고 나머지는 수평 (긴 꼬리 끝이 먼저 바닥에 닿아 몸을 띄우지 않게)
        aimWorld(n, ch, back.clone().applyAxisAngle(UP, wag + Math.min(0.25 * (i + 1), 1.2)).setY(i ? 0 : -0.45));
      });
      return { ground: 'snap' };
    }],
  };
}

/** 애정 클립의 눈꺼풀 (Blink25·50·75·100 모프 무게): 골골송은 거의, 꾹꾹이는 반쯤 감고, 천천히 깜빡이기는 단계마다 천천히 감았다 뜬다 */
export function loveLids(weightChannel, lidOf, lidNode, CLIPS) {
  weightChannel(lidOf('purrSit'), lidNode, [0, CLIPS.purrSit[0]], [0, 0, 1, 0, 0, 0, 1, 0]);
  weightChannel(lidOf('knead'), lidNode, [0, CLIPS.knead[0]], [0, 1, 0, 0, 0, 1, 0, 0]);
  const d = CLIPS.slowBlink[0], at = [0, .18, .23, .28, .33, .55, .6, .66, .72, 1].map((t) => t * d);
  weightChannel(lidOf('slowBlink'), lidNode, at, [0,0,0,0, 0,0,0,0, 1,0,0,0, 0,1,0,0, 0,0,0,1, 0,0,0,1, 0,1,0,0, 1,0,0,0, 0,0,0,0, 0,0,0,0]);
}
