// Ties Paco together: face, voice, and his Hermes brain.

import { createFace } from './face.js';
import { createRain } from './rain.js';
import { ask, checkConnection, listSkills } from './hermes.js';
import {
  canListen, startListening, stopListening, liveTranscript,
  speak, stopSpeaking, mouthShape, unlockAudio, listBrowserVoices, voiceScore, isMexicanVoice,
} from './voice.js';
import { getSettings, saveSettings, newConversationName } from './store.js';
import { createAttachments } from './attach.js';

const $ = (id) => document.getElementById(id);

const statusEl = $('status');
const transcriptEl = $('transcript');
const talkBtn = $('talkBtn');
const textForm = $('textForm');
const textInput = $('textInput');

const face = createFace($('face'));
const rain = createRain($('rain'));
face.setMouthSource(mouthShape);

// ---------- Status ----------
let state = 'idle';
const LABELS = { idle: 'IDLE', listening: 'LISTENING…', thinking: 'THINKING…', speaking: 'SPEAKING…', error: 'ERROR' };

function setState(next, label) {
  state = next;
  face.setState(next);
  rain.setState(next);
  statusEl.textContent = label || LABELS[next] || next;
  statusEl.className = next;
}
setState('idle');

function log(kind, text, pictures = []) {
  const line = document.createElement('div');
  line.className = kind;
  const prefix = { you: 'You: ', paco: 'Paco: ' }[kind] || '';
  line.textContent = prefix + text;
  if (pictures.length) {
    const row = document.createElement('span');
    row.className = 'pics';
    for (const url of pictures) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'A picture you sent';
      row.appendChild(img);
    }
    line.appendChild(row);
  }
  transcriptEl.appendChild(line);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

function showError(message) {
  log('err', message);
  setState('error');
  setTimeout(() => { if (state === 'error') setState('idle'); }, 2500);
}

// Friendlier names for Hermes's tools in the transcript.
const TOOL_NAMES = {
  web_search: 'searching the web',
  web_extract: 'reading a web page',
  browser_exec: 'using the browser',
  terminal: 'running a command',
  execute_code: 'running some code',
  read_file: 'reading a file',
  write_file: 'writing a file',
  patch: 'editing a file',
  search_files: 'searching files',
  memory: 'updating memory',
  session_search: 'searching past chats',
  skill_manage: 'updating its skills',
  skill_view: 'checking a skill',
  skills_list: 'checking its skills',
  cronjob: 'scheduling a job',
  delegate_task: 'handing off a task',
  vision_analyze: 'looking at an image',
  image_generate: 'making an image',
  todo: 'updating its to-do list',
};

// ---------- Pictures and screenshots ----------
const attachments = createAttachments({
  tray: $('attachments'),
  button: $('attachBtn'),
  fileInput: $('fileInput'),
  onError: (message) => log('err', message),
});

// If you send a picture with no words, Paco is still told what to do with it.
const DEFAULT_PICTURE_PROMPT = 'Take a look at this and tell me what you see.';

// ---------- Talking to Paco ----------
async function sendToPaco(text) {
  text = text.trim();
  if (state === 'thinking') return;
  if (!text && !attachments.count()) return;
  if (!getSettings().hermesKey) {
    openSettings();
    return;
  }
  const pictures = await attachments.take(); // whatever is in the tray goes along
  if (!text && !pictures.length) return;
  stopSpeaking();
  log('you', text || '(sent a picture)', pictures);
  setState('thinking');
  try {
    const { reply, stoppedShort } = await ask(text || DEFAULT_PICTURE_PROMPT, {
      images: pictures,
      onTool: (name) => {
        const what = TOOL_NAMES[name] || `using ${name.replace(/_/g, ' ')}`;
        log('tool', `…${what}`);
        setState('thinking', `${what.toUpperCase()}…`);
      },
    });
    log('paco', reply);
    if (stoppedShort) log('tool', '(Hermes hit its step limit, so this answer may be partial.)');
    setState('speaking');
    await speak(reply, { onWarning: (msg) => log('err', msg) });
    if (state === 'speaking') setState('idle');
  } catch (err) {
    showError(err.message || String(err));
  }
}

// ---------- Hold to talk ----------
let holding = false;

function beginTalking() {
  unlockAudio();
  if (holding || state === 'thinking') return;
  if (!getSettings().hermesKey) { openSettings(); return; }
  if (!startListening(onHeard)) return;
  holding = true;
  talkBtn.classList.add('active');
  setState('listening');
  const tick = () => {
    if (!holding) return;
    const live = liveTranscript();
    statusEl.textContent = live ? `LISTENING… ${live}` : 'LISTENING…';
    requestAnimationFrame(tick);
  };
  tick();
}

function endTalking() {
  if (!holding) return;
  holding = false;
  talkBtn.classList.remove('active');
  stopListening();
}

