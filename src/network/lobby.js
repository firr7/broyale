import { PICKAXE_PIECE_DAMAGE } from '../config/building.js';
import { locations } from '../config/locations.js';
import { $ } from '../ui/query.js';
import { builds, allocateBuildId, validSpec, createBuild, editBuild } from '../building/structures.js';
import { layoutId } from '../world/layoutId.js';
import { handleLootRequest, receiveLoot } from './loot.js';
import { MATCH_PLAYERS, SQUAD_MAX } from '../config/modes.js';
import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match, isParty, partyMax } from '../match/session.js';
import { showToast, syncHud } from '../ui/hud.js';
import { startMatch } from '../match/lifecycle.js';
import { finishMatch } from '../match/result.js';
import { pieceById, applyPieceDamage, setPieceHealth, gainMaterials } from '../building/actions.js';
import { editAllowed, receiveBuild, rejectBuild } from '../building/controls.js';
import { damagePlayer, damageBot } from '../combat/damage.js';
import { squadColors } from '../ui/dom.js';
import { MATE_NAMES, saveName, cleanName, squad, makeCode, joinStatus, NET_VERSION, netSupported, peerOptions, peerIdFor, net, loadPeer, r2 } from './session.js';
import { broadcast, sendTo } from './transport.js';
import { setStageMembers } from '../graphics/lobbyStage.js';
import { receivePlayerState, applySnapshot } from './sync.js';
import { creditElimination } from './results.js';

/* =====================================================================
   Squad lobby + online squads (WebRTC via PeerJS)
   The squad leader's browser hosts: it simulates bots, storm, chests and damage
   and streams a compact snapshot to friends; each friend simulates their own
   character and streams it back. The squad code is the leader's peer address.
   ===================================================================== */

function setNetStatus(kind) {
  net.status = kind;
  const el = $('#net-status');
  const text = {
    connecting: 'CONNECTING TO THE ONLINE LOBBY…',
    online: 'ONLINE · FRIENDS CAN JOIN WITH YOUR CODE',
    offline: 'ONLINE LOBBY UNAVAILABLE · AI PLAYERS ONLY',
    unsupported: 'THIS BROWSER CAN\'T PLAY ONLINE · AI PLAYERS ONLY',
    joined: 'CONNECTED TO THE SQUAD LEADER',
  }[kind] || '';
  el.textContent = text;
  el.className = `net-status ${kind}`;
}

let attempt = null; // the JOIN in progress: a newer one, or leaving, makes it void
function leaveNetwork() {
  attempt = null;
  clearTimeout(net.joinTimer);
  for (const conn of net.conns.values()) { try { conn.close(); } catch { /* ignore */ } }
  net.conns.clear();
  net.heard.clear();
  if (net.hostConn) { try { net.hostConn.close(); } catch { /* ignore */ } }
  net.hostConn = null;
  if (net.peer) { try { net.peer.destroy(); } catch { /* ignore */ } }
  net.peer = null;
  net.lobby = null;
  net.role = 'host';
  net.myId = '';
  squad.members = squad.members.filter((member) => !member.friend);
}

