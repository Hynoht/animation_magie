// Deux sources de musique avec la même interface : time(), duration, play(), pause(), restart(), stop(), ended.
import { SR, LivePredictor, frameTime, timeFrame } from './analysis.js';

export function analyseInWorker(message, transfer) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { w.terminate(); data.error ? reject(new Error(data.error)) : resolve(data); };
    w.onerror = e => { w.terminate(); reject(new Error(e.message || 'analyse')); };
    w.postMessage(message, transfer);
  });
}

let ctx;
export const audio = () => (ctx ??= new AudioContext({ latencyHint: 'interactive' }));

export class FileSource {
  static async open(arrayBuffer) {
    const s = new FileSource(), c = audio();
    s.buffer = await c.decodeAudioData(arrayBuffer);
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(s.buffer.duration * SR)), SR), n = off.createBufferSource();
    n.buffer = s.buffer; n.connect(off.destination); n.start();
    const samples = (await off.startRendering()).getChannelData(0);
    const { charts } = await analyseInWorker({ samples }, [samples.buffer]);
    s.charts = charts; s.duration = s.buffer.duration; return s;
  }
  static fromBuffer(buffer) { const s = new FileSource(); s.buffer = buffer; s.duration = buffer.duration; return s; }
  constructor() { this.at = 0; this.playing = false; this.ended = false; }
  // lead : secondes de silence avant la musique, pour laisser tomber les premières tuiles
  play(from = this.at) {
    const c = audio(); c.resume(); this.halt(); this.ended = false;
    const n = this.node = c.createBufferSource(); n.buffer = this.buffer; n.connect(c.destination);
    const when = c.currentTime + 0.06; this.zero = when - from; n.start(from < 0 ? when - from : when, Math.max(0, from));
    n.onended = () => { if (this.node === n) { this.at = this.duration; this.playing = false; this.ended = true; } };
    this.playing = true; this.smooth = null;
  }
  halt() { if (this.node) { const n = this.node; this.node = null; n.onended = null; try { n.stop(); } catch { /* pas démarré */ } n.disconnect(); } }
  time() {
    if (!this.playing) return this.at;
    // l'horloge audio avance par paliers : on la lisse avec celle de l'écran
    const c = audio(), raw = c.currentTime - this.zero - (c.outputLatency || c.baseLatency || 0), now = performance.now() / 1000;
    if (this.smooth === null || Math.abs(raw - (now + this.smooth)) > 0.06) this.smooth = raw - now; else this.smooth += (raw - now - this.smooth) * 0.04;
    return now + this.smooth;
  }
  pause() { if (!this.playing) return; this.at = this.time(); this.playing = false; this.halt(); }
  restart(lead) { this.play(-lead); }
  stop() { this.pause(); this.halt(); this.at = 0; }
}

// ------------------------------------------------------------------ YouTube
export function videoId(text) {
  const t = text.trim(); if (/^[\w-]{11}$/.test(t)) return t;
  try {
    const u = new URL(/^https?:/.test(t) ? t : 'https://' + t), h = u.hostname.replace(/^(www|m|music)\./, '');
    const id = h === 'youtu.be' ? u.pathname.slice(1, 12) : /^youtube(-nocookie)?\.com$/.test(h) ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return null; }
}

let api;
const loadApi = () => (api ??= new Promise((resolve, reject) => {
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  const s = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' });
  s.onerror = () => { api = null; reject(new Error('Impossible de joindre YouTube. Vérifie ta connexion.')); }; document.head.append(s);
}));
const YT_ERRORS = { 2: 'Ce lien YouTube est invalide.', 5: 'Cette vidéo ne peut pas être lue ici.', 100: 'Cette vidéo est introuvable ou privée.', 101: 'L’auteur de cette vidéo interdit sa lecture hors de YouTube. Essaie une autre version du morceau.' };
YT_ERRORS[150] = YT_ERRORS[101];

const CAPTURE_DELAY = 0.05; // retard mesuré entre le son de l'onglet et sa capture dans Chrome
const STORE = 'cadence-yt-';
const pack = a => btoa(String.fromCharCode(...a)).toString(), unpack = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const packAll = (a, k) => { let s = ''; for (let i = 0; i < a.length; i += 3000) s += pack(Uint8Array.from(a.slice(i, i + 3000), v => Math.max(0, Math.min(255, Math.round((v || 0) * k))))); return s; };

