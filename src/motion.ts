import { animate } from 'motion/mini';
import { useEffect, useRef, useState } from 'react';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** One-shot count-up for the hero figure (last 6% of the value). Final value immediately under reduced motion. */
export function useCountUp(target: number, run: boolean): number {
  const [v, setV] = useState(run && !prefersReducedMotion() ? target * 0.94 : target);
  const started = useRef(false);
  useEffect(() => {
    if (!run || prefersReducedMotion() || started.current) {
      setV(target);
      return;
    }
    started.current = true;
    const from = target * 0.94;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      setV(from + (target - from) * easeOut(k));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setV(target); };
  }, [target, run]);
  return v;
}

/** Wrong-passcode shake: translateX 0, -10, 10, -6, 6, -3, 0 over 360ms. */
export function shake(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  animate(el, { transform: ['translateX(0px)', 'translateX(-10px)', 'translateX(10px)', 'translateX(-6px)', 'translateX(6px)', 'translateX(-3px)', 'translateX(0px)'] }, { duration: 0.36, ease: 'easeOut' });
}

/** Entrance from scale 0.97 + opacity 0. */
export function enter(el: HTMLElement | null, delay = 0) {
  if (!el || prefersReducedMotion()) return;
  animate(el, { opacity: [0, 1], transform: ['scale(0.97)', 'scale(1)'] }, { duration: 0.42, delay, ease: [0.22, 1, 0.36, 1] });
}

/** View switch: short fade + 6px rise. Static under reduced motion. */
export function viewIn(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  animate(el, { opacity: [0, 1], transform: ['translateY(6px)', 'translateY(0px)'] }, { duration: 0.26, ease: [0.22, 1, 0.36, 1] });
}

/** Short cross-fade answering a toggle. */
export function pulseIn(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  animate(el, { opacity: [0.35, 1] }, { duration: 0.32, ease: 'easeOut' });
}

/** New feed row / refreshed timestamp: fade + 4px drop. Static under reduced motion. */
export function rowIn(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  animate(el, { opacity: [0, 1], transform: ['translateY(-4px)', 'translateY(0px)'] }, { duration: 0.34, ease: [0.22, 1, 0.36, 1] });
}
