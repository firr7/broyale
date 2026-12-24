import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * three.js builds round polyhedra (IcosahedronGeometry with detail ≥ 1) with three vertices of its own for every
 * triangle: a tree crown is 240 vertices for 42 distinct corners. Sharing them keeps the same triangles, positions and
 * normals (and so the same look) while the graphics card runs ~1/6 of the vertices. Only for untextured materials:
 * the UVs, which split the corners along a seam, are dropped.
 */
function sharedVertices(geometry) {
  geometry.deleteAttribute('uv');
  const shared = mergeVertices(geometry);
  geometry.dispose();
  return shared;
}

export { sharedVertices };
