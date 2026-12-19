import { chests } from '../world/chests.js';
import { match } from '../match/session.js';
import { player } from '../match/player.js';
import { inReach, cleanItem } from '../gameplay/lootRules.js';
import { pickUpDrop } from '../gameplay/inventory.js';
import {
  collectAmmo, dropById, dropItem, landDrop, markChestOpened, notifyChest,
  openChest, receiveDrops, removeDrop,
} from '../gameplay/loot.js';
import { net } from './session.js';
import { sendTo } from './transport.js';

// A request races with local pickups and other clients. Only the first one
// can remove this ID. Claims carry no item name, rarity or quantity.
export function handleLootRequest(rec, msg) {
  const active = rec.status === 'alive' && rec.seen;
  if (msg.t === 'chest') {
    const chest = Number.isInteger(msg.i) && chests[msg.i];
    if (!chest) return;
    if (chest.opened) sendTo(rec.id, { t: 'chestOpen', i: msg.i });
    else if (active && inReach(rec.pos, chest.position, 6)) openChest(chest, rec);
    else sendTo(rec.id, { t: 'chestWait', i: msg.i });
  } else if (msg.t === 'take') {
    const drop = dropById.get(msg.id);
    if (!drop) sendTo(rec.id, { t: 'taken', id: msg.id });
    else if (active && !drop.flying && inReach(rec.pos, drop, 5)) removeDrop(drop, rec.id);
    else sendTo(rec.id, { t: 'retry', id: msg.id });
  } else if (msg.t === 'discard') {
    const item = cleanItem(msg.item);
    if (!item || item.ammoType || !rec.seen) return;
    dropItem(item, inReach(rec.pos, msg, 5) ? msg : rec.pos, 0);
  }
}

export function receiveLoot(msg) {
  if (msg.t === 'loot') return receiveDrops(msg.rows);
  if (msg.t === 'chestOpen' || msg.t === 'chestWait') {
    const chest = Number.isInteger(msg.i) && chests[msg.i];
    if (!chest) return;
    chest.pending = false;
    if (!chest.opened && msg.t === 'chestOpen') {
      markChestOpened(chest);
      if (msg.by === net.myId) notifyChest();
    }
    return;
  }
  const drop = dropById.get(msg.id);
  if (!drop) return;
  if (msg.t === 'retry') drop.pending = false;
  if (msg.t === 'land' && [msg.x, msg.y, msg.z].every(Number.isFinite)) landDrop(drop, msg.x, msg.y, msg.z);
  if (msg.t !== 'taken') return;
  if (msg.winner !== net.myId || !drop.pending) return removeDrop(drop);
  if (!player.alive || match.state !== 'ground') {
    removeDrop(drop);
    if (drop.kind !== 'ammo') dropItem(drop.item, drop, 0);
  } else if (drop.kind === 'ammo') collectAmmo(drop);
  else pickUpDrop(drop, true);
}
