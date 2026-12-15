import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { avatarConfig } from '../../config/avatar';
import { avatarQuality } from './AvatarQuality';
import { fitCameraToObject, isObjectMeaningfullyFramed } from './avatarFraming';
import { createWaitingAnimationClip } from './vrmaWaitingAnimation';
import { applyRelaxedPose, createIdleMotion, hasRelaxedArms, idleBlink } from './relaxedIdle';

type WaitingMotionState = 'loading' | 'ready' | 'fallback';

export default function AvatarCanvas({ active, onReady, onError }: { active: boolean; onReady: () => void; onError: () => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    let vrm: VRM | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let waitingMotionState: WaitingMotionState = 'loading';
    let stableFrames = 0;
    let readySent = false;
    let wasActive = false;
    let contextLost = false;
    let renderErrorReported = false;
    let idleMotion: ((elapsed: number) => void) | null = null;
    let animationTimeout: number | undefined;
    let elapsed = 0;
    const quality = avatarQuality();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
    let renderer: THREE.WebGLRenderer;

    const resetReadiness = () => {
      stableFrames = 0;
      readySent = false;
    };

    const fitAvatar = () => {
      if (!vrm) return false;
      vrm.scene.updateMatrixWorld(true);
      vrm.scene.traverse((object) => {
        if (object instanceof THREE.SkinnedMesh) object.computeBoundingBox();
      });
      return fitCameraToObject(camera, vrm.scene) !== null;
    };

    const activateFallbackMotion = () => {
      if (animationTimeout !== undefined) window.clearTimeout(animationTimeout);
      mixer?.stopAllAction();
      if (mixer && vrm) mixer.uncacheRoot(vrm.scene);
      mixer = null;
      resetReadiness();
      if (!vrm || !applyRelaxedPose(vrm.humanoid)) {
        waitingMotionState = 'loading';
        if (vrm) vrm.scene.visible = false;
        onError();
        return;
      }
      idleMotion = createIdleMotion(vrm.humanoid);
      vrm.update(0);
      vrm.scene.visible = true;
      if (!fitAvatar()) { waitingMotionState = 'loading'; onError(); return; }
      waitingMotionState = 'fallback';
    };

    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch {
      onError();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.dpr));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    mount.appendChild(renderer.domElement);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      resetReadiness();
      onError();
    };
    const handleContextRestored = () => {
      contextLost = false;
      renderErrorReported = false;
      resetReadiness();
      fitAvatar();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    scene.add(new THREE.HemisphereLight(0xdce9ff, 0x22314d, 1.55));
    const key = new THREE.DirectionalLight(0xfff4e6, 2.15); key.position.set(-2, 3, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(0x8faaff, 2.1); rim.position.set(3, 2, -2); scene.add(rim);

    const resize = () => {
      const rect = mount.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      if (vrm) {
        fitAvatar();
        resetReadiness();
      }
    };
    const observer = new ResizeObserver(resize); observer.observe(mount); resize();

    const modelLoader = new GLTFLoader();
    modelLoader.register((parser) => new VRMLoaderPlugin(parser));
    modelLoader.load(avatarConfig.model, (gltf) => {
      if (disposed) return;
      vrm = gltf.userData.vrm as VRM;
      if (!vrm) { onError(); return; }
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.removeUnnecessaryJoints(gltf.scene);
      VRMUtils.rotateVRM0(vrm);
      scene.add(vrm.scene);
      vrm.scene.position.set(0, 0, 0);
      // Prepare a safe skeletal pose before computing bounds or starting any network request.
      if (!applyRelaxedPose(vrm.humanoid)) { vrm.scene.visible = false; onError(); return; }
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      if (!fitAvatar()) {
        resetReadiness();
        onError();
        return;
      }
      resetReadiness();

      const animationLoader = new GLTFLoader();
      animationTimeout = window.setTimeout(activateFallbackMotion, 4000);
      animationLoader.load(
        avatarConfig.animations.waiting,
        async (animationGltf) => {
          if (disposed || !vrm || waitingMotionState !== 'loading') return;
          try {
            const clip = await createWaitingAnimationClip(animationGltf, vrm);
            if (disposed || !vrm || waitingMotionState !== 'loading') return;
            if (!clip || !(['leftUpperArm', 'rightUpperArm'] as const).every((name) => {
              const bone = vrm?.humanoid.getNormalizedBoneNode(name);
              return bone && clip.tracks.some((track) => track.name === `${bone.name}.quaternion`);
            })) {
              activateFallbackMotion();
              return;
            }

            vrm.humanoid.resetNormalizedPose();
            mixer?.stopAllAction();
            mixer = new THREE.AnimationMixer(vrm.scene);
            const action = mixer.clipAction(clip);
            action.setLoop(THREE.LoopRepeat, Infinity);
            action.play();
            mixer.update(0);
            vrm.update(0);
            if (!hasRelaxedArms(vrm.humanoid) || !fitAvatar()) { activateFallbackMotion(); return; }
            if (animationTimeout !== undefined) window.clearTimeout(animationTimeout);
            waitingMotionState = 'ready';
            resetReadiness();
          } catch {
            if (!disposed && waitingMotionState === 'loading') activateFallbackMotion();
          }
        },
        undefined,
        () => {
          if (!disposed && waitingMotionState === 'loading') activateFallbackMotion();
        },
      );
    }, undefined, () => {
      if (!disposed) {
        resetReadiness();
        onError();
      }
    });

    const clock = new THREE.Clock();
    let raf = 0;
    let lastFrame = 0;
    const frameInterval = 1000 / quality.fps;
    const render = (time: number) => {
      raf = requestAnimationFrame(render);
      if (!activeRef.current) {
        wasActive = false;
        return;
      }
      if (!wasActive) {
        wasActive = true;
        resetReadiness();
        clock.getDelta();
        fitAvatar();
      }
      if (contextLost || time - lastFrame < frameInterval) return;
      lastFrame = time;

      try {
        const delta = Math.min(clock.getDelta(), 0.1);
        elapsed += delta;
        if (vrm) {
          if (mixer) {
            mixer.update(delta);
            if (!hasRelaxedArms(vrm.humanoid)) activateFallbackMotion();
          }
          if (waitingMotionState === 'fallback') idleMotion?.(elapsed);
          vrm.expressionManager?.setValue('blink', idleBlink(elapsed));
          vrm.update(delta);
        }
        renderer.render(scene, camera);
        renderErrorReported = false;
      } catch {
        resetReadiness();
        if (!renderErrorReported) {
          renderErrorReported = true;
          onError();
        }
        return;
      }

      if (!vrm || readySent) return;
      const rect = mount.getBoundingClientRect();
      const canvasReady = rect.width >= 32 && rect.height >= 32 && renderer.domElement.width > 0 && renderer.domElement.height > 0 && vrm.scene.visible;
      const motionReady = waitingMotionState !== 'loading';
      const visibleFrame = motionReady && canvasReady && isObjectMeaningfullyFramed(camera, vrm.scene, 0.55);
      stableFrames = visibleFrame ? stableFrames + 1 : 0;
      if (stableFrames >= avatarConfig.transition.stableFrames) {
        readySent = true;
        onReady();
      }
    };
    raf = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (animationTimeout !== undefined) window.clearTimeout(animationTimeout);
      observer.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      mixer?.stopAllAction();
      if (mixer && vrm) mixer.uncacheRoot(vrm.scene);
      renderer.dispose();
      renderer.domElement.remove();
      vrm?.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((item) => item.dispose()); else material?.dispose?.();
      });
    };
  }, [onError, onReady]);

  return <div ref={mountRef} className="avatar-canvas" aria-hidden="true"/>;
}
