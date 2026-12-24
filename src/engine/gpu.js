/* =====================================================================
   Which graphics level to start with, from the name of the graphics card. Only for who never chose one: the
   option is always there. No DOM here: the rules can be tested on their own.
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

/** HIGH, unless the card is part of the processor (most laptops): BALANCED. FAST for very old ones, or without a card at all. */
export function suggestedLevel(name) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) return 'fast';
  if (/intel/i.test(name)) {
    if (/arc(\(tm\))?\s*(pro\s*)?[ab]\d{2,3}/i.test(name)) return 'high'; // (Arc A770, B580…: real cards)
    const model = /\bHD Graphics(?: (\d+))?/i.exec(name); // (not UHD: older than 2017)
    return model && !(Number(model[1]) >= 500 && Number(model[1]) < 1000) ? 'fast' : 'balanced';
  }
  // AMD's processors: "Radeon(TM) Graphics", "Vega 8 Graphics", "780M", "R5 Graphics" (a card says "Radeon RX 6600")
  if (/radeon/i.test(name) && (/radeon(\s*\(tm\))?\s+graphics/i.test(name) || /vega\s+\d{1,2}\s+graphics/i.test(name) || /\b\d{3}M\b/.test(name) || /\bR[2-9]\s+graphics/i.test(name))) return 'balanced';
  if (/adreno.*\bX\d/i.test(name)) return 'balanced'; // (Windows laptops with a Snapdragon)
  return 'high';
}
