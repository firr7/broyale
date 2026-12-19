import { slotStats, itemStats } from '../config/arsenal.js';
import { WEAPONS, AMMO_NAMES } from '../config/items.js';
import { sounds, playSample, cancelReload, playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { input } from '../input/state.js';
import { tryLock, showToast, syncHud } from '../ui/hud.js';
import { isClient } from '../network/session.js';
import { cleanItem, validStack } from './lootRules.js';
import { dropById, requestDrop, dropItem, removeDrop, frontOfPlayer } from './loot.js';
import { inventory, invEl, invSlotsEl, invBinEl, renderInventory } from '../ui/inventory.js';
import { cancelUse } from './cancelUse.js';
import { setMapOpen } from '../ui/map.js';

/* =====================================================================
   Loot, weapons, healing
   ===================================================================== */
/** Select the pickaxe (-1) or slot 0-4. Empty slots can't be selected. */
function selectSlot(index, force = false) {
  if (index >= 0 && !player.slots[index]) { playTone(150, 0.05, 0.05, 'square'); return false; }
  const wasBuilding = !!player.build;
  player.build = null; // a weapon key puts the blueprints away
  if (index === player.active && !force) { if (wasBuilding) syncHud(); return false; }
  cancelUse();
  player.active = index;
  cancelReload();
  player.swapStart = match.time;
  if (sounds.equip) playSample('equip', { volume: 0.6, rate: index < 0 ? 0.85 : 1 });
  else playTone(index < 0 ? 360 : 520, 0.04, 0.06, 'triangle');
  syncHud();
  return true;
}
function cycleSlot(step) {
  const order = [-1, 0, 1, 2, 3, 4].filter((i) => i < 0 || player.slots[i]);
  const at = order.indexOf(player.active);
  selectSlot(order[(at + step + order.length) % order.length]);
}
/** The best thing to hold after the held stack runs out: a gun if there is one, else the pickaxe. */
function fallbackSlot() {
  const gun = player.slots.findIndex((slot) => slot && !WEAPONS[slot.name].consumable);
  if (gun >= 0) return gun;
  return player.slots.findIndex((slot) => slot);
}
/**
 * Put a weapon in the first free slot. Better duplicates upgrade in place. All duplicates add their loaded rounds to reserves. With a full inventory the weapon
 * replaces the held slot (the old item drops at your feet); holding the pickaxe it stays on the ground.
 */
function giveWeapon(name, ammo = 0, loaded = null, rarity) {
  const info = itemStats(name, rarity);
  if (info.ammo) player.pools[info.ammo] += ammo;
  const existing = player.slots.findIndex((slot) => slot && slot.name === name);
  if (existing >= 0) {
    if (loaded && info.ammo) player.pools[info.ammo] += loaded;
    const slot = player.slots[existing];
    const upgraded = info.rank > slotStats(slot).rank;
    if (upgraded) slot.rarity = info.rarity;
    return { index: existing, duplicate: true, upgraded };
  }
  let index = player.slots.findIndex((slot) => !slot);
  let replaced = null;
  if (index < 0) {
    if (player.active < 0) return { full: true };
    index = player.active;
    replaced = player.slots[index];
    dropItem(replaced, player.pos);
  }
  player.slots[index] = { name, rarity: info.rarity, ammo: loaded ?? info.mag };
  if (player.active < 0 || index === player.active) selectSlot(index, true);
  return { index, replaced: replaced && replaced.name };
}
/** Stack heals / shields into the inventory. Returns how many didn't fit. */
function giveItem(name, count) {
  if (!validStack(name, count)) return count;
  const info = WEAPONS[name];
  let left = count;
  for (const slot of player.slots) {
    if (!left) break;
    if (slot && slot.name === name && slot.count < info.stack) {
      const add = Math.min(left, info.stack - slot.count);
      slot.count += add;
      left -= add;
    }
  }
  while (left > 0) {
    const free = player.slots.findIndex((slot) => !slot);
    if (free < 0) break;
    const add = Math.min(left, info.stack);
    player.slots[free] = { name, count: add };
    left -= add;
  }
  return left;
}

function pickUpDrop(drop, granted = false) {
  if (!drop || dropById.get(drop.id) !== drop) return;
  const item = cleanItem(drop.item);
  if (!item || item.ammoType) return;
  if (isClient() && !granted) {
    if (player.active < 0 && !player.slots.some(slot => !slot || (slot.name === item.name
      && (item.ammo != null || slot.count < WEAPONS[item.name].stack)))) {
      showToast('INVENTORY FULL · HOLD A SLOT TO SWAP IT');
      return;
    }
    requestDrop(drop);
    return;
  }
  // With latency, the active slot or available space may have changed.
  const full = () => {
    if (granted) { removeDrop(drop); dropItem(item, player.pos, 0); }
    showToast('INVENTORY FULL · HOLD A SLOT TO SWAP IT');
  };
  const info = slotStats(item);
  if (info.consumable) {
    const left = giveItem(item.name, item.count);
    if (left === item.count) {
      if (player.active < 0) { full(); return; }
      const old = player.slots[player.active];
      player.slots[player.active] = { name: item.name, count: item.count };
      removeDrop(drop);
      dropItem(old, frontOfPlayer(), 0.5);
      cancelUse();
      cancelReload();
      player.swapStart = match.time;
      showToast(`SWAPPED ${old.name} FOR ${item.name}`);
    } else {
      showToast(`+${item.count - left} ${item.name}`);
      removeDrop(drop);
      if (left > 0) dropItem({ name: item.name, count: left }, drop, 0);
    }
  } else {
    const result = giveWeapon(item.name, 0, item.ammo, item.rarity);
    if (result.full) { full(); return; }
    removeDrop(drop);
    if (result.upgraded) showToast(`UPGRADED · ${info.rarity.toUpperCase()} ${item.name}`);
    else if (result.duplicate) showToast(`${item.name} ALREADY OWNED · +${item.ammo} ${AMMO_NAMES[info.ammo]} AMMO`);
    else showToast(result.replaced ? `SWAPPED ${result.replaced} FOR ${item.name}` : `${info.rarity.toUpperCase()} ${item.name} · SLOT ${result.index + 1}`);
  }
  playTone(560, 0.08, 0.08, 'triangle');
  syncHud();
}

/* ---- inventory screen (Tab): move items between slots, drop them ---- */

let invDrag = null;

function setInventoryOpen(open) {
  if (open && !(match.state === 'ground' || match.state === 'gliding')) return;
  if (inventory.open === open) return;
  inventory.open = open;
  invEl.classList.toggle('hidden', !open);
  if (open) {
    if (input.mapOpen) setMapOpen(false, false);
    input.fireHeld = false;
    input.aimHeld = false;
    inventory.selected = player.active;
    document.exitPointerLock?.();
    renderInventory();
  } else {
    invDrag?.ghost?.remove();
    invDrag = null;
    tryLock();
  }
}

/** Swap two slots; whatever you were holding stays in your hands. */
function swapSlots(a, b) {
  if (a === b || a < 0 || b < 0) return;
  [player.slots[a], player.slots[b]] = [player.slots[b], player.slots[a]];
  if (player.active === a) player.active = b;
  else if (player.active === b) player.active = a;
  if (player.using) {
    if (player.using.slot === a) player.using.slot = b;
    else if (player.using.slot === b) player.using.slot = a;
  }
  inventory.selected = b;
  playTone(420, 0.04, 0.05, 'triangle');
  syncHud();
}

/** Throw an item (or one of a stack) on the ground in front of you. */
function dropFromSlot(i, one = false) {
  const item = player.slots[i];
  if (!item) return;
  if (match.state !== 'ground') { showToast('LAND FIRST TO DROP ITEMS'); return; }
  const info = slotStats(item);
  let dropped;
  if (info.consumable && one && item.count > 1) {
    item.count--;
    dropped = { name: item.name, count: 1 };
  } else {
    dropped = { ...item };
    player.slots[i] = null;
    if (player.using && player.using.slot === i) cancelUse();
    if (player.active === i) { player.active = -1; cancelReload(); player.swapStart = match.time; }
  }
  dropItem(dropped, frontOfPlayer(), 0.6);
  playTone(300, 0.06, 0.06, 'triangle');
  syncHud();
}

invSlotsEl.addEventListener('pointerdown', (event) => {
  const el = event.target.closest('.inv-slot');
  if (!el) return;
  event.preventDefault();
  const i = Number(el.dataset.i);
  inventory.selected = i;
  if (i >= 0 && player.slots[i]) invDrag = { i, x: event.clientX, y: event.clientY, ghost: null, source: el };
  renderInventory();
});
function invTargetAt(x, y) {
  const hit = document.elementFromPoint(x, y);
  if (!hit) return null;
  const slot = hit.closest('.inv-slot');
  if (slot && Number(slot.dataset.i) >= 0) return { slot: Number(slot.dataset.i), el: slot };
  if (hit.closest('#inv-bin') || !hit.closest('.inv-panel')) return { bin: true, el: invBinEl };
  return null;
}
window.addEventListener('pointermove', (event) => {
  if (!invDrag) return;
  if (!invDrag.ghost && Math.hypot(event.clientX - invDrag.x, event.clientY - invDrag.y) > 6) {
    const source = invSlotsEl.querySelector(`.inv-slot[data-i="${invDrag.i}"]`);
    if (!source) return;
    invDrag.ghost = source.cloneNode(true);
    invDrag.ghost.classList.add('inv-ghost');
    document.body.appendChild(invDrag.ghost);
    source.classList.add('dragging');
  }
  if (!invDrag.ghost) return;
  invDrag.ghost.style.left = `${event.clientX}px`;
  invDrag.ghost.style.top = `${event.clientY}px`;
  for (const el of document.querySelectorAll('.inv-slot.target, .inv-bin.target')) el.classList.remove('target');
  const target = invTargetAt(event.clientX, event.clientY);
  if (target) target.el.classList.add('target');
});
window.addEventListener('pointerup', (event) => {
  if (!invDrag) return;
  const drag = invDrag;
  invDrag = null;
  if (drag.ghost) {
    drag.ghost.remove();
    const target = invTargetAt(event.clientX, event.clientY);
    if (target && target.slot != null) swapSlots(drag.i, target.slot);
    else if (target && target.bin) { dropFromSlot(drag.i); inventory.selected = -1; }
  }
  renderInventory();
});
document.getElementById('inv-close').addEventListener('click', () => setInventoryOpen(false));
document.getElementById('inv-drop').addEventListener('click', () => { dropFromSlot(inventory.selected); renderInventory(); });
document.getElementById('inv-drop-one').addEventListener('click', () => { dropFromSlot(inventory.selected, true); renderInventory(); });
document.getElementById('inv-equip').addEventListener('click', () => { selectSlot(inventory.selected); renderInventory(); });
document.getElementById('touch-inv').addEventListener('pointerdown', (event) => { event.preventDefault(); setInventoryOpen(!inventory.open); });

export { selectSlot, cycleSlot, fallbackSlot, giveWeapon, giveItem, pickUpDrop, setInventoryOpen };