export class YouTubeSource {
  static async open(id, host) {
    const YT = await loadApi(), s = new YouTubeSource(); s.id = id;
    await new Promise((resolve, reject) => {
      const el = document.createElement('div'); host.replaceChildren(el);
      const timer = setTimeout(() => reject(new Error('YouTube ne répond pas. Réessaie dans un instant.')), 15000);
      s.player = new YT.Player(el, {
        videoId: id, width: '100%', height: '100%', playerVars: { playsinline: 1, rel: 0, disablekb: 1, origin: location.origin },
        events: {
          onReady: () => { clearTimeout(timer); resolve(); },
          onError: e => { clearTimeout(timer); const m = new Error(YT_ERRORS[e.data] ?? 'YouTube refuse de lire cette vidéo.'); reject(m); s.onError?.(m); },
          onStateChange: e => s.state(e.data),
        },
      });
    });
    s.title = s.player.getVideoData?.().title || 'Vidéo YouTube'; return s;
  }
  constructor() { this.playing = false; this.ended = false; this.at = 0; this.offset = null; this.seen = -1; this.rec = { flux: [], pitch: [], rms: [] }; }
  get duration() { return this.player.getDuration?.() || 0; }
  state(v) {
    this.playing = v === 1; if (v === 0) this.ended = true; if (v === 1) this.ended = false;
    this.offset = null; this.seen = -1; if (v !== 1) { this.live?.reset(); this.base = null; }
  }
  // getCurrentTime() n'avance que quelques fois par seconde : on interpole entre deux valeurs
  time() {
    const v = this.player.getCurrentTime?.() ?? 0, now = performance.now() / 1000;
    if (!this.playing) return (this.at = v);
    if (v !== this.seen) { this.seen = v; const o = v - now; this.offset = this.offset === null || Math.abs(o - this.offset) > 0.35 ? o : this.offset + (o - this.offset) * (o > this.offset ? 0.3 : 0.06); }
    return this.offset === null ? v : now + this.offset;
  }
  play() { this.player.playVideo(); }
  pause() { this.player.pauseVideo(); }
  restart() { this.ended = false; this.live?.reset(); this.base = null; this.rec = { flux: [], pitch: [], rms: [] }; this.player.seekTo(0, true); this.player.playVideo(); }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.node?.disconnect(); this.stream = this.live = null; try { this.player.destroy(); } catch { /* déjà retiré */ } }

  get canListen() { return !!navigator.mediaDevices?.getDisplayMedia; }
  // Demande le son de cet onglet, puis prédit les tuiles en écoutant.
  async listen(level, onNotes) {
    if (!this.stream?.getAudioTracks().some(t => t.readyState === 'live')) {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1, width: 160, height: 90 }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include', surfaceSwitching: 'exclude',
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      });
      if (!stream.getAudioTracks().length) { stream.getTracks().forEach(t => t.stop()); throw new Error('noaudio'); }
      this.stream = stream; const c = this.ctx = new AudioContext({ sampleRate: SR });
      await c.audioWorklet.addModule(new URL('./tap-worklet.js', import.meta.url)); await c.resume();
      this.node = new AudioWorkletNode(c, 'tap', { numberOfOutputs: 0 }); c.createMediaStreamSource(stream).connect(this.node);
      stream.getAudioTracks()[0].onended = () => this.onLost?.();
    }
    const live = this.live = new LivePredictor(level); let fed = 0;
    this.node.port.onmessage = ({ data }) => {
      if (!this.playing || this.offset === null) return;
      const now = performance.now() / 1000, video = now + this.offset - (this.ctx.currentTime - data.end) - CAPTURE_DELAY; // instant vidéo de la fin du bloc
      if (this.base === null || this.base === undefined) { this.base = video - data.s.length / SR; fed = 0; this.done = 0; }
      fed += data.s.length; this.base += (video - fed / SR - this.base) * 0.02;
      const before = live.start + live.flux.length; live.push(data.s);
      const n = live.start + live.flux.length; this.level = live.rms.at(-1) ?? 0;
      for (let i = before; i < n; i++) { const k = i - live.start; if (k < 0) continue; const f = Math.round(timeFrame(frameTime(i) + this.base)); if (f >= 0) { this.rec.flux[f] = live.flux[k]; this.rec.pitch[f] = live.pitch[k]; this.rec.rms[f] = live.rms[k]; } }
      const notes = live.predict(n * 256 / SR + 2.4).map(q => ({ ...q, t: q.t + this.base })); if (notes.length) onNotes(notes);
    };
  }
  // Rythme complet mémorisé après une première écoute entière.
  saveMap() {
    const r = this.rec, n = r.flux.length, need = this.duration * SR / 256; let got = 0; for (let i = 0; i < n; i++) if (r.flux[i] !== undefined) got++;
    if (!need || got < need * 0.85) return false;
    const full = a => Array.from({ length: n }, (_, i) => a[i] ?? a[i - 1] ?? 0);
    return this.store({ n, flux: packAll(full(r.flux), 80), pitch: packAll(full(r.pitch), 255), rms: packAll(full(r.rms), 220) });
  }
  store(map) {
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith(STORE)); if (keys.length >= 20) localStorage.removeItem(keys[0]);
      localStorage.setItem(STORE + this.id, JSON.stringify({ ...map, title: this.title })); return true;
    } catch { return false; }
  }
  async loadMap() {
    let m = null; try { m = JSON.parse(localStorage.getItem(STORE + this.id)); } catch { /* illisible */ }
    if (!m) return null; if (m.tap) return m;
    const un = (s, k) => { const out = []; const step = 4000; for (let i = 0; i < s.length; i += step) out.push(...Array.from(unpack(s.slice(i, i + step)), v => v / k)); return out; };
    const { charts } = await analyseInWorker({ curves: { flux: un(m.flux, 80), pitch: un(m.pitch, 255), rms: un(m.rms, 220) } }); return { charts };
  }
}

