/* =====================================================================
   Which graphics level to start with, from the name of the graphics card. Only for who never chose one: the
   option is always there. No DOM here: the rules can be tested on their own.
   The levels for each card are an estimate from the cost of drawing (SVILUPPO.md), not from tries on those cards.
   ===================================================================== */

/** The name of the card, as far as the browser tells it ('' if it doesn't). */
export function gpuName(gl) {
  try {
    const plain = String(gl.getParameter(gl.RENDERER) || '');
    if (plain && !/^(webkit|mozilla)/i.test(plain)) return plain; // (Firefox says it here, Chrome and Safari need the extension)
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '';
  } catch { return ''; }
}

/** HIGH, unless the card is part of the processor or a small laptop one: BALANCED. FAST for older ones, or without a card at all. */
export function suggestedLevel(name) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return 'fast';
  if (/intel/i.test(name)) {
    if (/arc(\(tm\))?\s*(pro\s*)?[ab]\d{2,3}/i.test(name)) return 'high'; // (Arc A770, B580…: real cards)
    // up to 2020 (HD Graphics, UHD Graphics 6xx) FAST costs about as much as the game did before this graphics
    return /\bHD Graphics|\bUHD Graphics [56]\d\d\b/i.test(name) ? 'fast' : 'balanced';
  }
  if (/geforce\s+(mx\s?\d|gt\s?\d|\d{3}m)/i.test(name)) return 'balanced'; // (MX250, GT 1030, 940MX: not GTX and RTX)
  // AMD's processors: "Radeon(TM) Graphics", "Vega 8 Graphics", "780M", "R5 Graphics" (a card says "Radeon RX 6600")
  if (/radeon/i.test(name) && (/radeon(\s*\(tm\))?\s+graphics/i.test(name) || /vega\s+\d{1,2}\s+graphics/i.test(name) || /\b\d{3}M\b/.test(name) || /\bR[2-9]\s+graphics/i.test(name))) return 'balanced';
  if (/adreno.*\bX\d/i.test(name)) return 'balanced'; // (Windows laptops with a Snapdragon)
  return 'high';
}

/**
 * The level the game opens with. HIGH counts as a choice only with the `picked` mark: before it, everyone started on
 * HIGH and changing any option (the sensitivity, say) saved that too.
 */
export function startLevel({ graphics, picked }, suggested) {
  return ['high', 'balanced', 'fast'].includes(graphics) && (picked || graphics !== 'high') ? graphics : suggested;
}
