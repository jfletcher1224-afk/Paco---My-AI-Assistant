// Pictures and screenshots for Paco to look at.
//
// Three ways to add one: the paperclip button, pasting (Ctrl+V works with a
// Windows screenshot from Win+Shift+S), or dragging a file onto the page.
// Each picture is shrunk first, because Hermes refuses requests over 10 MB and
// a raw screenshot can be 5 MB by itself. The pictures ride along with the
// next thing you say or type, then the tray empties.

const MAX_PICTURES = 4;
const MAX_EDGE = 1600;       // longest side in pixels; plenty for reading a screenshot
const MAX_CHARS = 2_000_000; // per picture, as base64 text (4 of them stay under Hermes's 10 MB limit)

/** Loads an image file and returns a smaller JPEG as a data: URL. */
async function shrink(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`I couldn't open ${file.name ? `"${file.name}"` : 'that picture'}. Try a PNG or JPG.`);
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // see-through PNGs would turn black as JPEGs otherwise
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  let quality = 0.88;
  let url = canvas.toDataURL('image/jpeg', quality);
  while (url.length > MAX_CHARS && quality > 0.45) {
    quality -= 0.1;
    url = canvas.toDataURL('image/jpeg', quality);
  }
  if (url.length > MAX_CHARS) throw new Error('That picture is too big even after shrinking it. Try a smaller one.');
  return url;
}

export function createAttachments({ tray, button, fileInput, onError }) {
  // One slot per picture, in the order added. A slot fills in when its picture
  // has been shrunk, so a big one finishing late doesn't jump the queue.
  const slots = [];
  const working = new Set();

  function render() {
    tray.textContent = '';
    for (const slot of slots) {
      if (!slot.url) continue;
      const box = document.createElement('div');
      box.className = 'thumb';
      const img = document.createElement('img');
      img.src = slot.url;
      img.alt = 'A picture to send';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.title = 'Remove this picture';
      remove.setAttribute('aria-label', 'Remove this picture');
      remove.addEventListener('click', () => { slots.splice(slots.indexOf(slot), 1); render(); });
      box.append(img, remove);
      tray.appendChild(box);
    }
  }

  function add(files) {
    const images = [...files].filter((f) => f.type.startsWith('image/'));
    if (!images.length) {
      if (files.length) onError('That isn\'t a picture. I can look at PNG, JPG, GIF or WebP files.');
      return;
    }
    for (const file of images) {
      if (slots.length >= MAX_PICTURES) {
        onError(`I can look at ${MAX_PICTURES} pictures at a time. Send these first, then add more.`);
        break;
      }
      const slot = { url: null };
      slots.push(slot);
      const job = shrink(file)
        .then((url) => { slot.url = url; render(); })
        .catch((err) => { slots.splice(slots.indexOf(slot), 1); onError(err.message); })
        .finally(() => working.delete(job));
      working.add(job);
    }
  }

  button.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    add(fileInput.files);
    fileInput.value = ''; // so picking the same file again still counts
  });

  const overlayOpen = () => document.querySelector('.overlay:not(.hidden)');

  // Paste: only grab it when the clipboard really holds a picture, so normal
  // text pasting into the box is left alone.
  document.addEventListener('paste', (e) => {
    if (overlayOpen()) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    add(files);
  });

  // Drag and drop anywhere on the page.
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || overlayOpen()) return;
    e.preventDefault();
    depth++;
    document.body.classList.add('dragging');
  });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) document.body.classList.remove('dragging');
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // otherwise the browser opens the picture and leaves Paco
    depth = 0;
    document.body.classList.remove('dragging');
    if (!overlayOpen()) add(e.dataTransfer.files);
  });

  return {
    /** How many pictures are waiting (including ones still being shrunk). */
    count: () => slots.length,
    /** Hands over the waiting pictures and empties the tray. */
    async take() {
      await Promise.all([...working]);
      const out = slots.splice(0).map((slot) => slot.url).filter(Boolean);
      render();
      return out;
    },
  };
}
