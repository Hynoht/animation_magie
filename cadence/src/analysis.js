// Analyse du rythme, sans dépendance au navigateur : attaques, tempo, temps, puis partition de tuiles.
export const SR = 22050, HOP = 256, FPS = SR / HOP;
const N = 1024, BANDS = 26, LAG = 2;
const FRAME_DELAY = 0; // mesuré sur des morceaux de synthèse

const cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), win = new Float32Array(N), rev = new Uint16Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) { win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); let r = 0; for (let b = 0; b < 10; b++) r |= ((i >> b) & 1) << (9 - b); rev[i] = r; }
const bandOf = new Int8Array(N / 2).fill(-1);
for (let k = 1; k < N / 2; k++) { const f = (k * SR) / N; if (f >= 40 && f < 10000) bandOf[k] = Math.min(BANDS - 1, Math.floor((Math.log(f / 40) / Math.log(250)) * BANDS)); }

// Transforme un flux d'échantillons mono en trois courbes : attaque, hauteur de l'attaque, volume.
export class OnsetStream {
  constructor() {
    this.buf = new Float32Array(N); this.fill = 0; this.hist = Array.from({ length: LAG }, () => new Float32Array(BANDS));
    this.re = new Float32Array(N); this.im = new Float32Array(N); this.count = 0;
  }
  // emit(attaque, hauteur 0..1, volume)
  push(samples, emit) {
    let at = 0;
    while (at < samples.length) {
      const n = Math.min(N - this.fill, samples.length - at);
      this.buf.set(samples.subarray(at, at + n), this.fill); this.fill += n; at += n;
      if (this.fill < N) return;
      this.frame(emit); this.buf.copyWithin(0, HOP); this.fill = N - HOP;
    }
  }
  frame(emit) {
    const { re, im, buf } = this; let e = 0;
    for (let i = 0; i < N; i++) { const v = buf[i]; e += v * v; re[rev[i]] = v * win[i]; im[i] = 0; }
    for (let size = 2; size <= N; size *= 2) {
      const half = size / 2, step = N / size;
      for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, tr = re[b] * cosT[k] + im[b] * sinT[k], ti = im[b] * cosT[k] - re[b] * sinT[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    const bands = new Float32Array(BANDS);
    for (let k = 1; k < N / 2; k++) if (bandOf[k] >= 0) bands[bandOf[k]] += Math.hypot(re[k], im[k]);
    let flux = 0, pitch = 0; const old = this.hist[this.count % LAG];
    for (let b = 0; b < BANDS; b++) {
      bands[b] = Math.log1p(bands[b] * 0.6); const d = this.count < LAG ? 0 : Math.max(0, bands[b] - old[b]);
      flux += d; pitch += d * b;
    }
    this.hist[this.count % LAG] = bands; this.count++;
    emit(flux / BANDS, flux > 1e-6 ? pitch / flux / (BANDS - 1) : 0.5, Math.sqrt(e / N));
  }
}
export const frameTime = i => (i * HOP + N / 2) / SR - FRAME_DELAY;
export const timeFrame = t => ((t + FRAME_DELAY) * SR - N / 2) / HOP;

// Retire la tendance locale et met à l'échelle : il ne reste que les pics d'attaque.
export function normalize(flux) {
  const n = flux.length, out = new Float32Array(n), w = Math.round(FPS * 0.4), sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + flux[i];
  let sq = 0;
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); out[i] = Math.max(0, flux[i] - (sum[b] - sum[a]) / (b - a)); sq += out[i] ** 2; }
  const sd = Math.sqrt(sq / n) || 1; if (sq / n < 1e-9) return out.fill(0);
  for (let i = 0; i < n; i++) out[i] = Math.min(8, out[i] / sd);
  return out;
}

