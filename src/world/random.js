const random = (() => {
  // Original seed 42071 after the six former Highcastle shuffle draws.
  // Starting here preserves the published positions and piece IDs.
  let seed = 2429648741;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
})();

export { random };
