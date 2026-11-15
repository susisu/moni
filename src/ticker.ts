/**
 * Calls `onTick` on every animation frame with the frame's timestamp.
 *
 * The next frame is requested before calling `onTick`, so the ticker keeps running even if
 * `onTick` throws.
 */
export function startTicker(onTick: (time: DOMHighResTimeStamp) => void): void {
  const tick = (time: DOMHighResTimeStamp): void => {
    requestAnimationFrame(tick);
    onTick(time);
  };
  requestAnimationFrame(tick);
}
