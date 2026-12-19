import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import OIL_DRUM_MODEL from '../models/oil-drum.js';
import { scene } from '../engine/scene.js';
import { terrainY } from './terrain.js';
import { random } from './random.js';
import { builtInModel, mats, doubleMat, glowMat, stdMat } from '../graphics/materials.js';
import { generation, newPiece, inPiece, tagGeometry, bindPieces } from './pieces.js';
import { addCircleCollider, addBoxCollider } from '../physics/colliders.js';
import { groundAt } from './ground.js';
import { occluders } from './nature.js';
import { wallMat, buildingParts, _m4, _eu } from './buildings.js';
import { gapSpot } from './layouts.js';
import { turret, gate as gateRoof, lookout, windmill, mineshaft, crane, foundry, regatta, lantern, orbits, spring } from './monuments.js';
import { TAU } from '../core/math.js';

/* =====================================================================
   Landmarks: every location gets its own monument and props
   ===================================================================== */
const animatedProps = [];

/** Builds static props around (cx, cz) in a local frame; geometry is merged with the buildings. */
const drumMaterials = new Map();
function propKit(cx, cz, angle = 0, baseY = terrainY(cx, cz)) {
  const frame = new THREE.Object3D();
  frame.position.set(cx, baseY, cz);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const wx = (lx, lz) => cx + lx * cos + lz * sin;
  const wz = (lx, lz) => cz - lx * sin + lz * cos;
  const put = (material, geometry, collide) => {
    if (typeof material === 'string') material = wallMat(material);
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
  };
  // something only bullets and the pickaxe meet (not drawn): the simple stand-in of a detailed model
  const solidOnly = (geometry) => {
    if (geometry.index) geometry = geometry.toNonIndexed();
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    solid.push(geometry);
  };
  const rotate = (g, rot) => { if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ'))); };
  return {
    baseY,
    /** An oil drum (built-in model, art/models/oil-drum.glb) standing at (px, pz); shots meet a plain cylinder. */
    drum(px, pz, rotY = 0, size = 2) {
      // (one mesh of drums per area of the island, so the ones out of sight are skipped)
      const area = `${Math.round(wx(px, pz) / 160)},${Math.round(wz(px, pz) / 160)}`;
      if (!drumMaterials.has(area)) drumMaterials.set(area, mats.drum.clone());
      for (const part of builtInModel(OIL_DRUM_MODEL)) put(drumMaterials.get(area), part.geometry.clone().scale(size, size, size).rotateY(rotY).translate(px, 0, pz), false);
      solidOnly(new THREE.CylinderGeometry(0.3 * size, 0.3 * size, 0.85 * size, 8).translate(px, 0.425 * size, pz));
    },
    world: (lx, lz) => [wx(lx, lz), wz(lx, lz)],
    block(px, pz, hx, hz, y0, y1, rotY = 0) { addBoxCollider(wx(px, pz), wz(px, pz), angle + rotY, hx, hz, baseY + y0, baseY + y1); },
    round(px, pz, r, y0 = -1e9, y1 = 1e9) { addCircleCollider(wx(px, pz), wz(px, pz), r, y0 === -1e9 ? -1e9 : baseY + y0, y1 === 1e9 ? 1e9 : baseY + y1); },
    box(material, sx, sy, sz, px, py, pz, o = {}) {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
      if (o.block) this.block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2, o.rot ? o.rot[1] : 0);
    },
    cyl(material, rTop, rBot, h, px, py, pz, o = {}) {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, o.seg || 12, 1, !!o.open);
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
      if (o.block) this.round(px, pz, Math.max(rTop, rBot) + 0.05, py - h / 2, py + h / 2);
    },
    cone(material, r, h, px, py, pz, o = {}) {
      const g = new THREE.ConeGeometry(r, h, o.seg || 8, 1, !!o.open);
      if (o.rotY) g.rotateY(o.rotY);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
    },
    geo(material, g, px, py, pz, o = {}) {
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
    },
    done() {
      if (!solid.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshBasicMaterial());
      mesh.geometry.computeBoundingSphere();
      mesh.updateMatrixWorld(true);
      bindPieces(solid, mesh);
      occluders.push(mesh);
    },
  };
}

