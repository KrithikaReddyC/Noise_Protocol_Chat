'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Preferences } from './preferences';

export const motionTokens = Object.freeze({
  duration: { instant: 0.08, fast: 0.16, normal: 0.24, slow: 0.36 },
  easing: { smooth: [0.22, 1, 0.36, 1], exit: [0.4, 0, 1, 1] },
  distance: { xs: 4, sm: 8, md: 14 },
  scale: { press: 0.98, entrance: 0.985 },
});
export const springs = Object.freeze({
  snappy: { type: 'spring', stiffness: 400, damping: 32 },
  gentle: { type: 'spring', stiffness: 180, damping: 25 },
  optical: { stiffness: 150, damping: 26, mass: 0.65 },
});
export const enterTransition = {
  duration: motionTokens.duration.normal,
  ease: motionTokens.easing.smooth,
};
export const buttonHover = { y: -1 };
export const buttonPress = { scale: motionTokens.scale.press, y: 0 };

export function shouldAnimate({ reduced = false, effects = false, finePointer = true } = {}) {
  if (reduced || typeof document === 'undefined' || document.hidden) return false;
  if (
    effects &&
    (!finePointer || (typeof navigator !== 'undefined' && navigator.hardwareConcurrency <= 4))
  )
    return false;
  return true;
}
const Environment = createContext({ osReduced: false, finePointer: false, visible: true });
// One media-query/visibility subscription for the entire app, including long histories.
export function MotionEnvironmentProvider({ children }) {
  const initialReduced = useReducedMotion();
  const [osReduced, setOSReduced] = useState(Boolean(initialReduced));
  const [finePointer, setFinePointer] = useState(false),
    [visible, setVisible] = useState(true);
  useEffect(() => {
    const media = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduction = () => setOSReduced(reducedQuery.matches);
    const update = () => setFinePointer(media.matches),
      visibility = () => setVisible(!document.hidden);
    update();
    visibility();
    reduction();
    reducedQuery.addEventListener('change', reduction);
    media.addEventListener('change', update);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      media.removeEventListener('change', update);
      reducedQuery.removeEventListener('change', reduction);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  const value = useMemo(
    () => ({ osReduced, finePointer, visible }),
    [osReduced, finePointer, visible],
  );
  return <Environment.Provider value={value}>{children}</Environment.Provider>;
}
export function useMotionPreferences() {
  const prefs = useContext(Preferences),
    { osReduced, finePointer, visible } = useContext(Environment);
  const reduced = Boolean(osReduced || prefs?.reduceMotion);
  return {
    reduced,
    enabled: visible && shouldAnimate({ reduced }),
    depthEnabled:
      visible &&
      prefs?.effects !== 'reduced' &&
      shouldAnimate({ reduced, effects: true, finePointer }),
  };
}
export function useSafeMotion(distance = motionTokens.distance.sm) {
  const { reduced } = useMotionPreferences();
  return useMemo(
    () => ({
      initial: { opacity: 0, y: reduced ? 0 : distance },
      animate: { opacity: 1, y: 0 },
      exit: {
        opacity: 0,
        y: reduced ? 0 : -motionTokens.distance.xs,
        transition: {
          duration: reduced ? motionTokens.duration.instant : motionTokens.duration.fast,
          ease: motionTokens.easing.exit,
        },
      },
      transition: {
        ...enterTransition,
        duration: reduced ? motionTokens.duration.fast : motionTokens.duration.normal,
      },
    }),
    [reduced, distance],
  );
}
