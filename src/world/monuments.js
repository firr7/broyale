import * as THREE from 'three';
import { glowMat, mats } from '../graphics/materials.js';
import { TAU } from '../core/math.js';

// Local space of the landmark. Keep ornament off the projectile mesh.
const trim = { collide: false };
const gold = mats.gold, iron = '#263843', cream = '#fff0cc', red = '#b3272b';
const tilt = (z, y = 0) => ({ rot: [0, y, z], ...trim });

function pennant(k, x, y, z, color) {
  k.cyl(iron, 0.08, 0.13, 5, x, y + 2.3, z, trim);
  k.geo(gold, new THREE.OctahedronGeometry(0.35), x, y + 4.9, z, trim);
  for (let i = 0; i < 6; i++) {
    k.box(color, 0.86, 2.4 - 0.34 * i, 0.14, x + 0.4 + i * 0.8, y + 3.28, z + Math.sin(i) * 0.32,
      tilt(0, -Math.cos(i) * 0.35));
  }
}

function gallery(k, r, y, paint, count = 12) {
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count;
    k.box(paint, 0.14, 1.4, 0.14, r * Math.sin(a), y + 0.7, r * Math.cos(a), trim);
  }
  k.geo(paint, new THREE.TorusGeometry(r, 0.11, 4, count).rotateX(Math.PI / 2), 0, y + 1.36, 0, trim);
}

export function turret(k, x, z, stone) {
  const slate = '#23437a';
  k.cyl('#7d6e65', 5.38, 5.05, 0.8, x, 13.45, z, trim);
  k.cyl(stone, 3.45, 3.9, 6, x, 17, z, { block: true });
  for (let i = 0; i < 8; i++) {
    const a = TAU * i / 8;
    k.box(iron, 0.8, 2.35, 0.32, x + 3.62 * Math.sin(a), 17.45, z + 3.62 * Math.cos(a), tilt(0, a));
  }
  k.round(x, z, 3.25, 20, 25);
  k.round(x, z, 1.6, 25, 30);
  k.cyl(gold, 4.8, 4.3, 0.5, x, 19.8, z, trim);
  k.cyl(slate, 3.1, 5.3, 3.6, x, 21.8, z, { seg: 10 });
  k.cyl(gold, 3.18, 3.32, 0.42, x, 23.6, z, trim);
  k.cone('#295492', 3.6, 9.5, x, 28.5, z, { seg: 10 });
  pennant(k, x, 33, z, '#b82141');
}

const gateHalf = 5, pierWidth = 2.2;

// Each destructible stretch ends at the outer edge of the permanent pier.
// Keep the original movement collider and its centre for multiplayer layout IDs.
export function castleWall(k, side, alongX, s, half, stone, dark) {
  const edge = gateHalf + pierWidth;
  const mid = half * (s + edge) / 2, length = s - edge;
  const wall = side * s, center = half * (s + gateHalf) / 2, radius = (s - gateHalf) / 2;
  if (alongX) {
    k.box(stone, length, 12, 2.4, mid, 2, wall);
    k.block(center, wall, radius, 1.2, -4, 8);
  } else {
    k.box(stone, 2.4, 12, length, wall, 2, mid);
    k.block(wall, center, 1.2, radius, -4, 8);
  }
  // Skip the first merlon, previously embedded in the gatehouse.
  for (let m = gateHalf + 4.5; m < s - 4; m += 3) {
    if (alongX) k.box(dark, 1.4, 1.4, 2.4, half * m, 8.7, wall, trim);
    else k.box(dark, 2.4, 1.4, 1.4, wall, 8.7, half * m, trim);
  }
}

