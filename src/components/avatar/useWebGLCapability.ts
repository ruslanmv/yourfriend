import { useEffect, useState } from 'react';

export function useWebGLCapability(enabled = true) {
  const [capable, setCapable] = useState(false);
  useEffect(() => {
    if (!enabled) { setCapable(false); return; }
    if (navigator.userAgent.includes('jsdom')) return;
    try {
      const canvas = document.createElement('canvas');
      // Match the real renderer: a software-capable context is preferable to
      // an eternally frozen poster. Release the temporary probe immediately.
      const context = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
      setCapable(Boolean(context));
      context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      setCapable(false);
    }
  }, [enabled]);
  return capable;
}
