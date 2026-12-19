import { $ } from '../ui/query.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MATE_NAMES = ['KESTREL', 'NOVA', 'BRAMBLE', 'ROOK', 'JUNIPER', 'ECHO', 'ATLAS', 'VEGA', 'MAGPIE', 'SORREL', 'QUILL', 'TALON'];
const loadName = () => { try { return localStorage.getItem('skyfall.name') || ''; } catch { return ''; } };
const saveName = (value) => { try { localStorage.setItem('skyfall.name', value); } catch { /* storage unavailable */ } };
const cleanName = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 14);
const squad = { code: '', members: [{ you: true, name: cleanName(loadName()) || 'PLAYER' }] };
const makeCode = () => `VR-${Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('')}`;
const joinStatus = (text, kind = '') => {
  const el = $('#join-status');
  el.textContent = text;
  el.className = `join-status ${kind}`;
};

/* ---------- networking state ---------- */
const NET_VERSION = 'skyfall-net-20';
const urlParams = new URLSearchParams(location.search);
const netSupported = typeof window.RTCPeerConnection === 'function' && !urlParams.has('offline');
const peerOptions = () => {
  const options = { debug: 0 };
  if (urlParams.get('peerhost')) {
    options.host = urlParams.get('peerhost');
    options.port = Number(urlParams.get('peerport') || 9000);
    options.path = urlParams.get('peerpath') || '/';
    options.secure = urlParams.get('peersecure') === '1';
  }
  if (urlParams.get('ice') === 'none') options.config = { iceServers: [] };
  return options;
};
const peerIdFor = (code) => `skyfall-${code.toLowerCase()}`;
const net = {
  role: 'host', // 'host' (also when alone/offline) or 'client'
  peer: null, conns: new Map(), hostConn: null, myId: '', status: 'off', retries: 0,
  lobby: null, joinCode: '', joinTimer: 0,
  round: 0, sequence: 0, received: 0, skipped: 0,
  online: false, remote: new Map(), fx: [], sendClock: 0,
  heard: new Map(), lastHeard: 0, hitsSent: 0, hitsApplied: 0, beats: 0,
};
let PeerClass = null;
async function loadPeer() {
  if (!PeerClass) ({ Peer: PeerClass } = await import('peerjs'));
  return PeerClass;
}
const isClient = () => net.role === 'client' && net.online;
const isOnlineHost = () => net.role === 'host' && net.online;
const r2 = (v) => Math.round(v * 100) / 100;

export { MATE_NAMES, saveName, cleanName, squad, makeCode, joinStatus, NET_VERSION, netSupported, peerOptions, peerIdFor, net, loadPeer, isClient, isOnlineHost, r2 };
