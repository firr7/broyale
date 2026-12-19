import { $ } from '../ui/query.js';
import { input } from './state.js';
import { toMenu } from '../match/menu.js';
import { net } from '../network/session.js';

$('#pause-exit').addEventListener('click', () => {
  // ask once: leaving can't be undone (and as the host it ends the match for your friends)
  if (performance.now() - input.exitArmed < 6000) { toMenu(); return; }
  input.exitArmed = performance.now();
  $('#pause-exit').textContent = 'CLICK AGAIN TO EXIT';
  $('#pause-exit').classList.add('armed');
  const note = $('#pause-exit-note');
  note.textContent = net.online && net.role === 'host' ? 'You are the leader: leaving ends the match for everyone.'
    : 'You will leave the match and go back to the lobby.';
  note.classList.remove('hidden');
});
