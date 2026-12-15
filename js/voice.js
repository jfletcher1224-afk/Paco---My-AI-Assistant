// Paco's ears (speech recognition) and mouth (text to speech).
// mouthShape() tells the face what shape the mouth should make right now.

import { getSettings } from './store.js';
import { REST, shapeAt, wordEnd } from './lipsync.js';

// ================= Listening =================

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(SpeechRecognition);

let recognition = null;
let heard = '';
let interim = '';
let onHeard = null;
let listening = false;

if (canListen) {
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = (e) => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) heard += t;
      else interim += t;
    }
  };
  recognition.onerror = (e) => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') console.warn('Speech recognition error:', e.error);
  };
  recognition.onend = () => {
    listening = false;
    // A phrase is often still "interim" when the button is released, so use
    // whatever we have.
    const text = (heard || interim).trim();
    heard = '';
    interim = '';
    const callback = onHeard;
    onHeard = null;
    if (callback) callback(text);
  };
}

export function startListening(callback) {
  if (!recognition || listening) return false;
  stopSpeaking();
  heard = '';
  interim = '';
  onHeard = callback;
  try {
    recognition.start();
    listening = true;
    return true;
  } catch (err) {
    console.warn('Could not start listening:', err);
    return false;
  }
}

export function stopListening() {
  if (recognition && listening) recognition.stop();
}

export function liveTranscript() {
  return (heard + interim).trim();
}

// ================= Speaking =================

let audioCtx = null;
let analyser = null;
let levelData = null;
let currentAudio = null;
let mode = 'idle'; // idle | eleven | browser

// What's being said, for lip sync.
let spokenText = '';
let timing = null;        // ElevenLabs: { chars, starts, ends } in seconds
let speakingSince = 0;
let wordStartAt = 0;      // browser voice: when the current word started
let wordStartIndex = -1;  // browser voice: where the current word starts in the text
let gotBoundaries = false;
const CHARS_PER_SECOND = 14; // rough talking speed for browser voices

// Must run during a click or key press the first time, or the browser keeps
// audio muted.
export function unlockAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = new Ctx();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    levelData = new Uint8Array(analyser.fftSize);
    analyser.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

export function isSpeaking() {
  return mode !== 'idle';
}

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.dispatchEvent(new Event('ended'));
  }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  mode = 'idle';
}

function loudness() {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(levelData);
  let sum = 0;
  for (let i = 0; i < levelData.length; i++) {
    const v = (levelData[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / levelData.length);
  return Math.min(1, Math.max(0, (rms - 0.012) * 6));
}

/**
 * The mouth shape right now: { open, wide, round }, each 0 to 1.
 */
export function mouthShape(now = performance.now()) {
  if (mode === 'eleven' && currentAudio) {
    const level = loudness();
    if (timing) {
      // Real lip sync: ElevenLabs says exactly when each letter is spoken.
      const t = currentAudio.currentTime;
      let i = -1;
      for (let k = 0; k < timing.starts.length; k++) {
        if (timing.starts[k] <= t && t < timing.ends[k]) { i = k; break; }
      }
      const shape = shapeAt(timing.chars, i);
      // Let the actual loudness push the jaw a little, so stressed sounds open wider.
      return { ...shape, open: shape.open * (0.55 + level * 0.6) };
    }
    return { ...REST, open: level, wide: 0.4 };
  }

  if (mode === 'browser') {
    // Browser voices only say when each word starts, so walk through that
    // word's letters at a normal talking speed, then rest until the next word.
    let i;
    if (gotBoundaries && wordStartIndex >= 0) {
      const step = Math.floor(((now - wordStartAt) / 1000) * CHARS_PER_SECOND);
      i = wordStartIndex + step;
      if (i > wordEnd(spokenText, wordStartIndex)) return REST;
    } else {
      // No word timing from this voice: estimate from the start.
      i = Math.floor(((now - speakingSince) / 1000) * CHARS_PER_SECOND);
    }
    return shapeAt(spokenText, i);
  }

  return REST;
}

// ---------- Browser voices ----------

export function listBrowserVoices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices();
}

// How natural-sounding a browser voice probably is. Voices named "Natural"
// or "Online" (the neural ones in Microsoft Edge) sound far less robotic
// than the old built-in ones. Paco is a guy, so male names rank higher.
const MALE_NAMES = /\b(guy|davis|jason|tony|andrew|brian|christopher|eric|roger|steffan|ryan|jorge|raul|alvaro|david|mark|james|daniel|alex|fred|ralph)\b/i;
export function voiceScore(v) {
  let score = 0;
  if (/natural|neural/i.test(v.name)) score += 10;
  if (/online/i.test(v.name)) score += 5;
  if (/^en[-_]US/i.test(v.lang)) score += 3;
  else if (/^en/i.test(v.lang)) score += 1;
  if (MALE_NAMES.test(v.name)) score += 4;
  if (/google/i.test(v.name)) score += 2;
  return score;
}
export function isMexicanVoice(v) {
  return /^es[-_]MX/i.test(v.lang);
}

function pickBrowserVoice() {
  const voices = listBrowserVoices();
  const chosen = getSettings().browserVoice;
  const picked = voices.find((v) => v.name === chosen);
  if (picked) return picked;
  const english = voices.filter((v) => /^en/i.test(v.lang));
  english.sort((a, b) => voiceScore(b) - voiceScore(a));
  return english[0] || null;
}

function speakWithBrowser(text) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickBrowserVoice();
    if (voice) utterance.voice = voice;
    spokenText = text;
    gotBoundaries = false;
    wordStartIndex = -1;
    utterance.onstart = () => { mode = 'browser'; speakingSince = performance.now(); };
    utterance.onboundary = (e) => {
      if (e.name && e.name !== 'word') return;
      gotBoundaries = true;
      wordStartIndex = e.charIndex;
      wordStartAt = performance.now();
    };
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      mode = 'idle';
      resolve();
    };
    utterance.onend = done;
    utterance.onerror = done;
    // Some browsers never start or never finish speaking (no voices
    // installed, or a known Chrome bug with long text). Don't hang forever.
    setTimeout(() => { if (mode !== 'browser') done(); }, 4000);
    setTimeout(() => { speechSynthesis.cancel(); done(); }, 8000 + text.length * 120);
    // Keep a reference so the browser doesn't garbage-collect it mid-sentence.
    speakWithBrowser.current = utterance;
    speechSynthesis.speak(utterance);
  });
}

