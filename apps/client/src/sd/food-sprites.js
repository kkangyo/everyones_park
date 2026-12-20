import { createFoodModels } from "./food-models.js";
import { loadGlbFoods } from "./food-glb.js";
import { createPeanutBread } from "./peanut-bread.js";
import { loadMeshyTrays } from "./meshy-trays.js";

// HD sheets contain three square consumption frames. Keep their shared grip
// instead of trimming each frame, so a bite never shifts the food in the hand.
const FRAME = 128, GRIP_ROW = 96, SIZE = 0.36, ALPHA = 40;
// 카메라를 향해 서는 음식 판이 소매·패딩 안으로 파고들지 않도록 렌더링 깊이만 보정한다.
const TWO_HAND_CLEARANCE = 0.22;
// 그린 단계 사이를 몇 입으로 나눌지. 한 입마다 다음 단계 그림이 위에서부터 조금씩 드러난다
export const BITES = 6;
// 이보다 좁은 줄은 꼬치·껍질 끝이라 베어 먹는 자리가 아니다 (px)
const WIDE = 14;
// 테두리를 입에 대는 것: 음료처럼 상자·봉투째 입에 대고, 안에 든 것이 줄어든다
const RIM = new Set(["tteokbokki", "sundae", "twigim", "ttangkongppang", "gunbam"]);
// 마지막 단계에서 어디까지 먹어 내려가는지(그림의 줄, px): 포장지·꼬치 손잡이는 남긴다.
// 없는 메뉴는 마지막 단계 그림 그대로 (음료·상자에 든 것, 위부터 먹으면 꼬리가 먼저 없어지는 붕어빵)
const LAST_BITE = { goguma: 82, dakkochi: 88, eomuk: 80, "hotteok-honey": 70, "hotteok-seed": 70, gyeranppang: 88 };

/** 단계마다 먹는 끝(가장 위의 넓은 줄)과, 다음 단계로 넘어가며 먹혀 내려가는 줄 범위를 잰다 */
function analyse(data, rim, lastTo) {
  const px = (s, x, y) => ((y * FRAME * 3) + s * FRAME + x) * 4;
  const width = (s, y) => { let n = 0; for (let x = 0; x < FRAME; x++) if (data[px(s, x, y) + 3] > ALPHA) n++; return n; };
  const first = (s, min) => { for (let y = 0; y < FRAME; y++) if (width(s, y) >= min) return y; return GRIP_ROW; };
  const diff = (a, b, y) => {
    let n = 0;
    for (let x = 0; x < FRAME; x++) {
      const i = px(a, x, y), j = px(b, x, y), aa = data[i + 3], ab = data[j + 3];
      if (Math.abs(aa - ab) > 60 || (aa > ALPHA && Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]) > 90)) n++;
    }
    return n >= 3;
  };
  const stages = [0, 1, 2].map((s) => ({ top: first(s, 1), edible: first(s, WIDE) }));
  const segments = [0, 1].map((s) => {
    let from = 0; while (from < FRAME - 1 && !diff(s, s + 1, from)) from++;
    let to = FRAME - 1; while (to > from && !diff(s, s + 1, to)) to--;
    return { from, to: rim ? to : Math.max(from, stages[s + 1].edible), next: s + 1 };
  });
  // 마지막 단계는 남은 것을 포장지·손잡이 위까지 먹어 들어간다. 위로 솟은 꼬치는 남긴다
  if (lastTo) {
    const { top, edible } = stages[2], stick = new Set();
    if (edible - top >= 8) for (let y = top; y < edible; y++) for (let x = 0; x < FRAME; x++) if (data[px(2, x, y) + 3] > ALPHA) stick.add(x);
    segments.push({ from: edible, to: Math.max(edible, lastTo), next: -1, stick });
  }
  return { stages, segments, px, rim };
}

