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
  for (const [upper, lower, hand] of arms) {
    const a = humanoid.getNormalizedBoneNode(upper);
    const b = humanoid.getNormalizedBoneNode(lower);
    const c = humanoid.getNormalizedBoneNode(hand);
    if (!a || !b || !c) return false;
    const outward = b.getWorldPosition(new THREE.Vector3()).sub(a.getWorldPosition(new THREE.Vector3()));
    outward.y = 0;
    if (outward.lengthSq() < 1e-8) return false;
    outward.normalize();
    if (!aimBone(a, b, outward.clone().multiplyScalar(0.20).add(new THREE.Vector3(0, -1, 0)))) return false;
    // The marketing camera looks from +Z. A small forward bend softens the elbow.
    if (!aimBone(b, c, outward.multiplyScalar(0.10).add(new THREE.Vector3(0, -1, 0.18)))) return false;
  }
  return hasRelaxedArms(humanoid);
}

/** Animate above the planted feet; do not float the entire character. */
export function createIdleMotion(humanoid: Humanoid) {
  const chest = humanoid.getNormalizedBoneNode('chest') ?? humanoid.getNormalizedBoneNode('spine');
  const head = humanoid.getNormalizedBoneNode('head');
  const chestRest = chest?.quaternion.clone();
  const headRest = head?.quaternion.clone();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  return (elapsed: number) => {
    if (chest && chestRest) {
      rotation.setFromEuler(euler.set(Math.sin(elapsed * 1.5) * 0.012, 0, Math.sin(elapsed * 0.65) * 0.009));
      chest.quaternion.copy(chestRest).multiply(rotation);
    }
    if (head && headRest) {
      rotation.setFromEuler(euler.set(Math.sin(elapsed * 0.7) * 0.018, Math.sin(elapsed * 0.45) * 0.035, 0.035 + Math.sin(elapsed * 0.55) * 0.018));
      head.quaternion.copy(headRest).multiply(rotation);
    }
  };
}

export function idleBlink(elapsed: number) {
  const phase = (elapsed + 1.2) % 4.7;
  return phase < 0.20 ? Math.sin(Math.PI * phase / 0.20) : 0;
}
