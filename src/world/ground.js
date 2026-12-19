import { buildCols, buildsNear, buildGround } from '../building/structures.js';
import { mapGround } from './floors.js';

/** Height including any structures built above the original map. */
function groundAt(x, z, fromY = Infinity) {
  const y = mapGround(x, z, fromY);
  return buildCols.size && buildsNear(x, z) ? Math.max(y, buildGround(x, z, fromY)) : y;
}

export { groundAt };