export function gate(k, side, alongX, s, stone) {
  const beam = (paint, length, height, depth, offset, y, out, options = trim) => {
    const edge = side * (s + out);
    if (alongX) k.box(paint, length, height, depth, offset, y, edge, options);
    else k.box(paint, depth, height, length, edge, y, offset, options);
  };
  // The lintel fits between the piers without sharing their front faces.
  for (const sign of [-1, 1]) {
    beam(stone, pierWidth, 10.5, 3.4, sign * (gateHalf + pierWidth / 2), 5.25, 0, { block: true });
  }
  beam(stone, gateHalf * 2, 2, 3.4, 0, 9.5, 0, { collide: true });
  for (let j = 0; j < 3; j++) beam('#23437a', 16 - j * 2, 0.7, 5 - j * 1.2, 0, 10.85 + j * 0.7, 0);
  for (const sign of [-1, 1]) {
    beam('#ad213f', 1.9, 5.8, 0.14, sign * 6.1, 7.4, 1.8);
    beam(gold, 2, 0.46, 0.17, sign * 6.1, 4.8, 1.82);
    beam(gold, 0.56, 2.75, 0.17, sign * 6.1, 8.5, 1.82);
  }
}

function wheel(k, x, y, z, r, paint, paddles) {
  k.geo(paint, new THREE.TorusGeometry(r, r * 0.085, 5, 18), x, y, z, trim);
  for (let j = 0; j < 12; j++) {
    const a = TAU * j / 12;
    if (j < 6) k.box(paint, 0.22, r * 2, 0.32, x, y, z, tilt(a));
    if (paddles) k.box('#c58648', 1.15, 0.5, 1.85, x - Math.sin(a) * r, y + Math.cos(a) * r, z, tilt(a));
  }
  k.cyl(gold, 0.63, 0.63, 1.8, x, y, z, { rot: [Math.PI / 2, 0, 0], ...trim });
}

export function lookout(k, mill) {
  k.block(0, 0, 3.4, 3.4, 14.75, 20.25);
  if (mill) {
    for (const s of [-1, 1]) {
      k.box('#ab3723', 6.7, 0.48, 9.6, s * 2.55, 20.25, 0, tilt(-s * 0.62));
      wheel(k, 0, 11.6, 3.95 * s, 5.6, '#59351f', true);
    }
    k.box('#65402b', 0.7, 0.7, 9, 0, 11.6, 0, trim);
  } else {
    k.box('#f5ab4d', 6.2, 2.8, 6.2, 0, 17.4, 0);
    for (const side of [-1, 1]) for (const x of [-1.1, 1.1]) {
      k.box(iron, 0.21, 2.8, 0.16, x, 17.4, side * 3.15, trim);
      k.box(iron, 0.16, 2.8, 0.21, side * 3.15, 17.4, x, trim);
    }
    k.cone('#136b67', 7.2, 5.4, 0, 21.35, 0, { seg: 4, rotY: Math.PI / 4 });
    k.cyl(cream, 1.36, 1.36, 2.6, 0, 24.4, 0, { seg: 8 });
    k.cone('#11484c', 2.4, 2.8, 0, 27, 0);
    pennant(k, 0, 28.3, 0, '#f58619');
  }
}

export function windmill(k, paint) {
  k.cyl(paint, 3.75, 3.82, 1.2, 0, 0.6, 0, { seg: 8, ...trim });
  k.cyl(paint, 2.78, 2.86, 0.9, 0, 13.65, 0, { seg: 8, ...trim });
  k.cyl('#69442c', 3.7, 3.5, 0.47, 0, 8, 0, { seg: 12, ...trim });
  gallery(k, 3.62, 8.2, '#69442c');
  for (let j = 1; j < 8; j++) {
    const a = j * TAU / 8;
    k.box('#394049', 0.94, 1.65, 0.45, Math.sin(a) * 2.83, 11.38, Math.cos(a) * 2.83, tilt(0, a));
  }
  k.geo(gold, new THREE.OctahedronGeometry(0.5), 0, 18.45, 0, trim);
}

export function mineshaft(k) {
  const oxide = '#a73222';
  k.box(oxide, 1.3, 24, 1.3, 0, 12.5, 0, { block: true });
  for (const side of [-1, 1]) {
    for (const z of [-1.3, 1.3]) {
      k.box(oxide, 0.75, 24.5, 0.65, side * 2.76, 12, z, tilt(-side * 0.13));
      k.block(side * 1.45, z, 0.4, 0.33, 0, 5);
    }
    for (let j = 0; j < 5; j++) {
      k.box(iron, 4 + j, 0.36, 0.33, 0, 5 + j * 4.4, side * 1.45, trim);
      k.box('#e77934', 0.35, 6.2 + j * 0.7, 0.32, 0, 7.2 + j * 4.4, side * 1.45, tilt((j % 2 ? 1 : -1) * (0.79 + j * 0.07)));
    }
    wheel(k, 0, 27.5, side * 2.4, 4.6, iron, false);
  }
  k.box(oxide, 10, 0.85, 6.2, 0, 24, 0, { block: true });
  k.box('#ea8e2d', 0.85, 0.85, 6, 0, 27.5, 0);
  for (const side of [-1, 1]) k.cyl(iron, 0.09, 0.09, 21, 4.6, 17, 2.4 * side, trim);
  k.cyl(oxide, 1.65, 1.19, 2.5, 4.6, 6.55, 0, { seg: 8 });
  k.box(iron, 0.35, 0.35, 5.1, 4.6, 7.7, 0);
}

