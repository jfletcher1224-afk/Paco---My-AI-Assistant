// Paco's face, made of the same 1s and 0s as the background.
//
// How it works: a plain white 3D head (Three.js) is rendered off-screen at a
// tiny size, one pixel per digit. Each pixel's brightness then sets how
// bright the matching digit is, so the face shows up as lit and shadowed
// digits. The head still blinks, looks around, nods and moves its mouth.

import * as THREE from 'three';
import { CELL_W, CELL_H, FONT, FLICKER, TINTS, randomBit, blendTint } from './grid.js';

const SUPERSAMPLE = 3;  // render 2x2 pixels per digit and average them
const LEVELS = 14;      // brightness steps, drawn in batches for speed

// ---------- The 3D head ----------
//
// A real 3D scan of a human head (see assets/head-LICENSE.txt). The scan is
// a statue: eyes shut, mouth shut. So the face is brought to life by
// reshaping the scan every frame: the jaw swings open and the lips stretch,
// round or press together. The dark opening of the mouth and the eyes are
// shapes laid on the skin, sized to match.

const LIP_Y = 0.27;    // height of the lip line on the scan
const CENTER_X = -0.11; // the face is a touch off-center in the scan
const HINGE = new THREE.Vector3(CENTER_X, 0.8, -1.3); // where the jaw pivots
const NECK = new THREE.Vector3(-0.1, -1.0, -0.5);      // where the head pivots
const MAX_JAW = 0.12;  // radians the jaw swings at full "ah"

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function loadScan() {
  const buf = await (await fetch('assets/head.bin')).arrayBuffer();
  const dv = new DataView(buf);
  const nv = dv.getUint32(0, true);
  const ni = dv.getUint32(4, true);
  const rest = new Float32Array(buf.slice(8, 8 + nv * 12));
  const normals = new Float32Array(buf.slice(8 + nv * 12, 8 + nv * 24));
  const index = new Uint16Array(buf.slice(8 + nv * 24, 8 + nv * 24 + ni * 2));
  return { nv, rest, normals, index };
}

// A grid of "how far forward is the skin" for a patch of face, so shapes
// laid on the skin can follow its curve.
function heightMap(mesh, x0, x1, y0, y1, step) {
  const ray = new THREE.Raycaster();
  const nx = Math.round((x1 - x0) / step) + 1;
  const ny = Math.round((y1 - y0) / step) + 1;
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      ray.set(new THREE.Vector3(x0 + i * step, y0 + j * step, 10), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(mesh, false)[0];
      z[j * nx + i] = hit ? hit.point.z : 0;
    }
  }
  return (x, y) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / step));
    const fy = Math.min(ny - 1.001, Math.max(0, (y - y0) / step));
    const i = Math.floor(fx), j = Math.floor(fy);
    const tx = fx - i, ty = fy - j;
    const a = z[j * nx + i] * (1 - tx) + z[j * nx + i + 1] * tx;
    const b = z[(j + 1) * nx + i] * (1 - tx) + z[(j + 1) * nx + i + 1] * tx;
    return a * (1 - ty) + b * ty;
  };
}

// A flat shape (a grid of points) that is bent to sit on the skin.
function makePatch(nu, nv, color) {
  const count = (nu + 1) * (nv + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const idx = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
    }
  }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return { mesh, geo, nu, nv };
}

function setPatch(p, fn) {
  const pos = p.geo.attributes.position;
  for (let j = 0; j <= p.nv; j++) {
    for (let i = 0; i <= p.nu; i++) {
      const [x, y, z] = fn((i / p.nu) * 2 - 1, (j / p.nv) * 2 - 1);
      pos.setXYZ(j * (p.nu + 1) + i, x, y, z);
    }
  }
  pos.needsUpdate = true;
}

