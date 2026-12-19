import * as THREE from 'three';
import { MATCH_PLAYERS, VERSUS_MAX, SQUAD_MAX } from '../config/modes.js';

/* ---- match state ---- */
// lobbyMode is the menu selection, mode is fixed for the duration of a round.
const match = {
  state: 'menu', lobbyMode: 'solo', mode: 'solo',
  time: 0, busTime: 0, confirmedBusTime: 0, busLength: 66, busAltitude: 320,
  toastTimer: 0, hitMarkerTimer: 0, aliveCount: MATCH_PLAYERS, resultSet: false,
};

const busRoute = { start: new THREE.Vector3(), end: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), dropIn: 0, dropOut: match.busLength, done: false };

const isParty = (m = match.lobbyMode) => m === 'squad' || m === 'versus';

const partyMax = () => (match.lobbyMode === 'versus' ? VERSUS_MAX : SQUAD_MAX);

const markers = [];
// how far you can look down / up (radians): on foot almost straight down at your feet, and well up at the sky
const pitchMin = () => (match.state === 'ground' ? -1.3 : -1.2);
const pitchMax = () => (match.state === 'ground' ? 1.15 : 0.9);

export { match, busRoute, isParty, partyMax, markers, pitchMin, pitchMax };
