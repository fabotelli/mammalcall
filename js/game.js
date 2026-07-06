// game.js
// The deblur guessing game. One round = one random mammal:
//   - a heavily blurred photo,
//   - 4 trivia questions (habitat, diet, behavior…); each CORRECT answer
//     sharpens the photo one step,
//   - a final "which mammal is this?" question to win.
// Wrong answers cost nothing but the step: the player keeps guessing until
// right (per design), so this module just reports correctness.

// Blur radius (px) shown BEFORE each of the 5 questions. Index = number of
// trivia questions answered correctly so far (0..4). The 5th value is used
// while the final name question is on screen. Winning drops it to 0.
export const BLUR_STEPS = [30, 20, 12, 6, 2];

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Turn a stored question (correct answer is always options[0]) into a presented
// question with shuffled options and the correct index tracked.
function presentQuestion(cat, text, options) {
  const correct = options[0];
  const shuffled = shuffle(options);
  return { category: cat, text, options: shuffled, answer: shuffled.indexOf(correct) };
}

export class DeblurGame {
  constructor(manifest, trivia) {
    this.trivia = trivia;
    // Flatten all species that have both trivia and (assumed) an image.
    this.species = [];
    manifest.packs.forEach((p) => p.species.forEach((s) => {
      if (trivia[s.id]) this.species.push({ ...s, packName: p.name });
    }));
    this.allNames = this.species.map((s) => s.commonName);
  }

  // Build a fresh round for a random mammal (optionally excluding one id so
  // "play again" doesn't immediately repeat).
  newRound(excludeId = null) {
    const pool = this.species.filter((s) => s.id !== excludeId);
    const target = pool[Math.floor(Math.random() * pool.length)];

    const trivia = this.trivia[target.id]
      .map((q) => presentQuestion(q.c, q.q, q.options));

    // Final identify question: correct name + 3 distinct decoys.
    const decoys = shuffle(this.allNames.filter((n) => n !== target.commonName)).slice(0, 3);
    const nameQ = presentQuestion('Identify', 'Which mammal is this?',
      [target.commonName, ...decoys]);

    return {
      species: target,
      imageUrl: target._imageUrl,
      questions: [...trivia, nameQ],   // 5 total; last is the identify question
    };
  }
}
