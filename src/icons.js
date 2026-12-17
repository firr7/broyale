/*
 * Item icons for the hotbar and the inventory: small cartoon drawings with a thick dark outline (the slot's
 * colour shows the rarity, so the drawings keep the items' own colours: gun metal, wood, shield blue, med red).
 * Everything is drawn on a 64×64 grid.
 */
const O = '#14171c'; // outline
const W = 'stroke="#14171c" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"';
const w = 'stroke="#14171c" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';

// guns are drawn level (muzzle to the right) and then tilted up like in a loot card
const tilt = (inner, angle = -24, x = 32, y = 33, scale = 1) =>
  `<g transform="rotate(${angle} ${x} ${y}) translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})">${inner}</g>`;

const pistol = tilt(`
  <path d="M19 31 L31 31 L28.5 50 Q28 52 26 52 L16 52 Q14 52 14.4 50 Z" fill="#2c3036" ${W}/>
  <path d="M16.5 35 L27.5 35 M16 39.5 L27 39.5 M15.5 44 L26.5 44" stroke="#4a5058" stroke-width="1.3"/>
  <path d="M14 26 L52 26 L52 33 L36 33 Q35 41 29 41 L29 33 L14 33 Z" fill="#393e45" ${W}/>
  <path d="M30 33 Q30 39 34 39" fill="none" stroke="#14171c" stroke-width="2"/>
  <rect x="12" y="15" width="44" height="12" rx="2.5" fill="#9aa2ab" ${W}/>
  <rect x="15" y="17" width="38" height="3.2" rx="1.4" fill="#d9dee3"/>
  <path d="M16 21.5 V25 M19 21.5 V25 M22 21.5 V25" stroke="#5f666e" stroke-width="1.3"/>
  <rect x="53" y="17.5" width="4.5" height="5" rx="1" fill="${O}"/>
  <rect x="49" y="12.5" width="3" height="3.5" fill="#2c3036" ${w}/>
`, -22, 34, 33, 1.08);

const rifle = tilt(`
  <path d="M4 26 L16 24 L16 35 L6 39 Q3 40 3 37 Z" fill="#2c3036" ${W}/>
  <path d="M5 28.5 L14 27" stroke="#4d535b" stroke-width="1.3"/>
  <rect x="15" y="27.5" width="6" height="4" fill="#393e45" ${w}/>
  <path d="M21 23 L41 23 L41 33 L21 33 Z" fill="#454b53" ${W}/>
  <path d="M27 33 L33 33 L31 44 L26 44 Z" fill="#2c3036" ${W}/>
  <path d="M35 33 L41 33 L43 47 Q43.5 49 41.5 49 L38 49 Z" fill="#2c3036" ${W}/>
  <path d="M38 37 L41.5 37 M38.6 41 L42 41" stroke="#4d535b" stroke-width="1.2"/>
  <path d="M24 23 L24 17.5 L36 17.5 L36 23" fill="none" ${W}/>
  <path d="M33 17.5 L33 14 L36 14 L36 17.5" fill="#2c3036" ${w}/>
  <rect x="41" y="22.5" width="15" height="10" rx="1.5" fill="#33383f" ${W}/>
  <path d="M43.5 25 H54 M43.5 28 H54 M43.5 30.5 H54" stroke="#565d66" stroke-width="1.2"/>
  <rect x="56" y="25.3" width="6" height="3.6" fill="#2c3036" ${w}/>
  <path d="M52 22.5 L52 17.5 L55 17.5 L55 22.5" fill="#2c3036" ${w}/>
  <rect x="22.5" y="24.6" width="17" height="2.4" rx="1" fill="#6c737c"/>
`, -26, 33, 32, 1.12);

