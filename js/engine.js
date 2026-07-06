// engine.js
// Core game engine: owns modes, builds questions from a pack using the
// spaced-repetition scheduler, and tracks per-session score/streak.
// It knows nothing about the DOM or audio — the UI layer wires those in.

import {
  newRecord, grade, pickNext, pickDistractors, packProgress
} from './spaced-repetition.js';

export const MODES = {
  learn:     { id: 'learn',     name: 'Learn',     choices: 2, hints: true,  timed: false, scored: false },
  quiz:      { id: 'quiz',      name: 'Quiz',      choices: 4, hints: false, timed: false, scored: true  },
  challenge: { id: 'challenge', name: 'Challenge', choices: 6, hints: false, timed: true,  scored: true, timeLimit: 8 }
};

export class Game {
  constructor({ pack, records, mode, onState }) {
    this.pack = pack;
    this.records = records;                 // shared map { id -> record }, mutated in place
    this.mode = MODES[mode] || MODES.quiz;
    this.onState = onState || (() => {});
    this.pool = pack.species.map((s) => s.id);
    this.speciesById = Object.fromEntries(pack.species.map((s) => [s.id, s]));
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.answered = 0;
    this.correctCount = 0;
    this.current = null;                    // { species, choices, answeredWith }
  }

  recordFor(id) {
    if (!this.records[id]) this.records[id] = newRecord(id);
    return this.records[id];
  }

  // Build the next question: pick a target via the scheduler, then distractors.
  nextQuestion() {
    const exclude = this.current ? [this.current.species.id] : [];
    const targetId = pickNext(this.pool, this.records, exclude);
    const nDistractors = Math.min(this.mode.choices - 1, this.pool.length - 1);
    const distractors = pickDistractors(targetId, this.pool, this.speciesById, nDistractors);
    const choiceIds = shuffle([targetId, ...distractors]);
    this.current = {
      species: this.speciesById[targetId],
      choices: choiceIds.map((id) => this.speciesById[id]),
      answeredWith: null,
      revealed: false
    };
    return this.current;
  }

  // Submit an answer id. Returns { correct, correctSpecies, chosenSpecies }.
  answer(chosenId) {
    const q = this.current;
    if (!q || q.revealed) return null;
    const correct = chosenId === q.species.id;
    q.answeredWith = chosenId;
    q.revealed = true;

    grade(this.recordFor(q.species.id), correct);

    this.answered += 1;
    if (correct) {
      this.correctCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      if (this.mode.scored) this.score += this.pointsFor(q.species);
    } else {
      this.streak = 0;
    }
    this.onState(this.snapshot());
    return {
      correct,
      correctSpecies: q.species,
      chosenSpecies: this.speciesById[chosenId]
    };
  }

  // Timeout in challenge mode counts as a wrong answer with no chosen species.
  timeout() {
    const q = this.current;
    if (!q || q.revealed) return null;
    q.revealed = true;
    grade(this.recordFor(q.species.id), false);
    this.answered += 1;
    this.streak = 0;
    this.onState(this.snapshot());
    return { correct: false, correctSpecies: q.species, chosenSpecies: null, timedOut: true };
  }

  pointsFor(species) {
    // Base points scale with difficulty; streak adds a small multiplier.
    const base = 10 * (species.difficulty || 1);
    const streakBonus = 1 + Math.min(this.streak, 10) * 0.1;
    const timeBonus = this.mode.timed ? 1.5 : 1;
    return Math.round(base * streakBonus * timeBonus);
  }

  snapshot() {
    return {
      score: this.score,
      streak: this.streak,
      bestStreak: this.bestStreak,
      answered: this.answered,
      correctCount: this.correctCount,
      accuracy: this.answered ? Math.round((this.correctCount / this.answered) * 100) : 0,
      progress: packProgress(this.pool, this.records)
    };
  }
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