// Période du temps, en trames (décimale), avec une préférence douce pour 120 BPM.
export function tempo(o) {
  const n = o.length, min = Math.floor((FPS * 60) / 210), max = Math.ceil((FPS * 60) / 55), ac = new Float64Array(max * 4 + 2);
  for (let l = Math.floor(min / 2); l < ac.length && l < n * 0.8; l++) { let s = 0; for (let i = l; i < n; i++) s += o[i] * o[i - l]; ac[l] = s / (n - l); }
  const peak = l => { l = Math.round(l); return l + 1 < ac.length ? Math.max(ac[l - 1], ac[l], ac[l + 1]) : 0; };
  let best = 0, at = 0;
  for (let l = min; l <= max; l++) {
    const bpm = (60 * FPS) / l, prior = Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.75) ** 2);
    const s = (peak(l) + 0.6 * peak(2 * l) + 0.4 * peak(4 * l) + 0.25 * peak(3 * l)) * prior;
    if (s > best) { best = s; at = l; }
  }
  if (!at) return { period: FPS / 2, confidence: 0 };
  // affine sur un multiple lointain : l'erreur est divisée d'autant
  let period = at;
  for (const m of [1, 2, 4]) {
    const c = Math.round(period * m), r = Math.max(1, Math.round(1.2 * (m === 1 ? 1 : 2))); let b = c;
    for (let l = c - r; l <= c + r; l++) if (l > 0 && l < ac.length && ac[l] > ac[b]) b = l;
    if (b <= 0 || b + 1 >= ac.length || ac[b] <= 0) break;
    const d = ac[b - 1] - 2 * ac[b] + ac[b + 1]; period = (b + (d < 0 ? (0.5 * (ac[b - 1] - ac[b + 1])) / d : 0)) / m;
  }
  let mean = 0; for (let l = min; l <= max; l++) mean += ac[l]; mean /= max - min + 1;
  return { period, confidence: mean > 0 ? peak(period) / mean : 0 };
}

// Suivi des temps par programmation dynamique (Ellis, 2007).
export function beats(o, period, tightness = 90) {
  const n = o.length, score = new Float32Array(n), from = new Int32Array(n).fill(-1), a = Math.round(period * 0.55), b = Math.round(period * 1.9);
  const cost = new Float32Array(b + 1); for (let d = a; d <= b; d++) cost[d] = -tightness * Math.log(d / period) ** 2;
  for (let i = 0; i < n; i++) {
    let best = 0, at = -1;
    for (let d = a; d <= b && d <= i; d++) { const s = score[i - d] + cost[d]; if (s > best) { best = s; at = i - d; } }
    score[i] = o[i] + best; from[i] = at;
  }
  let end = n - 1; for (let i = Math.max(0, n - Math.round(period * 1.5)); i < n; i++) if (score[i] > score[end]) end = i;
  const out = []; for (let i = end; i >= 0; i = from[i]) out.push(i); return out.reverse();
}

const peakNear = (o, c, r) => { let b = Math.max(0, Math.min(o.length - 1, Math.round(c))); for (let i = Math.max(0, Math.round(c - r)); i <= Math.min(o.length - 1, Math.round(c + r)); i++) if (o[i] > o[b]) b = i; return b; };

export const LEVELS = {
  facile:    { subs: [0],          gap: 0.40, on: 0.45, off: 9,    free: 9 },
  normal:    { subs: [0, 2],       gap: 0.23, on: 0.4,  off: 1.15, free: 2.6 },
  difficile: { subs: [0, 1, 2, 3], gap: 0.12, on: 0.3,  off: 0.8,  free: 1.9 },
};

// Répartit les tuiles sur 4 colonnes : grave à gauche, aigu à droite, sans répétition fatigante.
export class Lanes {
  constructor() { this.recent = []; this.last = -1; this.run = 0; this.t = -9; }
  pick(pitch, t) {
    this.recent.push(pitch); if (this.recent.length > 40) this.recent.shift();
    const below = this.recent.filter(p => p < pitch).length, same = this.recent.filter(p => p === pitch).length;
    let lane = Math.min(3, Math.floor(((below + same / 2) / this.recent.length) * 4));
    if (lane === this.last && (t - this.t < 0.22 || this.run >= 2)) { const dir = pitch > 0.5 ? 1 : -1; lane += lane + dir < 0 || lane + dir > 3 ? -dir : dir; }
    this.run = lane === this.last ? this.run + 1 : 1; this.last = lane; this.t = t; return lane;
  }
}

