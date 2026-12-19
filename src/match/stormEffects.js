import { TAU } from '../core/math.js';
import { storm, stormTexture, stormWall, nextZoneRing, outsideStorm } from './storm.js';
import { player } from './player.js';
import { match } from './session.js';
import { ui, setText } from '../ui/dom.js';
import { damagePlayer } from '../combat/damage.js';

function updateStormEffects(dt) {
  stormWall.scale.set(storm.radius, 1, storm.radius);
  stormWall.position.x = storm.center.x;
  stormWall.position.z = storm.center.y;
  stormTexture.repeat.x = Math.max(1, (TAU * storm.radius) / 90);
  stormTexture.offset.x += dt * 0.012;
  const showRing = false; // like Fortnite, the next safe zone is shown on the map only
  nextZoneRing.visible = showRing;
  if (showRing) {
    nextZoneRing.scale.set(storm.nextRadius, 1, storm.nextRadius);
    nextZoneRing.position.x = storm.nextCenter.x;
    nextZoneRing.position.z = storm.nextCenter.y;
  }
  const exposed = player.alive && (match.state === 'ground' || match.state === 'gliding') && outsideStorm(player.pos.x, player.pos.z);
  ui['storm-overlay'].classList.toggle('active', exposed);
  ui['storm-warning'].classList.toggle('hidden', !exposed);
  if (exposed) {
    setText(ui['storm-warning'], `YOU ARE IN THE STORM · −${storm.damage} HP / SEC`);
    player.stormTick += dt;
    if (player.stormTick >= 1) { player.stormTick -= 1; damagePlayer(storm.damage, 'the storm'); }
  } else player.stormTick = 0;
}

export { updateStormEffects };