export async function loadFoodSprites(THREE, menu) {
  const [peanuts, glb, trays] = await Promise.all([createPeanutBread(THREE), loadGlbFoods(THREE), loadMeshyTrays(THREE)]);
  const models = createFoodModels(THREE, peanuts, trays);
  const loader = new THREE.TextureLoader();
  const sheets = new Map(await Promise.all([...menu.keys()].map(async (id) => {
    const texture = await loader.loadAsync(`/sprites/food-hd/${id}.png`);
    const image = texture.image;
    texture.dispose(); // Only the cropped frames will be uploaded to the GPU.
    if (image.width !== FRAME * 3 || image.height !== FRAME) throw new Error(`Invalid food sheet: ${id}`);
    const canvas = document.createElement("canvas");
    canvas.width = FRAME * 3; canvas.height = FRAME;
    const g = canvas.getContext("2d"); g.drawImage(image, 0, 0);
    const data = g.getImageData(0, 0, FRAME * 3, FRAME).data;
    return [id, { data, ...analyse(data, menu.get(id).kind === "drink" || RIM.has(id), LAST_BITE[id]) }];
  })));
  const check = (id, stage, sub) => {
    const sheet = sheets.get(id);
    if (!sheet || !Number.isInteger(stage) || stage < 0 || stage > 2) throw new Error(`Invalid food frame: ${id}:${stage}`);
    return [sheet, sheet.segments[stage] ? Math.min(BITES - 1, Math.max(0, Math.floor(sub) || 0)) : 0];
  };
  // 먹혀 내려간 줄(px). 한 입 자국은 둥글게 파인다
  const cutRow = (seg, sub) => seg.from + ((seg.to - seg.from) * sub) / BITES;
  const materials = new Map();
  const eye = new THREE.Vector3(), at = new THREE.Vector3(), head = new THREE.Vector3();
  function buildFood(id, stage, sub = 0) {
    if (glb.has(id)) return glb.build(id, stage, sub);
    if (models.has(id)) return models.build(id, stage, sub);
    const [sheet, n] = check(id, stage, sub), key = n ? `${id}:${stage}.${n}` : `${id}:${stage}`;
    if (!materials.has(key)) {
      // Separate canvases avoid atlas-edge bleeding when the camera zooms out.
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = FRAME;
      const g = canvas.getContext("2d"), out = g.createImageData(FRAME, FRAME), { data, px } = sheet;
      const seg = sheet.segments[stage], cut = n ? cutRow(seg, n) : -1, depth = Math.min(6, cut - seg?.from);
      for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) {
        // 위쪽(먹은 자리)은 다음 단계 그림, 아래는 지금 단계 그림
        const dx = (((x + n * 7) % 18) + 18) % 18 - 9, edge = sheet.rim ? cut : cut + depth * Math.sqrt(Math.max(0, 1 - (dx / 9) ** 2));
        let src = px(stage, x, y);
        if (y < edge) src = seg.next >= 0 ? px(seg.next, x, y) : seg.stick.has(x) ? src : -1;
        if (src >= 0) for (let k = 0; k < 4; k++) out.data[(y * FRAME + x) * 4 + k] = data[src + k];
      }
      g.putImageData(out, 0, 0);
      const map = new THREE.CanvasTexture(canvas);
      map.encoding = THREE.LinearEncoding; // Same color handling as the dolls.
      map.magFilter = THREE.LinearFilter;
      materials.set(key, new THREE.SpriteMaterial({ map, transparent: true, alphaTest: 0.05, depthWrite: false, toneMapped: false }));
    }
    const sprite = new THREE.Sprite(materials.get(key));
    sprite.name = `food-${key}`;
    sprite.center.set(0.5, 0.25); // Source grip (6,9) in a 12×12 frame; Y is up.
    sprite.scale.set(SIZE, SIZE, 1);
    const twoHands = menu.get(id).handsRequired === 2;
    const heldMatrix = new THREE.Matrix4(), towardCamera = new THREE.Vector3(), heldScale = new THREE.Vector3();
    // The sprite faces the camera, so at the mouth its top leans back into the
    // big head. While the anchor marks a face, draw over it only when the food
    // is nearer the camera than the head; from behind the head still hides it.
    sprite.onBeforeRender = (renderer, scene, camera) => {
      if (twoHands) {
        // 손의 부착점은 그대로 두고, 화면상 위치·크기를 유지하며 판을 카메라 쪽으로 뺀다.
        // 깊이 검사는 유지하므로 벽이나 뒤쪽 몸통을 뚫고 그려지지 않는다.
        heldMatrix.copy(sprite.matrixWorld);
        at.setFromMatrixPosition(heldMatrix); camera.getWorldPosition(eye);
        const distance = eye.distanceTo(at), clearance = Math.min(TWO_HAND_CLEARANCE, distance * 0.1);
        const scale = camera.isPerspectiveCamera ? (distance - clearance) / distance : 1;
        if (camera.isPerspectiveCamera) towardCamera.subVectors(eye, at).normalize();
        else camera.getWorldDirection(towardCamera).negate();
        sprite.matrixWorld.scale(heldScale.setScalar(scale));
        sprite.matrixWorld.setPosition(at.addScaledVector(towardCamera, clearance));
        sprite.material.depthTest = true;
        return;
      }
      const face = sprite.parent?.userData.face;
      if (!face) return;
      camera.getWorldPosition(eye); sprite.getWorldPosition(at); face.getWorldPosition(head);
      sprite.material.depthTest = at.distanceTo(eye) > head.distanceTo(eye) - 0.05;
    };
    sprite.onAfterRender = () => {
      if (twoHands) sprite.matrixWorld.copy(heldMatrix);
      sprite.material.depthTest = true;
    };
    return sprite;
  }
  /** 손(쥔 자리)에서 입에 닿을 끝까지의 높이(m): 음식은 남은 것의 맨 위, 음료·상자는 테두리 */
  buildFood.picked = (id, half = 0) => models.picked(id, half);
  buildFood.rimRadius = (id) => glb.rimRadius(id);
  buildFood.pickedReach = (id) => models.pickedReach(id);
  buildFood.pickedHeight = (id) => models.pickedHeight(id);
  buildFood.tip = (id, stage, sub = 0) => {
    if (glb.has(id)) return glb.tip(id, stage, sub);
    if (models.has(id)) return models.tip(id, stage, sub);
    const [sheet, n] = check(id, stage, sub), seg = sheet.segments[stage];
    const row = sheet.rim ? sheet.stages[stage].top : Math.max(sheet.stages[stage].edible, n ? cutRow(seg, n) : 0);
    return ((FRAME - row) / FRAME - 0.25) * SIZE;
  };
  return buildFood;
}
