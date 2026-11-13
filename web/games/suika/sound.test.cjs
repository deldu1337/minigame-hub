const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSound } = require('./sound.js');

test('merge audio is gesture-unlocked, bounded during chains, and stopped when muted', () => {
  let creations = 0, resumes = 0;
  const oscillators = [];
  const parameter = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const context = { state: 'suspended', currentTime: 0, destination: {},
    resume() { resumes++; this.state = 'running'; return Promise.resolve(); },
    createGain() { return { gain: parameter(), connect() {}, disconnect() {} }; },
    createOscillator() {
      const voice = { frequency: parameter(), connect() {}, disconnect() {}, start() {},
        stop(at) { if (at === undefined) this.cancelled = true; } };
      oscillators.push(voice); return voice;
    }
  };
  const sound = createSound({ createContext() { creations++; return context; } });
  sound.merge(1); assert.equal(creations, 0, 'no autoplay/context creation before user action');
  sound.unlock(); assert.equal(creations, 1); assert.equal(resumes, 1);
  for (let i = 0; i < 20; i++) sound.merge(2);
  assert.equal(oscillators.length, 6, 'chain polyphony is bounded');
  oscillators[0].onended(); sound.merge(3); assert.equal(oscillators.length, 7);
  sound.setEnabled(false); assert.ok(oscillators.slice(1).every(v => v.cancelled));
  sound.merge(4); assert.equal(oscillators.length, 7);
  sound.setEnabled(true); sound.merge(4); assert.equal(oscillators.length, 8);
  sound.stop(); assert.ok(oscillators.at(-1).cancelled);
});

test('unavailable or rejected audio does not interrupt gameplay', () => {
  const unavailable = createSound({ createContext() { throw Error('unsupported'); } });
  assert.doesNotThrow(() => { unavailable.unlock(); unavailable.merge(1); unavailable.stop(); });
  const rejected = createSound({ createContext: () => ({ state: 'suspended', resume: () => Promise.reject(Error('denied')) }) });
  assert.doesNotThrow(() => { rejected.unlock(); rejected.merge(1); });
});
