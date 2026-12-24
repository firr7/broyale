import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { TAU, lerp } from '../core/math.js';

/* =====================================================================
   Battle bus
   ===================================================================== */
const BUS_SCALE = 1.8;
/* The Versus arena is small, so players drop from a flying van: a delivery van with four rotors on outriggers
   and two small jets at the back. Built in the same frame as the bus (+x is the front). */
function makeVan() {
  const van = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: '#f2b233', roughness: 0.45, metalness: 0.15 });
  const paint2 = new THREE.MeshStandardMaterial({ color: '#2f6db5', roughness: 0.5, metalness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23292d', roughness: 0.7, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#d7dde0', roughness: 0.2, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: '#9fd8e6', emissive: '#3f8d9c', emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1c1f22', roughness: 0.9 });
  const light = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe7a3', emissiveIntensity: 1.6, roughness: 0.2 });
  const add = (geometry, material, x, y, z, parent = van) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const W = 2.6;
  // body: tall box with a sloped nose
  const profile = new THREE.Shape();
  profile.moveTo(-3, -1.1);
  profile.lineTo(2.6, -1.1);
  profile.quadraticCurveTo(3.1, -1.1, 3.1, -0.5);
  profile.lineTo(3.1, 0.1);
  profile.lineTo(2.3, 1.5);
  profile.lineTo(-2.8, 1.5);
  profile.quadraticCurveTo(-3, 1.5, -3, 1.3);
  profile.lineTo(-3, -1.1);
  const bodyGeometry = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2, curveSegments: 6 });
  bodyGeometry.translate(0, 0, -W / 2);
  add(bodyGeometry, paint, 0, 0, 0).castShadow = true;
  const side = W / 2 + 0.13;
  for (const s of [-1, 1]) {
    add(B(5.6, 0.32, 0.04), paint2, -0.2, -0.35, s * side); // stripe
    add(B(1.0, 0.75, 0.04), glass, 1.75, 0.65, s * side); // cab window
    add(B(0.06, 2.1, 0.05), dark, -0.5, 0.2, s * (side + 0.01)); // sliding door seam
  }
  const slant = Math.atan2(0.8, 1.4);
  const screen = add(B(0.06, 1.4, 2.2), glass, 2.72, 0.82, 0);
  screen.rotation.z = slant;
  add(B(0.08, 0.5, 2.0), dark, 3.17, -0.55, 0); // grille
  for (const z of [-0.9, 0.9]) add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14).rotateZ(Math.PI / 2), light, 3.2, -0.25, z);
  add(B(0.25, 0.28, W + 0.3), chrome, 3.2, -1.05, 0);
  add(B(0.25, 0.28, W + 0.3), chrome, -3.05, -1.05, 0);
  add(B(0.05, 1.5, 2.2), dark, -3.13, 0.3, 0); // back doors
  for (const x of [-1.9, 2.0]) for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.52, 0.52, 0.4, 16).rotateX(Math.PI / 2), rubber, x, -1.15, s * (W / 2 - 0.05));
    add(new THREE.CylinderGeometry(0.28, 0.28, 0.42, 12).rotateX(Math.PI / 2), chrome, x, -1.15, s * (W / 2 - 0.05));
  }
  // four rotors on outriggers
  const rotors = [];
  for (const x of [-2.2, 2.0]) for (const s of [-1, 1]) {
    add(B(0.18, 0.14, 1.9), dark, x, 1.35, s * (side + 0.8));
    add(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10), dark, x, 1.6, s * (side + 1.7));
    const rotor = new THREE.Group();
    rotor.position.set(x, 1.9, s * (side + 1.7));
    add(B(2.6, 0.04, 0.24), dark, 0, 0, 0, rotor);
    add(B(0.24, 0.04, 2.6), dark, 0, 0, 0, rotor);
    add(new THREE.CylinderGeometry(1.45, 1.45, 0.02, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#dfe7ea', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), 0, 0, 0, rotor);
    van.add(rotor);
    rotors.push(rotor);
  }
  // little jets at the back
  const flames = new THREE.Group();
  flames.position.set(-3.6, -0.3, 0);
  const flameMaterial = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const z of [-0.8, 0.8]) {
    add(new THREE.CylinderGeometry(0.34, 0.4, 0.9, 14).rotateZ(Math.PI / 2), dark, -3.25, -0.3, z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.6, 10).rotateZ(Math.PI / 2).translate(-0.8, 0, 0), flameMaterial);
    cone.position.z = z;
    flames.add(cone);
  }
  van.add(flames);
  van.userData.rotors = rotors;
  van.userData.flame = flames;
  van.scale.setScalar(1.15);
  return van;
}

