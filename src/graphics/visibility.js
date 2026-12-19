import * as THREE from 'three';

/*
 * Three.js recomputes every object's matrices each frame, hidden or not. A character is ~100 objects, and with
 * 30 players most of them are hidden (far away, dead, weapons not in hand, gliders folded), so hidden subtrees
 * skip the update; it all catches up on the first frame they're shown again.
 */
const updateMatrixWorldBase = THREE.Object3D.prototype.updateMatrixWorld;
function updateWhenVisible(force) { if (this.visible) updateMatrixWorldBase.call(this, force); }
function skipWhenHidden(object) { object.updateMatrixWorld = updateWhenVisible; return object; }

export { skipWhenHidden };
