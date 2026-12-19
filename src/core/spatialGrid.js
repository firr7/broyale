const EMPTY = Object.freeze([]);

/**
 * Broad phase for static world objects. Insert a footprint and query a single
 * point, or insert points and search nearby cells. A footprint can span
 * several cells, so use forEachNearbyPoint only on a point index.
 */
export class SpatialGrid {
  #columns = new Map();

  constructor(size) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('Invalid cell size');
    this.size = size;
  }

  add(item, x, z, extent = 0) {
    const s = this.size;
    for (let i = Math.floor((x - extent) / s); i <= Math.floor((x + extent) / s); i++) {
      let col = this.#columns.get(i);
      if (!col) this.#columns.set(i, col = new Map());
      for (let j = Math.floor((z - extent) / s); j <= Math.floor((z + extent) / s); j++) {
        let cell = col.get(j);
        if (!cell) col.set(j, cell = []);
        cell.push(item);
      }
    }
  }

  at(x, z) {
    return this.#columns.get(Math.floor(x / this.size))?.get(Math.floor(z / this.size)) ?? EMPTY;
  }

  forEachNearbyPoint(x, z, radius, visit) {
    const s = this.size;
    const minZ = Math.floor((z - radius) / s), maxZ = Math.floor((z + radius) / s);
    for (let i = Math.floor((x - radius) / s); i <= Math.floor((x + radius) / s); i++) {
      const col = this.#columns.get(i);
      if (!col) continue;
      for (let j = minZ; j <= maxZ; j++) {
        const cell = col.get(j);
        if (cell) for (const point of cell) visit(point);
      }
    }
  }
}
