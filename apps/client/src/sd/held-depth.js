// 팔과 음식의 화면상 위치를 유지하면서 깊이만 조금 앞당긴다.
export function frontAmount(T, root, camera, eye, from = -.05, to = .4) {
  camera.getWorldPosition(eye);
  root.worldToLocal(eye);
  return T.MathUtils.smoothstep(eye.z / Math.max(eye.length(), .001), from, to);
}

export function prioritizeArms(T, root, doll) {
  const materials = [], eye = new T.Vector3();
  doll.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const geometry = mesh.geometry;
    if (!geometry.attributes.armPriority) {
      const joints = geometry.attributes.skinIndex, weights = geometry.attributes.skinWeight;
      const values = new Float32Array(joints.count * 2);
      for (let i = 0; i < joints.count; i++) {
        for (let j = 0; j < 4; j++) {
          const component = ["getX", "getY", "getZ", "getW"][j];
          const bone = mesh.skeleton.bones[joints[component](i)];
          const side = /^(?:mixamorig:)?(Left|Right)(?:Arm|ForeArm|Hand)/.exec(bone?.name ?? "");
          if (side) values[i * 2 + (side[1] === "Left" ? 0 : 1)] += weights[component](i);
        }
      }
      geometry.setAttribute("armPriority", new T.Float32BufferAttribute(values, 2));
    }
    const material = mesh.material.clone();
    const strength = { value: new T.Vector2() };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.heldArmDepth = strength;
      shader.vertexShader = "attribute vec2 armPriority; uniform vec2 heldArmDepth;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
        #include <project_vertex>
        float priority = smoothstep(.35, .85, dot(armPriority, heldArmDepth));
        float offset = .085 * priority;
        if (projectionMatrix[2][3] == -1.0) {
          float nearer = min(-.01, mvPosition.z + offset);
          gl_Position.z = (projectionMatrix[2][2] * nearer + projectionMatrix[3][2]) / -nearer * gl_Position.w;
        } else {
          gl_Position.z += projectionMatrix[2][2] * offset;
        }
      `);
    };
    material.customProgramCacheKey = () => "arm-depth-v2";
    mesh.material = material;
    mesh.onBeforeRender = (renderer, scene, camera) => {
      // 빈손으로 걷거나 손을 흔들 때도 팔을 보정하고, 옆모습까지 부드럽게 이어 준다.
      strength.value.setScalar(frontAmount(T, root, camera, eye, -.35, .25));
    };
    materials.push(material);
  });
  return {
    dispose: () => materials.forEach((material) => material.dispose()),
  };
}

export function prioritizeFood(T, food, root) {
  if (food.userData.heldDepthBound) return;
  food.userData.heldDepthBound = true;
  const eye = new T.Vector3(), origin = new T.Vector3(), direction = new T.Vector3();
  food.traverse((mesh) => {
    if (!mesh.isMesh || mesh.userData.heldDepth) return;
    mesh.userData.heldDepth = true;
    mesh.renderOrder += 10;
    const saved = new T.Matrix4();
    mesh.onBeforeRender = (renderer, scene, camera) => {
      saved.copy(mesh.matrixWorld);
      const bias = .10 * frontAmount(T, root, camera, eye);
      camera.getWorldPosition(eye);
      food.getWorldPosition(origin);
      if (camera.isPerspectiveCamera) {
        const scale = Math.max(.5, 1 - bias / Math.max(eye.distanceTo(origin), .2));
        const elements = mesh.matrixWorld.elements;
        for (const column of [0, 4, 8, 12]) {
          elements[column] *= scale;
          elements[column+1] *= scale;
          elements[column+2] *= scale;
        }
        mesh.matrixWorld.elements[12] += eye.x * (1-scale);
        mesh.matrixWorld.elements[13] += eye.y * (1-scale);
        mesh.matrixWorld.elements[14] += eye.z * (1-scale);
      } else {
        camera.getWorldDirection(direction);
        mesh.matrixWorld.elements[12] -= direction.x * bias;
        mesh.matrixWorld.elements[13] -= direction.y * bias;
        mesh.matrixWorld.elements[14] -= direction.z * bias;
      }
    };
    mesh.onAfterRender = () => mesh.matrixWorld.copy(saved);
  });
}
