import { useEffect, useRef, useState } from 'react';
import { liveFraming } from '../components/avatar/posterAlignment';

export interface AvatarRows {
  headY: number;
  feetY: number;
  eyeLevelY: number;
  centerX: number;
}

type Rect = Pick<DOMRect, 'top' | 'left' | 'width' | 'height'>;

/** Read actual stage geometry rather than baking viewport-specific positions into CSS. */
export function measureAvatarRows(hero: Rect, stage: Rect): AvatarRows | undefined {
  if (hero.width <= 0 || hero.height <= 0 || stage.width <= 0 || stage.height <= 0) return undefined;
  const frame = liveFraming();
  const fraction = (value: number) => Math.round(value * 10000) / 10000;
  const row = (y: number) => fraction((stage.top - hero.top + y * stage.height) / hero.height);
  return {
    headY: row(frame.head),
    feetY: row(frame.feet),
    eyeLevelY: row(0.5),
    centerX: fraction((stage.left - hero.left + stage.width / 2) / hero.width),
  };
}

export interface HeroBox {
  width: number;
  height: number;
  avatar?: AvatarRows;
}

/**
 * The hero's measured box, for code that has to do real geometry against it.
 *
 * Seeded from `window.innerWidth` so the very first paint already picks the right composition —
 * measuring in an effect would render the desktop plate for one frame on a phone, which is a
 * visible flash of the wrong picture and a wasted 200KB download.
 *
 * Observing the element rather than the window is what keeps an orientation change from disturbing
 * the slider: this hook owns only the box, the rotation only changes the box, and the active scene
 * index lives in a different hook entirely. There is no path from a resize to the selection.
 *
 * Sizes are rounded to whole pixels before they reach state, so sub-pixel layout jitter during a
 * scroll or a font swap cannot drive a render loop.
 */
export function useHeroBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<HeroBox>(() => ({
    width: typeof window === 'undefined' ? 1440 : window.innerWidth,
    height: typeof window === 'undefined' ? 1007 : Math.round(window.innerWidth / 1.43),
  }));

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const stage = element.querySelector<HTMLElement>('.hero-avatar');
    const content = element.querySelector<HTMLElement>('.hero__content');
    const read = () => {
      const rect = element.getBoundingClientRect();
      const avatar = stage ? measureAvatarRows(rect, stage.getBoundingClientRect()) : undefined;
      const next = { width: Math.round(rect.width), height: Math.round(rect.height), avatar };
      if (next.width <= 0 || next.height <= 0) return;
      setBox((current) =>
        current.width === next.width && current.height === next.height &&
        current.avatar?.headY === avatar?.headY && current.avatar?.feetY === avatar?.feetY &&
        current.avatar?.eyeLevelY === avatar?.eyeLevelY && current.avatar?.centerX === avatar?.centerX
          ? current : next,
      );
    };

    read();
    if (typeof ResizeObserver !== 'function') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const observer = new ResizeObserver(read);
    observer.observe(element);
    if (stage) observer.observe(stage);
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return { ref, box };
}
