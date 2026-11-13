const engineLabels = { javascript: 'JAVASCRIPT', 'unity-webgl': 'UNITY WEBGL' };

async function loadCatalog() {
  const response = await fetch('data/games.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Catalog request failed');
  const games = await response.json();
  if (!Array.isArray(games) || !games.every(isGame)) {
    throw new Error('Invalid catalog');
  }
  return games;
}

function isGame(game) {
  return game && ['id', 'title', 'description', 'path', 'version', 'thumbnail'].every(
    (field) => typeof game[field] === 'string' && game[field].trim()
  ) && Object.hasOwn(engineLabels, game.engine) &&
    ['available', 'coming-soon'].includes(game.status);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createGameCard(game) {
  const card = element('article', 'card');
  card.dataset.status = game.status;
  const image = document.createElement('img');
  image.src = game.thumbnail;
  image.alt = '';
  image.width = 640;
  image.height = 480;
  image.loading = 'lazy';
  const media = element('div', 'card-media');
  media.append(image);
  const available = game.status === 'available';
  const action = element(available ? 'a' : 'button', 'button', available ? '게임 플레이 →' : '준비 중');
  if (available) {
    action.href = game.path.endsWith('/') ? game.path : game.path + '/';
    action.setAttribute('aria-label', game.title + ' 플레이');
  } else {
    action.type = 'button';
    action.disabled = true;
  }
  const body = element('div', 'card-body');
  body.append(
    element('p', 'card-meta', available ? '바로 플레이' : '출시 예정'),
    element('h3', '', game.title),
    element('p', 'card-description', game.description),
    action
  );
  card.append(media, body);
  return card;
}

async function showCatalog() {
  const status = document.querySelector('#catalog-status');
  try {
    const games = await loadCatalog();
    document.querySelector('#catalog').replaceChildren(...games.map(createGameCard));
    status.textContent = '등록된 게임이 없습니다.';
    status.hidden = games.length > 0;
  } catch {
    status.textContent = '게임 목록을 불러올 수 없습니다. 잠시 후 새로고침해 주세요.';
  }
}

async function showRelease() {
  const fields = {
    version: '서비스 버전',
    commit: 'Git Commit SHA',
    environment: '배포 환경',
    deployed_at: '배포 시각'
  };
  try {
    const response = await fetch('data/release.json', { cache: 'no-store' });
    if (!response.ok) return;
    const release = await response.json();
    const items = Object.entries(fields);
    if (!release || !items.every(([key]) => typeof release[key] === 'string' && release[key].trim())) return;

    const details = document.querySelector('#release-data');
    details.replaceChildren(...items.flatMap(([key, label]) => [
      element('dt', '', label), element('dd', '', release[key])
    ]));
    details.hidden = false;
    document.querySelector('#release-status').hidden = true;
  } catch {
    // The default message covers unavailable or malformed release information.
  }
}

showCatalog();
showRelease();
