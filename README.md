# Paco

Paco is a voice assistant with a face made of ones and zeros. You hold a button (or the space bar), talk, and he answers out loud while his face moves with the words.

His brain is **[Hermes Agent](https://github.com/NousResearch/hermes-agent)** by Nous Research, running on your own computer. Hermes is the part that searches the web, remembers you, runs scheduled jobs, and writes itself new skills as it learns how to do things for you. Paco is the face and voice on top of it.

## How it fits together

```
 you ──voice──▶  Paco (this web page)  ──text──▶  Hermes Agent (your computer, port 8642)
     ◀─speech──  face + voice          ◀─answer──  memory, skills, tools, web search
```

| Part | What it does |
|---|---|
| `index.html`, `style.css` | The page |
| `js/hermes.js` | Talks to Hermes's API server |
| `js/face.js` | The face: a 3D head rendered as brighter and darker digits |
| `js/lipsync.js` | Turns letters into mouth shapes ("ah", "ee", "oo", lips closed for m/b/p…) |
| `js/attach.js` | Adding pictures and screenshots (button, paste, drag and drop) and shrinking them before they're sent |
| `js/voice.js` | Listening (browser speech recognition) and talking (ElevenLabs or browser voices) |
| `js/rain.js`, `js/grid.js` | The background grid of digits |
| `hermes/SOUL.md` | Paco's personality, for Hermes |
| `vendor/` | Three.js, the 3D library (bundled so nothing loads from the internet) |

## Setup

### 1. Install Hermes Agent

Windows (PowerShell):

```powershell
iex (irm https://hermesagent.com/install.ps1)
```

Mac, Linux or WSL:

```bash
curl -fsSL https://hermesagent.com/install.sh | bash
```

The installer walks you through picking an AI model provider. Claude works well.

### 2. Give Hermes Paco's personality

Copy `hermes/SOUL.md` from this folder into your Hermes folder as `SOUL.md`. On Windows that folder is `%LOCALAPPDATA%\hermes` (press Win + R and paste that in); on Mac, Linux or WSL it's `~/.hermes`. This replaces Hermes's default personality everywhere you use Hermes, not just in Paco.

### 3. Turn on Hermes's API server

Add these lines to `.env` in the same Hermes folder (create the file if it's missing), with your own long random password in place of `make-up-a-long-password`:

```bash
API_SERVER_ENABLED=true
API_SERVER_KEY=make-up-a-long-password
API_SERVER_CORS_ORIGINS=http://localhost:8000,http://127.0.0.1:8000
```

Then start Hermes:

```bash
hermes gateway
```

It should say `API server listening on http://127.0.0.1:8642`.

### 4. Start Paco

Double-click `start-paco.bat` on Windows, or run `./start-paco.sh` on Mac or Linux. Both need Python. They serve this folder at http://localhost:8000 and open it. If you see an "already in use" message, an old copy of Paco is still running in another window; close it first.

### 5. Connect them

In Paco, click ⚙ and paste the same `API_SERVER_KEY` into **Hermes API key**. Click **SAVE & TEST**. You should see "Connected to Hermes."

Hold the mic button and talk. Use Chrome or Edge: other browsers don't support voice input.

## Showing Paco pictures and screenshots

Three ways to add a picture: tap the 📎 button, paste with **Ctrl+V** (on Windows, press Win+Shift+S, drag a box around what you want, then paste into Paco), or drag an image file onto the page. Little thumbnails appear above the text box; click the ✕ on one to remove it. Then type or hold the mic and say what you want ("what's wrong with this error?"). The pictures go along with that message and the tray empties. You can send up to 4 at once, and if you send a picture with no words, Paco is told to describe it.

Paco shrinks each picture before sending (longest side 1600 pixels, saved as JPG), because Hermes refuses requests over 10 MB. Hermes then passes the pictures to whichever AI model it's set to use. If that model can't see images, Hermes tries to describe them with its own vision tool first, which depends on how your Hermes is set up. If Paco says he can't see the picture, switch Hermes to a model that supports images with `hermes model`.

## The accent

No browser has a Mexican American English voice, so the free built-in voices will always sound off. Two ways to improve it:

- **Free:** use Microsoft Edge. Its "Natural" voices sound far less robotic than the old built-in ones, and Paco picks the best one automatically. In Settings, a Spanish (Mexico) voice reads English with a Mexican accent, but a heavy one.
- **Real accent:** use ElevenLabs.
  1. Make an account at elevenlabs.io and copy your API key.
  2. In Voices, filter by a Mexican or Latin American accent (or use Voice Design and describe the voice), add it to My Voices, and copy its voice ID. Some library voices need a paid plan.
  3. Paste both into Paco's settings and press TEST VOICE.

With ElevenLabs, the lip sync uses ElevenLabs' timing for each letter, so the mouth matches the voice exactly. With browser voices, Paco times the mouth from word boundaries instead, which is close but not exact.

## Start Paco automatically

To have Paco start every time you log in to Windows, put the Paco folder where you want to keep it (moving it later breaks this), then double-click `autostart-on.bat` once, from a normal window and not as Administrator. It sets up two things: a startup shortcut for Paco's page, which also opens it in your browser, and Hermes's own start-at-login (`hermes gateway install`). Windows may ask for permission once. To undo it, double-click `autostart-off.bat`.

## Updating Paco

Double-click `update-paco.bat`. It downloads the latest version from GitHub over your copy (no Git needed), then refresh the page with Ctrl+F5. Your key and settings stay, because the browser keeps them.

## Self-improvement

Hermes saves what it learns as **skills** in the `skills` folder inside your Hermes folder. Click 🧠 in Paco to see them. Self-written skills can be wrong, so glance at them now and then. Hermes's own docs cover how to review, edit, or require approval for new skills.

## Safety notes

- Hermes's API key gives full control of Hermes, including running commands on your computer. Keep it private, and keep Hermes on `127.0.0.1` (the default). Don't expose port 8642 to the internet.
- Paco stores his settings (including the keys) only in your browser's local storage.
- To use Paco from your phone, put both devices on [Tailscale](https://tailscale.com) rather than opening ports, and add the address you use to `API_SERVER_CORS_ORIGINS`. Voice input on a phone needs an `https://` address (Tailscale Serve can provide one).

## Changing his look

The face is a real 3D head scan (`assets/head.bin`). `js/face.js` bends it every frame: the jaw swings open, the lips stretch or purse. The dark inside of the mouth is a shape laid on the skin. The eyes are not drawn as eyeballs at all, just soft shadow painted into the skin around the eye sockets (`shadeEyes()` in `js/face.js`; change `0.88` for darker or lighter). The face uses much finer digits than the background: `CELL_W` and `CELL_H` at the top of `js/face.js` set the grain (smaller numbers mean finer and slower). Lighting is in `createFace()`, contrast and brightness are in `draw()`. Colors for each mood and the background's digit size are in `js/grid.js`. The head gets occasional glitch streaks and a few loose digits drifting off its edges; both are in `draw()` (`updateGlitches`).

The scan is bald with no facial hair. To change it, swap in another head model or add shapes in `buildHead()`.

## Credits

Head scan: "Infinite, 3D Head Scan" by Lee Perry-Smith, from [triplegangers.com](https://www.triplegangers.com), licensed under [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). See `assets/head-LICENSE.txt`. The model was converted to a compact binary file; the shape is unchanged.
