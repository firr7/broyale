/* =====================================================================
   The wheel, one weapon at a time. No DOM here: the rules can be tested on their own.
   A mouse wheel sends one event per notch. A trackpad (or a smooth wheel) sends dozens of small ones for a single
   swipe: the first counts, then one every so many pixels, or a swipe would race through every slot.
   ===================================================================== */
const PAUSE = 90; // ms without events: the next one starts a new swipe
const TRAVEL = 180; // px of a swipe for one more step

/** Returns a function: wheel event → -1, 0 or 1 steps. */
export function wheelStepper() {
  let last = -Infinity, sum = 0, dir = 0;
  return (event) => {
    // (with Shift held, the sprint key, macOS turns the wheel sideways)
    const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
    if (!delta) return 0;
    const way = Math.sign(delta), fresh = event.timeStamp - last > PAUSE || way !== dir;
    last = event.timeStamp;
    dir = way;
    const ticks = Math.abs(event.wheelDeltaY || event.wheelDeltaX || 0);
    if (ticks ? ticks % 120 === 0 : Math.abs(delta) >= 50) { sum = 0; return way; } // a notch
    sum = fresh ? 0 : sum + Math.abs(delta);
    if (fresh && Math.abs(delta) >= 4) return way;
    if (sum < TRAVEL) return 0;
    sum = 0;
    return way;
  };
}
