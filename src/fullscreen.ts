/**
 * Fullscreen toggle (REQ-035). Uses the standard Fullscreen API with the
 * older WebKit prefix (iPadOS/older Safari). iPhone Safari offers element
 * fullscreen only for videos, so there the game explains how to add it to
 * the home screen, where the web app manifest removes the browser bars.
 */

/** The subset of Document/Element used here, so tests can fake it. */
export interface FullscreenDoc {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => void;
}

export interface FullscreenTarget {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
  webkitRequestFullscreen?: () => void;
}

/** Whether this browser can put a page element into fullscreen. */
export function canFullscreen(doc: FullscreenDoc, el: FullscreenTarget): boolean {
  return (
    (doc.fullscreenEnabled === true && typeof el.requestFullscreen === 'function') ||
    (doc.webkitFullscreenEnabled === true &&
      typeof el.webkitRequestFullscreen === 'function')
  );
}

export function isFullscreen(doc: FullscreenDoc): boolean {
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/** Enter or leave fullscreen; errors (e.g. refused) are ignored. */
export async function toggleFullscreen(
  doc: FullscreenDoc,
  el: FullscreenTarget,
): Promise<void> {
  try {
    if (isFullscreen(doc)) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else doc.webkitExitFullscreen?.();
    } else if (el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' });
    } else {
      el.webkitRequestFullscreen?.();
    }
  } catch {
    // Refused (no user gesture, policy): stay as is.
  }
}

/** True when started from the home screen as an app (no browser bars). */
export function isStandalone(
  matchMedia: ((q: string) => { matches: boolean }) | undefined,
  navigatorStandalone: boolean | undefined,
): boolean {
  if (navigatorStandalone === true) return true;
  if (!matchMedia) return false;
  return (
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: standalone)').matches
  );
}

export const HOME_SCREEN_HINT =
  'Vollbild: Teilen → Zum Home-Bildschirm / ' +
  'Fullscreen: Share → Add to Home Screen';