/** A prop kit that breaks as one piece (log piles, hay bales, barrels, containers, benches...). */
function breakableKit(label, hp, cx, cz, angle = 0) {
  const prev = generation.pieceNow;
  generation.pieceNow = newPiece('PROP', hp, { label });
  const kit = propKit(cx, cz, angle);
  const done = kit.done;
  kit.done = () => { done(); generation.pieceNow = prev; };
  return kit;
}

/*
 * How each place is laid out. Coordinates are local to the place (rotated by its random offset), the landmark
 * stands at `landmark` (the middle unless said otherwise). Every building: [x, z, facing-x, facing-z, spec] where
 * the facing is the direction its door looks; spec is a house ({ w, d }) or a block ({ w, d, floors, roof, style }).
 */

const LANDMARKS = {
  /* HIGHCASTLE — walled hilltop town with towers, gates and a golden crown monument */
  castle(place) {
    const stone = stdMat('#a39c8a', 0.9), stoneDark = stdMat('#857f70', 0.9), gold = stdMat('#e8b857', 0.3, 0.6);
    const k = propKit(place.x, place.z, 0);
    k.box(stoneDark, 6, 2.4, 6, 0, 1.2, 0, { block: true });
    k.box(stone, 4.2, 1.8, 4.2, 0, 3.3, 0, { block: true });
    k.cyl(gold, 2.1, 2.1, 1.4, 0, 5, 0, { seg: 18, open: true });
    k.cyl(gold, 2.25, 2.25, 0.35, 0, 4.4, 0, { seg: 18 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      k.cone(gold, 0.42, 1.6, Math.cos(a) * 2.05, 6.4, Math.sin(a) * 2.05);
    }
    k.geo(glowMat('#ff5a5a', '#ff2a2a', 0.9), new THREE.OctahedronGeometry(0.7, 0), 0, 5.2, 0);
    const S = 52, gate = 5;
    const segLen = S - gate, segMid = (S + gate) / 2;
    for (const side of [-1, 1]) {
      for (const half of [-1, 1]) {
        // walls along x (z = ±S) and along z (x = ±S); every stretch between a gate and a tower breaks on its own
        inPiece(newPiece('WALL', 400), () => {
          k.box(stone, segLen, 12, 2.4, half * segMid, 2, side * S, { block: true });
          for (let m = gate + 1.5; m < S - 4; m += 3) k.box(stoneDark, 1.4, 1.4, 2.4, half * m, 8.7, side * S, { collide: false });
        });
        inPiece(newPiece('WALL', 400), () => {
          k.box(stone, 2.4, 12, segLen, side * S, 2, half * segMid, { block: true });
          for (let m = gate + 1.5; m < S - 4; m += 3) k.box(stoneDark, 2.4, 1.4, 1.4, side * S, 8.7, half * m, { collide: false });
        });
      }
      // gatehouses
      for (const axis of ['x', 'z']) {
        gateRoof(k, side, axis === 'x', S);
        for (const edge of [-1, 1]) {
          const along = edge * (gate + 1.1);
          if (axis === 'x') k.box(stoneDark, 2.2, 10.5, 3.4, along, 5.25, side * S, { block: true });
          else k.box(stoneDark, 3.4, 10.5, 2.2, side * S, 5.25, along, { block: true });
        }
        if (axis === 'x') k.box(stoneDark, gate * 2 + 4.4, 2, 3.4, 0, 9.5, side * S);
        else k.box(stoneDark, 3.4, 2, gate * 2 + 4.4, side * S, 9.5, 0);
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        turret(k, sx * S, sz * S, stone);
        k.cyl(stone, 5, 5.6, 18, sx * S, 5, sz * S, { seg: 14, block: true });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          k.box(stoneDark, 1.3, 1.6, 1.3, sx * S + Math.cos(a) * 4.6, 14.8, sz * S + Math.sin(a) * 4.6, { collide: false });
        }
      }
    }
    k.done();
  },

  /* PINEWATCH — tall timber watchtower and stacked logs */
  pines(place) {
    const wood = stdMat('#8a6a48', 0.85), dark = stdMat('#4d3a2c', 0.85), bark = mats.bark;
    const k = propKit(place.x, place.z, random() * TAU);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(dark, 0.7, 17, 0.7, sx * 2.3, 8.5, sz * 2.3, { block: true });
    for (const side of [-1, 1]) {
      for (const y of [4.5, 10.5]) {
        k.box(wood, 0.28, 6.6, 0.28, 0, y, side * 2.3, { rot: [0, 0, 0.62], collide: false });
        k.box(wood, 0.28, 6.6, 0.28, side * 2.3, y, 0, { rot: [0, Math.PI / 2, 0.62], collide: false });
      }
    }
    k.box(wood, 6.8, 0.5, 6.8, 0, 15, 0);
    for (const side of [-1, 1]) {
      k.box(wood, 6.8, 1.1, 0.25, 0, 16.0, side * 3.3, { collide: false });
      k.box(wood, 0.25, 1.1, 6.8, side * 3.3, 16.0, 0, { collide: false });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(dark, 0.3, 2.6, 0.3, sx * 3.2, 16.9, sz * 3.2, { collide: false });
    lookout(k, place.layout === 'trail');
    for (const side of [-1, 1]) k.box(wood, 0.16, 15, 0.16, side * 0.55, 7.5, 3.05, { collide: false });
    for (let y = 1; y < 15; y += 1.2) k.box(wood, 1.2, 0.12, 0.14, 0, y, 3.05, { collide: false });
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 31);
      const pile = breakableKit('LOGS', 150, spot.x, spot.z, -spot.a);
      const logs = [[-1.1, 0.55], [0, 0.55], [1.1, 0.55], [-0.55, 1.5], [0.55, 1.5], [0, 2.45]];
      for (const [lz, ly] of logs) pile.cyl(bark, 0.55, 0.55, 6, 0, ly, lz, { seg: 9, rot: [0, 0, Math.PI / 2] });
      pile.block(0, 0, 3, 1.7, 0, 3);
      pile.done();
    }
  },

  /* SUNMEADOW — working windmill, hay bales and wheat fields */
  farm(place) {
    const cap = place.island === 'arena' ? '#237763' : '#ae3324';
    const white = stdMat('#e8e2d2', 0.85), dark = stdMat('#4d3a2c', 0.85), hay = stdMat('#d9b45a', 0.95);
    const angle = random() * TAU;
    const k = propKit(place.x, place.z, angle);
    k.cyl(white, 2.6, 3.7, 15, 0, 7.5, 0, { seg: 8, block: true });
    windmill(k, cap);
    k.cone(cap, 3.5, 3.4, 0, 16.7, 0, { seg: 8 });
    k.box(dark, 1.7, 2.8, 0.4, 0, 1.4, 3.5, { collide: false });
    for (const y of [6, 10.5]) k.box(dark, 0.9, 1.1, 0.3, 0, y, 3.05 - (y - 6) * 0.07, { collide: false });
    k.cyl(dark, 0.45, 0.45, 1.6, 0, 14.2, 3.1, { rot: [Math.PI / 2, 0, 0], collide: false });
    k.done();
    // the sails turn
    const [hx, hz] = k.world(0, 3.9);
    const hub = new THREE.Group();
    hub.position.set(hx, k.baseY + 14.2, hz);
    hub.rotation.y = angle;
    const sail = stdMat('#efe6cf', 0.9);
    const accent = wallMat(cap);
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.86, 10).rotateX(Math.PI / 2), mats.gold);
    hub.add(boss);
    const frameMat = stdMat('#6b4f36', 0.8);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i / 4) * TAU;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 9.4, 0.3), frameMat);
      spar.position.y = 4.7;
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 7, 0.08), sail);
      cloth.position.set(0.95, 5.4, 0.05);
      spar.castShadow = cloth.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.88, 0.11), accent);
      stripe.position.set(0.95, 8, 0.05);
      arm.add(spar, cloth, stripe);
      hub.add(arm);
    }
    scene.add(hub);
    animatedProps.push((dt) => { hub.rotateZ(dt * 0.6); });
    for (let g = 0; g < 4; g++) {
      for (let b = 0; b < 2; b++) {
        const spot = gapSpot(place, g, 29 + b * 5);
        const bale = breakableKit('HAY BALE', 50, spot.x + (random() - 0.5) * 3, spot.z + (random() - 0.5) * 3, random() * TAU);
        bale.cyl(hay, 1.25, 1.25, 2, 0, 1.25, 0, { seg: 12, rot: [0, 0, Math.PI / 2] });
        bale.block(0, 0, 1, 1.25, 0, 2.5);
        bale.done();
      }
    }
  },

  /* THE QUARRY — tower crane, hanging block, stacked stone */
  quarry(place) {
    const yellow = stdMat('#d9a93a', 0.6, 0.2), concrete = stdMat('#9a978f', 0.95), cable = stdMat('#2b2b2b', 0.6), stone = stdMat('#b4ad9c', 0.95);
    const k = propKit(place.x, place.z, random() * TAU);
    k.box(concrete, 4.2, 1, 4.2, 0, 0.5, 0, { block: true });
    if (place.layout === 'camp') mineshaft(k);
    else {
      crane(k);
      k.box(yellow, 1.3, 24, 1.3, 0, 12.5, 0, { block: true });
      for (let y = 2; y < 24; y += 2.2) k.box(cable, 1.45, 0.14, 1.45, 0, y, 0, { collide: false });
      k.box(yellow, 3, 2.4, 2.6, 0, 25.6, 0);
      k.box(yellow, 22, 1, 1, 9, 27.3, 0);
      k.box(yellow, 8, 0.9, 0.9, -5.5, 27.3, 0);
      k.box(concrete, 2.4, 2.4, 1.9, -8.6, 25.9, 0);
      k.box(cable, 0.1, 10, 0.1, 17, 22.3, 0, { collide: false });
      k.box(stone, 2.6, 1.9, 2.6, 17, 16.4, 0);
    }
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 31);
      const stack = breakableKit('STONE BLOCKS', 300, spot.x, spot.z, -spot.a + (random() - 0.5) * 0.4);
      stack.box(stone, 3.4, 2, 2.4, -1.8, 1, 0, { block: true });
      stack.box(stone, 3.4, 2, 2.4, 1.8, 1, 0, { block: true });
      stack.box(stone, 3.4, 2, 2.4, 0, 3, 0, { block: true });
      stack.box(stoneMat2(), 2.2, 1.4, 2.2, 1, 0.7, 3.2, { block: true, rot: [0, 0.4, 0] });
      stack.done();
    }
  },

  /* LOWTIDE — striped lighthouse with a sweeping beam, barrels and a rowboat */
  harbor(place) {
    const red = stdMat('#b8402f', 0.7), white = stdMat('#ece8de', 0.7), stone = stdMat('#8b8a7f', 0.9), dark = stdMat('#33393a', 0.5, 0.4);
    const wood = stdMat('#8a6a48', 0.85);
    const cove = place.layout === 'ring';
    const k = propKit(place.x, place.z, cove ? -place.offset : 0);
    k.cyl(stone, 3.9, 4.3, 2.2, 0, 1.1, 0, { seg: 16, block: true });
    if (cove) regatta(k);
    else {
      for (let i = 0; i < 4; i++) {
        const r0 = 3.2 - i * 0.3, r1 = 3.2 - (i + 1) * 0.3;
        k.cyl(i % 2 ? red : white, r1, r0, 5.5, 0, 2.2 + 5.5 * i + 2.75, 0, { seg: 16 });
      }
      k.cyl(dark, 3.1, 3.1, 0.4, 0, 24.4, 0, { seg: 16 });
      lantern(k);
      k.round(0, 0, 2.6, 2.2, 24.5);
      k.geo(mats.lamp, new THREE.CylinderGeometry(1.5, 1.5, 2.4, 12), 0, 25.9, 0, { collide: false });
      k.cone(red, 2.2, 2.3, 0, 28.3, 0, { seg: 12 });
      const beam = new THREE.Group();
      beam.position.set(place.x, k.baseY + 25.9, place.z);
      const beamGeo = new THREE.ConeGeometry(3.2, 34, 14, 1, true).translate(0, -17, 0).rotateZ(Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({ color: '#fff0b0', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const b1 = new THREE.Mesh(beamGeo, beamMat), b2 = new THREE.Mesh(beamGeo, beamMat);
      b2.rotation.y = Math.PI;
      beam.add(b1, b2);
      scene.add(beam);
      animatedProps.push((dt) => { beam.rotation.y += dt * 0.9; });
    }
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 30);
      const p = breakableKit(g === 1 ? 'BOAT' : 'BARRELS', 100, spot.x, spot.z, -spot.a);
      if (g === 1) {
        p.box(wood, 2.2, 0.9, 5.4, 0, 0.45, 0, { block: true, rot: [0, 0, 0.12] });
        p.box(stdMat('#5b4433', 0.85), 1.7, 0.4, 4.6, 0, 0.75, 0, { collide: false, rot: [0, 0, 0.12] });
        p.box(wood, 0.12, 0.12, 3.6, 0.6, 1.0, 0.4, { collide: false, rot: [0, 0.3, 0] });
      } else {
        // red oil drums
        [[0, 0], [1.5, 0.4], [0.6, 1.4], [-1.3, 0.9]].forEach(([bx, bz], i) => p.drum(bx, bz, i * 1.9));
        p.round(0.2, 0.7, 2.2, -1, 1.7);
      }
      p.done();
    }
  },

  /* RUSTY YARD — water tower and stacked shipping containers */
  industrial(place) {
    const metal = stdMat('#5f6366', 0.5, 0.5), rustDark = stdMat('#6e3f22', 0.8, 0.3);
    const colors = ['#b8452f', '#2f6fa3', '#3f8a55', '#d08a2c'];
    const k = propKit(place.x, place.z, random() * TAU);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(metal, 0.5, 15, 0.5, sx * 2.8, 7.5, sz * 2.8, { block: true });
    for (const side of [-1, 1]) {
      k.box(metal, 0.18, 7.6, 0.18, 0, 6, side * 2.8, { rot: [0, 0, 0.75], collide: false });
      k.box(metal, 0.18, 7.6, 0.18, side * 2.8, 6, 0, { rot: [0, Math.PI / 2, 0.75], collide: false });
    }
    foundry(k, place);
    for (const side of [-1, 1]) k.box(metal, 0.12, 15, 0.12, side * 0.5, 7.5, 4.45, { collide: false });
    for (let y = 1; y < 15; y += 1.2) k.box(metal, 1.1, 0.1, 0.12, 0, y, 4.45, { collide: false });
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 33);
      const yard = breakableKit('CONTAINERS', 400, spot.x, spot.z, -spot.a + Math.PI / 2);
      const pick = () => stdMat(colors[Math.floor(random() * colors.length)], 0.6, 0.3);
      yard.box(pick(), 7.2, 2.9, 3, 0, 1.45, -1.6, { block: true });
      yard.box(pick(), 7.2, 2.9, 3, 0, 1.45, 1.6, { block: true });
      if (random() < 0.75) yard.box(pick(), 7.2, 2.9, 3, 0.4, 4.35, -0.2, { rot: [0, 0.08, 0] });
      for (const z of [-1.6, 1.6]) yard.box(rustDark, 0.08, 2.5, 2.6, 3.62, 1.45, z, { collide: false });
      for (const side of [-1, 1]) for (let i = -3; i <= 3; i++) {
        yard.box('#393e44', 0.11, 2.65, 0.1, i, 1.45, side * 3.11, { collide: false });
      }
      yard.done();
      // three oil drums at one end of the containers (the first end with room: no house, porch or roof there)
      for (const end of [1, -1]) {
        const [x, z] = yard.world(end * 6.1, 0.6);
        let room = true;
        for (const [ox, oz] of [[0, 0], [2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]]) if (groundAt(x + ox, z + oz, 1e9) > terrainY(x + ox, z + oz) + 0.05) room = false;
        if (!room) continue;
        const drums = breakableKit('BARRELS', 100, x, z, -spot.a + Math.PI / 2);
        [[-0.6, -0.5], [0.65, -0.3], [0, 0.75]].forEach(([dx, dz], i) => drums.drum(dx, dz, 0.4 + i * 2.2));
        drums.round(0, 0, 1.8, -1, 1.7);
        drums.done();
        break;
      }
    }
  },

  /* CRYSTAL SPRINGS — glowing crystal pond */
  springs(place) {
    const stone = doubleMat('#9a9a92');
    const water = new THREE.MeshStandardMaterial({ color: '#3d7c8c', emissive: '#1f5a6a', emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.2 });
    const purple = glowMat('#c9b6ff', '#7a5cff', 1.3), cyan = glowMat('#a8f0ff', '#2fb6d8', 1.2);
    const k = propKit(place.x, place.z, 0);
    k.cyl(stone, 7.4, 7.7, 0.8, 0, 0.4, 0, { seg: 28, open: true });
    k.geo(water, new THREE.CircleGeometry(7.4, 28).rotateX(-Math.PI / 2), 0, 0.45, 0, { collide: false });
    k.geo(stdMat('#7c7a72', 0.9), new THREE.DodecahedronGeometry(1.6, 0), 0, 0.8, 0);
    spring(k, place.small);
    k.round(0, 0, 5, 1.2, 9);
    k.round(0, 0, 2.5, 9, place.small ? 15 : 19);
    k.round(0, 0, 7.8, -1, 1.2);
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 30);
      const c = breakableKit('CRYSTALS', 100, spot.x, spot.z, random() * TAU);
      for (let i = 0; i < 5; i++) {
        const a = random() * TAU, r = random() * 1.4, h = 1.2 + random() * 2.2;
        c.geo(random() < 0.5 ? cyan : purple, new THREE.OctahedronGeometry(0.55 + random() * 0.4, 0).scale(1, h, 1), Math.cos(a) * r, h * 0.6, Math.sin(a) * r, { rot: [(random() - 0.5) * 0.7, 0, (random() - 0.5) * 0.7] });
      }
      c.round(0, 0, 2.3);
      c.done();
    }
  },
};
LANDMARKS.city = (place) => {
  /* SKYLINE — a fountain with a statue where the two streets cross, street lamps and benches */
  const stone = stdMat('#b9b3a6', 0.9), dark = stdMat('#5c6066', 0.6, 0.3), bronze = stdMat('#b07a3e', 0.35, 0.6);
  const water = new THREE.MeshStandardMaterial({ color: '#4f93b0', emissive: '#1f4f66', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.2 });
  const k = propKit(place.x, place.z, -place.offset);
  k.cyl(stone, 6.4, 6.8, 1.0, 0, 0.5, 0, { seg: 24, open: true });
  k.geo(water, new THREE.CircleGeometry(6.3, 24).rotateX(-Math.PI / 2), 0, 0.7, 0, { collide: false });
  k.cyl(stone, 1.4, 1.8, 3.2, 0, 1.6, 0, { seg: 12 });
  k.cyl(stone, 2.6, 2.6, 0.4, 0, 3.3, 0, { seg: 16 });
  // the statue: a figure on a plinth, arm raised
  k.box(bronze, 1.3, 2.2, 0.8, 0, 4.7, 0);
  k.geo(bronze, new THREE.SphereGeometry(0.55, 10, 8), 0, 6.2, 0);
  k.box(bronze, 0.4, 2.0, 0.4, 0.75, 6.4, 0, { rot: [0, 0, -0.35] });
  k.box(bronze, 0.35, 1.6, 0.35, -0.7, 4.9, 0, { rot: [0, 0, 0.2] });
  orbits(k, 11, 4.8);
  k.geo(mats.gold, new THREE.OctahedronGeometry(2).scale(1, 1.8, 1), 0, 11, 0);
  k.round(0, 0, 6.9, -1, 1.0);
  // street lamps and benches break (one piece each)
  for (const [lx, lz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    inPiece(newPiece('PROP', 100, { label: 'STREET LAMP' }), () => {
      k.cyl(dark, 0.15, 0.2, 7, lx, 3.5, lz, { seg: 8 });
      k.box(dark, 1.6, 0.15, 0.15, lx - Math.sign(lx) * 0.7, 7, lz, { collide: false });
      k.geo(mats.lamp, new THREE.SphereGeometry(0.35, 8, 6), lx - Math.sign(lx) * 1.4, 6.75, lz, { collide: false });
      k.round(lx, lz, 0.3);
    });
  }
  for (const [lx, lz, ry] of [[0, -9.5, 0], [0, 9.5, 0], [-9.5, 0, Math.PI / 2], [9.5, 0, Math.PI / 2]]) {
    inPiece(newPiece('PROP', 100, { label: 'BENCH' }), () => {
      k.box(stdMat('#8a6343', 0.85), 3, 0.2, 0.8, lx, 0.9, lz, { rot: [0, ry, 0] });
      k.box(dark, 2.6, 0.8, 0.6, lx, 0.4, lz, { rot: [0, ry, 0], block: true });
    });
  }
  k.done();
};
const stoneMat2 = () => stdMat('#9c9585', 0.95);

export { animatedProps, propKit, LANDMARKS };
