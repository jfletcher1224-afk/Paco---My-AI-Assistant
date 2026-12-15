// Paco's own settings, kept in this browser's localStorage.
// Memories, skills and conversation history live in Hermes, not here.

const SETTINGS_KEY = 'paco.settings';
const CONVERSATION_KEY = 'paco.conversation';

const DEFAULT_SETTINGS = {
  hermesUrl: 'http://127.0.0.1:8642',
  hermesKey: '',
  agentName: 'hermes-agent',
  elevenKey: '',
  elevenVoice: '',
  browserVoice: '',
};

export function getSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// Hermes keeps each conversation under a name. Paco reuses one name until
// you start a new conversation.
export function conversationName() {
  let name = localStorage.getItem(CONVERSATION_KEY);
  if (!name) name = newConversationName();
  return name;
}

export function newConversationName() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const name = `paco-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
  localStorage.setItem(CONVERSATION_KEY, name);
  return name;
}
