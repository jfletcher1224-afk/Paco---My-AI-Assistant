// Paco's face, made of the same 1s and 0s as the background.
//
// How it works: a plain white 3D head (Three.js) is rendered off-screen at a
// tiny size, one pixel per digit. Each pixel's brightness then sets how
// bright the matching digit is, so the face shows up as lit and shadowed
// digits. The head still blinks, looks around, nods and moves its mouth.

import * as THREE from 'three';
import { CELL_W, CELL_H, FONT, FLICKER, TINTS, randomBit, blendTint } from './grid.js';

const SUPERSAMPLE = 2;  // render 2x2 pixels per digit and average them
const LEVELS = 14;      // brightness steps, drawn in batches for speed

// ---------- The 3D head ----------

function buildHead() {
  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6 });
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const ball = (r, m, seg = 48) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), m);

  const head = new THREE.Group();

  const skull = ball(1, skin, 64);
  skull.scale.set(0.86, 1.12, 0.92);
  head.add(skull);

  const jaw = new THREE.Group();
  const chin = ball(0.6, skin);
  chin.scale.set(1.05, 0.95, 1.1);
  chin.position.set(0, -0.52, 0.2);
  jaw.add(chin);
  head.add(jaw);

  for (const side of [-1, 1]) {
    const cheek = ball(0.32, skin);
    cheek.position.set(side * 0.42, -0.18, 0.6);
    head.add(cheek);
  }

  const nose = ball(0.15, skin);
  nose.scale.set(0.9, 1.1, 1.15);
  nose.position.set(0, -0.15, 0.97);
  head.add(nose);
  const bridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.32, 6, 12), skin);
  bridge.position.set(0, 0.05, 0.9);
  bridge.rotation.x = -0.28;
  head.add(bridge);

  // Brow ridges: they cast the shadows that make the eye sockets read.
  const brows = [];
  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.26, 6, 12), skin);
    brow.rotation.z = Math.PI / 2;
    brow.position.set(side * 0.32, 0.35, 0.86);
    brow.userData.side = side;
    head.add(brow);
    brows.push(brow);
  }

  // Eyes sit a little back in their sockets and are darker than the skin.
  // Blinking squashes them, so the bright skin behind shows through.
  const eyes = [];
  for (const side of [-1, 1]) {
    const socket = new THREE.Group();
    socket.position.set(side * 0.31, 0.12, 0.74);
    const eyeball = new THREE.Group();
    const white = ball(0.14, dark, 32);
    const pupil = ball(0.06, black, 16);
    pupil.scale.z = 0.4;
    pupil.position.z = 0.12;
    eyeball.add(white, pupil);
    socket.add(eyeball);
    head.add(socket);
    eyes.push({ socket, eyeball });
  }

  // Mouth: a dark opening between two lips, plus teeth that show when the
  // lips part. Its shape is set every frame from { open, wide, round }.
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.47, 0.84);
  const inside = ball(0.17, black, 32);
  inside.scale.set(1, 0.05, 0.4);
  const teeth = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.05, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.4 }),
  );
  teeth.position.z = 0.04;
  const upperLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 6, 12), skin);
  upperLip.rotation.z = Math.PI / 2;
  const lowerLip = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 12, 32, 0.85), skin);
  lowerLip.rotation.z = -Math.PI / 2 - 0.425; // a slight smile
  mouth.add(inside, teeth, upperLip, lowerLip);
  head.add(mouth);

  return { head, jaw, eyes, brows, mouth: { group: mouth, inside, teeth, upperLip, lowerLip } };
}

// ---------- The face ----------

