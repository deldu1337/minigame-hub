'use strict';
const { World, configure, clamp } = SuikaPhysics;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const ui = Object.fromEntries(['score', 'best', 'next', 'next-name', 'overlay', 'overlay-title',
  'message', 'primary', 'pause', 'restart', 'fruit-list', 'config-note'].map(id => [id, document.getElementById(id)]));
const recordKey = 'minigame-hub.suika.best-score';
const step = 1 / 120;
const sound = globalThis.SuikaSound;
const soundButton = document.getElementById('sound');
const soundKey = 'minigame-hub.suika.sound-enabled';
let soundEnabled = true;
try { soundEnabled = localStorage.getItem(soundKey) !== 'false'; } catch { /* Default ON for this session. */ }
sound?.setEnabled(soundEnabled, false); // Restore without creating audio before a user gesture.
function soundLabel() {
  soundButton.setAttribute('aria-pressed', String(soundEnabled));
  soundButton.textContent = soundEnabled ? '효과음 켜짐' : '효과음 꺼짐';
}
soundLabel();
soundButton.addEventListener('click', () => {
  soundEnabled = !soundEnabled; sound?.setEnabled(soundEnabled);
  try { localStorage.setItem(soundKey, String(soundEnabled)); } catch { /* Keep session setting. */ }
  soundLabel();
});
let config, world, state = 'loading', current = 0, next = 0, aim = 220;
let best = 0, last = null, accumulator = 0, cooldown = 0, falling = null;
let particles = [], bursts = [], keys = new Set(), pointer = null, frameId = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { const n = Number(localStorage.getItem(recordKey)); if (Number.isFinite(n) && n > 0) best = n; } catch { /* Session best remains available. */ }

