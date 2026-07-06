// ui.js
// All DOM rendering and the canvas visualizer. Talks to the engine through the
// callbacks passed in from main.js; it does not import the engine directly so
// the two stay swappable.

import { getAnalyser } from './audio.js';
import { MAX_MASTERY } from './spaced-repetition.js';

const el = (sel) => document.querySelector(sel);
const screens = {};
let vizRAF = null;

export function initScreens() {
  ['home', 'game', 'stats', 'credits'].forEach((id) => { screens[id] = el(`#screen-${id}`); });
}

export function showScreen(name) {
  Object.entries(screens).forEach(([id, node]) => {
    node.classList.toggle('active', id === name);
  });
}

// ---- Home / pack list -------------------------------------------------------
export function renderHome(packs, records, progressFor, handlers) {
  const list = el('#pack-list');
  list.innerHTML = '';
  packs.forEach((pack) => {
    const prog = progressFor(pack);
    const card = document.createElement('div');
    card.className = 'pack-card';
    card.innerHTML = `
      <div class="pack-emoji">${pack.emoji || '🐾'}</div>
      <div class="pack-body">
        <h3>${pack.name}</h3>
        <div class="pack-meta">${pack.species.length} species · ${prog.masteredCount} mastered</div>
        <div class="bar"><div class="bar-fill" style="width:${prog.completion}%"></div></div>
        <div class="pack-modes">
          <button data-mode="learn">Learn</button>
          <button data-mode="quiz">Quiz</button>
          <button data-mode="challenge">Challenge</button>
        </div>
      </div>`;
    card.querySelectorAll('.pack-modes button').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onStart(pack.id, btn.dataset.mode));
    });
    list.appendChild(card);
  });
}

// ---- Credits ----------------------------------------------------------------
// Renders audio attribution from data/credits.json. CC-BY / CC-BY-SA / CC-BY-NC
// all require crediting the recordist and naming the license, so this view is
// how MammalCall meets that obligation. `speciesName` maps id -> common name.
export function renderCredits(credits, speciesName) {
  const box = el('#credits-list');
  box.innerHTML = '';
  const ids = Object.keys(credits).sort((a, b) =>
    (speciesName[a] || a).localeCompare(speciesName[b] || b));
  if (!ids.length) {
    box.innerHTML = '<p class="credits-intro">No attribution data found.</p>';
    return;
  }
  ids.forEach((id) => {
    const c = credits[id];
    const row = document.createElement('div');
    row.className = 'credit-row';
    const name = speciesName[id] || c.commonName || id;
    const link = c.url
      ? `<a href="${c.url}" target="_blank" rel="noopener">${c.source}</a>`
      : c.source;
    row.innerHTML = `
      <span class="credit-species">${name}</span>
      <span class="credit-meta">${c.author || 'Unknown'} · ${c.license || ''} · ${link}</span>`;
    box.appendChild(row);
  });
}

// ---- Game screen ------------------------------------------------------------
export function renderQuestion(question, mode, handlers) {
  el('#mode-label').textContent = mode.name;
  el('#feedback').className = 'feedback hidden';
  el('#feedback').innerHTML = '';
  el('#hint-btn').classList.toggle('hidden', !mode.hints);
  el('#hint-btn').disabled = false;

  const tiles = el('#answer-tiles');
  tiles.className = `answer-tiles cols-${Math.min(question.choices.length, 3)}`;
  tiles.innerHTML = '';
  question.choices.forEach((sp) => {
    const tile = document.createElement('button');
    tile.className = 'tile';
    tile.dataset.id = sp.id;
    tile.innerHTML = `
      <span class="tile-img">${imageMarkup(sp)}</span>
      <span class="tile-name">${sp.commonName}</span>`;
    tile.addEventListener('click', () => handlers.onAnswer(sp.id));
    tiles.appendChild(tile);
  });
}

// Real image if it loads, otherwise an emoji chip. onerror swaps to fallback.
function imageMarkup(sp) {
  const src = sp._imageUrl;
  return `<img alt="${sp.commonName}" src="${src}"
    onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'emoji-fallback',textContent:'${sp.emoji || '🐾'}'}))" />`;
}

export function revealAnswer(result, mode, factForCorrect) {
  const tiles = el('#answer-tiles');
  tiles.querySelectorAll('.tile').forEach((tile) => {
    tile.disabled = true;
    const id = tile.dataset.id;
    if (id === result.correctSpecies.id) tile.classList.add('correct');
    else if (result.chosenSpecies && id === result.chosenSpecies.id) tile.classList.add('incorrect');
  });
  const fb = el('#feedback');
  fb.className = `feedback ${result.correct ? 'good' : 'bad'}`;
  const head = result.correct ? '✓ Correct!' : (result.timedOut ? "⏱ Time's up!" : '✗ Not quite');
  fb.innerHTML = `
    <div class="fb-head">${head} <strong>${result.correctSpecies.commonName}</strong>
      <em>${result.correctSpecies.scientificName}</em></div>
    <div class="fb-fact">${factForCorrect}</div>
    <div class="fb-actions">
      <button id="replay-btn" class="ghost">▶ Replay call</button>
      <button id="next-btn" class="primary">Next →</button>
    </div>`;
  el('#hint-btn').disabled = true;
  return { replayBtn: el('#replay-btn'), nextBtn: el('#next-btn') };
}

