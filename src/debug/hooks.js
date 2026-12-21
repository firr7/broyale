import * as THREE from 'three';
import { scene, camera, renderer, sun } from '../engine/scene.js';
import { keys, input } from '../input/state.js';
import { locations, terrainY } from '../world/terrain.js';
import { pieces } from '../world/pieces.js';
import { brokenPieces } from '../building/destruction.js';
import { resolveCollisions } from '../physics/movement.js';
import { builds, editBuild, rampUnder, collapseQueue } from '../building/structures.js';
import { groundAt } from '../world/ground.js';
import { houses } from '../world/buildings.js';
import { mapGround } from '../world/floors.js';
import { chests } from '../world/chests.js';
import { TAU } from '../core/math.js';
import { WEAPONS } from '../config/items.js';
import { weaponGrips } from '../graphics/weapons.js';
import { DEFAULT_SKINS } from '../character/body.js';
import { playerModel, setFingerCurl, fingerAxis } from '../character/skin.js';
import { makeCharacter, setCharacterVisible, resetRig, placeBlob, animateCharacter } from '../character/avatar.js';
import { activeLoop } from '../engine/actionAudio.js';
import { audioCtx, sounds, voices, reloadSources } from '../engine/audio.js';
import { busSound } from '../engine/busAudio.js';
import { matchIsland, storm } from '../match/storm.js';
import { bus, playerMesh, playerGlider, bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match, markers } from '../match/session.js';
import { cameraSettings, camBlend } from '../graphics/camera.js';
import { stageInfo } from '../graphics/lobbyStage.js';
import { look } from '../graphics/look/index.js';
import { ui } from '../ui/dom.js';
import { syncHud } from '../ui/hud.js';
import { beginDrop } from '../match/drop.js';
import { selectSlot, giveWeapon, giveItem } from '../gameplay/inventory.js';
import { drops, dropItem } from '../gameplay/loot.js';
import { interact } from '../combat/items.js';
import { pieceView, pieceById, hitPiece, pickaxeTarget } from '../building/actions.js';
import { placement, buildPlan, setBuildMode, tryBuild, startEdit, confirmEdit, editClick } from '../building/controls.js';
import { edit } from '../building/editState.js';
import { swingPickaxe, tryShoot } from '../combat/weapons.js';
import { damagePlayer, killBot } from '../combat/damage.js';
import { dropBot } from '../ai/squad.js';
import { setBotWeapon, startBotUse } from '../ai/loot.js';
import { toggleCrouch } from '../gameplay/movement.js';
import { spawnDamageNumber } from '../ui/damage.js';
import { perfStats } from '../engine/loop.js';
import { net } from '../network/session.js';
import { lobbyMembers } from '../network/lobby.js';

/* =====================================================================
   Debug hooks (only with ?debug in the URL) — used by automated tests
   ===================================================================== */
