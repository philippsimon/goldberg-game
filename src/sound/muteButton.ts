/** The mute button and the M key (REQ-106). */

/** Calls `onChange` with whether sound is on now. */
export function setUpMuteButton(button: HTMLElement, soundOn: boolean, onChange: (on: boolean) => void): void {
  let on = soundOn;
  const show = (): void => {
    button.textContent = on ? '🔊' : '🔇';
    button.setAttribute('aria-pressed', String(!on));
  };
  const toggle = (): void => {
    on = !on;
    show();
    onChange(on);
  };
  button.addEventListener('click', () => {
    toggle();
    // The space bar jumps; it must not press the button again.
    button.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat) toggle();
  });
  show();
}