// Courbes complètes -> { bpm, notes: [{ t, lane, hold }] }
export function chart({ flux, pitch, rms }, level) {
  const L = LEVELS[level], o = normalize(flux), { period, confidence } = tempo(o), bt = beats(o, period), n = o.length;
  const loud = Float32Array.from(rms).sort()[Math.floor(rms.length * 0.9)] || 1e-6;
  const slots = [];
  for (let b = 0; b + 1 < bt.length; b++) for (const s of L.subs) slots.push({ f: bt[b] + ((bt[b + 1] - bt[b]) * s) / 4, s });
  const cand = [], taken = new Uint8Array(n);
  for (const { f, s } of slots) {
    const p = peakNear(o, f, 4), v = o[p]; if (rms[Math.min(n - 1, p + 3)] < loud * 0.035) continue;
    if (v < (s === 0 ? L.on : L.off)) continue;
    cand.push({ f: v > 0.8 ? p : f, v: v + (s === 0 ? 3 : s === 2 ? 1 : 0) });
    for (let i = Math.max(0, p - 7); i < Math.min(n, p + 8); i++) taken[i] = 1;
  }
  // attaques franches hors de la grille : syncopes, triolets, rubato
  for (let i = 2; i < n - 2; i++) if (!taken[i] && o[i] > L.free && o[i] >= o[i - 1] && o[i] > o[i + 1] && o[i] >= o[i - 2] && o[i] > o[i + 2]) cand.push({ f: i, v: o[i] * 0.8 });
  // quand deux tuiles sont trop proches, la plus marquée l'emporte
  const kept = []; const gap = L.gap * FPS;
  for (const c of cand.sort((x, y) => y.v - x.v)) if (!kept.some(k => Math.abs(k.f - c.f) < gap)) kept.push(c);
  kept.sort((x, y) => x.f - y.f);
  const lanes = new Lanes(), notes = [], strong = kept.map(k => k.v).sort((x, y) => y - x)[Math.floor(kept.length * 0.06)] ?? 9;
  kept.forEach((c, i) => {
    const f = Math.round(c.f), t = frameTime(c.f), next = kept[i + 1] ? (kept[i + 1].f - c.f) / FPS : 2, beat = period / FPS;
    const lane = lanes.pick(pitch[Math.min(n - 1, f)], t); let hold = 0;
    if (next > Math.max(0.75, beat * 1.4)) { // son tenu : tuile longue
      const base = rms[Math.min(n - 1, f + 6)]; let k = f + 6; while (k < n && k < f + next * FPS * 0.75 && rms[k] > base * 0.45) k++;
      const d = (k - f) / FPS; if (d > 0.55) hold = Math.min(d, 3);
    }
    notes.push({ t, lane, hold });
    if (level === 'difficile' && c.v >= strong && next > 0.3 && !hold) notes.push({ t, lane: (lane + 2) % 4, hold: 0 });
  });
  return { bpm: (60 * FPS) / period, confidence, beats: bt.map(frameTime), notes };
}

export function analyse(samples) {
  const st = new OnsetStream(), flux = [], pitch = [], rms = [];
  st.push(samples, (a, b, c) => { flux.push(a); pitch.push(b); rms.push(c); }); return { flux, pitch, rms };
}

