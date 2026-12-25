// A set bit removes a cell. On a wall bit 0 is the bottom-left cell in
// local space. On a ramp each row runs the full length of the climb.
const patterns = {
  wall: new Map([
    [0, 'WALL'],
    [0b000_001_000, 'WINDOW'], [0b000_010_000, 'WINDOW'], [0b000_100_000, 'WINDOW'],
    [0b000_101_000, 'TWO WINDOWS'],
    [0b000_001_001, 'DOOR'], [0b000_010_010, 'DOOR'], [0b000_100_100, 'DOOR'],
    [0b000_011_011, 'ARCH'], [0b000_110_110, 'ARCH'],
    [0b111_000_000, 'SHORT WALL'], [0b111_111_000, 'LOW WALL'],
    [0b001_001_001, 'NARROW WALL'], [0b100_100_100, 'NARROW WALL'],
    [0b001_000_000, 'CORNER CUT'], [0b100_000_000, 'CORNER CUT'],
    [0b011_001_000, 'DIAGONAL'], [0b110_100_000, 'DIAGONAL'],
  ]),
  floor: new Map([
    [0, 'FLOOR'],
    [1, 'L FLOOR'], [2, 'L FLOOR'], [4, 'L FLOOR'], [8, 'L FLOOR'],
    [3, 'HALF FLOOR'], [12, 'HALF FLOOR'], [5, 'HALF FLOOR'], [10, 'HALF FLOOR'],
    [7, 'QUARTER FLOOR'], [11, 'QUARTER FLOOR'], [13, 'QUARTER FLOOR'], [14, 'QUARTER FLOOR'],
  ]),
  ramp: new Map([
    [0, 'RAMP'],
    [0b000_000_111, 'WIDE LANE'], [0b111_000_000, 'WIDE LANE'],
    [0b000_111_111, 'SIDE LANE'], [0b111_111_000, 'SIDE LANE'], [0b111_000_111, 'CENTER LANE'],
  ]),
};

export const gridSize = type => type === 'floor' ? 2 : 3;
export const editName = (type, mask) => patterns[type]?.get(mask);
export const editMasks = type => [...patterns[type].keys()];
export const validMask = (type, mask) => Number.isInteger(mask) && patterns[type]?.has(mask) === true;
export const tileGone = (mask, i, j, n) =>
  i < 0 || j < 0 || i >= n || j >= n || (mask & (1 << (j * n + i))) !== 0;

// The grid is a gesture for some wall cuts, not the finished silhouette.
export function wallCut(mask) {
  switch (mask) {
    case 0b000_011_011: return 'archLeft';
    case 0b000_110_110: return 'archRight';
    case 0b001_000_000: return 'cornerLeft';
    case 0b100_000_000: return 'cornerRight';
    case 0b011_001_000: return 'diagonalLeft';
    case 0b110_100_000: return 'diagonalRight';
    default: return null;
  }
}
