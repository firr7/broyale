import { settleAim } from '../combat/feedback.js';
import * as THREE from 'three';
import { scene, camera, settings } from '../engine/scene.js';
import { coastRadius, locations, terrainY } from '../world/terrain.js';
import { buildsNear, buildOcc, buildRayHit } from '../building/structures.js';
import { houses, cameraCandidates, STOREY } from '../world/buildings.js';
import { houseAt } from '../world/floors.js';
import { clamp, lerp, approach } from '../core/math.js';
import { setCharacterVisible, placeBlob, animateCharacter } from '../character/avatar.js';
import { bus, playerMesh, playerGlider } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { updatePhase } from '../ui/hud.js';
import { spectateTarget } from '../match/spectate.js';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

const cameraSettings = { cameraDistance: 6.6, debugCam: null };
const shoulderOffset = 2.0;
let insideHouse = null;

const desiredCamera = new THREE.Vector3();
const cameraLook = new THREE.Vector3();

/* =====================================================================
   Camera
   ===================================================================== */
const camRay = new THREE.Raycaster();
const cameraHits = [];
const camPivot = new THREE.Vector3();
let camReach = 10;
let LOBBY = null;
const makeLobby = () => {
  // a quiet bit of coast with nothing built right next to it
  let a = 2.35;
  for (let k = 0; k < 120; k++) {
    const t = 2.35 + k * 0.05, r = coastRadius(t) * 0.8, x = Math.cos(t) * r, z = Math.sin(t) * r;
    if (!houses.some((h) => Math.hypot(h.x - x, h.z - z) < 38) && !locations.some((p) => Math.hypot(p.x - x, p.z - z) < 70)) { a = t; break; }
  }
  const r = coastRadius(a) * 0.8;
  const spot = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  spot.y = terrainY(spot.x, spot.z);
  const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3(-out.z, 0, out.x);
  return { spot, out, side, facing: Math.atan2(out.x, out.z) };
};
function updateLobby(dt) {
  LOBBY ||= makeLobby();
  if (!playerMesh.visible) setCharacterVisible(playerMesh, true);
  playerMesh.position.copy(LOBBY.spot);
  playerGlider.visible = false;
  animateCharacter(playerMesh, dt, { facing: LOBBY.facing + Math.sin(performance.now() * 0.0004) * 0.12, pitch: 0, aim: 0, weapon: 'PICKAXE', reload: -1 });
  placeBlob(playerMesh, LOBBY.spot.x, LOBBY.spot.z, LOBBY.spot.y);
}
 // (debug: a fixed camera for screenshots)
