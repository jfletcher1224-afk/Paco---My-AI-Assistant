// Finds the pictures Hermes made.
//
// An image can come back several ways: as a markdown image, as a MEDIA: tag
// with a file path, as a plain link, or as a plain file path. This pulls them
// all out of the reply text (so Paco never reads a web address or a file path
// out loud) and works out how the page can show each one.
//
// Pictures that Hermes saved on your computer can't be opened by a web page
// directly, so those go through Paco's own little server (serve.py), which only
// hands out pictures from inside Hermes's cache folder.

const EXT = 'png|jpe?g|gif|webp';

// ![description](address)
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
// MEDIA:/path/to/picture.png (Hermes's own tag), quoted or not. Unquoted paths may contain spaces.
const MEDIA_TAG = new RegExp(
  '[`"\'*_]{0,3}MEDIA:\\s*(`[^`\\n]+`|"[^"\\n]+"|\'[^\'\\n]+\'|(?:~/|/|[A-Za-z]:[/\\\\])[^\\n]*?\\.(?:' + EXT + '))'
  + '(?=[\\s`"\'*_,;:)\\]}.!?]|$)[`"\'*_]{0,3}',
  'gi',
);
// https://somewhere/picture.png
const IMAGE_URL = new RegExp('https?://[^\\s<>"\')\\]]+?\\.(?:' + EXT + ')(?:\\?[^\\s<>"\')\\]]*)?(?=[\\s,;:)\\]}.!?]|$)', 'gi');
// file:///C:/Users/me/picture.png
const FILE_URL = new RegExp('file://[^\\s<>"\')\\]]+?\\.(?:' + EXT + ')(?=[\\s,;:)\\]}.!?]|$)', 'gi');
// C:\Users\me\picture.png or /home/me/picture.png
const LOCAL_PATH = new RegExp('(?<![\\w./:~-])(?:[A-Za-z]:[\\\\/]|/)[^\\s<>"\'|*?]+?\\.(?:' + EXT + ')(?=[\\s,;:)\\]}.!?]|$)', 'gi');

/** Cleans up a reference Hermes gave: quotes, <>, file:// and so on. */
function tidy(ref) {
  let s = String(ref).trim();
  s = s.replace(/^[`"'<]+|[`"'>.,;:!?]+$/g, '');
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\//i, '');
    if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1); // file:///C:/... -> C:/...
    s = decodeURI(s);
  }
  return s;
}

/**
 * How the page can load a picture: the address itself for web and inline
 * pictures, or a request to Paco's own server for a file on this computer.
 * Returns { url, label, local }.
 */
export function describeImage(ref, alt = '') {
  const s = tidy(ref);
  if (/^data:image\//i.test(s) || /^https?:\/\//i.test(s)) {
    return { url: s, label: /^data:/i.test(s) ? 'a picture' : s, alt, local: false };
  }
  return { url: `/hermes-media?path=${encodeURIComponent(s)}`, label: s, alt, local: true };
}

// Two references to the same picture (a tool result and the reply text) shouldn't show twice.
export function imageKey(image) {
  return image.local ? image.label.replace(/\\/g, '/').toLowerCase() : image.url;
}

/**
 * Takes the reply text and returns { text, images }: the text with every
 * picture reference removed, and the pictures found.
 */
export function extractImages(text) {
  const images = [];
  const seen = new Set();
  const add = (ref, alt) => {
    const image = describeImage(ref, alt);
    const key = imageKey(image);
    if (!seen.has(key)) { seen.add(key); images.push(image); }
  };
  let out = String(text || '');
  out = out.replace(MARKDOWN_IMAGE, (_, alt, src) => { add(src, alt); return ' '; });
  out = out.replace(MEDIA_TAG, (_, path) => { add(path); return ' '; });
  out = out.replace(IMAGE_URL, (url) => { add(url); return ' '; });
  out = out.replace(FILE_URL, (url) => { add(url); return ' '; });
  out = out.replace(LOCAL_PATH, (path) => { add(path); return ' '; });
  out = out
    .replace(/\(\s*\)/g, ' ')        // "( )" left behind by a removed link
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[:;,]+\s*([.!?])/g, '$1') // "Made it:." after a removed tag -> "Made it." 
    .trim();
  return { text: out, images };
}

/**
 * Pulls a made picture out of an image_generate tool result, which is JSON
 * like {"success": true, "image": "<web address or file path>"}.
 * Returns null when there is no picture (including when it failed).
 */
export function imageFromToolResult(output) {
  const raw = Array.isArray(output)
    ? output.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('')
    : String(output || '');
  try {
    const data = JSON.parse(raw);
    if (data && data.success && typeof data.image === 'string' && data.image.trim()) {
      return describeImage(data.image);
    }
  } catch { /* not JSON: nothing to show */ }
  return null;
}