/* ---------- hosting ---------- */
async function ensureHosting() {
  if (!isParty() || net.role === 'client' || net.peer) return;
  if (!netSupported) { setNetStatus('unsupported'); return; }
  setNetStatus('connecting');
  let Peer;
  try { Peer = await loadPeer(); } catch { setNetStatus('offline'); return; }
  if (net.peer || net.role === 'client' || !isParty()) return;
  const peer = new Peer(peerIdFor(squad.code), peerOptions());
  net.peer = peer;
  peer.on('open', (id) => { net.myId = id; net.retries = 0; setNetStatus('online'); });
  peer.on('connection', acceptConnection);
  peer.on('disconnected', () => { if (!peer.destroyed && net.peer === peer) setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('error', (err) => {
    if (net.peer !== peer) return;
    if (err.type === 'unavailable-id' && net.retries++ < 4) {
      peer.destroy();
      net.peer = null;
      squad.code = makeCode();
      $('#group-code').textContent = squad.code;
      ensureHosting();
    } else if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id', 'browser-incompatible', 'ssl-unavailable'].includes(err.type)) {
      setNetStatus('offline');
    }
  });
}

function broadcastLobby() {
  broadcast({
    t: 'lobby',
    mode: match.lobbyMode,
    code: squad.code,
    members: squad.members.map((m) => ({ name: m.name, kind: m.you ? 'host' : m.bot ? 'bot' : 'friend', id: m.you ? net.myId : m.id || '' })),
  });
}

function acceptConnection(conn) {
  conn.on('data', (message) => hostReceive(conn, message));
  const dropped = () => { if (net.conns.get(conn.peer) === conn) hostDrop(conn.peer); };
  conn.on('close', dropped);
  conn.on('error', dropped);
}

function hostReceive(conn, msg) {
  if (!msg || typeof msg !== 'object') return;
  const id = conn.peer;
  if (msg.t === 'hello') {
    if (net.conns.has(id)) { if (net.conns.get(id) !== conn) conn.close(); return; }
    const reject = (reason) => { conn.send({ t: 'reject', reason }); setTimeout(() => conn.close(), 300); };
    if (msg.v !== NET_VERSION) return reject('version');
    if (msg.map !== layoutId()) return reject('map');
    if (match.state !== 'menu' && match.state !== 'result') return reject('in-match');
    if (squad.members.length >= partyMax()) {
      // make room by dropping an AI player, if there is one
      const ai = squad.members.findLastIndex((m) => m.bot);
      if (ai < 0) return reject('full');
      squad.members.splice(ai, 1);
    }
    net.heard.set(id, performance.now());
    net.conns.set(id, conn);
    const name = cleanName(msg.name) || 'FRIEND';
    squad.members.push({ friend: true, id, name });
    if (isParty()) joinStatus(`${name} joined your ${match.lobbyMode === 'versus' ? 'match' : 'squad'}.`, 'ok');
    renderLobby();
    broadcastLobby();
    return;
  }
  if (net.conns.get(id) !== conn) return;
  net.heard.set(id, performance.now());
  if (msg.t === 'ping') return;
  const remote = net.remote.get(id);
  if (msg.t !== 'name' && (!net.online || msg.round !== net.round || !remote || remote.left || match.resultSet)) return;
  const member = squad.members.find((m) => m.id === id);
  switch (msg.t) {
    case 'name':
      if (member) { member.name = cleanName(msg.name) || 'FRIEND'; renderLobby(); broadcastLobby(); }
      break;
    case 'p':
      receivePlayerState(msg.s, msg.fx, id, msg.seq);
      break;
    case 'hit': {
      if (!Number.isInteger(msg.b)) break;
      const bot = bots[msg.b];
      if (!bot || bot.status !== 'alive' || bot.mate || !Number.isFinite(msg.d) || msg.d <= 0 || msg.d > 200) break;
      net.hitsApplied++;
      const rec = net.remote.get(id);
      if (damageBot(bot, msg.d, false, rec ? rec.pos : null)) sendTo(id, { t: 'elim' });
      break;
    }
    case 'pvp': {
      // versus: a guest hit another human (maybe you)
      if (match.mode !== 'versus' || typeof msg.to !== 'string' || !Number.isFinite(msg.d) || msg.d <= 0 || msg.d > 200) break;
      if (msg.to === net.myId) { if (match.state === 'ground' || match.state === 'gliding') damagePlayer(msg.d, 'player', id); }
      else if (net.remote.get(msg.to)?.alive) sendTo(msg.to, { t: 'dmg', a: msg.d, src: 'player', by: id });
      break;
    }
    case 'died':
      if (match.mode === 'versus') creditElimination(msg.by, id);
      break;
    case 'pk': {
      // a guest hit a piece of the map or a build
      if (!Number.isInteger(msg.i) || !Number.isFinite(msg.d) || msg.d <= 0 || match.state === 'menu') break;
      const p = pieceById(msg.i);
      if (!p || p.broken) break;
      const before = p.hp;
      applyPieceDamage(p, Math.min(msg.d, 300));
      if (msg.harvest && !p.build && msg.d === PICKAXE_PIECE_DAMAGE) {
        sendTo(id, { t: 'harvest', dealt: before - p.hp });
      }
      broadcast({ t: 'ph', i: p.id, hp: r2(p.hp) });
      break;
    }
    case 'be': {
      // a guest edits a build (in Versus only their own)
      const b = builds.get(msg.i);
      if (!b || match.state === 'menu' || !editAllowed(b, id)) break;
      if (editBuild(b, msg.m)) broadcast({ t: 'be', i: b.id, m: msg.m });
      break;
    }
    case 'bd': {
      // a guest puts up a build: the host gives it its id (or says no, and they get their materials back)
      const spec = { k: msg.k, x: msg.x, z: msg.z, y: msg.y, d: msg.d };
      if (!validSpec(spec) || match.state === 'menu' || match.state === 'result') { sendTo(id, { t: 'bx', q: msg.q }); break; }
      const b = createBuild(spec, allocateBuildId(), id);
      if (b) broadcast({ t: 'bo', id: b.id, ...spec, q: msg.q, by: id });
      else sendTo(id, { t: 'bx', q: msg.q });
      break;
    }
    case 'chest':
    case 'take':
    case 'discard':
      handleLootRequest(remote, msg);
      break;
    case 'quit': {
      const rec = net.remote.get(id);
      if (rec) { rec.alive = false; rec.left = true; rec.status = 'away'; }
      break;
    }
    default: break;
  }
}

function hostDrop(id) {
  if (!net.conns.has(id)) return;
  net.conns.delete(id);
  net.heard.delete(id);
  const member = squad.members.find((m) => m.id === id);
  squad.members = squad.members.filter((m) => m.id !== id);
  const rec = net.remote.get(id);
  if (rec) { rec.alive = false; rec.left = true; rec.status = 'away'; }
  if (member && match.state !== 'menu') showToast(`${member.name} LEFT THE MATCH`);
  else if (member) joinStatus(`${member.name} left the squad.`);
  renderLobby();
  broadcastLobby();
}

/* ---------- joining ---------- */
function normalizeCode(raw) {
  let code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.startsWith('VR')) code = code.slice(2);
  return code ? `VR-${code.slice(0, 4)}` : '';
}

