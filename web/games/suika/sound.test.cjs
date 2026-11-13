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

test('drop uses a short quiet identical envelope and stays available during merge chains', () => {
  const scheduled = [];
  let contexts = 0;
  const context = { state: 'running', currentTime: 1, destination: {},
    createOscillator() {
      const record = { frequencies: [], gains: [] }; scheduled.push(record);
      return { frequency: { setValueAtTime(v) { record.frequencies.push(v); },
        exponentialRampToValueAtTime(v) { record.frequencies.push(v); } },
        connect() {}, disconnect() {}, start(t) { record.start = t; }, stop(t) { record.stop = t; } };
    },
    createGain() {
      const record = scheduled.at(-1);
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {},
        linearRampToValueAtTime(v) { record.gains.push(v); } }, connect() {}, disconnect() {} };
    }
  };
  const sound = createSound({ createContext() { contexts++; return context; } });
  sound.setEnabled(true, false); sound.drop(); assert.equal(contexts, 0);
  sound.unlock(); sound.unlock(); assert.equal(contexts, 1);
  for (let i = 0; i < 6; i++) sound.merge(i);
  sound.drop(); sound.drop(); sound.drop();
  assert.equal(scheduled.length, 8);
  assert.deepEqual(scheduled[6], scheduled[7], 'all fruit drops share the same sound');
  assert.ok(Math.abs(scheduled[6].stop - scheduled[6].start - .12) < 1e-6);
  assert.ok(scheduled[6].gains[0] < scheduled[0].gains[0]);
  sound.setEnabled(false); sound.drop(); sound.merge(1); assert.equal(scheduled.length, 8);
});
