import { avatarConfig } from '../../config/avatar';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useWebGLCapability } from './useWebGLCapability';

interface DeviceNavigator extends Navigator {
  connection?: { saveData?: boolean };
}

export function useLiveAvatarEligibility(visible: boolean) {
  const reducedMotion = useReducedMotion();
  const webGL2 = useWebGLCapability();
  const nav = navigator as DeviceNavigator;
  const dataSaver = nav.connection?.saveData === true;

  // Capability, not reported CPU count or RAM, decides whether the hero can
  // move. These values are frequently rounded by browsers for privacy.
  return avatarConfig.enableLiveVRM && webGL2 && !reducedMotion && !dataSaver && visible;
}
