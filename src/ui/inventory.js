import { keyName } from '../input/bindings.js';
import { slotStats } from '../config/arsenal.js';
import { WEAPONS, AMMO_NAMES } from '../config/items.js';
import { player } from '../match/player.js';
import { itemIcon } from './dom.js';

const inventory = { open: false, selected: -1 };

const invEl = document.getElementById('inventory');
const invSlotsEl = document.getElementById('inv-slots');
const invDetailEl = document.getElementById('inv-detail');
const invAmmoEl = document.getElementById('inv-ammo');
const invBinEl = document.getElementById('inv-bin');

function itemLine(item) {
  const info = slotStats(item);
  if (info.melee) return 'Break objects to collect materials. Hits hard up close.';
  if (info.consumable) {
    const what = info.kind === 'shield' ? 'shield' : 'health';
    return `+${info.amount} ${what}${info.cap < 100 ? ` (up to ${info.cap})` : ''} · ${info.use}s to use · stacks to ${info.stack}`;
  }
  const dmg = info.pellets > 1 ? `${info.damage} × ${info.pellets}` : info.damage;
  return `Damage ${dmg} · ${info.auto ? 'automatic' : 'single shot'} · reload ${info.reload}s · magazine ${info.mag} · ${AMMO_NAMES[info.ammo]} ammo`;
}

function renderInventory() {
  if (!inventory.open) return;
  const cells = [-1, 'gap', 0, 1, 2, 3, 4];
  invSlotsEl.textContent = '';
  for (const i of cells) {
    if (i === 'gap') { invSlotsEl.appendChild(Object.assign(document.createElement('span'), { className: 'inv-gap' })); continue; }
    const item = i < 0 ? { name: 'PICKAXE' } : player.slots[i];
    const info = item && slotStats(item);
    const el = document.createElement('div');
    el.className = `inv-slot${item ? '' : ' empty'}${i < 0 ? ' fixed' : ''}${i === inventory.selected ? ' selected' : ''}${i === player.active ? ' held' : ''}`;
    el.dataset.i = String(i);
    if (info) el.dataset.rarity = info.rarity;
    const qty = !info || info.melee ? '' : info.consumable ? `×${item.count}` : `${item.ammo}/${info.mag}`;
    el.innerHTML = `<kbd></kbd><span class="glyph">${itemIcon(info)}</span><span class="name">${item ? item.name : 'EMPTY'}</span><span class="qty">${qty}</span>`;
    el.firstChild.textContent = keyName(i < 0 ? 'pickaxe' : `slot${i + 1}`, { short: true }); // (as text: a key can be "<")
    invSlotsEl.appendChild(el);
  }
  const item = inventory.selected < 0 ? { name: 'PICKAXE' } : player.slots[inventory.selected];
  if (item) {
    const info = slotStats(item);
    invDetailEl.innerHTML = `<span class="rar ${info.rarity}">${info.rarity.toUpperCase()}${info.consumable ? ' · HEALING' : info.melee ? ' · TOOL' : ' · WEAPON'}</span><h3>${item.name}</h3>${itemLine(item)}`;
  } else invDetailEl.innerHTML = '<h3>EMPTY SLOT</h3>Drag an item here to move it.';
  invAmmoEl.innerHTML = Object.keys(AMMO_NAMES).map((type) => `<div><b>${player.pools[type]}</b>${AMMO_NAMES[type]}</div>`).join('');
  const movable = inventory.selected >= 0 && !!player.slots[inventory.selected];
  document.getElementById('inv-drop').disabled = !movable;
  document.getElementById('inv-drop-one').disabled = !(movable && WEAPONS[player.slots[inventory.selected].name].consumable && player.slots[inventory.selected].count > 1);
  document.getElementById('inv-equip').disabled = inventory.selected === player.active || (inventory.selected >= 0 && !player.slots[inventory.selected]);
}

export { inventory, invEl, invSlotsEl, invBinEl, renderInventory };
