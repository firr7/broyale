const STATE_CODES = { bus: 0, gliding: 1, ground: 2, spectate: 3, result: 4, menu: 5 };
const BOT_STATUS = ['bus', 'gliding', 'alive', 'dead'];

export { STATE_CODES, BOT_STATUS };

// Leave the ordered channel free for permanent events (hits, builds and loot).
// An old position is replaceable. Queueing it behind seconds of other samples
// turns momentary congestion into sustained lag.
export function canStream(connection, limit = 8192) {
  return !!connection?.open && !connection.bufferSize && !(connection.dataChannel?.bufferedAmount > limit);
}

// Bus motion may coast briefly between samples. Waiting for the host at the
// automatic drop prevents a stall from deploying guests on a different route.
export function followBus(current, dt, confirmed, autoDrop) {
  const ceiling = Math.min(confirmed + 0.18, confirmed < autoDrop ? autoDrop - 0.001 : Infinity);
  return Math.max(current, confirmed, Math.min(current + dt, ceiling));
}

export const newer = (seq, last) => Number.isSafeInteger(seq) && seq > last;

export function validPlayer(s) {
  if (!Array.isArray(s) || s.length !== 12 || typeof s[0] !== 'string') return false;
  for (let i = 1; i < 12; ++i) if (!Number.isFinite(s[i])) return false;
  return Math.abs(s[1]) <= 5000 && Math.abs(s[3]) <= 5000 && Math.abs(s[2]) <= 2000
    && Number.isInteger(s[6]) && s[6] >= 0 && s[6] <= STATE_CODES.menu
    && Number.isInteger(s[7]) && Number.isInteger(s[8])
    && s[9] >= 0 && s[9] <= 100 && s[10] >= 0 && s[10] <= 100 && (s[11] === 0 || s[11] === 1);
}
