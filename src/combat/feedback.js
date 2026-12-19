// Display effective damage, including a shot that crosses the shield boundary.
export function splitHit(damage, shield, health) {
  const absorbed = Math.min(shield, damage);
  const lost = Math.min(health, damage - absorbed);
  return { absorbed, lost, broken: shield > 0 && absorbed === shield };
}

export function bearing(origin, source) {
  return Math.atan2(source.x - origin.x, origin.z - source.z);
}

export function kickAim(state, kick, aim, crouch, random = Math.random()) {
  const scale = (aim ? 0.7 : 1) * (crouch ? 0.8 : 1);
  state.up = Math.min(0.13, state.up + kick.up * scale);
  state.side += (random * 2 - 1) * kick.side * scale;
  state.recovery = kick.recovery;
}

export function settleAim(state, dt) {
  const decay = Math.exp(-state.recovery * dt);
  state.up *= decay;
  state.side *= decay;
}
