const OCC_CELL = 32;

let occStamp = 0;
function nextRayStamp() { return ++occStamp; }
const occKey = (cx, cz) => (cx + 1024) * 2048 + (cz + 1024);

export { OCC_CELL, nextRayStamp, occKey };
