// Paco's brain is Hermes Agent, running on your own computer.
// Paco sends what you said to Hermes's API server (the OpenAI-style
// Responses API) and speaks the answer. Hermes keeps the conversation,
// your memories and its self-written skills on its side.

import { getSettings, conversationName } from './store.js';
import { extractImages, imageFromToolResult, imageKey } from './media.js';

// Added on top of Hermes's own personality (SOUL.md) for every message,
// because everything Paco says is read aloud.
const VOICE_RULES = `You are talking out loud through Paco, a voice assistant with a 3D face. Everything you write is spoken by a text-to-speech voice.
- Keep replies short and conversational, usually 1 to 3 sentences. Go longer only when asked for detail.
- No markdown, bullet points, headers, code blocks, emoji, tables or links. Say numbers, times and units the way a person would.
- Don't read out web addresses, file paths or citations. Say what you found in plain words.
- If you did work with tools, give the result, not a play-by-play of the steps.
- If you make a picture with the image tool, the page shows it by itself. Just say one short, friendly line about it. Never read out the picture's web address or file path.`;

function baseUrl() {
  return getSettings().hermesUrl.replace(/\/+$/, '');
}

function headers() {
  const { hermesKey } = getSettings();
  return { Authorization: `Bearer ${hermesKey}`, 'Content-Type': 'application/json' };
}

function connectionHelp(url) {
  return `Can't reach Hermes at ${url}. Make sure "hermes gateway" is running and that `
    + `API_SERVER_CORS_ORIGINS in your Hermes .env (%LOCALAPPDATA%\\hermes on Windows) includes ${location.origin}.`;
}

async function errorFrom(res) {
  let message = '';
  try {
    const body = await res.json();
    message = body.error?.message || body.error || body.detail || '';
  } catch { /* not JSON */ }
  if (res.status === 401 || res.status === 403) return new Error('Hermes rejected the API key. Check it in Settings (it must match API_SERVER_KEY).');
  if (res.status === 429) return new Error('Hermes is busy with other work. Try again in a moment.');
  if (res.status === 413) return new Error('That was too much for Hermes to take at once. Try fewer or smaller pictures.');
  if (/image|vision|multimodal/i.test(message)) {
    return new Error(`Hermes couldn't use the picture: ${message} The model Hermes is set to may not understand images.`);
  }
  return new Error(`Hermes error ${res.status}${message ? ': ' + message : ''}`);
}

/** Quick check that Hermes is up and the key works. */
export async function checkConnection() {
  const url = baseUrl();
  let res;
  try {
    res = await fetch(`${url}/v1/models`, { headers: headers() });
  } catch {
    throw new Error(connectionHelp(url));
  }
  if (!res.ok) throw await errorFrom(res);
  return true;
}

/** The skills Hermes has, including the ones it wrote for itself. */
export async function listSkills() {
  const res = await fetch(`${baseUrl()}/v1/skills`, { headers: headers() });
  if (!res.ok) throw await errorFrom(res);
  const data = await res.json();
  return Array.isArray(data) ? data : (data.data || data.skills || []);
}

// Reads a Server-Sent Events stream and calls onEvent with each JSON event.
async function readEvents(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split;
    while ((split = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, split);
      buffer = buffer.slice(split + 2);
      const data = chunk.split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data || data === '[DONE]') continue;
      try {
        onEvent(JSON.parse(data));
      } catch {
        // Ignore anything that isn't JSON (keep-alives and the like).
      }
    }
  }
}

function finalText(output) {
  return (output || [])
    .filter((item) => item.type === 'message' && item.phase !== 'commentary')
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sends one thing you said to Hermes and waits for the answer.
 * images is an optional list of data: URLs to show Hermes along with the words.
 * onTool(name) is called each time Hermes starts using a tool.
 * onImage(image) is called the moment Hermes finishes making a picture, so it
 * can be shown before Hermes has finished talking about it.
 * Resolves to { reply, images, stoppedShort }; images are the pictures that
 * were NOT already handed to onImage (ones that only showed up in the reply).
 */
export async function ask(text, { images = [], onTool, onImage, signal } = {}) {
  const { hermesKey, agentName } = getSettings();
  if (!hermesKey) throw new Error('Add your Hermes API key in Settings first.');

  const url = baseUrl();
  let res;
  try {
    res = await fetch(`${url}/v1/responses`, {
      method: 'POST',
      headers: headers(),
      signal,
      body: JSON.stringify({
        model: agentName || 'hermes-agent',
        // With pictures, the Responses API wants the words and the images as parts of one message.
        input: images.length
          ? [{
            role: 'user',
            content: [
              { type: 'input_text', text },
              ...images.map((url) => ({ type: 'input_image', image_url: url })),
            ],
          }]
          : text,
        instructions: VOICE_RULES,
        conversation: conversationName(),
        store: true,
        stream: true,
      }),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error(connectionHelp(url));
  }
  if (!res.ok) throw await errorFrom(res);

  const commentaryIds = new Set();
  const toolNames = new Map(); // call id -> tool name, to know which result is a picture
  const shown = new Set();     // pictures already handed to onImage
  let streamedText = '';
  let finished = null;
  let failure = null;

  await readEvents(res, (event) => {
    switch (event.type) {
      case 'response.output_item.added': {
        const item = event.item || {};
        if (item.type === 'function_call') {
          toolNames.set(item.call_id, item.name);
          if (onTool) onTool(item.name || 'a tool');
        }
        if (item.type === 'message' && item.phase === 'commentary') commentaryIds.add(item.id);
        break;
      }
      case 'response.output_item.done': {
        const item = event.item || {};
        if (item.type === 'function_call_output' && toolNames.get(item.call_id) === 'image_generate') {
          const made = imageFromToolResult(item.output);
          if (made && !shown.has(imageKey(made))) {
            shown.add(imageKey(made));
            if (onImage) onImage(made);
          }
        }
        break;
      }
      case 'response.output_text.delta':
        if (!commentaryIds.has(event.item_id)) streamedText += event.delta || '';
        break;
      case 'response.completed':
      case 'response.incomplete':
        finished = event.response || {};
        break;
      case 'response.failed':
      case 'response.cancelled':
        failure = event.response?.error?.message || 'Hermes could not finish that.';
        break;
      case 'error':
        failure = event.error?.message || event.message || 'Hermes reported an error.';
        break;
      default:
        break;
    }
  });

  if (failure) throw new Error(failure);
  const raw = (finished && finalText(finished.output)) || streamedText.trim();
  // Pictures mentioned in the reply come out of the text, so they are shown
  // instead of being read aloud as a web address or file path.
  const found = extractImages(raw);
  const extra = found.images.filter((image) => !shown.has(imageKey(image)));
  const reply = found.text || (found.images.length || shown.size ? 'Here you go.' : '');
  if (!reply) throw new Error("Hermes didn't send an answer back.");
  return { reply, images: extra, stoppedShort: finished?.status === 'incomplete' };
}
