// Planted by Strangers: drawing engine (same code as the videos, without the rules that choose a flower)
const PBS = (() => {
// Deterministic helpers: every flower is derived from a string seed (the commenter's
// name + comment id), so the same person always gets the same flower, in every render
// and on the website.

function hashString(str) {
  // FNV-1a 32 bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
const easeOutBack = (t) => {
  t = clamp(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
// progress of t inside [a,b]
const seg = (t, a, b) => clamp((t - a) / (b - a));

function mixColor(c1, c2, t) {
  const a = hexToRgb(c1);
  const b = hexToRgb(c2);
  const r = Math.round(lerp(a[0], b[0], t));
  const g = Math.round(lerp(a[1], b[1], t));
  const bl = Math.round(lerp(a[2], b[2], t));
  return `rgb(${r},${g},${bl})`;
}

function hexToRgb(hex) {
  if (hex.startsWith('rgb')) return hex.match(/[\d.]+/g).slice(0, 3).map(Number);
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// Scene drawing for the comment garden: sky, hills, meadow, perspective camera,
// name tags, captions and the small UI badge. Pure Canvas-2D, so it runs in Node
// (video render) and in the browser (website) alike.
let W = 1080;
let H = 1920;
// stills (banner, profile picture) use other canvas sizes
function setSize(w, h) {
  W = w;
  H = h;
}

const FONT = {
  caption: 'NunitoBlack',
  ui: 'NunitoBold',
  title: 'FrauncesBold',
  tag: 'CaveatBold',
};

// ---------- camera ----------
// The garden lives on the ground plane (x right, z away). The camera orbits the
// garden centre: theta = orbit angle, D = distance, camH = height above ground.
function project(cam, wx, wz) {
  const c = Math.cos(cam.theta);
  const s = Math.sin(cam.theta);
  const x = wx * c - wz * s;
  const z = wx * s + wz * c;
  const depth = z + cam.D;
  if (depth < 0.6) return null;
  const k = cam.f / depth;
  return { sx: W / 2 + (x + (cam.panX || 0)) * k, sy: cam.horizon + cam.camH * k, s: k, depth, fx: x };
}

// Sunflower-seed spiral: flower #0 sits in the centre, later flowers grow outwards.
function gardenPos(i, spacing = 0.5) {
  const a = i * 2.399963229728653;
  const r = spacing * Math.sqrt(i + 0.35);
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

// ---------- sky and landscape ----------
const CLOUDS = [
  { x: 0.12, y: 0.115, k: 1.0, v: 0.006 },
  { x: 0.62, y: 0.2, k: 0.7, v: 0.004 },
  { x: 0.9, y: 0.085, k: 0.85, v: 0.005 },
  { x: 0.35, y: 0.3, k: 0.5, v: 0.003 },
];

function cloud(ctx, x, y, k, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#FFF6E9';
  const blobs = [
    [0, 0, 70], [70, -28, 86], [150, -8, 74], [215, 10, 52], [-58, 14, 46], [80, 24, 80],
  ];
  ctx.beginPath();
  for (const [bx, by, br] of blobs) {
    ctx.moveTo(x + (bx + br) * k, y + by * k);
    ctx.arc(x + bx * k, y + by * k, br * k, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

function hillPath(ctx, baseY, amp, freq, phase) {
  ctx.beginPath();
  ctx.moveTo(-20, H);
  for (let x = -20; x <= W + 20; x += 12) {
    const y = baseY - amp * (Math.sin(x * freq + phase) * 0.6 + Math.sin(x * freq * 2.3 + phase * 1.7) * 0.4);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W + 20, H);
  ctx.closePath();
}

function hillY(x, baseY, amp, freq, phase) {
  return baseY - amp * (Math.sin(x * freq + phase) * 0.6 + Math.sin(x * freq * 2.3 + phase * 1.7) * 0.4);
}

function drawSky(ctx, cam, t) {
  const hz = cam.horizon;
  const g = ctx.createLinearGradient(0, 0, 0, hz + 40);
  g.addColorStop(0, '#6FB6EA');
  g.addColorStop(0.45, '#A9D8F2');
  g.addColorStop(0.8, '#FFE7C2');
  g.addColorStop(1, '#FFD7A6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, hz + 60);

  // sun
  const sunX = W * 0.74 - cam.theta * 260;
  const sunY = hz - 150;
  const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 620);
  sg.addColorStop(0, 'rgba(255,246,214,0.95)');
  sg.addColorStop(0.12, 'rgba(255,236,180,0.55)');
  sg.addColorStop(0.45, 'rgba(255,220,160,0.16)');
  sg.addColorStop(1, 'rgba(255,220,160,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, hz + 60);
  ctx.fillStyle = '#FFF8E1';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 58, 0, Math.PI * 2);
  ctx.fill();

  for (const c of CLOUDS) {
    let x = ((c.x + t * c.v - cam.theta * 0.12) % 1.3 + 1.3) % 1.3;
    cloud(ctx, x * W - 200, c.y * H + (hz - 760) * 0.5, c.k, 0.92);
  }

  // far hills (hazy) with a little orbit parallax
  const p1 = cam.theta * 1.3;
  ctx.fillStyle = '#B9DDC0';
  hillPath(ctx, hz - 6, 54, 0.0042, 1.2 + p1);
  ctx.fill();
  ctx.fillStyle = '#93CC9C';
  hillPath(ctx, hz + 14, 38, 0.0061, 4.0 + p1 * 1.7);
  ctx.fill();

  // storybook trees on the middle hill
  const rnd = mulberry32(77);
  for (let i = 0; i < 9; i++) {
    const bx = ((rnd() * 1.5 - 0.25 - cam.theta * 0.35) * W);
    const size = 22 + rnd() * 26;
    if (bx < -80 || bx > W + 80) continue;
    const by = hillY(bx, hz + 14, 38, 0.0061, 4.0 + p1 * 1.7) + 6;
    ctx.fillStyle = '#6E5A3A';
    ctx.fillRect(bx - 3, by - size * 1.1, 6, size * 1.1);
    ctx.fillStyle = i % 2 ? '#6FB37C' : '#7EBF86';
    ctx.beginPath();
    ctx.arc(bx, by - size * 1.5, size, 0, Math.PI * 2);
    ctx.arc(bx - size * 0.6, by - size * 1.15, size * 0.7, 0, Math.PI * 2);
    ctx.arc(bx + size * 0.6, by - size * 1.15, size * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
}

let TUFTS = null;
function tufts() {
  if (TUFTS) return TUFTS;
  const rnd = mulberry32(4242);
  TUFTS = [];
  for (let i = 0; i < 2600; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 46;
    TUFTS.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, h: 0.1 + rnd() * 0.16, ph: rnd() * 6.28, tone: rnd() });
  }
  return TUFTS;
}

let PATCHES = null;
function patches() {
  if (PATCHES) return PATCHES;
  const rnd = mulberry32(99);
  PATCHES = [];
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 40;
    PATCHES.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, R: 1.2 + rnd() * 3.2, light: rnd() < 0.5 });
  }
  return PATCHES;
}

function drawGround(ctx, cam, t) {
  const hz = cam.horizon;
  const g = ctx.createLinearGradient(0, hz, 0, H);
  g.addColorStop(0, '#A6D98A');
  g.addColorStop(0.12, '#86CB7C');
  g.addColorStop(0.5, '#5FB36B');
  g.addColorStop(1, '#3E955A');
  ctx.fillStyle = g;
  ctx.fillRect(0, hz + 22, W, H - hz);
  // soft rolling edge so the horizon is not a ruler line
  ctx.fillStyle = '#A6D98A';
  hillPath(ctx, hz + 30, 14, 0.0035, 2.2 + cam.theta * 2.2);
  ctx.fill();
  ctx.fillStyle = g;
  ctx.fillRect(0, hz + 46, W, H - hz);

  // the website moves its look-at point around the garden; gx/gz keep the meadow in step
  const gx = cam.gx || 0;
  const gz = cam.gz || 0;
  for (const p of patches()) {
    const pr = project(cam, p.x - gx, p.z - gz);
    if (!pr || pr.sy > H + 300 || pr.sx < -500 || pr.sx > W + 500) continue;
    const rx = p.R * pr.s;
    const ry = rx * clamp(cam.camH / pr.depth, 0.05, 0.9);
    if (pr.sy - ry < hz + 40) continue;
    ctx.fillStyle = p.light ? 'rgba(190,235,150,0.16)' : 'rgba(40,110,70,0.12)';
    ctx.beginPath();
    ctx.ellipse(pr.sx, pr.sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  for (const tf of tufts()) {
    const pr = project(cam, tf.x - gx, tf.z - gz);
    if (!pr || pr.s < 14 || pr.sy > H + 40 || pr.sy < hz + 50 || pr.sx < -40 || pr.sx > W + 40) continue;
    const h = tf.h * pr.s;
    const sway = Math.sin(t * 1.6 + tf.ph) * h * 0.18;
    ctx.strokeStyle = tf.tone < 0.5 ? 'rgba(52,128,74,0.75)' : 'rgba(150,214,120,0.7)';
    ctx.lineWidth = Math.max(1, pr.s * 0.012);
    ctx.beginPath();
    ctx.moveTo(pr.sx, pr.sy);
    ctx.lineTo(pr.sx + sway - h * 0.25, pr.sy - h * 0.8);
    ctx.moveTo(pr.sx, pr.sy);
    ctx.lineTo(pr.sx + sway, pr.sy - h);
    ctx.moveTo(pr.sx, pr.sy);
    ctx.lineTo(pr.sx + sway + h * 0.28, pr.sy - h * 0.75);
    ctx.stroke();
  }
}

// floating pollen / light motes
function drawMotes(ctx, cam, t, strength = 1) {
  const rnd = mulberry32(31337);
  ctx.save();
  for (let i = 0; i < 46; i++) {
    const bx = rnd() * W;
    const by = cam.horizon - 120 + rnd() * (H - cam.horizon + 100);
    const sp = 0.15 + rnd() * 0.4;
    const ph = rnd() * 6.28;
    const x = (bx + t * 26 * sp + Math.sin(t * sp + ph) * 30 + W) % W;
    const y = by + Math.sin(t * 0.7 * sp + ph * 2) * 40 - t * 6 * sp;
    const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.3 + ph * 3));
    const r = 2 + rnd() * 4;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
    gr.addColorStop(0, `rgba(255,250,215,${0.75 * tw * strength})`);
    gr.addColorStop(1, 'rgba(255,250,215,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
  }
  ctx.restore();
}

function drawLightAndVignette(ctx, cam) {
  const sunX = W * 0.74 - cam.theta * 260;
  const sunY = cam.horizon - 150;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const lg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 1500);
  lg.addColorStop(0, 'rgba(255,214,150,0.30)');
  lg.addColorStop(0.5, 'rgba(255,200,140,0.10)');
  lg.addColorStop(1, 'rgba(255,200,140,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const vg = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.42, W / 2, H * 0.52, H * 0.82);
  vg.addColorStop(0, 'rgba(20,40,30,0)');
  vg.addColorStop(1, 'rgba(20,40,30,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

// colour grade for a different time of day (the scene itself is drawn in morning colours)
function drawGrade(ctx, mood) {
  if (mood !== 'evening') return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#7C86C9');
  g.addColorStop(0.3, '#F2A7A0');
  g.addColorStop(0.42, '#FFC79A');
  g.addColorStop(0.6, '#C9B48E');
  g.addColorStop(1, '#8E9A86');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'screen';
  const w = ctx.createRadialGradient(W * 0.72, H * 0.3, 0, W * 0.72, H * 0.3, H * 0.6);
  w.addColorStop(0, 'rgba(255,170,110,0.38)');
  w.addColorStop(1, 'rgba(255,170,110,0)');
  ctx.fillStyle = w;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---------- overlays ----------
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** handwritten name tag floating above a flower head */
function drawTag(ctx, hx, hy, r, text, k = 1, size = 58, sub = null) {
  if (k <= 0.01) return;
  const pop = easeOutBack(clamp(k));
  ctx.save();
  ctx.globalAlpha *= clamp(k * 1.6);
  ctx.font = `${size}px ${FONT.tag}`;
  let tw = ctx.measureText(text).width;
  // the small second line (species, planter) never drops below a readable size
  const subSize = Math.max(24, Math.round(size * 0.46));
  if (sub) {
    ctx.font = `${subSize}px ${FONT.ui}`;
    tw = Math.max(tw, ctx.measureText(sub).width);
    ctx.font = `${size}px ${FONT.tag}`;
  }
  const padX = size * 0.42;
  const bw = tw + padX * 2;
  const bh = sub ? size * 1.24 + subSize * 1.5 : size * 1.28;
  const gap = r + size * 0.55;
  const cx = clamp(hx, bw / 2 + 30, W - bw / 2 - 30);
  const cy = hy - gap - bh / 2;
  ctx.translate(cx, cy + bh / 2 + gap * 0.5);
  ctx.scale(pop, pop);
  ctx.translate(-cx, -(cy + bh / 2 + gap * 0.5));
  // string
  ctx.strokeStyle = 'rgba(90,70,50,0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(hx, hy - r * 0.6);
  ctx.lineTo(cx, cy + bh / 2);
  ctx.stroke();
  // card
  ctx.shadowColor = 'rgba(30,40,30,0.28)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFF9EC';
  roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, bh * 0.36);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#4A3426';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, sub ? cy - bh / 2 + size * 0.66 : cy + size * 0.02);
  if (sub) {
    ctx.font = `${subSize}px ${FONT.ui}`;
    ctx.fillStyle = '#8A6B4A';
    ctx.fillText(sub, cx, cy + bh / 2 - subSize * 1.0);
  }
  ctx.restore();
}

function wrapLines(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** big spoken-word caption, centred in the safe area */
function drawCaption(ctx, text, k, y = 1420, size = 84) {
  if (!text || k <= 0.01) return;
  ctx.save();
  ctx.font = `${size}px ${FONT.caption}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapLines(ctx, text, 880);
  const lh = size * 1.14;
  const pop = 0.86 + 0.14 * easeOutBack(clamp(k));
  ctx.translate(W / 2, y);
  ctx.scale(pop, pop);
  ctx.globalAlpha *= clamp(k * 2.2);
  ctx.lineJoin = 'round';
  lines.forEach((ln, i) => {
    const yy = (i - (lines.length - 1) / 2) * lh;
    ctx.strokeStyle = 'rgba(24,52,36,0.92)';
    ctx.lineWidth = size * 0.2;
    ctx.strokeText(ln, 0, yy);
    ctx.fillStyle = '#FFFDF4';
    ctx.fillText(ln, 0, yy);
  });
  ctx.restore();
}

function sprout(ctx, x, y, s, color = '#3E9A5B') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - s * 0.62);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x - s * 0.25, y - s * 0.8, s * 0.3, s * 0.15, 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + s * 0.25, y - s * 0.8, s * 0.3, s * 0.15, -0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** top badge: "DAY 1 · 1 flower" */
function drawBadge(ctx, day, countText, k = 1) {
  if (k <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k);
  const y = 250;
  ctx.font = `62px ${FONT.title}`;
  const dayText = `DAY ${day}`;
  const w1 = ctx.measureText(dayText).width;
  ctx.font = `44px ${FONT.ui}`;
  const w2 = countText ? ctx.measureText(countText).width : 0;
  const padX = 38;
  const icon = 56;
  const gapMid = countText ? 34 : 0;
  const bw = padX + icon + 14 + w1 + gapMid + w2 + padX;
  const bh = 104;
  const x = (W - bw) / 2;
  ctx.translate(W / 2, y);
  const pop = 0.9 + 0.1 * easeOutBack(clamp(k));
  ctx.scale(pop, pop);
  ctx.translate(-W / 2, -y);
  ctx.shadowColor = 'rgba(20,40,30,0.25)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = 'rgba(255,249,236,0.96)';
  roundRect(ctx, x, y - bh / 2, bw, bh, bh / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  sprout(ctx, x + padX + icon / 2, y + 26, 56);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2F5D3A';
  ctx.font = `62px ${FONT.title}`;
  ctx.fillText(dayText, x + padX + icon + 14, y + 3);
  if (countText) {
    ctx.fillStyle = 'rgba(47,93,58,0.35)';
    ctx.fillRect(x + padX + icon + 14 + w1 + gapMid / 2 - 2, y - 24, 4, 48);
    ctx.fillStyle = '#5B7A52';
    ctx.font = `44px ${FONT.ui}`;
    ctx.fillText(countText, x + padX + icon + 14 + w1 + gapMid, y + 3);
  }
  ctx.restore();
}

/** a planting spot that is still waiting for its flower */
function drawSeedSpot(ctx, pr, k, t) {
  if (k <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= clamp(k);
  const rx = pr.s * 0.2;
  const ry = rx * 0.34;
  ctx.fillStyle = 'rgba(92,64,40,0.85)';
  ctx.beginPath();
  ctx.ellipse(pr.sx, pr.sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(128,92,58,0.9)';
  ctx.beginPath();
  ctx.ellipse(pr.sx - rx * 0.1, pr.sy - ry * 0.25, rx * 0.72, ry * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  const wob = Math.sin(t * 2.2 + pr.sx) * 0.08;
  ctx.translate(pr.sx, pr.sy - ry * 0.3);
  ctx.rotate(wob);
  sprout(ctx, 0, 0, pr.s * 0.22 * easeOutBack(clamp(k)), '#4FAE68');
  ctx.restore();
}

{ roundRect, smooth, lerp, seg, rgba, hashString };

// Procedural flowers. A flower is fully determined by its seed string, so the same
// commenter always gets the same flower (video, website, prints).
const LABEL = { lilyvalley: 'lily of the valley', gladiolus: 'sword lily', spiderlily: 'spider lily', glitter: 'glitter flower', forgetmenot: 'forget-me-not', poisonivy: 'poison ivy', jasmine: 'arabian jasmine', silvervine: 'silver vine' };
function speciesLabel(type) {
  return LABEL[type] || type;
}

function ellipse(ctx, cx, cy, rx, ry, rot) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2);
}

function leaf(ctx, x, y, len, ang, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, -len * 0.38, len, 0);
  ctx.quadraticCurveTo(len * 0.5, len * 0.22, 0, 0);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawHead(ctx, sp, r, t) {
  const n = sp.petals;
  switch (sp.type) {
    case 'glitter': {
      // Special flower, drawn 21.11.2026: a white six-petal bloom with a jewel heart and a
      // cloud of colourful glitter around it. The glitter twinkles with time; where each
      // sparkle sits follows from the flower's own numbers, so it is the same on every frame.
      const cols = ['#FF5FA8', '#35C4F0', '#FFC928', '#9B6BF2', '#3FD39A', '#FF8A3D'];
      const fr = (v) => v - Math.floor(v);
      const star = (x, y, q, rot) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(0, -q);
        ctx.quadraticCurveTo(q * 0.16, -q * 0.16, q, 0);
        ctx.quadraticCurveTo(q * 0.16, q * 0.16, 0, q);
        ctx.quadraticCurveTo(-q * 0.16, q * 0.16, -q, 0);
        ctx.quadraticCurveTo(-q * 0.16, -q * 0.16, 0, -q);
        ctx.fill();
        ctx.restore();
      };
      const sparkle = (i, count, near, far, big) => {
        const a = sp.rot + i * 2.399963;
        const d = r * (near + (far - near) * fr(i * 0.618034 + sp.phase));
        const tw = 0.5 + 0.5 * Math.sin(t * 3.4 + i * 1.9 + sp.phase);
        const q = r * big * (0.45 + 0.55 * tw);
        ctx.globalAlpha = 0.5 + 0.5 * tw;
        ctx.fillStyle = cols[i % cols.length];
        if (i % 3 === 2) {
          ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, q * 0.42, q * 0.42, 0);
          ctx.fill();
        } else {
          star(Math.cos(a) * d, Math.sin(a) * d, q, a * 0.5);
        }
      };
      const ga = ctx.globalAlpha;
      for (let i = 0; i < 18; i++) sparkle(i, 18, 1.22, 2.05, 0.2);
      ctx.globalAlpha = ga;
      // petals: broad and rounded, a cool shadow layer behind so white reads on a pale sky
      for (let layer = 0; layer < 2; layer++) {
        const off = layer === 0 ? Math.PI / 6 : 0;
        const len = layer === 0 ? 0.98 : 1.06;
        for (let i = 0; i < 6; i++) {
          ctx.save();
          ctx.rotate(sp.rot + off + (i / 6) * Math.PI * 2);
          ctx.fillStyle = layer === 0 ? '#DCD6F7' : sp.petal;
          ctx.beginPath();
          ctx.moveTo(r * 0.08, 0);
          ctx.bezierCurveTo(r * 0.3, -r * 0.5, r * 0.95 * len, -r * 0.42, r * len, 0);
          ctx.bezierCurveTo(r * 0.95 * len, r * 0.42, r * 0.3, r * 0.5, r * 0.08, 0);
          ctx.fill();
          if (layer === 1) {
            ctx.strokeStyle = 'rgba(160,140,220,0.55)';
            ctx.lineWidth = Math.max(1, r * 0.022);
            ctx.stroke();
            // a blush of colour at the base of each petal
            ctx.fillStyle = cols[i];
            ctx.globalAlpha = ga * 0.3;
            ellipse(ctx, r * 0.34, 0, r * 0.2, r * 0.1, 0);
            ctx.fill();
            ctx.globalAlpha = ga;
          }
          ctx.restore();
        }
      }
      // glitter on the petals
      for (let i = 0; i < 9; i++) sparkle(i + 40, 9, 0.42, 0.9, 0.085);
      ctx.globalAlpha = ga;
      // jewel heart
      ellipse(ctx, 0, 0, r * 0.22, r * 0.22, 0);
      ctx.fillStyle = sp.center;
      ctx.fill();
      for (let i = 0; i < 6; i++) {
        const a = sp.rot + (i / 6) * Math.PI * 2 + Math.PI / 6;
        ctx.fillStyle = cols[(i + 3) % 6];
        ellipse(ctx, Math.cos(a) * r * 0.13, Math.sin(a) * r * 0.13, r * 0.045, r * 0.045, 0);
        ctx.fill();
      }
      ellipse(ctx, -r * 0.05, -r * 0.06, r * 0.07, r * 0.07, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
      break;
    }
    case 'iris': {
      // three upright petals ("standards") behind, three hanging petals ("falls") in front,
      // each fall with a yellow beard near the heart of the flower
      const up = mixColor(sp.petal, '#FFFFFF', 0.22);
      const fall = mixColor(sp.petal, sp.petalDark, 0.3);
      const petalShape = (len, w) => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * 0.2, -w * 0.5, len * 0.62, -w, len, 0);
        ctx.bezierCurveTo(len * 0.62, w, len * 0.2, w * 0.5, 0, 0);
        ctx.fill();
      };
      [-0.62, 0.62, 0].forEach((lean, i) => {
        ctx.save();
        ctx.rotate(-Math.PI / 2 + lean);
        ctx.fillStyle = i === 2 ? up : mixColor(up, sp.petal, 0.45);
        petalShape(r * (i === 2 ? 1.02 : 0.92), r * 0.34);
        ctx.restore();
      });
      [Math.PI / 2 + 1.08, Math.PI / 2 - 1.08, Math.PI / 2].forEach((a, i) => {
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i === 2 ? sp.petal : fall;
        petalShape(r * (i === 2 ? 1.08 : 1.0), r * 0.46);
        ctx.strokeStyle = mixColor(sp.petal, '#FFFFFF', 0.45);
        ctx.lineWidth = Math.max(1, r * 0.022);
        ctx.lineCap = 'round';
        [-0.16, 0, 0.16].forEach((k) => {
          ctx.beginPath();
          ctx.moveTo(r * 0.5, k * r * 0.5);
          ctx.lineTo(r * 0.82, k * r * 1.1);
          ctx.stroke();
        });
        ctx.fillStyle = sp.petal === '#FFD166' ? '#F77F00' : '#FFD23F';
        ellipse(ctx, r * 0.3, 0, r * 0.2, r * 0.075, 0);
        ctx.fill();
        ctx.restore();
      });
      ctx.fillStyle = mixColor(sp.petal, sp.petalDark, 0.55);
      ellipse(ctx, 0, 0, r * 0.1, r * 0.1, 0);
      ctx.fill();
      break;
    }
    case 'spiderlily': {
      // a ring of narrow, curled-back petals and long stamens that sweep outwards and up
      const N = 14;
      const light = mixColor(sp.petal, '#FFFFFF', 0.35);
      ctx.lineCap = 'round';
      // stamens first (behind the petals): long arcs ending in a small anther
      for (let i = 0; i < N; i++) {
        const a = sp.rot * 0.2 - Math.PI / 2 + ((i + 0.5) / N - 0.5) * Math.PI * 1.75;
        const L = r * (1.22 + 0.16 * Math.sin(i * 2.3 + sp.rot));
        const ex = Math.cos(a) * L;
        const ey = Math.sin(a) * L - r * 0.34;
        const cx = Math.cos(a) * L * 0.72;
        const cy = Math.sin(a) * L * 0.72 + r * 0.22;
        ctx.strokeStyle = light;
        ctx.lineWidth = Math.max(1, r * 0.028);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();
        ctx.fillStyle = sp.petalDark;
        ellipse(ctx, ex, ey, r * 0.035, r * 0.035, 0);
        ctx.fill();
      }
      // petals: slim ribbons that leave the middle and hook back at the tip
      for (let i = 0; i < N; i++) {
        const a = sp.rot + (i / N) * Math.PI * 2;
        const len = r * (0.74 + 0.1 * Math.sin(i * 1.7));
        const hook = (i % 2 ? 1 : -1) * r * 0.26;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : mixColor(sp.petal, sp.petalDark, 0.35);
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.045);
        ctx.bezierCurveTo(len * 0.45, -r * 0.1, len * 0.9, -r * 0.06, len, hook);
        ctx.bezierCurveTo(len * 0.82, r * 0.08, len * 0.4, r * 0.1, 0, r * 0.045);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = mixColor(sp.petal, sp.petalDark, 0.5);
      ellipse(ctx, 0, 0, r * 0.11, r * 0.11, 0);
      ctx.fill();
      break;
    }
    case 'lily': {
      // six pointed petals seen from the front (three behind, three in front), a rib and
      // freckles on each front petal, a green throat and six stamens with dark anthers
      for (let layer = 0; layer < 2; layer++) {
        for (let i = 0; i < 3; i++) {
          const a = sp.rot + layer * (Math.PI / 3) + (i / 3) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = layer === 0 ? sp.petalDark : sp.petal;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(r * 0.25, -r * 0.44, r * 0.8, -r * 0.3, r * 1.14, 0);
          ctx.bezierCurveTo(r * 0.8, r * 0.3, r * 0.25, r * 0.44, 0, 0);
          ctx.fill();
          ctx.strokeStyle = mixColor(layer === 0 ? sp.petalDark : sp.petal, '#B0305F', layer === 0 ? 0.16 : 0.3);
          ctx.lineWidth = Math.max(1, r * 0.05);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(r * 0.22, 0);
          ctx.lineTo(r * 0.86, 0);
          ctx.stroke();
          if (layer === 1) {
            ctx.fillStyle = mixColor(sp.petal, '#8E2A4B', 0.55);
            [[0.34, -0.1], [0.45, 0.09], [0.54, -0.06], [0.3, 0.11], [0.62, 0.07]].forEach(([u, v]) => {
              ellipse(ctx, r * u, r * v, r * 0.028, r * 0.028, 0);
              ctx.fill();
            });
          }
          ctx.restore();
        }
      }
      ctx.fillStyle = '#B7D97A';
      ellipse(ctx, 0, 0, r * 0.15, r * 0.15, 0);
      ctx.fill();
      for (let i = 0; i < 6; i++) {
        const a = sp.rot + Math.PI / 6 + (i / 6) * Math.PI * 2;
        ctx.strokeStyle = '#EEF5CF';
        ctx.lineWidth = Math.max(1, r * 0.035);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1);
        ctx.lineTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5);
        ctx.stroke();
        ctx.fillStyle = '#A8501F';
        ellipse(ctx, Math.cos(a) * r * 0.54, Math.sin(a) * r * 0.54, r * 0.045, r * 0.095, a);
        ctx.fill();
      }
      break;
    }
    case 'poinsettia': {
      // a star of pointed bracts over a ring of dark green leaves, tiny gold flowers in the middle
      const bract = (len, wid, fill, rib) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * 0.2, -wid, len * 0.62, -wid * 0.95, len, 0);
        ctx.bezierCurveTo(len * 0.62, wid * 0.95, len * 0.2, wid, 0, 0);
        ctx.fill();
        ctx.strokeStyle = rib;
        ctx.lineWidth = Math.max(1, r * 0.022);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(len * 0.12, 0);
        ctx.lineTo(len * 0.88, 0);
        ctx.stroke();
        [0.35, 0.55, 0.72].forEach((u) => {
          [-1, 1].forEach((sd) => {
            ctx.beginPath();
            ctx.moveTo(len * u, 0);
            ctx.lineTo(len * (u + 0.14), sd * wid * 0.5 * (1.1 - u));
            ctx.stroke();
          });
        });
      };
      const green = '#2E6E46';
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate(sp.rot + Math.PI / 6 + (i / 6) * Math.PI * 2);
        bract(r * 1.22, r * 0.34, i % 2 ? green : '#3B8455', 'rgba(20,60,40,0.45)');
        ctx.restore();
      }
      const ribCol = rgba(mixColor(sp.petal, '#5A0F1A', 0.5), 0.55);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate(sp.rot + (i / 6) * Math.PI * 2);
        bract(r * 1.08, r * 0.33, i % 2 ? sp.petal : sp.petalDark, ribCol);
        ctx.restore();
      }
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate(sp.rot + 0.5 + (i / 5) * Math.PI * 2);
        bract(r * 0.68, r * 0.24, i % 2 ? sp.petalLight : sp.petal, ribCol);
        ctx.restore();
      }
      for (let i = 0; i < 7; i++) {
        const a = sp.rot + i * 2.39996;
        const rad = i === 0 ? 0 : r * 0.13;
        ctx.fillStyle = i % 2 ? '#9BC53D' : sp.center;
        ellipse(ctx, Math.cos(a) * rad, Math.sin(a) * rad, r * 0.065, r * 0.065, 0);
        ctx.fill();
        ctx.fillStyle = '#C1121F';
        ellipse(ctx, Math.cos(a) * rad, Math.sin(a) * rad, r * 0.022, r * 0.022, 0);
        ctx.fill();
      }
      break;
    }
    case 'hibiscus': {
      // five broad, slightly ruffled petals, a dark eye in the throat and the long column
      // with its yellow tip that makes a hibiscus a hibiscus
      for (let i = 0; i < 5; i++) {
        const a = sp.rot + (i / 5) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : mixColor(sp.petal, sp.petalDark, 0.35);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(r * 0.2, -r * 0.78, r * 0.95, -r * 0.72, r * 1.1, -r * 0.18);
        ctx.bezierCurveTo(r * 1.17, -r * 0.05, r * 1.17, r * 0.08, r * 1.08, r * 0.2);
        ctx.bezierCurveTo(r * 0.95, r * 0.72, r * 0.2, r * 0.78, 0, 0);
        ctx.fill();
        // veins
        ctx.strokeStyle = rgba(mixColor(sp.petal, '#5A0F2A', 0.45), 0.5);
        ctx.lineWidth = Math.max(1, r * 0.025);
        ctx.lineCap = 'round';
        [-0.22, 0, 0.22].forEach((v) => {
          ctx.beginPath();
          ctx.moveTo(r * 0.2, 0);
          ctx.quadraticCurveTo(r * 0.55, v * r * 0.6, r * 0.9, v * r);
          ctx.stroke();
        });
        ctx.restore();
      }
      // dark eye
      const eye = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.5);
      eye.addColorStop(0, rgba(mixColor(sp.petal, sp.center, 0.85), 0.95));
      eye.addColorStop(0.55, rgba(mixColor(sp.petal, sp.center, 0.6), 0.6));
      eye.addColorStop(1, rgba(sp.center, 0));
      ctx.fillStyle = eye;
      ellipse(ctx, 0, 0, r * 0.5, r * 0.5, 0);
      ctx.fill();
      // staminal column, leaning up and to one side
      const ca = -Math.PI / 2 + 0.5 * sp.leafSide;
      const cx1 = Math.cos(ca) * r * 0.72;
      const cy1 = Math.sin(ca) * r * 0.72;
      ctx.strokeStyle = '#FFE9C9';
      ctx.lineWidth = Math.max(1.5, r * 0.085);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(cx1 * 0.4 + r * 0.06, cy1 * 0.6, cx1, cy1);
      ctx.stroke();
      ctx.fillStyle = '#FFC928';
      for (let i = 0; i < 7; i++) {
        const u = 0.55 + (i / 6) * 0.45;
        const side = i % 2 ? 1 : -1;
        ellipse(ctx, cx1 * u + side * r * 0.06 * Math.cos(ca + Math.PI / 2), cy1 * u + side * r * 0.06 * Math.sin(ca + Math.PI / 2), r * 0.045, r * 0.045, 0);
        ctx.fill();
      }
      ctx.fillStyle = '#C1121F';
      [-1, 0, 1].forEach((k) => {
        ellipse(ctx, cx1 * 1.07 + k * r * 0.07 * Math.cos(ca + Math.PI / 2), cy1 * 1.07 + k * r * 0.07 * Math.sin(ca + Math.PI / 2), r * 0.04, r * 0.04, 0);
        ctx.fill();
      });
      break;
    }
    case 'hydrangea': {
      // a round mop of many small four-petal florets; each floret takes a slightly
      // different shade, placed from the flower's own numbers so it never flickers
      const fr = (v) => v - Math.floor(v);
      const shades = [sp.petal, sp.petalLight, mixColor(sp.petal, sp.petalDark, 0.4), mixColor(sp.petal, '#ffffff', 0.18)];
      ctx.fillStyle = mixColor(sp.petal, sp.petalDark, 0.7);
      ellipse(ctx, 0, 0, r * 0.92, r * 0.82, 0);
      ctx.fill();
      const N = 34;
      for (let i = 0; i < N; i++) {
        // golden-angle spiral, outer florets first so the middle ones lie on top
        const k = N - 1 - i;
        const rad = r * 0.86 * Math.sqrt((k + 0.5) / N);
        const a = sp.rot + k * 2.39996;
        const fx = Math.cos(a) * rad;
        const fy = Math.sin(a) * rad * 0.88;
        const q = r * (0.2 + fr(k * 0.618 + sp.phase) * 0.05);
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(fr(k * 0.37 + sp.rot) * Math.PI);
        ctx.fillStyle = shades[Math.floor(fr(k * 0.71 + sp.phase * 0.3) * shades.length)];
        for (let p = 0; p < 4; p++) {
          ctx.save();
          ctx.rotate((p / 4) * Math.PI * 2);
          ellipse(ctx, q * 0.55, 0, q * 0.58, q * 0.46, 0);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = mixColor(sp.petal, '#FFF6D6', 0.7);
        ellipse(ctx, 0, 0, q * 0.17, q * 0.17, 0);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'buttercup': {
      // five round, overlapping, glossy petals in a shallow cup and a green-gold heart
      for (let i = 0; i < 5; i++) {
        const a = sp.rot + (i / 5) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : mixColor(sp.petal, '#E09F00', 0.22);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(r * 0.1, -r * 0.7, r * 0.9, -r * 0.75, r * 1.02, -r * 0.1);
        ctx.bezierCurveTo(r * 1.06, 0, r * 1.06, 0, r * 1.02, r * 0.1);
        ctx.bezierCurveTo(r * 0.9, r * 0.75, r * 0.1, r * 0.7, 0, 0);
        ctx.fill();
        // the gloss buttercups are known for
        ctx.fillStyle = rgba('#FFFFFF', 0.42);
        ellipse(ctx, r * 0.68, -r * 0.16, r * 0.2, r * 0.09, -0.5);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = mixColor(sp.petal, '#E08A00', 0.5);
      ellipse(ctx, 0, 0, r * 0.36, r * 0.36, 0);
      ctx.fill();
      for (let i = 0; i < 14; i++) {
        const a = sp.rot + (i / 14) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? '#FFB703' : '#FFD95A';
        ellipse(ctx, Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27, r * 0.06, r * 0.06, 0);
        ctx.fill();
      }
      ctx.fillStyle = sp.center;
      ellipse(ctx, 0, 0, r * 0.17, r * 0.17, 0);
      ctx.fill();
      ctx.fillStyle = mixColor(sp.center, '#5E7A1C', 0.4);
      [[-0.05, -0.04], [0.06, 0.02], [-0.01, 0.07]].forEach(([u, v]) => {
        ellipse(ctx, r * u, r * v, r * 0.035, r * 0.035, 0);
        ctx.fill();
      });
      break;
    }
    case 'crocus': {
      // six pointed petals standing up like a goblet, veins at the base, orange stigma
      const back = mixColor(sp.petal, '#2E1A47', 0.25);
      const vein = sp.petal === '#FFFFFF' || sp.petal === '#FFD23F' ? '#8E6BD8' : mixColor(sp.petal, '#2E1A47', 0.45);
      const cup = (dx, w, h, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(dx * r, r * 0.55);
        ctx.bezierCurveTo(dx * r - w * r, r * 0.3, dx * r - w * r * 0.9, -h * r * 0.6, dx * r, -h * r);
        ctx.bezierCurveTo(dx * r + w * r * 0.9, -h * r * 0.6, dx * r + w * r, r * 0.3, dx * r, r * 0.55);
        ctx.fill();
      };
      [-0.42, 0.42, 0].forEach((dx, i) => cup(dx * 0.9, 0.36, 1.15 - i * 0.02, back));
      ctx.strokeStyle = rgba('#FF7B00', 1);
      ctx.lineWidth = Math.max(1, r * 0.05);
      [-0.1, 0, 0.1].forEach((u) => {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.2);
        ctx.quadraticCurveTo(u * r, -r * 0.3, u * r * 1.8, -r * 0.62);
        ctx.stroke();
      });
      [-0.55, 0.55, 0].forEach((dx, i) => {
        cup(dx, 0.34, i === 2 ? 0.95 : 1.05, i === 2 ? sp.petal : mixColor(sp.petal, '#FFFFFF', 0.12));
        ctx.strokeStyle = rgba(vein, 0.55);
        ctx.lineWidth = Math.max(1, r * 0.025);
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(dx * r + k * r * 0.05, r * 0.45);
          ctx.lineTo(dx * r + k * r * 0.09, r * 0.05);
          ctx.stroke();
        }
      });
      ctx.fillStyle = rgba('#FFFFFF', 0.3);
      ellipse(ctx, -r * 0.12, -r * 0.45, r * 0.07, r * 0.22, 0.1);
      ctx.fill();
      break;
    }
    case 'lilac': {
      // a cone of many tiny four-petal florets, lighter at the tip, with a few buds on top
      const n = 46;
      for (let i = 0; i < n; i++) {
        const u = i / n; // 0 bottom .. 1 top
        const y = r * 0.6 - u * r * 2.1;
        const wid = r * 0.85 * (1 - u * 0.82);
        const a = i * 2.399 + sp.rot;
        const x = Math.cos(a) * wid * Math.sqrt((i % 7) / 7 + 0.15);
        const fr = r * (0.17 - u * 0.06);
        const shade = (Math.sin(a) + 1) / 2;
        const col = mixColor(sp.petal, i % 3 ? '#FFFFFF' : '#4B2A72', i % 3 ? 0.18 + u * 0.25 : 0.18 * shade);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillStyle = col;
        for (let p = 0; p < 4; p++) {
          ctx.rotate(Math.PI / 2);
          ellipse(ctx, fr * 0.55, 0, fr * 0.55, fr * 0.36, 0);
          ctx.fill();
        }
        ctx.fillStyle = sp.center;
        ellipse(ctx, 0, 0, fr * 0.18, fr * 0.18, 0);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = mixColor(sp.petal, '#FFFFFF', 0.35);
      [[0, -1.55], [-0.08, -1.45], [0.09, -1.47]].forEach(([u, v]) => {
        ellipse(ctx, u * r, v * r, r * 0.07, r * 0.09, 0);
        ctx.fill();
      });
      break;
    }
    case 'chrysanthemum': {
      // three rings of narrow spoon petals, outer ones darker, a tight cushion of short petals in the middle
      const rings = [[1.0, 26, 0.36], [0.74, 20, 0.12], [0.5, 15, 0.0]];
      rings.forEach(([rr, n, dark], ri) => {
        const col = mixColor(sp.petal, '#2B1020', dark);
        const hi = mixColor(sp.petal, '#FFFFFF', 0.25 + ri * 0.08);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + ri * 0.21 + sp.rot;
          const len = r * rr * (0.92 + ((i * 7) % 5) * 0.02);
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = col;
          ellipse(ctx, len * 0.55, 0, len * 0.5, r * 0.075 * (1.1 - ri * 0.15), 0);
          ctx.fill();
          ctx.fillStyle = rgba(hi, 0.55);
          ellipse(ctx, len * 0.62, -r * 0.015, len * 0.3, r * 0.025, 0);
          ctx.fill();
          ctx.restore();
        }
      });
      for (let i = 0; i < 22; i++) {
        const a = i * 2.399;
        const d = Math.sqrt(i / 22) * r * 0.26;
        ctx.fillStyle = mixColor(sp.petal, i % 2 ? '#FFFFFF' : '#2B1020', 0.15);
        ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, r * 0.07, r * 0.045, a);
        ctx.fill();
      }
      ctx.fillStyle = rgba(sp.center, 0.55);
      ellipse(ctx, 0, 0, r * 0.08, r * 0.08, 0);
      ctx.fill();
      break;
    }
    case 'lotus': {
      // two rings of long pointed petals, pale at the base and blushed at the tip, and a flat yellow seed pod
      const tip = mixColor(sp.petal, '#C2185B', 0.3);
      const base = mixColor(sp.petal, '#FFFFFF', 0.45);
      const leaf = (a, len, wid, col) => {
        ctx.save();
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, base);
        g.addColorStop(0.6, col);
        g.addColorStop(1, tip);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
        ctx.fill();
        ctx.strokeStyle = rgba(tip, 0.35);
        ctx.lineWidth = r * 0.02;
        ctx.beginPath();
        ctx.moveTo(r * 0.1, 0);
        ctx.lineTo(len * 0.9, 0);
        ctx.stroke();
        ctx.restore();
      };
      for (let i = 0; i < 9; i++) leaf(sp.rot + (i / 9) * Math.PI * 2, r * 1.05, r * 0.36, sp.petal);
      for (let i = 0; i < 7; i++) leaf(sp.rot + 0.35 + (i / 7) * Math.PI * 2, r * 0.7, r * 0.3, mixColor(sp.petal, '#FFFFFF', 0.15));
      ctx.fillStyle = '#E0B43A';
      ellipse(ctx, 0, 0, r * 0.26, r * 0.26, 0);
      ctx.fill();
      ctx.fillStyle = '#C8961E';
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9;
        const d = k === 0 ? 0 : r * 0.14;
        ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, r * 0.04, r * 0.04, 0);
        ctx.fill();
      }
      ctx.strokeStyle = '#F6D743';
      ctx.lineWidth = r * 0.02;
      for (let k = 0; k < 16; k++) {
        const a = k * 0.39;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27);
        ctx.lineTo(Math.cos(a) * r * 0.38, Math.sin(a) * r * 0.38);
        ctx.stroke();
      }
      break;
    }
    case 'protea': {
      // King Protea seen from the front: two rings of long pointed bracts (silvery-pale at the
      // base, deeper pink at the tip), then a cream dome made of fine silky hairs with a soft
      // pink blush towards its heart
      const tip = mixColor(sp.petal, '#8E2446', 0.32);
      const base = mixColor(sp.petal, '#FFF4F6', 0.55);
      const bract = (a, len, wid, col) => {
        ctx.save();
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, base);
        g.addColorStop(0.55, col);
        g.addColorStop(1, tip);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -wid * 0.35);
        ctx.quadraticCurveTo(len * 0.55, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.55, wid, 0, wid * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = rgba('#FFFFFF', 0.35);
        ctx.lineWidth = r * 0.015;
        ctx.beginPath();
        ctx.moveTo(len * 0.3, 0);
        ctx.lineTo(len * 0.85, 0);
        ctx.stroke();
        ctx.restore();
      };
      for (let i = 0; i < 14; i++) bract(sp.rot + (i / 14) * Math.PI * 2, r * 1.08, r * 0.24, sp.petal);
      for (let i = 0; i < 12; i++) bract(sp.rot + 0.22 + (i / 12) * Math.PI * 2, r * 0.82, r * 0.22, mixColor(sp.petal, '#FFFFFF', 0.12));
      const dome = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.5);
      dome.addColorStop(0, mixColor(sp.center, sp.petal, 0.45));
      dome.addColorStop(0.45, sp.center);
      dome.addColorStop(1, mixColor(sp.center, '#C9B79A', 0.35));
      ctx.fillStyle = dome;
      ellipse(ctx, 0, 0, r * 0.5, r * 0.5, 0);
      ctx.fill();
      ctx.strokeStyle = rgba('#FFFFFF', 0.55);
      ctx.lineWidth = r * 0.012;
      for (let k = 0; k < 48; k++) {
        const a = k * 2.399;
        const d0 = r * (0.06 + (k % 5) * 0.06);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * d0, Math.sin(a) * d0);
        ctx.lineTo(Math.cos(a) * (d0 + r * 0.12), Math.sin(a) * (d0 + r * 0.12));
        ctx.stroke();
      }
      ctx.fillStyle = rgba(mixColor(sp.petal, '#FFFFFF', 0.3), 0.5);
      ellipse(ctx, 0, 0, r * 0.1, r * 0.1, 0);
      ctx.fill();
      break;
    }
    case 'marigold': {
      // Tagetes: a full, round pom-pom of short ruffled petals in rings, outer ring frilled and
      // a little darker, the heart packed tight and deeper in tone
      const deep = mixColor(sp.petal, sp.center, 0.45);
      const light = mixColor(sp.petal, '#FFF3B0', 0.25);
      const ruffle = (a, len, wid, col) => {
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, -wid * 0.5);
        ctx.lineTo(len * 0.75, -wid);
        ctx.quadraticCurveTo(len * 1.02, -wid * 0.66, len * 0.94, -wid * 0.2);
        ctx.quadraticCurveTo(len * 1.06, 0, len * 0.94, wid * 0.2);
        ctx.quadraticCurveTo(len * 1.02, wid * 0.66, len * 0.75, wid);
        ctx.lineTo(0, wid * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      for (let i = 0; i < 14; i++) ruffle(sp.rot + (i / 14) * Math.PI * 2, r * 1.0, r * 0.28, deep);
      for (let i = 0; i < 13; i++) ruffle(sp.rot + 0.24 + (i / 13) * Math.PI * 2, r * 0.82, r * 0.27, sp.petal);
      for (let i = 0; i < 11; i++) ruffle(sp.rot + 0.1 + (i / 11) * Math.PI * 2, r * 0.62, r * 0.25, light);
      for (let i = 0; i < 9; i++) ruffle(sp.rot + 0.4 + (i / 9) * Math.PI * 2, r * 0.42, r * 0.22, sp.petal);
      for (let i = 0; i < 6; i++) ruffle(sp.rot + 0.2 + (i / 6) * Math.PI * 2, r * 0.24, r * 0.17, deep);
      ctx.fillStyle = sp.center;
      ellipse(ctx, 0, 0, r * 0.08, r * 0.08, 0);
      ctx.fill();
      break;
    }
    case 'carnation': {
      // three rings of fan-shaped petals with toothed edges, darker inside
      const deep = mixColor(sp.petal, '#5A1030', 0.18);
      const light = mixColor(sp.petal, '#FFFFFF', 0.3);
      const fan = (a, len, wid, col) => {
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.8, -wid);
        for (let k = 0; k <= 6; k++) {
          const y = -wid + (2 * wid * k) / 6;
          ctx.lineTo(len * (k % 2 ? 0.92 : 1.02), y);
        }
        ctx.lineTo(len * 0.8, wid);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      for (let i = 0; i < 10; i++) fan(sp.rot + (i / 10) * Math.PI * 2, r * 0.98, r * 0.34, deep);
      for (let i = 0; i < 9; i++) fan(sp.rot + 0.3 + (i / 9) * Math.PI * 2, r * 0.74, r * 0.3, sp.petal);
      for (let i = 0; i < 7; i++) fan(sp.rot + 0.15 + (i / 7) * Math.PI * 2, r * 0.48, r * 0.26, light);
      ctx.fillStyle = deep;
      ellipse(ctx, 0, 0, r * 0.12, r * 0.12, 0);
      ctx.fill();
      break;
    }
    case 'forgetmenot': {
      // a loose dome of tiny flowers: five round petals, yellow eye with a white ring
      const n = 13;
      for (let i = 0; i < n; i++) {
        const a = i * 2.399 + sp.rot;
        const d = Math.sqrt(i / n) * r * 0.85;
        const fx = Math.cos(a) * d;
        const fy = Math.sin(a) * d * 0.8;
        const fr = r * (0.26 - (i / n) * 0.06);
        ctx.fillStyle = i % 3 ? sp.petal : mixColor(sp.petal, '#2A3A80', 0.12);
        for (let k = 0; k < 5; k++) {
          const b = a + (k / 5) * Math.PI * 2;
          ellipse(ctx, fx + Math.cos(b) * fr * 0.55, fy + Math.sin(b) * fr * 0.55, fr * 0.45, fr * 0.45, 0);
          ctx.fill();
        }
        ctx.fillStyle = '#FFFFFF';
        ellipse(ctx, fx, fy, fr * 0.3, fr * 0.3, 0);
        ctx.fill();
        ctx.fillStyle = sp.center;
        ellipse(ctx, fx, fy, fr * 0.18, fr * 0.18, 0);
        ctx.fill();
      }
      break;
    }
    case 'jasmine': {
      // Arabian jasmine (sampaguita): dark oval leaves behind, a tight cluster of white star
      // flowers with pointed petals and a pale yellow-green eye, a few closed buds
      const leafC = sp.center;
      [[-0.75, 0.35, -0.9], [0.78, 0.3, 0.95], [-0.35, 0.7, -0.4], [0.4, 0.72, 0.45]].forEach(([lx, ly, la]) => {
        ctx.fillStyle = leafC;
        ellipse(ctx, lx * r, ly * r, r * 0.42, r * 0.2, la);
        ctx.fill();
        ctx.strokeStyle = rgba('#FFFFFF', 0.18);
        ctx.lineWidth = Math.max(1, r * 0.025);
        ctx.beginPath();
        ctx.moveTo(lx * r - Math.cos(la) * r * 0.36, ly * r - Math.sin(la) * r * 0.36);
        ctx.lineTo(lx * r + Math.cos(la) * r * 0.36, ly * r + Math.sin(la) * r * 0.36);
        ctx.stroke();
      });
      const spots = [[0, -0.05, 0.62], [-0.55, 0.05, 0.48], [0.55, 0.02, 0.5], [-0.25, -0.55, 0.45], [0.3, -0.52, 0.46], [0.02, 0.45, 0.42]];
      spots.forEach(([fx0, fy0, fs], i) => {
        const fx = fx0 * r, fy = fy0 * r, fr = r * fs;
        const n = sp.petals + (i % 2);
        const rot = sp.rot + i * 0.7;
        for (let k = 0; k < n; k++) {
          const b = rot + (k / n) * Math.PI * 2;
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(b);
          ctx.fillStyle = mixColor(sp.petal, '#C9C2B0', (k + i) % 3 === 0 ? 0.22 : 0.06);
          ctx.beginPath();
          ctx.moveTo(fr * 0.08, -fr * 0.12);
          ctx.quadraticCurveTo(fr * 0.6, -fr * 0.24, fr * 0.95, 0);
          ctx.quadraticCurveTo(fr * 0.6, fr * 0.24, fr * 0.08, fr * 0.12);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#E9EFC2';
        ellipse(ctx, fx, fy, fr * 0.16, fr * 0.16, 0);
        ctx.fill();
        ctx.fillStyle = '#C9C36A';
        ellipse(ctx, fx, fy, fr * 0.07, fr * 0.07, 0);
        ctx.fill();
      });
      ctx.fillStyle = mixColor(sp.petal, '#E8E2CC', 0.25);
      [[-0.7, -0.6], [0.72, -0.55], [0.0, -0.95]].forEach(([bx, by]) => {
        ellipse(ctx, bx * r, by * r, r * 0.09, r * 0.15, bx * 0.6);
        ctx.fill();
      });
      break;
    }
    case 'rafflesia': {
      // five thick, rounded lobes with pale warts, a raised rim and a dark bowl with spikes inside
      const dark = mixColor(sp.petal, '#2A0A08', 0.25);
      for (let i = 0; i < 5; i++) {
        const a = sp.rot + (i / 5) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = dark;
        ellipse(ctx, r * 0.62, 0, r * 0.5, r * 0.44, 0);
        ctx.fill();
        ctx.fillStyle = sp.petal;
        ellipse(ctx, r * 0.6, 0, r * 0.45, r * 0.39, 0);
        ctx.fill();
        ctx.fillStyle = rgba('#F3E3D0', 0.85);
        for (let k = 0; k < 9; k++) {
          const u = 0.3 + ((k * 37) % 9) / 13;
          const w = (((k * 53) % 7) / 7 - 0.5) * 0.6;
          ellipse(ctx, r * u, r * w, r * 0.05, r * 0.04, 0);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.fillStyle = mixColor(sp.petal, '#F3E3D0', 0.35);
      ellipse(ctx, 0, 0, r * 0.36, r * 0.36, 0);
      ctx.fill();
      ctx.fillStyle = sp.center;
      ellipse(ctx, 0, 0, r * 0.27, r * 0.27, 0);
      ctx.fill();
      ctx.fillStyle = rgba('#E8D6C0', 0.6);
      for (let k = 0; k < 10; k++) {
        const a = k * 0.63;
        ellipse(ctx, Math.cos(a) * r * 0.14, Math.sin(a) * r * 0.14, r * 0.025, r * 0.025, 0);
        ctx.fill();
      }
      break;
    }
    case 'anemone': {
      // six broad rounded petals, a dark ring of stamens and a dark centre
      const shade = mixColor(sp.petal, '#2A1A3A', 0.12);
      for (let i = 0; i < 6; i++) {
        const a = sp.rot + (i / 6) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : shade;
        ellipse(ctx, r * 0.55, 0, r * 0.5, r * 0.36, 0);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = rgba('#FFFFFF', 0.25);
      ellipse(ctx, 0, 0, r * 0.42, r * 0.42, 0);
      ctx.fill();
      for (let k = 0; k < 22; k++) {
        const a = k * (Math.PI * 2 / 22) + sp.rot;
        ctx.fillStyle = '#2B2440';
        ellipse(ctx, Math.cos(a) * r * 0.27, Math.sin(a) * r * 0.27, r * 0.035, r * 0.035, 0);
        ctx.fill();
      }
      ctx.fillStyle = sp.center;
      ellipse(ctx, 0, 0, r * 0.19, r * 0.19, 0);
      ctx.fill();
      break;
    }
    case 'primrose': {
      // five broad petals, each with a small notch at the tip, a darker yellow eye
      const dark = mixColor(sp.petal, '#5A2A4A', 0.12);
      for (let i = 0; i < 5; i++) {
        const a = sp.rot + (i / 5) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : dark;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(r * 0.35, -r * 0.55, r * 1.0, -r * 0.5, r * 0.98, -r * 0.08);
        ctx.lineTo(r * 0.82, 0);
        ctx.lineTo(r * 0.98, r * 0.08);
        ctx.bezierCurveTo(r * 1.0, r * 0.5, r * 0.35, r * 0.55, 0, 0);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = rgba('#FFD23F', 0.9);
      ellipse(ctx, 0, 0, r * 0.32, r * 0.32, 0);
      ctx.fill();
      ctx.fillStyle = '#E09F00';
      ellipse(ctx, 0, 0, r * 0.1, r * 0.1, 0);
      ctx.fill();
      break;
    }
    case 'snapdragon': {
      // stacked florets up a spike: each floret a puffy upper lip over a rounder lower lip, smaller towards the tip
      const n = 11;
      const hi = mixColor(sp.petal, '#FFFFFF', 0.3);
      const lo = mixColor(sp.petal, '#5A1E3A', 0.15);
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        const y = r * 0.6 - u * r * 2.2;
        const side = i % 2 ? 1 : -1;
        const x = side * r * 0.22 * (1 - u * 0.6);
        const fr = r * (0.42 - u * 0.24);
        ctx.fillStyle = lo;
        ellipse(ctx, x + side * fr * 0.15, y + fr * 0.25, fr * 0.75, fr * 0.55, 0);
        ctx.fill();
        ctx.fillStyle = sp.petal;
        ellipse(ctx, x, y - fr * 0.1, fr * 0.7, fr * 0.5, side * 0.3);
        ctx.fill();
        ctx.fillStyle = hi;
        ellipse(ctx, x - side * fr * 0.15, y - fr * 0.25, fr * 0.3, fr * 0.2, 0);
        ctx.fill();
        ctx.fillStyle = rgba(sp.center, 0.9);
        ellipse(ctx, x + side * fr * 0.2, y + fr * 0.15, fr * 0.18, fr * 0.12, 0);
        ctx.fill();
      }
      ctx.fillStyle = mixColor(sp.petal, '#7FB069', 0.4);
      ellipse(ctx, 0, -r * 1.72, r * 0.08, r * 0.12, 0);
      ctx.fill();
      break;
    }
    case 'daylily': {
      // three broad petals and three narrow sepals, recurved, a darker throat, long curved stamens
      const throat = mixColor(sp.petal, '#FFE066', 0.45);
      const vein = mixColor(sp.petal, '#3A0A14', 0.25);
      for (let i = 0; i < 6; i++) {
        const a = sp.rot + (i / 6) * Math.PI * 2;
        const wide = i % 2 === 0;
        const len = r * (wide ? 1.05 : 0.95);
        const wid = r * (wide ? 0.34 : 0.22);
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = wide ? sp.petal : mixColor(sp.petal, '#3A0A14', 0.1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * 0.3, -wid, len * 0.8, -wid * 0.9, len, wid * 0.15);
        ctx.bezierCurveTo(len * 0.8, wid * 0.7, len * 0.3, wid * 0.8, 0, 0);
        ctx.fill();
        ctx.strokeStyle = rgba(vein, 0.5);
        ctx.lineWidth = r * 0.025;
        ctx.beginPath();
        ctx.moveTo(r * 0.1, 0);
        ctx.quadraticCurveTo(len * 0.5, -wid * 0.1, len * 0.9, wid * 0.1);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = throat;
      ellipse(ctx, 0, 0, r * 0.3, r * 0.3, 0);
      ctx.fill();
      ctx.strokeStyle = '#F6D743';
      ctx.lineWidth = r * 0.025;
      for (let i = 0; i < 6; i++) {
        const a = sp.rot + 0.3 + i * 0.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5 - r * 0.25, Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75 - r * 0.15);
        ctx.stroke();
        ctx.fillStyle = '#B5651D';
        ellipse(ctx, Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75 - r * 0.15, r * 0.05, r * 0.03, a);
        ctx.fill();
      }
      break;
    }
    case 'peony': {
      // outer ring of broad cupped petals, a ruffled middle ring, and a crumpled cushion of small petals in the heart
      const deep = mixColor(sp.petal, '#7A1F3D', 0.22);
      const mid = mixColor(sp.petal, '#7A1F3D', 0.08);
      const light = mixColor(sp.petal, '#FFFFFF', 0.28);
      const cup = (a, len, wid, col, edge) => {
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * 0.25, -wid, len * 0.85, -wid * 1.1, len, -wid * 0.35);
        ctx.quadraticCurveTo(len * 1.06, 0, len, wid * 0.35);
        ctx.bezierCurveTo(len * 0.85, wid * 1.1, len * 0.25, wid, 0, 0);
        ctx.fill();
        ctx.fillStyle = rgba(edge, 0.45);
        ellipse(ctx, len * 0.78, 0, len * 0.16, wid * 0.55, 0);
        ctx.fill();
        ctx.restore();
      };
      for (let i = 0; i < 8; i++) cup(sp.rot + (i / 8) * Math.PI * 2, r * 1.05, r * 0.42, deep, mid);
      for (let i = 0; i < 7; i++) cup(sp.rot + 0.4 + (i / 7) * Math.PI * 2, r * 0.8, r * 0.36, mid, light);
      for (let i = 0; i < 6; i++) cup(sp.rot + 0.15 + (i / 6) * Math.PI * 2, r * 0.58, r * 0.3, sp.petal, light);
      for (let i = 0; i < 18; i++) {
        const a = i * 2.399 + sp.rot;
        const d = Math.sqrt(i / 18) * r * 0.32;
        ctx.fillStyle = i % 3 ? light : mid;
        ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, r * 0.13, r * 0.08, a + 1.2);
        ctx.fill();
      }
      ctx.fillStyle = rgba(sp.center, 0.35);
      ellipse(ctx, 0, 0, r * 0.06, r * 0.06, 0);
      ctx.fill();
      break;
    }
    case 'daffodil': {
      // six broad petals and a frilled trumpet in the middle
      const back = mixColor(sp.petal, '#C9951B', 0.24);
      for (let layer = 0; layer < 2; layer++) {
        for (let i = 0; i < 3; i++) {
          const a = sp.rot + layer * (Math.PI / 3) + (i / 3) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = layer === 0 ? back : sp.petal;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(r * 0.18, -r * 0.56, r * 0.86, -r * 0.46, r * 1.08, 0);
          ctx.bezierCurveTo(r * 0.86, r * 0.46, r * 0.18, r * 0.56, 0, 0);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.fillStyle = sp.center;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const rr = r * (0.43 + Math.sin(a * 10 + sp.rot) * 0.035);
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.fill();
      ctx.fillStyle = mixColor(sp.center, '#B34700', 0.4);
      ellipse(ctx, 0, 0, r * 0.29, r * 0.29, 0);
      ctx.fill();
      ctx.fillStyle = mixColor(sp.center, '#7A2E00', 0.55);
      ellipse(ctx, 0, r * 0.02, r * 0.17, r * 0.17, 0);
      ctx.fill();
      ctx.fillStyle = '#FFE9A8';
      [-1, 0, 1].forEach((k) => {
        ellipse(ctx, k * r * 0.07, r * 0.02 - Math.abs(k) * r * 0.02, r * 0.04, r * 0.04, 0);
        ctx.fill();
      });
      break;
    }
    case 'sunflower': {
      for (let layer = 0; layer < 2; layer++) {
        ctx.fillStyle = layer === 0 ? sp.petalDark : sp.petal;
        const off = layer * (Math.PI / n);
        for (let i = 0; i < n; i++) {
          const a = sp.rot + off + (i / n) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(r * 0.3, -r * 0.13);
          ctx.quadraticCurveTo(r * 0.75, -r * 0.2, r * (layer ? 1.0 : 1.08), 0);
          ctx.quadraticCurveTo(r * 0.75, r * 0.2, r * 0.3, r * 0.13);
          ctx.fill();
          ctx.restore();
        }
      }
      ellipse(ctx, 0, 0, r * 0.46, r * 0.46, 0);
      ctx.fillStyle = sp.center;
      ctx.fill();
      ellipse(ctx, 0, 0, r * 0.3, r * 0.3, 0);
      ctx.fillStyle = '#7A4E2A';
      ctx.fill();
      ellipse(ctx, -r * 0.08, -r * 0.08, r * 0.12, r * 0.12, 0);
      ctx.fillStyle = 'rgba(255,220,150,0.35)';
      ctx.fill();
      break;
    }
    case 'tulip': {
      // side view cup
      ctx.fillStyle = sp.petalDark;
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, -r * 0.1);
      ctx.bezierCurveTo(-r * 0.9, -r * 1.0, -r * 0.3, -r * 1.25, -r * 0.18, -r * 1.3);
      ctx.bezierCurveTo(0, -r * 0.8, 0, -r * 0.3, 0, r * 0.25);
      ctx.bezierCurveTo(-r * 0.35, r * 0.3, -r * 0.6, r * 0.15, -r * 0.62, -r * 0.1);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.62, -r * 0.1);
      ctx.bezierCurveTo(r * 0.9, -r * 1.0, r * 0.3, -r * 1.25, r * 0.18, -r * 1.3);
      ctx.bezierCurveTo(0, -r * 0.8, 0, -r * 0.3, 0, r * 0.25);
      ctx.bezierCurveTo(r * 0.35, r * 0.3, r * 0.6, r * 0.15, r * 0.62, -r * 0.1);
      ctx.fill();
      ctx.fillStyle = sp.petal;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.28);
      ctx.bezierCurveTo(-r * 0.55, r * 0.1, -r * 0.45, -r * 1.0, 0, -r * 1.42);
      ctx.bezierCurveTo(r * 0.45, -r * 1.0, r * 0.55, r * 0.1, 0, r * 0.28);
      ctx.fill();
      ctx.fillStyle = rgba('#ffffff', 0.18);
      ctx.beginPath();
      ctx.moveTo(-r * 0.05, r * 0.1);
      ctx.bezierCurveTo(-r * 0.3, -r * 0.2, -r * 0.25, -r * 0.9, 0, -r * 1.25);
      ctx.bezierCurveTo(-r * 0.1, -r * 0.8, -r * 0.05, -r * 0.3, -r * 0.05, r * 0.1);
      ctx.fill();
      break;
    }
    case 'poppy': {
      for (let i = 0; i < n; i++) {
        const a = sp.rot + (i / n) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? sp.petal : sp.petalDark;
        ellipse(ctx, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.62, r * 0.55, a);
        ctx.fill();
      }
      ctx.fillStyle = rgba('#ffffff', 0.12);
      ellipse(ctx, -r * 0.2, -r * 0.25, r * 0.5, r * 0.4, 0);
      ctx.fill();
      ellipse(ctx, 0, 0, r * 0.26, r * 0.26, 0);
      ctx.fillStyle = sp.center;
      ctx.fill();
      ctx.fillStyle = '#F7D65A';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ellipse(ctx, Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3, r * 0.045, r * 0.045, 0);
        ctx.fill();
      }
      break;
    }
    case 'rose': {
      // outer petals: a soft scalloped silhouette
      ctx.fillStyle = sp.petalDark;
      for (let i = 0; i < 5; i++) {
        const a = sp.rot + (i / 5) * Math.PI * 2;
        ellipse(ctx, Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, r * 0.6, r * 0.54, a);
        ctx.fill();
      }
      // body of the bloom
      ctx.fillStyle = sp.petal;
      ellipse(ctx, 0, 0, r * 0.84, r * 0.84, 0);
      ctx.fill();
      // petal edges wrapping around the heart: the swirl that makes it a rose
      ctx.lineCap = 'round';
      const rings = [[0.7, 1.25, 0.0], [0.56, 1.3, 2.3], [0.42, 1.35, 4.5], [0.29, 1.4, 0.9], [0.17, 1.5, 3.1]];
      for (const [rr, span, off] of rings) {
        const a0 = sp.rot + off;
        ctx.strokeStyle = sp.petalDark;
        ctx.lineWidth = r * 0.085;
        ctx.beginPath();
        ctx.arc(0, 0, r * rr, a0, a0 + Math.PI * span);
        ctx.stroke();
        ctx.strokeStyle = sp.petalLight;
        ctx.lineWidth = r * 0.04;
        ctx.beginPath();
        ctx.arc(0, 0, r * (rr - 0.055), a0 + 0.25, a0 + Math.PI * span - 0.25);
        ctx.stroke();
      }
      // closed bud in the middle
      ctx.fillStyle = sp.petalDark;
      ellipse(ctx, 0, 0, r * 0.09, r * 0.09, 0);
      ctx.fill();
      break;
    }
    case 'lupine': {
      // handled in drawFlower (spike along the stem)
      break;
    }
    case 'cosmos': {
      for (let i = 0; i < 8; i++) {
        const a = sp.rot + (i / 8) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = i % 2 ? sp.petal : sp.petalDark;
        ctx.beginPath();
        ctx.moveTo(r * 0.1, 0);
        ctx.bezierCurveTo(r * 0.35, -r * 0.36, r * 0.85, -r * 0.4, r * 1.0, -r * 0.24);
        ctx.lineTo(r * 0.9, -r * 0.09);
        ctx.lineTo(r * 1.04, 0);
        ctx.lineTo(r * 0.9, r * 0.09);
        ctx.lineTo(r * 1.0, r * 0.24);
        ctx.bezierCurveTo(r * 0.85, r * 0.4, r * 0.35, r * 0.36, r * 0.1, 0);
        ctx.fill();
        // fine line down the petal
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = Math.max(1, r * 0.025);
        ctx.beginPath();
        ctx.moveTo(r * 0.3, 0);
        ctx.lineTo(r * 0.82, 0);
        ctx.stroke();
        ctx.restore();
      }
      ellipse(ctx, 0, 0, r * 0.22, r * 0.22, 0);
      ctx.fillStyle = sp.center;
      ctx.fill();
      ellipse(ctx, -r * 0.05, -r * 0.06, r * 0.09, r * 0.09, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fill();
      break;
    }
    case 'daisy':
    default: {
      const wide = 0.19;
      for (let layer = 0; layer < 2; layer++) {
        ctx.fillStyle = layer === 0 ? sp.petalDark : sp.petal;
        const off = layer === 0 ? Math.PI / n : 0;
        for (let i = 0; i < n; i++) {
          const a = sp.rot + off + (i / n) * Math.PI * 2;
          ellipse(ctx, Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, r * 0.46, r * wide, a);
          ctx.fill();
        }
      }
      ellipse(ctx, 0, 0, r * 0.3, r * 0.3, 0);
      ctx.fillStyle = sp.center;
      ctx.fill();
      ellipse(ctx, -r * 0.07, -r * 0.08, r * 0.13, r * 0.13, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fill();
    }
  }
}

// Lavender: a small bush of thin stems, each ending in a slim purple spike.
// Sword lily (gladiolus), added 16.11.2026 for a wish: sword-shaped leaves, one tall stem,
// funnel flowers up one side that open from the bottom, closed buds at the tip.
function drawGladiolus(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const d = sp.leafSide;
  const lg = easeOutCubic(seg(g, 0.08, 0.65));
  if (lg > 0) {
    [[-d * 0.36, 0.8, '#3F9160'], [d * 0.32, 0.66, '#4FA36E'], [-d * 0.08, 0.54, '#5BB37F']].forEach(([lean, len, col]) => {
      const L = stemH * len * lg;
      const tipX = x + lean * s * 0.9 + bend * len * 0.5;
      const w = s * 0.07;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.5, y);
      ctx.quadraticCurveTo(x + lean * s * 0.25 - w, y - L * 0.55, tipX, y - L);
      ctx.quadraticCurveTo(x + lean * s * 0.25 + w, y - L * 0.5, x + w * 0.5, y);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(1, s * 0.01);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + lean * s * 0.25, y - L * 0.52, tipX, y - L * 0.97);
      ctx.stroke();
    });
  }
  // the stem: nearly straight, tip leaning a little
  const sg = easeOutCubic(seg(g, 0.05, 0.8));
  const mx = x + bend * 0.2;
  const my = y - stemH * 0.55;
  const tx = x + bend + d * s * 0.05;
  const ty = y - stemH * 1.02;
  const at = (u) => [(1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * tx, (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ty];
  ctx.strokeStyle = sp.stem;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.6, s * 0.032);
  ctx.beginPath();
  ctx.moveTo(x, y);
  const [ex, ey] = at(sg);
  const [qx, qy] = at(sg * 0.5);
  ctx.quadraticCurveTo(2 * qx - (x + ex) / 2, 2 * qy - (y + ey) / 2, ex, ey);
  ctx.stroke();
  // flowers from the bottom of the spike upwards; the last two stay buds
  const spikeG = seg(g, 0.45, 1);
  const count = 8;
  for (let i = count - 1; i >= 0; i--) {
    const u = 0.36 + (i / (count - 1)) * 0.64;
    const kk = clamp(spikeG * (count + 2) - i * 0.9);
    if (kk <= 0 || u > sg + 0.02) continue;
    const [bx, by] = at(u);
    const side = i % 3 === 2 ? -d : d; // mostly to one side, like the real thing
    const size = s * 0.145 * (1.12 - (i / count) * 0.6) * easeOutBack(kk);
    const cx = bx + side * size * 0.75;
    const cy = by - size * 0.15;
    if (i >= count - 2) {
      // closed bud: a slim green-tipped drop
      ctx.fillStyle = mixColor(sp.petal, '#6FBF8A', 0.45);
      ellipse(ctx, bx + side * size * 0.3, by - size * 0.2, size * 0.34, size * 0.7, side * 0.35);
      ctx.fill();
      continue;
    }
    const tilt = side * 0.5;
    // three back petals, two front petals, a darker throat
    ctx.fillStyle = sp.petalDark;
    [-0.95, 0, 0.95].forEach((a) => {
      ellipse(ctx, cx + Math.sin(a + tilt) * size * 0.5, cy - Math.cos(a + tilt) * size * 0.5, size * 0.42, size * 0.66, a + tilt);
      ctx.fill();
    });
    ctx.fillStyle = sp.petal;
    [-0.55, 0.55].forEach((a) => {
      ellipse(ctx, cx + Math.sin(a + tilt) * size * 0.34, cy - Math.cos(a + tilt) * size * 0.3 + size * 0.12, size * 0.4, size * 0.6, a + tilt);
      ctx.fill();
    });
    ctx.fillStyle = sp.petalLight;
    ellipse(ctx, cx, cy + size * 0.2, size * 0.3, size * 0.42, tilt);
    ctx.fill();
    ctx.fillStyle = mixColor(sp.petal, '#E9B949', 0.55);
    ellipse(ctx, cx - side * size * 0.06, cy + size * 0.06, size * 0.13, size * 0.2, tilt);
    ctx.fill();
  }
  return { hx: x + bend, hy: y - stemH * 0.98, r: Math.max(s * 0.14 * seg(g, 0.5, 1), s * 0.08) };
}

// Orchid (moth orchid), drawn 17.11.2026 for a wish: broad low leaves, one arching stem,
// flat flowers along the arch (two wide petals, three sepals, a darker lip), a bud at the tip.
function drawOrchid(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const d = sp.leafSide;
  const lg = easeOutCubic(seg(g, 0.05, 0.55));
  if (lg > 0) {
    [[-1, 0.24, '#3F9160'], [1, 0.2, '#4FA36E'], [-0.35, 0.15, '#5BB37F']].forEach(([side, len, col]) => {
      const L = s * len * lg;
      ctx.fillStyle = col;
      ellipse(ctx, x + side * L * 0.78, y - s * 0.04 - Math.abs(side) * L * 0.2, L, s * 0.065 * lg, -side * 0.38);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = Math.max(1, s * 0.01);
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.02);
      ctx.lineTo(x + side * L * 1.45, y - s * 0.04 - Math.abs(side) * L * 0.5);
      ctx.stroke();
    });
  }
  // the stem rises and then arches over to one side
  const sg = easeOutCubic(seg(g, 0.05, 0.8));
  const mx = x + bend * 0.3 - d * s * 0.12;
  const my = y - stemH * 1.3;
  const tx = x + bend + d * s * 0.98;
  const ty = y - stemH * 0.7;
  const at = (u) => [(1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * tx, (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ty];
  ctx.strokeStyle = sp.stem;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.6, s * 0.032);
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 1; i <= 14; i++) {
    const [px, py] = at((sg * i) / 14);
    ctx.lineTo(px, py);
  }
  ctx.stroke();
  const lip = mixColor(sp.petal, '#C2185B', 0.72);
  const sepal = mixColor(sp.petal, '#7A3E6B', 0.14);
  const bloomG = seg(g, 0.45, 1);
  const count = 5;
  for (let i = count - 1; i >= 0; i--) {
    const u = 0.46 + (i / (count - 1)) * 0.54;
    const kk = clamp(bloomG * (count + 1.5) - i * 0.9);
    if (kk <= 0 || u > sg + 0.02) continue;
    const [bx, by] = at(u);
    const z = s * 0.215 * (1.1 - (i / count) * 0.45) * easeOutBack(kk);
    const cx = bx - d * z * 0.12;
    const cy = by + z * 0.42;
    ctx.strokeStyle = sp.stem;
    ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(cx, cy - z * 0.2);
    ctx.stroke();
    if (i === count - 1) {
      ctx.fillStyle = mixColor(sp.petal, '#6FBF8A', 0.5);
      ellipse(ctx, cx + d * z * 0.1, cy - z * 0.1, z * 0.22, z * 0.32, d * 0.4);
      ctx.fill();
      continue;
    }
    // three sepals behind, two wide petals in front, the lip and a small yellow centre
    ctx.fillStyle = sepal;
    [0, 2.25, -2.25].forEach((a) => {
      ellipse(ctx, cx + Math.sin(a) * z * 0.36, cy - Math.cos(a) * z * 0.36, z * 0.24, z * 0.44, a);
      ctx.fill();
    });
    ctx.fillStyle = sp.petal;
    [-1, 1].forEach((side) => {
      ellipse(ctx, cx + side * z * 0.4, cy - z * 0.06, z * 0.46, z * 0.36, side * 0.22);
      ctx.fill();
    });
    ctx.fillStyle = sp.petalLight;
    [-1, 1].forEach((side) => {
      ellipse(ctx, cx + side * z * 0.46, cy - z * 0.12, z * 0.22, z * 0.15, side * 0.22);
      ctx.fill();
    });
    ctx.fillStyle = lip;
    ellipse(ctx, cx, cy + z * 0.2, z * 0.15, z * 0.21, 0);
    ctx.fill();
    ctx.fillStyle = '#FFD166';
    ellipse(ctx, cx, cy + z * 0.02, z * 0.085, z * 0.085, 0);
    ctx.fill();
  }
  const [hx, hy] = at(0.6);
  return { hx, hy: hy - s * 0.04, r: Math.max(s * 0.16 * seg(g, 0.5, 1), s * 0.08) };
}

function drawLavender(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.15, 0.7));
  const spikeG = seg(g, 0.45, 1);
  // narrow grey-green leaves at the base
  if (lg > 0) {
    [[-0.95, 0.3], [-0.5, 0.36], [0.5, 0.36], [0.95, 0.3]].forEach(([ang, len], i) => {
      ctx.strokeStyle = i % 2 ? '#7FA98A' : '#6E9A7C';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, s * 0.035);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.sin(ang) * s * len * 0.6 * lg, y - s * len * 0.75 * lg, x + Math.sin(ang) * s * len * lg, y - s * len * 0.9 * lg);
      ctx.stroke();
    });
  }
  const stems = [[-0.5, 0.8], [0.52, 0.84], [-0.24, 0.93], [0.27, 0.9], [0.02, 1.0]];
  let top = y - stemH;
  stems.forEach(([fan, k], si) => {
    const H = stemH * k;
    const tx = x + Math.sin(fan) * H * 0.62 + bend * k;
    const ty = y - H;
    const mx = x + Math.sin(fan) * H * 0.14 + bend * 0.15;
    const my = y - H * 0.55;
    ctx.strokeStyle = sp.stem;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.2, s * 0.022);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
    top = Math.min(top, ty);
    // the spike: small buds along the upper third, getting smaller towards the tip
    const count = 9;
    for (let i = 0; i < count; i++) {
      const u = 0.66 + (i / (count - 1)) * 0.36;
      const kk = clamp(spikeG * count - (count - 1 - i) * 0.5);
      if (kk <= 0) continue;
      const bx = (1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * tx;
      const by = (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ty;
      const w = s * 0.034 * (1.1 - (i / count) * 0.5) * easeOutBack(kk);
      ctx.fillStyle = (i + si) % 2 ? sp.petal : sp.petalDark;
      ellipse(ctx, bx - w * 0.7, by, w, w * 0.85, 0);
      ctx.fill();
      ellipse(ctx, bx + w * 0.7, by - w * 0.35, w, w * 0.85, 0);
      ctx.fill();
      if (i === count - 1) {
        ctx.fillStyle = sp.petalLight;
        ellipse(ctx, bx, by - w * 0.9, w * 0.7, w * 0.9, 0);
        ctx.fill();
      }
    }
  });
  return { hx: x + bend, hy: y - stemH * 0.9, r: Math.max(s * 0.2 * seg(g, 0.5, 1), s * 0.1) };
}

// Catmint (Nepeta): a soft, loose mound of many arching grey-green stems with small heart-shaped
// leaves and airy whorls of tiny lavender-blue flowers with gaps between them (drawn 12.12.2026).
function drawCatmint(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.12, 0.7));
  const flG = seg(g, 0.45, 1);
  const stems = [[-0.95, 0.62], [0.98, 0.6], [-0.7, 0.78], [0.72, 0.8], [-0.42, 0.9], [0.45, 0.92], [-0.15, 0.98], [0.16, 1.0], [0.0, 0.86]];
  let top = y - stemH;
  stems.forEach(([fan, k], si) => {
    const H = stemH * k * (0.35 + 0.65 * lg);
    const tx = x + Math.sin(fan) * H * 0.85 + bend * k;
    const ty = y - H * (1 - Math.abs(fan) * 0.25);
    const mx = x + Math.sin(fan) * H * 0.2 + bend * 0.15;
    const my = y - H * 0.6;
    const bz = (u) => [(1 - u) * (1 - u) * x + 2 * (1 - u) * u * mx + u * u * tx, (1 - u) * (1 - u) * y + 2 * (1 - u) * u * my + u * u * ty];
    ctx.strokeStyle = si % 2 ? '#6F9A80' : '#628E74';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.1, s * 0.02);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
    top = Math.min(top, ty);
    // small soft leaves in pairs along the lower half
    if (lg > 0) {
      [0.18, 0.32, 0.46].forEach((u, li) => {
        const [lx, ly] = bz(u);
        const w = s * 0.05 * lg * (1 - li * 0.15);
        ctx.fillStyle = (li + si) % 2 ? '#86AE93' : '#77A386';
        ellipse(ctx, lx - w * 0.8, ly, w, w * 0.62, -0.5);
        ctx.fill();
        ellipse(ctx, lx + w * 0.8, ly - w * 0.2, w, w * 0.62, 0.5);
        ctx.fill();
      });
    }
    // flower whorls with gaps: 5 small clusters along the upper half
    const count = 5;
    for (let i = 0; i < count; i++) {
      const u = 0.55 + (i / (count - 1)) * 0.45;
      const kk = clamp(flG * count - (count - 1 - i) * 0.6);
      if (kk <= 0) continue;
      const [bx, by] = bz(u);
      const w = s * 0.026 * (1.15 - (i / count) * 0.45) * easeOutBack(kk);
      ctx.fillStyle = sp.petalDark;
      ellipse(ctx, bx, by + w * 0.2, w * 1.5, w * 0.8, 0);
      ctx.fill();
      [[-1.1, 0], [1.1, -0.15], [0, -0.7], [-0.55, -0.5], [0.6, -0.55]].forEach(([dx, dy], j) => {
        ctx.fillStyle = j % 2 ? sp.petal : sp.petalLight;
        ellipse(ctx, bx + dx * w, by + dy * w, w * 0.62, w * 0.5, dx * 0.4);
        ctx.fill();
      });
    }
  });
  return { hx: x + bend, hy: y - stemH * 0.85, r: Math.max(s * 0.22 * seg(g, 0.5, 1), s * 0.1) };
}

// Poison ivy: no flower, a low clump of thin reddish stems, each carrying "leaves of three":
// glossy pointed leaflets, green with slightly reddish edges, the middle one on a longer stalk
// (drawn 14.12.2026).
function drawPoisonIvy(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.1, 0.85));
  const stems = [[-0.75, 0.62, 0.9], [0.7, 0.66, 1.0], [-0.25, 0.95, 1.12], [0.3, 0.84, 1.05], [0.02, 0.55, 0.85]];
  let topY = y;
  stems.forEach(([fan, k, sz], si) => {
    const H = stemH * k * (0.3 + 0.7 * lg);
    const tx = x + Math.sin(fan) * H * 0.8 + bend * k + Math.sin(sway + si) * s * 0.01;
    const ty = y - H * (1 - Math.abs(fan) * 0.2);
    const mx = x + Math.sin(fan) * H * 0.25 + bend * 0.2;
    const my = y - H * 0.55;
    ctx.strokeStyle = si % 2 ? '#7A4B32' : '#6E5236';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.1, s * 0.018);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
    topY = Math.min(topY, ty);
    const kk = clamp(lg * 1.4 - si * 0.08);
    if (kk <= 0) return;
    const L = s * 0.2 * sz * easeOutBack(kk);
    // direction of the stem at its tip
    const ang = Math.atan2(ty - my, tx - mx);
    // three leaflets: two side ones on short stalks, the middle one pushed out further
    const leaflet = (bx, by, a, len, wid) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(a);
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(len * 0.25, -wid * 1.1, len * 0.7, -wid * 0.9, len, 0);
        ctx.bezierCurveTo(len * 0.7, wid * 0.9, len * 0.25, wid * 1.1, 0, 0);
        ctx.closePath();
      };
      path();
      ctx.fillStyle = sp.center;          // reddish rim
      ctx.fill();
      ctx.save();
      ctx.translate(len * 0.04, 0);
      ctx.scale(0.93, 0.86);
      path();
      ctx.fillStyle = sp.petal;
      ctx.fill();
      ctx.restore();
      // gloss and mid vein
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ellipse(ctx, len * 0.42, -wid * 0.32, len * 0.2, wid * 0.16, -0.12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,60,30,0.45)';
      ctx.lineWidth = Math.max(0.6, wid * 0.08);
      ctx.beginPath();
      ctx.moveTo(len * 0.05, 0);
      ctx.lineTo(len * 0.9, 0);
      ctx.stroke();
      ctx.restore();
    };
    const mid = [tx + Math.cos(ang) * L * 0.25, ty + Math.sin(ang) * L * 0.25];
    ctx.strokeStyle = '#6E5236';
    ctx.lineWidth = Math.max(0.8, s * 0.012);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(mid[0], mid[1]);
    ctx.stroke();
    leaflet(tx, ty, ang - 1.25, L * 0.78, L * 0.3);
    leaflet(tx, ty, ang + 1.25, L * 0.78, L * 0.3);
    leaflet(mid[0], mid[1], ang, L, L * 0.34);
  });
  return { hx: x + bend, hy: topY, r: Math.max(s * 0.2 * seg(g, 0.4, 1), s * 0.1) };
}

// Nightshade (bittersweet, Solanum dulcamara): a leaning woody stem with pointed dark leaves and
// loose hanging clusters of small violet stars, petals swept back around a yellow cone, plus a few
// berries turning from green to red (drawn 26.12.2026).
function drawNightshade(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.15, 0.85));
  const d = sp.leafSide;
  const at = (u) => [x + bend * u * u + Math.sin(u * Math.PI * 1.7) * s * 0.07 * d, y - stemH * u];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5B5A45';
  ctx.lineWidth = Math.max(1.3, s * 0.034);
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const [px, py] = at(i / 24);
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.stroke();
  const leaf = (bx, by, a, L, col) => {
    const w = L * 0.34;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(a);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.08, -w * 1.2, L * 0.45, -w * 1.15, L, 0);
    ctx.bezierCurveTo(L * 0.45, w * 1.15, L * 0.08, w * 1.2, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(215,235,205,0.35)';
    ctx.lineWidth = Math.max(0.7, s * 0.008);
    ctx.beginPath();
    ctx.moveTo(L * 0.04, 0);
    ctx.lineTo(L * 0.88, 0);
    [0.25, 0.45, 0.63].forEach((u) => {
      [-1, 1].forEach((q) => {
        ctx.moveTo(L * u, 0);
        ctx.lineTo(L * (u + 0.15), q * w * (0.68 - u * 0.5));
      });
    });
    ctx.stroke();
    ctx.restore();
  };
  [[0.14, 1, 0.4], [0.27, -1, 0.42], [0.42, 1, 0.42], [0.57, -1, 0.4], [0.72, 1, 0.36], [0.86, -1, 0.32], [0.98, 1, 0.28]].forEach(([u, side, len], i) => {
    const k = clamp(lg * 1.6 - i * 0.09);
    if (k <= 0) return;
    const [bx, by] = at(u);
    const lift = -0.5 + (i % 3) * 0.14 + sway * 0.5;
    leaf(bx, by, side * d > 0 ? lift : Math.PI - lift, s * len * easeOutBack(k), i % 2 ? '#2F7048' : '#3A7F52');
  });
  const bloom = seg(g, 0.5, 1);
  const thread = (ax, ay, bx, by) => {
    ctx.strokeStyle = '#6A5570';
    ctx.lineWidth = Math.max(0.9, s * 0.013);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(bx, ay - s * 0.03, bx, by);
    ctx.stroke();
  };
  const star = (cx, cy, R, rot) => {
    for (let p = 0; p < 5; p++) {
      const a = rot + (p / 5) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = p % 2 ? sp.petal : sp.petalLight || mixColor(sp.petal, '#FFFFFF', 0.18);
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.2);
      ctx.quadraticCurveTo(R * 0.55, -R * 0.4, R, 0);
      ctx.quadraticCurveTo(R * 0.55, R * 0.4, 0, R * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(50,20,80,0.4)';
      ctx.lineWidth = Math.max(0.6, s * 0.007);
      ctx.beginPath();
      ctx.moveTo(R * 0.2, 0);
      ctx.lineTo(R * 0.85, 0);
      ctx.stroke();
      ctx.restore();
    }
    // the cone of fused stamens points down and forward
    ctx.fillStyle = mixColor(sp.center, '#7A4A00', 0.25);
    ellipse(ctx, cx, cy, R * 0.27, R * 0.27, 0);
    ctx.fill();
    ctx.fillStyle = sp.center;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.22, cy - R * 0.04);
    ctx.quadraticCurveTo(cx - R * 0.08, cy + R * 0.42, cx, cy + R * 0.56);
    ctx.quadraticCurveTo(cx + R * 0.08, cy + R * 0.42, cx + R * 0.22, cy - R * 0.04);
    ctx.closePath();
    ctx.fill();
  };
  // [height on the stem, side, reach, blossoms as x / drop / size]
  [[0.5, 1, 0.24, [[0, 0.2, 0.9], [0.17, 0.12, 0.8]]],
    [0.66, -1, 0.26, [[0, 0.2, 1], [0.18, 0.1, 0.85], [-0.12, 0.34, 0.8]]],
    [0.98, 1, 0.14, [[0.14, 0.18, 1.05], [-0.1, 0.12, 1.1], [0.03, 0.36, 0.95], [-0.28, 0.24, 0.9]]]].forEach(([u, side, reach, list], c) => {
    const [bx, by] = at(u);
    list.forEach(([ox, drop, sz], i) => {
      const k = clamp(bloom * 2 - c * 0.25 - i * 0.14);
      if (k <= 0) return;
      const cx = bx + side * d * s * (reach + ox) + sway * s * 0.06;
      const cy = by + s * (drop - 0.06);
      thread(bx, by, cx, cy);
      star(cx, cy, s * 0.135 * sz * easeOutBack(k), sp.rot + i * 1.1 + c);
    });
  });
  // berries low on the stem
  const bk = clamp(seg(g, 0.7, 1));
  if (bk > 0) {
    const [bx, by] = at(0.36);
    [[-0.16, 0.12, '#D7263D'], [-0.25, 0.2, '#E8743B'], [-0.11, 0.24, '#D7263D'], [-0.31, 0.09, '#8DB04A']].forEach(([ox, oy, col]) => {
      const cx = bx + ox * d * s;
      const cy = by + oy * s;
      thread(bx, by, cx, cy - s * 0.03);
      ctx.fillStyle = col;
      ellipse(ctx, cx, cy, s * 0.04 * bk, s * 0.05 * bk, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ellipse(ctx, cx - s * 0.012, cy - s * 0.016, s * 0.01 * bk, s * 0.013 * bk, 0);
      ctx.fill();
    });
  }
  const [hx, hy] = at(1);
  return { hx, hy, r: Math.max(s * 0.24 * bloom, s * 0.1) };
}

// Alocasia: arrow-shaped, dark glossy leaves with pale veins on long stalks from one base, and a
// small aroid bloom (cream spathe around a pale spadix) in the middle (drawn 29.12.2026).
function drawAlocasia(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.1, 0.85));
  const d = sp.leafSide;
  // [sideways, height, leaf angle from straight down (outwards +), size]; the back ones come first
  const leaves = [[0.08 * d, 1, 0.42 * d, 0.86], [-0.32, 0.84, -0.8, 0.88], [0.34, 0.78, 0.85, 0.88], [-0.36, 0.44, -1.15, 0.7], [0.36, 0.4, 1.2, 0.68]];
  const stalk = (tx, ty, w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.1, w);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (tx - x) * 0.25, y + (ty - y) * 0.65, tx, ty);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let topY = y;
  const leafAt = ([fx, fy, a, size], i) => {
    const k = clamp(lg * 1.5 - i * 0.1);
    if (k <= 0) return;
    const tx = x + fx * s * lg + bend * fy + Math.sin(sway * 2 + i) * s * 0.012;
    const ty = y - stemH * fy;
    stalk(tx, ty, s * 0.028, i % 2 ? '#6E9B62' : '#7FAA6C');
    const L = s * 0.46 * size * easeOutBack(k);
    topY = Math.min(topY, ty - L * 0.3);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(Math.PI / 2 - a + sway * 0.6);
    const outline = () => {
      ctx.beginPath();
      ctx.moveTo(L, 0);
      ctx.bezierCurveTo(L * 0.72, -L * 0.13, L * 0.42, -L * 0.36, L * 0.02, -L * 0.36);
      ctx.bezierCurveTo(-L * 0.2, -L * 0.36, -L * 0.38, -L * 0.28, -L * 0.44, -L * 0.17);
      ctx.bezierCurveTo(-L * 0.3, -L * 0.1, -L * 0.12, -L * 0.07, 0, 0);
      ctx.bezierCurveTo(-L * 0.12, L * 0.07, -L * 0.3, L * 0.1, -L * 0.44, L * 0.17);
      ctx.bezierCurveTo(-L * 0.38, L * 0.28, -L * 0.2, L * 0.36, L * 0.02, L * 0.36);
      ctx.bezierCurveTo(L * 0.42, L * 0.36, L * 0.72, L * 0.13, L, 0);
      ctx.closePath();
    };
    const gr = ctx.createLinearGradient(0, -L * 0.36, 0, L * 0.36);
    gr.addColorStop(0, mixColor(sp.petal, '#ffffff', 0.14));
    gr.addColorStop(0.5, sp.petal);
    gr.addColorStop(1, mixColor(sp.petal, '#0b2a1c', 0.22));
    outline();
    ctx.fillStyle = gr;
    ctx.fill();
    ctx.strokeStyle = mixColor(sp.petal, sp.center, 0.55);
    ctx.lineWidth = Math.max(0.7, L * 0.022);
    ctx.stroke();
    // pale veins: the mid rib, one into each back lobe, and side veins
    ctx.strokeStyle = sp.center;
    ctx.lineWidth = Math.max(0.8, L * 0.034);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(L * 0.94, 0);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.6, L * 0.02);
    [-1, 1].forEach((q) => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-L * 0.16, q * L * 0.13, -L * 0.36, q * L * 0.19);
      [[0.03, 0.02, 0.31], [0.2, 0.3, 0.27], [0.38, 0.52, 0.19], [0.56, 0.7, 0.115]].forEach(([u, ex, ey]) => {
        ctx.moveTo(L * u, 0);
        ctx.quadraticCurveTo(L * (u + 0.03), q * L * ey * 0.6, L * ex, q * L * ey);
      });
      ctx.stroke();
    });
    ctx.restore();
  };
  leaves.slice(0, 3).forEach(leafAt);
  // the bloom, between the back and the front leaves
  const bk = seg(g, 0.55, 1);
  if (bk > 0) {
    const bx = x - 0.07 * d * s + bend * 0.5;
    const by = y - stemH * 0.5;
    const B = s * 0.34 * easeOutBack(bk);
    stalk(bx, by, s * 0.026, '#9CBF7E');
    ctx.fillStyle = '#F4F3DC';
    ctx.beginPath();
    ctx.moveTo(bx, by + B * 0.06);
    ctx.bezierCurveTo(bx - B * 0.34, by - B * 0.2, bx - B * 0.2, by - B * 0.75, bx + B * 0.05 * d, by - B * 1.1);
    ctx.bezierCurveTo(bx + B * 0.26, by - B * 0.7, bx + B * 0.32, by - B * 0.2, bx, by + B * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(130,160,100,0.55)';
    ctx.lineWidth = Math.max(0.7, B * 0.025);
    ctx.stroke();
    ctx.strokeStyle = '#EBCB7A';
    ctx.lineWidth = Math.max(1.2, B * 0.13);
    ctx.beginPath();
    ctx.moveTo(bx, by - B * 0.14);
    ctx.lineTo(bx + B * 0.02 * d, by - B * 0.72);
    ctx.stroke();
  }
  leaves.slice(3).forEach((l, i) => leafAt(l, i + 3));
  return { hx: x + bend, hy: topY, r: Math.max(s * 0.2 * seg(g, 0.4, 1), s * 0.1) };
}

// Honeysuckle (Lonicera periclymenum): a twining woody stem with pairs of oval leaves, and whorls of
// long slender trumpets, pink outside and cream inside, each with a broad upper lip, one narrow lower
// lip curling back and long stamens reaching out; closed pink buds in between (drawn 28.12.2026).
function drawHoneysuckle(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.15, 0.85));
  const d = sp.leafSide;
  const at = (u) => [x + bend * u * u + Math.sin(u * Math.PI * 2.2) * s * 0.06 * d, y - stemH * u];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#7A6A48';
  ctx.lineWidth = Math.max(1.3, s * 0.032);
  ctx.beginPath();
  for (let i = 0; i <= 26; i++) {
    const [px, py] = at(i / 26);
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.stroke();
  const leafAt = (bx, by, a, L, col) => {
    const w = L * 0.36;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(a);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.12, -w * 1.15, L * 0.72, -w * 1.2, L, 0);
    ctx.bezierCurveTo(L * 0.72, w * 1.2, L * 0.12, w * 1.15, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,240,210,0.4)';
    ctx.lineWidth = Math.max(0.7, s * 0.009);
    ctx.beginPath();
    ctx.moveTo(L * 0.05, 0);
    ctx.lineTo(L * 0.9, 0);
    ctx.stroke();
    ctx.restore();
  };
  // leaves stand in opposite pairs
  [[0.16, 0.36], [0.34, 0.38], [0.53, 0.36], [0.72, 0.32], [0.88, 0.25]].forEach(([u, len], i) => {
    const k = clamp(lg * 1.6 - i * 0.12);
    if (k <= 0) return;
    const [bx, by] = at(u);
    const lift = -0.3 - (i % 2) * 0.16;
    const L = s * len * easeOutBack(k);
    leafAt(bx, by, lift + sway * 0.5, L, i % 2 ? '#3F8F5C' : '#4FA36E');
    leafAt(bx, by, Math.PI - lift + sway * 0.5, L, i % 2 ? '#357F50' : '#459763');
  });
  const pink = sp.center;
  const trumpet = (cx, cy, a, L) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const up = Math.cos(a) >= 0 ? -1 : 1; // the broad lip always points to the sky
    const w = L * 0.055;
    // stamens first, so the lips lie over their base
    ctx.lineWidth = Math.max(0.7, L * 0.022);
    [-0.13, -0.02, 0.09].forEach((q, i) => {
      const ex = L * (1.2 + (i % 2) * 0.09);
      const ey = q * L * 1.2;
      ctx.strokeStyle = '#F6E3A8';
      ctx.beginPath();
      ctx.moveTo(L * 0.6, 0);
      ctx.quadraticCurveTo(L * 0.92, q * L * 0.3, ex, ey);
      ctx.stroke();
      ctx.fillStyle = '#E9A52B';
      ellipse(ctx, ex, ey, L * 0.04, L * 0.022, 0.5);
      ctx.fill();
    });
    // tube, widening towards the mouth
    const gr = ctx.createLinearGradient(0, 0, L * 0.75, 0);
    gr.addColorStop(0, pink);
    gr.addColorStop(0.6, mixColor(pink, sp.petal, 0.4));
    gr.addColorStop(1, sp.petal);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(0, -w * 0.7);
    ctx.quadraticCurveTo(L * 0.42, -w * 0.9, L * 0.7, -w * 2.1);
    ctx.lineTo(L * 0.7, w * 2.1);
    ctx.quadraticCurveTo(L * 0.42, w * 0.9, 0, w * 0.7);
    ctx.closePath();
    ctx.fill();
    // broad upper lip, bent back
    ctx.fillStyle = sp.petal;
    ctx.beginPath();
    ctx.moveTo(L * 0.6, up * w * 0.6);
    ctx.bezierCurveTo(L * 0.8, up * w * 1.2, L * 1.02, up * L * 0.12, L * 0.98, up * L * 0.33);
    ctx.bezierCurveTo(L * 0.92, up * L * 0.42, L * 0.8, up * L * 0.4, L * 0.76, up * L * 0.3);
    ctx.bezierCurveTo(L * 0.74, up * L * 0.18, L * 0.68, up * L * 0.1, L * 0.6, up * w * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,120,90,0.4)';
    ctx.lineWidth = Math.max(0.6, L * 0.014);
    ctx.stroke();
    // narrow lower lip, curling under
    ctx.strokeStyle = mixColor(sp.petal, '#E0B06A', 0.25);
    ctx.lineWidth = Math.max(1, L * 0.085);
    ctx.beginPath();
    ctx.moveTo(L * 0.66, -up * w * 0.8);
    ctx.quadraticCurveTo(L * 0.9, -up * L * 0.1, L * 0.82, -up * L * 0.27);
    ctx.stroke();
    ctx.restore();
  };
  const bud = (cx, cy, a, L) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.fillStyle = pink;
    ctx.beginPath();
    ctx.moveTo(0, -L * 0.03);
    ctx.bezierCurveTo(L * 0.5, -L * 0.06, L * 0.75, -L * 0.14, L, 0);
    ctx.bezierCurveTo(L * 0.75, L * 0.14, L * 0.5, L * 0.06, 0, L * 0.03);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  const bloom = seg(g, 0.45, 1);
  // [height on the stem, side offset, size, angles of the open trumpets, angles of the buds]
  [[0.6, 1, 0.78, [-0.5, 0.15], [-1.0]],
    [0.76, -1, 0.82, [Math.PI + 0.5, Math.PI - 0.15], [Math.PI + 1.0]],
    [1, 0, 1, [Math.PI - 0.1, 0.1, Math.PI + 0.55, -0.55, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42], [-Math.PI / 2, Math.PI + 0.25, -0.25]]].forEach(([u, side, sz, open, buds], c) => {
    const [bx, by] = at(u);
    const cx = bx + side * d * s * 0.05;
    const flip = side && d < 0;
    const turn = (a) => (flip ? Math.PI - a : a) + sway * 0.6;
    const kc = clamp(bloom * 2 - c * 0.2);
    if (kc <= 0) return;
    buds.forEach((a) => bud(cx, by, turn(a), s * 0.27 * sz * easeOutBack(kc)));
    open.forEach((a, i) => {
      const k = clamp(bloom * 2.2 - c * 0.2 - i * 0.12);
      if (k > 0) trumpet(cx, by, turn(a), s * 0.32 * sz * easeOutBack(k));
    });
    ctx.fillStyle = '#6FA05A';
    ellipse(ctx, cx, by, s * 0.04 * sz, s * 0.035 * sz, 0);
    ctx.fill();
  });
  const [hx, hy] = at(1);
  return { hx, hy: hy - s * 0.12, r: Math.max(s * 0.27 * bloom, s * 0.1) };
}

// Silver vine (Actinidia polygama, the plant cats love): two stems twining around each other,
// heart-shaped pointed leaves whose tips turn silver-white near the top, and white five-petalled
// cup flowers with a ring of yellow stamens (drawn 24.12.2026).
function drawSilverVine(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const lg = easeOutCubic(seg(g, 0.15, 0.85));
  const d = sp.leafSide;
  const at = (u, k) => [
    x + bend * u * u + Math.sin(u * Math.PI * 2.6 + (k ? Math.PI : 0)) * s * 0.075 * (0.35 + u * 0.65) * d,
    y - stemH * (k ? 0.88 : 1) * u,
  ];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  [1, 0].forEach((k) => {
    ctx.strokeStyle = k ? '#7C6A45' : '#6B7F45';
    ctx.lineWidth = Math.max(1.2, s * (k ? 0.022 : 0.028));
    ctx.beginPath();
    for (let i = 0; i <= 26; i++) {
      const [px, py] = at(i / 26, k);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.stroke();
  });
  // heart-shaped leaf with a drawn-out tip; silver = share of the leaf that has turned white
  const heart = (bx, by, a, L, col, silver) => {
    const w = L * 0.4;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(a);
    ctx.strokeStyle = '#7C8A50';
    ctx.lineWidth = Math.max(0.8, s * 0.011);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(L * 0.2, 0);
    ctx.stroke();
    ctx.translate(L * 0.18, 0);
    ctx.beginPath();
    ctx.moveTo(L * 0.05, 0);
    ctx.bezierCurveTo(-L * 0.1, -w * 0.7, L * 0.12, -w * 1.25, L * 0.42, -w * 0.88);
    ctx.bezierCurveTo(L * 0.68, -w * 0.58, L * 0.8, -w * 0.18, L, 0);
    ctx.bezierCurveTo(L * 0.8, w * 0.18, L * 0.68, w * 0.58, L * 0.42, w * 0.88);
    ctx.bezierCurveTo(L * 0.12, w * 1.25, -L * 0.1, w * 0.7, L * 0.05, 0);
    ctx.closePath();
    if (silver > 0) {
      const gr = ctx.createLinearGradient(0, 0, L, 0);
      const cut = clamp(1 - silver, 0.05, 0.9);
      gr.addColorStop(0, col);
      gr.addColorStop(Math.max(0, cut - 0.08), col);
      gr.addColorStop(Math.min(1, cut + 0.1), '#EEF3EC');
      gr.addColorStop(1, '#FBFDFA');
      ctx.fillStyle = gr;
    } else ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,80,50,0.3)';
    ctx.lineWidth = Math.max(0.7, s * 0.007);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(L * 0.06, 0);
    ctx.lineTo(L * 0.9, 0);
    [0.25, 0.45, 0.63].forEach((u) => {
      ctx.moveTo(L * u, 0);
      ctx.lineTo(L * (u + 0.16), -w * (0.72 - u * 0.5));
      ctx.moveTo(L * u, 0);
      ctx.lineTo(L * (u + 0.16), w * (0.72 - u * 0.5));
    });
    ctx.stroke();
    ctx.restore();
  };
  const leaves = [[0.13, 1, 0.36, 0], [0.24, -1, 0.38, 0], [0.37, 1, 0.38, 0], [0.49, -1, 0.38, 0.45], [0.62, 1, 0.37, 0.55], [0.74, -1, 0.34, 0.7], [0.86, 1, 0.3, 0.85], [0.95, -1, 0.24, 0.6]];
  leaves.forEach(([u, side, len, silver], i) => {
    const k = clamp(lg * 1.6 - i * 0.08);
    if (k <= 0) return;
    const [bx, by] = at(u, 0);
    const droop = 0.12 + (i % 3) * 0.1 - u * 0.4 + sway * 0.6;
    heart(bx, by, side * d > 0 ? droop : Math.PI - droop, s * len * easeOutBack(k), i % 2 ? '#4FA36E' : '#3F9160', silver);
  });
  // flowers sit in the leaf axils, nodding a little
  const bloom = seg(g, 0.5, 1);
  [[0.32, -1, 0.95], [0.56, 1, 1.05], [0.7, 1, 0.9], [0.8, -1, 1.05], [0.99, 1, 1.15]].forEach(([u, side, sz], i) => {
    const k = clamp(bloom * 2 - i * 0.2);
    if (k <= 0) return;
    const [bx, by] = at(u, 0);
    const R = s * 0.125 * sz * easeOutBack(k);
    const top = u > 0.95;
    const cx = bx + (top ? 0 : side * d * s * 0.13) + sway * s * 0.05;
    const cy = by + (top ? -s * 0.02 : s * 0.05);
    ctx.strokeStyle = '#7C8A50';
    ctx.lineWidth = Math.max(0.9, s * 0.013);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo((bx + cx) / 2, by - s * 0.02, cx, cy);
    ctx.stroke();
    for (let p = 0; p < 5; p++) {
      const a = sp.rot + i * 0.9 + (p / 5) * Math.PI * 2;
      ctx.fillStyle = p % 2 ? sp.petal : mixColor(sp.petal, '#D5DCC8', 0.25);
      ellipse(ctx, cx + Math.cos(a) * R * 0.55, cy + Math.sin(a) * R * 0.55, R * 0.56, R * 0.45, a);
      ctx.fill();
      ctx.strokeStyle = 'rgba(110,130,100,0.35)';
      ctx.lineWidth = Math.max(0.6, s * 0.006);
      ctx.stroke();
    }
    ctx.fillStyle = '#DDE8B0';
    ellipse(ctx, cx, cy, R * 0.26, R * 0.26, 0);
    ctx.fill();
    ctx.fillStyle = sp.center;
    for (let q = 0; q < 11; q++) {
      const a = (q / 11) * Math.PI * 2 + i;
      const rr = R * (q % 2 ? 0.4 : 0.31);
      ellipse(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * 0.075, R * 0.075, 0);
      ctx.fill();
    }
  });
  const [mx, my] = at(1, 0);
  return { hx: mx, hy: my - s * 0.04, r: Math.max(s * 0.2 * seg(g, 0.5, 1), s * 0.1) };
}

// Lily of the valley: two broad leaves and an arching stem with a row of small white bells.
function drawLilyValley(ctx, sp, x, y, s, g, stemH, bend, sway) {
  const d = sp.leafSide;
  const lg = easeOutCubic(seg(g, 0.1, 0.7));
  if (lg > 0) {
    [[-d, 0.95, '#3F9160'], [-d * 0.25, 0.8, '#4FA36E']].forEach(([side, len, col]) => {
      const L = stemH * len * lg;
      const tipX = x + side * s * 0.3 + bend * 0.3;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + side * s * 0.42, y - L * 0.3, x + side * s * 0.5, y - L * 0.8, tipX, y - L);
      ctx.bezierCurveTo(x + side * s * 0.16, y - L * 0.75, x + side * s * 0.02, y - L * 0.3, x, y);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = Math.max(1, s * 0.012);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + side * s * 0.3, y - L * 0.55, tipX, y - L * 0.97);
      ctx.stroke();
    });
  }
  // arching stem: up, then over to the side
  const p0 = [x, y];
  const p1 = [x + bend * 0.2, y - stemH * 0.75];
  const p2 = [x + d * s * 0.1 + bend * 0.6, y - stemH * 1.16];
  const p3 = [x + d * s * 0.62 + bend, y - stemH * 0.74];
  const bz = (u) => {
    const a = (1 - u) ** 3;
    const b = 3 * (1 - u) ** 2 * u;
    const c = 3 * (1 - u) * u * u;
    const e = u ** 3;
    return [a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1]];
  };
  ctx.strokeStyle = sp.stem;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.3, s * 0.03);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  ctx.stroke();
  // bells hang from the arch, the biggest lowest
  const bellG = seg(g, 0.5, 1);
  const count = 6;
  for (let i = 0; i < count; i++) {
    const kk = clamp(bellG * count - i * 0.6);
    if (kk <= 0) continue;
    const u = 0.44 + (i / (count - 1)) * 0.56;
    const [bx, by] = bz(u);
    const w = s * 0.074 * (0.78 + (i / count) * 0.36) * easeOutBack(kk);
    const drop = w * 0.9;
    const swing = sway * w * 6;
    ctx.strokeStyle = sp.stem;
    ctx.lineWidth = Math.max(1, s * 0.014);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + swing * 0.5, by + drop);
    ctx.stroke();
    const cx = bx + swing;
    const cy = by + drop;
    // bell: dome with a scalloped rim
    ctx.fillStyle = sp.petal;
    ctx.beginPath();
    ctx.moveTo(cx - w, cy + w * 1.05);
    ctx.bezierCurveTo(cx - w * 1.15, cy + w * 0.1, cx - w * 0.7, cy - w * 0.35, cx, cy - w * 0.35);
    ctx.bezierCurveTo(cx + w * 0.7, cy - w * 0.35, cx + w * 1.15, cy + w * 0.1, cx + w, cy + w * 1.05);
    ctx.quadraticCurveTo(cx + w * 0.66, cy + w * 0.78, cx + w * 0.33, cy + w * 1.08);
    ctx.quadraticCurveTo(cx, cy + w * 0.8, cx - w * 0.33, cy + w * 1.08);
    ctx.quadraticCurveTo(cx - w * 0.66, cy + w * 0.78, cx - w, cy + w * 1.05);
    ctx.fill();
    ctx.strokeStyle = 'rgba(96,138,112,0.55)';
    ctx.lineWidth = Math.max(1, s * 0.012);
    ctx.stroke();
    ctx.fillStyle = 'rgba(150,185,160,0.35)';
    ellipse(ctx, cx + w * 0.35, cy + w * 0.35, w * 0.3, w * 0.5, 0.2);
    ctx.fill();
  }
  const [mx, my] = bz(0.72);
  return { hx: mx, hy: my - s * 0.02, r: Math.max(s * 0.2 * seg(g, 0.5, 1), s * 0.1) };
}

/**
 * Draw one flower.
 * x,y  = screen position of the stem base
 * s    = pixels per world unit at that depth
 * g    = growth 0..1
 * t    = time in seconds (for wind sway)
 * opts.alpha, opts.ghost (outline look), opts.wind
 * returns the screen position of the flower head (for tags / particles)
 */
function drawFlower(ctx, sp, x, y, s, g, t, opts = {}) {
  const alpha = opts.alpha ?? 1;
  const wind = opts.wind ?? 1;
  if (g <= 0.001 || alpha <= 0.001) return { hx: x, hy: y, r: 0 };
  const stemH = sp.height * s * easeOutCubic(seg(g, 0, 0.72));
  const sway = (Math.sin(t * 1.25 + sp.phase) * 0.055 + Math.sin(t * 0.61 + sp.phase * 2.3) * 0.03) * wind;
  const bend = (sway + sp.lean) * stemH;
  const hx = x + bend;
  const hy = y - stemH;
  const headK = easeOutBack(seg(g, 0.5, 1));
  const r = sp.head * s * headK;

  ctx.save();
  ctx.globalAlpha *= alpha;

  // contact shadow
  ctx.fillStyle = 'rgba(20,60,35,0.22)';
  ellipse(ctx, x + s * 0.05, y + s * 0.01, s * 0.2 * clamp(g * 1.5), s * 0.05 * clamp(g * 1.5), 0);
  ctx.fill();

  // tiny LOD: far away flowers are a stroke and a dot
  if (s < 26) {
    ctx.strokeStyle = sp.stem;
    ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    if (r > 0.3) {
      ctx.fillStyle = sp.petal;
      ellipse(ctx, hx, hy, Math.max(1.2, r), Math.max(1.2, r), 0);
      ctx.fill();
    }
    ctx.restore();
    return { hx, hy, r };
  }

  if (sp.type === 'lavender' || sp.type === 'lilyvalley' || sp.type === 'gladiolus' || sp.type === 'orchid' || sp.type === 'catmint' || sp.type === 'poisonivy' || sp.type === 'silvervine' || sp.type === 'nightshade' || sp.type === 'honeysuckle' || sp.type === 'alocasia') {
    const draw = sp.type === 'alocasia' ? drawAlocasia : sp.type === 'honeysuckle' ? drawHoneysuckle : sp.type === 'nightshade' ? drawNightshade : sp.type === 'silvervine' ? drawSilverVine : sp.type === 'poisonivy' ? drawPoisonIvy : sp.type === 'catmint' ? drawCatmint : sp.type === 'lavender' ? drawLavender : sp.type === 'lilyvalley' ? drawLilyValley : sp.type === 'orchid' ? drawOrchid : drawGladiolus;
    const head = draw(ctx, sp, x, y, s, g, stemH, bend, sway);
    ctx.restore();
    return head;
  }

  // stem
  ctx.strokeStyle = sp.stem;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, s * 0.045);
  const cxp = x + bend * 0.15;
  const cyp = y - stemH * 0.55;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(cxp, cyp, hx, hy);
  ctx.stroke();

  // species details on the stem
  const lgS = easeOutCubic(seg(g, 0.2, 0.75));
  const bz = (u) => [(1 - u) * (1 - u) * x + 2 * (1 - u) * u * cxp + u * u * hx, (1 - u) * (1 - u) * y + 2 * (1 - u) * u * cyp + u * u * hy];
  if (sp.type === 'rose' && lgS > 0) {
    ctx.fillStyle = sp.stem;
    [[0.22, 1], [0.44, -1], [0.66, 1]].forEach(([u, side]) => {
      const [tx, ty] = bz(u);
      const w = s * 0.045 * lgS;
      ctx.beginPath();
      ctx.moveTo(tx, ty - w * 0.9);
      ctx.lineTo(tx + side * w * 1.9, ty - w * 0.2);
      ctx.lineTo(tx, ty + w * 0.9);
      ctx.fill();
    });
  }
  if (sp.type === 'tulip' && lgS > 0) {
    // long blade leaves rising from the ground
    [[-1, 0.62, '#3F9160'], [1, 0.5, '#4FA36E']].forEach(([side, len, col]) => {
      const L = stemH * len * lgS;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + side * s * 0.2, y - L * 0.35, x + side * s * 0.24, y - L * 0.8, x + side * s * 0.13 + bend * 0.3, y - L);
      ctx.bezierCurveTo(x + side * s * 0.1, y - L * 0.7, x + side * s * 0.03, y - L * 0.3, x, y);
      ctx.fill();
    });
  }

  if (sp.type === 'daffodil' && lgS > 0) {
    // narrow strap leaves rising from the ground
    [[-1, 0.78, '#4FA36E'], [1, 0.66, '#3F9160'], [-0.45, 0.5, '#5BB37F']].forEach(([side, len, col]) => {
      const L = stemH * len * lgS;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.02, y);
      ctx.bezierCurveTo(x + side * s * 0.1, y - L * 0.4, x + side * s * 0.16, y - L * 0.8, x + side * s * 0.2 + bend * 0.3, y - L);
      ctx.bezierCurveTo(x + side * s * 0.1, y - L * 0.72, x + side * s * 0.02 + s * 0.035, y - L * 0.3, x + s * 0.03, y);
      ctx.fill();
    });
  }
  if (sp.type === 'iris' && lgS > 0) {
    // stiff sword leaves standing up from the ground
    [[-1, 0.74, '#3F9160'], [1, 0.62, '#4FA36E'], [0.3, 0.5, '#5BB37F']].forEach(([side, len, col]) => {
      const L = stemH * len * lgS;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.035, y);
      ctx.bezierCurveTo(x + side * s * 0.04, y - L * 0.45, x + side * s * 0.1, y - L * 0.8, x + side * s * 0.13 + bend * 0.3, y - L);
      ctx.bezierCurveTo(x + side * s * 0.12 + s * 0.03, y - L * 0.7, x + side * s * 0.05 + s * 0.045, y - L * 0.3, x + s * 0.04, y);
      ctx.fill();
    });
  }
  if (sp.type === 'lily' && lgS > 0) {
    // slim leaves up the stem, left and right in turn
    const green = mixColor(sp.stem, '#8fd48f', 0.2);
    [[0.14, 1], [0.26, -1], [0.38, 1], [0.5, -1], [0.62, 1], [0.73, -1]].forEach(([u, side], i) => {
      const [tx, ty] = bz(u);
      leaf(ctx, tx, ty, s * (0.3 - i * 0.022) * lgS, side > 0 ? -0.72 + sway : Math.PI + 0.72 + sway, i % 2 ? green : mixColor(green, '#2E7D4F', 0.25));
    });
  }

  // leaves
  const lg = sp.type === 'tulip' || sp.type === 'daffodil' || sp.type === 'lily' || sp.type === 'spiderlily' || sp.type === 'iris' ? 0 : easeOutCubic(seg(g, 0.2, 0.75));
  if (lg > 0) {
    const leafLen = s * 0.3 * lg;
    const px = (u) => (1 - u) * (1 - u) * x + 2 * (1 - u) * u * cxp + u * u * hx;
    const py = (u) => (1 - u) * (1 - u) * y + 2 * (1 - u) * u * cyp + u * u * hy;
    const d = sp.leafSide;
    leaf(ctx, px(0.3), py(0.3), leafLen, d > 0 ? -0.5 + sway : Math.PI + 0.5 + sway, mixColor(sp.stem, '#8fd48f', 0.25));
    if (sp.twoLeaves) leaf(ctx, px(0.5), py(0.5), leafLen * 0.8, d > 0 ? Math.PI + 0.45 + sway : -0.45 + sway, mixColor(sp.stem, '#8fd48f', 0.12));
  }

  // head
  if (sp.type === 'lupine') {
    const spikeG = seg(g, 0.45, 1);
    const count = 13;
    for (let i = 0; i < count; i++) {
      const u = 0.5 + (i / (count - 1)) * 0.5; // along the upper half of the stem
      const k = clamp(spikeG * count - (count - 1 - i) * 0.6);
      if (k <= 0) continue;
      const bx = (1 - u) * (1 - u) * x + 2 * (1 - u) * u * cxp + u * u * hx;
      const by = (1 - u) * (1 - u) * y + 2 * (1 - u) * u * cyp + u * u * hy;
      const w = s * 0.11 * (1.15 - (i / count) * 0.75) * easeOutBack(k);
      ctx.fillStyle = i % 2 ? sp.petal : sp.petalDark;
      ellipse(ctx, bx - w * 0.9, by, w, w * 0.8, 0);
      ctx.fill();
      ellipse(ctx, bx + w * 0.9, by - w * 0.3, w, w * 0.8, 0);
      ctx.fill();
      ctx.fillStyle = sp.petalLight;
      ellipse(ctx, bx, by - w * 0.2, w * 0.75, w * 0.65, 0);
      ctx.fill();
    }
  } else if (r > 0.2) {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate((sway + sp.lean) * 1.4);
    drawHead(ctx, sp, r, t);
    ctx.restore();
  }
  ctx.restore();
  return { hx, hy: sp.type === 'tulip' ? hy - r * 0.6 : hy, r: Math.max(r, s * 0.1) };
}

function petalColor(sp) {
  return sp.petal;
}

// The life tree (idea from Pasc, 26.11.2026): one tree near the middle of the garden that
// grows with the number of flowers. SAMPLE ONLY for now: nothing in the videos or on the
// website draws it yet. Second round (26.11., evening): braided trunk, roots as wide as the
// crown, foliage made of leaves, softer light.
//
// drawLifeTree(ctx, x, y, s, flowers, t, opts)
//   x, y     ground point of the trunk in pixels
//   s        pixels per garden unit (the same scale flowers are drawn with)
//   flowers  number of flowers in the garden: the only thing the tree grows from
//   t        time in seconds (sway, twinkle)
//   opts     { night: 0..1, glowOnly: bool }  night: how dark the scene is (the light shows
//            more in the dark); glowOnly: draw just the light, for a pass over a dark grade
//
// The tree is one fixed skeleton (same seed, same branches for ever). Growth only reveals
// more of it, so it never jumps or changes shape from one day to the next.
const MAXD = 5;
// growth value at which branches of each depth start to appear
const BIRTH = [-1, 0.03, 0.1, 0.21, 0.36, 0.52];
const SPAN = 0.15;
const WIDTH = [1, 0.46, 0.3, 0.19, 0.12, 0.075];
const LEAF = [0.17, 0.135, 0.115, 0.1, 0.09, 0.085];
const LEAVES = 30; // leaves per puff of foliage, at most

const TREE_STEP = 10; // one visible step for every ten flowers
function treeGrowth(flowers) {
  return 1 - Math.exp(-Math.max(0, flowers) / 300);
}
function treeHeight(flowers) {
  // in garden units; a flower is roughly 1 to 1.4 units tall
  return 2.2 + 6.9 * treeGrowth(flowers);
}
// what the tree gains on the way (flowers needed)
const TREE_MILESTONES = { roots: 30, blossoms: 100, lanterns: 250, gold: 400, veins: 500, heart: 600, aura: 750 };

function leafSet(seed) {
  const r = mulberry32(hashString('life-tree-leaf-' + seed));
  const out = [];
  for (let k = 0; k < LEAVES; k++) {
    const a = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * 1.1;
    out.push({ ord: k, dx: Math.cos(a) * rr, dy: Math.sin(a) * rr * 0.92, rot: a + (r() - 0.5) * 1.2, len: 0.34 + r() * 0.22, tone: r() });
  }
  return out.sort((p, q) => q.dy - p.dy); // lowest leaves first, the top ones lie over them
}

let SKELETON = null;
function skeleton() {
  if (SKELETON) return SKELETON;
  const rnd = mulberry32(hashString('the-life-tree-v1'));
  const segs = [];
  const grow = (x, y, ang, len, d, parent) => {
    const x2 = x + Math.sin(ang) * len;
    const y2 = y + Math.cos(ang) * len;
    const bend = (rnd() - 0.5) * 0.55;
    const cx = (x + x2) / 2 + Math.cos(ang) * bend * len * 0.32;
    const cy = (y + y2) / 2 - Math.sin(ang) * bend * len * 0.32;
    const idx = segs.push({ x, y, x2, y2, cx, cy, d, len, ang, parent, kids: [], birth: BIRTH[d] + rnd() * 0.07, r1: rnd(), r2: rnd(), r3: rnd() }) - 1;
    if (parent >= 0) segs[parent].kids.push(idx);
    if (d >= MAXD) return;
    const n = d === 0 ? 5 : rnd() < 0.5 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      let a;
      if (d === 0) a = [-1.02, -0.52, -0.02, 0.5, 1.0][i] + (rnd() - 0.5) * 0.12;
      else a = ang * 0.8 + (i / (n - 1) - 0.5) * 1.05 + (rnd() - 0.5) * 0.36;
      a = clamp(a, -1.45, 1.45); // nothing grows downwards
      const l = len * (d === 0 ? [0.74, 0.86, 0.92, 0.86, 0.74][i] : 0.7) * (0.88 + rnd() * 0.24);
      grow(x2, y2, a, l, d + 1, idx);
    }
  };
  grow(0, 0, 0.05, 0.34, 0, -1);
  // normalise so the full tree is exactly 1 high
  const top = Math.max(...segs.map((s) => s.y2));
  segs.forEach((s, i) => {
    ['x', 'y', 'x2', 'y2', 'cx', 'cy', 'len'].forEach((k) => (s[k] /= top));
    s.leavesA = leafSet(i + 'a');
    s.leavesB = leafSet(i + 'b');
  });
  // roots: six a side, the first ones longest; `end` is where the tip lies relative to the
  // ground line (in tree heights): below zero behind the trunk, above zero towards the viewer
  const rr = mulberry32(hashString('the-life-tree-roots-v1'));
  const roots = [];
  for (let i = 0; i < 12; i++) {
    const rank = Math.floor(i / 2);
    roots.push({
      side: i % 2 ? 1 : -1,
      rank,
      len: 1 - rank * 0.13 + rr() * 0.08,
      end: [0.018, -0.03, 0.062, -0.012, 0.1, 0.04][rank] + (rr() - 0.5) * 0.012,
      wig: 1.4 + rr() * 1.6,
      ph: rr() * 6.28,
      w: 0.5 - rank * 0.055,
      fork: 0.32 + rr() * 0.28,
      forkDir: rr() < 0.5 ? -1 : 1,
    });
  }
  SKELETON = { segs, roots };
  return SKELETON;
}

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, k) => {
  const A = hex(a);
  const B = hex(b);
  return '#' + A.map((v, i) => Math.round(lerp(v, B[i], clamp(k))).toString(16).padStart(2, '0')).join('');
};
const rgbaHex = (c, a) => `rgba(${hex(c).join(',')},${a})`;
const seg01 = (v, a, b) => clamp((v - a) / (b - a));

function drawLifeTree(ctx, x, y, s, flowers, t = 0, opts = {}) {
  const night = clamp(opts.night ?? 0);
  const only = !!opts.glowOnly;
  const g = treeGrowth(flowers);
  const Hpx = treeHeight(flowers) * s;
  const { segs, roots } = skeleton();
  const M = TREE_MILESTONES;
  const sway = Math.sin(t * 0.7) * 0.012 + Math.sin(t * 0.31 + 1.3) * 0.008;
  // point on a segment at fraction u, in pixels; higher parts sway a little more
  const P = (sg, u) => {
    const X = (1 - u) * (1 - u) * sg.x + 2 * (1 - u) * u * sg.cx + u * u * sg.x2;
    const Y = (1 - u) * (1 - u) * sg.y + 2 * (1 - u) * u * sg.cy + u * u * sg.y2;
    return [x + (X + sway * Y * Y * 1.6) * Hpx, y - Y * Hpx];
  };
  const vis = segs.map((sg) => (sg.d === 0 ? 1 : clamp((g - sg.birth) / SPAN)));
  const trunk = segs[0];
  const W0 = Hpx * 0.18 * (0.26 + 0.74 * g);
  const rootK = seg01(flowers, M.roots, M.roots + 240);
  const braidK = seg01(g, 0.1, 0.42); // a sapling has one stem; the strands show as it ages
  const glowK = seg01(flowers, M.veins, M.veins + 300);
  const heartK = seg01(flowers, M.heart, M.heart + 200);
  const auraK = seg01(flowers, M.aura, M.aura + 250);
  const pulse = 0.85 + 0.15 * Math.sin(t * 1.6);
  const woodK = seg01(g, 0.015, 0.12); // a sprout is green, wood comes later
  const bark = mix('#5FAE62', '#7B5235', woodK);
  const barkDark = mix('#3F8A4A', '#4A2E1F', woodK);
  const barkLight = mix('#8FD08A', '#B08258', woodK);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const path = (pts) => {
    ctx.beginPath();
    pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  };
  // a line of light: wide and faint, then narrower and stronger, so it never looks drawn on
  const glowLine = (pts, lw, a, rgb) => {
    if (pts.length < 2 || a <= 0.004) return;
    path(pts);
    [[7, 0.05], [3.4, 0.11], [1.5, 0.24], [0.6, 0.46]].forEach(([m, k]) => {
      ctx.strokeStyle = `rgba(${rgb},${Math.min(1, a * k)})`;
      ctx.lineWidth = lw * m;
      ctx.stroke();
    });
  };

  const crownTop = P(trunk, 1);
  const crownY = y - Hpx * 0.68;

  // ---------- light behind everything ----------
  if (auraK > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const R = Hpx * 0.95;
    const gr = ctx.createRadialGradient(crownTop[0], crownY, Hpx * 0.1, crownTop[0], crownY, R);
    const a = (0.1 + 0.16 * night) * auraK * pulse;
    gr.addColorStop(0, `rgba(190,255,215,${a})`);
    gr.addColorStop(0.45, `rgba(140,235,200,${a * 0.45})`);
    gr.addColorStop(1, 'rgba(120,220,190,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(crownTop[0], crownY, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------- shadow on the ground ----------
  if (!only) {
    ctx.fillStyle = `rgba(20,60,35,${0.2 * (1 - night * 0.5)})`;
    ctx.beginPath();
    ctx.ellipse(x + Hpx * 0.04, y + Hpx * 0.012, Hpx * (0.1 + 0.5 * g), Hpx * (0.018 + 0.06 * g), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------- foliage: collect the puffs ----------
  const clusters = [];
  segs.forEach((sg, i) => {
    const v = vis[i];
    if (v <= 0.02) return;
    const kidsOut = sg.kids.length && sg.kids.some((k) => vis[k] > 0.55);
    if (kidsOut && sg.d < (g > 0.45 ? 2 : 3)) return;
    const [px, py] = P(sg, v);
    const r = Hpx * LEAF[sg.d] * (0.75 + sg.r1 * 0.5) * (0.35 + 0.65 * v) * (sg.d === 0 ? lerp(0.5, 0.8, seg01(g, 0, 0.08)) : 1);
    clusters.push({ px, py, r, i, sg, leaves: sg.leavesA });
    if (sg.d >= 4 && v > 0.6) {
      // a second puff half way along outer twigs fills the crown
      const [mx, my] = P(sg, v * 0.5);
      clusters.push({ px: mx + (sg.r2 - 0.5) * r, py: my - r * 0.3, r: r * 0.8, i: i + 0.5, sg, leaves: sg.leavesB });
    }
  });
  clusters.sort((a, b) => b.py - a.py); // from the bottom of the crown upwards
  const hTop = Math.min(...clusters.map((c) => c.py - c.r), y - Hpx * 0.2);
  const hBot = Math.max(...clusters.map((c) => c.py + c.r), y - Hpx * 0.1);
  const goldShare = seg01(flowers, M.gold, M.gold + 500) * 0.2;
  clusters.forEach((c) => {
    // deep emerald at the bottom of the crown, bright towards the top
    const k = clamp((hBot - c.py) / Math.max(1, hBot - hTop));
    let base = mix('#74C56B', mix('#1F7A4D', '#3FB36B', k), seg01(g, 0.05, 0.45));
    c.gold = c.sg.r3 < goldShare;
    c.tones = [mix(base, '#0B3526', 0.55), mix(base, '#0B3526', 0.22), base, c.gold ? '#F3D46A' : mix(base, '#CDF28F', 0.55)];
    c.wob = Math.sin(t * 1.1 + c.i * 1.7) * c.r * 0.03;
  });

  // the dark inside of the crown, behind the wood
  if (!only) {
    clusters.forEach((c) => {
      ctx.fillStyle = c.tones[0];
      ctx.beginPath();
      ctx.arc(c.px + c.r * 0.06, c.py + c.r * 0.2, c.r * 0.98, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ---------- roots ----------
  const base = P(trunk, 0);
  const rootLines = []; // centre lines, for the light
  const drawRoot = (x0, y0, side, L, yEnd, w0, rt, seedPh, front, lit) => {
    const N = 20;
    const top = [];
    const bot = [];
    const mid = [];
    for (let j = 0; j <= N; j++) {
      const tt = j / N;
      const X = x0 + side * L * tt;
      const Yc = lerp(y0, yEnd, 1 - Math.pow(1 - tt, 2.4)) + Math.sin(tt * Math.PI * rt.wig + seedPh) * Hpx * 0.011 * Math.sin(tt * Math.PI);
      const w = w0 * Math.pow(1 - tt, 1.15) + 0.5;
      top.push([X, Yc - w * 0.62]);
      bot.push([X, Yc + w * 0.38]);
      mid.push([X, Yc - w * 0.1]);
    }
    if (lit) rootLines.push(mid.slice(1, 17));
    if (only) return;
    ctx.fillStyle = `rgba(15,45,28,${0.22 * (1 - night * 0.4)})`;
    path([...top.map(([px, py]) => [px, py + w0 * 0.3]), ...bot.map(([px, py]) => [px, py + w0 * 0.3]).reverse()]);
    ctx.fill();
    ctx.fillStyle = front ? bark : mix(bark, barkDark, 0.4);
    path([...top, ...bot.reverse()]);
    ctx.fill();
    // light along the top, dark along the underside: a round root, not a flat band
    ctx.strokeStyle = rgbaHex(barkLight, 0.55);
    ctx.lineWidth = Math.max(1, w0 * 0.14);
    path(top.slice(1, 13).map(([px, py], j) => [px, py + w0 * 0.2 * (1 - j / 14)]));
    ctx.stroke();
    ctx.strokeStyle = rgbaHex(barkDark, 0.5);
    ctx.lineWidth = Math.max(1, w0 * 0.1);
    path(bot.slice().reverse().slice(1, 14));
    ctx.stroke();
  };
  const rootPass = (front) => {
    if (rootK <= 0) return;
    roots.forEach((rt) => {
      if (rt.end > 0.03 !== front) return;
      const k = clamp(rootK * 1.7 - rt.rank * 0.14);
      if (k <= 0) return;
      const L = Hpx * 0.62 * rt.len * k * (0.4 + 0.6 * g);
      const w0 = W0 * rt.w;
      const x0 = base[0] + rt.side * W0 * 0.5;
      const y0 = y - W0 * 0.42;
      const yEnd = y + rt.end * Hpx;
      // a side root first, so the main root lies over where it leaves
      const ft = rt.fork;
      const fx = x0 + rt.side * L * ft;
      const fy = lerp(y0, yEnd, 1 - Math.pow(1 - ft, 2.4));
      drawRoot(fx, fy, rt.side, L * 0.5, yEnd + rt.forkDir * Hpx * 0.035, w0 * Math.pow(1 - ft, 1.15) * 0.75, rt, rt.ph + 2, front, false);
      drawRoot(x0, y0, rt.side, L, yEnd, w0, rt, rt.ph, front, true);
    });
  };
  rootPass(false);

  // ---------- trunk: strands wound round each other ----------
  const TN = 44;
  const tc = [];
  for (let k = 0; k <= TN; k++) {
    const u = k / TN;
    const [px, py] = P(trunk, u);
    const flare = 1 + 1.15 * Math.pow(1 - u, 3) * (0.3 + 0.7 * rootK);
    tc.push([px, py, W0 * lerp(1, 0.64, u) * flare * 0.5]);
  }
  const NS = 4;
  const strand = (k, i) => {
    const th = (i / TN) * Math.PI * 2.7 + (k * Math.PI * 2) / NS + 0.5;
    const [px, py, hw] = tc[i];
    return { x: px + hw * 0.6 * Math.sin(th) * braidK, y: py, sw: hw * lerp(1, 0.46, braidK), depth: Math.cos(th) };
  };
  const strandLines = []; // front runs, for the light
  const ribbon = (run, front) => {
    if (front) strandLines.push(run.map((p) => [p.x, p.y]));
    if (only) return;
    const L = run.map((p) => [p.x - p.sw, p.y]);
    const R = run.map((p) => [p.x + p.sw, p.y]);
    path([...L, ...R.slice().reverse()]);
    if (front) {
      const tg = ctx.createLinearGradient(x - W0 * 0.8, 0, x + W0 * 0.8, 0);
      tg.addColorStop(0, barkLight);
      tg.addColorStop(0.45, bark);
      tg.addColorStop(1, mix(bark, barkDark, 0.7));
      ctx.fillStyle = tg;
    } else ctx.fillStyle = mix(barkDark, '#24140C', 0.25 * woodK);
    ctx.fill();
    if (!front || braidK <= 0) return;
    ctx.strokeStyle = rgbaHex(mix(barkDark, '#24140C', 0.3), 0.7 * braidK);
    ctx.lineWidth = Math.max(1, W0 * 0.03);
    path(L);
    ctx.stroke();
    path(R);
    ctx.stroke();
    ctx.strokeStyle = rgbaHex(barkLight, 0.42 * braidK);
    ctx.lineWidth = Math.max(1, W0 * 0.035);
    path(run.map((p) => [p.x - p.sw * 0.45, p.y]));
    ctx.stroke();
  };
  const strandPass = (front) => {
    for (let k = 0; k < NS; k++) {
      let run = [];
      for (let i = 0; i <= TN; i++) {
        const sp = strand(k, i);
        if (sp.depth >= 0 === front) {
          if (!run.length && i > 0) run.push(strand(k, i - 1));
          run.push(sp);
        } else if (run.length) {
          run.push(sp);
          ribbon(run, front);
          run = [];
        }
      }
      if (run.length > 1) ribbon(run, front);
    }
  };
  if (!only) {
    ctx.fillStyle = mix(barkDark, '#24140C', 0.2 * woodK);
    path([...tc.map(([px, py, hw]) => [px - hw * 0.72, py]), ...tc.map(([px, py, hw]) => [px + hw * 0.72, py]).reverse()]);
    ctx.fill();
  }
  strandPass(false);
  strandPass(true);
  if (!only) {
    // the fork, where the strands part into the limbs
    ctx.fillStyle = bark;
    ctx.beginPath();
    ctx.arc(tc[TN][0], tc[TN][1], tc[TN][2] * 1.02, 0, Math.PI * 2);
    ctx.fill();
  }
  rootPass(true);

  // ---------- a young tree still carries leaves on its stem ----------
  const sproutK = 1 - seg01(g, 0.06, 0.2);
  if (sproutK > 0 && !only) {
    [[0.42, -1], [0.62, 1], [0.8, -1]].forEach(([u, side], k) => {
      const [lx, ly] = P(trunk, u);
      const L = Hpx * 0.085 * sproutK * (1 - k * 0.18);
      ctx.fillStyle = k % 2 ? '#7FCB73' : '#5FB868';
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(side > 0 ? -0.55 : Math.PI + 0.55);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(L * 0.5, -L * 0.42, L, 0);
      ctx.quadraticCurveTo(L * 0.5, L * 0.42, 0, 0);
      ctx.fill();
      ctx.restore();
    });
  }

  // ---------- branches ----------
  const limbLines = [];
  for (let d = 1; d <= MAXD; d++) {
    segs.forEach((sg, i) => {
      if (sg.d !== d || vis[i] <= 0.02) return;
      const v = vis[i];
      const w = Math.max(1, W0 * WIDTH[d] * (0.55 + 0.45 * v));
      const pts = [];
      const NP = d <= 2 ? 10 : 5;
      for (let j = 0; j <= NP; j++) pts.push(P(sg, (v * j) / NP));
      if (d <= 2 && v > 0.9) limbLines.push({ pts, w, d });
      if (only) return;
      if (d > 2) {
        ctx.strokeStyle = mix(bark, barkDark, 0.45);
        ctx.lineWidth = w;
        path(pts);
        ctx.stroke();
        return;
      }
      // the big limbs taper towards their forks
      const L = [];
      const R = [];
      pts.forEach(([px, py], j) => {
        const [qx, qy] = pts[Math.min(NP, j + 1)];
        const [ox, oy] = pts[Math.max(0, j - 1)];
        const len = Math.hypot(qx - ox, qy - oy) || 1;
        const hw = w * lerp(0.56, 0.34, j / NP);
        const nx = (-(qy - oy) / len) * hw;
        const ny = ((qx - ox) / len) * hw;
        L.push([px + nx, py + ny]);
        R.push([px - nx, py - ny]);
      });
      ctx.fillStyle = mix(bark, barkDark, d === 1 ? 0.2 : 0.32);
      path([...L, ...R.slice().reverse()]);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pts[NP][0], pts[NP][1], w * 0.34, 0, Math.PI * 2);
      ctx.fill();
      if (w > 4) {
        // light on the upper side, and the twist of the trunk carrying on into the limb
        const up = L[NP >> 1][1] < R[NP >> 1][1] ? L : R;
        ctx.strokeStyle = rgbaHex(barkLight, 0.5);
        ctx.lineWidth = Math.max(1, w * 0.12);
        path(up.map(([px, py], j) => [lerp(px, pts[j][0], 0.3), lerp(py, pts[j][1], 0.3)]));
        ctx.stroke();
        ctx.strokeStyle = rgbaHex(barkDark, 0.34 * braidK);
        ctx.lineWidth = Math.max(1, w * 0.06);
        for (let j = 1; j < NP - 1; j += 3) {
          ctx.beginPath();
          ctx.moveTo(L[j][0], L[j][1]);
          ctx.lineTo(R[j + 2][0], R[j + 2][1]);
          ctx.stroke();
        }
      }
    });
  }

  // ---------- light in the wood ----------
  if (glowK > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const a = (0.24 + 0.36 * night) * glowK * pulse;
    const mint = '140,255,205';
    strandLines.forEach((pts) => glowLine(pts.slice(0, -1), Math.max(1.5, W0 * 0.04), a * 0.9, mint));
    // the light leaves the fork a little way up each limb, so it does not pile up in one spot
    limbLines.forEach((l) => glowLine(l.pts.slice(l.d === 1 ? 2 : 1), Math.max(1.2, l.w * 0.14), a * (l.d === 1 ? 0.8 : 0.5), mint));
    rootLines.forEach((pts) => glowLine(pts, Math.max(1.2, W0 * 0.026), a * 0.6, mint));
    ctx.restore();
  }

  // ---------- the heart: a spiral of light in the trunk ----------
  if (heartK > 0) {
    const [hx, hy] = P(trunk, 0.46);
    const sp = [];
    for (let k = 0; k <= 48; k++) {
      const th = (k / 48) * Math.PI * 4.4;
      const rr = W0 * 0.3 * (k / 48);
      sp.push([hx + Math.cos(th) * rr, hy + Math.sin(th) * rr * 1.2]);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const a = (0.45 + 0.45 * night) * heartK * pulse;
    const gr = ctx.createRadialGradient(hx, hy, 0, hx, hy, W0 * 0.75);
    gr.addColorStop(0, `rgba(255,232,150,${a * 0.45})`);
    gr.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(hx, hy, W0 * 0.75, 0, Math.PI * 2);
    ctx.fill();
    glowLine(sp, Math.max(1.3, W0 * 0.035), a, '255,236,165');
    ctx.restore();
  }

  // ---------- foliage: leaves ----------
  if (!only) {
    clusters.forEach((c) => {
      ctx.fillStyle = mix(c.tones[0], c.tones[1], 0.5);
      ctx.beginPath();
      ctx.arc(c.px + c.wob, c.py, c.r * 0.86, 0, Math.PI * 2);
      ctx.fill();
    });
    clusters.forEach((c) => {
      const n = clamp(Math.round(c.r / 2.3), 5, LEAVES);
      const big = lerp(1.7, 1, clamp((n - 5) / 20));
      c.leaves.forEach((lf) => {
        if (lf.ord >= n) return;
        const v = 0.5 - lf.dy * 0.42 - lf.dx * 0.16 + (lf.tone - 0.5) * 0.45;
        ctx.fillStyle = c.tones[v < 0.36 ? 1 : v < 0.7 ? 2 : 3];
        const L = c.r * lf.len * big;
        const cx = c.px + c.wob + lf.dx * c.r;
        const cy = c.py + lf.dy * c.r;
        const co = Math.cos(lf.rot);
        const si = Math.sin(lf.rot);
        const hx = co * L * 0.5;
        const hy = si * L * 0.5;
        const nx = -si * L * 0.42;
        const ny = co * L * 0.42;
        ctx.beginPath();
        ctx.moveTo(cx - hx, cy - hy);
        ctx.quadraticCurveTo(cx + nx, cy + ny, cx + hx, cy + hy);
        ctx.quadraticCurveTo(cx - nx, cy - ny, cx - hx, cy - hy);
        ctx.fill();
      });
    });
  }
  // in the dark the crown is lit softly from inside
  if (night > 0 && (glowK > 0 || auraK > 0)) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    clusters.forEach((c) => {
      if (Math.floor(c.i) % 3) return;
      const tw = 0.6 + 0.4 * Math.sin(t * 1.3 + c.i * 2.3);
      const a = 0.05 * night * Math.max(glowK, auraK) * tw;
      const gr = ctx.createRadialGradient(c.px, c.py, 0, c.px, c.py, c.r * 1.2);
      gr.addColorStop(0, c.gold ? `rgba(255,236,150,${a * 1.4})` : `rgba(150,255,200,${a})`);
      gr.addColorStop(1, 'rgba(120,255,190,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(c.px, c.py, c.r * 1.2, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  // ---------- blossoms ----------
  const blossomK = seg01(flowers, M.blossoms, M.blossoms + 250);
  if (blossomK > 0 && !only) {
    clusters.forEach((c) => {
      if (c.sg.r2 > 0.2 + 0.25 * blossomK) return; // only some puffs carry blossoms
      const n = 1 + Math.round(blossomK * 2 * c.sg.r1);
      for (let k = 0; k < n; k++) {
        const a = c.sg.r1 * 6.28 + k * 2.399;
        const rr = c.r * (0.25 + ((k * 0.37 + c.sg.r3) % 1) * 0.6);
        const bx = c.px + Math.cos(a) * rr;
        const by = c.py + Math.sin(a) * rr * 0.9;
        const br = Math.max(1.2, Hpx * 0.0075);
        ctx.fillStyle = k % 3 === 0 ? '#FFFFFF' : k % 3 === 1 ? '#FFD1E3' : '#FFB3D0';
        for (let p = 0; p < 5; p++) {
          const pa = a + (p / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(bx + Math.cos(pa) * br * 0.75, by + Math.sin(pa) * br * 0.75, br * 0.62, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#FFD166';
        ctx.beginPath();
        ctx.arc(bx, by, br * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // ---------- lanterns hanging under the crown ----------
  const lanternN = flowers >= M.lanterns ? Math.min(16, 3 + Math.floor((flowers - M.lanterns) / 45)) : 0;
  if (lanternN > 0) {
    const hosts = segs.map((sg, i) => [sg, i]).filter(([sg, i]) => (sg.d === 2 || sg.d === 3) && vis[i] > 0.9 && Math.abs(sg.ang) > 0.45);
    for (let k = 0; k < Math.min(lanternN, hosts.length); k++) {
      const [sg] = hosts[Math.floor(((k * 0.618) % 1) * hosts.length)];
      const [lx, ly] = P(sg, 0.55 + sg.r2 * 0.3);
      const drop = Hpx * (0.05 + sg.r1 * 0.07);
      const swing = Math.sin(t * 0.9 + k) * Hpx * 0.004;
      const lr = Math.max(2, Hpx * 0.012);
      if (!only) {
        ctx.strokeStyle = 'rgba(60,40,25,0.6)';
        ctx.lineWidth = Math.max(1, Hpx * 0.0018);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + swing, ly + drop);
        ctx.stroke();
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const a = 0.3 + 0.3 * night;
      const LR = lr * (2.4 + 2.2 * night);
      const gr = ctx.createRadialGradient(lx + swing, ly + drop, 0, lx + swing, ly + drop, LR);
      gr.addColorStop(0, `rgba(255,225,140,${a})`);
      gr.addColorStop(1, 'rgba(255,200,90,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(lx + swing, ly + drop, LR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (only) continue;
      ctx.fillStyle = '#FFE9A8';
      ctx.beginPath();
      ctx.arc(lx + swing, ly + drop, lr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF8DC';
      ctx.beginPath();
      ctx.arc(lx + swing - lr * 0.25, ly + drop - lr * 0.25, lr * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- drifting lights ----------
  if (auraK > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rnd = mulberry32(977);
    for (let k = 0; k < 46; k++) {
      const a0 = rnd() * 6.28;
      const rad = Hpx * (0.2 + rnd() * 0.62);
      const sp = 0.05 + rnd() * 0.1;
      const mx = crownTop[0] + Math.cos(a0 + t * sp) * rad;
      const my = crownY + Math.sin(a0 * 1.3 + t * sp * 1.4) * rad * 0.62 - Hpx * 0.02 * Math.sin(t * 0.5 + k);
      const mr = Hpx * (0.003 + rnd() * 0.004);
      const a = (0.25 + 0.5 * night) * auraK * (0.5 + 0.5 * Math.sin(t * 2 + k * 1.9));
      const gr = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 4);
      gr.addColorStop(0, k % 4 === 0 ? `rgba(255,240,170,${a})` : `rgba(190,255,220,${a})`);
      gr.addColorStop(1, 'rgba(160,255,210,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(mx, my, mr * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
  return { height: Hpx, top: y - Hpx };
}

return { setSize, FONT, project, gardenPos, drawSky, drawGround, drawMotes, drawLightAndVignette, drawTag, drawFlower, speciesLabel, drawLifeTree };
})();
