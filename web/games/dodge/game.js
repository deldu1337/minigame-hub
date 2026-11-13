const canvas = document.querySelector('#game');
const context = canvas.getContext('2d');
const width = canvas.width;
const height = canvas.height;
const ui = Object.fromEntries([
  'elapsed', 'best', 'difficulty', 'bullet-count', 'overlay', 'overlay-label', 'overlay-title',
  'overlay-message', 'primary', 'pause', 'restart', 'bullet-speed', 'bullet-interval'
].map((id) => [id, document.getElementById(id)]));

const configRanges = {
  playerSpeed: [1, 2000],
  bulletSpeed: [1, 2000],
  bulletSpawnInterval: [100, 60000],
  difficultyIncreaseInterval: [1, 3600],
  maxBullets: [1, 500],
  playerRadius: [2, 30],
  bulletRadius: [2, 20],
  minReactionTime: [100, 1000],
  aimSpreadDegrees: [0, 30],
  initialBullets: [0, 500],
  bulletIncreaseInterval: [100, 60000],
  bulletSpeedVariation: [0, 50]
};
const recordKey = 'minigame-hub.dodge.best-seconds';
const player = { x: width / 2, y: height / 2, radius: 6 };
let bulletRadius = 2;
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

let edgeQueue = [];
let shotCount = 0;
let backgroundImage = null;
let backgroundRequest = 0;

async function loadBackground() {
  const request = ++backgroundRequest;
  let image = null;
  let objectURL;
  try {
    const response = await fetch('assets/background/background.png', { cache: 'no-store' });
    if (response.ok) {
      objectURL = URL.createObjectURL(await response.blob());
      image = new Image();
      image.src = objectURL;
      await image.decode();
    }
  } catch {
    image = null;
  } finally {
    if (objectURL) URL.revokeObjectURL(objectURL);
  }
  if (request !== backgroundRequest) return;
  backgroundImage = image;
  if (context && state !== 'running') draw();
}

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
  if (data.initialBullets > data.maxBullets) {
    throw new Error('initialBullets 값은 maxBullets 이하여야 합니다.');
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

function getTargetBulletCount() {
  if (!config) return 0;
  return Math.min(config.maxBullets, config.initialBullets + Math.floor(elapsed * 1000 / config.bulletIncreaseInterval));
}

function updateHud() {
  // Cached pages from earlier versions may not include this optional counter.
  if (ui['bullet-count']) {
    ui['bullet-count'].textContent = bullets.length + ' / ' + getTargetBulletCount();
  }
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
    player.radius = config.playerRadius;
    bulletRadius = config.bulletRadius;
    void loadBackground();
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
  edgeQueue = [];
  shotCount = 0;
  if (config) {
    for (let index = 0; index < config.initialBullets; index++) spawnBullet();
  }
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

function createAimedBullet(position, target, speed, angleOffset = 0) {
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return null;
  const cosine = Math.cos(angleOffset);
  const sine = Math.sin(angleOffset);
  return {
    x: position.x, y: position.y,
    vx: (dx * cosine - dy * sine) * speed / distance,
    vy: (dx * sine + dy * cosine) * speed / distance
  };
}

function spawnBullet() {
  if (bullets.length >= config.maxBullets) return;
  if (edgeQueue.length === 0) {
    edgeQueue = [0, 1, 2, 3];
    for (let index = edgeQueue.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [edgeQueue[index], edgeQueue[swapIndex]] = [edgeQueue[swapIndex], edgeQueue[index]];
    }
  }
  const candidates = [
    { x: 0, y: Math.random() * height },
    { x: width, y: Math.random() * height },
    { x: Math.random() * width, y: 0 },
    { x: Math.random() * width, y: height }
  ];
  const variation = config.bulletSpeedVariation / 100;
  const speed = config.bulletSpeed * (1 + (Math.random() * 2 - 1) * variation);
  const safeDistance = player.radius + bulletRadius + speed * config.minReactionTime / 1000;
  let queueIndex = edgeQueue.findIndex((edge) =>
    Math.hypot(candidates[edge].x - player.x, candidates[edge].y - player.y) >= safeDistance
  );
  if (queueIndex === -1) {
    // Use a far endpoint on pending edges before skipping an unsafe shot.
    for (const edge of edgeQueue) {
      const position = candidates[edge];
      if (edge < 2) position.y = player.y < height / 2 ? height - bulletRadius : bulletRadius;
      else position.x = player.x < width / 2 ? width - bulletRadius : bulletRadius;
    }
    queueIndex = edgeQueue.findIndex((edge) =>
      Math.hypot(candidates[edge].x - player.x, candidates[edge].y - player.y) >= safeDistance
    );
  }
  if (queueIndex === -1) return;
  const [edge] = edgeQueue.splice(queueIndex, 1);
  const position = candidates[edge];
  // Two crossing shots, one exact shot, then one spread shot. No homing.
  const pattern = shotCount % 4;
  const target = pattern < 2
    ? { x: width * (0.15 + Math.random() * 0.7), y: height * (0.15 + Math.random() * 0.7) }
    : { x: player.x, y: player.y };
  const angleOffset = pattern === 3
    ? (Math.random() * 2 - 1) * config.aimSpreadDegrees * Math.PI / 180 : 0;
  const bullet = createAimedBullet(position, target, speed, angleOffset);
  if (bullet) {
    bullets.push(bullet);
    shotCount++;
  }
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
  // Increase the population rather than accelerating every shot over time.
  const populationFactor = getTargetBulletCount() / Math.max(1, config.initialBullets);
  const interval = config.bulletSpawnInterval / (1000 * Math.max(1, populationFactor));
  spawnTime = Math.min(interval, spawnTime + delta);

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
  if (spawnTime >= interval && bullets.length < getTargetBulletCount()) {
    spawnTime -= interval;
    spawnBullet();
  }
}

function circle(x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function draw() {
  context.fillStyle = '#101828';
  context.fillRect(0, 0, width, height);
  if (backgroundImage) {
    const scale = Math.max(width / backgroundImage.naturalWidth, height / backgroundImage.naturalHeight);
    const imageWidth = backgroundImage.naturalWidth * scale;
    const imageHeight = backgroundImage.naturalHeight * scale;
    context.drawImage(backgroundImage, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    context.fillStyle = 'rgba(8, 16, 30, 0.38)';
    context.fillRect(0, 0, width, height);
  }
  context.strokeStyle = 'rgba(104, 133, 170, 0.12)';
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
  context.fillStyle = '#ff805e';
  for (const bullet of bullets) circle(bullet.x, bullet.y, bulletRadius);
  context.fillStyle = '#64f5d2';
  circle(player.x, player.y, player.radius);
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
