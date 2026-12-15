// The binary grid shared by the background and Paco's face, so the two line
// up cell for cell and the face looks like it's made of the same digits.

export const CELL_W = 7;    // px between columns
export const CELL_H = 10;   // px between rows
export const FONT = '9.5px Consolas, "Courier New", monospace';

// Color of the digits for each of Paco's states.
export const TINTS = {
  idle: [88, 150, 245],
  listening: [80, 185, 255],
  thinking: [255, 179, 71],
  speaking: [115, 190, 255],
  error: [255, 90, 90],
};

// How often digits flip (share of cells per second) in each state.
export const FLICKER = { idle: 0.6, listening: 1.2, thinking: 6, speaking: 1.5, error: 4 };

export const BACKGROUND_ALPHA = 0.12;

export function randomBit() {
  return Math.random() < 0.5 ? '0' : '1';
}

/** Blends the state tint toward `target` as the state changes. */
export function blendTint(current, state, amount) {
  const target = TINTS[state] || TINTS.idle;
  for (let i = 0; i < 3; i++) current[i] += (target[i] - current[i]) * amount;
  return current;
}