function failJoin(text) {
  leaveNetwork();
  joinStatus(text, 'warn');
  renderLobby();
  ensureHosting();
}

async function joinSquad() {
  const code = normalizeCode($('#join-code').value);
  if (!/^VR-[A-Z0-9]{4}$/.test(code)) { joinStatus('Codes look like VR-7K2Q: VR- and 4 letters or numbers.', 'warn'); return; }
  if (code === squad.code) { joinStatus("That's your own squad code — share it instead.", 'warn'); return; }
  if (!netSupported) { joinStatus("This browser can't connect to other players (WebRTC is unavailable).", 'warn'); return; }
  joinStatus(`Looking for squad ${code}…`);
  leaveNetwork();
  const mine = attempt = {};
  net.role = 'client';
  net.joinCode = code;
  renderLobby();
  let Peer;
  try { Peer = await loadPeer(); } catch { if (mine === attempt) failJoin("Couldn't load the online module. Check your connection and try again."); return; }
  if (mine !== attempt) return; // (on a slow connection: left, or joined again, in the meantime)
  const peer = new Peer(undefined, peerOptions());
  net.peer = peer;
  peer.on('open', (id) => {
    net.myId = id;
    const conn = peer.connect(peerIdFor(code), { reliable: true, serialization: 'json' });
    net.hostConn = conn;
    conn.on('open', () => conn.send({ t: 'hello', v: NET_VERSION, map: layoutId(), name: squad.members[0].name }));
    // only the current connection counts: messages still in flight after you were kicked or left are dropped
    const current = () => net.hostConn === conn && net.role === 'client';
    conn.on('data', (msg) => { if (current()) clientReceive(msg); });
    conn.on('close', () => { if (current()) clientLost(); });
    conn.on('error', () => { if (current()) clientLost(); });
  });
  peer.on('error', (err) => {
    if (net.peer !== peer) return;
    if (err.type === 'peer-unavailable') failJoin(`No squad with code ${code} is online right now. Check the code, and make sure your friend has the Squad tab open.`);
    else if (!net.lobby) failJoin("Couldn't reach the online lobby. Check your connection and try again.");
  });
  net.joinTimer = setTimeout(() => {
    if (net.role === 'client' && !net.lobby) failJoin(`Squad ${code} didn't answer. Try again in a moment.`);
  }, 15000);
}

