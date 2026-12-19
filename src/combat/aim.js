import * as THREE from 'three';
import { playerMesh } from '../match/actors.js';

const screenCenter = new THREE.Vector2(0, 0);

const eyeHeight = () => 2.6 - playerMesh.userData.anim.crouch * 0.95;

export { screenCenter, eyeHeight };
