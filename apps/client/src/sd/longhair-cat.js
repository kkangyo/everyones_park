// 장모 고양이는 별도로 제작한 GLB 메시·재질·애니메이션을 그대로 불러온다.
const LONGHAIR_ASSETS = {
  "silver-longhair": "/models/longhair-cat-silver.glb",
  "cream-longhair": "/models/longhair-cat-cream.glb",
};

export async function loadLonghairCats(THREE) {
  const sources = new Map();
  await Promise.all(Object.entries(LONGHAIR_ASSETS).map(async ([coat, url]) => {
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const gltf = await loader.loadAsync(url);
    for (const name of ["stand", "walk", "run", "sit", "loaf", "sleep", "groom", "stretch", "meow", "hop", "hiss", "hissWalk", "hissBackstep", "backstep"]) {
      if (!gltf.animations.some((clip) => clip.name === name)) throw new Error(`${url}: missing cat animation ${name}`);
    }
    sources.set(coat, gltf);
  }));
  return {
    create(coat) {
      const source = sources.get(coat);
      if (!source) throw new Error(`Unknown longhair cat asset: ${coat}`);
      const root = new THREE.Group(), asset = THREE.SkeletonUtils.clone(source.scene);
      root.userData.coat = coat; root.userData.longhair = true;
      asset.scale.setScalar(1.12); root.add(asset);
      asset.traverse((mesh) => { if (mesh.isMesh) { mesh.castShadow = mesh.receiveShadow = true; if (mesh.isSkinnedMesh) mesh.frustumCulled = false; } });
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
