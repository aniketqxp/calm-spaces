// On-screen thumbstick. Works with touch, mouse and pen via pointer events.
// Returns a live { x, y, active, reset, destroy } in -1..1 (y = up on screen = forward).
const DEAD_ZONE = 0.15;

export function createJoystick(base, knob) {
  const state = { x: 0, y: 0, active: false, reset, destroy };
  let activePointerId = null;

  const radius = () => {
    const baseW = Number(base?.clientWidth);
    const knobW = Number(knob?.clientWidth);
    if (!Number.isFinite(baseW) || !Number.isFinite(knobW)) return 0;
    const r = baseW / 2 - knobW / 4;
    return Number.isFinite(r) && r > 0 ? r : 0;
  };

  function clearOutput() {
    state.x = 0;
    state.y = 0;
    knob.style.transform = '';
  }

  function releaseCapture(pointerId) {
    if (pointerId == null || typeof base.releasePointerCapture !== 'function') return;
    try {
      if (typeof base.hasPointerCapture === 'function' && !base.hasPointerCapture(pointerId)) return;
      base.releasePointerCapture(pointerId);
    } catch {
      // Ignore release errors when the pointer is already gone or capture failed.
    }
  }

  function reset() {
    const prevId = activePointerId;
    activePointerId = null;
    state.active = false;
    clearOutput();
    base.classList.remove('active');
    releaseCapture(prevId);
  }

  function update(e) {
    const max = radius();
    const r = base.getBoundingClientRect?.();
    if (
      max <= 0 ||
      !r ||
      !Number.isFinite(r.left) ||
      !Number.isFinite(r.top) ||
      !Number.isFinite(r.width) ||
      !Number.isFinite(r.height) ||
      !Number.isFinite(e?.clientX) ||
      !Number.isFinite(e?.clientY)
    ) {
      clearOutput();
      return;
    }

    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len)) {
      clearOutput();
      return;
    }
    if (len > max) {
      dx *= max / len;
      dy *= max / len;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;

    const mag = Math.min(1, len / max);
    if (!Number.isFinite(mag) || mag < DEAD_ZONE || mag === 0) {
      state.x = 0;
      state.y = 0;
      return;
    }
    const scale = (mag - DEAD_ZONE) / (1 - DEAD_ZONE) / mag;
    const x = (dx / max) * scale;
    const y = (-dy / max) * scale;
    state.x = Number.isFinite(x) ? x || 0 : 0;
    state.y = Number.isFinite(y) ? y || 0 : 0;
  }

  function onPointerDown(e) {
    if (activePointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
    if (typeof e.pointerId !== 'number' || !Number.isFinite(e.pointerId)) return;
    activePointerId = e.pointerId;
    state.active = true;
    base.classList.add('active');
    if (typeof base.setPointerCapture !== 'function') {
      reset();
      return;
    }
    try {
      base.setPointerCapture(e.pointerId);
    } catch {
      // Fail closed: without pointer capture a release outside the element can stick movement.
      reset();
      return;
    }
    update(e);
  }

  function onPointerMove(e) {
    if (!state.active || activePointerId === null || e.pointerId !== activePointerId) return;
    update(e);
  }

  function onPointerEnd(e) {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    reset();
  }

  function onWindowBlur() {
    if (activePointerId !== null || state.active) reset();
  }

  function onVisibilityChange() {
    if (typeof document !== 'undefined' && document.hidden && (activePointerId !== null || state.active)) {
      reset();
    }
  }

  base.addEventListener('pointerdown', onPointerDown);
  base.addEventListener('pointermove', onPointerMove);
  base.addEventListener('pointerup', onPointerEnd);
  base.addEventListener('pointercancel', onPointerEnd);
  base.addEventListener('lostpointercapture', onPointerEnd);

  const win = typeof window !== 'undefined' ? window : null;
  const doc = typeof document !== 'undefined' ? document : null;
  win?.addEventListener?.('blur', onWindowBlur);
  doc?.addEventListener?.('visibilitychange', onVisibilityChange);

  function destroy() {
    base.removeEventListener('pointerdown', onPointerDown);
    base.removeEventListener('pointermove', onPointerMove);
    base.removeEventListener('pointerup', onPointerEnd);
    base.removeEventListener('pointercancel', onPointerEnd);
    base.removeEventListener('lostpointercapture', onPointerEnd);
    win?.removeEventListener?.('blur', onWindowBlur);
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
    reset();
  }

  return state;
}