export function createFace(canvas) {
  const ctx = canvas.getContext('2d');

  // Off-screen 3D renderer.
  const glCanvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: true });
  renderer.setClearColor(0x000000, 0);
  let target = null;
  let pixels = null;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(0, -0.08, 5.3);
  camera.lookAt(0, -0.08, 0);

  scene.add(new THREE.AmbientLight(0xffffff, 0.12));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-1.5, 2.5, 4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.45);
  fill.position.set(3, -0.5, 3);
  scene.add(fill);
  // A light from behind outlines the head, like a glowing edge.
  const rim = new THREE.DirectionalLight(0xffffff, 1.6);
  rim.position.set(0, 1, -4);
  scene.add(rim);

  const parts = buildHead();
  scene.add(parts.head);

  // ---------- Layout: line the digits up with the background grid ----------
  let cols = 0;
  let rows = 0;
  let offsetX = 0;
  let offsetY = 0;
  let chars = [];
  let cssW = 0;
  let cssH = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    cssW = rect.width || 1;
    cssH = rect.height || 1;
    canvas.width = cssW * ratio;
    canvas.height = cssH * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    // Where the background grid's cells fall inside this canvas.
    const pageX = rect.left + window.scrollX;
    const pageY = rect.top + window.scrollY;
    offsetX = -(((pageX % CELL_W) + CELL_W) % CELL_W);
    offsetY = -(((pageY % CELL_H) + CELL_H) % CELL_H);
    cols = Math.ceil((cssW - offsetX) / CELL_W);
    rows = Math.ceil((cssH - offsetY) / CELL_H);
    chars = Array.from({ length: cols * rows }, randomBit);

    const w = cols * SUPERSAMPLE;
    const h = rows * SUPERSAMPLE;
    renderer.setSize(w, h, false);
    if (target) target.dispose();
    target = new THREE.WebGLRenderTarget(w, h);
    pixels = new Uint8Array(w * h * 4);
    camera.aspect = (cols * CELL_W) / (rows * CELL_H);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', resize, { passive: true });
  resize();

  // ---------- Animation state ----------
  let state = 'idle';
  let mouthSource = () => null;
  const pointer = new THREE.Vector2(0, 0);
  const tint = [...TINTS.idle];
  const shape = { open: 0, wide: 0.2, round: 0 }; // current, smoothed mouth shape
  let mouth = 0; // = shape.open, used for nodding and brows
  let nextBlink = performance.now() + 2000;
  let blinkStart = -1;
  let doubleBlink = false;
  const saccade = new THREE.Vector2(0, 0);
  let nextSaccade = performance.now() + 1500;
  let flips = 0;
  let last = performance.now();

  window.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      THREE.MathUtils.clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1.5, 1.5),
      THREE.MathUtils.clamp(-(((e.clientY - rect.top) / rect.height) * 2 - 1), -1.5, 1.5),
    );
  });

  const lerp = THREE.MathUtils.lerp;

  function animate(now, dt) {
    const t = now / 1000;
    const ease = (speed) => 1 - Math.exp(-speed * dt);

    // Ease toward the shape for the sound being spoken. Real mouths blend
    // from one sound into the next, so this never snaps.
    const want = (state === 'speaking' && mouthSource(now)) || { open: 0, wide: 0.2, round: 0 };
    shape.open = lerp(shape.open, want.open, ease(want.open > shape.open ? 30 : 20));
    shape.wide = lerp(shape.wide, want.wide, ease(18));
    shape.round = lerp(shape.round, want.round, ease(18));
    mouth = shape.open;

    let lookX = pointer.x * 0.35;
    let lookY = pointer.y * 0.25;
    let tilt = 0;
    if (state === 'thinking') { lookX = 0.3; lookY = 0.3; tilt = 0.08; }
    if (state === 'listening') tilt = -0.07;
    if (now > nextSaccade) {
      saccade.set((Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.1);
      nextSaccade = now + 800 + Math.random() * 2400;
    }

    const head = parts.head;
    const sway = Math.sin(t * 0.6) * 0.05;
    const nod = state === 'speaking' ? Math.sin(t * 2.3) * 0.035 + mouth * 0.05 : 0;
    head.rotation.y = lerp(head.rotation.y, lookX * 0.6 + sway, ease(4));
    head.rotation.x = lerp(head.rotation.x, -lookY * 0.5 + nod + Math.sin(t * 0.45) * 0.02, ease(4));
    head.rotation.z = lerp(head.rotation.z, tilt + Math.sin(t * 0.33) * 0.02, ease(3));
    head.position.y = Math.sin(t * 1.3) * 0.015;
    const lean = state === 'listening' ? 1.04 : 1;
    head.scale.setScalar(lerp(head.scale.x, lean, ease(4)));

    for (const eye of parts.eyes) {
      eye.eyeball.rotation.y = lerp(eye.eyeball.rotation.y, lookX * 0.9 + saccade.x, ease(18));
      eye.eyeball.rotation.x = lerp(eye.eyeball.rotation.x, -lookY * 0.8 + saccade.y, ease(18));
    }

    if (blinkStart < 0 && now > nextBlink) {
      blinkStart = now;
      doubleBlink = Math.random() < 0.2;
    }
    let lid = 1;
    if (blinkStart >= 0) {
      const p = (now - blinkStart) / 150;
      if (p >= 1) {
        if (doubleBlink) { doubleBlink = false; blinkStart = now + 60; }
        else { blinkStart = -1; nextBlink = now + 2200 + Math.random() * 4000; }
      } else if (p >= 0) {
        lid = Math.abs(1 - 2 * p) * 0.95 + 0.05;
      }
    }
    for (const eye of parts.eyes) eye.socket.scale.y = lid;

    for (const brow of parts.brows) {
      const side = brow.userData.side;
      let raise = 0;
      let angle = 0;
      if (state === 'listening') raise = 0.05;
      if (state === 'thinking') raise = side > 0 ? 0.07 : -0.01;
      if (state === 'error') { raise = -0.03; angle = side * 0.2; }
      if (state === 'speaking') raise = mouth * 0.03;
      brow.position.y = lerp(brow.position.y, 0.35 + raise, ease(8));
      brow.rotation.y = lerp(brow.rotation.y, angle, ease(8));
    }

    // Mouth shape: the jaw drops for "ah", lips stretch for "ee", and push
    // forward into a small O for "oo". Lips meet for m, b and p.
    const m = parts.mouth;
    const { open, wide, round } = shape;
    m.group.scale.x = 1 + (wide - 0.2) * 0.35 - round * 0.38;
    m.group.position.z = 0.84 + round * 0.06;
    m.inside.scale.y = 0.04 + open * 0.85 + round * open * 0.25;
    m.inside.scale.x = 1 - round * 0.25;
    m.inside.position.y = -open * 0.06;
    m.teeth.visible = open > 0.1 && round < 0.6;
    m.teeth.position.y = 0.01 + open * 0.02;
    m.upperLip.position.y = 0.02 + open * 0.03;
    m.upperLip.scale.y = 1 - round * 0.3;   // capsule is turned sideways, so y is its length
    m.lowerLip.position.y = 0.275 - open * 0.18;
    m.lowerLip.scale.x = 1 - round * 0.3;
    parts.jaw.position.y = -open * 0.08;

    blendTint(tint, state, ease(5));
  }

  // Precomputed colors for each brightness level.
  function palette() {
    const out = [];
    for (let i = 0; i < LEVELS; i++) {
      const b = i / (LEVELS - 1);
      const whiten = Math.pow(b, 1.6) * 0.9;
      const c = tint.map((v) => Math.round(v + (255 - v) * whiten));
      out.push(`rgba(${c[0]},${c[1]},${c[2]},${(0.06 + 0.94 * b).toFixed(3)})`);
    }
    return out;
  }

  function draw() {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
    renderer.setRenderTarget(null);

    ctx.clearRect(0, 0, cssW, cssH);
    ctx.font = FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const w = target.width;
    const buckets = Array.from({ length: LEVELS }, () => []);
    const covered = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Average the 2x2 pixels for this digit. WebGL rows run bottom-up.
        let lum = 0;
        let alpha = 0;
        for (let sy = 0; sy < SUPERSAMPLE; sy++) {
          const py = (rows - 1 - r) * SUPERSAMPLE + sy;
          for (let sx = 0; sx < SUPERSAMPLE; sx++) {
            const p = (py * w + c * SUPERSAMPLE + sx) * 4;
            lum += pixels[p];
            alpha += pixels[p + 3];
          }
        }
        const n = SUPERSAMPLE * SUPERSAMPLE;
        const coverage = alpha / n / 255;
        if (coverage < 0.25) continue;
        // The render is in linear light; gamma-correct it so it looks right.
        let b = Math.pow(Math.min(1, lum / n / 255), 1 / 2.2);
        b = Math.min(1, Math.max(0, (b - 0.3) / 0.65)); // more contrast
        if (coverage < 0.95) b = Math.max(b, 0.55); // glowing outline
        covered.push(r * cols + c);
        buckets[Math.round(b * (LEVELS - 1))].push(r * cols + c);
      }
    }

    // Hide the background digits under the face, then draw the face digits.
    ctx.fillStyle = '#03060c';
    for (const i of covered) {
      ctx.fillRect(offsetX + (i % cols) * CELL_W, offsetY + Math.floor(i / cols) * CELL_H, CELL_W, CELL_H);
    }
    const colors = palette();
    for (let level = 0; level < LEVELS; level++) {
      ctx.fillStyle = colors[level];
      for (const i of buckets[level]) {
        ctx.fillText(chars[i], offsetX + (i % cols) * CELL_W, offsetY + Math.floor(i / cols) * CELL_H);
      }
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    animate(now, dt);

    flips += chars.length * (FLICKER[state] || 1) * 0.03 * dt;
    while (flips >= 1) {
      chars[(Math.random() * chars.length) | 0] = randomBit();
      flips -= 1;
    }

    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    setState(next) { state = next; },
    setMouthSource(fn) { mouthSource = fn; },
  };
}
