// spaced-repetition.js
// Pure Leitner-box + mastery logic. No DOM, no audio, no storage side effects.
// A "record" is the per-species learning state. The scheduler picks which
// species to quiz next by weighting low boxes (struggling) far more heavily
// than high boxes (mastered).

export const MAX_BOX = 5;      // Leitner boxes 1..5
export const MAX_MASTERY = 5;  // mastery stars 0..5

// Weight applied to each Leitner box when choosing the next species.
// Box 1 (recently wrong / brand new) is picked ~16x more often than box 5.
const BOX_WEIGHT = { 1: 16, 2: 8, 3: 4, 4: 2, 5: 1 };

export function newRecord(speciesId) {
  return {
    id: speciesId,
    box: 1,
    mastery: 0,
    seen: 0,
    correct: 0,
    streak: 0,        // consecutive correct answers for this species
    lastSeen: 0       // timestamp; 0 = never
  };
}

// Update a record after an answer. Returns the mutated record.
export function grade(record, wasCorrect, now = Date.now()) {
  record.seen += 1;
  record.lastSeen = now;
  if (wasCorrect) {
    record.correct += 1;
    record.streak += 1;
    record.box = Math.min(MAX_BOX, record.box + 1);
    // Mastery advances only on a clean streak so a single lucky guess
    // does not mark a species as learned.
    if (record.streak >= 2) {
      record.mastery = Math.min(MAX_MASTERY, record.mastery + 1);
    }
  } else {
    record.streak = 0;
    record.box = 1;                              // back to the front of the line
    record.mastery = Math.max(0, record.mastery - 1);
  }
  return record;
}

export function weightForRecord(record) {
  return BOX_WEIGHT[record.box] || 1;
}

export function isMastered(record) {
  return record.mastery >= MAX_MASTERY;
}

// Weighted-random pick of one species id from a pool.
// `records` is a map { speciesId -> record }. `pool` is an array of ids.
// `exclude` ids are skipped (e.g. the id currently on screen).
export function pickNext(pool, records, exclude = [], rand = Math.random) {
  const candidates = pool.filter((id) => !exclude.includes(id));
  const list = candidates.length ? candidates : pool;
  const weights = list.map((id) => {
    const rec = records[id] || newRecord(id);
    // Nudge never-seen species up so fresh content surfaces early.
    const freshness = rec.seen === 0 ? 4 : 0;
    return weightForRecord(rec) + freshness;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

// Pick N distractor ids for the answer tiles, preferring same-pack species
// and (lightly) similar difficulty so choices feel plausible.
export function pickDistractors(correctId, pool, speciesById, count, rand = Math.random) {
  const target = speciesById[correctId];
  const others = pool.filter((id) => id !== correctId);
  // Sort by difficulty closeness, then shuffle within to avoid a fixed order.
  const scored = others.map((id) => ({
    id,
    d: Math.abs((speciesById[id].difficulty || 1) - (target.difficulty || 1)) + rand()
  }));
  scored.sort((a, b) => a.d - b.d);
  return scored.slice(0, count).map((s) => s.id);
}

// Aggregate stats for a set of records against a species pool.
export function packProgress(pool, records) {
  let masteredCount = 0;
  let masterySum = 0;
  let seenCount = 0;
  for (const id of pool) {
    const rec = records[id];
    if (rec) {
      masterySum += rec.mastery;
      if (rec.seen > 0) seenCount += 1;
      if (isMastered(rec)) masteredCount += 1;
    }
  }
  const total = pool.length;
  return {
    total,
    seenCount,
    masteredCount,
    completion: total ? Math.round((masterySum / (total * MAX_MASTERY)) * 100) : 0
  };
}
