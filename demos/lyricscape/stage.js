// Lyricscape lyric stage: a small standalone re-creation. Not the app's code.
// Idea borrowed from the app: a frame is a PURE function of (timeline, time, environment).
// Nothing is remembered between frames, so scrubbing and seeking are exact.

const $ = (id) => document.getElementById(id);
const canvas = $('stage'), ctx = canvas.getContext('2d');
const audio = $('audio');
const LEAD_MS = 70; // words land slightly early so the impact meets the sung syllable (same constant idea as the app)
const reduceOS = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Data ---------- */
const songs = await (await fetch('./songs/songs.json')).json();
const cache = new Map(); // id -> {timeline, cover}

function parseLrc(text) {
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (!m) continue;
    const start = (Number(m[1]) * 60 + Number(m[2])) * 1000;
    const words = [];
    let end = null;
    for (const w of m[3].matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)) {
      const t = (Number(w[1]) * 60 + Number(w[2])) * 1000;
      const txt = w[3].trim();
      if (txt) words.push({ start: t, text: txt }); else end = t;
    }
    if (!words.length) continue;
    words.forEach((w, i) => { w.end = i < words.length - 1 ? words[i + 1].start : end ?? w.start + 700; });
    lines.push({ start, end: words.at(-1).end, words });
  }
  return lines;
}
async function load(song) {
  if (cache.has(song.id)) return cache.get(song.id);
  const [lrc, cover] = await Promise.all([
    fetch(`./songs/${song.id}.lrc`).then((r) => r.text()),
    new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `./songs/${song.id}.svg`; }),
  ]);
  // Tiny pre-blurred copy of the cover: drawing it scaled up gives a soft backdrop without ctx.filter (not available in every browser).
  let soft = null;
  if (cover) { soft = document.createElement('canvas'); soft.width = soft.height = 24; soft.getContext('2d').drawImage(cover, 0, 0, 24, 24); }
  const entry = { lines: parseLrc(lrc), cover, soft };
  cache.set(song.id, entry);
  return entry;
}

/* ---------- Colour + contrast (the real app guarantees 4.5:1 ink; this keeps the same promise) ---------- */
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function inkFor(song) {
  const bg = song.palette[3], base = '#f7f1e3';
  const accent = song.palette.slice(0, 3).filter((c) => ratio(c, bg) >= 4.5).sort((a, b) => ratio(b, bg) - ratio(a, bg))[0] ?? base;
  return { bg, base, accent, baseRatio: ratio(base, bg), accentRatio: ratio(accent, bg) };
}

