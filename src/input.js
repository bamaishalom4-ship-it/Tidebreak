import { CONFIG } from './config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function applyDeadzone(value, deadzone) {
  const dz = clamp(deadzone ?? 0, 0, 0.9);
  const abs = Math.abs(value);
  if (abs <= dz) return 0;
  const scaled = (abs - dz) / (1 - dz);
  return Math.sign(value) * clamp(scaled, 0, 1);
}

/**
 * Multi-touch Pointer Events + optional DeviceOrientation tilt + keyboard input controller.
 *
 * @param {object} elements - { steerZone, steerKnob, boostBtn, trickBtn, tiltBtn, playBtn }
 * @param {object} config - Input tuning config (defaults to CONFIG.input)
 */
export function createInputController(elements = {}, config = CONFIG.input) {
  const cfg = { ...CONFIG.input, ...config };
  const { steerZone, boostBtn, trickBtn, tiltBtn } = elements;

  let enabled = false;
  let destroyed = false;

  // Steering state
  let steerPointerId = null;
  let pointerSteer = 0;
  let pointerSteerActive = false;

  // Multi-touch action pointers (tracked independently by pointerId)
  const boostPointers = new Set();
  const trickPointers = new Set();

  // Brief tap latch (ms) so a rapid single tap on BOOST never misses a frame
  const BOOST_TAP_LATCH_MS = 90;
  let boostPulseUntil = 0;

  // Trick edge-triggered state & subscribers
  let trickPending = false;
  const trickCallbacks = new Set();

  // Keyboard state
  const keys = {
    left: false,
    right: false,
    boost: false,
  };

  // Optional tilt steering state
  let tiltEnabled = false;
  let tiltStatus = 'off'; // 'off' | 'on' | 'unavailable' | 'denied'
  let tiltSteer = 0;
  let tiltListening = false;
  let tiltReceivedReading = false;
  let tiltProbeTimer = null;

  function triggerTrick() {
    if (!enabled) return;
    trickPending = true;
    for (const cb of trickCallbacks) {
      try {
        cb();
      } catch {
        // Keep input loop resilient to subscriber errors
      }
    }
  }

  function updateSteerFromClientX(clientX) {
    if (!steerZone) return;
    const rect = steerZone.getBoundingClientRect();
    if (rect.width <= 0) return;

    const centerX = rect.left + rect.width * 0.5;
    const maxDrag = Math.max(16, Math.min(cfg.steerMaxDragPx, rect.width * 0.46));
    const raw = clamp((clientX - centerX) / maxDrag, -1, 1);
    pointerSteer = applyDeadzone(raw, cfg.deadzone);
  }

  // --- Pointer Event Handlers ---

  function onSteerPointerDown(e) {
    if (!enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (steerPointerId !== null) return;

    e.preventDefault();
    steerPointerId = e.pointerId;
    pointerSteerActive = true;
    try {
      steerZone.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic PointerEvents may not support capture
    }
    updateSteerFromClientX(e.clientX);
  }

  function onBoostPointerDown(e) {
    if (!enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    boostPointers.add(e.pointerId);
    boostPulseUntil = performance.now() + BOOST_TAP_LATCH_MS;
    try {
      boostBtn.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic PointerEvents may not support capture
    }
  }

  function onTrickPointerDown(e) {
    if (!enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    trickPointers.add(e.pointerId);
    trickBtn?.classList.add('is-pressed');
    try {
      trickBtn.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic PointerEvents may not support capture
    }
    triggerTrick();
  }

  function onWindowPointerMove(e) {
    if (steerPointerId !== null && e.pointerId === steerPointerId) {
      e.preventDefault();
      updateSteerFromClientX(e.clientX);
    }
  }

  function releasePointer(pointerId) {
    if (steerPointerId !== null && pointerId === steerPointerId) {
      steerPointerId = null;
      pointerSteer = 0;
      pointerSteerActive = false;
    }
    boostPointers.delete(pointerId);
    if (trickPointers.delete(pointerId) && trickPointers.size === 0) {
      trickBtn?.classList.remove('is-pressed');
    }
  }

  function onWindowPointerUp(e) {
    releasePointer(e.pointerId);
  }

  function onWindowPointerCancel(e) {
    releasePointer(e.pointerId);
  }

  // --- Keyboard Fallback Handlers ---

  function onKeyDown(e) {
    const code = e.code;
    if (
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!enabled) return;

    if (code === 'ArrowLeft' || code === 'KeyA') {
      keys.left = true;
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      keys.right = true;
    } else if (code === 'ShiftLeft' || code === 'ShiftRight' || e.key === 'Shift') {
      keys.boost = true;
      boostPulseUntil = performance.now() + BOOST_TAP_LATCH_MS;
    } else if (code === 'Space') {
      if (!e.repeat) {
        triggerTrick();
      }
    }
  }

  function onKeyUp(e) {
    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') {
      keys.left = false;
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      keys.right = false;
    } else if (code === 'ShiftLeft' || code === 'ShiftRight' || e.key === 'Shift') {
      keys.boost = false;
    }
  }

  // --- Optional DeviceOrientation Tilt Steering ---

  function getScreenOrientationAngle() {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
      return screen.orientation.angle;
    }
    if (typeof window !== 'undefined' && typeof window.orientation === 'number') {
      return window.orientation;
    }
    return 0;
  }

  function clearTiltProbe() {
    if (tiltProbeTimer !== null) {
      clearTimeout(tiltProbeTimer);
      tiltProbeTimer = null;
    }
  }

  function stopTiltListener() {
    clearTiltProbe();
    if (tiltListening && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      tiltListening = false;
    }
    tiltSteer = 0;
  }

  function onDeviceOrientation(e) {
    if (!tiltEnabled) return;

    const beta = typeof e.beta === 'number' ? e.beta : null;
    const gamma = typeof e.gamma === 'number' ? e.gamma : null;

    if (beta === null && gamma === null) {
      // Desktop browsers often emit a single null-valued event when no sensor exists
      tiltEnabled = false;
      tiltStatus = 'unavailable';
      stopTiltListener();
      return;
    }

    tiltReceivedReading = true;
    clearTiltProbe();

    const angle = ((getScreenOrientationAngle() % 360) + 360) % 360;
    let tiltDeg = 0;
    if (angle === 90) {
      tiltDeg = beta ?? 0;
    } else if (angle === 270) {
      tiltDeg = -(beta ?? 0);
    } else {
      tiltDeg = gamma ?? 0;
    }

    const deadzoneDeg = cfg.tiltDeadzoneDegrees ?? 3.5;
    const maxDeg = Math.max(deadzoneDeg + 1, cfg.tiltMaxDegrees ?? 28);
    const absDeg = Math.abs(tiltDeg);
    if (absDeg <= deadzoneDeg) {
      tiltSteer = 0;
    } else {
      const normalized = clamp((absDeg - deadzoneDeg) / (maxDeg - deadzoneDeg), 0, 1);
      tiltSteer = Math.sign(tiltDeg) * normalized;
    }
  }

  async function toggleTilt() {
    if (destroyed) return { enabled: false, status: tiltStatus };

    if (tiltEnabled) {
      tiltEnabled = false;
      tiltStatus = 'off';
      stopTiltListener();
      return { enabled: false, status: tiltStatus };
    }

    if (typeof window === 'undefined' || typeof window.DeviceOrientationEvent === 'undefined') {
      tiltEnabled = false;
      tiltStatus = 'unavailable';
      return { enabled: false, status: tiltStatus };
    }

    // iOS 13+ permission flow (must be invoked inside click gesture)
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const permission = await window.DeviceOrientationEvent.requestPermission();
        if (permission !== 'granted') {
          tiltEnabled = false;
          tiltStatus = 'denied';
          return { enabled: false, status: tiltStatus };
        }
      } catch {
        tiltEnabled = false;
        tiltStatus = 'denied';
        return { enabled: false, status: tiltStatus };
      }
    }

    tiltEnabled = true;
    tiltStatus = 'on';
    tiltSteer = 0;
    tiltReceivedReading = false;

    if (!tiltListening) {
      window.addEventListener('deviceorientation', onDeviceOrientation);
      tiltListening = true;
    }

    // If running on a desktop without orientation hardware, degrade cleanly after a brief probe
    const hasTouch =
      typeof navigator !== 'undefined' &&
      ((navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window);
    if (!hasTouch) {
      clearTiltProbe();
      tiltProbeTimer = setTimeout(() => {
        tiltProbeTimer = null;
        if (tiltEnabled && !tiltReceivedReading) {
          tiltEnabled = false;
          tiltStatus = 'unavailable';
          stopTiltListener();
        }
      }, 1200);
    }

    return { enabled: tiltEnabled, status: tiltStatus };
  }

  function onTiltClick(e) {
    e.preventDefault();
    toggleTilt();
  }

  // --- Browser Zoom / Context Menu / Focus Safety ---

  function onContextMenu(e) {
    e.preventDefault();
  }

  function onGesture(e) {
    e.preventDefault();
  }

  function onTouchMove(e) {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
    }
  }

  function clearActiveInputs() {
    steerPointerId = null;
    pointerSteer = 0;
    pointerSteerActive = false;
    boostPointers.clear();
    trickPointers.clear();
    trickBtn?.classList.remove('is-pressed');
    boostPulseUntil = 0;
    trickPending = false;
    keys.left = false;
    keys.right = false;
    keys.boost = false;
    tiltSteer = 0;
  }

  function onWindowBlur() {
    clearActiveInputs();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      clearActiveInputs();
    }
  }

  // Attach listeners
  steerZone?.addEventListener('pointerdown', onSteerPointerDown);
  boostBtn?.addEventListener('pointerdown', onBoostPointerDown);
  trickBtn?.addEventListener('pointerdown', onTrickPointerDown);
  tiltBtn?.addEventListener('click', onTiltClick);

  window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerCancel);
  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('gesturestart', onGesture, { passive: false });
  document.addEventListener('gesturechange', onGesture, { passive: false });
  document.addEventListener('gestureend', onGesture, { passive: false });
  document.addEventListener('touchmove', onTouchMove, { passive: false });

  function getState() {
    if (!enabled) {
      return {
        steer: 0,
        boost: false,
        trick: false,
        tiltEnabled,
        pointerSteerActive: false,
        tiltStatus,
      };
    }

    const keySteer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    let steer = 0;
    if (pointerSteerActive) {
      steer = pointerSteer;
    } else if (keySteer !== 0) {
      steer = keySteer;
    } else if (tiltEnabled) {
      steer = tiltSteer;
    }

    const boost =
      boostPointers.size > 0 || keys.boost || performance.now() < boostPulseUntil;

    return {
      steer: clamp(steer, -1, 1),
      boost,
      trick: trickPending,
      tiltEnabled,
      pointerSteerActive,
      tiltStatus,
    };
  }

  function consumeTrick() {
    const wasPending = trickPending;
    trickPending = false;
    return wasPending;
  }

  function onTrick(cb) {
    if (typeof cb !== 'function') return () => {};
    trickCallbacks.add(cb);
    return () => trickCallbacks.delete(cb);
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    if (!enabled) {
      clearActiveInputs();
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    enabled = false;
    clearActiveInputs();
    stopTiltListener();
    trickCallbacks.clear();

    steerZone?.removeEventListener('pointerdown', onSteerPointerDown);
    boostBtn?.removeEventListener('pointerdown', onBoostPointerDown);
    trickBtn?.removeEventListener('pointerdown', onTrickPointerDown);
    tiltBtn?.removeEventListener('click', onTiltClick);

    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerCancel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('gesturestart', onGesture);
    document.removeEventListener('gesturechange', onGesture);
    document.removeEventListener('gestureend', onGesture);
    document.removeEventListener('touchmove', onTouchMove);
  }

  return {
    getState,
    consumeTrick,
    onTrick,
    setEnabled,
    toggleTilt,
    destroy,
  };
}