function onHeard(text) {
  if (text) sendToPaco(text);
  else if (state === 'listening') setState('idle');
}

if (canListen) {
  talkBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); beginTalking(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => talkBtn.addEventListener(ev, endTalking));
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || e.target.closest('input, select, textarea, button')) return;
    if (!document.querySelector('.overlay:not(.hidden)')) { e.preventDefault(); beginTalking(); }
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') endTalking(); });
} else {
  talkBtn.disabled = true;
  talkBtn.textContent = 'VOICE INPUT NEEDS CHROME OR EDGE — TYPE BELOW';
}

textForm.addEventListener('submit', (e) => {
  e.preventDefault();
  unlockAudio();
  const text = textInput.value;
  textInput.value = '';
  sendToPaco(text);
});

// ---------- Settings ----------
const settingsOverlay = $('settingsOverlay');
const fields = ['hermesUrl', 'hermesKey', 'agentName', 'elevenKey', 'elevenVoice', 'browserVoice'];

function fillVoices() {
  const select = $('browserVoice');
  const chosen = getSettings().browserVoice;
  select.innerHTML = '';
  select.add(new Option('Automatic (best natural English voice)', ''));
  const voices = listBrowserVoices();
  const group = (label, list) => {
    if (!list.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    for (const voice of list) g.appendChild(new Option(`${voice.name} (${voice.lang})`, voice.name));
    select.appendChild(g);
  };
  const english = voices.filter((v) => /^en/i.test(v.lang)).sort((x, y) => voiceScore(y) - voiceScore(x));
  group('English, best first', english);
  group('Spanish (Mexico): reads English with a Mexican accent', voices.filter(isMexicanVoice));
  group('Other languages', voices.filter((v) => !/^en/i.test(v.lang) && !isMexicanVoice(v)));
  select.value = chosen;
}
if ('speechSynthesis' in window) {
  fillVoices();
  speechSynthesis.addEventListener('voiceschanged', fillVoices);
}

function openSettings() {
  const settings = getSettings();
  for (const f of fields) $(f).value = settings[f];
  $('connectionResult').textContent = '';
  settingsOverlay.classList.remove('hidden');
}

$('settingsBtn').addEventListener('click', openSettings);
$('closeSettings').addEventListener('click', () => settingsOverlay.classList.add('hidden'));

$('saveSettings').addEventListener('click', async () => {
  const settings = getSettings();
  for (const f of fields) settings[f] = $(f).value.trim();
  if (!settings.hermesUrl) settings.hermesUrl = 'http://127.0.0.1:8642';
  if (!settings.agentName) settings.agentName = 'hermes-agent';
  saveSettings(settings);

  const result = $('connectionResult');
  result.className = 'hint';
  result.textContent = 'Testing the connection to Hermes…';
  try {
    await checkConnection();
    result.className = 'hint ok';
    result.textContent = 'Connected to Hermes. ✔';
  } catch (err) {
    result.className = 'hint bad';
    result.textContent = err.message;
  }
});

$('testVoice').addEventListener('click', async () => {
  const settings = getSettings();
  for (const f of fields) settings[f] = $(f).value.trim();
  saveSettings(settings);
  const result = $('connectionResult');
  result.className = 'hint';
  result.textContent = 'Say hi, Paco…';
  unlockAudio();
  await speak('Hey, it is Paco. How do I sound?', {
    onWarning: (m) => { result.className = 'hint bad'; result.textContent = m; },
  });
  if (result.textContent === 'Say hi, Paco…') result.textContent = '';
});

$('newChat').addEventListener('click', () => {
  newConversationName();
  transcriptEl.innerHTML = '';
  log('tool', 'Started a new conversation. Paco still remembers what Hermes saved to memory.');
  settingsOverlay.classList.add('hidden');
});

// ---------- Skills ----------
const skillsOverlay = $('skillsOverlay');
$('closeSkills').addEventListener('click', () => skillsOverlay.classList.add('hidden'));
$('skillsBtn').addEventListener('click', async () => {
  const list = $('skillsList');
  list.innerHTML = '<li class="empty">Loading…</li>';
  skillsOverlay.classList.remove('hidden');
  try {
    const skills = await listSkills();
    list.innerHTML = '';
    if (!skills.length) list.innerHTML = '<li class="empty">No skills yet.</li>';
    for (const skill of skills) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'skillName';
      name.textContent = skill.name + (skill.category ? `  ·  ${skill.category}` : '');
      const desc = document.createElement('span');
      desc.className = 'skillDesc';
      desc.textContent = skill.description || '';
      li.append(name, desc);
      list.appendChild(li);
    }
  } catch (err) {
    list.innerHTML = '';
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = err.message;
    list.appendChild(li);
  }
});

// ---------- First visit ----------
if (!getSettings().hermesKey) {
  log('tool', 'Hi! Open ⚙ Settings and add your Hermes API key to wake Paco up.');
}