// Écoute en direct : suit le tempo et prédit les tuiles avant qu'elles ne sonnent.
const GAIN = 0.08, DECAY = 0.8; // suivi du tempo : correction de la période, poids des attaques passées
export class LivePredictor {
  constructor(level) { this.L = LEVELS[level]; this.reset(); }
  reset() { this.st = new OnsetStream(); this.flux = []; this.pitch = []; this.rms = []; this.start = 0; this.period = 0; this.phase = 0; this.odd = 0; this.lanes ??= new Lanes(); this.sent = -1; this.lastT = -9; this.next = Math.round(FPS * 5); }
  get heard() { return (this.start + this.flux.length) / FPS; }
  push(samples) { this.st.push(samples, (a, b, c) => { this.flux.push(a); this.pitch.push(b); this.rms.push(c); }); const n = this.start + this.flux.length; if (n >= this.next) { this.next = n + Math.round(FPS * 0.5); this.track(); } }
  track() {
    const keep = Math.round(FPS * 14), drop = this.flux.length - keep;
    if (drop > 0) { this.flux.splice(0, drop); this.pitch.splice(0, drop); this.rms.splice(0, drop); this.start += drop; }
    this.o = normalize(this.flux); const { period, confidence } = tempo(this.o); this.confidence = confidence;
    if (confidence < 1.25) return;
    const same = this.period && Math.abs(period / this.period - 1) < 0.05;
    if (!this.period || (!same && ++this.odd >= 5)) { this.period = period; this.phase = NaN; this.odd = 0; }
    else if (same) { this.odd = 0; this.period += (period - this.period) * 0.25; }
    // phase : décalage du peigne qui recueille le plus d'attaques, les plus récentes comptant davantage
    const P = this.period, n = this.o.length; let best = -1, at = 0;
    for (let s = 0; s < P; s += 1) { let v = 0, w = 1; for (let f = n - 1 - s; f >= 0; f -= P, w *= DECAY) { const i = Math.round(f); v += w * (this.o[i] + 0.5 * ((this.o[i - 1] ?? 0) + (this.o[i + 1] ?? 0))); } if (v > best) { best = v; at = s; } }
    const seen = this.start + n - 1 - at;
    if (Number.isNaN(this.phase)) { this.phase = seen; this.sent = -1; }
    else { let e = (seen - this.phase) % P; if (e > P / 2) e -= P; if (e < -P / 2) e += P; const k = Math.round((seen - e - this.phase) / P); this.phase += k * P; this.sent -= k * 4; this.slip = Math.abs(e) > P * 0.2 ? (this.slip ?? 0) + 1 : 0; if (this.slip >= 4) this.phase += e; else if (Math.abs(e) <= P * 0.2) { this.phase += e * 0.5; this.period += e * GAIN; } }
  }
  // Tuiles entre l'instant présent et `until` (secondes du flux).
  predict(until) {
    if (!this.period || !this.o) return []; const out = [], P = this.period, L = this.L, n = this.o.length;
    if (this.rms.slice(-60).reduce((a, b) => a + b, 0) / 60 < 0.004) { return out; }
    const now = this.start + this.flux.length;
    let s = Math.max(this.sent + 1, Math.ceil(((now + FPS * 0.9 - this.phase) / P) * 4));
    for (; ; s++) {
      const f = this.phase + (s * P) / 4, t = frameTime(f); if (t > until) break; this.sent = s;
      const sub = ((s % 4) + 4) % 4; if (!L.subs.includes(sub)) continue;
      let v = 0, p = 0, c = 0; // même place dans les mesures précédentes
      for (let k = 1; k <= 6; k++) { const i = f - this.start - k * 4 * P; if (i < 0) break; if (i >= n) continue; const q = peakNear(this.o, i, 3); v += this.o[q]; p += this.pitch[q]; c++; }
      if (!c) { v = 1.5; p = 0.5; c = 1; } v /= c; p /= c;
      if (v < (sub === 0 ? L.on : L.off) || t - this.lastT < L.gap) continue;
      this.lastT = t; out.push({ t, lane: this.lanes.pick(p + (Math.sin(s * 12.9) * 0.5 + 0.5) * 0.06, t), hold: 0 });
    }
    return out;
  }
}
