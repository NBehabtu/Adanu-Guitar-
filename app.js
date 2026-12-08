(function () {
'use strict';
const E = window.GEngine, D = window.GData;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const view = $('#view');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- saved settings + progress ---------------- */
const KEY = 'adanu-guitar-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }
const S = Object.assign({ capo: 0, sens: 0.65, lefty: false, strum: 'one', bpm: 60, click: true, hideInstall: false }, saved.settings);
const P = Object.assign({}, saved.progress);
['chords', 'notes', 'song', 'changes'].forEach(k => { P[k] = P[k] || {}; });
function save() { try { localStorage.setItem(KEY, JSON.stringify({ settings: S, progress: P })); } catch (e) { /* private mode */ } }

const capo = () => S.capo | 0;
const shapePcs = name => D.CHORDS[name].pcs.map(p => (p + capo()) % 12);
const chordMidis = name => D.CHORDS[name].frets.map((f, s) => f < 0 ? null : E.OPEN[s] + f + capo()).filter(m => m !== null);
const starHTML = n => `<span class="stars" aria-label="${n} of 3 stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(3 - n)}</span></span>`;
const chordStars = name => { const c = P.chords[name] || {}; return Math.min(3, (c.strum >= 1 ? 1 : 0) + (c.strings ? 1 : 0) + (c.strum >= 5 ? 1 : 0)); };
const STR_LABEL = ['thick low E', 'A', 'D', 'G', 'B', 'thin high E'];
const STR_SHORT = ['E', 'A', 'D', 'G', 'B', 'E'];
const pcName = pc => E.SHARP[(pc + 12) % 12];

/* ---------------- audio: microphone + analysis ---------------- */
const A = { ctx: null, an: null, stream: null, on: false, err: null, buf: null, db: null, muteUntil: 0,
  ema: new Float32Array(12), level: 0, handler: null };
const NS = { note: -1, count: 0 };

function ensureCtx() {
  if (!A.ctx) { const C = window.AudioContext || window.webkitAudioContext; A.ctx = new C(); }
  if (A.ctx.state !== 'running') A.ctx.resume().catch(() => {});
  return A.ctx;
}

async function startMic() {
  if (A.on) return true;
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'Insecure' });
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch (e) {}
    ensureCtx();
    A.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    await A.ctx.resume();
    const src = A.ctx.createMediaStreamSource(A.stream);
    A.an = A.ctx.createAnalyser();
    A.an.fftSize = 8192;
    A.an.smoothingTimeConstant = 0;
    src.connect(A.an);
    A.buf = new Float32Array(A.an.fftSize);
    A.db = new Float32Array(A.an.frequencyBinCount);
    A.on = true; A.err = null;
    A.stream.getAudioTracks().forEach(t => t.addEventListener('ended', micLost));
  } catch (e) {
    A.err = e.name === 'NotAllowedError' ? 'denied' : (e.name === 'Insecure' ? 'insecure' : 'other');
  }
  micUI();
  return A.on;
}
function micLost() { A.on = false; A.stream = null; micUI(); }

function gate() { return 0.0015 * Math.pow(10, (1 - S.sens) * 1.5); }
const lvlPos = r => Math.max(0, Math.min(1, (Math.log10(Math.max(r, 1e-5)) + 4) / 3.3));

function micUI() {
  const b = $('#mic');
  b.classList.toggle('on', A.on);
  $('#micTxt').textContent = A.on ? 'Listening' : A.err === 'denied' ? 'Mic blocked' : A.err === 'insecure' ? 'Needs https' : 'Tap to listen';
  $$('.mic-card').forEach(c => {
    if (A.on) c.remove();
    else if (A.err) c.querySelector('.err').innerHTML = micErr();
  });
}
function micErr() {
  if (A.err === 'denied') return 'The iPad said no to the microphone. Open the <b>Settings</b> app, go to <b>Safari → Microphone</b>, choose <b>Ask</b> or <b>Allow</b>, then come back and tap the button again.';
  if (A.err === 'insecure') return 'The microphone only works when the app is opened from a secure <b>https://</b> link.';
  if (A.err === 'other') return 'Couldn’t reach the microphone. Close other apps that might be using it and try again.';
  return '';
}
function micCard(what) {
  if (A.on) return '';
  return `<div class="card start mic-card">${ICON.mic}<h2>Ready when you are</h2>
    <p class="soft">${what}</p>
    <button class="btn teal" data-act="mic">Start listening</button><p class="err small" style="max-width:520px">${micErr()}</p></div>`;
}

const meterBars = $$('#mic .bars i');
let lastMeter = 0;
function loop() {
  requestAnimationFrame(loop);
  if (!A.on || !A.an) return;
  A.an.getFloatTimeDomainData(A.buf);
  const recent = A.buf.subarray(A.buf.length - 4096);
  const r = E.rms(recent);
  A.level = A.level * 0.75 + r * 0.25;
  const now = performance.now();
  if (now - lastMeter > 60) {
    lastMeter = now;
    const n = Math.round(lvlPos(A.level) * 5);
    meterBars.forEach((el, i) => { el.classList.toggle('lit', i < n); el.style.height = (30 + i * 17) + '%'; });
    const m = $('#meterFill'); if (m) m.style.width = (lvlPos(A.level) * 100) + '%';
  }
  const h = A.handler;
  if (!h) return;
  const active = r > gate() && now > A.muteUntil;
  let pitch = null, stable = null, chroma = null, bass = -1;
  if (active && h.pitch) {
    pitch = E.detectPitch(recent, A.ctx.sampleRate);
    if (pitch && pitch.clarity < 0.8) pitch = null;
  }
  if (pitch) {
    const n = Math.round(pitch.midi);
    if (n === NS.note) NS.count++; else { NS.note = n; NS.count = 1; }
    if (NS.count >= 5) stable = n;
  } else { NS.count = 0; NS.note = -1; }
  if (h.chroma) {
    if (active) {
      A.an.getFloatFrequencyData(A.db);
      const c = E.chromaFromDb(A.db, A.ctx.sampleRate, A.an.fftSize);
      let mx = 0;
      for (let i = 0; i < 12; i++) { A.ema[i] = A.ema[i] * 0.55 + c.chroma[i] * 0.45; if (A.ema[i] > mx) mx = A.ema[i]; }
      chroma = new Float32Array(12);
      for (let i = 0; i < 12; i++) chroma[i] = mx > 0 ? A.ema[i] / mx : 0;
      bass = c.bass;
    } else for (let i = 0; i < 12; i++) A.ema[i] *= 0.8;
  }
  if (h.frame) h.frame({ rms: r, active, pitch, stable, chroma, bass, now });
}
requestAnimationFrame(loop);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (A.ctx && A.ctx.state !== 'running') A.ctx.resume().catch(() => {});
  if (A.stream && A.stream.getAudioTracks().every(t => t.readyState === 'ended')) micLost();
});

/* ---------------- sound: hear-it tones + metronome ---------------- */
const toneCache = new Map();
function toneBuf(midi) {
  if (toneCache.has(midi)) return toneCache.get(midi);
  const ctx = A.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 2.2);
  const b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  const f0 = E.midiToFreq(midi), nH = Math.min(12, Math.floor(6000 / f0));
  for (let h = 1; h <= nH; h++) {
    const fn = h * f0 * Math.sqrt(1 + 0.00008 * h * h), a = 1 / Math.pow(h, 1.3), k = Math.exp(-(1.1 + 0.7 * h) / sr), w = 2 * Math.PI * fn / sr;
    let env = a;
    for (let i = 0; i < n; i++) { d[i] += env * Math.sin(w * i); env *= k; }
  }
  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
  const atk = Math.floor(sr * 0.004);
  for (let i = 0; i < n; i++) d[i] = d[i] / (pk || 1) * 0.5 * (i < atk ? i / atk : 1);
  toneCache.set(midi, b);
  return b;
}
function playMidis(midis, gap) {
  const ctx = ensureCtx();
  gap = gap == null ? 0.035 : gap;
  const t0 = ctx.currentTime + 0.05, g = ctx.createGain();
  g.gain.value = 0.9 / Math.sqrt(midis.length);
  g.connect(ctx.destination);
  midis.forEach((m, i) => { const s = ctx.createBufferSource(); s.buffer = toneBuf(m); s.connect(g); s.start(t0 + i * gap); });
  A.muteUntil = performance.now() + (midis.length * gap) * 1000 + 1900;
}
function clickAt(t, accent) {
  const ctx = A.ctx, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = accent ? 2600 : 1900;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.3 : 0.16, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  o.connect(g); g.connect(ctx.destination);
  o.start(t); o.stop(t + 0.06);
}

