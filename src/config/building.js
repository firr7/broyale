/* =====================================================================
   Building (Fortnite-style): walls, floors and ramps on a grid, paid with materials that the pickaxe
   knocks out of anything breakable. One universal material ("MATS"). Every piece is a 3×3 grid of tiles
   that can be edited out (doors, windows, holes); a piece that loses its support comes down.
   ===================================================================== */
const BUILD_G = 7;          // grid cell (a wall is this wide)
const BUILD_H = 6;          // one level (a wall is this tall; a ramp climbs this much over one cell)
const BUILD_COST = 10;
const BUILD_HP = 150;
const MATS_MAX = 999;
const RAMP_STEP = 1.2;      // how much higher a ramp's surface can be and still be walked onto
const BUILD_LIMIT = 1500;   // pieces standing at once (all kinds)
const ALL_TILES = 511;      // every tile of the 3×3 edited out (not allowed)
const BUILD_KINDS = ['wall', 'floor', 'ramp'];
const BUILD_LABELS = { wall: 'WALL', floor: 'FLOOR', ramp: 'RAMP' };
const RAMP_TURN = [0, -Math.PI / 2, Math.PI, Math.PI / 2]; // ramp climbing +x, +z, -x, -z
const RAMP_L = Math.hypot(BUILD_G, BUILD_H);
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

const PICKAXE_PIECE_DAMAGE = 50;

const MATS_PER_DAMAGE = 1 / 5; // a full pickaxe hit (50) gives 10, one build

const PIECE_HP = { WALL: 200, FLOOR: 250, STAIRS: 200, ROOF: 250, FURNITURE: 100, TREE: 150, ROCK: 100, PROP: 150, BUILD: BUILD_HP };

export { PIECE_HP, MATS_PER_DAMAGE, BUILD_G, BUILD_H, BUILD_COST, BUILD_HP, MATS_MAX, RAMP_STEP, BUILD_LIMIT, ALL_TILES, BUILD_KINDS, BUILD_LABELS, RAMP_TURN, RAMP_L, DIRS, PICKAXE_PIECE_DAMAGE };
