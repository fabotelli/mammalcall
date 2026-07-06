// main.js
// Wiring layer: loads the manifest, owns app state, and connects the engine,
// audio, storage, and UI modules. This is the only module that imports all
// the others, keeping the core logic decoupled.

import * as store from './storage.js';
import * as audio from './audio.js';
import * as ui from './ui.js';
import { Game, MODES } from './engine.js';
import { packProgress } from './spaced-repetition.js';

const state = {
  manifest: null,
  assets: null,
  packsById: {},
  progress: store.load(),
  game: null,
  timer: null
};

async function boot() {
  ui.initScreens();
  const res = await fetch('data/manifest.json');
  state.manifest = await res.json();
  state.assets = state.manifest.assets;
  state.manifest.packs.forEach((p) => {
    state.packsById[p.id] = p;
    // Precompute image URLs onto species for the UI.
    p.species.forEach((s) => { s._imageUrl = `${state.assets.imageDir}/${s.image}`; });
  });

  bindChrome();
  goHome();
}

function bindChrome() {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav;
      if (nav === 'home') goHome();
      else if (nav === 'stats') goStats();
      else if (nav === 'credits') goCredits();
    });
  });
  document.querySelector('#reset-btn').addEventListener('click', () => {
    if (confirm('Reset all MammalCall progress and high scores?')) {
      state.progress = store.reset();
      goStats();
    }
  });
}

const progressFor = (pack) => packProgress(pack.species.map((s) => s.id), state.progress.records);

function goHome() {
  stopTimer();
  audio.stop();
  ui.stopVisualizer();
  ui.renderHome(state.manifest.packs, state.progress.records, progressFor, {
    onStart: startGame
  });
  ui.showScreen('home');
}

function goStats() {
  stopTimer();
  audio.stop();
  ui.stopVisualizer();
  ui.renderStats(
    state.manifest.packs, state.progress.records, progressFor,
    state.progress.totals, state.progress.highScores
  );
  ui.showScreen('stats');
}

async function goCredits() {
  stopTimer();
  audio.stop();
  ui.stopVisualizer();
  const names = {};
  state.manifest.packs.forEach((p) => p.species.forEach((s) => { names[s.id] = s.commonName; }));
  if (!state.credits) {
    try {
      const res = await fetch('data/credits.json');
      state.credits = res.ok ? await res.json() : {};
    } catch (e) { state.credits = {}; }
  }
  ui.renderCredits(state.credits, names);
  ui.showScreen('credits');
}

function startGame(packId, modeKey) {
  const pack = state.packsById[packId];
  const mode = MODES[modeKey];
  state.game = new Game({
    pack,
    records: state.progress.records,
    mode: modeKey,
    onState: (snap) => ui.updateHud(snap, mode)
  });
  state.activePackId = packId;
  ui.showScreen('game');
  ui.startVisualizer();
  ui.setTimerLimit(mode.timeLimit || 8);
  ui.updateHud(state.game.snapshot(), mode);

  document.querySelector('#play-btn').onclick = () => playCurrent();
  document.querySelector('#hint-btn').onclick = () => ui.showHint(state.game.current.species);
  nextQuestion();
}

function nextQuestion() {
  const mode = state.game.mode;
  const q = state.game.nextQuestion();
  ui.renderQuestion(q, mode, { onAnswer: submitAnswer });
  ui.setTimer(mode.timed ? null : null);   // hidden until the call plays
  playCurrent().then(() => {
    if (mode.timed) startTimer();
  });
}

async function playCurrent() {
  if (!state.game || !state.game.current) return;
  const info = await audio.play(state.game.current.species, state.assets.audioDir);
  const badge = document.querySelector('#synth-badge');
  badge.classList.toggle('hidden', !info.synthetic);
}

function submitAnswer(chosenId) {
  stopTimer();
  const mode = state.game.mode;
  const result = state.game.answer(chosenId);
  if (!result) return;
  finishRound(result, mode);
}

function finishRound(result, mode) {
  ui.setTimer(null);
  state.progress.totals.answered += 1;
  if (result.correct) state.progress.totals.correct += 1;

  // Challenge mode high score is tracked per pack.
  if (mode.id === 'challenge') {
    const snap = state.game.snapshot();
    const prev = state.progress.highScores[state.activePackId] || 0;
    if (snap.score > prev) state.progress.highScores[state.activePackId] = snap.score;
  }
  store.save(state.progress);

  const buttons = ui.revealAnswer(result, mode, result.correctSpecies.fact);
  buttons.replayBtn.onclick = () => playCurrent();
  buttons.nextBtn.onclick = () => nextQuestion();
}

// ---- Timer for challenge mode ----------------------------------------------
function startTimer() {
  const limit = state.game.mode.timeLimit || 8;
  const start = performance.now();
  stopTimer();
  state.timer = requestAnimationFrame(function tick(now) {
    const elapsed = (now - start) / 1000;
    const frac = 1 - elapsed / limit;
    if (frac <= 0) {
      ui.setTimer(0);
      onTimeout();
      return;
    }
    ui.setTimer(frac);
    state.timer = requestAnimationFrame(tick);
  });
}

function stopTimer() {
  if (state.timer) { cancelAnimationFrame(state.timer); state.timer = null; }
}

function onTimeout() {
  stopTimer();
  const mode = state.game.mode;
  const result = state.game.timeout();
  if (result) finishRound(result, mode);
}

boot();
