import { pickPhase } from '../config/pickaxe.js';
import { WEAPON_NAMES } from '../config/items.js';
import { BOT_STATUS } from './protocol.js';

// One independent snapshot, no delta chain to lose. JSON is still the outer
// transport. Active bots need 19 bytes each, inactive ones only a status byte.
// Coordinates and facing keep the original two decimal places.
const RECORD = 19;
export function packBots(bots, time) {
  const bytes = new Uint8Array(bots.length * RECORD);
  const data = new DataView(bytes.buffer);
  let i = 0;
  for (const bot of bots) {
    bytes[i++] = BOT_STATUS.indexOf(bot.status);
    if (bot.status === 'dead' || bot.status === 'bus') continue;
    data.setInt32(i, Math.round(bot.pos.x * 100)); i += 4;
    data.setInt32(i, Math.round(bot.pos.y * 100)); i += 4;
    data.setInt32(i, Math.round(bot.pos.z * 100)); i += 4;
    data.setInt16(i, Math.round((bot.facing % (Math.PI * 2)) * 100)); i += 2;
    bytes[i++] = (bot.aiming ? 1 : 0) | (bot.sprinting ? 2 : 0) | (bot.airborne ? 4 : 0) |
      (bot.using ? 8 : 0) | (bot.reloadUntil ? 16 : 0) | (pickPhase(time - (bot.swingStart ?? -9)) >= 0 ? 32 : 0) |
      (bot.status === 'gliding' && bot.skydive ? 64 : 0);
    bytes[i++] = Math.max(0, Math.round(bot.health));
    bytes[i++] = Math.round(bot.shield || 0);
    bytes[i++] = Math.max(0, WEAPON_NAMES.indexOf(bot.held));
  }
  return btoa(String.fromCharCode(...bytes.subarray(0, i)));
}

export function unpackBots(payload, count) {
  if (typeof payload !== 'string' || payload.length > 4 * Math.ceil(count * RECORD / 3)) return null;
  let raw;
  try { raw = atob(payload); } catch { return null; }
  const bytes = new Uint8Array(raw.length);
  for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
  const data = new DataView(bytes.buffer);
  const rows = [];
  let i = 0;
  while (i < bytes.length && rows.length < count) {
    const status = bytes[i++];
    if (status === 0 || status === 3) { rows.push([status]); continue; }
    if ((status !== 1 && status !== 2) || i + RECORD - 1 > bytes.length) return null;
    const x = data.getInt32(i) / 100, y = data.getInt32(i + 4) / 100, z = data.getInt32(i + 8) / 100;
    const yaw = data.getInt16(i + 12) / 100;
    i += 14;
    const flags = bytes[i++], hp = bytes[i++], shield = bytes[i++], held = bytes[i++];
    if (Math.abs(x) > 5000 || Math.abs(z) > 5000 || Math.abs(y) > 2000 ||
      hp > 100 || shield > 100 || !WEAPON_NAMES[held]) return null;
    rows.push([status, x, y, z, yaw, flags, hp, shield, held]);
  }
  return rows.length === count && i === bytes.length ? rows : null;
}
