/* Independent circle solver. Units: pixels, seconds, mass proportional to area. */
(function (root) {
  'use strict';
  const fruits = [
    ['체리', 11, '#df5260', 1], ['딸기', 16, '#f27b81', 3],
    ['포도', 18, '#aa7bd4', 6], ['귤', 30, '#efb04d', 10],
    ['감', 38, '#ef8c4b', 15], ['사과', 47, '#e65c53', 21],
    ['배', 58, '#edd57b', 28], ['복숭아', 70, '#f4b0bb', 36],
    ['파인애플', 84, '#eac64e', 45], ['멜론', 99, '#a8cc70', 55],
    ['수박', 119, '#62b980', 66]
  ].map(([name, radius, color, score]) => ({ name, radius, color, score }));
  const defaults = { gravity: 1943.5, maxFallSpeed: 1235, restitution: 0.06, friction: 0.28,
    dropInterval: 0.5, overflowSeconds: 2, spawnGrace: 1.1,
    spawnLevels: 5, iterations: 16, mergeDuration: 0.16, fruits };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function configure(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const config = { ...defaults };
    const ranges = { gravity: [200, 3200], maxFallSpeed: [400, 1600], restitution: [0, 0.35], friction: [0, 1],
      dropInterval: [0.3, 2], overflowSeconds: [1, 5], spawnGrace: [0.8, 3],
      spawnLevels: [1, 5], iterations: [8, 24], mergeDuration: [0.08, 0.3] };
    for (const [key, [low, high]] of Object.entries(ranges)) {
      const v = data[key];
      if (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high &&
        (!['spawnLevels', 'iterations'].includes(key) || Number.isInteger(v))) config[key] = v;
    }
    config.fruits = fruits.map((f, i) => {
      const item = data.fruits?.[i];
      return { ...f,
        radius: Number.isFinite(item?.radius) && item.radius >= f.radius * 0.85 && item.radius <= f.radius * 1.15 ? item.radius : f.radius,
        score: Number.isInteger(item?.score) && item.score >= 0 && item.score <= 10000 ? item.score : f.score };
    });
    return config;
  }
  class World {
    constructor(config = configure()) {
      this.config = config; this.bodies = []; this.time = 0; this.score = 0;
      this.width = 440; this.floor = 590; this.line = 100; this.spawnY = 43; this.height = 620; this.serial = 0;
      this.events = []; this.ended = false;
    }
    add(level, x, y, vx = 0, vy = 0) {
      const radius = this.config.fruits[level].radius;
      const body = { id: ++this.serial, level, radius, x: clamp(x, radius, this.width - radius),
        y, vx, vy, angle: 0, omega: 0, targetRadius: radius, born: this.time, overflow: 0,
        supported: false, hasLanded: false };
      this.bodies.push(body); return body;
    }
    bounds(b) {
      if (b.x < b.radius) { b.x = b.radius; b.vx = Math.max(0, -b.vx * this.config.restitution); }
      if (b.x > this.width - b.radius) { b.x = this.width - b.radius; b.vx = Math.min(0, -b.vx * this.config.restitution); }
      if (b.y >= this.floor - b.radius - 0.02) {
        b.hasLanded = true;
        b.y = this.floor - b.radius; b.supported = true;
        if (b.vy > 0) b.vy = b.vy > 35 ? -b.vy * this.config.restitution : 0;
        // Contact friction exchanges translation and spin, instead of freezing lateral motion.
        const slip = b.vx - b.omega * b.radius;
        const change = clamp(-slip / 3, -this.config.friction * 9, this.config.friction * 9);
        b.vx += change; b.omega -= 2 * change / b.radius;
      }
    }
    step(dt) {
      if (this.ended) return;
      this.events = [];
      if (!Number.isFinite(dt) || dt <= 0) return;
      // Bound travel to less than half the smallest radius: fast fruit cannot skip contacts.
      const minRadius = Math.min(this.config.fruits[0].radius, ...this.bodies.map(b => b.radius));
      const speed = this.bodies.reduce((v, b) => Math.max(v, Math.hypot(b.vx, b.vy)), 0);
      const count = Math.max(2, Math.ceil((speed + this.config.gravity * dt) * dt / (minRadius * .45)));
      for (let i = 0; i < count && !this.ended; i++) this.substep(dt / count);
    }
    substep(dt) {
      this.time += dt;
      for (const b of this.bodies) {
        b.supported = false;
        if (b.radius < b.targetRadius) {
          b.radius = Math.min(b.targetRadius, b.radius + b.growthRate * dt);
        }
        b.vy = Math.min(this.config.maxFallSpeed, b.vy + this.config.gravity * dt);
        b.vx *= Math.exp(-0.12 * dt); b.omega *= Math.exp(-0.7 * dt);
        b.x += b.vx * dt; b.y += b.vy * dt; b.angle += b.omega * dt;
        this.bounds(b);
      }
      const removed = new Set(); const merges = [];
      for (let pass = 0; pass < this.config.iterations; pass++) {
        for (let i = 0; i < this.bodies.length; i++) {
          const a = this.bodies[i]; if (removed.has(a)) continue;
          for (let j = i + 1; j < this.bodies.length; j++) {
            const b = this.bodies[j]; if (removed.has(b)) continue;
            const dx = b.x - a.x, dy = b.y - a.y;
            const distance = Math.hypot(dx, dy), reach = a.radius + b.radius;
            if (distance > reach) continue;
            // First contact completes a drop even when the fruit rolls, bounces or
            // wedges at a shallow angle. Unlike current support, this stays latched.
            a.hasLanded = true; b.hasLanded = true;
            if (a.level === b.level && pass === 0) {
              removed.add(a); removed.add(b); merges.push([a, b]); break;
            }
            const nx = distance > 0.0001 ? dx / distance : 1;
            const ny = distance > 0.0001 ? dy / distance : 0;
            const ia = 1 / (a.radius * a.radius), ib = 1 / (b.radius * b.radius), sum = ia + ib;
            const push = Math.max(0, reach - distance - 0.02) * 0.85 / sum;
            a.x -= nx * push * ia; a.y -= ny * push * ia;
            b.x += nx * push * ib; b.y += ny * push * ib;
            if (ny > 0.3) a.supported = true;
            if (ny < -0.3) b.supported = true;
            const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (relative < 0) {
              const impulse = -(1 + (relative < -40 ? this.config.restitution : 0)) * relative / sum;
              a.vx -= impulse * ia * nx; a.vy -= impulse * ia * ny;
              b.vx += impulse * ib * nx; b.vy += impulse * ib * ny;
              const tangent = (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx - a.omega * a.radius - b.omega * b.radius;
              const friction = clamp(-tangent / (3 * sum), -impulse * this.config.friction, impulse * this.config.friction);
              a.vx -= friction * ia * -ny; a.vy -= friction * ia * nx;
              b.vx += friction * ib * -ny; b.vy += friction * ib * nx;
              a.omega -= 2 * friction * ia / a.radius;
              b.omega -= 2 * friction * ib / b.radius;
            }
          }
        }
        for (const b of this.bodies) if (!removed.has(b)) this.bounds(b);
      }
      this.bodies = this.bodies.filter(b => !removed.has(b));
      for (const [a, b] of merges) {
        const level = a.level + 1, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        const points = this.config.fruits[Math.min(level, 10)].score * (level === 11 ? 2 : 1);
        this.score += points; this.events.push({ x, y, radius: this.config.fruits[Math.min(level, 10)].radius,
          color: this.config.fruits[Math.min(level, 10)].color, points, level });
        if (level < 11) {
          // Preserve mass-weighted momentum; never inject an upward merge impulse.
          const mass = a.radius ** 2 + b.radius ** 2;
          const merged = this.add(level, x, y, (a.vx * a.radius ** 2 + b.vx * b.radius ** 2) / mass,
            (a.vy * a.radius ** 2 + b.vy * b.radius ** 2) / mass);
          merged.angle = (a.angle + b.angle) / 2;
          merged.omega = (a.omega + b.omega) * 0.35;
          merged.radius = Math.max(a.radius, b.radius);
          merged.growthRate = (merged.targetRadius - merged.radius) / this.config.mergeDuration;
        }
      }
      // New larger circles are separated on following fixed steps, without velocity kicks.
      for (const b of this.bodies) {
        this.bounds(b);
        const danger = b.y - b.radius < this.line && b.supported &&
          this.time - b.born > this.config.spawnGrace;
        b.overflow = danger ? b.overflow + dt : 0;
        if (b.overflow >= this.config.overflowSeconds) this.ended = true;
      }
    }
  }
  const api = { World, configure, defaults, clamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SuikaPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
