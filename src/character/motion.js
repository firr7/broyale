import * as THREE from 'three';
import { clamp, lerp, smooth01, angleDiff, approach } from '../core/math.js';
import { LEG_UP, LEG_LOW, HIP_REST, HIP_SIDE } from './body.js';

/* =====================================================================
   How the body moves: legs, hips, spine and head of every character.
   Each foot is planted on the ground and stays exactly there until it is lifted for the next step; the legs are then
   bent to reach the feet. So feet never slide, whatever the speed or direction, and they find slopes and stairs.
   The body on top has weight: springs for landings, starts, stops and hits.
   Everything is in the character's own space (+z forward, +x to its left, side 0 = right leg), feet kept in the world.
   ===================================================================== */
const motion = { on: true };
const LEG = (LEG_UP + LEG_LOW) * 0.997;
const ANKLE = 0.041, BALL = 0.24; // the model's foot joint: this high above the sole, this far behind the ball of the foot
const TAU = Math.PI * 2;

/** Values between a few measured speeds. */
const table = (points) => (v) => {
  if (v <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (v < points[i][0]) return lerp(points[i - 1][1], points[i][1], (v - points[i - 1][0]) / (points[i][0] - points[i - 1][0]));
  return points.at(-1)[1];
};
// one cycle (two steps) in seconds; how far ahead of the hips a foot lands and how far behind it leaves
const cycleTime = table([[1, 0.95], [3, 0.8], [5.5, 0.64], [11, 0.51], [16, 0.46]]);
const reachFront = table([[1, 0.22], [3, 0.5], [5.5, 0.72], [11, 0.56], [16, 0.66]]);
const reachBack = table([[1, 0.25], [3, 0.55], [5.5, 0.82], [11, 0.94], [16, 1.06]]);

const spring = (s, target, k, c, dt) => {
  // small steps: stays stable at low frame rates
  const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += ((target - s.x) * k - s.v * c) * h; s.x += s.v * h; }
  return s.x;
};
const newFoot = () => ({ x: 0, y: 0, z: 0, yaw: 0, planted: true, hold: false, u: 0, dur: 0.24, fx: 0, fy: 0, fz: 0, fyaw: 0, pitch: 0, fpitch: 0, slope: 0, roll: 0, since: 1, rise: 0.12 });

function resetMotion(a) {
  a.m = null;
  a.dead = null;
}
function startMotion(char, a, ground) {
  const m = a.m = {
    feet: [newFoot(), newFoot()], phase: 0, walking: false, stopped: 9, vx: 0, vz: 0, vy: 0, py: char.position.y, step: 0,
    hip: { x: 0, v: 0 }, leanF: { x: 0, v: 0 }, leanS: { x: 0, v: 0 }, hitF: { x: 0, v: 0 }, hitS: { x: 0, v: 0 }, lagX: { x: 0, v: 0 }, lagY: { x: 0, v: 0 },
    weight: 0, base: 0, twist: 0, air: false, yaw: a.yaw, pitch: 0, look: 0, idle: 0,
  };
  for (let i = 0; i < 2; i++) restSpot(char, a, i, m.feet[i], null, 0), (m.feet[i].y = ground ? ground(m.feet[i].x, m.feet[i].z, char.position.y + 0.7) : char.position.y);
  return m;
}
const spot = { x: 0, z: 0, yaw: 0 };
/** Where a foot stands when nobody is going anywhere: relaxed, or one foot forward when aiming or crouched. */
function restSpot(char, a, i, out, o, crouch) {
  const side = i ? 1 : -1, ready = Math.max(o?.aim ? 1 : 0, crouch);
  const lx = side * lerp(0.25, 0.3, ready), lz = i ? lerp(0.03, 0.34, ready) : lerp(-0.05, -0.3, ready);
  const s = Math.sin(a.yaw), c = Math.cos(a.yaw);
  out.x = char.position.x + lx * c + lz * s;
  out.z = char.position.z - lx * s + lz * c;
  out.yaw = a.yaw + side * lerp(0.2, i ? 0.05 : 0.55, ready);
  return out;
}
function lift(f, dur, rise, px, py, pz) {
  f.planted = false;
  f.u = 0; f.dur = dur; f.rise = rise;
  f.fx = f.x - px; f.fy = f.y - py; f.fz = f.z - pz; f.fyaw = f.yaw; f.fpitch = f.pitch; // (from here on it travels with the body)
}
/** From a to b with the same speed `s` (per whole move) at both ends. */
const glideTo = (a, b, s, u) => { const u2 = u * u, u3 = u2 * u; return a * (2 * u3 - 3 * u2 + 1) + s * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + s * (u3 - u2); };