export function crane(k) {
  const paint = '#f9ae19';
  k.box('#1c586a', 3.16, 1.49, 2.72, 0, 25.72, 0, trim);
  k.box(paint, 30, 0.28, 1.05, 5, 29.7, 0, trim);
  for (let j = 0; j < 15; j++) k.box(paint, 0.3, 2.85, 0.55, j * 2 - 9, 28.66, 0, tilt(j % 2 ? 0.79 : -0.79));
  k.box(paint, 0.85, 7, 0.85, 0, 32, 0);
  for (const x of [-9, 19]) k.box(iron, Math.hypot(x, 5.8), 0.16, 0.16, x / 2, 32.6, 0, tilt(-Math.atan(5.8 / x)));
  for (const x of [-8.6, 17]) k.box(iron, 3, 0.48, 2.85, x, x < 0 ? 26 : 16.4, 0, trim);
}

export function foundry(k, place) {
  k.cyl(iron, 5.2, 4.7, 0.9, 0, 15, 0);
  k.round(0, 0, 4.35, 14.55, place.island === 'arena' ? 33 : place.layout === 'yard' ? 24 : 16);
  if (place.layout === 'yard') {
    k.cyl('#246079', 4.3, 4.3, 7.6, 0, 19.2, 0, { seg: 18 });
    for (const y of [16, 20, 22.7]) k.cyl('#c05726', 4.48, 4.48, 0.54, 0, y, 0, { seg: 18, ...trim });
    k.cone('#af411d', 4.8, 3.4, 0, 24.7, 0, { seg: 18 });
    k.cyl(iron, 0.66, 0.66, 1.65, 0, 26.4, 0);
    gallery(k, 4.9, 15.43, '#e3903c');
  } else if (place.island === 'arena') {
    // Flared cooling tower with an open, dark throat.
    const sections = [[15.4, 5.1], [17, 5.5], [22, 3.9], [26, 3.4], [29, 3.5], [31, 4.2], [33, 5]];
    for (let j = 1; j < sections.length; j++) {
      const [y, r] = sections[j], [y0, r0] = sections[j - 1];
      k.cyl(j % 3 === 1 ? '#ee8516' : '#87929d', r, r0, y - y0, 0, (y + y0) / 2, 0, { open: true, seg: 16 });
    }
    k.cyl(iron, 5.15, 5.15, 0.55, 0, 33, 0, { seg: 16 });
    k.cyl('#17232e', 4.65, 4.65, 0.12, 0, 33.3, 0, { seg: 16, ...trim });
  } else {
    for (const [x, z, h] of [[-2.55, 1.5, 17], [2.55, 1.5, 13], [0, -2.35, 23]]) {
      const top = 15 + h;
      k.round(x, z, 1.6, 15, top);
      k.cyl('#823526', 1.33, 1.97, h, x, 15 + h / 2, z);
      for (const y of [top - 6, top - 2]) k.cyl(cream, 1.63, 1.68, 1.54, x, y, z, trim);
      k.cyl(iron, 1.8, 1.74, 0.94, x, top, z);
      k.cyl(mats.lamp, 1.36, 1.36, 0.1, x, top + 0.49, z, trim);
    }
    gallery(k, 5, 15.43, iron);
  }
}

