// main.js
// Wiring layer for the deblur guessing game: loads data, owns the round state,
// and connects game.js, audio.js and ui.js.

import * as audio from './audio.js';
import * as ui from './ui.js';
import { DeblurGame, BLUR_STEPS } from './game.js';

const WINS_KEY = 'mammalcall_wins';
const ADVANCE_MS = 850;   // pause after a correct trivia answer before the next

const state = {
  manifest: null,
  assets: null,
  game: null,
  round: null,
  step: 0,
  correct: 0,      // trivia questions answered correctly (drives the blur)
  lastId: null,
  wins: 0,
  credits: null,
  imageCredits: null,
};

async function boot() {
  ui.initScreens();
  const [mRes, tRes] = await Promise.all([
    fetch('data/manifest.json'),
    fetch('data/trivia.json'),
  ]);
  state.manifest = await mRes.json();
  state.assets = state.manifest.assets;
  const trivia = await tRes.json();

  state.manifest.packs.forEach((p) => p.species.forEach((s) => {
    s._imageUrl = `${state.assets.imageDir}/${s.image}`;
  }));
  state.game = new DeblurGame(state.manifest, trivia);
  state.wins = Number(localStorage.getItem(WINS_KEY) || 0);

  bindChrome();
  goHome();
}

function bindChrome() {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.nav === 'home') goHome();
      else if (btn.dataset.nav === 'credits') goCredits();
    });
  });
  document.querySelector('#start-btn').addEventListener('click', startRound);
  document.querySelector('#call-btn').addEventListener('click', playCall);
}

// Play the mystery animal's call. Safe to call from a click / from startRound
// (which itself runs inside the Start button's click), so the audio context
// unlocks. Returns quietly if there's no round yet.
async function playCall() {
  if (!state.round) return;
  await audio.play(state.round.species, state.assets.audioDir);
}

function goHome() {
  audio.stop();
  ui.stopVisualizer();
  ui.setHomeStat(state.wins ? `🏆 ${state.wins} mammal${state.wins === 1 ? '' : 's'} identified` : '');
  ui.showScreen('home');
}

async function goCredits() {
  audio.stop();
  ui.stopVisualizer();
  const names = {};
  state.manifest.packs.forEach((p) => p.species.forEach((s) => { names[s.id] = s.commonName; }));
  if (!state.imageCredits) state.imageCredits = await loadJson('data/image_credits.json');
  if (!state.credits) state.credits = await loadJson('data/credits.json');
  ui.renderCredits('#image-credits-list', state.imageCredits, names);
  ui.renderCredits('#audio-credits-list', state.credits, names);
  ui.showScreen('credits');
}

async function loadJson(path) {
  try { const r = await fetch(path); return r.ok ? await r.json() : {}; }
  catch (e) { return {}; }
}

// ---- Round flow -------------------------------------------------------------
function startRound() {
  audio.stop();
  ui.stopVisualizer();
  state.round = state.game.newRound(state.lastId);
  state.lastId = state.round.species.id;
  state.step = 0;
  state.correct = 0;
  ui.setImage(state.round.imageUrl);
  ui.setImageBlur(BLUR_STEPS[0]);
  ui.showScreen('game');
  renderStep();
  playCall();   // play the call once up front as the first clue
}

function renderStep() {
  const q = state.round.questions[state.step];
  ui.renderProgress(state.round.questions.length, state.step, state.step);
  ui.renderQuestion(q, { onAnswer });
}

function onAnswer(idx, tile) {
  const q = state.round.questions[state.step];
  const isFinal = state.step === state.round.questions.length - 1;

  if (idx !== q.answer) {
    ui.markWrong(tile);
    ui.flashFeedback('Not quite — try another.', false);
    return;
  }

  ui.markCorrect(tile);

  if (isFinal) {
    win();
    return;
  }

  // Correct trivia answer: sharpen the photo one step, then advance.
  state.correct += 1;
  ui.setImageBlur(BLUR_STEPS[state.correct]);
  const nextIsFinal = state.step + 1 === state.round.questions.length - 1;
  ui.flashFeedback(nextIsFinal ? 'Sharp enough — now name it!' : 'Correct — coming into focus!', true);
  setTimeout(() => { state.step += 1; renderStep(); }, ADVANCE_MS);
}

function win() {
  state.wins += 1;
  localStorage.setItem(WINS_KEY, String(state.wins));
  ui.showWin(state.round.species, state.round.imageUrl, {
    onHear: hearCall,
    onAgain: startRound,
  });
}

async function hearCall() {
  const info = await audio.play(state.round.species, state.assets.audioDir);
  if (!info.synthetic) ui.startVisualizer();
}

boot();
