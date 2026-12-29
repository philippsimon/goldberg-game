/**
 * Touch controls for phones and tablets (REQ-034): a move stick, drag to
 * look, and buttons. The math helpers are pure for unit tests; the
 * TouchControls class wires them to the overlay elements in index.html.
 */

/** Stick offset (pixels, screen y down) to walk input; forward is up. */
export function stickVector(
  dx: number,
  dy: number,
  radius: number,
  deadZone = 0.15,
): { mx: number; mz: number } {
  const len = Math.hypot(dx, dy) / radius;
  if (len <= deadZone) return { mx: 0, mz: 0 };
  // Rescale so motion starts at zero just outside the dead zone and
  // reaches full speed at the stick's edge.
  const strength = Math.min(1, (len - deadZone) / (1 - deadZone));
  const scale = strength / len / radius;
  return { mx: dx * scale, mz: -dy * scale };
}

/** Radians of view turn per pixel dragged (proposed). */
export const LOOK_RADIANS_PER_PIXEL = 0.006;

/** Drag distance (pixels) to yaw/pitch change; dragging right looks right. */
export function lookFromDrag(
  dx: number,
  dy: number,
  perPixel = LOOK_RADIANS_PER_PIXEL,
): { yaw: number; pitch: number } {
  return { yaw: dx * perPixel, pitch: dy * perPixel };
}

/** True on devices whose main pointer is a finger. */
export function prefersTouch(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/** Keep receiving a finger's moves outside the element, if possible. */
function capture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // The pointer may already be gone; moves inside still work.
  }
}

export type TouchAction =
  | 'break'
  | 'place'
  | 'size'
  | 'rotate'
  | 'materialPrev'
  | 'materialNext'
  | 'camera'
  | 'throw'
  | 'car'
  | 'horn';

export interface TouchCallbacks {
  /** Turn the view by these angles (radians). */
  look(yaw: number, pitch: number): void;
  /** A one-shot button was pressed. */
  action(action: TouchAction): void;
  /** Touch mode switched on (first touch or coarse pointer). */
  activated(): void;
}

/** Live touch input read by the game loop every frame. */
export class TouchControls {
  mx = 0;
  mz = 0;
  jump = false;
  /** The throw button is held: a car keeps shooting (REQ-101). */
  throwing = false;
  /** The horn button is held (REQ-106). */
  horn = false;
  active = false;
  private stickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lookX = 0;
  private lookY = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly overlay: HTMLElement,
    private readonly callbacks: TouchCallbacks,
  ) {
    const stick = overlay.querySelector<HTMLElement>('#stick');
    const knob = overlay.querySelector<HTMLElement>('#stickKnob');
    if (stick && knob) this.bindStick(stick, knob);
    for (const button of overlay.querySelectorAll<HTMLElement>('[data-act]')) {
      this.bindButton(button);
    }
    this.bindLook();
    if (prefersTouch()) this.activate();
    // Any touch anywhere switches touch mode on, e.g. on hybrid devices.
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.active) this.activate();
      },
      { passive: true },
    );
  }

  private activate(): void {
    this.active = true;
    this.overlay.classList.remove('hidden');
    document.body.classList.add('touch');
    this.callbacks.activated();
  }

  private bindStick(stick: HTMLElement, knob: HTMLElement): void {
    const move = (e: PointerEvent): void => {
      const rect = stick.getBoundingClientRect();
      const radius = rect.width / 2;
      let dx = e.clientX - (rect.left + radius);
      let dy = e.clientY - (rect.top + radius);
      const v = stickVector(dx, dy, radius);
      this.mx = v.mx;
      this.mz = v.mz;
      // Keep the knob inside the ring.
      const len = Math.hypot(dx, dy);
      if (len > radius) {
        dx = (dx / len) * radius;
        dy = (dy / len) * radius;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const reset = (): void => {
      this.stickPointer = null;
      this.mx = 0;
      this.mz = 0;
      knob.style.transform = '';
    };
    const release = (e: PointerEvent): void => {
      if (e.pointerId === this.stickPointer) reset();
    };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // A new finger on the stick: the old one is gone even if its end
      // never arrived (REQ-090), so the stick follows the new one.
      this.stickPointer = e.pointerId;
      capture(stick, e.pointerId);
      move(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickPointer) move(e);
    });
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
    // The finger's end may arrive elsewhere when the capture failed or
    // was lost (REQ-090): listen on the whole page too.
    stick.addEventListener('lostpointercapture', release);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    // No finger left on the screen, or the page in the background: let go.
    const noFingers = (e: TouchEvent): void => {
      if (e.touches.length === 0) reset();
    };
    window.addEventListener('touchend', noFingers, { capture: true, passive: true });
    window.addEventListener('touchcancel', noFingers, { capture: true, passive: true });
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') reset();
    });
  }

  private bindButton(button: HTMLElement): void {
    const act = button.dataset.act;
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.classList.add('down');
      if (act === 'throw') this.throwing = true;
      if (act === 'horn') this.horn = true;
      if (act === 'jump') this.jump = true;
      else this.callbacks.action(act as TouchAction);
    });
    const up = (): void => {
      button.classList.remove('down');
      if (act === 'jump') this.jump = false;
      if (act === 'throw') this.throwing = false;
      if (act === 'horn') this.horn = false;
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindLook(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || this.lookPointer !== null) return;
      this.lookPointer = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      capture(this.canvas, e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointer) return;
      const turn = lookFromDrag(e.clientX - this.lookX, e.clientY - this.lookY);
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      this.callbacks.look(turn.yaw, turn.pitch);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.lookPointer) this.lookPointer = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }
}
