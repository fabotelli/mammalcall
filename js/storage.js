// storage.js
// Thin localStorage wrapper. All persistence lives here so the rest of the app
// never touches window.localStorage directly.

const KEY = 'mammalcall.v1';

const defaultState = () => ({
  records: {},          // speciesId -> spaced-repetition record
  highScores: {},       // packId -> best challenge score
  totals: { answered: 0, correct: 0 }
});

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return { ...defaultState(), ...parsed };
  } catch (e) {
    console.warn('MammalCall: could not read saved progress, starting fresh.', e);
    return defaultState();
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('MammalCall: could not save progress.', e);
  }
}

export function reset() {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    /* ignore */
  }
  return defaultState();
}
