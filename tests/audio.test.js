import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createAudioEngine } from '../src/audio.js';

function createMockAudioContextClass() {
  const state = {
    instances: [],
  };

  class MockParam {
    constructor(initial = 0) {
      this.value = initial;
      this.calls = [];
    }
    setValueAtTime(v, t) {
      this.value = v;
      this.calls.push({ op: 'setValueAtTime', v, t });
    }
    setTargetAtTime(v, t, tc) {
      this.value = v;
      this.calls.push({ op: 'setTargetAtTime', v, t, tc });
    }
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push({ op: 'linearRampToValueAtTime', v, t });
    }
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push({ op: 'exponentialRampToValueAtTime', v, t });
    }
  }

  class MockNode {
    constructor(kind) {
      this.kind = kind;
      this.connectedTo = [];
      this.disconnected = false;
      this.started = false;
      this.stopped = false;
      this.onended = null;
    }
    connect(target) {
      this.connectedTo.push(target);
      return target;
    }
    disconnect() {
      this.disconnected = true;
    }
    start() {
      this.started = true;
    }
    stop() {
      this.stopped = true;
      if (typeof this.onended === 'function') {
        this.onended();
      }
    }
  }

  class MockAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 1.0;
      this.state = 'suspended';
      this.destination = { kind: 'destination' };
      this.resumed = false;
      this.closed = false;
      this.nodes = [];
      state.instances.push(this);
    }
    resume() {
      this.resumed = true;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.closed = true;
      this.state = 'closed';
      return Promise.resolve();
    }
    createBuffer(channels, frames, sampleRate) {
      const data = new Float32Array(frames);
      return {
        numberOfChannels: channels,
        length: frames,
        sampleRate,
        getChannelData: () => data,
      };
    }
    createGain() {
      const node = new MockNode('gain');
      node.gain = new MockParam(1);
      this.nodes.push(node);
      return node;
    }
    createOscillator() {
      const node = new MockNode('osc');
      node.type = 'sine';
      node.frequency = new MockParam(440);
      this.nodes.push(node);
      return node;
    }
    createBiquadFilter() {
      const node = new MockNode('filter');
      node.type = 'lowpass';
      node.frequency = new MockParam(350);
      node.Q = new MockParam(1);
      this.nodes.push(node);
      return node;
    }
    createBufferSource() {
      const node = new MockNode('bufferSource');
      node.buffer = null;
      node.loop = false;
      this.nodes.push(node);
      return node;
    }
  }

  return { MockAudioContext, state };
}

test('createAudioEngine initializes safely in headless Node without AudioContext and toggles mute cleanly', () => {
  const prevAudioCtx = globalThis.AudioContext;
  const prevWebkitCtx = globalThis.webkitAudioContext;
  delete globalThis.AudioContext;
  delete globalThis.webkitAudioContext;

  try {
    const engine = createAudioEngine(CONFIG.audio);
    assert.equal(engine.isMuted(), false);

    assert.equal(engine.setMuted(true), true);
    assert.equal(engine.isMuted(), true);
    assert.equal(engine.setMuted(false), false);
    assert.equal(engine.isMuted(), false);

    // Headless unlock returns false without throwing
    assert.equal(engine.unlock(), false);

    const sampleJetSki = {
      speed: 22,
      boostActive: true,
      airborne: false,
      steerSmoothed: 0.6,
      stats: { baseMaxSpeed: 28 },
    };

    assert.doesNotThrow(() => {
      engine.update(sampleJetSki, true, 0.016);
      engine.update({ ...sampleJetSki, airborne: true }, true, 0.016);
      engine.update(sampleJetSki, false, 0.016);
      engine.update(null, false, 0.016);
      engine.playBoost();
      engine.playRampLaunch();
      engine.playTrickStart();
      engine.playTrickLand(true);
      engine.playTrickLand(false);
      engine.playSplash(0.9);
      engine.playCheckpoint(false, false);
      engine.playCheckpoint(true, false);
      engine.playCheckpoint(true, true);
      engine.playCollision();
      engine.playUiClick();
      engine.playUpgrade();
      engine.destroy();
      // Subsequent calls after destroy remain safe no-ops
      engine.unlock();
      engine.update(sampleJetSki, true, 0.016);
      engine.playBoost();
      engine.destroy();
    });
  } finally {
    if (prevAudioCtx !== undefined) globalThis.AudioContext = prevAudioCtx;
    if (prevWebkitCtx !== undefined) globalThis.webkitAudioContext = prevWebkitCtx;
  }
});

test('createAudioEngine lazy-creates AudioContext on unlock, modulates engine/wake, schedules SFX, and cleans up on destroy', () => {
  const prevAudioCtx = globalThis.AudioContext;
  const { MockAudioContext, state } = createMockAudioContextClass();
  globalThis.AudioContext = MockAudioContext;

  try {
    const engine = createAudioEngine(CONFIG.audio);
    // Lazy creation: no AudioContext created before unlock()
    assert.equal(state.instances.length, 0);

    assert.equal(engine.unlock(), true);
    assert.equal(state.instances.length, 1);
    const ctx = state.instances[0];
    assert.equal(ctx.resumed, true);
    assert.equal(ctx.state, 'running');

    const baseNodeCount = ctx.nodes.length;
    assert.ok(baseNodeCount >= 8, 'Expected continuous engine and wake nodes to be created');

    // Update while running on water, boosting, airborne, and idle
    const riding = {
      speed: 24,
      boostActive: true,
      airborne: false,
      steerSmoothed: -0.7,
      stats: { baseMaxSpeed: 28 },
    };
    engine.update(riding, true, 0.016);
    engine.update({ ...riding, airborne: true }, true, 0.016);
    engine.update(riding, false, 0.016);

    // Trigger all one-shot SFX helpers
    engine.playBoost();
    engine.playRampLaunch();
    engine.playTrickStart();
    engine.playTrickLand(true);
    engine.playTrickLand(false);
    engine.playSplash(1.0);
    engine.playCheckpoint(false, false);
    engine.playCheckpoint(true, false);
    engine.playCheckpoint(true, true);
    engine.playCollision();
    engine.playUiClick();
    engine.playUpgrade();

    assert.ok(ctx.nodes.length > baseNodeCount, 'Expected one-shot SFX to create transient nodes');
    // One-shot sources should have called stop() and disconnected via onended cleanup
    const transientNodes = ctx.nodes.slice(baseNodeCount);
    assert.ok(
      transientNodes.every((n) => n.disconnected === true),
      'Expected all transient SFX nodes to disconnect cleanly'
    );

    // Muting suppresses new one-shot SFX creation
    const countBeforeMute = ctx.nodes.length;
    engine.setMuted(true);
    assert.equal(engine.isMuted(), true);
    engine.playBoost();
    engine.playUiClick();
    assert.equal(ctx.nodes.length, countBeforeMute);

    // Destroy stops continuous sources and closes AudioContext
    engine.destroy();
    assert.equal(ctx.closed, true);
    assert.equal(engine.unlock(), false);
  } finally {
    if (prevAudioCtx !== undefined) {
      globalThis.AudioContext = prevAudioCtx;
    } else {
      delete globalThis.AudioContext;
    }
  }
});