function updateCamera(dt) {
  settleAim(player.recoil, dt);
  if (cameraSettings.debugCam) {
    camera.position.set(cameraSettings.debugCam[0], cameraSettings.debugCam[1], cameraSettings.debugCam[2]);
    camera.lookAt(cameraSettings.debugCam[3], cameraSettings.debugCam[4], cameraSettings.debugCam[5]);
    return;
  }
  let fovTarget = 64;
  // A 10 cm near plane loses centimetre-scale detail hundreds of metres
  // away. Use the extra clearance in flight, then restore close-up depth.
  let near = 0.1;
  if (match.state === 'menu') {
    // lobby: your character stands on the coast with the island behind, the camera in front of them
    LOBBY ||= makeLobby();
    const { spot, out, side } = LOBBY;
    desiredCamera.set(spot.x + out.x * 8.4 - side.x * 1.3, spot.y + 2.6, spot.z + out.z * 8.4 - side.z * 1.3);
    cameraLook.set(spot.x - side.x * 1.3, spot.y + 2.0, spot.z - side.z * 1.3);
    fovTarget = 46;
  } else if (match.state === 'spectate') {
    const target = spectateTarget();
    const anchor = target ? target.view : player.pos;
    const yaw = target ? target.yaw : player.yaw;
    tmpA.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    desiredCamera.copy(anchor).addScaledVector(tmpA, -9);
    desiredCamera.y = Math.max(anchor.y + 4.5, terrainY(desiredCamera.x, desiredCamera.z) + 1);
    cameraLook.copy(anchor).addScaledVector(tmpA, 8);
    cameraLook.y = anchor.y + 2.2;
    if (target) updatePhase('ELIMINATED', `Spectating ${target.name} — your squad fights on`);
  } else if (match.state === 'bus' && bus.visible) {
    // Free orbit around the bus: drag the mouse to look at the island going by.
    tmpA.set(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
    desiredCamera.copy(bus.position).addScaledVector(tmpA, -52);
    near = 8; // fixed orbit of 52 m, including the balloon
    cameraLook.copy(bus.position);
    cameraLook.y += 1;
    fovTarget = settings.fov + 6;
  } else {
    const aim = match.state === 'ground' ? playerMesh.userData.anim.aim : 0;
    const gliding = match.state === 'gliding';
    const posPitch = gliding ? -0.12 + Math.max(0, player.pitch) * 0.5 : player.pitch;
    const lookPitch = gliding ? player.pitch * 0.8 : Math.min(1.48, player.pitch + player.recoil.up);
    const lookYaw = player.yaw + (gliding ? 0 : player.recoil.side);
    tmpA.set(-Math.sin(player.yaw) * Math.cos(posPitch), Math.sin(posPitch), -Math.cos(player.yaw) * Math.cos(posPitch));
    tmpB.set(-Math.sin(lookYaw) * Math.cos(lookPitch), Math.sin(lookPitch), -Math.cos(lookYaw) * Math.cos(lookPitch));
    const distance = gliding ? cameraSettings.cameraDistance + (player.skydive ? 1.5 : 5) : (insideHouse ? 4.8 : cameraSettings.cameraDistance) - aim * 1.1;
    const shoulder = lerp(insideHouse ? 1.6 : shoulderOffset, insideHouse ? 1.35 : 1.75, aim);
    desiredCamera.copy(player.pos).addScaledVector(tmpA, -distance);
    desiredCamera.x += Math.cos(player.yaw) * shoulder;
    desiredCamera.z -= Math.sin(player.yaw) * shoulder;
    const crouchDrop = match.state === 'ground' ? playerMesh.userData.anim.crouch * 0.85 : 0;
    desiredCamera.y += lerp(2.5, 2.7, aim) - crouchDrop;
    cameraLook.copy(player.pos);
    cameraLook.y += 2.5 - crouchDrop;
    cameraLook.addScaledVector(tmpB, 18);
    if (!insideHouse) desiredCamera.y = Math.max(desiredCamera.y, terrainY(desiredCamera.x, desiredCamera.z) + 0.9);
    // keep walls, ceilings and roofs between the camera and the player out of the way
    camPivot.set(player.pos.x, player.pos.y + 2.9 - crouchDrop, player.pos.z);
    tmpB.copy(desiredCamera).sub(camPivot);
    const want = tmpB.length();
    tmpB.divideScalar(want || 1);
    camRay.set(camPivot, tmpB);
    camRay.far = want + 0.4;
    cameraHits.length = 0;
    const hit = camRay.intersectObjects(cameraCandidates(camRay), false, cameraHits)[0];
    let blocked = hit ? hit.distance : Infinity;
    if (buildOcc.size && buildsNear(camPivot.x, camPivot.z)) blocked = Math.min(blocked, buildRayHit(camRay.ray, camRay.far)?.distance ?? Infinity); // your own box keeps the camera in too
    const allowed = blocked < Infinity ? Math.max(0.6, blocked - 0.45) : want;
    camReach = allowed < camReach ? allowed : approach(camReach, allowed, 5, dt);
    desiredCamera.copy(camPivot).addScaledVector(tmpB, Math.min(camReach, want));
    if (gliding && player.pos.y > 75 && camReach >= 6 && blocked === Infinity) near = 2.5;
    const tooClose = camReach < 1.6 && !gliding;
    playerMesh.visible = !tooClose;
    fovTarget = gliding ? settings.fov + 6 : lerp(settings.fov, settings.fov - 10, aim);
  }
  const fov = approach(camera.fov, fovTarget, 10, dt);
  if (near !== camera.near || Math.abs(fov - camera.fov) > 0.01) {
    camera.near = near;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  camera.position.copy(desiredCamera);
  camera.lookAt(cameraLook);
}

const interiorLight = new THREE.PointLight('#ffd29a', 0, 30, 1.2);
interiorLight.position.set(0, -100, 0);
scene.add(interiorLight);
function updateHouseInterior(dt) {
  const house = match.state === 'ground' || match.state === 'gliding' ? houseAt(player.pos.x, player.pos.z, player.pos.y) : null;
  insideHouse = match.state === 'ground' ? house : null;
  if (house) {
    interiorLight.position.copy(house.lamp);
    // in tall buildings, the lamp of the floor you're on
    if (house.storeys) interiorLight.position.y += clamp(Math.floor((player.pos.y - house.floorY + 1) / STOREY), 0, house.storeys.n - 1) * STOREY;
  }
  interiorLight.intensity = approach(interiorLight.intensity, house ? 60 : 0, 6, dt);
}

export { cameraSettings, updateLobby, updateCamera, updateHouseInterior };
