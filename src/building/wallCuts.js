import * as THREE from 'three';
import { BUILD_G as G, BUILD_H as H } from '../config/building.js';

// Counterclockwise boundary of the remaining wood. Reflect the entire
// outline, including the arch, when the other corner was selected.
function outline(cut) {
  const x = G / 2;
  let points;
  if (cut.startsWith('arch')) {
    const span = 2 * G / 3;
    points = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      points.push([-x + t * span, 2 * H / 3 + 0.3 - 0.94 * (2 * t - 1) ** 2]);
    }
    // Level the free end before mirroring so the trim meets the outer edge at 90°.
    points[0][1] = points[1][1];
    points.push([-x + span, 0], [x, 0], [x, H], [-x, H]);
  } else {
    points = [[-x, 0], [x, 0], [x, H]];
    if (cut.startsWith('corner')) points.push([G / 6, H], [-x, H * 2 / 3]);
    else points.push([-x, H / 3]);
  }
  if (cut.endsWith('Right')) points = points.reverse().map(([a, b]) => [-a, b]);
  return points.map(([a, b]) => new THREE.Vector2(a, b));
}

// Miter the trim at each vertex so neither the arch nor the diagonal
// has square beam ends projecting into the opening.
function inset(points, width) {
  const normals = points.map((p, i) => {
    const q = points[(i + 1) % points.length];
    return new THREE.Vector2(p.y - q.y, q.x - p.x).normalize();
  });
  return points.map((p, i) => {
    const a = normals[(i + points.length - 1) % points.length], b = normals[i];
    return p.clone().addScaledVector(a.clone().add(b), width / (1 + a.dot(b)));
  });
}

function extrude(shape, depth) {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function cutWall(cut) {
  const points = outline(cut);
  const border = new THREE.Shape(points);
  border.holes.push(new THREE.Path(inset(points, 0.26).reverse()));
  const panel = extrude(new THREE.Shape(inset(points, 0.1)), 0.28);
  const { position, uv } = panel.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) / G + 0.5) * 2, position.getY(i) / H * 1.6);
  return [panel, extrude(border, 0.42)];
}

// Sample the same outline for movement and ray tests. Flat spans use one
// box. Split sloping spans until each endpoint is within 5 cm of its box.
export function cutBoxes(cut) {
  const points = outline(cut), boxes = [];
  const xs = [...new Set(points.map(p => p.x))].sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) {
    const start = xs[i - 1], end = xs[i];
    const edges = [];
    for (let k = 0; k < points.length; k++) {
      const a = points[k], b = points[(k + 1) % points.length];
      if (Math.min(a.x, b.x) > start || Math.max(a.x, b.x) < end) continue;
      const slope = (b.y - a.y) / (b.x - a.x);
      edges.push({ slope, y: x => a.y + (x - a.x) * slope });
    }
    const [a, b] = edges;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(a.slope), Math.abs(b.slope)) * (end - start) / 0.1));
    for (let j = 0; j < steps; j++) {
      const left = start + (end - start) * j / steps, right = start + (end - start) * (j + 1) / steps;
      const x = (left + right) / 2, y1 = a.y(x), y2 = b.y(x);
      boxes.push(new THREE.Box3(new THREE.Vector3(left, Math.min(y1, y2), -0.21), new THREE.Vector3(right, Math.max(y1, y2), 0.21)));
    }
  }
  return boxes;
}