// Shadow baked into the skin: dips like eye sockets, nostrils and the
// crease under the lips come out darker, bumps stay bright. Works by
// comparing each point to a blurred copy of the surface around it.
function bakeShadows(scan) {
  const n = scan.nv;
  const count = new Uint32Array(n + 1);
  for (let i = 0; i < scan.index.length; i++) count[scan.index[i] + 1] += 2;
  for (let i = 0; i < n; i++) count[i + 1] += count[i];
  const fill = new Uint32Array(count);
  const adj = new Uint32Array(count[n]);
  for (let t = 0; t < scan.index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = scan.index[t + k], b = scan.index[t + (k + 1) % 3];
      adj[fill[a]++] = b;
      adj[fill[b]++] = a;
    }
  }
  const blur = (iterations) => {
    let cur = new Float32Array(scan.rest);
    let nxt = new Float32Array(cur.length);
    for (let it = 0; it < iterations; it++) {
      for (let i = 0; i < n; i++) {
        let sx = 0, sy = 0, sz = 0;
        const from = count[i], to = count[i + 1];
        for (let e = from; e < to; e++) {
          const j = adj[e];
          sx += cur[j * 3]; sy += cur[j * 3 + 1]; sz += cur[j * 3 + 2];
        }
        const m = to - from || 1;
        nxt[i * 3] = cur[i * 3] * 0.5 + (sx / m) * 0.5;
        nxt[i * 3 + 1] = cur[i * 3 + 1] * 0.5 + (sy / m) * 0.5;
        nxt[i * 3 + 2] = cur[i * 3 + 2] * 0.5 + (sz / m) * 0.5;
      }
      [cur, nxt] = [nxt, cur];
    }
    return cur;
  };
  const fine = blur(6);
  const broad = blur(24);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const nx = scan.normals[i * 3], ny = scan.normals[i * 3 + 1], nz = scan.normals[i * 3 + 2];
    const cav = (m) => (m[i * 3] - scan.rest[i * 3]) * nx + (m[i * 3 + 1] - scan.rest[i * 3 + 1]) * ny + (m[i * 3 + 2] - scan.rest[i * 3 + 2]) * nz;
    const c = cav(fine) * 1.0 + cav(broad) * 0.5; // positive = a dip
    const ao = c > 0 ? 1 - Math.min(1, c / 0.16) * 0.9 : Math.min(1.12, 1 - c * 0.3);
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = ao;
  }
  return colors;
}

