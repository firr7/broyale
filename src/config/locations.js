/* =====================================================================
   Terrain (villages sit on flattened pads so floors are level)
   ===================================================================== */
// Shared building/landmark families. Colours live in districts.js.
const THEMES = {
  pines: { icon: '▲' }, farm: { icon: '✣' }, quarry: { icon: '◆' }, harbor: { icon: '⚓' },
  castle: { icon: '♛' }, industrial: { icon: '▦' }, springs: { icon: '✧' }, city: { icon: '▣' },
};
const locations = [
  { name: 'HIGHCASTLE', x: -15, z: -25, color: '#e6c86a', theme: 'castle', layout: 'castle', padInner: 62, squarePad: true },
  { name: 'PINEWATCH', x: -275, z: -135, color: '#a9d578', theme: 'pines', layout: 'lodge' },
  { name: 'CRYSTAL SPRINGS', x: -350, z: -375, color: '#b6a6ff', theme: 'springs', layout: 'resort', padInner: 52 },
  { name: 'SUNMEADOW', x: -100, z: -345, color: '#f0d47a', theme: 'farm', layout: 'farmstead' },
  { name: 'BOULDER BLUFFS', x: 150, z: -315, color: '#c9b9a0', theme: 'quarry', layout: 'camp' },
  { name: 'OLD FOUNDRY', x: 370, z: -195, color: '#d98a6a', theme: 'industrial', layout: 'works', padInner: 52 },
  { name: 'LOWTIDE', x: 420, z: 220, color: '#83cbd2', theme: 'harbor', layout: 'street', padInner: 56 },
  { name: 'SKYLINE', x: 260, z: 30, color: '#9fc3e8', theme: 'city', layout: 'city', padInner: 66 },
  { name: 'COVE POINT', x: 175, z: 265, color: '#7fb8e0', theme: 'harbor', layout: 'ring' },
  { name: 'RUSTY YARD', x: -30, z: 410, color: '#e0915a', theme: 'industrial', layout: 'yard', padInner: 50 },
  { name: 'THE QUARRY', x: -180, z: 210, color: '#d4a47b', theme: 'quarry', layout: 'pit' },
  { name: 'TIMBER TRAIL', x: -400, z: 80, color: '#8fc56a', theme: 'pines', layout: 'trail' },
  // the Versus arena (a small island of its own)
  { name: 'WILLOW FARM', x: 2530, z: 260, color: '#f0d47a', theme: 'farm', layout: 'farmstead', island: 'arena' },
  { name: 'IRONWORKS', x: 2665, z: 245, color: '#d98a6a', theme: 'industrial', layout: 'works', island: 'arena' },
  { name: 'GLOW POOL', x: 2610, z: 375, color: '#b6a6ff', theme: 'springs', layout: 'resort', island: 'arena', small: true },
];
for (const place of locations) place.island ||= 'main';

export { THEMES, locations };