// A striped regatta sail made from tapered panels, visible from
// either shore. Extrusion gives the silhouette a thin coloured edge.
export function regatta(k) {
  k.cyl('#124260', 2.4, 3.6, 3.1, 0, 3.65, 0, { block: true });
  k.cyl(gold, 2.6, 2.6, 0.48, 0, 5.26, 0, trim);
  k.cyl('#643922', 0.26, 0.52, 24, 0, 17, 0, { block: true });
  for (const side of [-1, 1]) {
    const right = side > 0;
    const foot = right ? 9 : 7, height = right ? 19 : 15, w = right ? 11 : 9;
    for (let m = 0; m < 4; m++) {
      const span = w * (1 - m / 4);
      k.block(side * span * 0.48, -span * 0.14, span / 2, 0.12, foot + height * m / 4, foot + height * (m + 1) / 4, side * 0.28);
    }
    const edge = t => 0.4 + w * (1 - t) * (1 + 0.26 * t);
    for (let i = 0; i < 6; i++) {
      const t = i / 6, u = (i + 1) / 6;
      const shape = new THREE.Shape();
      shape.moveTo(0.39, height * t);
      shape.lineTo(edge(t), height * t + (1 - t) * 1.6);
      shape.lineTo(edge(u), height * u + (1 - u) * 1.6);
      shape.lineTo(0.39, height * u);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
      const paint = right ? '#e54925' : '#0984a1';
      k.geo(i === 1 || i === 4 ? cream : paint, g, 0, foot, 0, { rot: [0, right ? 0.28 : Math.PI - 0.28, 0] });
    }
    k.box('#633a27', w + 1.5, 0.33, 0.33, side * w * 0.48, foot + 0.63, -w * 0.14, tilt(side * 0.14, side * 0.28));
  }
  pennant(k, 0, 28.7, 0, red);
}

export function lantern(k) {
  gallery(k, 3.03, 24.6, iron);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    k.box(iron, 0.17, 2.8, 0.17, 1.61 * Math.sin(a), 25.87, 1.61 * Math.cos(a), trim);
  }
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const r = 3.05 - i * 0.3;
    k.box(iron, 0.8, 1.74, 0.36, 0, 5 + i * 5.5, side * r, trim);
  }
  k.cyl(iron, 0.08, 0.16, 3.5, 0, 30.2, 0, trim);
  k.geo(mats.lamp, new THREE.OctahedronGeometry(0.39), 0, 32, 0, trim);
}

export function orbits(k, y, radius) {
  for (const sign of [-1, 1]) {
    k.geo(gold, new THREE.TorusGeometry(radius, 0.16, 5, 32), 0, y, 0, { rot: [0.83, sign * 0.94, 0], ...trim });
  }
}

export function spring(k, lotus) {
  const turquoise = glowMat('#299ada', '#008fcf', 0.48);
  const violet = glowMat('#784cc9', '#5434db', 0.51);
  const petal = glowMat('#e84b9b', '#ad2191', 0.42);
  if (lotus) {
    for (let i = 0; i < 16; i++) {
      const a = TAU * i / 16, r = i % 2 ? 3.1 : 2;
      const g = new THREE.OctahedronGeometry(1).scale(1.45, i % 2 ? 4 : 5.7, 1.28);
      k.geo(i % 2 ? petal : '#ef86bf', g, r * Math.sin(a), i % 2 ? 3.5 : 6, r * Math.cos(a),
        { rot: [i % 2 ? 0.92 : 0.36, a, 0] });
    }
    k.geo(gold, new THREE.OctahedronGeometry(2.4).scale(1, 2.23, 1), 0, 11.45, 0);
    k.geo(mats.lamp, new THREE.OctahedronGeometry(0.8), 0, 18.4, 0, trim);
  } else {
    k.geo(turquoise, new THREE.OctahedronGeometry(2.82).scale(1, 3.65, 1), 0, 11, 0);
    for (let i = 0; i < 7; i++) {
      const a = TAU * i / 7, h = i % 2 ? 6.8 : 4;
      k.geo(i % 2 ? violet : '#7ee5ee', new THREE.OctahedronGeometry(1).scale(1.47, h, 1.45),
        Math.sin(a) * 3.6, h, Math.cos(a) * 3.6, { rot: [0.42, a, 0] });
    }
    orbits(k, 13.6, 6.8);
    k.geo(mats.lamp, new THREE.OctahedronGeometry(0.9), 0, 23, 0, trim);
  }
}
