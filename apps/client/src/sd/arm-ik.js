// Two-bone arm solver. The grip is the effector so the food stays attached to
// the hand, including each doll's wrist/finger offset.
export function createArmIK(THREE, root, upper, lower, grip, side) {
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), end = new THREE.Vector3();
  const target = new THREE.Vector3(), direction = new THREE.Vector3(), pole = new THREE.Vector3();
  const bend = new THREE.Vector3(), desiredElbow = new THREE.Vector3();
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  const delta = new THREE.Quaternion(), parent = new THREE.Quaternion(), inverseParent = new THREE.Quaternion();
  const hand = grip.parent;
  const lowerRest = lower.position.clone(), handRest = hand.position.clone();
  function aim(bone, point, destination) {
    bone.getWorldPosition(from);
    to.copy(destination).sub(from).normalize();
    from.negate().add(point).normalize();
    delta.setFromUnitVectors(from, to);
    bone.parent.getWorldQuaternion(parent);
    inverseParent.copy(parent).invert();
    delta.premultiply(inverseParent).multiply(parent);
    bone.quaternion.premultiply(delta).normalize();
    grip.updateWorldMatrix(true, false);
  }
  return function solve(localTarget, weight, holding = false, eatingReach = 0) {
    lower.position.copy(lowerRest); hand.position.copy(handRest);
    if (weight < 0.001) return;
    grip.updateWorldMatrix(true, false);
    grip.getWorldPosition(end);
    target.copy(localTarget); root.localToWorld(target);
    target.lerpVectors(end, target, weight);
    // Short cartoon arms must still bring the grip to the lips. Extend the two
    // arm segments only during a bite/sip, then restore their resting lengths.
    // Food remains attached to the hand rather than floating toward the face.
    if (eatingReach > 0) {
      upper.getWorldPosition(shoulder); lower.getWorldPosition(elbow);
      const distance = shoulder.distanceTo(target) + 0.003;
      let stretch = 1;
      for (let pass = 0; pass < 4; pass++) {
        lower.getWorldPosition(elbow); grip.getWorldPosition(end);
        const length = shoulder.distanceTo(elbow) + elbow.distanceTo(end);
        if (length >= distance) break;
        stretch = Math.min(1.8, stretch * distance / length);
        const amount = 1 + (stretch - 1) * eatingReach;
        lower.position.copy(lowerRest).multiplyScalar(amount);
        hand.position.copy(handRest).multiplyScalar(amount);
        grip.updateWorldMatrix(true, false);
      }
    }
    // A second pass compensates for the dolls' slightly nonuniform scale.
    for (let pass = 0; pass < (eatingReach > 0 ? 4 : 2); pass++) {
      upper.getWorldPosition(shoulder); lower.getWorldPosition(elbow); grip.getWorldPosition(end);
      const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(end);
      const distance = Math.max(Math.abs(a - b) + 0.0001, Math.min(a + b - 0.0001, shoulder.distanceTo(target)));
      direction.copy(target).sub(shoulder).normalize();
      // Food needs room in front of a thick coat, including when seated.
      // Keep the elbow outside and forward so the forearm does not cross the torso.
      pole.set(side * (holding ? 0.7 : 0.45), holding ? -0.45 : -0.7, holding ? 0.55 : 0.12).transformDirection(root.matrixWorld);
      bend.copy(pole).addScaledVector(direction, -pole.dot(direction)).normalize();
      const along = (a * a - b * b + distance * distance) / (2 * distance);
      desiredElbow.copy(shoulder).addScaledVector(direction, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
      aim(upper, elbow, desiredElbow);
      grip.getWorldPosition(end);
      aim(lower, end, target);
    }
  };
}
