// Controller integration tests use a simulated DOM; these are not real-browser tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const physics = require('./physics.js');
const source = fs.readFileSync(require.resolve('./game.js'), 'utf8');

async function setup({ storage = new Map(), badConfig = false, blockedStorage = false, photoFailure = false, audio = null } = {}) {
  const context = new Proxy({}, { get: (_, key) => key === 'createLinearGradient'
    ? () => ({ addColorStop() {} }) : () => {} });
  const nodes = new Map();
  function node(id) {
    return { id, listeners: {}, disabled: false, textContent: '', hidden: false,
      addEventListener(type, fn) { this.listeners[type] = fn; },
      getContext() { return context; }, focus() {}, setPointerCapture() {},
      getBoundingClientRect() { return { left: 10, width: 220 }; },
      setAttribute() {}, append() {}, closest() { return null; } };
  }
  const document = node('document');
  document.getElementById = id => { if (!nodes.has(id)) nodes.set(id, node(id)); return nodes.get(id); };
  document.createElement = () => node('generated');
  const window = node('window'), frames = new Map(); let serial = 0;
  const art = require('./fruit-art.js').createRenderer({ createImage: () => ({
    naturalWidth: 512, naturalHeight: 512,
    set src(value) { queueMicrotask(() => photoFailure ? this.onerror?.() : this.onload?.()); }
  }) });
  const audioCalls = [];
  let audioEnabled = true;
  const sound = audio || Object.fromEntries(['unlock', 'drop', 'merge', 'stop', 'setEnabled'].map(method =>
    [method, (...args) => {
      if (method === 'setEnabled') audioEnabled = args[0];
      if (!['drop', 'merge'].includes(method) || audioEnabled) audioCalls.push([method, ...args]);
    }]));
  const sandbox = vm.createContext({ document, window, SuikaPhysics: physics, SuikaArt: art, SuikaSound: sound,
    matchMedia: () => ({ matches: false }), devicePixelRatio: 2, AbortSignal,
    requestAnimationFrame(fn) { const id = ++serial; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    fetch: async () => { if (badConfig) throw Error('missing'); return { ok: true, json: async () => ({}) }; },
    localStorage: { getItem(key) { if (blockedStorage) throw Error('blocked'); return storage.get(key); },
      setItem(key, value) { if (blockedStorage) throw Error('blocked'); storage.set(key, value); } }
  });
  vm.runInContext(source, sandbox);
  await new Promise(resolve => setImmediate(resolve));
  const run = code => vm.runInContext(code, sandbox);
  const event = (code, target = nodes.get('game')) => ({ code, target, repeat: false, preventDefault() {} });
  return { run, nodes, window, frames, storage, event, audioCalls };
}

test('actual merges trigger one sound each; pause, restart and mute control audio', async () => {
  const e = await setup();
  e.nodes.get('primary').listeners.click();
  assert.ok(e.audioCalls.some(c => c[0] === 'unlock'));
  e.run('world.add(0,200,400); world.add(0,221,400); update()');
  assert.deepEqual(e.audioCalls.filter(c => c[0] === 'merge'), [['merge', 1]]);
  e.run('update()'); assert.equal(e.audioCalls.filter(c => c[0] === 'merge').length, 1);
  e.nodes.get('pause').listeners.click(); assert.equal(e.audioCalls.at(-1)[0], 'stop');
  e.nodes.get('sound').listeners.click(); assert.deepEqual(e.audioCalls.at(-1), ['setEnabled', false]);
  e.nodes.get('restart').listeners.click();
  assert.deepEqual(e.audioCalls.slice(-2), [['stop'], ['unlock']]);
});

test('mouse, touch and Space each play exactly one sound per successful drop', async () => {
  for (const input of ['mouse', 'touch', 'keyboard']) {
    const e = await setup(); e.nodes.get('primary').listeners.click();
    if (input === 'keyboard') {
      e.window.listeners.keydown(e.event('Space'));
      e.window.listeners.keydown({ ...e.event('Space'), repeat: true });
      e.window.listeners.keydown(e.event('Space')); // Cooldown rejects another press.
    } else {
      const canvas = e.nodes.get('game');
      const pointer = { pointerId: 1, pointerType: input, button: 0, clientX: 100, preventDefault() {} };
      canvas.listeners.pointerdown(pointer);
      assert.equal(e.audioCalls.filter(c => c[0] === 'drop').length, 0);
      canvas.listeners.pointerup(pointer); canvas.listeners.pointerup(pointer);
      canvas.listeners.pointerdown(pointer); canvas.listeners.pointerup(pointer);
    }
    assert.equal(e.run('world.bodies.length'), 1, input);
    assert.equal(e.audioCalls.filter(c => c[0] === 'drop').length, 1, input);
    e.run('for(let i=0;i<180;i++) update(); drop()');
    assert.equal(e.audioCalls.filter(c => c[0] === 'drop').length, 2, input);
  }
});

test('ready, paused, ended, obstructed and cancelled drops are silent', async () => {
  const e = await setup(); e.run('drop()');
  e.run('resume(); pause(); drop(); state="ended"; drop(); resume()');
  e.run('world.add(current, aim, world.spawnY); drop()');
  const c = e.nodes.get('game');
  c.listeners.pointerdown({ pointerId: 1, button: 0, clientX: 100, preventDefault() {} });
  c.listeners.pointercancel(); c.listeners.pointerup({ pointerId: 1, clientX: 100 });
  assert.equal(e.audioCalls.filter(c => c[0] === 'drop').length, 0);
});

test('sound choice persists across reloads and mutes both drop and merge effects', async () => {
  const e = await setup(); assert.equal(e.nodes.get('sound').textContent, '효과음 켜짐');
  e.nodes.get('sound').listeners.click();
  assert.equal(e.storage.get('minigame-hub.suika.sound-enabled'), 'false');
  const reloaded = await setup({ storage: e.storage });
  assert.equal(reloaded.nodes.get('sound').textContent, '효과음 꺼짐');
  reloaded.run('resume(); drop(); world.add(0,200,400); world.add(0,221,400); update()');
  assert.equal(reloaded.audioCalls.filter(c => ['drop', 'merge'].includes(c[0])).length, 0);
  reloaded.nodes.get('sound').listeners.click();
  const on = await setup({ storage: e.storage });
  assert.equal(on.nodes.get('sound').textContent, '효과음 켜짐');
  on.run('resume(); drop()'); assert.equal(on.audioCalls.filter(c => c[0] === 'drop').length, 1);
  const blocked = await setup({ blockedStorage: true });
  assert.doesNotThrow(() => blocked.nodes.get('sound').listeners.click());
  assert.equal(blocked.nodes.get('sound').textContent, '효과음 꺼짐');
});

test('real audio scheduling failures leave successful drops and physics running', async () => {
  const { createSound } = require('./sound.js');
  const audio = createSound({ createContext: () => ({ state: 'running', currentTime: 0,
    createOscillator() { throw Error('audio device unavailable'); } }) });
  const e = await setup({ audio });
  assert.doesNotThrow(() => e.run('resume(); drop(); for(let i=0;i<180;i++) update(); drop()'));
  assert.equal(e.run('world.bodies.length'), 2); assert.equal(e.run('state'), 'running');
});
test('start, pause, resume and restart preserve or reset the correct state', async () => {
  const e = await setup(); assert.equal(e.run('state'), 'ready'); assert.equal(e.frames.size, 0);
  e.nodes.get('primary').listeners.click(); assert.equal(e.run('state'), 'running');
  e.run('drop(); for (let i=0;i<30;i++) update()');
  const before = e.run('JSON.stringify(world.bodies)'); const time = e.run('world.time');
  e.nodes.get('pause').listeners.click(); assert.equal(e.run('state'), 'paused'); assert.equal(e.frames.size, 0);
  e.run('drop()'); assert.equal(e.run('JSON.stringify(world.bodies)'), before); assert.equal(e.run('world.time'), time);
  // P resumes even when focus remains on the pause button.
  const button = { closest: selector => selector === 'button, a' ? {} : null };
  e.window.listeners.keydown(e.event('KeyP', button)); assert.equal(e.run('state'), 'running');
  assert.equal(e.frames.size, 1); e.nodes.get('restart').listeners.click();
  assert.equal(e.run('world.bodies.length'), 0); assert.equal(e.run('world.score'), 0); assert.equal(e.frames.size, 1);
});
test('drop blocks repeated input until first fruit contacts a support', async () => {
  const e = await setup(); e.run('resume(); drop(); drop()'); assert.equal(e.run('world.bodies.length'), 1);
  e.run('for(let i=0;i<65;i++) update(); drop()'); assert.equal(e.run('world.bodies.length'), 1);
  e.run('for(let i=0;i<110;i++) update(); drop()'); assert.equal(e.run('world.bodies.length'), 2);
});
test('a fruit wedged against the side of the stack cannot leave the next fruit waiting forever', async () => {
  const e = await setup();
  // Narrow fixture pins the larger fruit against the right wall. The cherry settles
  // between it and the left wall at a shallow contact normal (< the support threshold).
  e.run('resume(); world.width=96; world.add(4,58,552); current=0; aim=11; drop(); for(let i=0;i<900;i++) update()');
  assert.equal(e.run('state'), 'running');
  assert.ok(e.run('falling.y < world.floor-falling.radius-20'));
  assert.equal(e.run('falling.supported'), false);
  assert.equal(e.run('canDrop()'), true, 'contact with the stack must permanently release the previous-drop lock');
  const count = e.run('world.bodies.length'); e.run('aim=48; drop()');
  assert.equal(e.run('world.bodies.length'), count + 1);
});
test('touch release maps CSS coordinates and ignores secondary pointers', async () => {
  const e = await setup(); e.run('resume()'); const canvas = e.nodes.get('game');
  const p = (id, x) => ({ pointerId: id, pointerType: 'touch', button: 0, clientX: x, preventDefault() {} });
  canvas.listeners.pointerdown(p(1, 65)); canvas.listeners.pointerdown(p(2, 200));
  canvas.listeners.pointerup(p(2, 200)); assert.equal(e.run('world.bodies.length'), 0);
  canvas.listeners.pointerup(p(1, 65)); assert.equal(e.run('world.bodies.length'), 1);
  assert.equal(e.run('world.bodies[0].x'), 110);
});
test('touch cancellation never drops a fruit', async () => {
  const e = await setup(); e.run('resume()'); const c = e.nodes.get('game');
  c.listeners.pointerdown({ pointerId: 1, button: 0, clientX: 50, preventDefault() {} });
  c.listeners.pointercancel(); c.listeners.pointerup({ pointerId: 1, clientX: 50 });
  assert.equal(e.run('world.bodies.length'), 0);
});
test('keyboard movement clamps to fruit radius and key repeat cannot flood drops', async () => {
  const e = await setup(); e.run('resume()');
  e.window.listeners.keydown(e.event('ArrowLeft'));
  e.run('for(let i=0;i<300;i++) update()');
  assert.equal(e.run('aim'), e.run('config.fruits[current].radius'));
  e.window.listeners.keydown(e.event('Space')); e.window.listeners.keydown({ ...e.event('Space'), repeat: true });
  assert.equal(e.run('world.bodies.length'), 1);
});
test('a real controller merge saves best score and reload reads it', async () => {
  const e = await setup(); e.run('resume(); world.add(0,200,400); world.add(0,221,400); update()');
  assert.equal(e.nodes.get('score').textContent, '3'); assert.equal(e.nodes.get('best').textContent, '3');
  const reloaded = await setup({ storage: e.storage }); assert.equal(reloaded.nodes.get('best').textContent, '3');
});
test('missing config and denied localStorage still permit a full game', async () => {
  const e = await setup({ badConfig: true, blockedStorage: true });
  assert.equal(e.run('state'), 'ready'); assert.ok(e.nodes.get('config-note').textContent);
  e.run('resume(); world.score=10; saveBest()'); assert.equal(e.run('best'), 10);
});
test('game over disables drops, stops scheduling and permits replay', async () => {
  const e = await setup(); e.run('resume(); world.ended=true; update(); frame(1000)');
  assert.equal(e.run('state'), 'ended'); assert.equal(e.nodes.get('pause').disabled, true);
  e.run('drop()'); assert.equal(e.run('world.bodies.length'), 0);
  e.nodes.get('primary').listeners.click(); assert.equal(e.run('state'), 'running');
  assert.equal(e.run('world.ended'), false);
});
test('blur pauses and high-DPI rendering uses logical board coordinates', async () => {
  const e = await setup(); e.run('resume(); draw()');
  assert.equal(e.nodes.get('game').width, 880); assert.equal(e.nodes.get('game').height, 1240);
  e.window.listeners.blur(); assert.equal(e.run('state'), 'paused'); assert.equal(e.frames.size, 0);
});
test('failed photos show a notice and names while the game remains playable', async () => {
  const e = await setup({ photoFailure: true });
  assert.equal(e.run('state'), 'ready');
  assert.match(e.nodes.get('config-note').textContent, /사진 11개/);
  e.run('resume(); drop(); for(let i=0;i<180;i++) update(); draw()');
  assert.equal(e.run('state'), 'running'); assert.equal(e.run('world.bodies.length'), 1);
});
test('catalog entry and all local game page assets resolve in the static web root', () => {
  const path = require('node:path');
  const web = path.resolve(__dirname, '../..');
  const games = JSON.parse(fs.readFileSync(path.join(web, 'data/games.json'), 'utf8'));
  const entry = games.find(g => g.id === 'suika');
  assert.equal(entry.title, 'Suika Merge'); assert.equal(entry.status, 'available');
  assert.equal(entry.path, 'games/suika/');
  assert.ok(fs.existsSync(path.join(web, entry.path, 'index.html')));
  assert.ok(fs.existsSync(path.join(web, entry.thumbnail)));
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  for (const [, asset] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) {
    assert.ok(fs.existsSync(path.resolve(__dirname, asset)), asset);
  }
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'game-config.json'), 'utf8'));
  assert.deepEqual(physics.configure(config), physics.configure());
});
