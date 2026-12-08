/* Guitar listening engine: single-note pitch (YIN) + chord matching (chroma).
   Works in the browser (window.GEngine) and in Node (module.exports). */
(function (root) {
  'use strict';
  const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  const OPEN = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4 (low to high)
  const STRING_NAMES = ['Low E', 'A', 'D', 'G', 'B', 'High E'];

  const freqToMidi = f => 69 + 12 * Math.log2(f / 440);
  const midiToFreq = m => 440 * Math.pow(2, (m - 69) / 12);
  const pcOf = m => ((Math.round(m) % 12) + 12) % 12;
  const noteName = m => SHARP[pcOf(m)];
  const flatName = m => FLAT[pcOf(m)];
  const octaveOf = m => Math.floor(Math.round(m) / 12) - 1;

  function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  /* YIN pitch detector. buf: Float32Array of recent samples. */
  function detectPitch(buf, sr, o) {
    o = o || {};
    const minF = o.minF || 70, maxF = o.maxF || 1400, th = o.threshold || 0.12;
    let x = buf, rate = sr;
    if (sr >= 44100) { // halve the rate: plenty for guitar fundamentals, 4x less work
      const n = buf.length >> 1;
      x = new Float32Array(n);
      for (let i = 0; i < n; i++) x[i] = (buf[2 * i] + buf[2 * i + 1]) * 0.5;
      rate = sr / 2;
    }
    const minTau = Math.max(2, Math.floor(rate / maxF));
    const maxTau = Math.min(Math.ceil(rate / minF), (x.length >> 1) - 2);
    const W = x.length - maxTau - 2;
    if (W < 64) return null;
    const c = new Float32Array(maxTau + 2);
    c[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      let s = 0;
      for (let j = 0; j < W; j++) { const v = x[j] - x[j + tau]; s += v * v; }
      run += s;
      c[tau] = run > 0 ? s * tau / run : 1;
    }
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (c[t] < th) {
        while (t + 1 <= maxTau && c[t + 1] < c[t]) t++;
        tau = t; break;
      }
    }
    if (tau < 0) {
      let best = 1, bt = -1;
      for (let t = minTau; t <= maxTau; t++) if (c[t] < best) { best = c[t]; bt = t; }
      if (best < 0.22) tau = bt; else return null;
    }
    let bt = tau;
    if (tau > 1 && tau <= maxTau) {
      const a = c[tau - 1], b = c[tau], d = c[tau + 1], den = a - 2 * b + d;
      if (den !== 0) bt = tau + 0.5 * (a - d) / den;
    }
    const freq = rate / bt;
    if (freq < minF * 0.95 || freq > maxF * 1.05) return null;
    return { freq, midi: freqToMidi(freq), clarity: 1 - c[tau] };
  }

  /* Pitch-class profile from an AnalyserNode-style dB spectrum. */
  function chromaFromDb(db, sr, fftSize, o) {
    o = o || {};
    const binHz = sr / fftSize;
    const k0 = Math.max(2, Math.floor((o.fMin || 75) / binHz));
    const k1 = Math.min(db.length - 2, Math.ceil((o.fMax || 1100) / binHz));
    let maxDb = -Infinity;
    for (let k = k0; k <= k1; k++) if (db[k] > maxDb) maxDb = db[k];
    const floorDb = maxDb - (o.range || 38);
    const peaks = [];
    for (let k = k0; k <= k1; k++) {
      const v = db[k];
      if (v > floorDb && v > db[k - 1] && v >= db[k + 1]) {
        const a = db[k - 1], c = db[k + 1], den = a - 2 * v + c;
        const p = den ? 0.5 * (a - c) / den : 0;
        peaks.push({ f: (k + p) * binHz, amp: Math.pow(10, (v - 0.25 * (a - c) * p) / 20) });
      }
    }
    const chroma = new Float32Array(12);
    let maxAmp = 0;
    for (const p of peaks) if (p.amp > maxAmp) maxAmp = p.amp;
    let bass = -1;
    const seen = [];
    for (const p of peaks) {
      let w = Math.sqrt(p.amp / (maxAmp || 1));
      for (const q of seen) {
        if (q.amp < p.amp * 0.25) continue;
        const r = p.f / q.f, n = Math.round(r);
        if (n >= 2 && Math.abs(r - n) < 0.025 * n) {
          if (n !== 2 && n !== 4 && n !== 8) w *= 0.3; // 3rd/5th/6th... harmonic ghost
          break;
        }
      }
      seen.push(p);
      const m = freqToMidi(p.f), rm = Math.round(m), dev = Math.abs(m - rm);
      if (dev > 0.4) continue;
      const pc = ((rm % 12) + 12) % 12;
      chroma[pc] += w * (1 - dev);
      if (bass < 0 && p.amp > maxAmp * 0.12) bass = pc;
    }
    let mx = 0;
    for (let i = 0; i < 12; i++) if (chroma[i] > mx) mx = chroma[i];
    if (mx > 0) for (let i = 0; i < 12; i++) chroma[i] /= mx;
    return { chroma, bass, peakDb: maxDb };
  }

  const TYPES = [
    ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]],
    ['m7', [0, 3, 7, 10]], ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['5', [0, 7]],
    ['add9', [0, 2, 4, 7]], ['7sus4', [0, 5, 7, 10]], ['6sus2', [0, 2, 7, 9]], ['6', [0, 4, 7, 9]]
  ];

  function cosine(ch, pcs) {
    let dot = 0, nc = 0;
    for (let i = 0; i < 12; i++) nc += ch[i] * ch[i];
    for (const p of pcs) dot += ch[((p % 12) + 12) % 12];
    return nc > 0 ? dot / (Math.sqrt(nc) * Math.sqrt(pcs.length)) : 0;
  }

  function rankChords(ch, bass) {
    const out = [];
    for (let r = 0; r < 12; r++) for (const [suf, iv] of TYPES) {
      const pcs = iv.map(i => (r + i) % 12);
      let s = cosine(ch, pcs);
      if (bass === r) s += 0.03;
      out.push({ name: SHARP[r] + suf, root: r, suf, pcs, score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return out;
  }

  /* Does the sound match the target chord? pcs = target pitch classes (already capo-shifted). */
  function matchChord(ch, bass, pcs) {
    const score = cosine(ch, pcs);
    const ranked = rankChords(ch, bass);
    const best = ranked[0];
    const missing = pcs.filter(p => ch[p % 12] < 0.2).length;
    const ok = score >= 0.74 && score >= best.score - 0.1 && missing <= (pcs.length >= 4 ? 1 : 0);
    return { ok, score, best, ranked, missing };
  }

  const api = { SHARP, FLAT, OPEN, STRING_NAMES, freqToMidi, midiToFreq, pcOf, noteName, flatName,
    octaveOf, rms, detectPitch, chromaFromDb, cosine, rankChords, matchChord, TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
