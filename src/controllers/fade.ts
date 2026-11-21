/**
 * Returns the value `elapsedMs` milliseconds after a linear fade from `from` to `to` started, which
 * takes `durationMs` milliseconds.
 */
export function fadeValue(from: number, to: number, elapsedMs: number, durationMs: number): number {
  const progress = Math.min(Math.max(elapsedMs / durationMs, 0), 1);
  return from * (1 - progress) + to * progress;
}
