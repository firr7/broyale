import { net } from './session.js';

// A party can play several rounds over one ordered PeerJS connection.
function broadcast(message, except = null) {
  if (message.t !== 'lobby') message.round = net.round;
  for (const [id, conn] of net.conns) {
    if (id !== except && conn.open && (message.t === 'lobby' || !net.remote.get(id)?.left)) conn.send(message);
  }
}
function sendTo(id, message) {
  const conn = net.conns.get(id);
  if (conn?.open) conn.send({ ...message, round: net.round });
}
function sendHost(message) {
  if (!net.online || !net.hostConn?.open) return false;
  net.hostConn.send({ ...message, round: net.round });
  return true;
}

export { broadcast, sendTo, sendHost };
