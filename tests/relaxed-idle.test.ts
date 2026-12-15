import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { VRM } from '@pixiv/three-vrm';
import { applyRelaxedPose, createIdleMotion, hasRelaxedArms, idleBlink } from '../src/components/avatar/relaxedIdle';
import { isMovingIdleClip } from '../src/components/avatar/vrmaWaitingAnimation';

function rig(rotate = 0) {
  const root = new THREE.Group();
  root.rotation.y = rotate;
  const chest = new THREE.Object3D();
  const head = new THREE.Object3D();
  root.add(chest);
  chest.add(head);
  head.position.y = 0.3;
  const bones: Record<string, THREE.Object3D> = { chest, head };
  for (const [side, sign] of [['left', 1], ['right', -1]] as const) {
    const upper = new THREE.Object3D();
    const lower = new THREE.Object3D();
    const hand = new THREE.Object3D();
    upper.position.x = sign * 0.2;
    lower.position.x = sign * 0.3;
    hand.position.x = sign * 0.25;
    chest.add(upper); upper.add(lower); lower.add(hand);
    bones[side + 'UpperArm'] = upper;
    bones[side + 'LowerArm'] = lower;
    bones[side + 'Hand'] = hand;
  }
  const humanoid = {
    getNormalizedBoneNode: (name: string) => bones[name] ?? null,
    resetNormalizedPose: () => Object.values(bones).forEach(bone => bone.quaternion.identity()),
  } as unknown as VRM['humanoid'];
  return { humanoid, root, bones };
}

describe('asset-independent marketing idle', () => {
  it.each([0, Math.PI])('rejects T-pose and lowers both arms with model rotation %s', rotation => {
    const { humanoid, root, bones } = rig(rotation);
    expect(hasRelaxedArms(humanoid)).toBe(false);
    expect(applyRelaxedPose(humanoid)).toBe(true);
    expect(hasRelaxedArms(humanoid)).toBe(true);
    const motion = createIdleMotion(humanoid);
    motion(0);
    const headAtStart = bones.head.quaternion.clone();
    const armAtStart = bones.leftUpperArm.quaternion.clone();
    motion(3);
    expect(headAtStart.angleTo(bones.head.quaternion)).toBeGreaterThan(0.04);
    expect(armAtStart.angleTo(bones.leftUpperArm.quaternion)).toBeGreaterThan(0.01);
    expect(hasRelaxedArms(humanoid)).toBe(true);
    expect(root.position.y).toBe(0);
  });
  it('rejects frozen and incomplete animation clips', () => {
    const { humanoid, bones } = rig();
    const track = (bone: THREE.Object3D, angle: number) => new THREE.QuaternionKeyframeTrack(
      `${bone.uuid}.quaternion`, [0, 2], [0, 0, 0, 1, 0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
    );
    expect(isMovingIdleClip(new THREE.AnimationClip('frozen', 2, [track(bones.leftUpperArm, 0), track(bones.rightUpperArm, 0)]), humanoid)).toBe(false);
    expect(isMovingIdleClip(new THREE.AnimationClip('incomplete', 2, [track(bones.leftUpperArm, 0.2)]), humanoid)).toBe(false);
    expect(isMovingIdleClip(new THREE.AnimationClip('idle', 2, [track(bones.leftUpperArm, 0.2), track(bones.rightUpperArm, 0)]), humanoid)).toBe(true);
  });
  it('refuses incomplete rigs rather than declaring them ready', () => {
    const { humanoid, bones } = rig();
    delete bones.leftHand;
    expect(applyRelaxedPose(humanoid)).toBe(false);
  });
  it('blinks briefly and otherwise leaves eyes open', () => {
    expect(idleBlink(0)).toBe(0);
    expect(idleBlink(3.6)).toBeCloseTo(1);
    expect(idleBlink(4)).toBe(0);
  });
});
