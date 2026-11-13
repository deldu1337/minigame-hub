const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assets, createRenderer } = require('./fruit-art.js');
const { World } = require('./physics.js');

function fakeImages(mode = 'ok') {
  const created = [];
  return { created, factory() {
    const image = { naturalWidth: 512, naturalHeight: 512,
      set src(value) {
        this.path = value;
        if (mode !== 'hang') queueMicrotask(() => mode === 'error' ? this.onerror?.() : this.onload?.());
      }
    };
    created.push(image); return image;
  } };
}
function recordingContext() {
  const calls = [];
  const context = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });
  return { calls, context };
}
test('all eleven local WebP photos have alpha and documented commercial reuse conditions', () => {
  const sources = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets/fruit-sources.json'), 'utf8'));
  const credits = fs.readFileSync(path.join(__dirname, 'assets/credits.html'), 'utf8');
  assert.equal(assets.length, 11); assert.equal(sources.length, 11);
  let total = 0;
  for (const asset of assets) {
    const buffer = fs.readFileSync(path.join(__dirname, asset.src)); total += buffer.length;
    assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
    assert.ok(buffer.includes(Buffer.from('ALPH')), `${asset.id} requires an alpha channel`);
    const record = sources.find(s => s.id === asset.id);
    assert.ok(record && record.commercialUse && record.editing && record.redistribution);
    assert.ok(record.sourcePage.startsWith('https://'));
    assert.ok(['commons.wikimedia.org', 'www.pexels.com'].includes(new URL(record.sourcePage).hostname));
    assert.ok(record.originalUrl && record.author && record.licenseUrl && record.acquiredAt && record.changes);
    assert.equal(record.bytes, buffer.length); assert.equal(record.bodyRadiusRatio, asset.bodyRadiusRatio);
    assert.ok(credits.includes(record.licenseUrl));
    if (record.shareAlike) assert.ok(record.attributionRequired);
  }
  assert.ok(total < 300 * 1024, `photo budget exceeded: ${total}`);
});
test('preload caches each photo once and renderer follows the unchanged circle center and rotation', async () => {
  const images = fakeImages(), renderer = createRenderer({ createImage: images.factory });
  const pending = renderer.preload(); assert.equal(renderer.preload(), pending);
  const results = await pending; assert.ok(results.every(r => r.ok)); assert.equal(images.created.length, 11);
  const w = new World(), b = w.add(6, 210, 300); b.angle = .7;
  const before = JSON.stringify(b), { calls, context } = recordingContext();
  renderer.draw(context, w.config.fruits[6], 6, b.x, b.y, b.radius, b.angle);
  assert.deepEqual(calls.slice(0, 3), [['save'], ['translate', 210, 300], ['rotate', .7]]);
  const draw = calls.find(c => c[0] === 'drawImage'), size = b.radius / assets[6].bodyRadiusRatio;
  assert.ok(draw); assert.equal(draw[1], images.created[6]);
  assert.deepEqual(draw.slice(2), [-size/2, -size/2, size, size]);
  assert.equal(JSON.stringify(b), before); assert.equal(calls.at(-1)[0], 'restore');
  assert.ok(!calls.some(c => ['arc', 'clip', 'bezierCurveTo', 'ellipse'].includes(c[0])), 'photos must not be clipped or replaced by vector fruit');
});
test('load failures use the correct fruit name and never substitute illustrations', async () => {
  const images = fakeImages('error'), renderer = createRenderer({ createImage: images.factory });
  const result = await renderer.preload(); assert.ok(result.every(r => !r.ok));
  const { calls, context } = recordingContext(); renderer.draw(context, { name: '파인애플' }, 8, 50, 70, 84, .5);
  assert.equal(calls.find(c => c[0] === 'fillText')[1], '파인애플');
  assert.ok(!calls.some(c => ['drawImage', 'arc', 'ellipse', 'bezierCurveTo'].includes(c[0])));
  assert.ok(images.created.every(i => i.onload === null && i.onerror === null));
});
test('hung downloads time out and do not block startup indefinitely', async () => {
  const images = fakeImages('hang'), renderer = createRenderer({ createImage: images.factory, timeoutMs: 10 });
  const result = await renderer.preload(); assert.equal(result.length, 11); assert.ok(result.every(r => !r.ok));
  assert.ok(images.created.every(i => i.onload === null && i.onerror === null));
});
test('image construction errors resolve as unavailable photos', async () => {
  const renderer = createRenderer({ createImage() { throw Error('image API unavailable'); } });
  const result = await renderer.preload(); assert.ok(result.every(r => !r.ok));
});
