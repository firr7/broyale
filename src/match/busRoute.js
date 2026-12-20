import * as THREE from 'three';
import { MAX_COAST, ISLANDS, landEdge, PLAY_EDGE } from '../world/terrain.js';
import { lerp } from '../core/math.js';

export function configureRoute(route, isl, duration, angle, offset) {
  const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const edge = isl.max + 40;
  route.dir.copy(dir);
  route.start.copy(dir).multiplyScalar(-edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  route.end.copy(dir).multiplyScalar(edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  route.start.x += isl.x; route.start.z += isl.z;
  route.end.x += isl.x; route.end.z += isl.z;
  // the doors are open only over the island itself: inside the edge of the play area (jumping before it used to
  // throw you onto the edge, in front of the bus)
  let first = -1, last = -1;
  for (let i = 0; i <= 400; i++) {
    const t = i / 400;
    const x = lerp(route.start.x, route.end.x, t), z = lerp(route.start.z, route.end.z, t);
    if (landEdge(x, z) < PLAY_EDGE - 0.05) { if (first < 0) first = t; last = t; }
  }
  if (first < 0) { first = 0.3; last = 0.7; }
  if (isl === ISLANDS.main) {
    // At t=5 reach the same safe entry point on every heading. Encode the
    // faster motion in the endpoints already sent to guests by the host.
    const speed = 2 * edge / duration * 1.15;
    route.dropIn = 5;
    route.dropOut = route.dropIn + (last - first) * 2 * edge / speed;
    route.start.lerp(route.end, first).addScaledVector(dir, -speed * route.dropIn);
    route.end.copy(route.start).addScaledVector(dir, speed * duration);
  } else {
    route.dropIn = first * duration;
    route.dropOut = last * duration;
  }
  route.autoDrop = Math.max(route.dropIn + 4, route.dropOut - 0.8);
}
