import './debugConsole.css';
import { controls, defaults, preset, applyValues } from '../debug/tuning.js';
import { match } from '../match/session.js';
import { player } from '../match/player.js';
import { net } from '../network/session.js';
import { syncHud } from './hud.js';
import { $ } from './query.js';

export function initDebugConsole() {
  const panel = $('#debug-panel');
  const fields = $('#debug-fields');
  const changes = new Map();
  const sliders = [];
  let unlocked = false;
  let lobby = false;

  function refresh(slider, output, control) {
    const v = slider.valueAsNumber;
    output.textContent = control.step === 1 ? String(v) : v.toFixed(2) + '×';
    slider.style.setProperty('--fill', (v - control.min) / (control.max - control.min) * 100 + '%');
  }

  function display(values) {
    for (const { slider, output, control } of sliders) {
      slider.value = values[control.key];
      refresh(slider, output, control);
    }
  }

  for (const control of controls) {
    const row = document.createElement('div');
    row.className = 'opt';
    const label = document.createElement('label');
    label.textContent = control.label;
    const slider = document.createElement('input');
    const output = document.createElement('output');
    slider.type = 'range';
    slider.autofocus = sliders.length === 0;
    slider.id = 'debug-' + control.key;
    slider.min = control.min;
    slider.max = control.max;
    slider.step = control.step;
    output.htmlFor.add(slider.id);
    label.htmlFor = slider.id;
    row.append(label, slider, output);
    fields.append(row);
    sliders.push({ slider, output, control });
    slider.addEventListener('input', () => {
      changes.set(control.key, slider.valueAsNumber);
      refresh(slider, output, control);
    });
  }

  const editable = () => !net.online && player.alive && ['bus', 'gliding', 'ground'].includes(match.state);
  function openPanel() {
    lobby = match.state === 'menu';
    if (!unlocked || (!lobby && !editable())) return;
    changes.clear();
    display(lobby ? preset : player);
    $('#debug-scope').textContent = lobby ? 'LOCAL GAMES · STARTING VALUES' : 'THIS MATCH · GAME IS RUNNING';
    panel.showModal();
  }

  for (const entry of document.querySelectorAll('.debug-entry')) {
    const field = entry.querySelector('input');
    const unlock = () => {
      if (field.value.trim().toLowerCase() !== 'firr') return;
      unlocked = true;
      for (const input of document.querySelectorAll('.debug-entry input')) {
        input.value = '';
        input.hidden = true;
      }
      for (const button of document.querySelectorAll('.debug-entry button')) button.hidden = false;
      entry.querySelector('button').focus();
      openPanel();
    };
    field.addEventListener('input', unlock);
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); unlock(); }
      if (event.key === 'Escape') field.blur();
    });
    entry.querySelector('button').addEventListener('click', openPanel);
  }
  panel.addEventListener('keydown', event => event.stopPropagation());
  $('#debug-close').addEventListener('click', () => panel.close());
  $('#debug-reset').addEventListener('click', () => {
    for (const c of controls) changes.set(c.key, c.initial);
    display(defaults);
  });
  $('#debug-apply').addEventListener('click', () => {
    if (lobby && match.state === 'menu') {
      applyValues(preset, Object.fromEntries(changes), false);
    } else if (!lobby && editable()) {
      // Only commit edited values. The player can take damage while this is open.
      applyValues(player, Object.fromEntries(changes), net.online);
      syncHud();
    }
    panel.close();
  });
}
