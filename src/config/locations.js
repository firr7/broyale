/* =====================================================================
   Terrain (villages sit on flattened pads so floors are level)
   ===================================================================== */
const THEMES = {
  pines: { walls: ['#7a5a3e', '#8b6a48', '#6e5039'], roofs: ['#3f5a44', '#4a3a2e', '#556b4a'], plaza: '#7d6a4c', icon: '▲' },
  farm: { walls: ['#b8463a', '#d3c4a3', '#c9b28a'], roofs: ['#6e3b2c', '#8a5a3c', '#5b4636'], plaza: '#b39a5a', icon: '✣' },
  quarry: { walls: ['#9a968c', '#8b8a7f', '#a8a397'], roofs: ['#55524c', '#6b5f52', '#4d4a45'], plaza: '#8c887e', icon: '◆' },
  harbor: { walls: ['#6f9fb3', '#e4e0d4', '#8fb5c4'], roofs: ['#3e5f78', '#b0503c', '#2f4a5f'], plaza: '#cbb98a', icon: '⚓' },
  castle: { walls: ['#a49d8c', '#b7ae98', '#9c9482'], roofs: ['#4f5f6d', '#5d4a6e', '#3f4d5a'], plaza: '#8a8578', icon: '♛' },
  industrial: { walls: ['#7d8184', '#8a7a66', '#6f7d74'], roofs: ['#9a5a34', '#5f6366', '#7a4a2c'], plaza: '#7d7465', icon: '▦' },
  springs: { walls: ['#e6e2d8', '#d4dde0', '#ece6f0'], roofs: ['#4a7fa3', '#5a6fa8', '#6d5aa8'], plaza: '#9fb5a2', icon: '✧' },
  city: { walls: ['#c9c2b5', '#9fb0bd', '#d8cbb0', '#b57f6a', '#8e9aa6', '#e0d6c2', '#a9b7a0'], roofs: ['#4d5560', '#5f6670', '#3f4a52', '#6b5a4c'], plaza: '#9a958c', icon: '▣' },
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
