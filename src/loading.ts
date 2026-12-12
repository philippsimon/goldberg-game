import { tr } from './settings.ts';

/**
 * Loading screen (REQ-050): the page shows it at once; the game reports
 * its steps on it and removes it after the first frame is drawn.
 */

/** Fraction of the bar for step `done` of `total` between `from` and `to`. */
export function stepFraction(from: number, to: number, done: number, total: number): number {
  if (total <= 0) return to;
  return from + ((to - from) * Math.min(done, total)) / total;
}

/** Show a step (German / English) and how far loading is (0..1). */
export function showLoading(step: string, fraction: number): void {
  const text = document.getElementById('loadingStep');
  const fill = document.getElementById('loadingFill');
  if (text) text.textContent = tr(step);
  if (fill) fill.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
}

/** Show an error instead of the progress; the screen stays. */
export function showLoadingError(message: string): void {
  showLoading(message, 1);
  document.getElementById('loadingBricks')?.classList.add('hidden');
  document.getElementById('loadingBar')?.classList.add('hidden');
}

/** Let the browser draw the screen before a long synchronous step. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export function hideLoading(): void {
  document.getElementById('loading')?.remove();
}