const LOBBY_MESSAGES = new Set(['reject', 'kick', 'lobby', 'start', 'ping']);
function clientReceive(msg) {
  if (!msg || typeof msg !== 'object') return;
  net.lastHeard = performance.now();
  if (!LOBBY_MESSAGES.has(msg.t) && (!net.online || msg.round !== net.round || match.resultSet)) return;
  switch (msg.t) {
    case 'reject':
      failJoin({ map: 'Your maps differ. Both players should reload the game before joining.', full: 'That lobby is full.', 'in-match': 'That squad is in a match right now. Try again when it ends.', version: 'Your friend is running a different version of the game. Both of you should reload the page.' }[msg.reason] || "Couldn't join that squad.");
      break;
    case 'kick':
      failJoin('The squad leader removed you from the squad.');
      break;
    case 'lobby':
      clearTimeout(net.joinTimer);
      net.lobby = msg.members;
      net.joinCode = msg.code;
      if (msg.mode === 'squad' || msg.mode === 'versus') { match.lobbyMode = msg.mode; showModeCards(); }
      setNetStatus('joined');
      joinStatus(match.lobbyMode === 'versus' ? `You're in ${msg.code}'s Versus lobby. The leader starts the match.` : `You're in squad ${msg.code}. The leader deploys the squad.`, 'ok');
      renderLobby();
      break;
    case 'start':
      if (Number.isSafeInteger(msg.round) && msg.round > 0 && (!net.online || msg.round > net.round)) startMatch(msg);
      break;
    case 's':
      if (Array.isArray(msg.st) && typeof msg.b === 'string' && Array.isArray(msg.p) && Array.isArray(msg.fx)) applySnapshot(msg);
      break;
    case 'dmg':
      if (!Number.isFinite(msg.a) || msg.a <= 0 || msg.a > 300) break;
      if (match.state === 'ground' || match.state === 'gliding') damagePlayer(msg.a, msg.src || 'bot', msg.by || '', typeof msg.n === 'string' ? msg.n.slice(0, 14) : '', Number.isFinite(msg.x) && Number.isFinite(msg.z) ? msg : null);
      break;
    case 'feed':
      if (typeof msg.text === 'string' && !msg.text.endsWith(` ${squad.members[0].name}`)) showToast(msg.text.slice(0, 60));
      break;
    case 'elim':
      player.eliminations++;
      showToast('ELIMINATION CONFIRMED');
      syncHud();
      break;
    case 'loot':
    case 'land':
    case 'retry':
    case 'taken':
    case 'chestWait':
    case 'chestOpen':
      receiveLoot(msg);
      break;
    case 'harvest':
      if (Number.isFinite(msg.dealt) && msg.dealt > 0 && msg.dealt <= PICKAXE_PIECE_DAMAGE) {
        gainMaterials(msg.dealt);
        syncHud();
      }
      break;
    case 'ph':
      // a piece's health, as the host has it (0: it broke)
      if (Number.isInteger(msg.i) && Number.isFinite(msg.hp)) setPieceHealth(pieceById(msg.i), msg.hp);
      break;
    case 'bo':
      receiveBuild(msg);
      break;
    case 'be': {
      const b = builds.get(msg.i);
      if (b) editBuild(b, msg.m);
      break;
    }
    case 'bx':
      rejectBuild(msg.q);
      break;
    case 'end':
      finishMatch(msg.won, msg.cause ?? player.deathCause ?? '', msg.place);
      break;
    default: break;
  }
}