async function buildHead() {
  const scan = await loadScan();
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(scan.rest);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(scan.normals), 3));
  geo.setIndex(new THREE.BufferAttribute(scan.index, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(bakeShadows(scan), 3));
  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, vertexColors: true });
  const mesh = new THREE.Mesh(geo, skin);
  mesh.frustumCulled = false;
  mesh.updateMatrixWorld(true);

  const zMouth = heightMap(mesh, -1.3, 1.1, -0.4, 0.9, 0.05);
  const zEyes = heightMap(mesh, -1.6, 1.4, 1.3, 2.4, 0.05);

  // Which vertices can ever move, and their fixed jaw weights.
  const rest = scan.rest;
  const jawWeight = new Float32Array(scan.nv);
  const mouthZone = [];
  const headWeight = new Float32Array(scan.nv);
  for (let i = 0; i < scan.nv; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
    const wx = 1 - smooth(1.0, 2.2, Math.abs(x - CENTER_X));
    const wy = 1 - smooth(LIP_Y - 0.06, LIP_Y + 0.02, y);
    const wz = smooth(-0.6, 0.9, z);
    const wn = 1 - smooth(-0.9, -1.8, y);
    jawWeight[i] = wx * wy * wz * wn;
    if (jawWeight[i] > 0.001 || (Math.abs(x - CENTER_X) < 1.3 && y > -0.9 && y < 1.0 && z > 0.5)) mouthZone.push(i);
    headWeight[i] = smooth(-2.0, -0.4, y);
  }

  // Shapes laid on the skin.
  const mouthDark = makePatch(28, 6, 0x000000);
  const teeth = makePatch(28, 1, 0xc8c8c8);
  const sclera = [makePatch(14, 4, 0xcfcfcf), makePatch(14, 4, 0xcfcfcf)];
  const iris = [makePatch(10, 4, 0x000000), makePatch(10, 4, 0x000000)];
  const face = new THREE.Group(); // moves with the head
  face.matrixAutoUpdate = false;
  face.add(mouthDark.mesh, teeth.mesh, ...sclera.map((e) => e.mesh), ...iris.map((e) => e.mesh));
  const brows = [makePatch(12, 1, 0x666666), makePatch(12, 1, 0x666666)];
  face.add(brows[0].mesh, brows[1].mesh);
  const root = new THREE.Group();
  root.add(mesh, face);

  const eyeRest = [
    { cx: -0.86, cy: 1.74, hw: 0.36 },
    { cx: 0.62, cy: 1.74, hw: 0.36 },
  ];

  return {
    root, mesh, geo, face, mouthDark, teeth, sclera, iris, brows, eyeRest,
    rest, jawWeight, mouthZone, headWeight, zMouth, zEyes, pos,
  };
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
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  camera.position.set(-0.1, 1.3, 9.5);
  camera.lookAt(-0.1, 1.3, 0);

  scene.add(new THREE.AmbientLight(0xffffff, 0.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.3);
  key.position.set(-3.2, 2.6, 3.4); // from the upper left, so features cast shadows
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.22);
  fill.position.set(3, -0.5, 3);
  scene.add(fill);
  // A light from behind outlines the head, like a glowing edge.
  const rim = new THREE.DirectionalLight(0xffffff, 1.2);
  rim.position.set(0, 1, -4);
  scene.add(rim);

  let parts = null; // the head, once its scan has loaded
  buildHead().then((p) => { parts = p; scene.add(p.root); });

  // ---------- Layout: line the digits up with the background grid ----------
  let cols = 0;
  let rows = 0;
  let offsetX = 0;
  let offsetY = 0;
  let chars = [];
  let noise = new Float32Array(0); // fixed random value per digit, for the halftone look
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
    noise = Float32Array.from({ length: cols * rows }, Math.random);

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
  let smoothWhite = 1;
  let last = performance.now();

  window.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      THREE.MathUtils.clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1.5, 1.5),
      THREE.MathUtils.clamp(-(((e.clientY - rect.top) / rect.height) * 2 - 1), -1.5, 1.5),
    );
  });

  const lerp = THREE.MathUtils.lerp;

  // Current head pose and gaze (smoothed).
  const pose = { yaw: 0, pitch: 0, roll: 0, gx: 0, gy: 0, lift: 0 };
  let lid = 1;
  let browRaise = [0, 0];
  const headMatrix = new THREE.Matrix4();
  const tmpM = new THREE.Matrix4();
  const tmpE = new THREE.Euler();
  const v3 = new THREE.Vector3();
  let deformed = null;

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
      saccade.set((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3);
      nextSaccade = now + 800 + Math.random() * 2400;
    }

    const sway = Math.sin(t * 0.6) * 0.04;
    const nod = state === 'speaking' ? Math.sin(t * 2.3) * 0.03 + mouth * 0.04 : 0;
    pose.yaw = lerp(pose.yaw, lookX * 0.45 + sway, ease(4));
    pose.pitch = lerp(pose.pitch, -lookY * 0.35 + nod + Math.sin(t * 0.45) * 0.015, ease(4));
    pose.roll = lerp(pose.roll, tilt * 0.8 + Math.sin(t * 0.33) * 0.015, ease(3));
    pose.lift = lerp(pose.lift, state === 'listening' ? 0.12 : 0, ease(4));
    pose.gx = lerp(pose.gx, THREE.MathUtils.clamp(lookX * 1.4 + saccade.x, -1, 1), ease(18));
    pose.gy = lerp(pose.gy, THREE.MathUtils.clamp(lookY * 1.2 + saccade.y, -1, 1), ease(18));

    if (blinkStart < 0 && now > nextBlink) {
      blinkStart = now;
      doubleBlink = Math.random() < 0.2;
    }
    lid = 1;
    if (blinkStart >= 0) {
      const p = (now - blinkStart) / 150;
      if (p >= 1) {
        if (doubleBlink) { doubleBlink = false; blinkStart = now + 60; }
        else { blinkStart = -1; nextBlink = now + 2200 + Math.random() * 4000; }
      } else if (p >= 0) {
        lid = Math.abs(1 - 2 * p);
      }
    }
    for (const side of [0, 1]) {
      const s = side ? 1 : -1;
      let raise = 0;
      if (state === 'listening') raise = 0.05;
      if (state === 'thinking') raise = s > 0 ? 0.08 : -0.01;
      if (state === 'error') raise = -0.04;
      if (state === 'speaking') raise = mouth * 0.04;
      browRaise[side] = lerp(browRaise[side], raise, ease(8));
    }

    blendTint(tint, state, ease(5));
    if (parts) updateHead(now);
  }

  function updateHead(now) {
    const { rest, pos, geo, jawWeight, mouthZone, headWeight } = parts;
    if (!deformed) deformed = new Float32Array(rest);
    const { open, wide, round } = shape;

    // Head pose: turn about the neck.
    tmpE.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    headMatrix.makeTranslation(NECK.x, NECK.y, NECK.z);
    headMatrix.multiply(tmpM.makeRotationFromEuler(tmpE));
    headMatrix.multiply(tmpM.makeTranslation(-NECK.x, -NECK.y, -NECK.z));
    headMatrix.premultiply(tmpM.makeTranslation(0, Math.sin(now / 1000 * 1.3) * 0.02 + pose.lift * 0.3, pose.lift));
    const e = headMatrix.elements;

    // Jaw and lips.
    const theta = open * MAX_JAW;
    const drop = theta * 3.4; // how far the lower lip falls at full swing
    for (const i of mouthZone) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
      let px = x, py = y, pz = z;
      const w = jawWeight[i];
      if (w > 0 && theta > 0) {
        const a = theta * w;
        const c = Math.cos(a), s = Math.sin(a);
        const dy = y - HINGE.y, dz = z - HINGE.z;
        py = HINGE.y + dy * c - dz * s;
        pz = HINGE.z + dy * s + dz * c;
      }
      const dx = x - CENTER_X;
      const f = (1 - smooth(0.45, 1.15, Math.abs(dx))) * (1 - smooth(0.12, 0.6, Math.abs(y - LIP_Y)));
      px = CENTER_X + dx * (1 + f * (wide - 0.2) * 0.25 - f * round * 0.4);
      pz += f * round * 0.2;
      deformed[i * 3] = px; deformed[i * 3 + 1] = py; deformed[i * 3 + 2] = pz;
    }

    // Apply the head pose; the neck and shoulders only follow a little.
    for (let i = 0; i < parts.rest.length / 3; i++) {
      const x = deformed[i * 3], y = deformed[i * 3 + 1], z = deformed[i * 3 + 2];
      const tx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const ty = e[1] * x + e[5] * y + e[9] * z + e[13];
      const tz = e[2] * x + e[6] * y + e[10] * z + e[14];
      const h = headWeight[i];
      pos[i * 3] = x + (tx - x) * h;
      pos[i * 3 + 1] = y + (ty - y) * h;
      pos[i * 3 + 2] = z + (tz - z) * h;
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();

    // Shapes on the skin move with the head.
    parts.face.matrix.copy(headMatrix);
    parts.face.matrixWorldNeedsUpdate = true;

    // Mouth opening.
    const top = (u) => LIP_Y + 0.02 - 0.05 * u * u;
    const H = 0.03 + drop;
    const halfW = 0.5 * (1 + (wide - 0.2) * 0.25) * (1 - round * 0.4);
    const pushZ = (u) => 0.2 * round * (1 - smooth(0.45, 1.15, Math.abs(u * halfW)));
    const mouthZ = (x) => parts.zMouth(x, LIP_Y) + 0.05;
    setPatch(parts.mouthDark, (u, v) => {
      const x = CENTER_X + u * halfW;
      const yTop = top(u);
      const hgt = H * Math.pow(Math.max(0, 1 - u * u), 0.6);
      const y = yTop - ((v + 1) / 2) * hgt;
      return [x, y, mouthZ(x) + pushZ(u)];
    });
    const showTeeth = smooth(0.1, 0.25, open) * (1 - smooth(0.3, 0.7, round));
    setPatch(parts.teeth, (u, v) => {
      const x = CENTER_X + u * halfW * 0.85;
      const yTop = top(u * 0.85) - 0.005;
      const hgt = Math.min(0.1, H * 0.45) * Math.pow(Math.max(0, 1 - u * u), 0.5) * showTeeth;
      const y = yTop - ((v + 1) / 2) * hgt;
      return [x, y, mouthZ(x) + pushZ(u) + 0.01];
    });
    parts.mouthDark.mesh.visible = true;
    parts.teeth.mesh.visible = showTeeth > 0.01;

    // Eyes.
    const openness = 0.17 * lid * (state === 'error' ? 0.8 : 1) * (state === 'thinking' ? 0.9 : 1);
    for (let k = 0; k < 2; k++) {
      const eye = parts.eyeRest[k];
      const inner = k === 0 ? 1 : -1; // which way is toward the nose
      const slitY = (t) => 1.715 + 0.095 * smooth(0.2, 1, t);
      const almond = (u) => Math.pow(Math.max(0, 1 - u * u), 0.6);
      const ey = (u) => slitY(u * inner);
      setPatch(parts.sclera[k], (u, v) => {
        const x = eye.cx + u * eye.hw;
        const y = ey(u) + (v >= 0 ? v * openness * 0.75 : v * openness * 0.25) * almond(u);
        return [x, y, parts.zEyes(x, y) + 0.04];
      });
      const ir = 0.085;
      const icx = eye.cx + pose.gx * 0.14;
      const icy = ey(0) + openness * 0.22 + pose.gy * 0.02;
      const iry = Math.min(ir, Math.max(0.005, openness * 0.42));
      setPatch(parts.iris[k], (u, v) => {
        const a = Math.atan2(v, u), r = Math.min(1, Math.hypot(u, v));
        const x = icx + Math.cos(a) * r * ir;
        const y = icy + Math.sin(a) * r * iry;
        return [x, y, parts.zEyes(x, y) + 0.055];
      });
      parts.iris[k].mesh.visible = parts.sclera[k].mesh.visible = openness > 0.012;
      const brow = parts.brows[k];
      const by = 2.14 + browRaise[k];
      setPatch(brow, (u, v) => {
        const x = eye.cx + u * 0.46 - inner * 0.02;
        const tt = u * inner; // + toward nose
        const y = by + 0.07 * (1 - tt * tt) - 0.05 * smooth(0.4, 1, tt) + v * 0.035;
        return [x, y, parts.zEyes(x, y) + 0.03];
      });
    }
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
    if (!parts) { ctx.clearRect(0, 0, cssW, cssH); return; }
    const buckets = Array.from({ length: LEVELS }, () => []);
    const covered = [];
    const n = SUPERSAMPLE * SUPERSAMPLE;

    // Pass 1: how bright is each digit's patch of the render, and how much of it is head?
    const lums = new Float32Array(cols * rows);
    const cover = new Float32Array(cols * rows);
    const hist = new Uint32Array(64);
    let counted = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let lum = 0;
        let alpha = 0;
        for (let sy = 0; sy < SUPERSAMPLE; sy++) {
          const py = (rows - 1 - r) * SUPERSAMPLE + sy; // WebGL rows run bottom-up
          for (let sx = 0; sx < SUPERSAMPLE; sx++) {
            const p = (py * w + c * SUPERSAMPLE + sx) * 4;
            lum += pixels[p];
            alpha += pixels[p + 3];
          }
        }
        const i = r * cols + c;
        cover[i] = alpha / n / 255;
        // The render is in linear light; gamma-correct it so it looks right.
        lums[i] = Math.pow(Math.min(1, lum / n / 255), 1 / 2.2);
        if (cover[i] >= 0.95) { hist[Math.min(63, (lums[i] * 63) | 0)]++; counted++; }
      }
    }
    // Local contrast: push each digit away from the average of its
    // neighbors. This is what makes eyes, nostrils and lips stand out.
    const R = 4;
    const tmpA = new Float32Array(cols * rows);
    const tmpC = new Float32Array(cols * rows);
    const blurA = new Float32Array(cols * rows);
    const blurC = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sa = 0, sc = 0;
        for (let k = Math.max(0, c - R); k <= Math.min(cols - 1, c + R); k++) {
          sa += lums[r * cols + k] * cover[r * cols + k];
          sc += cover[r * cols + k];
        }
        tmpA[r * cols + c] = sa; tmpC[r * cols + c] = sc;
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sa = 0, sc = 0;
        for (let k = Math.max(0, r - R); k <= Math.min(rows - 1, r + R); k++) {
          sa += tmpA[k * cols + c];
          sc += tmpC[k * cols + c];
        }
        blurA[r * cols + c] = sa; blurC[r * cols + c] = sc;
      }
    }
    for (let i = 0; i < cols * rows; i++) {
      if (cover[i] < 0.95 || blurC[i] < 1) continue;
      const local = blurA[i] / blurC[i];
      lums[i] = Math.min(1.2, Math.max(0, lums[i] + 1.0 * (lums[i] - local)));
    }
    // Rebuild the brightness histogram on the sharpened values.
    hist.fill(0);
    counted = 0;
    for (let i = 0; i < cols * rows; i++) {
      if (cover[i] >= 0.95) { hist[Math.min(63, (Math.min(1, lums[i]) * 63) | 0)]++; counted++; }
    }
    // Scale so the brightest spots of the face are about full brightness,
    // whatever the lighting happens to give.
    let white = 1;
    if (counted > 50) {
      let acc = 0;
      for (let k = 63; k >= 0; k--) {
        acc += hist[k];
        if (acc > counted * 0.04) { white = Math.max(0.35, (k + 1) / 63); break; }
      }
    }
    smoothWhite = lerp(smoothWhite, white, 0.08);

    // Pass 2: turn each digit's brightness into a brightness level.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (cover[i] < 0.25) continue;
        let b = Math.min(1, lums[i] / smoothWhite);
        b = Math.pow(Math.max(0, (b - 0.04) / 0.96), 0.85); // lift the mid-tones
        if (cover[i] < 0.95) b = Math.max(b, 0.5); // glowing outline
        // The bust fades out toward the bottom edge instead of ending in a hard line.
        b *= 1 - smooth(0.78, 0.97, r / rows);
        if (b < 0.03) continue;
        covered.push(i);
        // Halftone: shadows get sparse digits, highlights get a full dense field.
        if (b < 0.4 && noise[i] > (b / 0.4) * 0.9 + 0.1) continue;
        buckets[Math.round(b * (LEVELS - 1))].push(i);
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
