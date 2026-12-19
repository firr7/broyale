import * as THREE from 'three';
import { camera } from '../engine/scene.js';
import { clamp } from '../core/math.js';
import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { ui, setText, setStyle, squadColors } from './dom.js';
import { net } from '../network/session.js';
import { STATE_CODES } from '../network/protocol.js';
import { spectateTarget } from '../match/spectate.js';

const mateTagEls = new Map();
function buildSquadHud() {
  ui['squad-hud'].textContent = '';
  ui['mate-tags'].textContent = '';
  mateTagEls.clear();
  const mates = match.mode === 'versus' ? [] : [...net.remote.values(), ...bots.filter((bot) => bot.mate)];
  ui['squad-hud'].classList.toggle('hidden', mates.length === 0);
  for (const bot of mates) {
    const row = document.createElement('div');
    row.className = 'mate-row';
    const tint = squadColors[bot.remoteId ? bot.color : bot.colorIndex ?? bot.mateIndex + 1];
    row.style.setProperty('--c', tint);
    const dot = document.createElement('span');
    dot.className = 'dot';
    const name = document.createElement('b');
    name.textContent = bot.name;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('i');
    bar.append(fill);
    row.append(dot, name, bar);
    ui['squad-hud'].append(row);
    const tag = document.createElement('div');
    tag.className = 'mate-tag hidden';
    tag.style.setProperty('--c', tint);
    const tagName = document.createElement('span');
    tagName.textContent = bot.name;
    const tagDist = document.createElement('small');
    tag.append(tagName, tagDist);
    ui['mate-tags'].append(tag);
    mateTagEls.set(bot, { row, fill, tag, tagDist });
  }
}
const tagVec = new THREE.Vector3();
function updateSquadHud() {
  for (const [bot, el] of mateTagEls) {
    const human = !!bot.remoteId;
    const alive = human ? bot.alive && !bot.left : bot.status !== 'dead';
    el.row.classList.toggle('down', !alive);
    setStyle(el.fill, 'width', `${alive ? Math.round(clamp(bot.health, 0, 100)) : 0}%`);
    const onIsland = human ? bot.seen && (bot.s === STATE_CODES.gliding || bot.s === STATE_CODES.ground) : bot.status !== 'bus';
    const visible = alive && onIsland && match.state !== 'bus' && match.state !== 'menu';
    if (!visible) { el.tag.classList.add('hidden'); continue; }
    const at = human ? bot.view : bot.pos;
    const gliding = human ? bot.s === STATE_CODES.gliding : bot.status === 'gliding';
    tagVec.set(at.x, at.y + (gliding ? 8.5 : 4.3), at.z).project(camera);
    const viewer = match.state === 'spectate' && spectateTarget() ? spectateTarget().view : player.pos;
    const dist = Math.hypot(at.x - viewer.x, at.z - viewer.z);
    if (tagVec.z > 1 || Math.abs(tagVec.x) > 1.05 || Math.abs(tagVec.y) > 1.05 || dist > 220) { el.tag.classList.add('hidden'); continue; }
    el.tag.classList.remove('hidden');
    el.tag.style.left = `${(tagVec.x * 0.5 + 0.5) * innerWidth}px`;
    el.tag.style.top = `${(-tagVec.y * 0.5 + 0.5) * innerHeight}px`;
    setText(el.tagDist, dist > 25 ? `${Math.round(dist)} m` : '');
  }
}

export { mateTagEls, buildSquadHud, updateSquadHud };