const burst = tilt(`
  <path d="M5 25 L24 25 L24 37 L8 40 Q5 40.5 5 37.5 Z" fill="#33383f" ${W}/>
  <path d="M7 30 L20 30" stroke="#4d535b" stroke-width="1.3"/>
  <path d="M11 37 L18 37 L16 48 L10 48 Z" fill="#2c3036" ${W}/>
  <path d="M24 26 L46 26 L46 35 L24 35 Z" fill="#454b53" ${W}/>
  <path d="M29 35 L36 35 Q37 42 33 46 L28 46 Q31 41 29 35" fill="#2c3036" ${W}/>
  <path d="M15 25 Q16 17.5 24 17.5 L44 17.5 L44 26 L40.5 26 L40.5 21.5 L24 21.5 Q20 21.5 19.5 25 Z" fill="#3c4148" ${W}/>
  <rect x="46" y="27" width="11" height="6.5" rx="1.4" fill="#33383f" ${W}/>
  <rect x="57" y="28.6" width="5" height="3.4" fill="#2c3036" ${w}/>
  <rect x="25.5" y="27.6" width="18" height="2.3" rx="1" fill="#6c737c"/>
  <path d="M38 40 L52 37 M40 45 L54 42 M42 50 L56 47" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
`, -24, 32, 32, 1.1);

const shotgun = tilt(`
  <path d="M3 28 L18 25 L19 35 L6 40 Q2.5 41 2.5 37.5 Z" fill="#8a5a32" ${W}/>
  <path d="M5 31 L16 28.5" stroke="#b47c48" stroke-width="1.6"/>
  <path d="M17 26 L32 26 L32 34 L21 34 Q19 34 18.5 33 Z" fill="#3a3f46" ${W}/>
  <path d="M24 34 Q24 39 29 39" fill="none" stroke="#14171c" stroke-width="2"/>
  <rect x="31" y="23.5" width="30" height="6" rx="2" fill="#4a5058" ${W}/>
  <rect x="31" y="29.5" width="27" height="5" rx="1.8" fill="#33383f" ${W}/>
  <rect x="36" y="27.5" width="14" height="9.5" rx="2.8" fill="#9c6a3c" ${W}/>
  <path d="M40 29.5 V34.5 M43 29.5 V34.5 M46 29.5 V34.5" stroke="#6e4524" stroke-width="1.3"/>
  <rect x="33" y="25.6" width="26" height="1.7" rx="0.8" fill="#7d858e"/>
`, -26, 32, 32, 1.08);

const pickaxe = `
  <g transform="rotate(-38 32 32)">
    <rect x="29" y="16" width="6.5" height="44" rx="2.4" fill="#8a5a32" ${W}/>
    <path d="M31 20 V56" stroke="#b47c48" stroke-width="1.6"/>
    <rect x="28.5" y="44" width="7.5" height="9" rx="1.5" fill="#3a3f46" ${w}/>
    <path d="M6 20 Q32 2 58 20 Q52 18 40 17 L40 23 L24 23 L24 17 Q12 18 6 20 Z" fill="#a9b1ba" ${W}/>
    <path d="M14 16.5 Q32 7 50 16.5" fill="none" stroke="#e2e6ea" stroke-width="2"/>
    <rect x="26.5" y="14" width="11" height="10" rx="2" fill="#5a6169" ${W}/>
  </g>`;

const smallShield = `
  <g transform="rotate(22 32 34)">
    <rect x="26" y="6" width="12" height="9" rx="2" fill="#b98a5a" ${W}/>
    <path d="M27.5 9 H36.5" stroke="#8a6038" stroke-width="1.3"/>
    <path d="M25 15 H39 V22 Q48 26 48 36 V52 Q48 58 42 58 H22 Q16 58 16 52 V36 Q16 26 25 22 Z" fill="#cfe9ff" ${W}/>
    <path d="M18.5 33 Q32 29 45.5 33 V52 Q45.5 55.5 42 55.5 H22 Q18.5 55.5 18.5 52 Z" fill="#2f8fff"/>
    <path d="M18.5 33 Q32 29 45.5 33" fill="none" stroke="#9fd3ff" stroke-width="1.6"/>
    <path d="M32 37 L40 39.5 Q40 48 32 52 Q24 48 24 39.5 Z" fill="#9fd8ff" ${w}/>
    <path d="M32 40 L37 41.6 Q37 46.5 32 49 Z" fill="#e8f6ff"/>
    <path d="M21 26 Q19 30 19.5 40" fill="none" stroke="#ffffff" stroke-width="2.2" opacity=".8"/>
  </g>`;