function clientLost() {
  if (net.role !== 'client') return;
  const inMatch = match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate';
  if (inMatch) finishMatch(false, 'leader-left');
  net.online = false;
  failJoin(inMatch ? 'The squad leader left, so the match ended.' : 'Lost the connection to the squad.');
}

/* ---------- lobby UI ---------- */
function lobbyMembers() {
  if (net.role === 'client') {
    return (net.lobby || [{ name: squad.members[0].name, kind: 'friend', id: '' }]).map((m) => ({
      name: m.id === net.myId ? squad.members[0].name : m.name, you: m.id === net.myId, bot: m.kind === 'bot', friend: m.kind === 'friend', host: m.kind === 'host',
    }));
  }
  return squad.members;
}

function updatePlayLabel() {
  const button = $('#play-button');
  const waiting = isParty() && net.role === 'client';
  button.disabled = waiting;
  button.classList.toggle('waiting', waiting);
  $('#play-label').textContent = waiting ? 'WAITING FOR LEADER' : 'PLAY';
  button.dataset.sub = waiting ? '' : match.lobbyMode === 'squad' ? `SQUAD ${squad.members.length}/${SQUAD_MAX}`
    : match.lobbyMode === 'versus' ? `VERSUS · ${squad.members.length} PLAYER${squad.members.length > 1 ? 'S' : ''}` : 'SOLO';
}

/** The leader fills the next open seat with an AI teammate (Squad) or opponent (Versus). */
function addAiMember() {
  if (net.role === 'client' || !isParty() || squad.members.length >= partyMax()) return;
  const taken = new Set(squad.members.map((m) => m.name));
  const free = MATE_NAMES.filter((n) => !taken.has(n));
  squad.members.push({ name: free[Math.floor(Math.random() * free.length)] || `AI ${squad.members.length + 1}`, bot: true });
  renderLobby();
  broadcastLobby();
}

