# MammalCall 🐾

A sound-identification quiz game for **mammal vocalizations** — modeled on
[Larkwire](https://www.larkwire.com/) for birds. Play a call, pick the animal
from image tiles, get instant feedback, and let spaced repetition surface the
species you keep missing.

Single-page app, **vanilla JS (ES modules)**, no backend, no build step.

---

## Run it

Any static file server works — ES modules require `http://`, not `file://`.

```bash
cd mammalcall
python3 -m http.server 8000
# then open http://localhost:8000
```

Or: `npx serve`, `php -S localhost:8000`, the VS Code Live Server extension, etc.

Progress is saved to `localStorage`, so it persists per browser.

---

## Placeholder audio & images

The repo ships **no bundled media**. Until you add real files:

- **Audio:** each species plays a short *procedurally synthesized* call
  (Web Audio oscillators/noise, deterministic per species) so the game is fully
  playable. A small `demo synth audio` badge shows when this fallback is active.
- **Images:** answer tiles fall back to a species **emoji** when the image file
  is missing.

Drop real files in and everything switches over automatically — **no code
changes needed** (see below).

---

## Game modes

| Mode | Choices | Timed | Scored | Notes |
|------|---------|-------|--------|-------|
| **Learn** | 2 | no | no | hints allowed, no penalty |
| **Quiz** | 4 | no | yes | streak counter, difficulty-scaled points |
| **Challenge** | 6 | yes (8s) | yes | timeout = miss, per-pack local high score |

## Spaced repetition

A simple **Leitner-box** system (`js/spaced-repetition.js`):

- Each species sits in a box 1–5. Wrong answer → back to box 1 (appears far more
  often); correct → move up one box (appears less).
- The next species is chosen by **weighted random** pick — box 1 is ~16× as
  likely as box 5, and never-seen species get a freshness nudge.
- **Mastery** (0–5 stars) advances only on a clean 2-in-a-row streak, so a lucky
  guess doesn't mark a species learned. A wrong answer drops a star.
- Pack completion % = average mastery across the pack's species.

---

## Adding species and packs

Everything is data-driven from **`data/manifest.json`**. No code changes.

### Add a species to a pack

Append an entry to that pack's `species` array:

```json
{
  "id": "snowshoe_hare",
  "commonName": "Snowshoe Hare",
  "scientificName": "Lepus americanus",
  "audio": "snowshoe_hare.mp3",
  "image": "snowshoe_hare.jpg",
  "emoji": "🐇",
  "fact": "A distressed hare's scream is startlingly loud and human-like.",
  "difficulty": 3
}
```

- `id` must be unique across the manifest.
- `audio` / `image` are filenames resolved under `assets.audioDir` /
  `assets.imageDir` (from the manifest's `assets` block).
- `difficulty` (1–3) lightly biases which distractors are shown.
- `emoji` is the image fallback and the stats-screen icon.

Then place the media files:

```
assets/audio/snowshoe_hare.mp3
assets/images/snowshoe_hare.jpg
```

### Add a whole pack

Append an object to `packs`:

```json
{
  "id": "backyard",
  "name": "Backyard & Suburbs",
  "emoji": "🏡",
  "species": [ /* ... */ ]
}
```

It appears on the home screen automatically with all three modes.

---

## Sourcing real audio (please respect licenses)

Good **Creative-Commons / research** sources for mammal vocalizations:

- **Macaulay Library** (Cornell Lab of Ornithology) — has mammals too.
- **Animal Sound Archive / Tierstimmenarchiv** (Museum für Naturkunde Berlin).
- **Watkins Marine Mammal Sound Database** (Woods Hole) — whales, dolphins,
  seals, walrus.
- **freesound.org** — check each clip's individual CC license.

**Do not scrape or bundle copyrighted audio.** Download only clips whose license
permits your use, keep attribution, and prefer CC0 / CC-BY where possible. Convert
to a web-friendly format (e.g. `.mp3`, ~2–6 s trimmed to the call) and name the
file to match the species `audio` field. If you change formats, update
`assets.audioExt` in the manifest.

---

## Project layout

```
mammalcall/
├── index.html
├── css/styles.css
├── data/manifest.json        # all packs + species (the only content file)
├── assets/
│   ├── audio/                # drop <id>.mp3 here
│   └── images/               # drop <id>.jpg here
└── js/
    ├── spaced-repetition.js  # Leitner + mastery + scheduler (pure, no DOM)
    ├── engine.js             # game modes, question building, scoring
    ├── audio.js              # Web Audio playback, visualizer, synth fallback
    ├── storage.js            # localStorage persistence
    ├── ui.js                 # DOM rendering + canvas visualizer
    └── main.js               # wiring: loads manifest, connects the modules
```

### Design note — modularity

Core logic is deliberately decoupled so packs and modes can be added without
touching the engine:

- **`spaced-repetition.js`** is pure (no DOM, no audio, no storage) and unit-testable.
- **`engine.js`** knows modes and questions but nothing about the DOM or audio.
- **`ui.js`** / **`audio.js`** are the only browser-facing modules.
- **`main.js`** is the sole place that imports everything and holds app state.

Adding a new mode = one entry in `engine.js`'s `MODES` map. Adding content =
edit `manifest.json`.
