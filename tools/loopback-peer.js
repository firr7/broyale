// Test transport only. Vite aliases peerjs to this module in multiplayer.mjs.
class Events {
  handlers = new Map();
  on(key, fn) {
    if (!this.handlers.has(key)) this.handlers.set(key, []);
    this.handlers.get(key).push(fn);
    return this;
  }
  emit(key, arg) {
    for (const fn of this.handlers.get(key) || []) fn(arg);
  }
}

class Link extends Events {
  constructor(owner, peer) {
    super();
    this.owner = owner;
    this.peer = peer;
    this.open = false;
    this.dataChannel = { bufferedAmount: 0 };
  }
  send(data) {
    const json = JSON.stringify(data);
    if (new TextEncoder().encode(json).length >= 16300) throw Error('Oversize PeerJS packet');
    const transport = window.wire;
    transport.max = Math.max(transport.max, json.length);
    // Drop some replaceable positions. Keep all other actions ordered.
    if (data.t === 's' || data.t === 'p') {
      transport.frames++;
      if (transport.loss && transport.frames % transport.loss === 0) { transport.lost++; return; }
    }
    const send = () => this.owner.send(this.peer, 'data', JSON.parse(json));
    if (transport.delay) setTimeout(send, transport.delay);
    else send();
  }
  close() {
    if (this.open) this.owner.send(this.peer, 'close');
    this.open = false;
  }
}

export class Peer extends Events {
  constructor(id = crypto.randomUUID()) {
    super();
    this.id = id;
    window.wire = { delay: 0, loss: 0, lost: 0, frames: 0, max: 0 };
    this.channel = new BroadcastChannel('skyfall-test');
    this.links = new Map();
    this.channel.onmessage = ({ data: { to, from, type, value } }) => {
      if (to !== id) return;
      if (type === 'join') {
        const link = new Link(this, from);
        this.links.set(from, link);
        link.open = true;
        this.emit('connection', link);
        this.send(from, 'open');
      } else {
        const link = this.links.get(from);
        if (!link) return;
        if (type === 'open') link.open = true;
        if (type === 'close') link.open = false;
        link.emit(type, value);
      }
    };
    setTimeout(() => this.emit('open', id), 0);
  }
  send(to, type, value) {
    this.channel.postMessage({ to, from: this.id, type, value });
  }
  connect(to) {
    const link = new Link(this, to);
    this.links.set(to, link);
    this.send(to, 'join');
    return link;
  }
  destroy() { this.channel.close(); }
}