const _hipQ = new THREE.Quaternion(), _hipInv = new THREE.Quaternion(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qt = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _joint = new THREE.Vector3(), _to = new THREE.Vector3(), _knee = new THREE.Vector3(), _pole = new THREE.Vector3(), _axis = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m4 = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** Turn of a leg part that hangs along `dir` with the knee side towards `pole`. */
function limb(out, dir, pole) {
  _y.copy(dir).negate();
  _z.copy(pole).addScaledVector(_y, -pole.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1);
  _z.normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m4.makeBasis(_x, _y, _z));
}
const thighQ = new THREE.Quaternion(), shinQ = new THREE.Quaternion();
/** Bend a leg so its ankle gets to `_to` (character space). Returns how far the shin leans (for the foot in the air). */
function bendLeg(rig, i, kneeYaw) {
  const leg = rig.legs[i];
  _joint.set(i ? HIP_SIDE : -HIP_SIDE, 0, 0).applyQuaternion(_hipQ).add(rig.hips.position);
  _to.sub(_joint);
  let d = _to.length() || 1e-4;
  _to.divideScalar(d);
  d = clamp(d, 0.35, LEG);
  const along = (LEG_UP * LEG_UP - LEG_LOW * LEG_LOW + d * d) / (2 * d), out = Math.sqrt(Math.max(0, LEG_UP * LEG_UP - along * along));
  _pole.set(Math.sin(kneeYaw), 0.12, Math.cos(kneeYaw));
  _pole.addScaledVector(_to, -_pole.dot(_to)).normalize();
  _knee.copy(_to).multiplyScalar(along).addScaledVector(_pole, out);
  limb(thighQ, _axis.copy(_knee).normalize(), _pole);
  _to.multiplyScalar(d).sub(_knee).normalize();
  const lean = Math.atan2(-(_to.x * Math.sin(kneeYaw) + _to.z * Math.cos(kneeYaw)), -_to.y);
  limb(shinQ, _to, _pole);
  leg.thigh.quaternion.copy(_hipInv).multiply(thighQ);
  leg.shin.quaternion.copy(_q.copy(thighQ).invert()).multiply(shinQ);
  return lean;
}

/**
 * The body for this frame. Uses the blends worked out by animateCharacter (a.aim, a.sprint, a.crouch, a.glide, a.dive)
 * and leaves in `a` what the arms need: a.phase (sin > 0: right leg forward), a.move, a.run.
 */
