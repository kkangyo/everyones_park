import { DOG_COATS, DOG_ACTIONS, dogActionFor } from "@park/shared";
import { addOutline } from "./outline.js";

export async function loadDogs(THREE) {
  const sources = new Map();
  await Promise.all(Object.entries(DOG_COATS).map(([key, value]) => [key, value.asset]).map(async ([coat, url]) => {
    const loader = new THREE.GLTFLoader();
    if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const gltf = await loader.loadAsync(`${url}?v=webp-1`);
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
      const settings = DOG_COATS[coat];
      const root = new THREE.Group(), asset = THREE.SkeletonUtils.clone(source.scene);
      root.userData.coat = coat; root.userData.dog = true;
      asset.scale.setScalar(settings.scale ?? 1.25);
      asset.rotation.y = settings.yaw ?? 0;
      root.add(asset);
      asset.traverse((mesh) => { if (mesh.isMesh) { mesh.castShadow = mesh.receiveShadow = true; if (mesh.isSkinnedMesh) mesh.frustumCulled = false; } });
      // 털 재질(몸·얼굴·귀·다리·꼬리)에만 고양이와 같은 외곽선을 두른다. 눈·코·입까지 두르면 얼굴이 시커메진다
      addOutline(THREE, asset, (mesh) => mesh.material.name === "Sculpted painted fur");
      const mixer = new THREE.AnimationMixer(asset), actions = new Map();
      let blink = null;
      for (const clip of source.animations) {
        if (clip.name === "blink") {
          blink = mixer.clipAction(clip); blink.play(); blink.time = Math.random() * clip.duration;
          continue;
        }
        const action = mixer.clipAction(clip); action.play(); action.setEffectiveWeight(clip.name === "stand" ? 1 : 0);
        actions.set(clip.name, action);
      }
      if (settings.blink && !blink) throw new Error(`Missing blink animation for ${coat}`);
      // This puppy's reference face looks sideways relative to its body.
      // Turn the whole neck chain, including the eyes and ears, to compensate.
      const neck = settings.headYaw ? asset.getObjectByName("neck1") : null;
      const animatedNeck = neck?.quaternion.clone();
      const parentQ = new THREE.Quaternion(), worldQ = new THREE.Quaternion();
      const correctionQ = new THREE.Quaternion(), up = new THREE.Vector3();
      let current = "stand";
      return {
        root, asset, gltf: true, clips: source.animations.map((clip) => clip.name),
        head: asset.getObjectByName("head") ?? asset.getObjectByName("Head"),
        update(name, dt) {
          // 애정 동작(A-3b)이 아직 없는 모델은 가장 가까운 기본 동작으로
          name = dogActionFor(name, (n) => actions.has(n));
          if (!actions.has(name)) name = "stand";
          if (current !== name) { current = name; actions.get(name).reset().play(); }
          const blend = 1 - Math.exp(-dt * 12);
          for (const [key, action] of actions) {
            const weight = action.getEffectiveWeight() + ((key === current ? 1 : 0) - action.getEffectiveWeight()) * blend;
            action.enabled = key === current || weight > .0001; action.setEffectiveWeight(weight);
          }
          if (blink) {
            // Sleep owns the closed-eye pose. Fade the independent blinking
            // track with the body's sleep weight, including wake transitions.
            // 턱 괴기(chinRest)도 눈꺼풀을 스스로 반쯤 감는다
            const weight = 1 - Math.min(1, (actions.get("sleep")?.getEffectiveWeight() ?? 0) + (actions.get("chinRest")?.getEffectiveWeight() ?? 0));
            blink.enabled = weight > .0001; blink.setEffectiveWeight(weight);
          }
          // Restore the uncorrected animation pose first: constant mixer
          // tracks may skip writing unchanged values, so corrections must
          // never accumulate from frame to frame.
          if (neck) neck.quaternion.copy(animatedNeck);
          mixer.update(dt);
          if (neck) {
            animatedNeck.copy(neck.quaternion);
            root.updateMatrixWorld(true);
            neck.parent.getWorldQuaternion(parentQ);
            neck.getWorldQuaternion(worldQ);
            root.getWorldQuaternion(correctionQ);
            up.set(0, 1, 0).applyQuaternion(correctionQ);
            correctionQ.setFromAxisAngle(up, settings.headYaw);
            neck.quaternion.copy(parentQ.invert().multiply(worldQ.premultiply(correctionQ)));
            root.updateMatrixWorld(true);
          }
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