function saveBest() {
  if (world.score <= best) return;
  best = world.score;
  try { localStorage.setItem(recordKey, String(best)); } catch { /* Storage may be blocked. */ }
}
function randomLevel() { return Math.floor(Math.random() * config.spawnLevels); }
function circle(c, x, y, r, fill) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); }
function fruit(c, level, x, y, radius, angle = 0) {
  SuikaArt.draw(c, config.fruits[level], level, x, y, radius, angle);
}
function hud() {
  ui.score.textContent = world.score.toLocaleString(); ui.best.textContent = best.toLocaleString();
  ui['next-name'].textContent = config.fruits[next].name;
  const c = ui.next.getContext('2d'); c.clearRect(0, 0, 72, 72); fruit(c, next, 36, 36, 25);
}
function overlay(title, message, action) {
  ui['overlay-title'].textContent = title; ui.message.textContent = message;
  ui.primary.textContent = action; ui.primary.disabled = false; ui.overlay.hidden = false;
}
function reset() {
  sound?.stop();
  world = new World(config); current = randomLevel(); next = randomLevel(); aim = 220;
  particles = []; bursts = []; cooldown = 0; falling = null; hud();
}
function resume() {
  sound?.unlock();
  state = 'running'; keys.clear(); last = null; accumulator = 0;
  ui.overlay.hidden = true; ui.pause.disabled = false; ui.restart.disabled = false;
  ui.pause.textContent = '일시정지'; canvas.focus({ preventScroll: true });
  scheduleFrame();
}
function pause() {
  if (state !== 'running') return;
  sound?.stop();
  state = 'paused'; keys.clear(); pointer = null; last = null; accumulator = 0;
  ui.pause.textContent = '재개'; overlay('잠깐 쉬어 가요', '준비가 되면 이어서 플레이하세요.', '게임 재개');
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null; draw();
}
function canDrop() {
  return state === 'running' && cooldown <= 0 && (!falling ||
    !world.bodies.includes(falling) || falling.hasLanded);
}
function drop() {
  if (!canDrop()) return;
  const r = config.fruits[current].radius;
  aim = clamp(aim, r, world.width - r);
  // A blocked mouth must trigger the overflow rule rather than spawn overlapping circles.
  if (world.bodies.some(b => Math.hypot(b.x - aim, b.y - world.spawnY) < b.radius + r + 1)) return;
  falling = world.add(current, aim, world.spawnY); current = next; next = randomLevel();
  sound?.drop();
  cooldown = config.dropInterval; hud();
}
function update() {
  const axis = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
  const r = config.fruits[current].radius;
  aim = clamp(aim + axis * 320 * step, r, world.width - r);
  cooldown = Math.max(0, cooldown - step); world.step(step);
  for (const event of world.events) {
    sound?.merge(event.level);
    bursts.push({ ...event, life: .65 });
    if (!reducedMotion) for (let i = 0; i < 9; i++) {
      const angle = Math.random() * Math.PI * 2;
      particles.push({ x: event.x, y: event.y, vx: Math.cos(angle) * 90, vy: Math.sin(angle) * 90, life: .55, color: event.color });
    }
  }
  particles = particles.filter(p => (p.life -= step) > 0);
  bursts = bursts.filter(p => (p.life -= step) > 0);
  for (const p of particles) { p.x += p.vx * step; p.y += p.vy * step; p.vy += 160 * step; }
  if (world.events.length) { saveBest(); hud(); }
  if (world.ended) {
    state = 'ended'; keys.clear(); pointer = null; saveBest(); hud(); ui.pause.disabled = true;
    overlay('한 상자 가득, 잘했어요!', '이번 점수 ' + world.score.toLocaleString() + ' · 다시 수박에 도전해 보세요.', '다시 플레이');
    ui.primary.focus({ preventScroll: true });
  }
}
function draw() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(world.width * dpr), h = Math.round(world.height * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const background = ctx.createLinearGradient(0, 0, 0, world.height);
  background.addColorStop(0, '#fff6e3'); background.addColorStop(1, '#ede5bf');
  ctx.fillStyle = background; ctx.fillRect(0, 0, world.width, world.height);
  ctx.fillStyle = '#ffffff45'; ctx.fillRect(10, 0, 9, world.floor);
  ctx.fillStyle = '#d2b17b25'; ctx.fillRect(423, 0, 7, world.floor);
  for (let y = 150; y < world.floor; y += 100) { ctx.fillStyle = '#ffffff20'; ctx.fillRect(0, y, world.width, 35); }
  const danger = world.bodies.some(b => b.overflow > 0);
  ctx.strokeStyle = danger ? '#db5262' : '#bd9d7e'; ctx.lineWidth = 2;
  ctx.setLineDash([7, 6]); ctx.beginPath(); ctx.moveTo(0, world.line); ctx.lineTo(440, world.line); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = danger ? '#bf3c4f' : '#9c8269'; ctx.font = '11px system-ui';
  ctx.fillText(danger ? '상자가 가득 찼어요! 합성을 서두르세요' : '과일이 이 선 아래에 머물도록 해 주세요', 14, world.line + 18);
  ctx.fillStyle = '#c4a273'; ctx.fillRect(0, world.floor, world.width, 30);
  ctx.fillStyle = '#f5dfaa'; ctx.fillRect(0, world.floor, world.width, 5);
  if (state === 'running' || state === 'ready') {
    const r = config.fruits[current].radius;
    const x = clamp(aim, r, 440 - r);
    let target = world.floor - r;
    for (const b of world.bodies) {
      const dx = b.x - x, reach = b.radius + r;
      if (Math.abs(dx) < reach) target = Math.min(target, b.y - Math.sqrt(reach * reach - dx * dx));
    }
    ctx.globalAlpha = canDrop() ? .8 : .3;
    ctx.setLineDash([4, 7]); ctx.strokeStyle = '#728558'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, world.spawnY); ctx.lineTo(x, Math.max(world.spawnY, target)); ctx.stroke(); ctx.setLineDash([]);
    fruit(ctx, current, x, world.spawnY, r); ctx.globalAlpha = 1;
    ctx.fillStyle = '#769161'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(canDrop() ? 'DROP' : 'WAIT', x, 9); ctx.textAlign = 'start';
  }
  for (const b of world.bodies) fruit(ctx, b.level, b.x, b.y, b.radius, b.angle);
  for (const p of particles) { ctx.globalAlpha = p.life / .55; circle(ctx, p.x, p.y, 3, p.color); }
  for (const b of bursts) {
    const progress = 1 - b.life / .65;
    ctx.globalAlpha = 1 - progress;
    if (!reducedMotion) {
      ctx.strokeStyle = b.color; ctx.lineWidth = 3 * (1 - progress);
      ctx.beginPath(); ctx.arc(b.x, b.y, b.radius * (.7 + progress * .6), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#6c6339';
    ctx.fillText('+' + b.points, b.x, b.y - 20 - (reducedMotion ? 0 : progress * 35));
  }
  ctx.textAlign = 'start';
  ctx.globalAlpha = 1;
}
function frame(time) {
  frameId = null;
  if (state === 'running') {
    if (last !== null) accumulator += Math.min((time - last) / 1000, .08);
    last = time;
    while (accumulator >= step && state === 'running') { accumulator -= step; update(); }
  } else last = null;
  draw(); if (state === 'running') scheduleFrame();
}
function scheduleFrame() { if (frameId === null) frameId = requestAnimationFrame(frame); }
function locate(event) {
  const rect = canvas.getBoundingClientRect();
  const r = config.fruits[current].radius;
  aim = clamp((event.clientX - rect.left) * 440 / rect.width, r, 440 - r);
}
canvas.addEventListener('pointerdown', event => {
  if (state !== 'running' || event.button !== 0 || pointer !== null) return;
  sound?.unlock();
  event.preventDefault(); canvas.focus({ preventScroll: true }); pointer = event.pointerId;
  canvas.setPointerCapture(pointer); locate(event);
});
canvas.addEventListener('pointermove', event => {
  if (state === 'running' && (event.pointerType === 'mouse' || pointer === event.pointerId)) locate(event);
});
canvas.addEventListener('pointerup', event => {
  if (pointer !== event.pointerId) return;
  pointer = null; if (state === 'running') { locate(event); drop(); }
});
for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, () => { pointer = null; });
window.addEventListener('keydown', event => {
  if (event.target.closest('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return;
  sound?.unlock();
  if (['KeyP', 'Escape'].includes(event.code) && !event.repeat) {
    event.preventDefault();
    if (state === 'running') pause(); else if (state === 'paused') resume();
    return;
  }
  if (event.target.closest('button, a')) return;
  if (['ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  if (state !== 'running') return;
  if (event.code === 'Space' && !event.repeat) drop();
  if (event.code.startsWith('Arrow')) keys.add(event.code);
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('pagehide', () => { pause(); if (world) saveBest(); });
window.addEventListener('resize', () => { if (world && ctx) draw(); });
ui.primary.addEventListener('click', () => { if (state !== 'paused') reset(); resume(); });
ui.pause.addEventListener('click', () => { if (state === 'paused') resume(); else pause(); });
ui.restart.addEventListener('click', () => { reset(); resume(); });

async function init() {
  if (!ctx) { overlay('게임을 실행할 수 없습니다', 'Canvas를 지원하는 브라우저를 사용해 주세요.', '실행 불가'); ui.primary.disabled = true; return; }
  let data;
  try {
    const response = await fetch('game-config.json', { signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw new Error('config'); data = await response.json();
  } catch { ui['config-note'].textContent = '설정을 불러오지 못해 기본 설정으로 실행합니다.'; }
  config = configure(data);
  ui.message.textContent = '과일 사진을 불러오는 중입니다.';
  const photoResults = await SuikaArt.preload();
  const missingPhotos = photoResults.filter(result => !result.ok).length;
  if (missingPhotos) ui['config-note'].textContent +=
    (ui['config-note'].textContent ? ' ' : '') + '사진 ' + missingPhotos + '개를 불러오지 못해 과일 이름으로 표시합니다.';
  reset(); state = 'ready';
  config.fruits.forEach((f, level) => {
    const li = document.createElement('li'), icon = document.createElement('canvas'); icon.width = icon.height = 80;
    icon.setAttribute('aria-hidden', 'true'); fruit(icon.getContext('2d'), level, 40, 40, 30);
    const label = document.createElement('span'); label.textContent = f.name;
    const points = document.createElement('small'); points.textContent = f.score + ' PT';
    li.append(icon, label, points); ui['fruit-list'].append(li);
  });
  overlay('수박을 만들어 볼까요?', '같은 과일 두 개를 만나게 해 주세요.', '게임 시작');
  draw();
}
init();
