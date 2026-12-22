// Shared calibration for the mesh and the hands in weapon-mount coordinates.
export const PICK_STRETCH = 1.35;
export const PICK_MODEL_SCALE = 0.72;
export const PICK_GRIP_Y = -0.1 * PICK_MODEL_SCALE;

// Retiming the wind-up must not change the damage or gathering rate.
export const PICK_IMPACT = 0.4;
export const PICK_PERIOD = 0.5;
export const pickPhase = elapsed => elapsed >= 0 && elapsed < PICK_PERIOD ? elapsed / PICK_PERIOD : -1;