export function showHint(species) {
  const fb = el('#feedback');
  fb.className = 'feedback hint';
  fb.innerHTML = `<div class="fb-fact">💡 Difficulty ${species.difficulty} · scientific name starts with
    “${species.scientificName[0]}”. Listen for the shape of the call.</div>`;
}

export function updateHud(snap, mode) {
  el('#hud-score').classList.toggle('hidden', !mode.scored);
  el('#hud-score .val').textContent = snap.score;
  el('#hud-streak .val').textContent = snap.streak;
  el('#hud-acc .val').textContent = `${snap.accuracy}%`;
}

// ---- Timer ring (challenge mode) -------------------------------------------
export function setTimer(fraction) {
  const ring = el('#timer-ring');
  ring.classList.toggle('hidden', fraction == null);
  if (fraction == null) return;
  ring.style.setProperty('--frac', Math.max(0, fraction));
  el('#timer-ring .timer-num').textContent = Math.ceil(fraction * (ring.dataset.limit || 8));
}

export function setTimerLimit(limit) {
  el('#timer-ring').dataset.limit = limit;
}

// ---- Visualizer -------------------------------------------------------------
export function startVisualizer() {
  const canvas = el('#viz');
  const ctx2d = canvas.getContext('2d');
  const analyser = getAnalyser();
  const bins = analyser.frequencyBinCount;
  const data = new Uint8Array(bins);

  function draw() {
    vizRAF = requestAnimationFrame(draw);
    const w = canvas.width = canvas.clientWidth * devicePixelRatio;
    const h = canvas.height = canvas.clientHeight * devicePixelRatio;
    analyser.getByteFrequencyData(data);
    ctx2d.clearRect(0, 0, w, h);
    const bars = 48;
    const step = Math.floor(bins / bars);
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      let sum = 0;
      for (let j = 0; j < step; j++) sum += data[i * step + j];
      const v = (sum / step) / 255;
      const bh = Math.max(2, v * h * 0.9);
      const hue = 150 + i * 2;
      ctx2d.fillStyle = `hsl(${hue} 70% ${40 + v * 25}%)`;
      ctx2d.fillRect(i * bw + 1, (h - bh) / 2, bw - 2, bh);
    }
  }
  if (!vizRAF) draw();
}

export function stopVisualizer() {
  if (vizRAF) { cancelAnimationFrame(vizRAF); vizRAF = null; }
  const canvas = el('#viz');
  if (canvas) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

// ---- Stats screen -----------------------------------------------------------
export function renderStats(packs, records, progressFor, totals, highScores) {
  const overall = el('#overall-stats');
  const acc = totals.answered ? Math.round((totals.correct / totals.answered) * 100) : 0;
  overall.innerHTML = `
    <div class="stat"><span class="num">${totals.answered}</span><span>calls heard</span></div>
    <div class="stat"><span class="num">${acc}%</span><span>accuracy</span></div>
    <div class="stat"><span class="num">${totalMastered(packs, records)}</span><span>mastered</span></div>`;

  const container = el('#species-progress');
  container.innerHTML = '';
  packs.forEach((pack) => {
    const prog = progressFor(pack);
    const hs = highScores[pack.id] || 0;
    const section = document.createElement('div');
    section.className = 'stat-pack';
    section.innerHTML = `<h3>${pack.emoji} ${pack.name}
      <small>${prog.completion}% · high score ${hs}</small></h3>`;
    const grid = document.createElement('div');
    grid.className = 'species-grid';
    pack.species.forEach((sp) => {
      const rec = records[sp.id];
      const m = rec ? rec.mastery : 0;
      const row = document.createElement('div');
      row.className = 'species-row';
      row.innerHTML = `
        <span class="sp-emoji">${sp.emoji || '🐾'}</span>
        <span class="sp-name">${sp.commonName}</span>
        <span class="stars">${'★'.repeat(m)}${'☆'.repeat(MAX_MASTERY - m)}</span>`;
      grid.appendChild(row);
    });
    section.appendChild(grid);
    container.appendChild(section);
  });
}

function totalMastered(packs, records) {
  let n = 0;
  packs.forEach((p) => p.species.forEach((s) => {
    if (records[s.id] && records[s.id].mastery >= MAX_MASTERY) n += 1;
  }));
  return n;
}
