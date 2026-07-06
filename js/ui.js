// ui.js
// All DOM rendering for the deblur game plus the win-screen call visualizer.
// It stays decoupled from the game logic — main.js passes in the round data
// and callbacks.

import { getAnalyser } from './audio.js';

const el = (sel) => document.querySelector(sel);
const screens = {};
let vizRAF = null;

export function initScreens() {
  ['home', 'game', 'win', 'credits'].forEach((id) => { screens[id] = el(`#screen-${id}`); });
}

export function showScreen(name) {
  Object.entries(screens).forEach(([id, node]) => node.classList.toggle('active', id === name));
}

export function setHomeStat(text) {
  el('#home-stat').textContent = text || '';
}

// ---- Game screen ------------------------------------------------------------
// Render the progress dots. total steps, `done` completed, `current` active.
export function renderProgress(total, done, current) {
  const box = el('#progress-dots');
  box.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const dot = document.createElement('span');
    dot.className = 'dot' + (i < done ? ' done' : '') + (i === current ? ' current' : '');
    // The last dot is the identify step — mark it distinctly.
    if (i === total - 1) dot.classList.add('final');
    box.appendChild(dot);
  }
}

export function setImageBlur(px) {
  el('#mammal-img').style.filter = `blur(${px}px)`;
}

export function setImage(url) {
  const img = el('#mammal-img');
  img.src = url;
}

// Render one question. onAnswer(index, tileEl) is called on click.
export function renderQuestion(q, handlers) {
  el('#q-cat').textContent = q.category;
  el('#q-text').textContent = q.text;
  const box = el('#answer-tiles');
  box.innerHTML = '';
  el('#feedback').classList.add('hidden');
  q.options.forEach((opt, i) => {
    const tile = document.createElement('button');
    tile.className = 'tile';
    tile.textContent = opt;
    tile.addEventListener('click', () => handlers.onAnswer(i, tile));
    box.appendChild(tile);
  });
}

export function markWrong(tileEl) {
  tileEl.classList.add('wrong');
  tileEl.disabled = true;
}

export function markCorrect(tileEl) {
  tileEl.classList.add('correct');
  // lock the whole set so the revealed answer can't be re-clicked
  el('#answer-tiles').querySelectorAll('.tile').forEach((t) => { t.disabled = true; });
}

export function flashFeedback(text, good) {
  const fb = el('#feedback');
  fb.textContent = text;
  fb.className = 'feedback ' + (good ? 'good' : 'bad');
}

// ---- Win screen -------------------------------------------------------------
export function showWin(species, imageUrl, handlers) {
  el('#win-img').src = imageUrl;
  el('#win-img').style.filter = 'none';
  el('#win-name').textContent = `It's the ${species.commonName}!`;
  el('#win-fact').textContent = species.fact || '';
  el('#hear-btn').onclick = handlers.onHear;
  el('#again-btn').onclick = handlers.onAgain;
  showScreen('win');
}

// ---- Win-screen call visualizer --------------------------------------------
export function startVisualizer() {
  const canvas = el('#viz');
  canvas.classList.remove('hidden');
  const ctx = canvas.getContext('2d');
  const analyser = getAnalyser();
  const data = new Uint8Array(analyser.frequencyBinCount);
  const draw = () => {
    vizRAF = requestAnimationFrame(draw);
    analyser.getByteTimeDomainData(data);
    const w = canvas.width = canvas.clientWidth;
    const h = canvas.height = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#4ade80';
    ctx.beginPath();
    const slice = w / data.length;
    for (let i = 0; i < data.length; i++) {
      const y = (data[i] / 128) * (h / 2);
      i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * slice, y);
    }
    ctx.stroke();
  };
  draw();
}

export function stopVisualizer() {
  if (vizRAF) { cancelAnimationFrame(vizRAF); vizRAF = null; }
  el('#viz').classList.add('hidden');
}

// ---- Credits ----------------------------------------------------------------
// CC-BY / BY-SA / BY-NC all require crediting the creator and license; this is
// how MammalCall meets that for both photos and calls. `names` maps id -> name.
export function renderCredits(targetSel, credits, names) {
  const box = el(targetSel);
  box.innerHTML = '';
  const ids = Object.keys(credits).filter((k) => !k.startsWith('_'))
    .sort((a, b) => (names[a] || a).localeCompare(names[b] || b));
  if (!ids.length) { box.innerHTML = '<p class="credits-intro">No data.</p>'; return; }
  ids.forEach((id) => {
    const c = credits[id];
    const row = document.createElement('div');
    row.className = 'credit-row';
    const link = c.url ? `<a href="${c.url}" target="_blank" rel="noopener">${c.source}</a>` : c.source;
    row.innerHTML = `
      <span class="credit-species">${names[id] || c.commonName || id}</span>
      <span class="credit-meta">${c.author || 'Unknown'} · ${c.license || ''} · ${link}</span>`;
    box.appendChild(row);
  });
}
