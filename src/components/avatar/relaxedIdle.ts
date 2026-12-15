import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';

type Humanoid = VRM['humanoid'];
const arms = [
  ['leftUpperArm', 'leftLowerArm', 'leftHand'],
  ['rightUpperArm', 'rightLowerArm', 'rightHand'],
] as const;

/** Aim a normalized joint using world-space geometry, not model-specific Euler signs. */
export function aimBone(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const direction = child.getWorldPosition(new THREE.Vector3()).sub(origin);
  if (direction.lengthSq() < 1e-8 || target.lengthSq() < 1e-8) return false;
  const delta = new THREE.Quaternion().setFromUnitVectors(direction.normalize(), target.clone().normalize());
  const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(delta);
  const parent = bone.parent?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion();
  bone.quaternion.copy(parent.invert().multiply(world)).normalize();
  bone.updateWorldMatrix(true, true);
  return true;
}

/** Never reveal an unposed rig, even if an external animation reports success. */
export function hasRelaxedArms(humanoid: Humanoid) {
  return arms.every(([upper, lower]) => {
    const a = humanoid.getNormalizedBoneNode(upper);
    const b = humanoid.getNormalizedBoneNode(lower);
    if (!a || !b) return false;
    const direction = b.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3()));
    return direction.lengthSq() > 1e-8 && direction.normalize().y < -0.55;
  });
}

/** Local, asset-independent idle: shoulders down, elbows softly bent. */
export function applyRelaxedPose(humanoid: Humanoid) {
  humanoid.resetNormalizedPose();
  for (const [index, [upper, lower, hand]] of arms.entries()) {
    const a = humanoid.getNormalizedBoneNode(upper);
    const b = humanoid.getNormalizedBoneNode(lower);
    const c = humanoid.getNormalizedBoneNode(hand);
    if (!a || !b || !c) return false;
    const outward = b.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3()));
    outward.y = 0;
    if (outward.lengthSq() < 1e-8) return false;
    outward.normalize();
    // Adapt the source project's RelaxedIdle solver: shoulder-to-wrist reach
    // and thigh clearance determine the down angle, not a fixed A-pose.
    const shoulder = a.getWorldPosition(new THREE.Vector3());
    const elbow = b.getWorldPosition(new THREE.Vector3());
    const wrist = c.getWorldPosition(new THREE.Vector3());
    const hips = humanoid.getNormalizedBoneNode('hips');
    const thigh = humanoid.getNormalizedBoneNode(index === 0 ? 'leftUpperLeg' : 'rightUpperLeg');
    const head = humanoid.getNormalizedBoneNode('head');
    const foot = humanoid.getNormalizedBoneNode(index === 0 ? 'leftFoot' : 'rightFoot');
    const center = hips?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    const shoulderX = Math.abs(shoulder.clone().sub(center).dot(outward));
    const thighX = thigh ? Math.abs(thigh.getWorldPosition(new THREE.Vector3()).sub(center).dot(outward)) : 0.09;
    const height = head && foot ? Math.max(0.5, head.getWorldPosition(new THREE.Vector3()).y - foot.getWorldPosition(new THREE.Vector3()).y) : 1.55;
    const length = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist);
    const down = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp((thighX + 0.095 * height - shoulderX) / length, -1, 1)), THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(84));
    if (!aimBone(a, b, outward.clone().multiplyScalar(Math.cos(down)).add(new THREE.Vector3(0, -Math.sin(down), 0)))) return false;
    // Slightly different elbow bends, as in the reference implementation.
    if (!aimBone(b, c, outward.multiplyScalar(0.08).add(new THREE.Vector3(0, -1, index === 0 ? 0.18 : 0.30)))) return false;
  }
  return hasRelaxedArms(humanoid);
}

/** Continuous skeletal idle, not an image animation or a root translation. */
export function createIdleMotion(humanoid: Humanoid) {
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const motion = (
    name: Parameters<Humanoid['getNormalizedBoneNode']>[0],
    angles: (t: number) => [number, number, number],
  ) => {
    const bone = humanoid.getNormalizedBoneNode(name);
    const rest = bone?.quaternion.clone();
    return (t: number) => {
      if (!bone || !rest) return;
      rotation.setFromEuler(euler.set(...angles(t)));
      bone.quaternion.copy(rest).multiply(rotation);
    };
  };
  const tracks = [
    motion('spine', t => [0.018 * Math.sin(t * 1.4), 0.025 * Math.sin(t * 0.65), 0.028 * Math.sin(t * 0.7)]),
    motion('chest', t => [0.035 * Math.sin(t * 1.4 + 0.25), 0.018 * Math.sin(t * 0.65), 0.018 * Math.sin(t * 0.7)]),
    motion('head', t => [0.045 * Math.sin(t * 0.85), 0.085 * Math.sin(t * 0.53), 0.035 + 0.035 * Math.sin(t * 0.7)]),
    motion('leftUpperArm', t => [0.025 * Math.sin(t * 0.8), 0.025 * Math.sin(t * 0.6), 0.035 * Math.sin(t * 0.9)]),
    motion('rightUpperArm', t => [0.025 * Math.sin(t * 0.8 + 1), 0.025 * Math.sin(t * 0.6 + 1), 0.035 * Math.sin(t * 0.9 + 1)]),
    motion('leftLowerArm', t => [0, 0.035 * Math.sin(t * 0.75), 0.025 * Math.sin(t * 0.85)]),
    motion('rightLowerArm', t => [0, 0.035 * Math.sin(t * 0.75 + 1), 0.025 * Math.sin(t * 0.85 + 1)]),
    motion('leftHand', t => [0.04 * Math.sin(t * 0.9), 0, 0.025 * Math.sin(t * 0.7)]),
    motion('rightHand', t => [0.04 * Math.sin(t * 0.9 + 1), 0, 0.025 * Math.sin(t * 0.7 + 1)]),
  ];
  return (elapsed: number) => tracks.forEach(update => update(elapsed));
}

export function idleBlink(elapsed: number) {
  const phase = (elapsed + 1.2) % 4.7;
  return phase < 0.20 ? Math.sin(Math.PI * phase / 0.20) : 0;
}