const shieldPotion = `
  <rect x="16" y="8" width="32" height="9" rx="2.5" fill="#9ca4ad" ${W}/>
  <path d="M18 11 H46" stroke="#d6dbe0" stroke-width="1.6"/>
  <path d="M15 17 H49 Q53 17 53 22 V49 Q53 57 45 57 H19 Q11 57 11 49 V22 Q11 17 15 17 Z" fill="#2a78e6" ${W}/>
  <path d="M14 22 H50" stroke="#14171c" stroke-width="2"/>
  <path d="M15 45 H49 V49 Q49 53.5 44.5 53.5 H19.5 Q15 53.5 15 49 Z" fill="#7f8891" ${w}/>
  <path d="M15.5 25 Q15 34 16 42" fill="none" stroke="#9fd3ff" stroke-width="2.6"/>
  <path d="M32 26 L42 29.5 Q42 40 32 45 Q22 40 22 29.5 Z" fill="#9fd8ff" ${W}/>
  <path d="M32 30 L38.5 32.2 Q38.5 38.5 32 42 Z" fill="#e8f6ff"/>`;

const bandages = `
  <g transform="rotate(-12 32 34)">
    <ellipse cx="19" cy="42" rx="10" ry="11" fill="#e4e1d8" ${W}/>
    <ellipse cx="19" cy="42" rx="4.5" ry="5" fill="#bdb8ab" ${w}/>
    <path d="M27 36 L52 30 L56 34 L31 40" fill="#efece4" ${W}/>
    <path d="M24 18 H50 Q56 18 56 24 V44 Q56 50 50 50 H24 Z" fill="#f2efe7" ${W}/>
    <ellipse cx="24" cy="34" rx="7" ry="16" fill="#e4e1d8" ${W}/>
    <ellipse cx="24" cy="34" rx="3" ry="7" fill="#bdb8ab" ${w}/>
    <rect x="33" y="18" width="13" height="32" fill="#e23a3a" ${w}/>
    <path d="M37.3 28 H41.7 V31.8 H45 V36.2 H41.7 V40 H37.3 V36.2 H34 V31.8 H37.3 Z" fill="#ffffff"/>
    <path d="M30 22 H52" stroke="#ffffff" stroke-width="2" opacity=".7"/>
  </g>`;

const medkit = `
  <path d="M24 17 Q24 11 29 11 H35 Q40 11 40 17 V19 H36.5 V14.5 H27.5 V19 H24 Z" fill="#7f8891" ${W}/>
  <rect x="7" y="18" width="50" height="38" rx="6" fill="#eef0f2" ${W}/>
  <path d="M7 24 Q7 18 13 18 H51 Q57 18 57 24 V35 H7 Z" fill="#e23a3a" ${W}/>
  <path d="M28.8 20.5 H35.2 V24.3 H39 V29.2 H35.2 V33 H28.8 V29.2 H25 V24.3 H28.8 Z" fill="#ffffff" ${w}/>
  <rect x="27" y="35" width="10" height="7.5" rx="1.6" fill="#7f8891" ${w}/>
  <path d="M11 22 H23" stroke="#ff8d8d" stroke-width="2"/>
  <path d="M10.5 51 H53.5" stroke="#c4c9ce" stroke-width="2"/>`;

const svg = (body) => `<svg class="item-icon" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;

export const ITEM_ICONS = {
  pickaxe: svg(pickaxe),
  pistol: svg(pistol),
  rifle: svg(rifle),
  burst: svg(burst),
  shotgun: svg(shotgun),
  minishield: svg(smallShield),
  shieldpot: svg(shieldPotion),
  bandage: svg(bandages),
  medkit: svg(medkit),
};
