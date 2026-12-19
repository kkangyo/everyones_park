// 음식의 화면상 위치를 유지하면서 깊이만 조금 앞당긴다.
export function frontAmount(T, root, camera, eye, from = -.05, to = .4) {
  camera.getWorldPosition(eye);
  root.worldToLocal(eye);
  return T.MathUtils.smoothstep(eye.z / Math.max(eye.length(), .001), from, to);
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
