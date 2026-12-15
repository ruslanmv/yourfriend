import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { avatarConfig } from '../../config/avatar';
import type { Theme } from '../../types';
import { AvatarPoster } from './AvatarPoster';
import { posterTransformStyle } from './posterAlignment';
import { useAvatarVisibility } from './useAvatarVisibility';
import { useLiveAvatarEligibility } from './useLiveAvatarEligibility';
import { useReducedMotion } from '../../hooks/useReducedMotion';

const LazyAvatarCanvas = lazy(() => import('./AvatarCanvas'));
const MOBILE_QUERY = '(max-width: 1024px), (pointer: coarse)';

function usePreferLoop() {
  const [prefer, setPrefer] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(MOBILE_QUERY);
    const sync = () => setPrefer(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return prefer;
}

export function HeroAvatar({ theme }: { theme: Theme }) {
  const [requested, setRequested] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const [liveFailed, setLiveFailed] = useState(false);
  const [loopReady, setLoopReady] = useState(false);
  const [loopFailed, setLoopFailed] = useState(false);
  const { ref, visible } = useAvatarVisibility<HTMLDivElement>();
  const preferLoop = usePreferLoop();
  const reducedMotion = useReducedMotion();
  const dataSaver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  const allowMotion = !reducedMotion && !dataSaver;
  const allowLive = allowMotion && !liveFailed && (!preferLoop || loopFailed);
  const eligible = useLiveAvatarEligibility(visible, allowLive);
  const liveActive = visible && eligible;
  const canGoLiveRef = useRef(liveActive);
  canGoLiveRef.current = liveActive;

  const handleReady = useCallback(() => {
    if (canGoLiveRef.current) setLiveReady(true);
  }, []);
  const handleError = useCallback(() => {
    setLiveReady(false);
    setLiveFailed(true);
  }, []);

  useEffect(() => {
    if (eligible && !requested) setRequested(true);
  }, [eligible, requested]);
  useEffect(() => {
    if (!liveActive) setLiveReady(false);
  }, [liveActive]);

  // On phones, do not download Three.js or a 15 MB model unless the loop
  // actually fails. On desktops, keep the lightweight loop while WebGL loads.
  // Removing the image offscreen stops image animation and saves decode work.
  const showLive = liveReady && liveActive;
  const loadLoop = allowMotion && visible && !loopFailed && !showLive;
  // A remounted image must decode before hiding the poster again.
  useEffect(() => { if (!loadLoop) setLoopReady(false); }, [loadLoop]);
  const showLoop = loadLoop && loopReady;
  const mode = showLive ? 'live' : showLoop ? 'loop' : 'poster';
  const style = {
    '--avatar-transition-ms': `${avatarConfig.transition.posterToLive}ms`,
    ...posterTransformStyle(),
  } as CSSProperties;

  return <div ref={ref} className={`hero-avatar${showLive ? ' is-live' : ''}`} data-live-state={mode} style={style}>
    <AvatarPoster theme={theme} hidden={showLive || showLoop}/>
    {loadLoop && <img className="avatar-loop" src={avatarConfig.idleLoop} alt="" aria-hidden="true"
      width={420} height={700} decoding="async" fetchPriority="high"
      data-ready={showLoop ? 'true' : 'false'}
      onLoad={() => setLoopReady(true)} onError={() => { setLoopReady(false); setLoopFailed(true); }}/>}
    {requested && allowLive && <Suspense fallback={null}><LazyAvatarCanvas active={liveActive} onReady={handleReady} onError={handleError}/></Suspense>}
  </div>;
}