function renderLobby() {
  const list = $('#squad-slots');
  // the list is made again whenever someone joins or changes name: if you're typing yours, you go on typing
  const field = document.activeElement;
  const typing = field?.tagName === 'INPUT' && list.contains(field) ? [field.value, field.selectionStart, field.selectionEnd] : null;
  list.textContent = '';
  const members = lobbyMembers();
  const leader = net.role !== 'client';
  const versus = match.lobbyMode === 'versus';
  for (let i = 0; i < partyMax(); i++) {
    const member = members[i];
    if (versus && !member && i > members.length) break; // 8 seats: list the players plus one open seat
    const li = document.createElement('li');
    const index = document.createElement('span');
    index.className = 'slot-index';
    index.textContent = String(i + 1);
    li.append(index);
    if (!member) {
      li.className = 'squad-slot open';
      if (leader) {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'add-mate';
        add.innerHTML = versus ? '<span>+</span> ADD AI OPPONENT' : '<span>+</span> ADD AI TEAMMATE';
        add.addEventListener('click', addAiMember);
        li.append(add);
      } else {
        const open = document.createElement('small');
        open.className = 'open-hint';
        open.textContent = 'OPEN SLOT';
        li.append(open);
      }
      list.append(li);
      continue;
    }
    li.className = `squad-slot ${member.you ? 'you' : member.bot ? 'mate' : 'friend'}`;
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.style.setProperty('--c', squadColors[i]);
    avatar.textContent = (member.name || '?').slice(0, 2);
    const info = document.createElement('span');
    info.className = 'member';
    if (member.you) {
      const input = document.createElement('input');
      input.value = member.name;
      input.maxLength = 14;
      input.setAttribute('aria-label', 'Your player name');
      input.addEventListener('input', () => {
        const value = cleanName(input.value);
        if (value !== input.value) input.value = value;
        squad.members[0].name = value || 'PLAYER';
        avatar.textContent = squad.members[0].name.slice(0, 2);
        saveName(value);
        if (net.role === 'client' && net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'name', name: squad.members[0].name });
        else broadcastLobby();
      });
      info.append(input);
    } else {
      const name = document.createElement('span');
      name.className = 'member-name';
      name.textContent = member.name;
      info.append(name);
    }
    const role = document.createElement('small');
    const isLeader = member.host || (leader && member.you);
    role.textContent = `${isLeader ? '★ LEADER' : member.bot ? (versus ? 'AI OPPONENT' : 'AI TEAMMATE') : 'FRIEND · ONLINE'}${member.you ? ' · YOU' : ''}`;
    info.append(role);
    const ready = document.createElement('span');
    ready.className = 'ready';
    ready.textContent = 'READY';
    li.append(avatar, info, ready);
    if (leader && !member.you) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Remove ${member.name}`);
      remove.addEventListener('click', () => {
        if (member.friend) {
          const conn = net.conns.get(member.id);
          sendTo(member.id, { t: 'kick' });
          // off the list right away (so the new lobby isn't sent to them), closed once the kick has gone out
          net.conns.delete(member.id);
          net.heard.delete(member.id);
          setTimeout(() => { try { conn?.close(); } catch { /* already closed */ } }, 300);
        }
        squad.members = squad.members.filter((m) => m !== member);
        renderLobby();
        broadcastLobby();
      });
      li.append(remove);
    } else li.append(document.createElement('span'));
    list.append(li);
  }
  const again = typing && list.querySelector('input');
  if (again) {
    again.value = typing[0];
    again.focus({ preventScroll: true });
    again.setSelectionRange(typing[1], typing[2]);
  }
  $('#squad-count').textContent = `${members.length} / ${partyMax()}`;
  $('#lobby-kind').textContent = versus ? 'VERSUS' : 'SQUAD';
  $('#solo-mode small').textContent = `YOU VS ${MATCH_PLAYERS - 1}`;
  $('#lobby-info').innerHTML = versus ? `<b>${partyMax()}</b> PLAYERS MAX <i></i> <b>SKIRMISH</b> ISLE` : `<b>${MATCH_PLAYERS}</b> PLAYERS <i></i> <b>${locations.filter((place) => place.island === 'main').length}</b> LOCATIONS`;
  $('#menu-foot').textContent = versus ? 'EVERYONE FOR THEMSELVES · SKIRMISH ISLE' : 'BOTS FILL EMPTY SLOTS · VERDANT REACH';
  $('#squad-lobby').classList.toggle('versus', versus);
  $('#group-code').textContent = net.role === 'client' ? net.joinCode : squad.code;
  $('#copy-code').classList.toggle('hidden', net.role === 'client');
  $('.join-input').classList.toggle('hidden', net.role === 'client');
  $('#leave-squad').classList.toggle('hidden', net.role !== 'client');
  $('#join-label').textContent = net.role === 'client' ? (versus ? 'VERSUS LOBBY' : 'SQUAD') : versus ? 'JOIN A FRIEND\'S MATCH' : 'JOIN A FRIEND\'S SQUAD';
  $('#leave-squad').textContent = versus ? 'LEAVE LOBBY' : 'LEAVE SQUAD';
  updatePlayLabel();
  // the 3D line-up in the lobby follows the same list
  $('#menu').classList.toggle('party', isParty());
  setStageMembers(members, { party: isParty(), versus, leader, onAdd: addAiMember });
}

function showModeCards() {
  for (const m of ['solo', 'squad', 'versus']) $(`#${m}-mode`).classList.toggle('selected', match.lobbyMode === m);
  $('#squad-lobby').classList.toggle('hidden', !isParty());
}