/* ---------- Pure frame computation ---------- */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };
function beatState(beats, t) {
  let lo = 0, hi = beats.length - 1, idx = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (beats[mid] <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
  if (idx < 0) return { pulse: 0, index: -1 };
  return { pulse: Math.exp(-(t - beats[idx]) / 170) * (idx % 4 === 0 ? 1 : 0.55), index: idx };
}
function computeFrame(song, tl, tMs, env) {
  const lines = tl.lines;
  let li = -1;
  for (let i = 0; i < lines.length; i++) { if (tMs >= lines[i].start - 450) li = i; else break; }
  let frame = { t: tMs, line: -1, word: -1, lineAlpha: 0, words: [], pulse: 0, beat: -1 };
  const b = env.motion ? beatState(song.beatTimesMs, tMs) : { pulse: 0, index: beatState(song.beatTimesMs, tMs).index };
  frame.pulse = b.pulse; frame.beat = b.index;
  if (li < 0) return frame;
  const line = lines[li];
  const fadeIn = clamp((tMs - (line.start - 450)) / 350);
  const fadeOut = 1 - clamp((tMs - (line.end + 350)) / 450);
  frame.line = li; frame.lineAlpha = Math.min(fadeIn, fadeOut);
  if (frame.lineAlpha <= 0) return frame;
  frame.words = line.words.map((w, i) => {
    const on = w.start - LEAD_MS;
    const p = clamp((tMs - on) / 260);
    const state = tMs < on ? 'future' : tMs < w.end ? 'active' : 'past';
    if (state === 'active') frame.word = i;
    return { text: w.text, state, p, pop: env.motion ? easeOutBack(p) : p };
  });
  return frame;
}

/* ---------- Layout (cached; depends only on song, line, look, size) ---------- */
const layoutCache = new Map();
function layoutFor(key, frame, look, W, H) {
  const k = `${key}|${look.id}|${frame.line}|${W}x${H}`;
  if (layoutCache.has(k)) return layoutCache.get(k);
  const fs = look.size(W, H);
  ctx.font = look.font(fs, false);
  const maxW = W * look.maxW;
  const space = ctx.measureText(' ').width * look.space;
  const rows = [[]]; let x = 0;
  const words = frame.words.map((w) => ({ ...w, label: look.upper ? w.text.toUpperCase() : w.text }));
  for (const w of words) {
    const width = ctx.measureText(w.label).width;
    if (x + width > maxW && rows.at(-1).length) { rows.push([]); x = 0; }
    rows.at(-1).push({ width, i: words.indexOf(w) }); x += width + space;
  }
  const lh = fs * look.lh;
  const out = new Array(words.length);
  const total = rows.length * lh;
  const top = H * look.cy - total / 2 + lh * 0.5;
  rows.forEach((row, r) => {
    const rw = row.reduce((s, c) => s + c.width, 0) + space * (row.length - 1);
    let x0 = look.align === 'center' ? (W - rw) / 2 : W * look.left;
    for (const c of row) { out[c.i] = { x: x0, y: top + r * lh, w: c.width, fs }; x0 += c.width + space; }
  });
  const res = { pos: out, fs };
  layoutCache.set(k, res);
  return res;
}

/* ---------- Looks ---------- */
const SERIF = 'Georgia, "Iowan Old Style", "Palatino Linotype", serif';
const SANS = '"Arial Black", "Helvetica Neue", Impact, system-ui, sans-serif';
const looks = [
  { id: 'velvet', name: 'Velvet', note: 'calm serif', upper: false, align: 'center', maxW: 0.8, cy: 0.5, lh: 1.25, space: 1, left: 0.1,
    size: (W, H) => Math.min(W * 0.075, H * 0.14), font: (fs, active) => `${active ? 'italic ' : ''}500 ${fs}px ${SERIF}` },
  { id: 'block', name: 'Block', note: 'heavy sans', upper: true, align: 'left', maxW: 0.84, cy: 0.5, lh: 1.02, space: 0.8, left: 0.08,
    size: (W, H) => Math.min(W * 0.1, H * 0.2), font: (fs) => `900 ${fs}px ${SANS}` },
  { id: 'horizon', name: 'Horizon', note: 'synth grid', upper: true, align: 'center', maxW: 0.82, cy: 0.42, lh: 1.12, space: 0.9, left: 0.1,
    size: (W, H) => Math.min(W * 0.08, H * 0.15), font: (fs) => `italic 800 ${fs}px ${SANS}` },
];

function backdrop(c, song, tl, ink, W, H, frame, look, env) {
  c.fillStyle = ink.bg; c.fillRect(0, 0, W, H);
  if (tl.soft) {
    c.save(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.globalAlpha = 0.55 + frame.pulse * 0.12;
    const s = Math.max(W, H) * 1.1; c.drawImage(tl.soft, (W - s) / 2, (H - s) / 2, s, s); c.restore();
  }
  // Darken so ink always clears 4.5:1 regardless of cover content.
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, ink.bg + 'cc'); g.addColorStop(0.5, ink.bg + '99'); g.addColorStop(1, ink.bg + 'ee');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  if (look.id === 'horizon') drawHorizon(c, song, ink, W, H, frame, env);
  if (look.id === 'block') {
    c.fillStyle = ink.accent; c.globalAlpha = 0.08 + frame.pulse * 0.16; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
  }
}
function drawHorizon(c, song, ink, W, H, frame, env) {
  const hy = H * 0.62;
  // sun
  const r = Math.min(W, H) * 0.2 * (1 + frame.pulse * 0.04);
  const sg = c.createLinearGradient(0, hy - r * 1.6, 0, hy);
  sg.addColorStop(0, song.palette[1]); sg.addColorStop(1, song.palette[0]);
  c.save(); c.globalAlpha = 0.9; c.fillStyle = sg; c.beginPath(); c.arc(W / 2, hy - r * 0.55, r, 0, Math.PI * 2); c.fill(); c.restore();
  c.fillStyle = ink.bg; c.fillRect(0, hy, W, H - hy);
  // grid: scroll is a pure function of time
  c.strokeStyle = song.palette[2]; c.lineWidth = Math.max(1, W / 900);
  const scroll = env.motion ? ((frame.t / 1000) * 0.5) % 1 : 0;
  c.globalAlpha = 0.65;
  for (let i = 0; i < 12; i++) { const z = (i + scroll) / 12; const y = hy + (H - hy) * z * z; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  for (let i = -10; i <= 10; i++) { c.beginPath(); c.moveTo(W / 2 + i * W * 0.012, hy); c.lineTo(W / 2 + i * W * 0.14, H); c.stroke(); }
  c.globalAlpha = 1;
}

function draw(song, tl, ink, look, frame, env) {
  const { W, H, dpr } = env;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  backdrop(ctx, song, tl, ink, W, H, frame, look, env);
  if (frame.line >= 0 && frame.lineAlpha > 0 && frame.words.length) {
    const lay = layoutFor(song.id, frame, look, W, H);
    ctx.textBaseline = 'middle';
    frame.words.forEach((w, i) => {
      const p = lay.pos[i]; if (!p) return;
      const label = look.upper ? w.text.toUpperCase() : w.text;
      const active = w.state === 'active';
      const rise = env.motion && look.id !== 'block' ? (1 - clamp(w.pop, 0, 1)) * lay.fs * 0.25 : 0;
      let alpha = frame.lineAlpha * (w.state === 'future' ? 0.28 : w.state === 'past' ? 0.7 : 1);
      if (w.state !== 'future') alpha *= 0.4 + 0.6 * clamp(w.p * 1.5);
      const scale = active && env.motion ? 1 + (look.id === 'block' ? 0.1 : 0.05) * clamp(w.pop, 0, 1.2) + frame.pulse * 0.02 : 1;
      ctx.save();
      ctx.globalAlpha = clamp(alpha);
      ctx.translate(p.x + p.w / 2, p.y + rise); ctx.scale(scale, scale);
      ctx.font = look.font(p.fs, active && look.id === 'velvet');
      ctx.textAlign = 'center';
      if (look.id === 'block' && active) {
        ctx.globalAlpha = clamp(frame.lineAlpha);
        ctx.fillStyle = ink.accent; ctx.fillRect(-p.w / 2 - p.fs * 0.12, -p.fs * 0.55, p.w + p.fs * 0.24, p.fs * 1.1);
        ctx.fillStyle = ink.bg;
      } else {
        ctx.fillStyle = active ? ink.accent : ink.base;
      }
      if (look.id === 'horizon') { ctx.lineJoin = 'round'; ctx.lineWidth = p.fs * 0.1; ctx.strokeStyle = ink.bg; ctx.strokeText(label, 0, 0); }
      ctx.fillText(label, 0, 0);
      ctx.restore();
    });
  }
}

/* ---------- App wiring ---------- */
let song = songs[0], look = looks[0], tl = null, ink = null, offset = 0, playing = false;
const env = { W: 960, H: 540, dpr: 1, motion: !reduceOS };
const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const tNow = () => audio.currentTime * 1000 + offset;

function resize() {
  const r = canvas.getBoundingClientRect();
  env.dpr = Math.min(2, window.devicePixelRatio || 1);
  env.W = Math.max(200, r.width); env.H = Math.max(120, r.height);
  canvas.width = Math.round(env.W * env.dpr); canvas.height = Math.round(env.H * env.dpr);
  layoutCache.clear();
}
new ResizeObserver(resize).observe(canvas);

function renderChoices() {
  $('songs').innerHTML = songs.map((s, i) => `<label class="choice"><input type="radio" name="song" value="${s.id}" ${s === song ? 'checked' : ''}><span><i class="swatch" style="background:${s.palette[0]}"></i>${s.title}</span></label>`).join('');
  $('looks').innerHTML = looks.map((l, i) => `<label class="choice"><input type="radio" name="look" value="${l.id}" ${l === look ? 'checked' : ''}><span>${i + 1}. ${l.name} <small>· ${l.note}</small></span></label>`).join('');
}
async function selectSong(s, keepPlaying = false) {
  const was = playing && keepPlaying;
  audio.pause(); playing = false; song = s; tl = await load(s); ink = inkFor(s);
  audio.src = `./songs/${s.id}.mp3`; audio.currentTime = 0;
  $('big-title').textContent = `“${s.title}”`;
  $('seek').max = String(s.durationMs);
  $('r-contrast').textContent = `${Math.min(ink.baseRatio, ink.accentRatio).toFixed(1)}:1 (min of ink and accent)`;
  setPlaying(false);
  seekTo(Math.max(0, tl.lines[0].start - 100));
  if (was) play();
}
function seekTo(ms) { audio.currentTime = clamp(ms - offset, 0, song.durationMs) / 1000; }
function setPlaying(v) {
  playing = v; $('play').textContent = v ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', String(v));
  $('big-play').hidden = v || audio.currentTime > 0.2;
}
async function play() { try { await audio.play(); setPlaying(true); } catch (e) { $('line').textContent = 'The browser blocked audio. Press Play again.'; } }
function toggle() { playing ? (audio.pause(), setPlaying(false)) : play(); }

$('play').addEventListener('click', toggle);
$('big-play').addEventListener('click', () => { $('big-play').hidden = true; if (audio.currentTime < 0.2) seekTo(0); play(); });
audio.addEventListener('ended', () => { setPlaying(false); $('big-play').hidden = false; seekTo(Math.max(0, tl.lines[0].start - 100)); });
$('seek').addEventListener('input', (e) => { seekTo(Number(e.target.value)); });
$('songs').addEventListener('change', (e) => { const s = songs.find((x) => x.id === e.target.value); if (s) selectSong(s, true); });
$('looks').addEventListener('change', (e) => { look = looks.find((x) => x.id === e.target.value); });
$('motion').addEventListener('change', (e) => { env.motion = e.target.checked; $('reduced-note').hidden = env.motion || !reduceOS; });
$('offset').addEventListener('input', (e) => { const t = tNow(); offset = Number(e.target.value); $('off-val').textContent = `${offset > 0 ? '+' : ''}${offset} ms`; audio.currentTime = clamp(t - offset, 0, song.durationMs) / 1000; });
$('fs').addEventListener('click', () => { const el = document.querySelector('.screen'); document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.(); });

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  const onControl = t && t.closest && t.closest('input[type="range"], select, button, summary, a');
  if (e.key === ' ' && !onControl) { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight' && !(t.matches && t.matches('input[type="range"]'))) { seekTo(tNow() + 5000); }
  else if (e.key === 'ArrowLeft' && !(t.matches && t.matches('input[type="range"]'))) { seekTo(tNow() - 5000); }
  else if (['1', '2', '3'].includes(e.key)) { look = looks[Number(e.key) - 1]; renderChoices(); }
  else if (e.key.toLowerCase() === 'f' && !(t.matches && t.matches('input[type="text"]'))) { $('fs').click(); }
});

if (reduceOS) { $('motion').checked = false; $('reduced-note').hidden = false; }
renderChoices();
await selectSong(songs[0]);

function loop() {
  const t = tNow();
  const frame = computeFrame(song, tl, t, env);
  draw(song, tl, ink, look, frame, env);
  const live = frame.line >= 0 && frame.lineAlpha > 0.05 ? tl.lines[frame.line].words.map((w) => w.text).join(' ') : '';
  if ($('line').textContent !== (live || '…')) $('line').textContent = live || '…';
  $('seek').value = String(clamp(t - offset, 0, song.durationMs));
  $('seek').setAttribute('aria-valuetext', `${fmt(t - offset)} of ${fmt(song.durationMs)}`);
  $('time').textContent = `${fmt(t - offset)} / ${fmt(song.durationMs)}`;
  $('r-t').textContent = `${Math.round(t)} ms`;
  $('r-line').textContent = frame.line >= 0 ? `${frame.line + 1} / ${tl.lines.length}` : '–';
  $('r-word').textContent = frame.word >= 0 ? `${frame.word + 1}: “${frame.words[frame.word].text}”` : '–';
  $('r-pulse').textContent = frame.pulse.toFixed(2);
  if (playing && audio.paused && !audio.ended) setPlaying(false);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