function moveBody(char, dt, o, rel) {
  const { rig, anim: a } = char.userData;
  const ground = o.ground;
  const m = a.m || startMotion(char, a, ground);
  const invDt = dt > 1e-5 ? 1 / dt : 0;
  const px = char.position.x, py = char.position.y, pz = char.position.z;
  const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
  const flying = !!o.gliding, dead = a.dead !== null && a.dead !== undefined;
  if (dead) a.dead += dt;

  /* ---------- speeds: raw, and smoothed for the steps ---------- */
  const rawX = (px - (m.px ?? px)) * invDt, rawZ = (pz - (m.pz ?? pz)) * invDt;
  m.px = px; m.pz = pz;
  const fast = Math.hypot(rawX, rawZ), cap = fast > 26 ? 26 / fast : 1;
  const wasX = m.vx, wasZ = m.vz;
  m.vx = approach(m.vx, rawX * cap, 16, dt);
  m.vz = approach(m.vz, rawZ * cap, 16, dt);
  const dy = py - m.py;
  m.py = py;
  const airborne = !!o.airborne && !flying && !dead;
  if (dt > 1e-5) m.vy = Math.abs(dy) > 3 ? 0 : airborne || flying ? approach(m.vy, dy * invDt, 30, dt) : 0;
  // steps, kerbs and floors: the body follows the feet's height smoothly instead of jumping
  if (!airborne && !flying && !m.air && Math.abs(dy) < 1.2) m.base = clamp(m.base - dy, -0.75, 0.75);
  m.base = approach(m.base, 0, 11, dt);
  m.climb = airborne || flying || m.air || Math.abs(dy) > 1.2 ? 0 : approach(m.climb || 0, dy * invDt, 7, dt); // uphill +, downhill -
  const v = Math.hypot(m.vx, m.vz);
  const moving = !flying && !airborne && !dead && v > 0.9;
  a.speed = v;
  a.move = approach(a.move, moving ? 1 : 0, 10, dt);
  const run = a.run = smooth01((v - 5.6) / 4.6) * (1 - a.crouch);
  const fwd = (m.vx * sy + m.vz * cy), left = (m.vx * cy - m.vz * sy);
  const ang = v > 0.3 ? Math.atan2(left, fwd) : 0, back = Math.abs(ang) > 1.95;
  const sideways = Math.abs(Math.sin(ang)), dirX = v > 0.3 ? m.vx / v : sy, dirZ = v > 0.3 ? m.vz / v : cy;
  a.legYaw = approach(a.legYaw || 0, moving ? clamp(back ? angleDiff(Math.PI, ang) : ang, -0.95, 0.95) * (1 - a.crouch * 0.35) : 0, 9, dt);

  /* ---------- the cycle of the steps ---------- */
  const short = (1 - 0.3 * sideways) * (back ? 0.78 : 1) * (1 - a.crouch * 0.18);
  const T = cycleTime(v) * lerp(1, short, 0.75), front = reachFront(v) * short, behind = reachBack(v) * short;
  const duty = clamp((front + behind) / Math.max(v * T, 0.1), 0.16, 0.64);
  const [r, l] = m.feet;
  if (moving && !m.walking) {
    // set off with the foot that is further behind; the other one waits its turn
    const first = (r.x - l.x) * dirX + (r.z - l.z) * dirZ <= 0 ? 0 : 1;
    m.phase = (duty + first * 0.5) % 1;
    m.feet[1 - first].hold = true;
    m.walking = true;
  } else if (!moving && m.walking) { m.walking = false; m.stopped = 0; }
  if (moving) m.phase = (m.phase + dt / T) % 1;
  else m.stopped += dt;
  a.phase = m.phase * TAU + Math.PI / 2;

  if (airborne) {
    /* ---------- in the air: legs gather going up, reach for the ground coming down ---------- */
    if (!m.air) { m.air = true; for (const f of m.feet) { f.planted = false; f.lx = f.x - px; f.ly = f.y - py; f.lz = f.z - pz; } m.lead = ((r.x - l.x) * dirX + (r.z - l.z) * dirZ) > 0 ? 0 : 1; m.going = v > 4 ? 1 : 0; }
    m.fall = Math.min(m.vy, 0);
    const up = smooth01((m.vy + 7) / 11), g = m.going, k = 1 - Math.exp(-13 * dt);
    m.feet.forEach((f, i) => {
      const lead = i === m.lead, side = i ? 1 : -1;
      const lx = side * lerp(0.26, 0.17, g), ly = lerp(lead ? 0.1 : 0.16, lerp(lead ? 0.42 : 0.3, lead ? 0.62 : 0.5, g), up);
      const lz = lerp(lead ? lerp(0.2, 0.5, g) : lerp(-0.16, -0.55, g), lerp(lead ? 0.12 : -0.2, lead ? 0.42 : -0.72, g), up);
      const yaw = a.yaw + a.legYaw * g, s = Math.sin(yaw), c = Math.cos(yaw);
      f.lx += (lx * c + lz * s - f.lx) * k; f.ly += (ly - f.ly) * k; f.lz += (-lx * s + lz * c - f.lz) * k;
      f.x = px + f.lx; f.y = py + f.ly; f.z = pz + f.lz;
      f.yaw += angleDiff(f.yaw, yaw + side * 0.08) * k;
      f.pitch = approach(f.pitch, lerp(0.3, lead ? 0.35 : 1.05, up), 10, dt);
      f.slope = approach(f.slope, 0, 10, dt); f.u = 1;
    });
  } else if (flying) {
    m.air = true; m.fall = 0; m.going = 0; m.lead = 0;
    m.feet.forEach((f, i) => { restSpot(char, a, i, f, null, 0); f.y = py + 0.12; f.planted = false; f.lx = f.x - px; f.ly = 0.12; f.lz = f.z - pz; f.pitch = 0.4; f.slope = 0; });
  } else {
    if (m.air) {
      /* ---------- touchdown: both feet down where they are, knees give ---------- */
      m.air = false;
      m.hip.v -= clamp(-m.fall * 0.62, 1.2, 8.5);
      m.feet.forEach((f) => { f.planted = true; f.hold = false; f.since = 0; f.y = ground ? ground(f.x, f.z, py + 0.7) : py; if (Math.abs(f.y - py) > 0.9) f.y = py; });
      m.phase = m.lead * 0.5;
      m.walking = moving;
      m.feet[1 - m.lead].hold = !moving;
      m.stopped = 0;
    }
    m.feet.forEach((f, i) => {
      const side = i ? 1 : -1, ph = (m.phase + i * 0.5) % 1;
      f.since += dt;
      if (Math.hypot(f.x - px, f.z - pz) > 3 || Math.abs(f.y - py) > 2.6) { // (moved by a teleport)
        restSpot(char, a, i, f, o, a.crouch); f.y = ground ? ground(f.x, f.z, py + 0.7) : py; f.planted = true; f.pitch = 0;
      }
      if (moving) {
        if (f.hold && ph < duty) f.hold = false;
        const far = (f.x - px) * dirX + (f.z - pz) * dirZ < -(behind + 0.3) && ph > duty * 0.4 && ph < 0.86; // left too far behind (a sharp turn, a sudden start)
        if (f.planted && ((ph >= duty && ph < 0.86 && !f.hold) || (far && f.since > 0.05))) { f.hold = false; lift(f, 0.2, (lerp(0.17, 0.6, run) + a.sprint * 0.12) * (back ? 0.5 : 1), px, py, pz); }
        // always down again exactly when its turn on the ground starts, so the steps never lose the beat
        if (!f.planted) f.dur = Math.max(0.04, ((ph < duty ? 0.02 : 1 - ph) * T) / Math.max(1 - f.u, 0.05));
      }
      if (f.planted) return;
      f.u = Math.min(1, f.u + dt / f.dur);
      if (moving) {
        // come down where the body will need the foot
        const yaw = a.yaw + a.legYaw, lane = side * lerp(0.17, 0.1, run);
        spot.x = px + dirX * front + lane * Math.cos(yaw);
        spot.z = pz + dirZ * front - lane * Math.sin(yaw);
        spot.yaw = yaw + side * 0.07;
      } else restSpot(char, a, i, spot, o, a.crouch);
      // the ground where it will land, seen from where the body will be by then
      let down = 0;
      if (ground) {
        const rest = (1 - f.u) * f.dur, then = py + m.climb * rest;
        down = ground(spot.x + m.vx * rest, spot.z + m.vz * rest, then + 0.75) - then;
        if (Math.abs(down) > 0.95) down = 0;
      }
      // it leaves and lands with the ground's own speed under the body, so there is no jerk at either end
      const pull = moving ? -Math.min(v * f.dur * 0.42, lerp(0.7, 1.25, run)) : 0, e = smooth01(f.u);
      f.x = px + glideTo(f.fx, spot.x - px, dirX * pull, f.u); f.z = pz + glideTo(f.fz, spot.z - pz, dirZ * pull, f.u);
      f.yaw = f.fyaw + angleDiff(f.fyaw, spot.yaw) * e;
      f.floor = lerp(f.fy, down, smooth01(f.u * 1.1));
      f.y = py + f.floor + f.rise * Math.sin(Math.PI * Math.min(1, f.u ** lerp(1, 0.78, run)));
      if (f.u >= 1) {
        const gy = py + down;
        f.planted = true; f.since = 0; f.y = gy;
        f.slope = 0;
        if (ground) {
          // lay the sole along the slope (not across the edge of a step)
          const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw), rise = ground(f.x + fx * 0.36, f.z + fz * 0.36, gy + 0.4) - gy;
          if (Math.abs(rise) < 0.27) f.slope = Math.atan2(rise, 0.36);
        }
      }
    });
    if (!moving && !dead && r.planted && l.planted) {
      /* ---------- standing: shuffle a foot when the body has turned or the stance is off ---------- */
      let worst = -1, most = 1;
      m.feet.forEach((f, i) => {
        restSpot(char, a, i, spot, o, a.crouch);
        const off = Math.hypot(f.x - spot.x, f.z - spot.z) / (m.stopped < 0.9 ? 0.13 : 0.22) , turn = Math.abs(angleDiff(f.yaw, spot.yaw)) / 0.42;
        if (Math.max(off, turn) > most) { most = Math.max(off, turn); worst = i; }
      });
      if (worst >= 0) lift(m.feet[worst], clamp(0.27 - most * 0.02, 0.17, 0.25), 0.13, px, py, pz);
    }
  }

  /* ---------- weight: which foot carries the body ---------- */
  const carry = airborne || flying ? 0 : (l.planted ? 1 : 0) - (r.planted ? 1 : 0);
  m.idle = moving || airborne || flying || o.aim ? 0 : m.idle + dt;
  const settle = Math.sin(a.t * 0.42) * smooth01((m.idle - 1) / 2);
  m.weight = approach(m.weight, carry + settle * 0.9, 9, dt);
  const accF = ((rawX * cap - wasX) * sy + (rawZ * cap - wasZ) * cy) / 11, accS = ((rawX * cap - wasX) * cy - (rawZ * cap - wasZ) * sy) / 11;
  const hush = 1 - a.aim * 0.55;
  spring(m.leanF, flying || dead ? 0 : clamp(accF, -1.2, 1.2) * 0.62 * hush, 75, 11, dt);
  spring(m.leanS, flying || dead ? 0 : clamp(accS, -1.2, 1.2) * 0.62 * hush, 75, 11, dt);
  spring(m.hip, 0, 190, 19, dt);
  m.hip.x = clamp(m.hip.x, -0.62, 0.2);
  spring(m.hitF, 0, 150, 13, dt); spring(m.hitS, 0, 150, 13, dt);

  /* ---------- hips ---------- */
  const footF = (f) => (f.x - px) * sy + (f.z - pz) * cy, rf = footF(r), lf = footF(l);
  const sprint = a.sprint * (1 - a.aim);
  m.twist = approach(m.twist, clamp((rf - lf) * 0.17, -0.3, 0.3) * (moving || airborne ? 1 : 0.55), 24, dt);
  // running, the body is lowest over the standing foot and highest in flight; walking it is the other way round
  const beat = Math.cos(2 * TAU * (m.phase - duty / 2)) * a.move;
  let y = HIP_REST - lerp(0.035, lerp(0.05, 0.12, run), a.move) - sprint * 0.035 - a.crouch * 0.6 + beat * lerp(0.028, -0.068, run) * (1 - a.crouch * 0.6) + m.hip.x + Math.sin(a.t * 1.9) * 0.006;
  const slack = Math.min(0, r.planted ? r.y - py : 0, l.planted ? l.y - py : 0); // the lower foot must still reach the ground
  y += clamp(slack, -0.6, 0) * (1 - a.move * 0.65) + m.base;
  const air = Math.max(a.glide, a.dive || 0);
  y = lerp(y, HIP_REST, air);
  const roll = -m.weight * lerp(0.045, 0.035, run) * (1 - a.crouch * 0.6);
  rig.hips.position.set(m.weight * lerp(0.075, 0.03, run) + m.hitS.x * 0.35 + m.leanS.x * 0.1, y, m.hitF.x * 0.35 + (moving ? 0.02 + sprint * 0.05 : 0) - a.crouch * 0.1);
  // skydiving: belly down, banking into the turns
  m.bank = approach(m.bank || 0, flying ? clamp(-left * 0.028, -0.5, 0.5) : 0, 4, dt);
  m.push = approach(m.push || 0, flying ? clamp(fwd * 0.045, -0.4, 0.9) : 0, 4, dt);
  _e.set(run * 0.05 * a.move + (a.dive || 0) * (1.22 + m.push * 0.22) + a.glide * m.push * 0.22, a.legYaw + m.twist, roll + m.bank * air + (a.dive || 0) * Math.sin(a.t * 1.7) * 0.06);
  rig.hips.quaternion.setFromEuler(_e);

  /* ---------- knocked out: the knees give way and the body tips over ---------- */
  if (dead) {
    const t = a.dead, buckle = smooth01(t / 0.42), tip = smooth01((t - 0.12) / 0.62) ** 1.35, d = a.deadDir;
    const thud = t > 0.72 ? Math.exp(-(t - 0.72) * 9) * Math.sin((t - 0.72) * 24) * 0.05 : 0;
    rig.hips.position.x = lerp(rig.hips.position.x, d.x * 0.85, tip);
    rig.hips.position.z = lerp(rig.hips.position.z, d.z * 0.85, tip);
    rig.hips.position.y = lerp(lerp(y, 0.95, buckle), 0.24, tip) + Math.max(0, thud);
    _qt.setFromAxisAngle(_axis.set(d.z, 0, -d.x).normalize(), tip * 1.5 - thud);
    rig.hips.quaternion.premultiply(_qt);
  }
  _hipQ.copy(rig.hips.quaternion);
  // a leg never gets longer: near the end of a stride the hips come down a little instead
  if (!dead && air < 0.5) {
    let need = Infinity;
    m.feet.forEach((f, i) => {
      if (!f.planted) return;
      _joint.set(i ? HIP_SIDE : -HIP_SIDE, 0, 0).applyQuaternion(_hipQ).add(rig.hips.position);
      const dx = f.x - px, dz = f.z - pz, h2 = (dx * cy - dz * sy - _joint.x) ** 2 + (dx * sy + dz * cy - _joint.z) ** 2;
      need = Math.min(need, f.y - py + ANKLE + (moving ? 0.19 * smooth01((((m.phase + i * 0.5) % 1 > 0.86 ? 0 : (m.phase + i * 0.5) % 1) / duty - 0.4) / 0.6) : 0) + Math.sqrt(Math.max(0.2, LEG * LEG - h2)));
    });
    m.drop = approach(m.drop || 0, Math.max(0, rig.hips.position.y - need), 26, dt);
    rig.hips.position.y -= Math.min(m.drop, lerp(0.4, 0.2, a.move));
  }
  _hipInv.copy(_hipQ).invert();

  /* ---------- legs to the feet ---------- */
  for (let i = 0; i < 2; i++) {
    const f = m.feet[i], leg = rig.legs[i], yaw = angleDiff(a.yaw, f.yaw), ph = (m.phase + i * 0.5) % 1;
    const fs = Math.sin(yaw), fc = Math.cos(yaw);
    let upBy = 0, ahead = 0;
    if (f.planted) {
      // the heel comes down first walking, and peels off before the foot leaves
      const w = ph > 0.86 ? 0 : clamp(ph / duty, 0, 1.15); // (0 just landed … 1 about to leave)
      const strike = moving && !f.hold ? -0.3 * (1 - run * 0.8) * (1 - smooth01(f.since / 0.09)) * (back ? 0 : 1) : 0;
      const peel = moving && !f.hold ? lerp(0.75, 0.95, run) * smooth01((w - 0.45) / 0.6) * (1 - sideways * 0.35) * (back ? 0.4 : 1) : 0;
      f.pitch = moving ? strike + peel : approach(f.pitch, 0, 16, dt);
      if (dead) {
        // the legs slide out from under the body
        const slip = smooth01((a.dead - 0.3) / 0.5) * (i ? 0.85 : 0.4), d = a.deadDir;
        ahead = 0; f.pitch = approach(f.pitch, d.z < 0 ? -0.9 : 0.9, 5, dt);
        f.sx = -d.x * slip; f.sz = -d.z * slip;
      }
      if (f.pitch > 0 && !dead) { const s = Math.sin(f.pitch), c = Math.cos(f.pitch); upBy = ANKLE * c + BALL * s - ANKLE; ahead = BALL + ANKLE * s - BALL * c; }
    }
    const dx = f.x - px, dz = f.z - pz;
    _to.set(dx * cy - dz * sy + fs * ahead, f.y - py + ANKLE + upBy + (f.planted ? 0 : (f.lift0 || 0) * (1 - f.u)), dx * sy + dz * cy + fc * ahead);
    if (dead) { _to.x += f.sx || 0; _to.z += f.sz || 0; }
    if (f.planted) { f.lift0 = upBy; f.ahead = ahead; } else if (!airborne && !flying) { const rest = (f.ahead || 0) * (1 - smooth01(f.u)); _to.x += fs * rest; _to.z += fc * rest; }
    if (!f.planted && !airborne && !flying && f.pitch > 0) {
      // a pointed toe clears the ground too while the foot swings
      _to.y = Math.max(_to.y, (f.floor || 0) + ANKLE * Math.cos(f.pitch) + BALL * Math.sin(f.pitch) + 0.05 * Math.sin(Math.PI * f.u));
    }
    const lean = bendLeg(rig, i, lerp(yaw, a.legYaw, 0.5) + (i ? 0.06 : -0.06) * (1 + a.crouch * 3));
    if (!f.planted && !airborne && !flying) {
      const w = Math.sin(Math.PI * f.u) ** 0.8;
      f.pitch = lerp(lerp(f.fpitch, moving && !back ? -0.3 * (1 - run * 0.8) : 0.05, smooth01(f.u)), lean + lerp(0.05, 0.28, run), w * (moving ? 0.9 : 0.3));
    }
    leg.footQ ||= new THREE.Quaternion();
    leg.footQ.setFromAxisAngle(Y, yaw).multiply(_q.setFromAxisAngle(X, f.pitch - f.slope * (f.planted ? 1 : 0)));
    if (air > 0.01) {
      // hanging from the glider the legs swing behind the movement; skydiving they trail, bent and fluttering
      const sway = Math.sin(a.t * 2.2 + i * 1.7), flap = Math.sin(a.t * 8.3 + i * 2.1) * 0.05, dv = (a.dive || 0) / Math.max(air, 0.01);
      const thigh = lerp(0.1 + sway * 0.06 + m.push * 0.55 - i * 0.12, 0.12 + sway * 0.05 + flap - m.push * 0.2, dv);
      const knee = lerp(0.35 + sway * 0.06 + i * 0.22 + m.push * 0.3, 0.8 + sway * 0.08 + flap * 1.6 - m.push * 0.35, dv);
      _q.setFromEuler(_e.set(thigh, 0, (i ? 1 : -1) * lerp(0.05, 0.2, dv) + m.bank * 0.4));
      _q2.setFromAxisAngle(X, knee);
      leg.thigh.quaternion.slerp(_q, air);
      leg.shin.quaternion.slerp(_q2, air);
      _qt.copy(_hipQ).multiply(_q).multiply(_q2).multiply(_q.setFromAxisAngle(X, lerp(0.35, 0.75, dv)));
      leg.footQ.slerp(_qt, air);
    }
  }

  /* ---------- spine and head ---------- */
  const spineYaw = clamp(rel * 0.45, -0.65, 0.65), headYaw = clamp(rel - spineYaw, -1.1, 1.1), look = clamp(o.pitch, -0.8, 0.8);
  const breathe = Math.sin(a.t * 1.9) * (0.014 + 0.012 * smooth01(m.idle)) * (1 - a.move * 0.5);
  const dip = Math.max(0, -m.hip.x);
  const lean = -look * 0.22 + lerp(0.05, 0.13, run) * a.move * (back ? -0.4 : 1) + a.crouch * 0.34 + sprint * 0.17 + a.glide * (0.1 - m.push * 0.12) + breathe
    + (moving ? clamp(m.climb / v, -0.5, 0.6) * (back ? -0.25 : 0.38) : 0) + m.leanF.x * 0.55 + m.hitF.x + dip * 0.75 + (airborne ? 0.05 + clamp(m.vy, -8, 8) * 0.012 : 0) + a.recoil * 0.02;
  m.pitch = approach(m.pitch, lean, 30, dt);
  const shoulders = -m.twist * lerp(0.5, 0.85, run) * (1 - a.aim * 0.8) * a.move;
  const tilt = clamp(-m.leanS.x * 0.5 - m.hitS.x - (moving ? left * 0.006 : 0), -0.4, 0.4) - roll * 0.9;
  rig.spine.rotation.set(m.pitch - run * 0.05 * a.move, spineYaw - a.legYaw - m.twist + shoulders, tilt);
  // left alone for a while, look around now and then
  const curious = smooth01((m.idle - 2.5) / 1.5) * smooth01(Math.sin(a.t * 0.37) * 2.2 - 0.6);
  m.look = approach(m.look, curious * Math.sin(a.t * 0.61) * 0.55, 3, dt);
  rig.head.rotation.set(-look * 0.75 - m.pitch * 0.62 + Math.cos(2 * TAU * (m.phase - duty / 2)) * 0.02 * run * a.move - (a.dive || 0) * 0.95 + m.hitF.v * 0.02, headYaw - shoulders * 0.9 + m.look, -tilt * 0.6);
  if (dead) {
    const limp = smooth01(a.dead / 0.4);
    rig.spine.rotation.x = lerp(rig.spine.rotation.x, 0.28 * Math.sign(a.deadDir.z || 1) * (1 - smooth01((a.dead - 0.4) / 0.4)), limp);
    rig.spine.rotation.y *= 1 - limp; rig.spine.rotation.z = lerp(rig.spine.rotation.z, 0.08, limp);
    rig.head.rotation.set(lerp(rig.head.rotation.x, 0.15, limp), lerp(rig.head.rotation.y, 0.4, limp), 0.12 * limp);
  }

  /* ---------- the weapon has weight too: it trails behind quick turns of the view ---------- */
  const turn = clamp(angleDiff(m.yaw, o.facing) * invDt, -9, 9), nod = clamp((o.pitch - (m.nod ?? o.pitch)) * invDt, -7, 7);
  m.yaw = o.facing; m.nod = o.pitch;
  spring(m.lagX, -turn * 0.03 * (1 - a.aim * 0.72), 130, 15, dt);
  spring(m.lagY, -nod * 0.028 * (1 - a.aim * 0.72), 130, 15, dt);
  return { spineYaw, sprint };
}