// ---------- ElevenLabs (the real accent) ----------

async function speakWithElevenLabs(text, key, voiceId) {
  // The "with-timestamps" version also says when each character is spoken.
  let res;
  try {
    res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
      },
    );
  } catch {
    throw new Error("Couldn't reach ElevenLabs (api.elevenlabs.io). Check your internet, or an ad blocker or firewall");
  }
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      const d = body.detail ?? body;
      if (typeof d === 'string') detail = d;
      else if (Array.isArray(d)) detail = d.map((x) => x.msg || JSON.stringify(x)).join('; ');
      else detail = d.message || d.status || '';
    } catch { /* not JSON */ }
    const meaning = {
      400: 'ElevenLabs did not accept the request',
      401: 'the API key was rejected, or the account is out of credits. Check the key in Settings',
      402: 'your ElevenLabs plan does not allow this. Library voices need a paid plan',
      403: 'your key or plan is not allowed to do this',
      404: 'that voice ID was not found in your account. Copy it again from My Voices',
      422: 'the voice ID looks wrong. Copy it again from My Voices',
      429: 'too many requests, or you are out of credits',
    }[res.status];
    throw new Error(`ElevenLabs error ${res.status}${meaning ? ` (${meaning})` : ''}${detail ? `: ${detail}` : ''}`);
  }
  const data = await res.json();
  const align = data.alignment || data.normalized_alignment;
  timing = align && Array.isArray(align.characters)
    ? {
      chars: align.characters.join(''),
      starts: align.character_start_times_seconds,
      ends: align.character_end_times_seconds,
    }
    : null;

  const bytes = Uint8Array.from(atob(data.audio_base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  unlockAudio();

  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    currentAudio = audio;
    if (audioCtx) audioCtx.createMediaElementSource(audio).connect(analyser);
    const finish = () => {
      if (currentAudio === audio) currentAudio = null;
      URL.revokeObjectURL(url);
      mode = 'idle';
      resolve();
    };
    audio.addEventListener('ended', finish, { once: true });
    audio.addEventListener('error', finish, { once: true });
    audio.play().then(() => { mode = 'eleven'; }).catch((err) => {
      finish();
      reject(err);
    });
  });
}

/**
 * Says the text out loud. Uses ElevenLabs when it's set up, otherwise the
 * browser's voice. Resolves when Paco stops talking. `onWarning` gets a
 * message if ElevenLabs fails and the browser voice is used instead.
 */
export async function speak(text, { onWarning } = {}) {
  stopSpeaking();
  const { elevenKey, elevenVoice } = getSettings();
  if (elevenKey && elevenVoice) {
    try {
      await speakWithElevenLabs(text, elevenKey, elevenVoice);
      return;
    } catch (err) {
      if (onWarning) onWarning(`${String(err.message).replace(/[.\s]+$/, "")}. Using the browser voice instead.`);
    }
  } else if (elevenKey || elevenVoice) {
    // Only half of the ElevenLabs setup is filled in: say so instead of silently using the browser voice.
    if (onWarning) {
      onWarning(elevenVoice
        ? 'ElevenLabs needs an API key as well as the voice ID. Paste your key in Settings. Using the browser voice for now.'
        : 'ElevenLabs needs a voice ID as well as the API key. Paste the voice ID in Settings. Using the browser voice for now.');
    }
  }
  await speakWithBrowser(text);
}
