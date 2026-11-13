const canvas = document.querySelector('#game');
const context = canvas.getContext('2d');
const width = canvas.width;
const height = canvas.height;
const ui = Object.fromEntries([
  'elapsed', 'best', 'difficulty', 'overlay', 'overlay-label', 'overlay-title',
  'overlay-message', 'primary', 'pause', 'restart', 'bullet-speed', 'bullet-interval'
].map((id) => [id, document.getElementById(id)]));

const configRanges = {
  playerSpeed: [1, 2000],
  bulletSpeed: [1, 2000],
  bulletSpawnInterval: [100, 60000],
  difficultyIncreaseInterval: [1, 3600],
  maxBullets: [1, 500]
};
const recordKey = 'minigame-hub.dodge.best-seconds';
const player = { x: width / 2, y: height / 2, radius: 11 };
const bulletRadius = 6;
const step = 1 / 120;
const directions = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right'
};
const keys = new Set();
const pointers = new Map();
let config;
let state = 'loading';
let bullets = [];
let best = readBest();
let elapsed = 0;
let spawnTime = 0;
let level = 1;
let frameId = null;
let previousTime = null;
let accumulator = 0;

async function loadConfig() {
  const response = await fetch('game-config.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('설정 파일을 불러올 수 없습니다.');
  const data = await response.json();
  for (const [name, [min, max]] of Object.entries(configRanges)) {
    const value = data?.[name];
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(name + ' 값은 ' + min + '~' + max + ' 사이의 정수여야 합니다.');
    }
  }
  return data;
}

