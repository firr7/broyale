import { Vector3 } from 'three';

const probe = new Vector3();

// Never draw an intermediate frame inside a wall. Resolve against the live
// colliders, including edited builds. After a stall there may be no known
// path around a corner, so resume at the confirmed sample in a single frame.
export function clearPath(from, to, collide, radius = 0.7) {
  const d2 = from.distanceToSquared(to);
  if (d2 > 25) return false;
  const steps = Math.ceil(Math.sqrt(d2) / 0.35);
  for (let i = 1; i < steps; i++) {
    probe.lerpVectors(from, to, i / steps);
    const x = probe.x, z = probe.z;
    if (collide(probe, radius) && Math.abs(probe.x - x) + Math.abs(probe.z - z) > 0.015) return false;
  }
  return true;
}

export function newTrack() {
  return { to: new Vector3(), remaining: 0, queued: false };
}

// Keep the last bend when packets arrive in a burst, without building up a
// backlog. 'pos' stays authoritative for gameplay. Only 'view' is smoothed.
export function sample(rec, x, y, z, snap) {
  const { track, view, pos } = rec;
  if (snap) {
    pos.set(x, y, z);
    view.copy(pos);
    track.remaining = 0;
    track.queued = false;
    return;
  }
  if (pos.x === x && pos.y === y && pos.z === z) return;
  pos.set(x, y, z);
  if (track.remaining > 0) {
    track.queued = true;
    track.remaining = Math.min(track.remaining, 0.025);
  } else {
    track.to.copy(pos);
    track.remaining = 1 / 15;
  }
}

export function advance(rec, dt, collide) {
  const { track, view, pos } = rec;
  while (dt > 0 && track.remaining > 0) {
    const step = Math.min(dt, track.remaining);
    if (view.distanceToSquared(track.to) > 36 || (collide && !clearPath(view, track.to, collide))) {
      view.copy(track.to);
      track.remaining = 0;
    } else {
      view.lerp(track.to, step / track.remaining);
      track.remaining -= step;
    }
    dt -= step;
    if (!track.remaining && track.queued) {
      track.to.copy(pos);
      track.queued = false;
      track.remaining = 0.05;
    }
  }
}
