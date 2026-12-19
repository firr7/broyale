import * as THREE from 'three';

/* =====================================================================
   Helpers
   ===================================================================== */
const TAU = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
const smooth01 = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const angleDiff = (from, to) => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const approach = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const rand = (min, max) => min + Math.random() * (max - min);
const ordinal = (n) => {
  const v = n % 100;
  const suffix = ['th', 'st', 'nd', 'rd'];
  return `${n}${suffix[(v - 20) % 10] || suffix[v] || suffix[0]}`;
};

export { TAU, clamp, lerp, smooth01, angleDiff, approach, rand, ordinal };