function makeBus() {
  // Local axes: +x is the front of the bus, +y up, z across. Built at 1 unit ≈ 1 m, then scaled by BUS_SCALE.
  const group = new THREE.Group();
  const busBody = new THREE.Group(); // the bus itself; the van (Versus) sits in the same group
  group.add(busBody);
  const paint = new THREE.MeshStandardMaterial({ color: '#3d7bb3', roughness: 0.45, metalness: 0.15 });
  const paintDark = new THREE.MeshStandardMaterial({ color: '#2b5a85', roughness: 0.55, metalness: 0.15 });
  const cream = new THREE.MeshStandardMaterial({ color: '#f1e3b8', roughness: 0.6 });
  const trim = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.4, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#d7dde0', roughness: 0.2, metalness: 0.9 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1c1f22', roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23292d', roughness: 0.7, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: '#9fd8e6', emissive: '#3f8d9c', emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.3 });
  const headlight = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe7a3', emissiveIntensity: 1.6, roughness: 0.2 });
  const taillight = new THREE.MeshStandardMaterial({ color: '#ff5a4a', emissive: '#e0332a', emissiveIntensity: 1.2, roughness: 0.3 });
  const add = (geometry, material, x, y, z, parent = busBody) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // --- body: a side profile (short hood, slanted windscreen, rounded roof edges) extruded across the width ---
  const W = 4.0;
  const profile = new THREE.Shape();
  profile.moveTo(-5.6, -1.5);
  profile.lineTo(5.3, -1.5);
  profile.quadraticCurveTo(6.0, -1.5, 6.0, -0.8);
  profile.lineTo(6.0, -0.15);
  profile.quadraticCurveTo(5.95, 0.25, 5.4, 0.3);
  profile.lineTo(4.95, 0.35);
  profile.lineTo(4.55, 2.0);
  profile.quadraticCurveTo(4.45, 2.35, 4.0, 2.35);
  profile.lineTo(-5.1, 2.35);
  profile.quadraticCurveTo(-5.6, 2.35, -5.6, 1.85);
  profile.lineTo(-5.6, -1.5);
  const bodyGeometry = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.14, bevelSegments: 2, curveSegments: 8 });
  bodyGeometry.translate(0, 0, -W / 2);
  const body = add(bodyGeometry, paint, 0, 0, 0);
  body.castShadow = true;
  const side = W / 2 + 0.15; // just outside the bevelled skin

  // two-tone: cream upper band around the windows, gold pin stripe, darker skirt
  for (const s of [-1, 1]) {
    add(B(9.9, 1.55, 0.05), cream, -0.35, 1.15, s * side);
    add(B(10.9, 0.1, 0.06), trim, 0.1, 0.28, s * (side + 0.01));
    add(B(10.9, 0.55, 0.05), paintDark, 0.1, -1.15, s * side);
  }
  // side windows with dark frames
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = -4.35 + i * 1.62;
      if (s > 0 && i === 4) continue; // door goes here on the right side
      add(B(1.42, 1.2, 0.04), dark, x, 1.2, s * (side + 0.02));
      add(B(1.24, 1.02, 0.05), glass, x, 1.22, s * (side + 0.03));
    }
  }
  // folding door (right side, front)
  add(B(1.3, 2.3, 0.05), dark, 2.13, 0.55, side + 0.02);
  for (const dx of [-0.31, 0.31]) add(B(0.52, 0.95, 0.05), glass, 2.13 + dx, 1.15, side + 0.04);
  for (const dx of [-0.31, 0.31]) add(B(0.52, 0.8, 0.05), glass, 2.13 + dx, 0.0, side + 0.04);
  add(B(0.06, 2.25, 0.07), chrome, 2.13, 0.55, side + 0.05);
  // windscreen (follows the slant) with a centre pillar and wipers
  const slant = Math.atan2(4.95 - 4.55, 2.0 - 0.35);
  const screen = add(B(0.06, 1.55, 3.6), glass, 4.78, 1.18, 0);
  screen.rotation.z = slant;
  const pillar = add(B(0.08, 1.6, 0.12), dark, 4.8, 1.18, 0);
  pillar.rotation.z = slant;
  for (const z of [-0.9, 0.9]) {
    const wiper = add(B(0.05, 0.05, 1.1), dark, 4.98, 0.5, z);
    wiper.rotation.x = z > 0 ? 0.5 : -0.5;
  }
  // rear window + tail lights + ladder
  add(B(0.05, 1.0, 3.0), dark, -5.76, 1.25, 0);
  add(B(0.06, 0.85, 2.8), glass, -5.78, 1.27, 0);
  for (const z of [-1.6, 1.6]) add(B(0.08, 0.5, 0.36), taillight, -5.77, -0.55, z);
  for (const z of [-0.5, 0.5]) add(B(0.06, 2.6, 0.06), chrome, -5.82, 0.9, z);
  for (let i = 0; i < 5; i++) add(B(0.06, 0.05, 1.0), chrome, -5.82, -0.2 + i * 0.5, 0);

  // --- front: grille, headlights, bumper, number plate ---
  add(B(0.08, 0.75, 2.2), dark, 6.12, -0.55, 0);
  for (let i = 0; i < 5; i++) add(B(0.05, 0.05, 2.1), chrome, 6.17, -0.82 + i * 0.14, 0);
  for (const z of [-1.45, 1.45]) {
    const lamp = add(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 16).rotateZ(Math.PI / 2), chrome, 6.1, -0.4, z);
    lamp.castShadow = false;
    add(new THREE.CylinderGeometry(0.23, 0.23, 0.05, 16).rotateZ(Math.PI / 2), headlight, 6.18, -0.4, z);
  }
  add(B(0.3, 0.32, W + 0.5), chrome, 6.15, -1.38, 0);
  add(B(0.3, 0.32, W + 0.5), chrome, -5.75, -1.38, 0);
  add(B(0.04, 0.24, 0.7), cream, 6.31, -1.38, 0);
  // mirrors on stalks
  for (const s of [-1, 1]) {
    add(B(0.6, 0.05, 0.05), dark, 5.35, 1.0, s * (side + 0.25));
    add(B(0.1, 0.5, 0.3), dark, 5.62, 0.9, s * (side + 0.45));
  }

  // --- wheels in dark arches ---
  for (const x of [-3.5, 3.55]) {
    for (const s of [-1, 1]) {
      add(B(1.9, 0.9, 0.08), rubber, x, -1.2, s * (side + 0.01));
      const tyre = add(new THREE.CylinderGeometry(0.78, 0.78, 0.55, 20).rotateX(Math.PI / 2), rubber, x, -1.55, s * (W / 2 - 0.1));
      tyre.castShadow = true;
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.58, 14).rotateX(Math.PI / 2), chrome, x, -1.55, s * (W / 2 - 0.1));
      add(new THREE.CylinderGeometry(0.14, 0.14, 0.62, 8).rotateX(Math.PI / 2), trim, x, -1.55, s * (W / 2 - 0.1));
    }
  }

  // --- roof: rack with luggage, roof lights ---
  for (const s of [-1, 1]) add(B(8.2, 0.12, 0.12), chrome, -0.6, 2.75, s * 1.55);
  for (let i = 0; i < 5; i++) add(B(0.1, 0.4, 3.2), chrome, -4.4 + i * 1.9, 2.6, 0);
  add(B(1.6, 0.7, 1.1), new THREE.MeshStandardMaterial({ color: '#9a6b42', roughness: 0.8 }), -3.2, 2.95, 0.6);
  add(B(1.1, 0.55, 0.9), new THREE.MeshStandardMaterial({ color: '#6f8d55', roughness: 0.8 }), -1.6, 2.88, -0.7);
  add(new THREE.CylinderGeometry(0.4, 0.4, 1.4, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c95b47', roughness: 0.8 }), 0.4, 2.98, 0.5);
  for (const z of [-1.4, -0.7, 0.7, 1.4]) add(B(0.18, 0.12, 0.3), z === -0.7 || z === 0.7 ? headlight : taillight, 4.05, 2.45, z);

  // --- jet engines on the back, with the flames the bus flies on ---
  const flames = new THREE.Group();
  flames.position.set(-6.3, -0.6, 0);
  const flameMaterial = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  const coreMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const z of [-1.35, 1.35]) {
    add(new THREE.CylinderGeometry(0.62, 0.7, 1.6, 18).rotateZ(Math.PI / 2), paintDark, -5.75, -0.6, z);
    add(new THREE.TorusGeometry(0.62, 0.1, 8, 20).rotateY(Math.PI / 2), chrome, -6.55, -0.6, z);
    add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 18).rotateZ(Math.PI / 2), dark, -6.52, -0.6, z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.8, 12).rotateZ(Math.PI / 2).translate(-1.4, 0, 0), flameMaterial);
    cone.position.z = z;
    flames.add(cone);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.25, 1.6, 10).rotateZ(Math.PI / 2).translate(-0.8, 0, 0), coreMaterial);
    core.position.z = z;
    flames.add(core);
  }
  busBody.add(flames);
  group.userData.flame = flames;
  // (the engines' glow is the game's one point light, lent by camera.js: a light of its own here would make every
  // material get a new shader each time the bus appears or goes)
  group.userData.thruster = new THREE.Vector3(-7, -0.6, 0);

  // --- the balloon: striped envelope (gores), a skirt and ropes down to the roof ---
  const balloon = new THREE.Group();
  balloon.position.set(-0.4, 3.0, 0);
  const envelopePoints = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16; // 0 = bottom mouth, 1 = crown
    const y = 4.2 + t * 7.6;
    const r = t < 0.55 ? lerp(1.1, 4.6, Math.sin((t / 0.55) * Math.PI / 2)) : 4.6 * Math.cos(((t - 0.55) / 0.45) * Math.PI / 2) ** 0.75;
    envelopePoints.push(new THREE.Vector2(Math.max(0.02, r), y));
  }
  const gores = 14;
  const goreColors = ['#e85b4a', '#f4e2b2', '#3f86c4', '#f4e2b2'];
  for (let i = 0; i < gores; i++) {
    const gore = new THREE.Mesh(
      new THREE.LatheGeometry(envelopePoints, 3, (i / gores) * TAU, TAU / gores),
      new THREE.MeshStandardMaterial({ color: goreColors[i % goreColors.length], roughness: 0.75, side: THREE.DoubleSide }),
    );
    gore.castShadow = true;
    balloon.add(gore);
  }
  add(new THREE.SphereGeometry(0.75, 12, 8), trim, 0, 11.75, 0, balloon); // crown cap
  add(new THREE.TorusGeometry(1.15, 0.12, 8, 24).rotateX(Math.PI / 2), dark, 0, 4.2, 0, balloon);
  add(new THREE.CylinderGeometry(1.15, 0.9, 0.7, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#3a3f44', roughness: 0.9, side: THREE.DoubleSide }), 0, 3.85, 0, balloon);
  // load band around the widest part
  add(new THREE.TorusGeometry(4.55, 0.07, 6, 40).rotateX(Math.PI / 2), trim, 0, 4.2 + 0.55 * 7.6, 0, balloon);
  busBody.add(balloon);
  const ropeMaterial = new THREE.LineBasicMaterial({ color: '#efe3c3' });
  const ropePoints = [];
  for (const [x, z] of [[3.6, 1.7], [3.6, -1.7], [-4.6, 1.7], [-4.6, -1.7], [-0.4, 1.9], [-0.4, -1.9]]) {
    const dx = x + 0.4, l = Math.hypot(dx, z) || 1;
    ropePoints.push(new THREE.Vector3(x, 2.45, z), new THREE.Vector3(-0.4 + (dx / l) * 1.1, 3.0 + 4.2, (z / l) * 1.1));
  }
  busBody.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropePoints), ropeMaterial));
  group.userData.balloon = balloon;

  // a little pennant on the roof
  const flag = add(new THREE.PlaneGeometry(1.0, 0.55).translate(-0.5, 0, 0), new THREE.MeshStandardMaterial({ color: '#cfe87a', roughness: 0.7, side: THREE.DoubleSide }), -5.0, 3.85, 0);
  add(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), chrome, -5.0, 3.4, 0);
  group.userData.flag = flag;

  group.rotation.order = 'YXZ';
  group.scale.setScalar(BUS_SCALE);
  const van = makeVan();
  van.visible = false;
  group.add(van);
  group.userData.body = busBody;
  group.userData.van = van;
  group.userData.rotors = van.userData.rotors;
  group.userData.vanFlame = van.userData.flame;
  scene.add(group);
  return group;
}

export { BUS_SCALE, makeBus };
