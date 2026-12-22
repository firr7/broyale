import { MATS_MAX } from '../config/building.js';

// Only these numeric controls are exposed. A lobby preset lives in this tab.
export const controls = [
  { key: 'speedScale', label: 'Move speed', min: 0.25, max: 3, step: 0.05, initial: 1 },
  { key: 'jumpScale', label: 'Jump power', min: 0.5, max: 2, step: 0.05, initial: 1 },
  { key: 'health', label: 'Health', min: 1, max: 100, step: 1, initial: 100 },
  { key: 'shield', label: 'Shield', min: 0, max: 100, step: 1, initial: 0 },
  { key: 'mats', label: 'Materials', min: 0, max: MATS_MAX, step: 1, initial: 0 },
];

export const defaults = Object.fromEntries(controls.map(c => [c.key, c.initial]));
export const preset = { ...defaults };

export function roundValues(online) {
  return { ...(online ? defaults : preset) };
}

export function applyValues(target, changes, online) {
  if (online) return;
  for (const { key, min, max, step } of controls) {
    const value = changes[key];
    if (!Number.isFinite(value)) continue;
    const snapped = Math.round(value / step) * step;
    target[key] = Math.max(min, Math.min(max, Number(snapped.toFixed(2))));
  }
}
