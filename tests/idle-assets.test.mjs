// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('vendored standing idle assets', () => {
  it.each([
    ['maya', 'b1f31c6cbc44d3851d0c02f88420c5e08fbe0971'],
    ['harper', '7b70d70ad02a581950100d75a8a5f455493512f5'],
  ])('ships the original six-second %s VRMA with both arm channels', async (name, sha) => {
    const bytes = await readFile(new URL(`../public/avatar/animations/idle_standing_${name}.vrma`, import.meta.url));
    expect(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')).toBe(sha);
    expect(bytes.toString('ascii', 0, 4)).toBe('glTF');
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    const bones = json.extensions.VRMC_vrm_animation.humanoid.humanBones;
    const animation = json.animations[0];
    expect(Math.max(...animation.samplers.map(s => json.accessors[s.input].max[0]))).toBeCloseTo(6);
    for (const name of ['leftUpperArm', 'rightUpperArm', 'head', 'hips']) {
      expect(animation.channels.some(c => c.target.node === bones[name].node && c.target.path === 'rotation')).toBe(true);
    }
  });
});