function readBest() {
  try {
    const value = Number(localStorage.getItem(recordKey));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function saveBest() {
  best = Math.max(best, readBest(), elapsed);
  try {
    localStorage.setItem(recordKey, String(best));
  } catch {
    // Keep the session record when browser storage is unavailable.
  }
}

function clearInput() {
  keys.clear();
  pointers.clear();
}

function stopLoop() {
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  previousTime = null;
  accumulator = 0;
  clearInput();
}

function updateHud() {
  ui.elapsed.textContent = elapsed.toFixed(1) + '초';
  ui.best.textContent = Math.max(best, elapsed).toFixed(1) + '초';
  ui.difficulty.textContent = 'LV ' + String(level).padStart(2, '0');
}

function showOverlay(label, title, message, action) {
  ui['overlay-label'].textContent = label;
  ui['overlay-title'].textContent = title;
  ui['overlay-message'].textContent = message;
  ui.primary.textContent = action;
  ui.overlay.hidden = false;
}

async function prepareRun(startImmediately) {
  if (state === 'loading' && startImmediately) return;
  if (elapsed > 0) saveBest();
  stopLoop();
  state = 'loading';
  ui.primary.disabled = true;
  ui.pause.disabled = true;
  ui.restart.disabled = true;
  ui['bullet-speed'].textContent = '—';
  ui['bullet-interval'].textContent = '—';
  showOverlay('LOADING / 확인 중', '살아남기', '게임 설정을 불러오는 중입니다.', '게임 시작');
  try {
    if (!context) throw new Error('Canvas를 지원하는 브라우저가 필요합니다.');
    config = await loadConfig();
    ui['bullet-speed'].textContent = config.bulletSpeed + ' px/s';
    ui['bullet-interval'].textContent = config.bulletSpawnInterval + ' ms';
  } catch (error) {
    state = 'error';
    const message = error instanceof SyntaxError ? '설정 파일의 JSON 형식이 올바르지 않습니다.' : error.message;
    showOverlay('CONFIG ERROR / 설정 오류', '게임을 시작할 수 없습니다', message, '다시 확인');
    ui.primary.disabled = !context;
    return;
  }

  if (startImmediately && !document.hidden && document.hasFocus()) {
    resetRun();
    run();
    return;
  }
  state = 'ready';
  resetRun();
  showOverlay('READY / 대기 중', '살아남기', '키보드 또는 터치 방향키로 이동하세요.', '게임 시작');
  ui.primary.disabled = false;
}

function resetRun() {
  player.x = width / 2;
  player.y = height / 2;
  bullets = [];
  elapsed = 0;
  spawnTime = 0;
  level = 1;
  updateHud();
  draw();
}

function run() {
  state = 'running';
  ui.overlay.hidden = true;
  ui.pause.disabled = false;
  ui.restart.disabled = false;
  ui.pause.textContent = '일시정지';
  canvas.focus({ preventScroll: true });
  frameId = requestAnimationFrame(frame);
}

function pause(focusAction = true) {
  if (state !== 'running') return;
  stopLoop();
  state = 'paused';
  ui.pause.textContent = '재개';
  ui.primary.disabled = false;
  showOverlay('PAUSED / 일시정지', '일시정지', '준비가 되면 이어서 플레이하세요.', '게임 재개');
  if (focusAction) ui.primary.focus({ preventScroll: true });
}

function finishRun() {
  stopLoop();
  state = 'ended';
  saveBest();
  ui.pause.disabled = true;
  ui.primary.disabled = false;
  showOverlay('GAME OVER / 종료', '게임 종료', '생존 시간 ' + elapsed.toFixed(1) + '초', '다시 플레이');
  ui.primary.focus({ preventScroll: true });
}

function movePlayer(delta) {
  const active = new Set([...pointers.values()]);
  for (const key of keys) active.add(directions[key]);

  const horizontal = Number(active.has('right')) - Number(active.has('left'));
  const vertical = Number(active.has('down')) - Number(active.has('up'));
  const distance = config.playerSpeed * delta / (Math.hypot(horizontal, vertical) || 1);
  player.x = Math.max(player.radius, Math.min(width - player.radius, player.x + horizontal * distance));
  player.y = Math.max(player.radius, Math.min(height - player.radius, player.y + vertical * distance));
}

function createAimedBullet(position, target, speed) {
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return null;
  return { x: position.x, y: position.y, vx: dx * speed / distance, vy: dy * speed / distance };
}

function spawnBullet(speedFactor) {
  if (bullets.length >= config.maxBullets) return;
  const edgePosition = Math.random();
  const candidates = [
    { x: 0, y: edgePosition * height },
    { x: width, y: edgePosition * height },
    { x: edgePosition * width, y: 0 },
    { x: edgePosition * width, y: height }
  ];
  const speed = config.bulletSpeed * speedFactor;
  const safeDistance = player.radius + bulletRadius + speed * 0.2;
  const safeEdges = candidates.filter(({ x, y }) => Math.hypot(x - player.x, y - player.y) >= safeDistance);
  // At high configured speeds, use the farthest edge if none offer the usual warning time.
  const position = safeEdges.length
    ? safeEdges[Math.floor(Math.random() * safeEdges.length)]
    : candidates.reduce((farthest, edge) => Math.hypot(edge.x - player.x, edge.y - player.y) >
      Math.hypot(farthest.x - player.x, farthest.y - player.y) ? edge : farthest);
  // Aim once at launch. Later player movement does not change this velocity.
  const bullet = createAimedBullet(position, player, speed);
  if (bullet) bullets.push(bullet);
}

function hitsPlayer(offsetX, offsetY, dx, dy) {
  const radius = player.radius + bulletRadius;
  // Check the closest approach over the step, even if the circles pass between frames.
  const motionSquared = dx * dx + dy * dy;
  const fraction = motionSquared
    ? Math.max(0, Math.min(1, -(offsetX * dx + offsetY * dy) / motionSquared))
    : 0;
  return (offsetX + dx * fraction) ** 2 + (offsetY + dy * fraction) ** 2 <= radius ** 2;
}

function update(delta) {
  const oldX = player.x;
  const oldY = player.y;
  movePlayer(delta);
  const playerDX = player.x - oldX;
  const playerDY = player.y - oldY;
  elapsed += delta;
  level = 1 + Math.floor(elapsed / config.difficultyIncreaseInterval);
  // The factor rises from 1 toward 2 as the level increases.
  const difficultyFactor = 2 - 1 / level;
  const interval = config.bulletSpawnInterval / (1000 * difficultyFactor);
  spawnTime += delta;

  for (const bullet of bullets) {
    const dx = bullet.vx * delta;
    const dy = bullet.vy * delta;
    const collision = hitsPlayer(
      bullet.x - oldX, bullet.y - oldY, dx - playerDX, dy - playerDY
    );
    bullet.x += dx;
    bullet.y += dy;
    if (collision) {
      finishRun();
      return;
    }
  }

  bullets = bullets.filter(({ x, y }) =>
    x >= -bulletRadius && x <= width + bulletRadius && y >= -bulletRadius && y <= height + bulletRadius
  );
  if (spawnTime >= interval) {
    spawnTime -= interval;
    spawnBullet(difficultyFactor);
  }
}

function circle(x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function draw() {
  context.fillStyle = '#101811';
  context.fillRect(0, 0, width, height);
  context.strokeStyle = '#263627';
  context.beginPath();
  for (let x = 25; x < width; x += 25) {
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let y = 25; y < height; y += 25) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
  context.fillStyle = '#ff618b';
  for (const bullet of bullets) circle(bullet.x, bullet.y, bulletRadius);
  context.fillStyle = '#cbff55';
  circle(player.x, player.y, player.radius);
  context.fillStyle = '#f2ffd8';
  circle(player.x, player.y, 3);
}

function frame(time) {
  frameId = null;
  if (state !== 'running') return;
  if (previousTime !== null) accumulator += Math.min((time - previousTime) / 1000, 0.1);
  previousTime = time;
  while (accumulator >= step && state === 'running') {
    accumulator -= step;
    update(step);
  }
  draw();
  updateHud();
  if (state === 'running') frameId = requestAnimationFrame(frame);
}

ui.primary.addEventListener('click', () => {
  if (state === 'paused') run();
  else prepareRun(true);
});
ui.pause.addEventListener('click', () => {
  if (state === 'paused') run();
  else pause();
});
ui.restart.addEventListener('click', () => prepareRun(true));

window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && !event.repeat) {
    if (state === 'running') pause();
    else if (state === 'paused') run();
  }
  if (state === 'running' && Object.hasOwn(directions, event.code)) {
    event.preventDefault();
    keys.add(event.code);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => pause(false));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause(false);
});
window.addEventListener('pagehide', () => {
  pause(false);
  if (elapsed > 0) saveBest();
});

for (const button of document.querySelectorAll('[data-direction]')) {
  button.addEventListener('pointerdown', (event) => {
    if (state !== 'running' || event.button !== 0) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.direction);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, (event) => pointers.delete(event.pointerId));
  }
}

updateHud();
if (context) draw();
prepareRun(false);