/* ---------------- drawings ---------------- */
const ICON = {
  mic: '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><rect x="22" y="6" width="20" height="34" rx="10"/><path d="M12 30c0 11 9 20 20 20s20-9 20-20M32 50v8M22 58h20"/></svg>',
  tuner: '<svg class="ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"><path d="M8 44a24 24 0 0 1 48 0"/><path d="M32 44l10-18"/><circle cx="32" cy="44" r="4" fill="currentColor"/></svg>',
  note: '<svg class="ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"><ellipse cx="22" cy="46" rx="10" ry="8" fill="currentColor" transform="rotate(-20 22 46)"/><path d="M31 43V8c8 4 16 8 18 18"/></svg>',
  chord: '<svg class="ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M12 10h40M12 10v44M24 10v44M36 10v44M48 10v44M12 24h36M12 38h36M12 52h36" opacity=".8"/><circle cx="24" cy="17" r="5" fill="currentColor"/><circle cx="36" cy="31" r="5" fill="currentColor"/><circle cx="48" cy="31" r="5" fill="currentColor"/></svg>',
  song: '<svg class="ico" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"><circle cx="32" cy="32" r="25"/><path d="M26 20l18 12-18 12z" fill="currentColor"/></svg>',
  ear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>'
};

function chordSVG(name, o) {
  o = o || {};
  const ch = D.CHORDS[name], fr = ch.frets, fi = ch.fingers;
  const played = fr.filter(f => f > 0);
  const mx = played.length ? Math.max(...played) : 0, mn = played.length ? Math.min(...played) : 1;
  const base = mx > 4 ? mn : 1, nF = Math.max(4, mx - base + 1);
  const L = 30, T = 46, SX = 24, FY = 34, W = L * 2 + SX * 5, H = T + FY * nF + (o.small ? 10 : 34);
  const X = s => L + (S.lefty ? 5 - s : s) * SX;
  let g = '';
  if (o.cur != null) g += `<rect x="${X(o.cur) - 12}" y="${T - 32}" width="24" height="${FY * nF + 60}" rx="12" fill="var(--sun)" opacity=".4"/>`;
  for (let k = 0; k <= nF; k++) {
    const y = T + k * FY;
    g += `<line x1="${L}" x2="${L + SX * 5}" y1="${y}" y2="${y}" stroke="var(--ink)" stroke-opacity="${k === 0 && base === 1 ? 1 : .35}" stroke-width="${k === 0 && base === 1 ? 6 : 2}" stroke-linecap="round"/>`;
  }
  for (let s = 0; s < 6; s++) g += `<line x1="${X(s)}" x2="${X(s)}" y1="${T}" y2="${T + FY * nF}" stroke="var(--str)" stroke-width="${2.8 - s * 0.32}"/>`;
  if (base > 1) g += `<text x="${L - 9}" y="${T + FY * 0.5 + 5}" text-anchor="end" font-size="13" font-weight="700" fill="var(--soft)">${base}fr</text>`;
  const byFinger = {};
  fr.forEach((f, s) => { if (f > 0 && fi[s]) (byFinger[fi[s] + '@' + f] = byFinger[fi[s] + '@' + f] || []).push(s); });
  Object.entries(byFinger).forEach(([k, ss]) => {
    if (ss.length < 2) return;
    const f = +k.split('@')[1], y = T + (f - base + 0.5) * FY, xs = ss.map(X);
    g += `<rect x="${Math.min(...xs) - 11}" y="${y - 11}" width="${Math.max(...xs) - Math.min(...xs) + 22}" height="22" rx="11" fill="var(--ink)"/>`;
  });
  for (let s = 0; s < 6; s++) {
    const f = fr[s], x = X(s), done = o.done && o.done.has(s);
    if (f < 0) g += `<path d="M${x - 6} ${T - 22}l12 12M${x + 6} ${T - 22}l-12 12" stroke="var(--soft)" stroke-width="2.6" stroke-linecap="round"/>`;
    else if (f === 0) g += `<circle cx="${x}" cy="${T - 16}" r="7" fill="${done ? 'var(--good)' : 'none'}" stroke="${done ? 'var(--good)' : 'var(--ink)'}" stroke-width="2.4"/>`;
    else {
      const y = T + (f - base + 0.5) * FY;
      g += `<circle cx="${x}" cy="${y}" r="12" fill="${done ? 'var(--good)' : 'var(--ink)'}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="800" fill="var(--card)">${fi[s] || ''}</text>`;
    }
    if (!o.small) g += `<text x="${x}" y="${H - 8}" text-anchor="middle" font-size="14" font-weight="${o.cur === s ? 800 : 600}" fill="${done ? 'var(--good)' : o.cur === s ? 'var(--ink)' : 'var(--soft)'}">${STR_SHORT[s]}</text>`;
  }
  return `<svg class="cd${o.small ? ' sm' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)} chord chart">${g}</svg>`;
}

function neckSVG(target, hide) {
  const W = 660, H = 236, NUT = 84, FW = 112;
  const X = x => S.lefty ? W - x : x;
  const rowY = s => 30 + (5 - s) * 34;
  let g = `<rect x="${Math.min(X(NUT), X(NUT + FW * 5))}" y="16" width="${FW * 5}" height="198" rx="6" fill="var(--wood)"/>`;
  [3, 5].forEach(k => { g += `<circle cx="${X(NUT + FW * (k - 0.5))}" cy="115" r="9" fill="var(--line)"/>`; });
  for (let k = 0; k <= 5; k++) g += `<line x1="${X(NUT + FW * k)}" x2="${X(NUT + FW * k)}" y1="16" y2="214" stroke="var(--ink)" stroke-opacity="${k ? .3 : 1}" stroke-width="${k ? 3 : 8}"/>`;
  for (let s = 0; s < 6; s++) {
    g += `<line x1="${X(40)}" x2="${X(W - 8)}" y1="${rowY(s)}" y2="${rowY(s)}" stroke="var(--str)" stroke-width="${3.4 - s * 0.45}"/>`;
    g += `<text x="${X(18)}" y="${rowY(s) + 5}" text-anchor="middle" font-size="15" font-weight="800" fill="var(--soft)">${STR_SHORT[s]}</text>`;
  }
  for (let k = 1; k <= 5; k++) g += `<text x="${X(NUT + FW * (k - 0.5))}" y="232" text-anchor="middle" font-size="13" font-weight="700" fill="var(--soft)">${k}</text>`;
  if (target && !hide) {
    const [s, f] = target, x = X(f === 0 ? 58 : NUT + FW * (f - 0.5)), y = rowY(s);
    g += `<circle cx="${x}" cy="${y}" r="17" fill="var(--sun)" stroke="var(--ink)" stroke-width="3"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-size="16" font-weight="900" fill="#1F1B24">${E.noteName(E.OPEN[s] + f).replace('♯', '#')}</text>`;
  }
  return `<svg class="neck" viewBox="0 0 ${W} ${H}" role="img" aria-label="Guitar neck">${g}</svg>`;
}

function gaugeSVG() {
  let t = '';
  for (let c = -50; c <= 50; c += 5) {
    const a = c / 50 * 60 * Math.PI / 180, r1 = c % 25 === 0 ? 106 : 116, r2 = 128;
    t += `<line x1="${150 + r1 * Math.sin(a)}" y1="${160 - r1 * Math.cos(a)}" x2="${150 + r2 * Math.sin(a)}" y2="${160 - r2 * Math.cos(a)}" stroke="var(--ink)" stroke-opacity="${c % 25 === 0 ? .7 : .3}" stroke-width="${c % 25 === 0 ? 4 : 2.5}" stroke-linecap="round"/>`;
  }
  const ga = 6 * Math.PI / 180, R = 138;
  const arc = `M${150 - R * Math.sin(ga)} ${160 - R * Math.cos(ga)}A${R} ${R} 0 0 1 ${150 + R * Math.sin(ga)} ${160 - R * Math.cos(ga)}`;
  return `<svg class="gauge" viewBox="0 0 300 172" aria-hidden="true">
    <path d="${arc}" stroke="var(--good)" stroke-width="12" stroke-linecap="round" fill="none"/>${t}
    <text x="40" y="168" font-size="15" font-weight="800" fill="var(--soft)">low</text><text x="260" y="168" text-anchor="end" font-size="15" font-weight="800" fill="var(--soft)">high</text>
    <g id="needle" transform="rotate(0 150 160)" opacity=".25"><line x1="150" y1="160" x2="150" y2="40" stroke="var(--pink)" stroke-width="5" stroke-linecap="round"/><circle cx="150" cy="160" r="10" fill="var(--ink)"/></g></svg>`;
}

const GUITAR = `<svg class="guitar" viewBox="0 0 380 160" aria-hidden="true">
  <path d="M168 71h150v18H168z" fill="#C98B4E"/><path d="M316 64h44c10 0 14 6 14 12v8c0 6-4 12-14 12h-44z" fill="#2A2530"/>
  ${[192, 214, 234, 252, 268, 282, 295, 306].map(x => `<line x1="${x}" x2="${x}" y1="71" y2="89" stroke="#EFE3D3" stroke-width="2"/>`).join('')}
  <path d="M22 80C22 42 50 24 82 30c16 3 20 16 32 16s16-22 38-26c14-2 18 12 10 22-8 10-8 18 8 24v28c-16 6-16 14-8 24 8 10 4 24-10 22-22-4-26-26-38-26s-16 13-32 16C50 136 22 118 22 80z" fill="var(--orange)"/>
  <path d="M60 58c20-8 50-4 70 8 10 6 14 16 14 24-8 10-30 22-60 22-26 0-40-14-40-30 0-10 6-20 16-24z" fill="#FFF3E6" opacity=".9"/>
  <rect x="78" y="66" width="12" height="28" rx="5" fill="#2A2530"/><rect x="104" y="66" width="12" height="28" rx="5" fill="#2A2530"/>
  <rect x="50" y="68" width="8" height="24" rx="3" fill="#2A2530"/>
  ${[73, 77, 81, 85, 89].map(y => `<line x1="52" x2="362" y1="${y}" y2="${y}" stroke="#D9D2C7" stroke-width="1"/>`).join('')}
  <circle cx="150" cy="118" r="7" fill="#2A2530"/><circle cx="134" cy="128" r="7" fill="#2A2530"/></svg>`;