function installDebugHooks() {
  const faceTo = (dx, dz) => Math.atan2(-dx, -dz);
  const putPlayer = (x, z, yaw, pitch = -0.15) => {
    player.pos.set(x, groundAt(x, z, -Infinity), z);
    player.yaw = yaw;
    player.pitch = pitch;
    player.grounded = true;
    playerMesh.position.copy(player.pos);
    resetRig(playerMesh, x, z, yaw + Math.PI);
  };
  window.__game = {
    gfx: look, // graphics: gfx.set({ on: false }) goes back to the old shaders
    time: () => match.time,
    state: () => match.state,
    land(x = locations[0].x + 30, z = locations[0].z + 30) {
      if (match.state === 'bus') beginDrop(true); // (debug: straight down, doors or not)
      if (match.state === 'gliding') { player.pos.set(x, groundAt(x, z) + 0.1, z); player.skydive = false; }
    },
    gotoHouse(i, mode) {
      const house = houses[i % houses.length];
      const g = house.group;
      const local = mode === 'front' ? new THREE.Vector3(0, 0, house.depth / 2 + 13)
        : mode === 'far' ? new THREE.Vector3(8, 0, house.depth / 2 + 38)
          : new THREE.Vector3(0, 0, house.depth * 0.3);
      const world = g.localToWorld(local.clone());
      const target = g.localToWorld(new THREE.Vector3(0, 0, mode === 'inside' ? -house.depth : 0));
      putPlayer(world.x, world.z, faceTo(target.x - world.x, target.z - world.z), mode === 'far' ? -0.12 : -0.05);
      return { w: house.width, d: house.depth, x: +g.position.x.toFixed(1), z: +g.position.z.toFixed(1) };
    },
    look(yawDelta, pitch, side) {
      if (yawDelta != null) player.yaw += yawDelta;
      if (pitch != null) player.pitch = pitch;
      if (side) player.yaw += Math.PI / 2;
    },
    // the storm's wall `d` metres in front of you (a small circle, kept still)
    stormAt(d, radius = 130) {
      storm.stage = 'wait'; storm.stageTime = -600;
      storm.radius = radius;
      storm.center.set(player.pos.x + Math.sin(player.yaw) * (radius - d), player.pos.z + Math.cos(player.yaw) * (radius - d));
    },
    pitch: () => +player.pitch.toFixed(3),
    aim(on) { input.aimHeld = on; },
    weapon(name, rarity) {
      const r = giveWeapon(name, 30, null, rarity);
      selectSlot(r.index, true);
      syncHud();
      return player.stats.rarity;
    },
    setAim(v) { input.aimHeld = v; },
    perf: (reset) => {
      const out = { frames: perfStats.frames, logicMs: +(perfStats.logic / Math.max(1, perfStats.frames)).toFixed(2), renderMs: +(perfStats.render / Math.max(1, perfStats.frames)).toFixed(2), worstMs: +perfStats.worst.toFixed(1) };
      if (reset) Object.assign(perfStats, { on: true, frames: 0, logic: 0, render: 0, worst: 0 });
      return out;
    },
    triBreakdown: () => {
      const groups = new Map();
      scene.traverseVisible((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine) return;
        const g = o.geometry;
        const per = (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3;
        const n = o.isInstancedMesh ? o.count : 1;
        const mat = Array.isArray(o.material) ? o.material[0] : o.material;
        let top = o; while (top.parent && top.parent !== scene) top = top.parent;
        const key = `${o.type}|${o.isSkinnedMesh ? 'skin' : ''}|${mat.type}|${mat.color ? mat.color.getHexString() : ''}|${Math.round(per)}|top:${top.type}${top.userData.rig ? ':char' : ''}`;
        const e = groups.get(key) || { key, meshes: 0, tris: 0, shadow: o.castShadow, receive: o.receiveShadow, at: o.getWorldPosition(new THREE.Vector3()).toArray().map(Math.round) };
        e.meshes++; e.tris += per * n;
        groups.set(key, e);
      });
      return [...groups.values()].sort((x, y) => y.tris - x.tris).slice(0, 25).map((e) => ({ ...e, tris: Math.round(e.tris) }));
    },
    renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
    crossGap: () => ui.crosshair._gap,
    slots: () => ({ active: player.active, slots: player.slots.map((x) => x && x.name), pools: { ...player.pools } }),
    crouch: (v) => toggleCrouch(v),
    gotoNature() {
      for (let i = 0; i < 400; i++) {
        const a = Math.random() * TAU, r = 40 + Math.random() * 110;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (locations.some((p) => Math.hypot(p.x - x, p.z - z) < 50)) continue;
        putPlayer(x, z, Math.random() * TAU, -0.05);
        return { x: +x.toFixed(1), z: +z.toFixed(1) };
      }
      return null;
    },
    overview() {
      const p = locations[0];
      putPlayer(p.x + 70, p.z + 70, faceTo(-1, -1), -0.55);
      cameraSettings.cameraDistance = 40;
    },
    freezeBot(i) { const bot = bots[i]; bot.stats = { ...bot.stats, range: 0 }; bot.detour = 0; bot.wander.copy(bot.pos); bot.cooldown = 999; bot.frozen = true; },
    landBots() {
      for (const bot of bots) if (bot.status === 'bus') dropBot(bot);
      for (const bot of bots) if (bot.status === 'gliding') { bot.pos.y = groundAt(bot.pos.x, bot.pos.z, -Infinity) + 0.1; bot.skydive = false; }
    },
    botInFront(distance = 9, index = null, side = 0) {
      const bot = index != null ? bots[index] : bots.find((b) => b.status !== 'dead');
      bot.status = 'alive';
      bot.glider.visible = false;
      camera.updateMatrixWorld();
      const dir = camera.getWorldDirection(new THREE.Vector3());
      bot.pos.set(camera.position.x + dir.x * distance - dir.z * side, 0, camera.position.z + dir.z * distance + dir.x * side);
      bot.pos.y = groundAt(bot.pos.x, bot.pos.z, -Infinity);
      bot.facing = Math.atan2(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
      bot.enemy = null;
      bot.cooldown = 99;
      setCharacterVisible(bot.mesh, true);
      resetRig(bot.mesh, bot.pos.x, bot.pos.z, bot.facing);
    },
    botSet(i, props = {}, weapon = null) {
      const bot = bots[i];
      Object.assign(bot, props);
      if (weapon) setBotWeapon(bot, weapon);
      const r = bot.rush, on = rampUnder(bot.pos.x, bot.pos.z, bot.pos.y);
      return { x: bot.pos.x, y: bot.pos.y, z: bot.pos.z, rush: r ? r.phase : '', mats: bot.mats, status: bot.status, hp: Math.round(bot.health),
        why: bot.rushWhy, detail: r ? { last: r.last, dir: r.dir, need: r.need, ty: r.target.pos.y, you: r.target === player, on: on ? [on.spec.x, on.spec.z, on.y0, on.spec.d] : null } : null };
    },
    killOtherBots(i) { bots.forEach((b, k) => { if (k !== i && b.status !== 'dead') { b.status = 'dead'; setCharacterVisible(b.mesh, false); b.glider.visible = false; } }); },
    glideOver(i) {
      const house = houses[i % houses.length];
      match.state = 'gliding';
      player.skydive = false;
      playerGlider.visible = true;
      setCharacterVisible(playerMesh, true);
      player.pos.set(house.x, house.floorY + house.h + house.rise + 3.5, house.z);
      player.pos.x -= Math.cos(house.angle) * (house.w / 2 - 2);
      player.pos.z += Math.sin(house.angle) * (house.w / 2 - 2);
      player.yaw = house.angle - Math.PI / 2;
      player.pitch = -0.45;
      keys.clear();
    },
    fire() { input.fireHeld = false; tryShoot(); },
    aimAtBot() {
      const bot = bots.find((b) => b.status === 'alive');
      const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, dy = bot.pos.y + 2.2 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    botHealth: () => bots.filter((b) => b.status !== 'dead').map((b) => `${Math.round(b.health)}+${Math.round(b.shield || 0)}`).slice(0, 3),
    dmgShown: () => [...document.querySelectorAll('.dmg')].filter((e) => e.style.display !== 'none').map((e) => `${e.textContent}${e.className.replace('dmg', '')}`),
    mountRot: () => +playerMesh.userData.rig.mount.rotation.x.toFixed(2),
    killMates: () => bots.forEach((b) => { if (b.mate && b.status !== 'dead') killBot(b); }),
    mateInfo: () => bots.filter((b) => b.mate).map((b) => ({ name: b.name, status: b.status, buddy: b.buddyKey, x: Math.round(b.pos.x), z: Math.round(b.pos.z) })),
    matesNear: () => bots.filter((b) => b.mate).map((b) => [b.status, +Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z).toFixed(1)]),
    viewLocation(i, dist = 62, height = 26) {
      const place = locations[i % locations.length];
      const a = 0.6 + i * 0.9;
      const x = place.x + Math.cos(a) * dist, z = place.z + Math.sin(a) * dist;
      putPlayer(x, z, faceTo(place.x - x, place.z - z), -0.28);
      cameraSettings.cameraDistance = height;
      return place.name;
    },
    resetCamera() { cameraSettings.cameraDistance = 6.6; },
    item(name, count = 1) { giveItem(name, count); const i = player.slots.findIndex((s) => s && s.name === name); selectSlot(i, true); syncHud(); return i; },
    useItem() { player.swapStart = -10; tryShoot(); return !!player.using; },
    botUse(i, name, progress = 0.5) {
      const bot = bots[i];
      bot.team = 0; // on your side, so it keeps healing in front of you
      startBotUse(bot, name);
      const info = WEAPONS[name];
      bot.using.start = match.time - info.use * progress;
      bot.using.end = match.time + 999;
    },
    dropNear(name, dx = 2.5) {
      const info = WEAPONS[name];
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      return !!dropItem(info.consumable ? { name, count: 2 } : { name, ammo: info.mag }, { x: player.pos.x + fx * 5 + fz * dx, y: player.pos.y, z: player.pos.z + fz * 5 - fx * dx }, 0);
    },
    lineup(back = false) {
      // one character per head style, side by side in front of the camera (debug only)
      camera.updateMatrixWorld();
      const dir = camera.getWorldDirection(new THREE.Vector3());
      DEFAULT_SKINS.slice(0, 6).forEach((outfit, k) => {
        const char = makeCharacter(outfit, ['RANGER AR']);
        const side = (k - 2.5) * 1.5;
        char.position.set(camera.position.x + dir.x * 6 - dir.z * side, 0, camera.position.z + dir.z * 6 + dir.x * side);
        char.position.y = groundAt(char.position.x, char.position.z, -Infinity);
        const face = Math.atan2(camera.position.x - char.position.x, camera.position.z - char.position.z) + (back ? Math.PI : 0);
        resetRig(char, char.position.x, char.position.z, face);
        scene.add(char);
        animateCharacter(char, 0.016, { facing: face, pitch: 0, aim: 0, weapon: 'RANGER AR', reload: -1 });
      });
    },
    turnBot(i, a) { bots[i].facing += a; },
    soundInfo: () => ({ loop: activeLoop(), loaded: Object.keys(sounds), ctx: audioCtx ? audioCtx.state : 'none', bus: !!busSound, reloadQueued: reloadSources.length, voices }),
    handDebug(i) {
      const ch = bots[i].mesh, rig = ch.userData.rig, sk = ch.userData.skin;
      const wi = playerModel.boneNames.findIndex((n) => n === 'WristR' || n === 'Wrist.R');
      const bone = sk.bones[wi];
      const wq = new THREE.Quaternion(); bone.getWorldQuaternion(wq);
      const cq = new THREE.Quaternion(); ch.getWorldQuaternion(cq);
      const local = cq.clone().invert().multiply(wq);
      const v = (q, x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q).toArray().map((n) => +n.toFixed(2));
      return { mode: rig.handR, names: playerModel.boneNames.filter((n) => /Wrist/.test(n)), wi,
        goalFinger: rig.handGoal && v(rig.handGoal[0], 0, 1, 0), goalPalm: rig.handGoal && v(rig.handGoal[0], 0, 0, 1),
        skinHand: sk.hand && v(sk.hand[0], 0, 1, 0), boneFinger: v(local, 0, 1, 0), bonePalm: v(local, 0, 0, 1),
        role: playerModel.meta[wi].role,
        wristW: bone.getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        middleW: sk.bones[playerModel.boneNames.indexOf('Middle1R')].getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        gripW: rig.mount.localToWorld((weaponGrips[WEAPONS[bots[i].weapon]?.model]?.r || new THREE.Vector3()).clone()).toArray().map((n) => +n.toFixed(2)),
        lowerW: sk.bones[playerModel.boneNames.indexOf('LowerArmR')].getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        weapon: bots[i].weapon, gripLocal: weaponGrips[WEAPONS[bots[i].weapon]?.model]?.r?.toArray() };
    },
    fingerTest(sign, x, y, z) { setFingerCurl(sign); fingerAxis.set(x, y, z).normalize(); },
    faceCamera(i) { const bot = bots[i]; bot.facing = Math.atan2(camera.position.x - bot.pos.x, camera.position.z - bot.pos.z); bot.team = 0; },
    botHold(i, name) { const bot = bots[i]; bot.team = 0; setBotWeapon(bot, name); },
    botHeld: (i) => `${bots[i].held}|${bots[i].netFlags ?? (bots[i].using ? 8 : 0)}`,
    botsHeld: () => bots.filter((b) => b.status === 'alive').slice(0, 5).map((b) => `${b.held}${b.using ? '*' : ''} ${b.airborne ? 'air' : ''}`),
    sampleDamage() {
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      const at = (side, up) => new THREE.Vector3(player.pos.x + fx * 9 + fz * side, player.pos.y + up, player.pos.z + fz * 9 - fx * side);
      spawnDamageNumber(at(-1.5, 3), 21, '');
      spawnDamageNumber(at(1, 3.6), 17, 'shield');
      spawnDamageNumber(at(0, 4.4), 32, 'head');
    },
    netInfo: () => ({ beats: net.beats, hitsSent: net.hitsSent, hitsApplied: net.hitsApplied, ammo: player.ammo, role: net.role, online: net.online, status: net.status, myId: net.myId, lobby: lobbyMembers().map((m) => m.name),
      remotes: [...net.remote.values()].map((r) => ({ name: r.name, s: r.s, alive: r.alive, x: Math.round(r.pos.x), z: Math.round(r.pos.z), hp: Math.round(r.health ?? -1) })),
      bots: bots.filter((b) => b.status !== 'dead').length, state: match.state }),
    hurt: (amount) => damagePlayer(amount, 'bot'),
    god: (on = true) => { player.god = on; },
    pixelRatio: () => renderer.getPixelRatio(),
    heapInfo: () => ({ heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : -1, drops: drops.length, sceneChildren: scene.children.length, ...(() => { let n = 0; scene.traverse(() => n++); return { objects: n }; })() }),
    aimAtRemote(name) {
      const rec = [...net.remote.values()].find((r) => r.alive && r.seen && (!name || r.name === name));
      if (!rec) return false;
      const dx = rec.view.x - player.pos.x, dz = rec.view.z - player.pos.z, dy = rec.view.y + 2.0 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      return true;
    },
    vsInfo: () => ({ mode: match.mode, island: matchIsland.name, hp: Math.round(player.health), shield: Math.round(player.shield), alive: player.alive, elims: player.eliminations, killer: player.killer, state: match.state,
      title: ui['result-title'].textContent, copy: ui['result-copy'].textContent, place: ui['result-place'].textContent, van: bus.userData.van.visible }),
    chestAt(i) {
      const chest = chests[i];
      putPlayer(chest.position.x + 2.2, chest.position.z, faceTo(-1, 0), -0.1);
      player.pos.y = groundAt(player.pos.x, player.pos.z, chest.position.y + 0.5); // (upstairs chests: on their floor)
      return { opened: chest.opened, x: Math.round(chest.position.x), z: Math.round(chest.position.z) };
    },
    use: () => interact(),
    // breaking & building
    mats: (n) => { if (n != null) { player.mats = n; syncHud(); } return player.mats; },
    buildMode: (kind) => { setBuildMode(kind); return player.build; },
    build: () => { placement.lastBuildAt = -1; tryBuild(); return builds.size; },
    buildPlan: (kind) => buildPlan(kind || player.build || 'wall'),
    buildList: () => [...builds.values()].map((b) => ({ id: b.id, type: b.type, hp: Math.round(b.hp), x: b.spec.x, z: b.spec.z, y: b.y0, d: b.spec.d, temp: b.temp || 0, mask: b.mask, falling: !!b.falling, grounded: !!b.grounded, ground: +mapGround(b.cx, b.cz, b.y0 + 1).toFixed(1) })),
    editStart: () => { startEdit(); return edit.b ? edit.b.id : null; },
    editState: () => ({ on: !!edit.b, id: edit.b ? edit.b.id : null, mask: edit.mask, hover: edit.hover }),
    editSet: (mask) => { edit.mask = mask; return edit.mask; },
    editClick: () => { editClick(); return edit.mask; },
    editConfirm: () => { confirmEdit(); return !edit.b; },
    editBuild: (id, mask) => { const b = builds.get(id); return b ? editBuild(b, mask) : null; },
    collapsing: () => collapseQueue.length,
    housePieces() {
      let best = null, bd = Infinity;
      for (const h of houses) {
        if (h.storeys || !h.support) continue;
        const dd = Math.hypot(h.x - player.pos.x, h.z - player.pos.z);
        if (dd < bd) { bd = dd; best = h; }
      }
      return best ? { walls: best.support.walls.map((p) => p.id), roof: best.roofPiece.id } : null;
    },
    swing: () => { player.lastShot = -10; swingPickaxe(); return { mats: player.mats, view: pieceView.piece ? { label: pieceView.piece.label, hp: pieceView.piece.hp, id: pieceView.piece.id, broken: pieceView.piece.broken } : null }; },
    pickTarget: () => { const t = pickaxeTarget(); return t ? { id: t.piece.id, label: t.piece.label, hp: t.piece.hp, kind: t.piece.kind } : null; },
    pieceInfo: (i) => { const p = pieceById(i); return p ? { id: p.id, kind: p.kind, label: p.label, hp: p.hp, broken: p.broken } : null; },
    pieceCount: () => ({ pieces: pieces.length, broken: brokenPieces.length, builds: builds.size }),
    hitPiece: (i, d) => { const p = pieceById(i); return p ? !!hitPiece(p, d, null, true) : null; },
    nearestPiece(kind, label) {
      let best = null, bd = Infinity;
      const m = new THREE.Matrix4(), v = new THREE.Vector3();
      for (const p of pieces) {
        if (p.broken || p.kind !== kind || (label && p.label !== label)) continue;
        if (p.inst.length) { p.inst[0].mesh.getMatrixAt(p.inst[0].index, m); v.setFromMatrixPosition(m); } else if (p.colliders.length) v.set(p.colliders[0].x, 0, p.colliders[0].z); else continue;
        const dd = Math.hypot(v.x - player.pos.x, v.z - player.pos.z);
        if (dd < bd) { bd = dd; best = { id: p.id, x: v.x, z: v.z, r: p.colliders[0]?.r || 0, y: groundAt(v.x, v.z, 1e9), dist: dd }; }
      }
      return best;
    },
    ground: (x, z) => groundAt(x, z, 1e9),
    shadowCost(n = 5) {
      const gl = renderer.getContext(), px = new Uint8Array(4);
      const time = (shadow) => {
        let total = 0;
        for (let i = 0; i < n; i++) {
          if (shadow) { renderer.shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true; }
          const t0 = performance.now();
          renderer.render(scene, camera);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          total += performance.now() - t0;
        }
        return +(total / n).toFixed(1);
      };
      return { plain: time(false), withShadow: time(true), plain2: time(false) };
    },
    pieceHud: () => ({ shown: !ui['piece-hp'].classList.contains('hidden'), name: ui['piece-name'].textContent, value: ui['piece-value'].textContent }),
    chestOpened: (i) => chests[i].opened,
    slotsNames: () => player.slots.map((x) => x && x.name),
    botState: (i) => ({ status: bots[i].status, hp: Math.round(bots[i].health), sh: Math.round(bots[i].shield || 0), x: Math.round(bots[i].pos.x), z: Math.round(bots[i].pos.z) }),
    lookAtBot(i) {
      const bot = bots[i];
      const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, dy = bot.pos.y + 2.2 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    teleportNear(x, z) { putPlayer(x, z, player.yaw, -0.1); },
    viewFrom(v) { cameraSettings.debugCam = v; },
    gliderOpen: () => playerGlider.visible,
    skydiving: () => !!player.skydive,
    // out of the bus at once (doors or not), and the state of the way down
    drop() { if (match.state === 'bus') beginDrop(true); },
    airInfo: () => ({
      state: match.state, skydive: !!player.skydive, glider: playerGlider.visible, time: match.time, y: player.pos.y,
      height: player.pos.y - groundAt(player.pos.x, player.pos.z, player.pos.y),
      skydiveTime: player.skydiveTime ?? 0, gliderTime: player.gliderTime ?? 0, banner: ui['landed-banner'].textContent,
    }),
    airHeight(h) { if (match.state === 'gliding') player.pos.y = groundAt(player.pos.x, player.pos.z, -Infinity) + h; },
    // the lobby stage: who stands on each pad, where their head and name show on screen
    stageInfo,
    // where the player's body (`up` metres above the feet) lands on screen (-1..1, y up), and the camera's blends
    camInfo(up = 1.8) {
      camera.updateMatrixWorld();
      const p = new THREE.Vector3(player.pos.x, player.pos.y + up, player.pos.z).project(camera);
      const back = camera.position.clone().sub(player.pos);
      return { x: p.x, y: p.y, air: camBlend.air, glide: camBlend.glide, back: [back.x, back.y, back.z], time: match.time, state: match.state };
    },
    // a lone figure to look at the walk / run cycles: moves along `ang` (relative to where it faces) at `speed`
    animPreview({ x = 0, z = 0, speed = 11, ang = 0, facing = 0, weapon = 'PICKAXE', crouch = false, aim = 0, sprint = false, airborne = false, dt = 1 / 60, frames = 1, reset = false, swing = -1, pitch = 0 } = {}) {
      let ch = this._previewChar;
      if (!ch) { ch = this._previewChar = makeCharacter(DEFAULT_SKINS[0], Object.keys(WEAPONS)); scene.add(ch); setCharacterVisible(ch, true); reset = true; }
      if (reset) { ch.position.set(x, groundAt(x, z, 1e9), z); resetRig(ch, x, z, facing); }
      for (let i = 0; i < frames; i++) {
        ch.position.x += Math.sin(facing + ang) * speed * dt;
        ch.position.z += Math.cos(facing + ang) * speed * dt;
        ch.position.y = groundAt(ch.position.x, ch.position.z, ch.position.y + 1);
        animateCharacter(ch, dt, { facing, pitch, aim, sprint, weapon, crouch, airborne, reload: -1, swing });
      }
      placeBlob(ch, ch.position.x, ch.position.z, ch.position.y);
      return [ch.position.x, ch.position.y, ch.position.z, ch.userData.anim.phase];
    },
    place: (name) => { const p = locations.find((l) => l.name === name); return p && { x: p.x, z: p.z, y: terrainY(p.x, p.z), turn: p.offset }; },
    blocks: () => houses.filter((h) => h.storeys).map((h) => ({ x: h.x, z: h.z, floorY: h.floorY, n: h.storeys.n, cos: h.cos, sin: h.sin, w: h.w, d: h.d, zA: h.storeys.zA, zB: h.storeys.zB, access: h.storeys.access })),
    setPlayer(x, y, z, yaw, pitch) { player.pos.set(x, y, z); player.yaw = yaw; player.pitch = pitch; player.grounded = true; },
    placeAt(x, z, yaw, pitch = -0.1) { putPlayer(x, z, yaw, pitch); return [Math.round(player.pos.y * 10) / 10, Math.round(terrainY(x, z) * 10) / 10]; },
        markerCount: () => markers.length,
    collide: (x, z, y = groundAt(x, z, -Infinity)) => { const p = new THREE.Vector3(x, y, z); resolveCollisions(p, 0.75); return [p.x, p.z]; },
    playerPos: () => [player.pos.x, player.pos.y, player.pos.z],
    houseList: () => houses.map((h) => ({ x: h.x, z: h.z, w: h.w, d: h.d, angle: h.angle, floorY: h.floorY, h: h.h })),
    houses: () => houses.length,
  };
}

export { installDebugHooks };
