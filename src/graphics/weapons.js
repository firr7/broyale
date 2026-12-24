import { PICK_STRETCH, PICK_GRIP_Y } from '../config/pickaxe.js';
import * as THREE from 'three';
import PICKAXE_MODEL from '../models/pickaxe.js';
import { builtInModel, stdMat } from './materials.js';
import { RARITY_ACCENT } from '../config/items.js';
import { bakeParts, shade } from '../character/body.js';

const weaponGrips = {};
const weaponProtos = {};
const flashMaterial = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });
const flashCone = new THREE.ConeGeometry(0.12, 0.55, 6).rotateX(Math.PI / 2).translate(0, 0, 0.3);
const flashStar = new THREE.PlaneGeometry(0.55, 0.55);
const potionGlass = new THREE.MeshStandardMaterial({ color: '#6fd0ff', emissive: '#2a86e0', emissiveIntensity: 0.65, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 });

const gunMetalMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55 });
const gunMatteMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
function buildWeaponProto(model) {
  const group = new THREE.Group();
  const add = (geometry, material, x, y, z, rx = 0) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    part.rotation.x = rx;
    group.add(part);
    return part;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  let muzzleZ = 1, muzzleY = 0;
  // guns and the pickaxe are baked into two vertex-coloured meshes each (metal + matte parts)
  const metalParts = [], matteParts = [];
  const P = (geometry, color, x, y, z, rx = 0, rz = 0) => matteParts.push([geometry, color, x, y, z, rx, 0, rz]);
  const M = (geometry, color, x, y, z, rx = 0, rz = 0) => metalParts.push([geometry, color, x, y, z, rx, 0, rz]);
  const CY = (r1, r2, length, seg = 10) => new THREE.CylinderGeometry(r1, r2, length, seg).rotateX(Math.PI / 2);
  const steel = '#3a4246', black = '#1d2224', polymer = '#2b302d', bright = '#b9c2c4';
  if (model === 'pistol') {
    const accent = RARITY_ACCENT.common;
    M(B(0.16, 0.17, 0.8), steel, 0, 0.075, 0.3); // slide
    for (let i = 0; i < 5; i++) M(B(0.165, 0.11, 0.018), black, 0, 0.08, -0.04 + i * 0.04); // serrations
    M(B(0.02, 0.07, 0.16), bright, 0.075, 0.1, 0.36); // ejection port
    P(B(0.15, 0.11, 0.64), polymer, 0, -0.06, 0.27); // frame
    M(CY(0.045, 0.045, 0.12, 10), black, 0, 0.05, 0.72);
    P(B(0.035, 0.03, 0.22), polymer, 0, -0.175, 0.18); // trigger guard
    P(B(0.035, 0.1, 0.03), polymer, 0, -0.14, 0.28);
    M(B(0.025, 0.08, 0.025), bright, 0, -0.12, 0.15); // trigger
    P(B(0.14, 0.44, 0.2), polymer, 0, -0.3, 0, -0.18); // grip
    P(B(0.155, 0.3, 0.13), accent, 0, -0.3, 0.0, -0.18); // grip panels
    P(B(0.15, 0.05, 0.22), black, 0, -0.52, -0.04, -0.18); // mag base
    M(B(0.035, 0.06, 0.035), black, 0, 0.18, 0.66); // front sight
    M(B(0.09, 0.05, 0.05), black, 0, 0.18, 0.0); // rear sight
    P(B(0.1, 0.02, 0.5), accent, 0, 0.162, 0.32); // rarity stripe
    muzzleZ = 0.8; muzzleY = 0.075;
    weaponGrips.pistol = { r: new THREE.Vector3(0, -0.24, 0), l: new THREE.Vector3(0.07, -0.28, 0.05) };
  } else if (model === 'rifle') {
    const accent = RARITY_ACCENT.uncommon, olive = '#6b7a50';
    M(B(0.17, 0.26, 0.95), steel, 0, 0, 0.35); // receiver
    M(B(0.1, 0.05, 0.9), black, 0, 0.155, 0.42); // top rail
    for (let i = 0; i < 9; i++) M(B(0.11, 0.025, 0.04), black, 0, 0.19, 0.02 + i * 0.1);
    P(B(0.21, 0.2, 0.62), olive, 0, -0.01, 1.0); // handguard
    for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) P(B(0.02, 0.05, 0.08), black, sx * 0.105, 0.02, 0.8 + i * 0.14); // vents
    M(CY(0.04, 0.04, 0.5), black, 0, 0, 1.5); // barrel
    M(CY(0.065, 0.06, 0.16, 8), black, 0, 0, 1.78); // muzzle brake
    M(B(0.1, 0.12, 0.18), black, 0, 0.25, 0.32); // red-dot sight
    M(CY(0.045, 0.045, 0.05, 10), '#ff6a5a', 0, 0.27, 0.42);
    M(B(0.03, 0.12, 0.03), black, 0, 0.18, 1.22); // front post
    P(B(0.14, 0.26, 0.48), olive, 0, -0.04, -0.4); // stock
    P(B(0.15, 0.3, 0.06), black, 0, -0.05, -0.66); // butt pad
    M(CY(0.04, 0.04, 0.3), black, 0, 0.02, -0.12); // buffer tube
    P(B(0.12, 0.34, 0.14), polymer, 0, -0.28, 0.1, -0.2); // pistol grip
    P(B(0.11, 0.24, 0.18), black, 0, -0.24, 0.47, 0.12); // curved magazine
    P(B(0.11, 0.2, 0.17), black, 0, -0.43, 0.53, 0.28);
    P(B(0.035, 0.03, 0.22), polymer, 0, -0.17, 0.25); // trigger guard
    M(B(0.04, 0.04, 0.08), bright, 0.1, 0.06, 0.15); // charging handle
    P(B(0.215, 0.04, 0.5), accent, 0, -0.08, 1.0); // rarity band
    muzzleZ = 1.86;
    weaponGrips.rifle = { r: new THREE.Vector3(0, -0.32, 0.1), l: new THREE.Vector3(0, -0.16, 1.0) };
  } else if (model === 'burst') {
    const accent = RARITY_ACCENT.epic, shell = '#3c3550';
    M(B(0.18, 0.28, 1.0), steel, 0, 0, 0.4);
    P(B(0.21, 0.23, 0.72), shell, 0, 0, 1.06); // shroud
    P(B(0.215, 0.05, 0.72), accent, 0, 0.09, 1.06);
    P(B(0.215, 0.04, 0.5), accent, 0, -0.09, 0.4);
    M(CY(0.035, 0.035, 0.42), black, 0, 0.02, 1.64);
    M(CY(0.06, 0.05, 0.1, 8), black, 0, 0.02, 1.84);
    M(CY(0.075, 0.075, 0.5, 12), black, 0, 0.3, 0.42); // scope
    M(CY(0.09, 0.08, 0.06, 12), black, 0, 0.3, 0.7);
    M(CY(0.07, 0.07, 0.02, 12), '#7fe6ff', 0, 0.3, 0.73); // lens
    for (const z of [0.28, 0.56]) M(B(0.06, 0.12, 0.06), black, 0, 0.19, z);
    P(B(0.15, 0.3, 0.5), shell, 0, -0.04, -0.35); // stock
    P(B(0.16, 0.32, 0.06), accent, 0, -0.04, -0.6);
    P(B(0.12, 0.34, 0.14), polymer, 0, -0.28, 0.1, -0.2);
    P(B(0.11, 0.36, 0.2), black, 0, -0.3, 0.5, 0.1); // magazine
    P(B(0.1, 0.24, 0.12), polymer, 0, -0.22, 1.0); // vertical foregrip
    muzzleZ = 1.88; muzzleY = 0.02;
    weaponGrips.burst = { r: new THREE.Vector3(0, -0.32, 0.1), l: new THREE.Vector3(0, -0.22, 1.0) };
  } else if (model === 'pickaxe' && PICKAXE_MODEL) {
    // "rustic pickaxe" (made for the game, art/models/pickaxe.glb): walnut handle, dark steel head. The model stands
    // up along +y with its head across x. Stretch only the shaft below the head,
    // translating the head intact, then point the tip forward (+z).
    for (const part of builtInModel(PICKAXE_MODEL)) {
      const geometry = part.geometry.clone();
      const pos = geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        pos.setY(i, y < 0.75 ? y * PICK_STRETCH : y + 0.75 * (PICK_STRETCH - 1));
      }
      geometry.rotateY(Math.PI / 2).scale(2.3, 2.3, 2.3).translate(0, -0.35, 0);
      group.add(new THREE.Mesh(geometry, part.metal ? gunMetalMaterial : gunMatteMaterial));
    }
    muzzleZ = 0.89; muzzleY = 2.1;
    weaponGrips.pickaxe = { r: new THREE.Vector3(0, PICK_GRIP_Y, 0), l: null };
  } else if (model === 'pickaxe') {
    const wood = '#8a5d3b', wrap = '#cfe87a', head = '#b9c2c4';
    P(new THREE.CylinderGeometry(0.065, 0.08, 1.95, 10).translate(0, 0.72, 0), wood, 0, 0, 0);
    for (let i = 0; i < 4; i++) P(new THREE.CylinderGeometry(0.088, 0.088, 0.06, 10), wrap, 0, -0.08 + i * 0.09, 0);
    P(new THREE.CylinderGeometry(0.095, 0.075, 0.1, 10), '#3c3530', 0, -0.25, 0); // pommel
    M(B(0.24, 0.32, 0.3), head, 0, 1.62, 0);
    M(B(0.14, 0.16, 0.7), head, 0, 1.6, 0.48, 0.22);
    M(new THREE.ConeGeometry(0.09, 0.4, 6).rotateX(Math.PI / 2), head, 0, 1.47, 0.95, 0.4);
    M(B(0.14, 0.16, 0.55), head, 0, 1.6, -0.38, -0.25);
    M(new THREE.ConeGeometry(0.09, 0.35, 6).rotateX(-Math.PI / 2), head, 0, 1.46, -0.73, -0.45);
    P(B(0.26, 0.09, 0.32), wrap, 0, 1.8, 0);
    for (const z of [-0.08, 0.08]) M(CY(0.03, 0.03, 0.27, 6).rotateY(Math.PI / 2), '#e8b857', 0, 1.62, z);
    muzzleZ = 1.0; muzzleY = 1.35;
    weaponGrips.pickaxe = { r: new THREE.Vector3(0, 0.04, 0), l: null };
  } else if (model === 'shotgun') {
    const accent = RARITY_ACCENT.rare, wood = '#7b5636';
    M(B(0.17, 0.24, 0.7), steel, 0, 0, 0.15); // receiver
    M(CY(0.065, 0.065, 1.32, 12), steel, 0, 0.04, 1.0); // barrel
    M(CY(0.05, 0.05, 1.0, 10), black, 0, -0.1, 0.9); // magazine tube
    P(B(0.2, 0.16, 0.44), wood, 0, -0.12, 0.96); // pump
    for (let i = 0; i < 4; i++) P(B(0.205, 0.02, 0.03), shade(wood, 0.6), 0, -0.12 + 0.0, 0.8 + i * 0.1);
    P(B(0.15, 0.3, 0.7), wood, 0, -0.06, -0.55, 0.08); // stock
    P(B(0.16, 0.32, 0.06), black, 0, -0.08, -0.9, 0.08);
    P(B(0.12, 0.3, 0.14), wood, 0, -0.25, 0, -0.2); // grip
    P(B(0.035, 0.03, 0.2), black, 0, -0.16, 0.12);
    M(CY(0.07, 0.07, 0.06, 12), accent, 0, 0.04, 1.4); // rarity band
    M(CY(0.07, 0.07, 0.06, 12), accent, 0, 0.04, 0.62);
    for (let i = 0; i < 4; i++) M(CY(0.028, 0.028, 0.12, 8).rotateX(Math.PI / 2), '#c4453a', 0.1, 0.02, -0.05 + i * 0.075); // shells on the side
    M(B(0.03, 0.04, 0.03), bright, 0, 0.12, 1.62); // bead sight
    muzzleZ = 1.68; muzzleY = 0.04;
    weaponGrips.shotgun = { r: new THREE.Vector3(0, -0.26, 0), l: new THREE.Vector3(0, -0.12, 0.95) };
  } else if (model === 'medkit') {
    const white = stdMat('#eef0e8', 0.55), red = stdMat('#d8443c', 0.5), strap = stdMat('#3b4a40', 0.8);
    // Stack the shell on the red base so only red faces downwards.
    const baseHeight = 0.04, shellHeight = 0.36 - baseHeight;
    add(B(0.54, baseHeight, 0.24), red, 0, baseHeight / 2, 0);
    add(B(0.52, shellHeight, 0.22), white, 0, baseHeight + shellHeight / 2, 0);
    for (const z of [0.115, -0.115]) {
      add(B(0.09, 0.24, 0.02), red, 0, 0.18, z);
      add(B(0.24, 0.09, 0.02), red, 0, 0.18, z);
    }
    add(B(0.26, 0.05, 0.07), strap, 0, 0.39, 0);
    muzzleY = 0.2;
    weaponGrips.medkit = { r: new THREE.Vector3(-0.24, 0.12, 0), l: new THREE.Vector3(0.24, 0.16, 0) };
  } else if (model === 'bandage') {
    const cloth = stdMat('#f0e8d2', 0.9), tape = stdMat('#cfa37a', 0.8);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12).rotateZ(Math.PI / 2), cloth, 0, 0.12, 0);
    add(new THREE.CylinderGeometry(0.123, 0.123, 0.06, 12).rotateZ(Math.PI / 2), tape, 0, 0.12, 0);
    add(B(0.2, 0.02, 0.34), cloth, 0, 0.0, 0.2, 0.25);
    muzzleY = 0.12;
    weaponGrips.bandage = { r: new THREE.Vector3(-0.1, 0.08, 0), l: new THREE.Vector3(0.1, 0.12, 0.08) };
  } else if (model === 'minishield' || model === 'shieldpot') {
    const big = model === 'shieldpot';
    const cap = stdMat('#e8eef2', 0.35, 0.4);
    const band = stdMat(big ? '#2a5fb0' : '#3f8fd0', 0.5, 0.2);
    if (big) {
      add(new THREE.SphereGeometry(0.19, 14, 10).scale(1, 1.15, 1), potionGlass, 0, 0.2, 0);
      add(new THREE.CylinderGeometry(0.05, 0.08, 0.16, 10), potionGlass, 0, 0.44, 0);
      add(new THREE.CylinderGeometry(0.065, 0.065, 0.07, 10), cap, 0, 0.55, 0);
      add(new THREE.CylinderGeometry(0.195, 0.195, 0.05, 14), band, 0, 0.2, 0);
    } else {
      add(new THREE.CylinderGeometry(0.1, 0.11, 0.24, 12), potionGlass, 0, 0.12, 0);
      add(new THREE.CylinderGeometry(0.045, 0.07, 0.08, 10), potionGlass, 0, 0.28, 0);
      add(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 10), cap, 0, 0.34, 0);
      add(new THREE.CylinderGeometry(0.112, 0.112, 0.04, 12), band, 0, 0.1, 0);
    }
    muzzleY = big ? 0.5 : 0.3;
    weaponGrips[model] = { r: new THREE.Vector3(-0.06, big ? 0.16 : 0.1, -0.06), l: null };
  }
  if (metalParts.length) group.add(new THREE.Mesh(bakeParts(metalParts), gunMetalMaterial));
  if (matteParts.length) group.add(new THREE.Mesh(bakeParts(matteParts), gunMatteMaterial));
  if (['medkit', 'bandage', 'minishield', 'shieldpot'].includes(model)) {
    // our characters are chunky (3.4 units tall): scale heals up so they read in the hand
    const S = 1.65;
    group.scale.setScalar(S);
    weaponGrips[model].r.multiplyScalar(S);
    if (weaponGrips[model].l) weaponGrips[model].l.multiplyScalar(S);
  }
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, muzzleY, muzzleZ);
  group.add(muzzle);
  const flash = new THREE.Group();
  flash.name = 'flash';
  flash.position.copy(muzzle.position);
  flash.add(new THREE.Mesh(flashCone, flashMaterial), new THREE.Mesh(flashStar, flashMaterial));
  flash.visible = false;
  group.add(flash);
  return group;
}
const getWeaponModel = (model) => {
  if (!weaponProtos[model]) weaponProtos[model] = buildWeaponProto(model);
  return weaponProtos[model].clone();
};

export { weaponGrips, gunMatteMaterial, getWeaponModel };
