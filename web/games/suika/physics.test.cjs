// Run: node --test web/games/suika/physics.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { World, configure } = require('./physics.js');
const dt = 1 / 120;
function advance(w, seconds) { for (let i = 0; i < seconds / dt; i++) w.step(dt); }
test('invalid and partial config safely use bounded defaults', () => {
  const c = configure({ gravity: null, maxFallSpeed: Infinity, restitution: 2, spawnLevels: 1.5, fruits: [{ radius: 900, score: -2 }] });
  assert.equal(c.gravity, 1943.5); assert.equal(c.maxFallSpeed, 1235); assert.equal(c.restitution, .06);
  assert.equal(c.spawnLevels, 5); assert.equal(c.fruits[0].radius, 11);
  assert.equal(c.fruits.length, 11); assert.equal(configure(null).gravity, 1943.5);
});
test('gravity, wall and floor constraints remain finite over 30 seconds', () => {
  const w = new World(); const b = w.add(0, 20, 50, -300);
  advance(w, .2); assert.ok(b.y > 50); advance(w, 30);
  assert.ok(b.x >= b.radius && b.x <= w.width - b.radius);
  assert.ok(Math.abs(b.y + b.radius - w.floor) < .1);
  assert.ok(Math.abs(b.vy) < 10);
});
test('same fruit merges exactly once and awards next-level score', () => {
  const w = new World(); w.add(0, 200, 500); w.add(0, 221, 500); w.step(dt);
  assert.equal(w.bodies.length, 1); assert.equal(w.bodies[0].level, 1);
  assert.equal(w.score, 3); assert.ok(w.bodies[0].vy >= 0);
});
test('different levels collide without merging', () => {
  const w = new World(); w.add(0, 200, 600); w.add(1, 220, 600); advance(w, 2);
  assert.equal(w.bodies.length, 2); assert.equal(w.score, 0);
  const [a, b] = w.bodies;
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius - .1);
});
test('a merged fruit can chain into the next level', () => {
  const w = new World(); w.add(0, 200, 550); w.add(0, 221, 550); w.add(1, 210, 525);
  advance(w, .6); assert.equal(w.bodies.length, 1); assert.equal(w.bodies[0].level, 2); assert.equal(w.score, 9);
});
test('watermelon pair clears and awards 132 points', () => {
  const w = new World(); w.add(10, 116, 540); w.add(10, 320, 540); w.step(dt);
  assert.equal(w.bodies.length, 0); assert.equal(w.score, 132);
});
test('new falling fruit above line does not immediately end the game', () => {
  const w = new World(); w.add(0, 200, 48); advance(w, 1);
  assert.equal(w.ended, false);
});
test('continuous supported overflow ends only after grace and timeout', () => {
  const w = new World(); w.floor = 120; w.add(1, 200, 104);
  advance(w, 2.8); assert.equal(w.ended, false);
  advance(w, .5); assert.equal(w.ended, true);
});
test('clearing overflow resets its continuous timer', () => {
  const w = new World(); w.floor = 120; const b = w.add(1, 200, 104);
  advance(w, 2.5); assert.ok(b.overflow > 0);
  w.floor = 650; b.y = 400; w.step(dt); assert.equal(b.overflow, 0);
});
test('dense mixed stack stays bounded without explosive merge velocities', () => {
  const w = new World();
  for (let i = 0; i < 90; i++) w.add(i % 5, 30 + (i * 71) % 380, 200 + (i % 9) * 45);
  // Keep simulating to audit the solver even after a normal game-over condition.
  for (let i = 0; i < 3600; i++) {
    w.ended = false; w.step(dt);
    for (const b of w.bodies) {
      assert.ok([b.x,b.y,b.vx,b.vy,b.angle,b.omega].every(Number.isFinite));
      assert.ok(b.x >= b.radius - .01 && b.x <= w.width - b.radius + .01);
      assert.ok(b.y + b.radius <= w.floor + .01);
      assert.ok(Math.hypot(b.vx,b.vy) < 1800);
    }
  }
  let overlap = 0;
  for (let i = 0; i < w.bodies.length; i++) for (let j = i + 1; j < w.bodies.length; j++) {
    const a = w.bodies[i], b = w.bodies[j];
    overlap = Math.max(overlap, a.radius + b.radius - Math.hypot(a.x-b.x,a.y-b.y));
  }
  assert.ok(overlap < 2, `residual overlap ${overlap}`);
});
test('only the upper circle is supported by a circle below it', () => {
  const w = new World(); const top = w.add(0, 200, 300); const bottom = w.add(1, 200, 326);
  w.step(dt); assert.equal(top.supported, true); assert.equal(bottom.supported, false);
  bottom.y = 400; w.step(dt); assert.equal(top.supported, false);
});
test('floor friction converts horizontal sliding into visible rotation', () => {
  const w = new World(); const b = w.add(2, 150, w.floor - 23, 150);
  advance(w, .5); assert.ok(b.x > 150); assert.ok(Math.abs(b.angle) > .3);
  assert.ok(Math.abs(b.vx - b.omega * b.radius) < 5);
});
test('first floor contact stays recorded after a rebound loses current support', () => {
  const w = new World(); const b = w.add(0, 220, w.floor-13, 0, 1000);
  w.step(dt);
  assert.equal(b.hasLanded, true);
  assert.equal(b.supported, false);
  assert.ok(b.vy < 0);
});
test('merge grows smoothly without injecting upward velocity', () => {
  const w = new World(); w.add(3, 190, 500); w.add(3, 249, 500); w.step(dt);
  const b = w.bodies[0]; assert.ok(b.radius >= 30 && b.radius < 31); assert.equal(b.targetRadius, 38);
  assert.ok(b.vy >= 0); advance(w, .2); assert.equal(b.radius, 38);
});
test('travel over the same distance is about 30 percent faster at short and full drops', () => {
  function flight(config, distance) {
    const w = new World(config); w.floor = 5000; const b = w.add(0, 220, w.spawnY);
    let steps = 0;
    while (b.y - w.spawnY < distance && steps++ < 1000) w.step(dt);
    return { time: w.time, speed: b.vy };
  }
  const old = configure({ gravity: 1150, maxFallSpeed: 950 });
  const measurements = [];
  for (const distance of [100, 250, 536, 1000]) {
    const before = flight(old, distance), after = flight(configure(), distance);
    const rate = before.time / after.time;
    assert.ok(rate >= 1.27 && rate <= 1.33, `distance ${distance}: speed ratio ${rate}`);
    measurements.push({ distance, before: +before.time.toFixed(4), after: +after.time.toFixed(4), ratio: +rate.toFixed(3) });
  }
  console.log('drop measurements:', JSON.stringify(measurements));
});
test('smallest fruit at maximum fall speed contacts a different stationary fruit without tunneling', () => {
  for (const xOffset of [-15, 0, 15]) {
    const w = new World(); const bottom = w.add(1, 220, w.floor - 16);
    const top = w.add(0, 220 + xOffset, bottom.y - 100, 0, w.config.maxFallSpeed);
    let collided = false;
    for (let i = 0; i < 30; i++) {
      w.step(dt);
      if (Math.hypot(top.x-bottom.x,top.y-bottom.y) < 28 && top.vy < 800) collided = true;
      assert.ok(Math.hypot(top.x-bottom.x,top.y-bottom.y) >= top.radius+bottom.radius-.15,
        'fruit must separate at contact; rolling around the side is allowed');
    }
    assert.ok(collided); assert.equal(w.bodies.length, 2);
  }
});
test('faster floor impact rebounds no higher than before', () => {
  function bounce(config) {
    const w = new World(config); const b = w.add(0, 220, w.spawnY);
    let hit = false, rise = 0;
    for (let i = 0; i < 240; i++) {
      w.step(dt);
      if (b.supported || b.vy < 0) hit = true;
      if (hit) rise = Math.max(rise, w.floor - b.radius - b.y);
    }
    return rise;
  }
  const before = bounce(configure({ gravity: 1150, maxFallSpeed: 950, restitution: .08 }));
  const after = bounce(configure());
  assert.ok(after <= before + .2); assert.ok(after < 3);
});
