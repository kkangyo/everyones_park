import { DOG_COATS, DOG_ACTIONS } from "@park/shared";
import { addOutline } from "./outline.js";

export async function loadDogs(THREE) {
  const sources = new Map();
  await Promise.all(Object.entries(DOG_COATS).map(([key, value]) => [key, value.asset]).map(async ([coat, url]) => {
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const gltf = await loader.loadAsync(url);
    for (const name of DOG_ACTIONS) {
      if (!gltf.animations.some((clip) => clip.name === name)) throw new Error(`${url}: missing dog animation ${name}`);
    }
    // The park renderer uses LinearEncoding for its existing toon materials.
    // Keep these standard glTF materials in sRGB in both the park and review renderers.
    const materials = new Set();
    gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
    });
    for (const material of materials) {
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <encodings_fragment>", "gl_FragColor = LinearTosRGB(gl_FragColor);");
      };
      material.customProgramCacheKey = () => "park-puppy-srgb-v2";
    }
    sources.set(coat, gltf);
  }));
  return {
    create(coat) {
      const source = sources.get(coat);
      if (!source) throw new Error(`Unknown dog asset: ${coat}`);
      const root = new THREE.Group(), asset = THREE.SkeletonUtils.clone(source.scene);
      root.userData.coat = coat; root.userData.dog = true;
      asset.scale.setScalar(1.25); root.add(asset);
      asset.traverse((mesh) => { if (mesh.isMesh) { mesh.castShadow = mesh.receiveShadow = true; if (mesh.isSkinnedMesh) mesh.frustumCulled = false; } });
      // 털 재질(몸·얼굴·귀·다리·꼬리)에만 고양이와 같은 외곽선을 두른다. 눈·코·입까지 두르면 얼굴이 시커메진다
      addOutline(THREE, asset, (mesh) => mesh.material.name === "Sculpted painted fur");
      const mixer = new THREE.AnimationMixer(asset), actions = new Map();
      for (const clip of source.animations) {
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
