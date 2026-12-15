// The full-screen grid of 1s and 0s behind Paco. Digits flip now and then,
// faster while he's thinking, and the color follows his state.

import { CELL_W, CELL_H, FONT, FLICKER, BACKGROUND_ALPHA, TINTS, randomBit, blendTint } from './grid.js';

export function createRain(canvas) {
  const ctx = canvas.getContext('2d');
  let state = 'idle';
  let cols = 0;
  let rows = 0;
  let cells = [];
  let width = 0;
  let height = 0;
  let last = performance.now();
  let flips = 0;
  const tint = [...TINTS.idle];
  let drawnTint = '';

  const color = () => `rgba(${tint.map(Math.round).join(',')},${BACKGROUND_ALPHA})`;

  function setupText() {
    ctx.font = FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  function drawCell(i, fill) {
    const x = (i % cols) * CELL_W;
    const y = Math.floor(i / cols) * CELL_H;
    ctx.fillStyle = '#03060c';
    ctx.fillRect(x, y, CELL_W, CELL_H);
    ctx.fillStyle = fill;
    ctx.fillText(cells[i], x, y);
  }

  function drawAll() {
    drawnTint = color();
    ctx.fillStyle = '#03060c';
    ctx.fillRect(0, 0, width, height);
    setupText();
    ctx.fillStyle = drawnTint;
    for (let i = 0; i < cells.length; i++) {
      ctx.fillText(cells[i], (i % cols) * CELL_W, Math.floor(i / cols) * CELL_H);
    }
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    cols = Math.ceil(width / CELL_W) + 1;
    rows = Math.ceil(height / CELL_H) + 1;
    cells = Array.from({ length: cols * rows }, randomBit);
    drawAll();
  }
  window.addEventListener('resize', resize);
  resize();

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    blendTint(tint, state, 1 - Math.exp(-5 * dt));

    // Only repaint everything while the color is changing.
    if (color() !== drawnTint) {
      drawAll();
    } else {
      setupText();
      flips += cells.length * (FLICKER[state] || 1) * 0.02 * dt;
      while (flips >= 1) {
        const i = (Math.random() * cells.length) | 0;
        cells[i] = randomBit();
        drawCell(i, drawnTint);
        flips -= 1;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { setState(next) { state = next; } };
}
