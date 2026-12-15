// Build-time capture only; not included in the production application bundle.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { avatarConfig } from '../src/config/avatar';
import { fitCameraToObject } from '../src/components/avatar/avatarFraming';
import { createWaitingAnimationClip, isMovingIdleClip } from '../src/components/avatar/vrmaWaitingAnimation';
import { applyRelaxedPose, createIdleMotion, hasRelaxedArms, idleBlink } from '../src/components/avatar/relaxedIdle';

const width = 420, height = 700, fps = 15, duration = 6;
async function prepare() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdce9ff, 0x22314d, 1.55));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.15);
  key.position.set(-2, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x8faaff, 2.1);
  rim.position.set(3, 2, -2); scene.add(rim);
  const camera = new THREE.PerspectiveCamera(30, width / height, 0.01, 50);
  const loader = new GLTFLoader();
  loader.register(parser => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(avatarConfig.model);
  const vrm = gltf.userData.vrm as VRM;
  if (!vrm) throw new Error('Missing VRM');
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.removeUnnecessaryJoints(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  scene.add(vrm.scene);
  if (!applyRelaxedPose(vrm.humanoid)) throw new Error('Cannot pose avatar');
  const idle = createIdleMotion(vrm.humanoid);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  vrm.scene.traverse(object => { if (object instanceof THREE.SkinnedMesh) object.computeBoundingBox(); });
  if (!fitCameraToObject(camera, vrm.scene)) throw new Error('Cannot frame avatar');

  let mixer: THREE.AnimationMixer | null = null;
  let clipDuration = duration;
  let motion = 'procedural';
  for (const [index, url] of avatarConfig.animations.idle.entries()) {
    const saved = vrm.humanoid.getNormalizedPose();
    let candidate: THREE.AnimationMixer | null = null;
    try {
      const loaded = await new GLTFLoader().loadAsync(url);
      const clip = await createWaitingAnimationClip(loaded, vrm);
      if (!clip || !isMovingIdleClip(clip, vrm.humanoid)) continue;
      vrm.humanoid.resetNormalizedPose();
      candidate = new THREE.AnimationMixer(vrm.scene);
      candidate.clipAction(clip).setLoop(THREE.LoopRepeat, Infinity).play();
      if (![0, .1, .2, .3, .4, .5, .6, .7, .8, .9].every(f => {
        candidate!.setTime(clip.duration * f);
        return hasRelaxedArms(vrm.humanoid);
      })) continue;
      mixer = candidate;
      clipDuration = clip.duration;
      motion = index === 0 ? 'maya' : 'harper';
      break;
    } catch (error) {
      console.warn('Capture clip rejected', error);
    } finally {
      if (!mixer) {
        candidate?.stopAllAction();
        candidate?.uncacheRoot(vrm.scene);
        vrm.humanoid.setNormalizedPose(saved);
      }
    }
  }

  function frame(index: number, encode = true) {
    const t = index / fps;
    if (mixer) mixer.setTime((t / duration) * clipDuration);
    else idle(1.5 * (1 - Math.cos(2 * Math.PI * t / duration)));
    // A blink that returns to the same neutral state at the loop boundary.
    vrm.expressionManager?.setValue('blink', idleBlink(t % duration));
    vrm.update(1 / fps);
    if (!hasRelaxedArms(vrm.humanoid)) throw new Error('Unrelaxed arms in frame ' + index);
    renderer.render(scene, camera);
    return encode ? renderer.domElement.toDataURL('image/png') : '';
  }
  // Warm up hair/secondary motion before capturing a cycle.
  for (let i = 0; i < fps * duration; i++) frame(i, false);
  return { frame, fps, duration, motion };
}
const capture = prepare();
Object.assign(window, { idleCapture: capture });
