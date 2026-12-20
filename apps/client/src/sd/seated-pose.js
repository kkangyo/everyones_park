// Keep each doll's own standing torso, shoulders and arms above the seated pelvis.
// In particular, borrowing another doll's sit clip must not borrow its bone lengths.
export function seatedPose(T, scene, idle, sit) {
  const spine = scene.getObjectByName("Spine"), hips = scene.getObjectByName("Hips");
  if (!spine || !hips) return sit;
  const upper = [];
  spine.traverse(node => { if (node.isBone) upper.push(node); });
  const names = new Set(upper.map(node => node.name));
  const sample = (clip, node, property, fallback) => {
    const track = clip.tracks.find(track => track.name === `${node.name}.${property}`);
    return track ? Array.from(track.createInterpolant().evaluate(0)) : fallback.toArray();
  };
  const pelvisFrame = clip => new T.Matrix4().compose(new T.Vector3(),
    new T.Quaternion().fromArray(sample(clip, hips, "quaternion", hips.quaternion)).normalize(),
    new T.Vector3().fromArray(sample(clip, hips, "scale", hips.scale)));
  const compensate = pelvisFrame(sit).invert().multiply(pelvisFrame(idle));
  const tracks = sit.tracks.filter(track => !names.has(track.name.slice(0, track.name.lastIndexOf(".")))).map(track => track.clone());
  for (const node of upper) {
    const position = new T.Vector3().fromArray(sample(idle, node, "position", node.position));
    const rotation = new T.Quaternion().fromArray(sample(idle, node, "quaternion", node.quaternion)).normalize();
    const scale = new T.Vector3().fromArray(sample(idle, node, "scale", node.scale));
    // Cancel the sit clip's pelvis tilt for the torso while keeping the legs intact.
    if (node === spine) new T.Matrix4().compose(position, rotation, scale).premultiply(compensate).decompose(position, rotation, scale);
    tracks.push(new T.VectorKeyframeTrack(`${node.name}.position`, [0], position.toArray()),
      new T.QuaternionKeyframeTrack(`${node.name}.quaternion`, [0], rotation.toArray()),
      new T.VectorKeyframeTrack(`${node.name}.scale`, [0], scale.toArray()));
  }
  return new T.AnimationClip("sit", sit.duration, tracks);
}