function setMode(next) {
  if (next === match.lobbyMode) return;
  if (net.role === 'client' && net.lobby && next !== 'solo') {
    joinStatus('The leader picks the mode. Leave the lobby to pick your own.', 'warn');
    return;
  }
  if (next === 'solo' && net.role === 'client') leaveNetwork();
  if (next === 'squad' && squad.members.length > SQUAD_MAX) {
    // a squad holds 4: drop AI players first; too many friends means staying in Versus
    while (squad.members.length > SQUAD_MAX && squad.members.some((m) => m.bot)) squad.members.splice(squad.members.findLastIndex((m) => m.bot), 1);
    if (squad.members.length > SQUAD_MAX) { joinStatus(`A squad holds ${SQUAD_MAX} players — you have ${squad.members.length} in the lobby.`, 'warn'); renderLobby(); return; }
  }
  match.lobbyMode = next;
  showModeCards();
  if (isParty() && !squad.code) squad.code = makeCode();
  if (isParty()) ensureHosting();
  renderLobby();
  if (net.role === 'host') broadcastLobby();
}
$('#solo-mode').addEventListener('click', () => setMode('solo'));
$('#squad-mode').addEventListener('click', () => setMode('squad'));
$('#versus-mode').addEventListener('click', () => setMode('versus'));
$('#copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(squad.code);
    joinStatus(`Code ${squad.code} copied — send it to your friends.`, 'ok');
  } catch {
    joinStatus(`Copy isn't available here — your code is ${squad.code}.`, 'warn');
  }
});
$('#join-code').addEventListener('input', (event) => {
  const input = event.target;
  const raw = input.value.toUpperCase();
  input.value = raw.length <= 2 ? raw.replace(/[^A-Z0-9]/g, '') : normalizeCode(raw);
});
$('#join-button').addEventListener('click', joinSquad);
$('#join-code').addEventListener('keydown', (event) => { if (event.key === 'Enter') joinSquad(); });
/** A steady timer: a worker's clock keeps going in a background tab, where the page's own timers get slowed to once a minute. */
function steadyInterval(fn, ms) {
  let timer = null;
  const fallback = () => { if (!timer) timer = setInterval(fn, ms); };
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    let ticking = false;
    worker.onmessage = () => { ticking = true; if (!timer) fn(); };
    // a page that doesn't allow workers (some embedded previews) fails quietly: use a normal timer then
    worker.onerror = () => { worker.terminate(); fallback(); };
    setTimeout(() => { if (!ticking) { worker.terminate(); fallback(); } }, ms * 3);
  } catch { fallback(); }
}
// heartbeat: notice quickly when someone closes the page or loses their connection (a friend who only
// switched to another tab keeps answering)
steadyInterval(() => {
  net.beats++;
  const now = performance.now();
  if (net.role === 'host') {
    for (const [id, conn] of net.conns) {
      if (conn.open) conn.send({ t: 'ping' });
      if (now - (net.heard.get(id) ?? now) > 12000) { try { conn.close(); } catch { /* ignore */ } hostDrop(id); }
    }
  } else if (net.role === 'client' && net.lobby) {
    if (net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'ping' });
    if (now - net.lastHeard > 10000) clientLost();
  }
}, 1000);
window.addEventListener('pagehide', () => leaveNetwork());
$('#leave-squad').addEventListener('click', () => {
  leaveNetwork();
  joinStatus('You left the squad.');
  renderLobby();
  ensureHosting();
});
renderLobby();

export { lobbyMembers, renderLobby };
