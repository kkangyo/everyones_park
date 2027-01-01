import { addOutline } from "./outline.js";

// GLB 고양이의 메시·재질·애니메이션을 불러온다.
// 치즈(ginger)는 Meshy 로 만든 치즈 태비에 동작을 구워 넣은 GLB (scripts/build-tabby-cat-assets.mjs).
const CAT_ASSETS = {
  // 외곽선은 털 재질(몸·얼굴·발·꼬리)에만 두른다. 눈·수염까지 두르면 얼굴이 시커메지고, 얇은 판인 귀는 뒤에서 껍질이 검은 삼각형으로 비친다
  // 승인된 새 고양이 3종(scripts/build-cute-cat-game-assets.mjs): 고등어 태비의 25개 동작을 옮겨 오고, 그려진 눈 위에 눈꺼풀을 더한 GLB. 키가 고등어와 같다
  tuxedo: { url: "/models/cat-tuxedo.glb?v=cute-3", scale: 1.1, srgb: true, outline: "Tuxedo socks fur", blink: true },
  "silver-shaded": { url: "/models/cat-silver-shaded.glb?v=cute-3", scale: 1.1, srgb: true, outline: "Silver mochi fur", blink: true },
  "cocoa-bicolor": { url: "/models/cat-cocoa-bicolor.glb?v=cute-3", scale: 1.1, srgb: true, outline: "Cocoa bicolor fur", blink: true },
  // 텍스처를 쓰는 표준 glTF 재질이라 강아지(dog.js)처럼 sRGB 로 내보낸다
  // 실사 비율이라 SD 고양이보다 날씬하고 머리가 작아, 키는 조금 크더라도 몸통 폭(약 0.31)이 비슷해 보이게 키운다
  // 실사 텍스처라 공원 바닥에 묻혀 보여, SD 인형처럼 검은 외곽선을 두른다
  ginger: { url: "/models/cat-orange-tabby.glb?v=love-2", scale: 1.55, srgb: true, outline: true },
  // 노르웨이 숲(scripts/build-norwegian-forest-cat-assets.mjs): Meshy 사족 리그에 16개 동작·눈 깜박임·입 벌림을 구운 GLB.
  // 털이 풍성해 몸통 폭이 다른 고양이보다 넓으니, 서 있는 키(약 0.8)를 치즈 태비와 비슷하게 맞춘다. 눈꺼풀은 외곽선에서 뺀다
  "norwegian-forest": { url: "/models/cat-norwegian-forest.glb?v=love-1", scale: 1.15, srgb: true, outline: "Norwegian forest fur", blink: true },
  "british-shorthair": { url: "/models/cat-british-shorthair.glb?v=love-2", scale: 1.1, srgb: true, outline: "British shorthair fur", blink: true },
  // 고등어 태비(scripts/build-mackerel-tabby-cat-assets.mjs): 브리티시 쇼트헤어와 같은 방식으로 구운 회색 새끼 고양이. 키가 버터와 같다
  tabby: { url: "/models/cat-mackerel-tabby.glb?v=love-2", scale: 1.1, srgb: true, outline: "Mackerel tabby fur", blink: true },
  // 삼색이(scripts/build-calico-cat-assets.mjs): 고등어와 같은 방식. 눈꺼풀은 털색이 다른 두 눈 둘레에 맞춘 재질 두 개라 외곽선에서 뺀다
  calico: { url: "/models/cat-calico.glb?v=love-4", scale: 1.1, srgb: true, outline: "Calico fur", blink: true },
};

/** 눈꺼풀(Blink 모프)을 스스로 움직이는 클립 */
const LID_CLIPS = ["sleep", "purrSit", "slowBlink", "knead"];

export async function loadCats(THREE) {
  const sources = new Map();
  await Promise.all(Object.entries(CAT_ASSETS).map(async ([coat, { url, srgb, blink, requiredClips }]) => {
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const gltf = await loader.loadAsync(url);
    for (const name of requiredClips ?? ["stand", "walk", "run", "sit", "loaf", "sleep", "groom", "stretch", "meow", "hop", "hiss", "hissWalk", "hissBackstep", "backstep", ...(blink ? ["eat", "petted", "blink"] : [])]) {
      if (!gltf.animations.some((clip) => clip.name === name)) throw new Error(`${url}: missing cat animation ${name}`);
    }
    if (srgb) gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace("#include <encodings_fragment>", "gl_FragColor = LinearTosRGB(gl_FragColor);");
        };
        material.customProgramCacheKey = () => "park-cat-srgb-v1";
      }
    });
    sources.set(coat, gltf);
  }));
  return {
    has: (coat) => sources.has(coat),
    create(coat) {
      const source = sources.get(coat);
      if (!source) throw new Error(`Unknown cat asset: ${coat}`);
      const root = new THREE.Group(), asset = THREE.SkeletonUtils.clone(source.scene);
      root.userData.coat = coat;
      asset.scale.setScalar(CAT_ASSETS[coat].scale); root.add(asset);
      asset.traverse((mesh) => { if (mesh.isMesh) { mesh.castShadow = mesh.receiveShadow = true; if (mesh.isSkinnedMesh) mesh.frustumCulled = false; } });
      const want = CAT_ASSETS[coat].outline;
      if (want) addOutline(THREE, asset, (mesh) => want === true || (mesh.material.name === want && !mesh.name.startsWith("Ear")));
      const mixer = new THREE.AnimationMixer(asset), actions = new Map();
      let blink = null;
      for (const clip of source.animations) {
        // 눈 깜박임은 몸 동작과 따로 계속 돈다. 고양이마다 박자가 겹치지 않게 시작점을 흩는다
        if (clip.name === "blink") { blink = mixer.clipAction(clip); blink.play(); blink.time = Math.random() * clip.duration; continue; }
        const action = mixer.clipAction(clip); action.play(); action.setEffectiveWeight(clip.name === "stand" ? 1 : 0);
        actions.set(clip.name, action);
      }
      let current = "stand";
      return {
        root, asset, gltf: true, clips: source.animations.map((clip) => clip.name),
        update(name, dt) {
          if (!actions.has(name)) name = "stand";
          if (current !== name) { current = name; actions.get(name).reset().play(); }
          const blend = 1 - Math.exp(-dt * 12);
          for (const [key, action] of actions) {
            const weight = action.getEffectiveWeight() + ((key === current ? 1 : 0) - action.getEffectiveWeight()) * blend;
            action.enabled = key === current || weight > .0001; action.setEffectiveWeight(weight);
          }
          if (blink) {
            // 잠자기·골골송·눈 깜빡이기·꾹꾹이 클립은 눈꺼풀을 스스로 움직인다. 전환 동안 깜박임을 그 클립 비중만큼 줄인다
            const weight = 1 - Math.min(1, LID_CLIPS.reduce((sum, name) => sum + (actions.get(name)?.getEffectiveWeight() ?? 0), 0));
            blink.enabled = weight > .0001; blink.setEffectiveWeight(weight);
          }
          mixer.update(dt);
        },
        dispose() {
          mixer.stopAllAction(); mixer.uncacheRoot(asset);
          const skeletons = new Set(); asset.traverse((mesh) => { if (mesh.isSkinnedMesh) skeletons.add(mesh.skeleton); });
          skeletons.forEach((skeleton) => skeleton.dispose());
        },
      };
    },
  };
}