// Tempo donné en tapant : droite de régression sur les frappes.
export function fromTaps(taps) {
  const n = taps.length, mi = (n - 1) / 2, mt = taps.reduce((a, b) => a + b, 0) / n; let a = 0, b = 0;
  taps.forEach((t, i) => { a += (i - mi) * (t - mt); b += (i - mi) ** 2; }); const period = a / b; return { period, phase: mt - mi * period };
}
export function gridNotes({ period, phase }, level, from, to) {
  while (period < 0.36) period *= 2;
  const out = [], step = level === 'facile' ? 1 : level === 'normal' ? 0.5 : 0.25; let x = 7, lane = 1;
  for (let i = Math.ceil((from - phase) / (period * step)); phase + i * period * step < to; i++) {
    x = (x * 16807) % 2147483647; const r = x / 2147483647, on = (i * step) % 1 === 0, half = (i * step * 2) % 1 === 0;
    if (!on && r > (half ? 0.55 : 0.3)) continue;
    lane = (lane + 1 + Math.floor(r * 97) % 3) % 4; out.push({ t: phase + i * period * step, lane, hold: 0 });
  }
  return out;
}

// Morceau de démonstration, composé et joué par le navigateur.
export async function demoSong() {
  const bpm = 112, b = 60 / bpm, bars = 24, len = bars * 4 * b + 2, c = new OfflineAudioContext(2, len * 44100, 44100), out = c.createDynamicsCompressor(); out.connect(c.destination);
  const noise = c.createBuffer(1, 44100, 44100), nd = noise.getChannelData(0); let s = 9; for (let i = 0; i < nd.length; i++) { s = (s * 16807) % 2147483647; nd[i] = s / 1073741823 - 1; }
  const tone = (t, hz, d, g, type = 'triangle') => { const o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.value = hz; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.004); a.gain.exponentialRampToValueAtTime(0.0005, t + d); o.connect(a).connect(out); o.start(t); o.stop(t + d); };
  const hit = (t, d, g, hz) => { const n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain(); n.buffer = noise; f.type = 'highpass'; f.frequency.value = hz; a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0005, t + d); n.connect(f).connect(a).connect(out); n.start(t, 0, d); };
  const kick = t => { const o = c.createOscillator(), a = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); a.gain.setValueAtTime(0.8, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.28); o.connect(a).connect(out); o.start(t); o.stop(t + 0.3); };
  const hz = m => 440 * 2 ** ((m - 69) / 12), chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const riff = [[0, 0], [1, 2], [1.5, 1], [2, 2], [3, 1], [3.5, 0]], riff2 = [[0, 2], [0.5, 1], [1, 0], [1.5, 2], [2, 3], [2.5, 2], [3, 1], [3.5, 2]];
  for (let bar = 0; bar < bars; bar++) {
    const t = 0.2 + bar * 4 * b, ch = chords[bar % 4], full = bar >= 4 && !(bar >= 16 && bar < 18);
    for (const n of ch) tone(t, hz(n), 4 * b, 0.05, 'sawtooth'); tone(t, hz(ch[0] - 24), 1.8 * b, 0.28); tone(t + 2 * b, hz(ch[0] - 24), 1.5 * b, 0.24);
    for (const [q, i] of bar % 8 >= 4 ? riff2 : riff) tone(t + q * b, hz([...ch, ch[0] + 12][i] + 12), 0.7, 0.26);
    if (full) for (let q = 0; q < 4; q++) { q % 2 ? hit(t + q * b, 0.16, 0.35, 1400) : kick(t + q * b); hit(t + (q + 0.5) * b, 0.04, 0.12, 7000); } else kick(t);
  }
  const s2 = FileSource.fromBuffer(await c.startRendering()), off = new OfflineAudioContext(1, Math.ceil(len * SR), SR), n = off.createBufferSource(); n.buffer = s2.buffer; n.connect(off.destination); n.start();
  const samples = (await off.startRendering()).getChannelData(0); s2.charts = (await analyseInWorker({ samples }, [samples.buffer])).charts; return s2;
}