/* ---------------- routing ---------------- */
let navCount = 0;
let timers = [];
const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
let cleanups = [];
function cleanup() { A.handler = null; timers.forEach(clearTimeout); timers = []; cleanups.forEach(f => { try { f(); } catch (e) {} }); cleanups = []; }
function go(h) { location.hash = h ? '#' + h : '#'; }
function setTop(title, parent) {
  $('#ttl').textContent = title;
  const b = $('#back');
  b.hidden = parent == null;
  b.onclick = () => { if (navCount > 0) history.back(); else go(parent); };
  const cb = $('#capoBadge');
  cb.hidden = !capo();
  cb.textContent = 'Capo ' + capo();
}
window.addEventListener('hashchange', () => { navCount++; render(); });
function render() {
  cleanup();
  const parts = decodeURIComponent(location.hash.replace(/^#/, '')).split('/');
  const fn = ROUTES[parts[0]] || home;
  fn(parts[1], parts[2]);
  window.scrollTo(0, 0);
}
view.addEventListener('click', e => {
  const t = e.target.closest('[data-go],[data-act]');
  if (!t) return;
  if (t.dataset.go != null) go(t.dataset.go);
  else if (t.dataset.act === 'mic') startMic();
});
$('#mic').addEventListener('click', () => { if (!A.on) startMic(); });

/* ---------------- HOME ---------------- */
function home() {
  setTop("Adanu's Guitar", null);
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const tiles = [
    ['tuner', 'Tuner', 'What note am I playing? Is it in tune?', 'teal', ICON.tuner],
    ['notes', 'Note game', 'Play the note on the screen. Get a streak going.', 'sun', ICON.note],
    ['chords', 'Chords', 'Learn the shapes. The app checks your strum.', 'pink', ICON.chord],
    ['song', 'From the Start', 'Good Kid’s version, one step at a time.', 'orange', ICON.song]
  ];
  const songStars = Object.values(P.song).reduce((a, s) => a + (s.play || 0), 0);
  const chordCount = Object.keys(D.CHORDS).filter(n => chordStars(n) > 0).length;
  view.innerHTML = `
  <style>
  .hero{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:18px;align-items:center;margin:6px 0 22px}
  .hero .guitar{width:100%;height:auto;transform:rotate(-8deg)}
  @media(max-width:600px){.hero{grid-template-columns:1fr}.hero .guitar{max-width:340px}}
  .tiles{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))}
  .tile{position:relative;display:grid;align-content:space-between;gap:26px;min-height:230px;padding:24px;border:0;border-radius:28px;text-align:left;color:#fff;
    box-shadow:0 4px 0 rgba(0,0,0,.18),0 18px 30px -18px rgba(0,0,0,.5);transition:transform .12s}
  .tile:active{transform:translateY(3px)}
  .tile.teal{background:var(--teal)}.tile.sun{background:var(--sun);color:#1F1B24}.tile.pink{background:var(--pink)}.tile.orange{background:var(--orange)}
  .tile .ico{width:62px;height:62px}
  .tile h2{font-size:30px}.tile p{font-weight:600;opacity:.92;max-width:22ch}.tile .tx{padding-right:70px}
  .tile .led{position:absolute;top:24px;right:24px;width:14px;height:14px;border-radius:50%;background:#FF3346;box-shadow:0 0 0 3px rgba(0,0,0,.15),0 0 14px #FF3346}
  .tile .sw{position:absolute;right:24px;bottom:24px;width:56px;height:56px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#c9c9c9 45%,#7d7d7d);box-shadow:inset 0 -4px 0 rgba(0,0,0,.25),0 3px 0 rgba(0,0,0,.2)}
  .foot{margin-top:20px;justify-content:space-between}
  .install{margin-bottom:18px;display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  </style>
  ${isiOS && !standalone && !S.hideInstall ? `<div class="card install"><div><h3>Make it an app</h3><p class="soft small">In Safari, tap the Share button (square with an arrow), then <b>Add to Home Screen</b>. After that, open it from the home screen like any app.</p></div><button class="btn alt" id="hideInstall">Got it</button></div>` : ''}
  <section class="hero"><div><h1>Hi Adanu!</h1><p class="soft" style="font-size:19px;margin-top:10px">Plug in, tune up, and let’s play. The app listens to your guitar and tells you what you’re playing.</p></div>${GUITAR}</section>
  <div class="tiles">${tiles.map(([r, t, d, c, i]) => `<button class="tile ${c}" data-go="${r}"><span class="led"></span>${i}<span class="tx"><h2>${t}</h2><p>${d}</p></span><span class="sw"></span></button>`).join('')}</div>
  <div class="row foot"><span class="soft small">${chordCount} chord${chordCount === 1 ? '' : 's'} learned · ${songStars} song star${songStars === 1 ? '' : 's'}</span>
  <button class="btn alt" data-go="settings">${ICON.gear} Settings &amp; help</button></div>`;
  const hi = $('#hideInstall');
  if (hi) hi.onclick = () => { S.hideInstall = true; save(); hi.closest('.install').remove(); };
}

/* ---------------- TUNER ---------------- */
function tuner() {
  setTop('Tuner', '');
  let lock = -1, cents = 0, lastSeen = 0, lastStable = null, hist = [];
  view.innerHTML = `
  <style>
  .tun{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
  @media(min-width:860px){.tun{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}}
  .gcard{text-align:center;padding:20px 20px 26px}
  .gauge{width:100%;max-width:520px;display:block;margin:0 auto}
  .big{font-size:clamp(84px,14vw,132px);font-weight:900;line-height:1;margin-top:-6px}
  .big sub{font-size:.3em;color:var(--soft);font-weight:800;vertical-align:baseline;margin-left:4px}
  .alt{color:var(--soft);font-weight:700;min-height:1.4em}
  .tmsg{margin:14px auto 0;max-width:460px}
  .strs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
  .sbtn{min-height:84px;border-radius:18px;border:3px solid transparent;background:var(--card2);display:grid;place-items:center;align-content:center;gap:2px;font-weight:900;font-size:26px;box-shadow:var(--shadow)}
  .sbtn small{font-size:12px;font-weight:700;color:var(--soft)}
  .sbtn.near{border-color:var(--teal)}.sbtn.lock{background:var(--ink);color:var(--bg)}.sbtn.lock small{color:inherit;opacity:.7}
  .sbtn.ok{background:var(--good);color:#fff}.sbtn.ok small{color:#fff}
  .hist{display:flex;flex-wrap:wrap;gap:8px;min-height:44px}
  .hist span{padding:8px 14px;border-radius:14px;background:var(--card2);font-weight:800}
  </style>
  ${micCard('Play a single string and the tuner shows which note it hears.')}
  ${capo() ? '<div class="card small" style="margin-bottom:14px"><b>Tuning tip:</b> take the capo off while you tune.</div>' : ''}
  <div class="tun">
    <div class="card gcard">${gaugeSVG()}
      <div class="big" id="tn">–<sub id="to"></sub></div><div class="alt" id="talt"></div>
      <div class="fb tmsg" id="tmsg">Pluck one string</div><div class="note" id="thz">&nbsp;</div></div>
    <div class="stack">
      <div class="card"><h3>Guitar strings</h3><p class="soft small" style="margin-bottom:12px">Tap a string to hear how it should sound and make the tuner focus on it. Tap again to go back to automatic.</p>
        <div class="strs">${E.OPEN.map((m, s) => `<button class="sbtn" data-s="${s}">${STR_SHORT[s]}<small>${['6 · thick', '5', '4', '3', '2', '1 · thin'][s]}</small></button>`).join('')}</div></div>
      <div class="card"><h3>Notes you just played</h3><div class="hist" id="hist" style="margin-top:10px"><span class="soft" style="background:none;font-weight:600">Nothing yet</span></div></div>
    </div>
  </div>`;
  $$('.sbtn').forEach(b => b.onclick = () => {
    const s = +b.dataset.s;
    lock = lock === s ? -1 : s;
    $$('.sbtn').forEach(x => x.classList.toggle('lock', +x.dataset.s === lock));
    if (lock >= 0) playMidis([E.OPEN[s]]);
  });
  const needle = $('#needle'), tn = $('#tn'), to = $('#to'), talt = $('#talt'), tmsg = $('#tmsg'), thz = $('#thz');
  function msg(cls, html) { tmsg.className = 'fb tmsg ' + cls; tmsg.innerHTML = html; }
  A.handler = {
    pitch: true,
    frame(f) {
      if (f.pitch) {
        lastSeen = f.now;
        const m = f.pitch.midi, near = Math.round(m);
        const ref = lock >= 0 ? E.OPEN[lock] : near;
        const c = (m - ref) * 100;
        cents = Math.abs(c - cents) > 40 ? c : cents * 0.6 + c * 0.4;
        const shown = Math.max(-50, Math.min(50, cents));
        needle.setAttribute('transform', `rotate(${shown / 50 * 60} 150 160)`);
        needle.setAttribute('opacity', '1');
        tn.firstChild.nodeValue = E.noteName(near);
        to.textContent = E.octaveOf(near);
        talt.textContent = E.noteName(near) !== E.flatName(near) ? 'also called ' + E.flatName(near) : '';
        thz.textContent = f.pitch.freq.toFixed(1) + ' Hz · ' + (Math.round(c) > 0 ? '+' : '') + Math.round(c) + ' cents';
        const openIdx = lock >= 0 ? lock : E.OPEN.indexOf(near);
        $$('.sbtn').forEach(x => { const s = +x.dataset.s; x.classList.toggle('near', lock < 0 && s === openIdx); x.classList.toggle('ok', s === openIdx && Math.abs(c) <= 5); });
        if (lock >= 0 && Math.abs(m - ref) > 0.5) msg('warn', m < ref ? 'Way too low<small>Tighten the string (turn it up) — or check it’s the ' + STR_LABEL[lock] + ' string</small>' : 'Way too high<small>Loosen the string a bit</small>');
        else if (Math.abs(c) <= 5) msg('good', openIdx >= 0 ? `${STR_SHORT[openIdx]} string is in tune!<small>Nice. Next string.</small>` : 'Spot on!<small>That note is right in the middle.</small>');
        else if (openIdx >= 0) msg('warn', c < 0 ? 'A bit low<small>Tighten the peg a tiny bit</small>' : 'A bit high<small>Loosen the peg a tiny bit</small>');
        else msg('', `That’s ${E.noteName(near)}<small>${c < 0 ? 'a little flat (low)' : 'a little sharp (high)'}</small>`);
      } else if (f.now - lastSeen > 700) {
        needle.setAttribute('opacity', '.25');
        if (f.now - lastSeen < 760) msg('', 'Pluck one string');
      }
      if (f.stable != null && f.stable !== lastStable) {
        lastStable = f.stable;
        hist.unshift(E.noteName(f.stable) + E.octaveOf(f.stable));
        hist = hist.slice(0, 10);
        $('#hist').innerHTML = hist.map(h => `<span>${h}</span>`).join('');
      }
      if (f.stable == null && !f.pitch) lastStable = null;
    }
  };
}

/* ---------------- NOTE GAME ---------------- */
function notes() {
  setTop('Note game', '');
  let lvl = D.NOTE_LEVELS.find(l => l.id === P.notes._lvl) || D.NOTE_LEVELS[0];
  let target = null, state = 'listen', streak = 0, correct = 0, hide = false, judged = null, judgedAt = 0, prevKey = '';
  view.innerHTML = `
  <style>.neck{width:100%;height:auto;display:block}.tgt{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}.tgt b{font-size:clamp(64px,10vw,96px);line-height:1;font-weight:900}
  .stat{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;text-align:center}.stat div{background:var(--card2);border-radius:16px;padding:10px}.stat b{display:block;font-size:30px}</style>
  ${micCard('Play the note shown on the guitar neck. The app tells you if it’s right.')}
  <div class="row" style="margin-bottom:14px" id="lvls">${D.NOTE_LEVELS.map(l => `<button class="chip" data-l="${l.id}" aria-pressed="${l.id === lvl.id}">${l.name} ${starHTML(noteStars(l.id))}</button>`).join('')}</div>
  <div class="two">
    <div class="card stack"><div class="tgt"><span class="soft" style="font-weight:800">Play</span><b id="nt">–</b><span id="nwhere" class="soft" style="font-weight:700"></span></div>
      <div id="neck"></div></div>
    <div class="stack">
      <div class="fb" id="nfb">Listening…</div>
      <div class="stat"><div><b id="sc">0</b><span class="small soft">right</span></div><div><b id="ss">0</b><span class="small soft">streak</span></div><div><b id="sb">${(P.notes[lvl.id] || 0)}</b><span class="small soft">best streak</span></div></div>
      <div class="row"><button class="btn alt" id="hear">${ICON.ear} Hear it</button><button class="btn alt" id="skip">Skip</button><button class="chip" id="hide" aria-pressed="false">Hide the dot (harder)</button></div>
      <p class="soft small">Stars: a streak of 5, 10 and 20 in a row.${capo() ? ' <b>Take the capo off for this game.</b>' : ''}</p>
    </div>
  </div>`;
  const fb = $('#nfb');
  function setFb(cls, html) { fb.className = 'fb ' + cls; fb.innerHTML = html; }
  function tMidi() { return E.OPEN[target[0]] + target[1]; }
  function next() {
    let t, k, n = 0;
    do { t = lvl.positions[Math.floor(Math.random() * lvl.positions.length)]; k = t.join(); } while (k === prevKey && lvl.positions.length > 1 && ++n < 20);
    prevKey = k; target = t; state = 'listen';
    judged = NS.count >= 5 ? NS.note : null; judgedAt = performance.now();
    $('#nt').textContent = E.noteName(tMidi());
    $('#nwhere').textContent = hide ? '' : `${STR_LABEL[target[0]]} string · ${target[1] === 0 ? 'open (no finger)' : 'fret ' + target[1]}`;
    $('#neck').innerHTML = neckSVG(target, hide);
    setFb('', 'Your turn!<small>Pick just one string</small>');
  }
  function judge(m) {
    const tm = tMidi();
    if (E.pcOf(m) === E.pcOf(tm)) {
      state = 'done'; correct++; streak++;
      const best = Math.max(P.notes[lvl.id] || 0, streak);
      P.notes[lvl.id] = best; save();
      $('#sc').textContent = correct; $('#ss').textContent = streak; $('#sb').textContent = best;
      setFb('good', `Yes! That’s ${E.noteName(tm)}<small>${m !== tm ? 'Right note, different octave — still counts!' : ['Nice one.', 'You got it.', 'Great ear and fingers.', 'Keep it going!'][correct % 4]}</small>`);
      $$('#lvls .chip').forEach(c => { if (c.dataset.l === lvl.id) c.innerHTML = `${lvl.name} ${starHTML(noteStars(lvl.id))}`; });
      later(next, 1100);
    } else {
      streak = 0; $('#ss').textContent = 0;
      const d = m - tm;
      const hint = Math.abs(d) <= 5 ? (d > 0 ? 'Go a little lower (towards the headstock).' : 'Go a little higher (towards your body).') : 'Check you’re on the right string.';
      setFb('warn', `That’s ${E.noteName(m)}<small>We want ${E.noteName(tm)}. ${hint}</small>`);
    }
  }
  $('#lvls').onclick = e => {
    const c = e.target.closest('.chip'); if (!c) return;
    lvl = D.NOTE_LEVELS.find(l => l.id === c.dataset.l); P.notes._lvl = lvl.id; save();
    $$('#lvls .chip').forEach(x => x.setAttribute('aria-pressed', x === c));
    streak = 0; $('#ss').textContent = 0; $('#sb').textContent = P.notes[lvl.id] || 0;
    next();
  };
  $('#hear').onclick = () => playMidis([tMidi()]);
  $('#skip').onclick = () => { streak = 0; $('#ss').textContent = 0; next(); };
  $('#hide').onclick = e => { hide = !hide; e.currentTarget.setAttribute('aria-pressed', hide); $('#neck').innerHTML = neckSVG(target, hide); $('#nwhere').textContent = hide ? '' : `${STR_LABEL[target[0]]} string · ${target[1] === 0 ? 'open (no finger)' : 'fret ' + target[1]}`; };
  next();
  A.handler = {
    pitch: true,
    frame(f) {
      if (state !== 'listen') return;
      if (f.stable == null) { judged = null; return; }
      if (f.stable === judged && f.now - judgedAt < 1500) return;
      judged = f.stable; judgedAt = f.now;
      judge(f.stable);
    }
  };
}
function noteStars(id) { const b = P.notes[id] || 0; return b >= 20 ? 3 : b >= 10 ? 2 : b >= 5 ? 1 : 0; }

/* ---------------- CHORDS LIST ---------------- */
function chords() {
  setTop('Chords', '');
  view.innerHTML = `
  <style>.cgrid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));margin:12px 0 28px}
  .ccard{border:0;border-radius:20px;background:var(--card);box-shadow:var(--shadow);padding:12px 10px 14px;display:grid;justify-items:center;gap:2px}
  .ccard .cd{width:100%;max-width:120px;height:auto}.ccard b{font-size:20px}.ccard span.nick{font-size:12px;color:var(--soft);font-weight:600}
  .gh{display:flex;justify-content:space-between;align-items:end;gap:12px;flex-wrap:wrap}</style>
  <div class="card gh" style="margin-bottom:22px;background:var(--pink);color:#fff"><div><h2>1-minute changes</h2><p style="font-weight:600">Switch between two chords as many times as you can in a minute. The best way to get fast.</p></div><button class="btn" style="background:#fff;color:#1F1B24" data-go="changes">Let’s go</button></div>
  ${D.CHORD_GROUPS.map(g => `<div class="gh"><h2>${g.title}</h2><span class="soft">${g.blurb}</span></div>
    <div class="cgrid">${g.chords.map(n => `<button class="ccard" data-go="chord/${n}">${chordSVG(n, { small: true })}<b>${n}</b><span class="nick">${D.CHORDS[n].nick}</span>${starHTML(chordStars(n))}</button>`).join('')}</div>`).join('')}`;
}

/* ---------------- ONE CHORD LESSON ---------------- */
function chordLesson(name) {
  if (!D.CHORDS[name]) return go('chords');
  const ch = D.CHORDS[name];
  setTop(name, 'chords');
  P.chords[name] = P.chords[name] || { strum: 0, strings: false };
  let mode = 'strum', ok = 0, act = 0, hits = 0, cool = 0, done = new Set(), cur = -1, judged = null, wrongs = 0;
  const order = ch.frets.map((f, s) => f < 0 ? -1 : s).filter(s => s >= 0);
  const notesIn = [...new Set(ch.pcs)];
  view.innerHTML = `
  <style>.dg .cd{width:100%;max-width:300px;height:auto;display:block;margin:0 auto}.lights{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
  .lights span{min-width:56px;height:56px;border-radius:28px;display:grid;place-items:center;font-weight:900;font-size:20px;background:var(--card2);border:3px solid var(--line);transition:all .12s}
  .lights span.lit{background:var(--good);border-color:var(--good);color:#fff}</style>
  ${micCard('Strum the chord and the app checks that every note is ringing.')}
  <div class="two">
    <div class="card stack"><div class="dg" id="dg">${chordSVG(name)}</div>
      <div><h2>${name} <span class="soft" style="font-size:18px;font-weight:700">${ch.nick}</span></h2><p>${ch.tip}</p>
      ${capo() ? `<p class="small soft">Capo on fret ${capo()}: count frets from the capo. It will sound a little higher, that’s expected.</p>` : ''}</div>
      <div class="row"><button class="btn alt" id="hear">${ICON.ear} Hear it</button><button class="btn alt" id="hearS">Hear each string</button></div></div>
    <div class="card stack">
      <div class="row" id="modes"><button class="chip" data-m="strum" aria-pressed="true">Strum check</button><button class="chip" data-m="strings" aria-pressed="false">String by string</button><span style="margin-left:auto">${starHTML(chordStars(name))}</span></div>
      <div class="fb" id="cfb">Strum ${name}</div>
      <div id="panel"></div>
      <p class="soft small" id="prog"></p>
    </div>
  </div>`;
  const fb = $('#cfb');
  const setFb = (cls, html) => { fb.className = 'fb ' + cls; fb.innerHTML = html; };
  const prog = () => { const c = P.chords[name]; $('#prog').textContent = `Clean strums: ${c.strum || 0} · String check: ${c.strings ? 'passed' : 'not yet'}. Stars: 1 clean strum, all strings clean, 5 clean strums.`; };
  prog();
  $('#hear').onclick = () => playMidis(chordMidis(name));
  $('#hearS').onclick = () => playMidis(chordMidis(name), 0.45);
  function stringsUI() {
    $('#dg').innerHTML = chordSVG(name, { cur: cur >= 0 ? order[cur] : null, done });
  }
  function setMode(m) {
    mode = m; ok = 0; act = 0; hits = 0;
    $$('#modes .chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.m === m));
    if (m === 'strum') {
      $('#panel').innerHTML = `<p class="soft small" style="text-align:center">Notes in this chord light up when the app hears them:</p>
        <div class="lights" id="lights">${notesIn.map(pc => `<span data-pc="${(pc + capo()) % 12}">${pcName(pc)}</span>`).join('')}</div>
        <p class="soft small" style="text-align:center;margin-top:10px" id="like">&nbsp;</p>`;
      $('#dg').innerHTML = chordSVG(name);
      setFb('', `Strum ${name}<small>All the strings without an X</small>`);
    } else {
      done = new Set(); cur = 0; judged = null; wrongs = 0;
      $('#panel').innerHTML = `<p class="soft small" style="text-align:center">Hold the chord shape and pick one string at a time, from thick to thin. Each string should ring clearly.</p>`;
      stringsUI(); askString();
    }
  }
  function askString() { const s = order[cur]; setFb('', `Pick the ${STR_LABEL[s]} string<small>${ch.frets[s] === 0 ? 'It should ring open — no finger touching it' : 'Finger ' + ch.fingers[s] + ', fret ' + ch.frets[s]}</small>`); }
  $('#modes').onclick = e => { const c = e.target.closest('.chip'); if (c) setMode(c.dataset.m); };
  setMode('strum');
  A.handler = {
    pitch: true, chroma: true,
    frame(f) {
      if (mode === 'strum') {
        const tgt = shapePcs(name);
        if (f.chroma) $$('#lights span').forEach(sp => sp.classList.toggle('lit', f.chroma[+sp.dataset.pc] >= 0.3));
        else $$('#lights span').forEach(sp => sp.classList.remove('lit'));
        if (!f.active || !f.chroma) { ok = Math.max(0, ok - 1); if (!f.active && f.now > cool) { act = 0; hits = 0; } return; }
        const m = E.matchChord(f.chroma, f.bass, tgt);
        const shape = pcName(m.best.root - capo()) + m.best.suf;
        $('#like').textContent = 'Sounds like: ' + shape;
        if (f.now < cool) return;
        act++;
        if (m.ok) { ok++; hits++; } else ok = Math.max(0, ok - 2);
        if (ok >= 12) {
          ok = 0; act = 0; hits = 0; cool = f.now + 1800;
          P.chords[name].strum = (P.chords[name].strum || 0) + 1; save(); prog();
          setFb('good', `Yes! That’s ${name}!<small>${P.chords[name].strum === 1 ? 'First clean strum — star earned!' : 'Strum it again, or try String by string.'}</small>`);
          later(() => { if (mode === 'strum') setFb('', `Strum ${name} again`); }, 1800);
        } else if (act > 50 && hits / act < 0.2) {
          const missing = order.filter(s => f.chroma[(E.OPEN[s] + ch.frets[s] + capo()) % 12] < 0.2);
          setFb('warn', missing.length === 1
            ? `Almost!<small>The ${STR_LABEL[missing[0]]} string isn’t ringing. Press a bit harder, or make sure nothing touches it.</small>`
            : `Not quite ${name}<small>Check the picture — is every finger on the right string?</small>`);
          act = 0; hits = 0;
        }
      } else {
        if (cur < 0 || cur >= order.length) return;
        if (f.stable == null) { judged = null; return; }
        if (f.stable === judged) return;
        judged = f.stable;
        const s = order[cur], want = E.OPEN[s] + ch.frets[s] + capo();
        if (E.pcOf(f.stable) === E.pcOf(want)) {
          done.add(s); cur++; wrongs = 0;
          if (cur >= order.length) {
            cur = -1; stringsUI();
            P.chords[name].strings = true; save(); prog();
            setFb('good', 'Every string rings!<small>That’s a clean chord. Star earned.</small>');
          } else { stringsUI(); askString(); }
        } else {
          wrongs++;
          setFb('warn', `That’s ${E.noteName(f.stable)}<small>We want ${E.noteName(want)} from the ${STR_LABEL[s]} string. ${ch.frets[s] === 0 ? 'Make sure no finger is touching it.' : 'Press firmly, just behind the fret wire.'}</small>`);
        }
      }
    }
  };
}

/* ---------------- 1-MINUTE CHANGES ---------------- */
const PAIRS = [['Fmaj7', 'D6sus2'], ['D6sus2', 'Cmaj7'], ['Em', 'A7'], ['Dm7', 'G'], ['G', 'Cadd9'], ['A7sus4', 'A7'], ['Cmaj7', 'Fmaj7'], ['C', 'G'], ['Am', 'E'], ['E5', 'A5']];
function changes(a, b) {
  let pair = (a && b && D.CHORDS[a] && D.CHORDS[b]) ? [a, b] : (PAIRS.find(p => P.changes._last === p.join('-')) || PAIRS[0]);
  setTop('1-minute changes', 'chords');
  let state = 'idle', count = 0, t = 0, ok = 0, endAt = 0, raf = 0;
  const key = () => pair.join('-');
  view.innerHTML = `
  <style>.pairs{display:flex;gap:8px;flex-wrap:wrap}.duo{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .duo .card{text-align:center;border:4px solid transparent;transition:border-color .1s,transform .1s}.duo .card.on{border-color:var(--pink);transform:scale(1.02)}
  .duo .cd{width:100%;max-width:200px;height:auto}.cnt{font-size:clamp(72px,12vw,120px);font-weight:900;line-height:1;text-align:center}
  .tbar{height:14px;border-radius:7px;background:var(--card2);overflow:hidden}.tbar i{display:block;height:100%;width:100%;background:var(--pink);transform-origin:left}</style>
  ${micCard('Switch between the two chords. Every clean change counts as one.')}
  <div class="pairs" id="pairs">${PAIRS.map(p => `<button class="chip" data-p="${p.join('-')}" aria-pressed="${p.join('-') === key()}">${p[0]} ↔ ${p[1]}</button>`).join('')}</div>
  <div class="two" style="margin-top:16px">
    <div class="duo" id="duo"></div>
    <div class="card stack"><div class="cnt" id="cnt">0</div><p class="soft" style="text-align:center;margin-top:-6px">changes</p>
      <div class="tbar"><i id="tb"></i></div>
      <div class="fb" id="xfb">Press start, then switch back and forth</div>
      <div class="row"><button class="btn pink" id="go">Start (60 seconds)</button><span class="soft" id="best"></span></div></div>
  </div>`;
  function drawDuo() {
    $('#duo').innerHTML = pair.map((n, i) => `<div class="card ${state === 'run' && t === i ? 'on' : ''}">${chordSVG(n)}<h3>${n}</h3></div>`).join('');
    $('#best').textContent = 'Best: ' + (P.changes[key()] || 0);
  }
  drawDuo();
  const fb = $('#xfb'), setFb = (c, h) => { fb.className = 'fb ' + c; fb.innerHTML = h; };
  $('#pairs').onclick = e => {
    const c = e.target.closest('.chip'); if (!c || state === 'run') return;
    pair = c.dataset.p.split('-'); P.changes._last = key(); save();
    $$('#pairs .chip').forEach(x => x.setAttribute('aria-pressed', x === c));
    drawDuo();
  };
  function tick() {
    const left = Math.max(0, endAt - performance.now());
    $('#tb').style.transform = `scaleX(${left / 60000})`;
    if (left <= 0) return finish();
    raf = requestAnimationFrame(tick);
  }
  function finish() {
    state = 'idle';
    const best = Math.max(P.changes[key()] || 0, count);
    const isBest = count > (P.changes[key()] || 0) && count > 0;
    P.changes[key()] = best; save();
    setFb('good', `${count} changes!<small>${isBest ? 'New personal best!' : 'Best so far: ' + best + '. Try again tomorrow — it goes up fast.'}</small>`);
    $('#go').textContent = 'Go again'; drawDuo();
  }
  $('#go').onclick = () => {
    if (state !== 'idle') return;
    if (!A.on) { startMic(); }
    state = 'count'; count = 0; t = 0; ok = 0; $('#cnt').textContent = 0;
    let n = 3;
    const cd = () => {
      if (n > 0) { setFb('', `${n}…<small>Get your fingers ready for ${pair[0]}</small>`); n--; later(cd, 800); return; }
      state = 'run'; endAt = performance.now() + 60000; drawDuo();
      setFb('', `Strum ${pair[0]}`); tick();
    };
    cd();
  };
  cleanups.push(() => cancelAnimationFrame(raf));
  A.handler = {
    chroma: true,
    frame(f) {
      if (state !== 'run' || !f.chroma) { ok = Math.max(0, ok - 1); return; }
      const m = E.matchChord(f.chroma, f.bass, shapePcs(pair[t]));
      if (m.ok) ok++; else ok = Math.max(0, ok - 2);
      if (ok >= 9) {
        ok = 0; count++; t ^= 1;
        $('#cnt').textContent = count; drawDuo();
        setFb('good', `Now ${pair[t]}!`);
      }
    }
  };
}

/* ---------------- SONG ---------------- */
function parts() {
  const sec = id => D.SONG.sections.find(s => s.id === id);
  const all = [];
  D.SONG.sections.forEach(s => s.bars.forEach((b, i) => all.push({ chords: b, label: i === 0 ? s.name : '' })));
  const mk = (id, name, s) => ({ id, name, bars: s.bars.map((b, i) => ({ chords: b, label: i === 0 ? name : '' })) });
  return [mk('intro', 'Intro', sec('intro')), mk('verse', 'Verse', sec('verse1')), mk('chorus', 'Chorus', sec('chorus1')),
    mk('interlude', 'Interlude', sec('interlude')), mk('outro', 'Outro', sec('outro')), { id: 'whole', name: 'Whole song', bars: all }];
}
const songChords = () => [...new Set(D.SONG.sections.flatMap(s => s.bars.flat()))];
const collapse = arr => arr.filter((c, i) => i === 0 || c !== arr[i - 1]);

function song() {
  setTop('From the Start', '');
  const ps = parts();
  view.innerHTML = `
  <style>.shero{background:var(--orange);color:#fff;display:grid;gap:12px}.shero a{color:#fff;font-weight:800}
  .steps{display:grid;gap:16px;margin-top:18px}.stepn{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--ink);color:var(--bg);font-weight:900;margin-right:10px}
  .prow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 16px;align-items:center;padding:14px 0;border-top:1px solid var(--line)}
  .prow .seq{font-size:14px;color:var(--soft);font-weight:600}.prow .row{justify-content:flex-end}
  @media(max-width:600px){.prow{grid-template-columns:1fr}.prow .row{justify-content:flex-start}}
  .capochips .chip{background:rgba(255,255,255,.2);border-color:rgba(255,255,255,.5);color:#fff}.capochips .chip[aria-pressed=true]{background:#fff;color:#1F1B24;border-color:#fff}</style>
  <div class="card shero"><div><h1>From the Start</h1><p style="font-weight:700;font-size:19px">Good Kid’s cover of Laufey</p></div>
    <p style="font-weight:600">Good Kid play it with a <b>capo on fret 1</b>, using easy open chord shapes. With the capo on, everything you play sounds just like the record.</p>
    <div class="row capochips"><button class="chip" data-capo="1" aria-pressed="${capo() === 1}">I’ve got a capo on fret 1</button><button class="chip" data-capo="0" aria-pressed="${capo() === 0}">No capo for now</button></div>
    <p class="small" style="font-weight:600">Record speed is about ${D.SONG.recordBpm} beats per minute. Start slow. <a href="${D.SONG.listen}" target="_blank" rel="noopener">Listen to Good Kid’s version ↗</a></p></div>
  <div class="steps">
    <div class="card"><h2><span class="stepn">1</span>Learn the chords</h2><p class="soft" style="margin:6px 0 12px">Ten shapes, and most are easy. Get a star on each.</p>
      <div class="row">${songChords().map(n => `<button class="chip" data-go="chord/${n}">${n} ${starHTML(chordStars(n))}</button>`).join('')}</div></div>
    <div class="card"><h2><span class="stepn">2</span>Practise the changes</h2><p class="soft" style="margin:6px 0 12px">These pairs come up again and again. Aim for 30 changes in a minute.</p>
      <div class="row">${PAIRS.slice(0, 6).map(p => `<button class="chip" data-go="changes/${p[0]}/${p[1]}">${p[0]} ↔ ${p[1]} <span class="soft">· best ${P.changes[p.join('-')] || 0}</span></button>`).join('')}</div></div>
    <div class="card"><h2><span class="stepn">3</span>Learn each part</h2><p class="soft" style="margin:6px 0 4px">“Step by step” waits for you. “Play along” keeps time with a click — start slow, then speed up.</p>
      ${ps.map(p => { const pr = P.song[p.id] || {}; const seq = collapse(p.bars.flatMap(b => b.chords));
        return `<div class="prow"><div><h3>${p.name} ${pr.step ? '<span class="small" style="color:var(--good)">✓ learned</span>' : ''} ${starHTML(pr.play || 0)}</h3>
        <div class="seq">${p.id === 'whole' ? p.bars.length + ' bars · about ' + Math.round(p.bars.length * 4 / D.SONG.recordBpm * 60 / 60 * 10) / 10 + ' min at record speed' : seq.slice(0, 9).join(' · ') + (seq.length > 9 ? ' …' : '')}</div></div>
        <div class="row"><button class="btn alt" data-go="step/${p.id}">Step by step</button><button class="btn orange" data-go="play/${p.id}">Play along</button></div></div>`; }).join('')}</div>
    <p class="soft small">Chords follow a fan chord chart of Good Kid’s cover (capo 1). Bar lengths are simplified for practice — listen to the record and feel free to linger on a chord. Words and melody aren’t included; sing along from the recording.</p>
  </div>`;
  $$('[data-capo]').forEach(c => c.onclick = () => { S.capo = +c.dataset.capo; save(); song(); });
}

/* ---------------- STEP BY STEP ---------------- */
function stepScreen(id) {
  const p = parts().find(x => x.id === id);
  if (!p) return go('song');
  setTop(p.name + ' · step by step', 'song');
  const seq = collapse(p.bars.flatMap(b => b.chords));
  let i = 0, ok = 0, busy = false;
  view.innerHTML = `
  <style>.sbar{height:12px;border-radius:6px;background:var(--card2);overflow:hidden;margin-bottom:16px}.sbar i{display:block;height:100%;background:var(--orange);transition:width .3s}
  .cur .cd{width:100%;max-width:320px;height:auto;display:block;margin:0 auto}.nxt .cd{width:100%;max-width:150px;height:auto}.cname{font-size:clamp(44px,7vw,64px);font-weight:900;text-align:center;line-height:1}</style>
  ${micCard('Strum each chord. When it sounds right, the next one comes up.')}
  <div class="sbar"><i id="sbar" style="width:0"></i></div>
  <div class="two">
    <div class="card cur"><div class="cname" id="cn"></div><div id="cdg"></div></div>
    <div class="stack"><div class="fb" id="sfb">Strum it!</div>
      <div class="card nxt row" style="justify-content:space-between"><div><p class="soft small" style="font-weight:700">Up next</p><h2 id="nn"></h2><p class="soft small" id="pos"></p></div><div id="ndg"></div></div>
      <div class="row"><button class="btn alt" id="hear">${ICON.ear} Hear it</button><button class="btn alt" id="prev">Back one</button><button class="btn alt" id="skip">Skip</button></div>
      ${capo() !== D.SONG.capo ? `<p class="small soft">Tip: Good Kid use a capo on fret 1. You can change that on the song page.</p>` : ''}</div>
  </div>`;
  const fb = $('#sfb'), setFb = (c, h) => { fb.className = 'fb ' + c; fb.innerHTML = h; };
  function show() {
    if (i >= seq.length) {
      P.song[id] = Object.assign({}, P.song[id], { step: true }); save();
      $('#sbar').style.width = '100%';
      setFb('good', `You played the whole ${p.name}!<small>Try “Play along” next.</small>`);
      $('#cn').textContent = '✓'; $('#cdg').innerHTML = `<div class="row" style="justify-content:center;margin-top:16px"><button class="btn orange" data-go="play/${id}">Play along</button><button class="btn alt" id="again">Again</button></div>`;
      $('#again').onclick = () => { i = 0; show(); };
      $('#nn').textContent = '–'; $('#ndg').innerHTML = ''; $('#pos').textContent = '';
      return;
    }
    $('#sbar').style.width = (i / seq.length * 100) + '%';
    $('#cn').textContent = seq[i];
    $('#cdg').innerHTML = chordSVG(seq[i]);
    const n = seq[i + 1];
    $('#nn').textContent = n || 'The end';
    $('#ndg').innerHTML = n ? chordSVG(n, { small: true }) : '';
    $('#pos').textContent = `Chord ${i + 1} of ${seq.length}`;
    setFb('', `Strum ${seq[i]}<small>${D.CHORDS[seq[i]].tip}</small>`);
    ok = 0; busy = false;
  }
  $('#hear').onclick = () => { if (seq[i]) playMidis(chordMidis(seq[i])); };
  $('#prev').onclick = () => { i = Math.max(0, i - 1); show(); };
  $('#skip').onclick = () => { i = Math.min(seq.length, i + 1); show(); };
  show();
  A.handler = {
    chroma: true,
    frame(f) {
      if (busy || i >= seq.length || !f.chroma) { ok = Math.max(0, ok - 1); return; }
      const m = E.matchChord(f.chroma, f.bass, shapePcs(seq[i]));
      if (m.ok) ok++; else ok = Math.max(0, ok - 2);
      if (ok >= 12) {
        busy = true;
        setFb('good', ['Yes!', 'Nice!', 'Got it!', 'Sweet!'][i % 4] + `<small>${seq[i + 1] ? 'Now ' + seq[i + 1] : 'Last one!'}</small>`);
        later(() => { i++; show(); }, 650);
      }
    }
  };
}

/* ---------------- PLAY ALONG ---------------- */
function playScreen(id) {
  const p = parts().find(x => x.id === id);
  if (!p) return go('song');
  setTop(p.name + ' · play along', 'song');
  const bars = p.bars;
  let run = null, sched = 0, raf = 0;
  view.innerHTML = `
  <style>.ctrl{display:grid;gap:14px}.tempo{display:flex;align-items:center;gap:14px}.tempo input{flex:1;accent-color:var(--orange);height:44px}
  .tempo b{font-size:28px;min-width:3ch;text-align:right}
  .stage{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}@media(min-width:860px){.stage{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)}}
  .pcur .cd{width:100%;max-width:300px;height:auto;display:block;margin:0 auto}.pnext .cd{width:100%;max-width:130px;height:auto}
  .beats{display:flex;gap:10px;justify-content:center}.beats i{width:26px;height:26px;border-radius:50%;background:var(--card2);border:3px solid var(--line)}.beats i.on{background:var(--orange);border-color:var(--orange)}
  .slots{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;margin-top:6px}.slots span{height:46px;border-radius:12px;background:var(--card2);display:grid;place-items:center;font-weight:900;font-size:20px;color:var(--soft)}
  .slots span.hit{color:var(--ink)}.slots span.on{background:var(--ink);color:var(--bg)}
  .strip{display:flex;gap:6px;overflow-x:auto;padding:4px 2px 10px;scroll-snap-type:x proximity}
  .strip div{flex:none;min-width:86px;padding:10px 8px;border-radius:14px;background:var(--card2);text-align:center;font-weight:800;font-size:15px;border:3px solid transparent;scroll-snap-align:center}
  .strip div small{display:block;font-size:11px;color:var(--soft);font-weight:700;min-height:14px}
  .strip div.now{border-color:var(--ink)}.strip div.good{background:var(--good);color:#fff}.strip div.miss{background:var(--warn);color:#fff}.strip div.good small,.strip div.miss small{color:#fff}
  .bigc{font-size:clamp(48px,8vw,72px);font-weight:900;text-align:center;line-height:1}.cin{font-size:clamp(80px,14vw,140px);font-weight:900;text-align:center;line-height:1;color:var(--orange)}</style>
  ${micCard('The click keeps time. The app checks each bar and colours it green when your chord matches.')}
  <div class="card ctrl" style="margin-bottom:16px">
    <div class="tempo"><span style="font-weight:800">Speed</span><input type="range" id="bpm" min="40" max="100" step="2" value="${S.bpm}" aria-label="Speed in beats per minute"><b id="bpmv">${S.bpm}</b><span class="soft small">BPM<br>record ≈ ${D.SONG.recordBpm}</span></div>
    <div class="row" id="strums">${D.STRUMS.map(s => `<button class="chip" data-s="${s.id}" aria-pressed="${s.id === S.strum}">${s.name}</button>`).join('')}<button class="chip" id="clk" aria-pressed="${S.click}">Click sound</button></div>
    <div class="row"><button class="btn orange" id="go">Start</button><span class="soft small" id="snote"></span></div>
  </div>
  <div class="stage">
    <div class="card pcur stack"><div class="beats" id="beats"><i></i><i></i><i></i><i></i></div><div class="slots" id="slots"></div>
      <div id="pc"><div class="bigc">${bars[0].chords[0]}</div>${chordSVG(bars[0].chords[0])}</div></div>
    <div class="stack"><div class="fb" id="pfb">Press start. You get 4 clicks to get ready.</div>
      <div class="card pnext row" style="justify-content:space-between"><div><p class="soft small" style="font-weight:700">Next chord</p><h2 id="pn">–</h2></div><div id="pnd"></div></div></div>
  </div>
  <div class="card" style="margin-top:16px"><h3 style="margin-bottom:8px">Bars</h3><div class="strip" id="strip">${bars.map((b, i) => `<div data-i="${i}"><small>${b.label}</small>${b.chords.join(' · ')}</div>`).join('')}</div></div>`;
  const fb = $('#pfb'), setFb = (c, h) => { fb.className = 'fb ' + c; fb.innerHTML = h; };
  const strum = () => D.STRUMS.find(s => s.id === S.strum) || D.STRUMS[0];
  function drawSlots(on) { $('#slots').innerHTML = strum().pattern.map((x, i) => `<span class="${x ? 'hit' : ''} ${i === on ? 'on' : ''}">${x === 'D' ? '↓' : x === 'U' ? '↑' : '·'}</span>`).join(''); }
  drawSlots(-1);
  $('#snote').textContent = strum().note;
  $('#bpm').oninput = e => { S.bpm = +e.target.value; $('#bpmv').textContent = S.bpm; save(); };
  $('#strums').onclick = e => {
    const c = e.target.closest('.chip'); if (!c) return;
    if (c.id === 'clk') { S.click = !S.click; c.setAttribute('aria-pressed', S.click); save(); return; }
    S.strum = c.dataset.s; save();
    $$('#strums .chip[data-s]').forEach(x => x.setAttribute('aria-pressed', x === c));
    $('#snote').textContent = strum().note; drawSlots(-1);
  };
  const chordAt = (bi, beat) => { const c = bars[bi].chords; return c.length > 1 ? c[beat < 2 ? 0 : 1] : c[0]; };
  function stop(msgDone) {
    clearInterval(sched); cancelAnimationFrame(raf);
    if (run && msgDone) {
      const scored = run.res.filter(r => r && r !== 'quiet').length, good = run.res.filter(r => r === 'good').length;
      const pct = scored ? good / bars.length : 0;
      const stars = pct >= 0.85 ? 3 : pct >= 0.6 ? 2 : pct >= 0.3 ? 1 : 0;
      const prev = (P.song[id] || {}).play || 0;
      P.song[id] = Object.assign({}, P.song[id], { play: Math.max(prev, stars) }); save();
      setFb(stars ? 'good' : '', A.on ? `${good} of ${bars.length} bars matched ${starHTML(stars)}<small>${stars === 3 ? 'Amazing! Try it a bit faster.' : stars ? 'Nice! Go again and beat it.' : 'Keep going — try a slower speed.'}</small>`
        : `Finished!<small>Turn on listening (top right) to get bars checked.</small>`);
    }
    run = null; $('#go').textContent = 'Start';
  }
  cleanups.push(() => stop(false));
  $('#go').onclick = () => {
    if (run) { stop(false); setFb('', 'Stopped. Press start when you’re ready.'); return; }
    const ctx = ensureCtx();
    if (!A.on) startMic();
    const spb = 60 / S.bpm;
    run = { t0: ctx.currentTime + 0.25, spb, next: 0, res: new Array(bars.length).fill(null), stat: bars.map(() => ({ act: 0, hit: 0 })), lastBar: -1, total: 4 + bars.length * 4 };
    $$('#strip div').forEach(d => d.className = '');
    $('#go').textContent = 'Stop';
    sched = setInterval(() => {
      if (!run) return;
      while (run.next < run.total && run.t0 + run.next * spb < ctx.currentTime + 0.15) {
        if (S.click) clickAt(run.t0 + run.next * spb, run.next % 4 === 0);
        run.next++;
      }
    }, 25);
    const draw = () => {
      if (!run) return;
      raf = requestAnimationFrame(draw);
      const t = (ctx.currentTime - run.t0) / spb;
      if (t < 0) return;
      const beat = Math.floor(t);
      if (beat < 4) {
        $('#pc').innerHTML = `<div class="cin">${beat + 1}</div><p class="soft" style="text-align:center">Get ready for <b>${bars[0].chords[0]}</b></p>${chordSVG(bars[0].chords[0])}`;
        $$('#beats i').forEach((el, k) => el.classList.toggle('on', k === beat));
        setFb('', 'Get ready…'); run.shown = null;
        return;
      }
      const bi = Math.floor((beat - 4) / 4), bb = (beat - 4) % 4;
      if (bi >= bars.length) { finalize(bars.length - 1); stop(true); return; }
      if (bi !== run.lastBar) {
        if (run.lastBar >= 0) finalize(run.lastBar);
        run.lastBar = bi;
        const el = $(`#strip div[data-i="${bi}"]`);
        $$('#strip div.now').forEach(d => d.classList.remove('now'));
        if (el) { el.classList.add('now'); const st = $('#strip'); st.scrollTo({ left: el.offsetLeft - st.offsetLeft - st.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' }); }
      }
      const c = chordAt(bi, bb);
      if (run.shown !== c) {
        run.shown = c;
        $('#pc').innerHTML = `<div class="bigc">${c}</div>${chordSVG(c)}`;
        let nb = bi, nbeat = bb, n = null;
        for (let k = 0; k < 16 && !n; k++) { nbeat++; if (nbeat > 3) { nbeat = 0; nb++; } if (nb >= bars.length) break; const cc = chordAt(nb, nbeat); if (cc !== c) n = cc; }
        $('#pn').textContent = n || 'The end';
        $('#pnd').innerHTML = n ? chordSVG(n, { small: true }) : '';
        setFb('', `Play ${c}`);
      }
      $$('#beats i').forEach((el, k) => el.classList.toggle('on', k === bb));
      drawSlots(bb * 2 + (t - beat >= 0.5 ? 1 : 0));
    };
    draw();
  };
  function finalize(bi) {
    if (!run || run.res[bi]) return;
    const st = run.stat[bi];
    const r = st.act < 4 ? 'quiet' : st.hit / st.act >= 0.35 ? 'good' : 'miss';
    run.res[bi] = r;
    const el = $(`#strip div[data-i="${bi}"]`);
    if (el && r !== 'quiet') el.classList.add(r);
  }
  A.handler = {
    chroma: true,
    frame(f) {
      if (!run || !f.chroma || !A.ctx) return;
      const t = (A.ctx.currentTime - run.t0) / run.spb - 4;
      if (t < 0) return;
      const bi = Math.floor(t / 4);
      if (bi >= bars.length) return;
      const inBar = t - bi * 4, c = bars[bi].chords;
      const sinceChange = c.length > 1 && inBar >= 2 ? inBar - 2 : inBar;
      if (sinceChange < 0.4) return;
      const st = run.stat[bi];
      st.act++;
      if (E.matchChord(f.chroma, f.bass, shapePcs(chordAt(bi, Math.floor(inBar)))).ok) st.hit++;
    }
  };
}

/* ---------------- SETTINGS + HELP ---------------- */
function settings() {
  setTop('Settings & help', '');
  let armed = false;
  view.innerHTML = `
  <style>.meter{position:relative;height:22px;border-radius:11px;background:var(--card2);overflow:hidden}.meter i{position:absolute;inset:0 auto 0 0;background:var(--teal);width:0}
  .meter b{position:absolute;top:-4px;bottom:-4px;width:4px;background:var(--ink);border-radius:2px}.set{display:grid;gap:18px}
  .set input[type=range]{width:100%;accent-color:var(--teal);height:44px}ul.tips{margin:8px 0 0;padding-left:20px}ul.tips li{margin:6px 0}</style>
  <div class="two">
    <div class="set">
      <div class="card"><h3>Capo</h3><p class="soft small">Where is the capo? The chord checks and the song use this. The tuner and note game always want the capo off.</p>
        <div class="row" id="capo" style="margin-top:10px">${[0, 1, 2, 3].map(c => `<button class="chip" data-c="${c}" aria-pressed="${capo() === c}">${c ? 'Fret ' + c : 'No capo'}</button>`).join('')}</div></div>
      <div class="card"><h3>Microphone sensitivity</h3><p class="soft small">When you’re not playing, the blue bar should stay left of the black line. When you play, it should jump past it.</p>
        ${A.on ? '' : '<button class="btn teal" data-act="mic" style="margin:10px 0">Start listening to test</button>'}
        <div class="meter" style="margin-top:12px"><i id="meterFill"></i><b id="gateMark"></b></div>
        <input type="range" id="sens" min="0" max="1" step="0.05" value="${S.sens}" aria-label="Sensitivity">
        <div class="row" style="justify-content:space-between"><span class="small soft">Less sensitive (noisy room)</span><span class="small soft">More sensitive (quiet guitar)</span></div></div>
      <div class="card"><h3>Left-handed</h3><p class="soft small">Flip the chord charts and guitar neck pictures.</p>
        <button class="chip" id="lefty" aria-pressed="${!!S.lefty}" style="margin-top:10px">Left-handed pictures</button></div>
      <div class="card"><h3>Start over</h3><p class="soft small">Erase all stars and best scores on this iPad.</p><button class="btn alt" id="reset" style="margin-top:10px">Reset progress</button></div>
    </div>
    <div class="set">
      <div class="card"><h3>Getting the app to hear an electric guitar</h3><ul class="tips">
        <li><b>With an amp:</b> put the iPad about an arm’s length from the amp speaker. A clean sound works best — turn distortion and effects off while the app is checking you.</li>
        <li><b>No amp?</b> Play unplugged with the iPad right next to the guitar, and slide sensitivity up.</li>
        <li><b>Guitar-to-iPad cable or adapter</b> (like an iRig): plug it in before opening the app, and it listens through that.</li>
        <li>Tune first, every time. An out-of-tune string makes chords sound wrong even when your fingers are right.</li>
        <li>If the app stops reacting after the iPad was asleep, tap <b>Tap to listen</b> at the top again.</li></ul></div>
      <div class="card"><h3>How the checking works</h3><p class="soft small">The app listens through the microphone and works out the notes right here on the iPad. Nothing is recorded or sent anywhere. Single notes are checked exactly; chords are checked by which notes are ringing, so a chord with one string muted might still pass. Use “String by string” to make every string clean.</p></div>
      <div class="card"><h3>About the song</h3><p class="soft small">“From the Start” is by Laufey; this lesson follows Good Kid’s cover. The chord order comes from a fan chord chart of that cover (capo on fret 1). Lyrics and melody aren’t included — sing or play along with the recording.</p></div>
    </div>
  </div>`;
  const placeGate = () => { $('#gateMark').style.left = (lvlPos(gate()) * 100) + '%'; };
  placeGate();
  $('#sens').oninput = e => { S.sens = +e.target.value; save(); placeGate(); };
  $('#capo').onclick = e => { const c = e.target.closest('.chip'); if (!c) return; S.capo = +c.dataset.c; save(); $$('#capo .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); setTop('Settings & help', ''); };
  $('#lefty').onclick = e => { S.lefty = !S.lefty; save(); e.currentTarget.setAttribute('aria-pressed', S.lefty); };
  $('#reset').onclick = e => {
    if (!armed) { armed = true; e.currentTarget.textContent = 'Tap again to erase everything'; e.currentTarget.className = 'btn pink'; return; }
    ['chords', 'notes', 'song', 'changes'].forEach(k => { P[k] = {}; }); save();
    e.currentTarget.textContent = 'Progress erased'; e.currentTarget.className = 'btn alt';
  };
  A.handler = { frame() {} };
}

const ROUTES = { '': home, tuner, notes, chords, chord: chordLesson, changes, song, step: stepScreen, play: playScreen, settings };
micUI();
render();
})();