/** A blow that comes from `from` (world direction it pushes towards: x, z): the body gives and springs back. */
function flinch(char, push, strength = 1) {
  const a = char.userData.anim, m = a.m;
  if (!motion.on || char.userData.oldMotion || !m || a.dead != null) return;
  const len = Math.hypot(push.x, push.z) || 1, x = push.x / len, z = push.z / len, s = Math.sin(a.yaw), c = Math.cos(a.yaw), k = clamp(strength, 0.3, 1.4) * 4.6;
  m.hitF.v = clamp(m.hitF.v + (x * s + z * c) * k, -6, 6);
  m.hitS.v = clamp(m.hitS.v + (x * c - z * s) * k, -6, 6);
}
/** Fall down, pushed towards (x, z) in the world. False when this character can't (nothing to show). */
function knockOut(char, push) {
  const a = char.userData.anim;
  if (!motion.on || char.userData.oldMotion || !char.visible || !a.m || a.glide > 0.3 || a.dive > 0.3) return false;
  if (a.dead != null) return true;
  let x = push?.x || 0, z = push?.z || 0;
  const len = Math.hypot(x, z), s = Math.sin(a.yaw), c = Math.cos(a.yaw);
  if (len < 1e-3) { x = -s; z = -c; } else { x /= len; z /= len; }
  a.deadDir = { x: x * c - z * s, z: x * s + z * c };
  a.dead = 0;
  for (const f of a.m.feet) if (!f.planted) { f.planted = true; f.y = char.position.y; }
  return true;
}

export { motion, moveBody, resetMotion, flinch, knockOut };
