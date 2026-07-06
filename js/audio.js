// audio.js
// Web Audio playback + analyser visualizer. If a real audio file is present at
// the manifest path it is streamed through the analyser. If not (placeholder
// era), a deterministic procedural "call" is synthesized per species so the
// quiz is fully playable today and real files drop in with zero code changes.

let ctx = null;
let analyser = null;
let masterGain = null;
let currentNodes = [];   // things to stop() when a new clip plays
const decodedCache = new Map();   // url -> AudioBuffer | null (null = unavailable)

function ensureContext() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.9;
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function getAnalyser() {
  ensureContext();
  return analyser;
}

function stopCurrent() {
  for (const n of currentNodes) {
    try { n.stop(); } catch (e) { /* already stopped */ }
    try { n.disconnect(); } catch (e) { /* noop */ }
  }
  currentNodes = [];
}

// Try to load a real file. Resolves to an AudioBuffer, or null if missing/undecodable.
async function tryLoad(url) {
  if (decodedCache.has(url)) return decodedCache.get(url);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('missing');
    const arr = await res.arrayBuffer();
    const buf = await ctx.decodeAudioData(arr);
    decodedCache.set(url, buf);
    return buf;
  } catch (e) {
    decodedCache.set(url, null);   // remember it is unavailable; use synth
    return null;
  }
}

// ---- Procedural synthesis ---------------------------------------------------
// A small, deterministic hash turns a species id into stable sound parameters,
// so every species has its own recognizable placeholder call.
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

// Voice archetypes give the placeholders variety: howls, growls, chirps,
// trumpets, and song-like warbles. Chosen by hashing the id.
const VOICES = ['howl', 'growl', 'chirp', 'trumpet', 'song'];

function synthParams(id) {
  const h = hash(id);
  const voice = VOICES[h % VOICES.length];
  const baseFreq = 90 + (h % 480);          // 90..570 Hz
  return { voice, baseFreq, seed: h };
}

function makeNoiseBuffer(duration) {
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let x = 12345;
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;  // deterministic LCG noise
    data[i] = (x / 0x3fffffff) - 1;
  }
  return buf;
}

function playSynth(id) {
  const { voice, baseFreq } = synthParams(id);
  const now = ctx.currentTime;
  const dur = voice === 'song' ? 2.2 : 1.4;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.connect(masterGain);

  if (voice === 'growl' || voice === 'chirp') {
    // Noise-based textures for rougher voices.
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(dur);
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(baseFreq * (voice === 'chirp' ? 6 : 1.5), now);
    filt.Q.value = voice === 'chirp' ? 8 : 2;
    if (voice === 'chirp') {
      filt.frequency.linearRampToValueAtTime(baseFreq * 10, now + dur);
    }
    src.connect(filt).connect(env);
    env.gain.exponentialRampToValueAtTime(0.6, now + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.start(now);
    src.stop(now + dur);
    currentNodes.push(src);
  } else {
    // Tonal voices: howl/trumpet/song use oscillators with pitch contours.
    const osc = ctx.createOscillator();
    osc.type = voice === 'trumpet' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    if (voice === 'howl') {
      osc.frequency.linearRampToValueAtTime(baseFreq * 1.6, now + 0.4);
      osc.frequency.linearRampToValueAtTime(baseFreq * 1.2, now + dur);
    } else if (voice === 'trumpet') {
      osc.frequency.linearRampToValueAtTime(baseFreq * 2.2, now + 0.25);
      osc.frequency.linearRampToValueAtTime(baseFreq * 0.9, now + dur);
    } else { // song — warble
      for (let t = 0; t < dur; t += 0.25) {
        const f = baseFreq * (1 + 0.5 * Math.sin(t * 7));
        osc.frequency.linearRampToValueAtTime(f, now + t);
      }
    }
    const vib = ctx.createGain();
    osc.connect(vib).connect(env);
    vib.gain.value = 1;
    env.gain.exponentialRampToValueAtTime(0.5, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.start(now);
    osc.stop(now + dur);
    currentNodes.push(osc);
  }
  return dur;
}

// Public: play a species clip. Returns a promise resolving to { synthetic, duration }.
export async function play(species, audioBaseUrl) {
  ensureContext();
  stopCurrent();
  const url = `${audioBaseUrl}/${species.audio}`;
  const buf = await tryLoad(url);
  if (buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(masterGain);
    src.start();
    currentNodes.push(src);
    return { synthetic: false, duration: buf.duration };
  }
  const duration = playSynth(species.id);
  return { synthetic: true, duration };
}

export function stop() {
  stopCurrent();
}
