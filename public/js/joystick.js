// On-screen thumbstick. Works with touch, mouse and pen via pointer events.
// Returns a live { x, y } in -1..1 (y = up on screen = forward).
const DEAD_ZONE = 0.15;

export function createJoystick(base, knob) {
  const state = { x: 0, y: 0, active: false };
  const radius = () => base.clientWidth / 2 - knob.clientWidth / 4;

  function update(e) {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const max = radius();
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx *= max / len;
      dy *= max / len;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const mag = Math.min(1, len / max);
    const scale = mag < DEAD_ZONE ? 0 : (mag - DEAD_ZONE) / (1 - DEAD_ZONE) / (mag || 1);
    state.x = (dx / max) * scale;
    state.y = (-dy / max) * scale;
  }
  function end() {
    state.active = false;
    state.x = state.y = 0;
    knob.style.transform = '';
    base.classList.remove('active');
  }

  base.addEventListener('pointerdown', (e) => {
    state.active = true;
    base.classList.add('active');
    base.setPointerCapture(e.pointerId);
    update(e);
  });
  base.addEventListener('pointermove', (e) => state.active && update(e));
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  return state;
}
