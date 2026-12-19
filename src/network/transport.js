import { net } from './session.js';

function broadcast(message, except = null) {
  for (const [id, conn] of net.conns) if (id !== except && conn.open) conn.send(message);
}
function sendTo(id, message) {
  const conn = net.conns.get(id);
  if (conn && conn.open) conn.send(message);
}

export { broadcast, sendTo };
