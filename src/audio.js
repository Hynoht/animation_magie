// Ambiance sonore entièrement synthétisée : une nappe par élément, plus des impacts.
const MUSIC = { url: new URL('../vendor/music/moongate.mp3', import.meta.url), loop: 153.6, volume: 0.35 };

export class Sound {
  constructor() { this.on = true; this.musicOn = true; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext();
    this.master = c.createGain(); this.master.gain.value = this.on ? 0.5 : 0;
    this.music = c.createGain(); this.music.gain.value = 0; this.music.connect(c.destination); if (this.musicOn) this.loadMusic();
    const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 3, buf = this.noise = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    const layer = (type, freq, q, lfoRate, lfoDepth) => {
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = lfoRate; depth.gain.value = lfoDepth;
      lfo.connect(depth).connect(f.frequency); lfo.start();
      const g = c.createGain(); g.gain.value = 0; src.connect(f).connect(g).connect(this.master); src.start();
      return { g, f, max: 0.3 };
    };
    const tones = (freqs, type, cutoff) => {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
      const g = c.createGain(); g.gain.value = 0;
      for (const hz of freqs) { const o = c.createOscillator(); o.type = type; o.frequency.value = hz; o.connect(f); o.start(); }
      f.connect(g).connect(this.master); return { g, f, max: 0.05 };
    };
    this.layers = [
      layer('lowpass', 420, 0.6, 5.3, 170), layer('bandpass', 850, 2.2, 0.9, 420), layer('bandpass', 480, 1.6, 0.23, 220),
      tones([55, 110.6, 165.4, 221], 'sawtooth', 1100), tones([110, 164.8, 220.7, 277.6, 330], 'triangle', 1400),
    ];
  }

  levels(values, speed) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.layers.forEach((l, i) => {
      const flicker = i === 3 ? 0.4 + 0.6 * Math.random() : 1;
      l.g.gain.setTargetAtTime(l.max * Math.min(1, values[i]) * flicker * (0.55 + Math.min(0.7, speed * 0.3)), t, i === 3 ? 0.03 : 0.12);
    });
  }

  boom(power) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.7);
    g.gain.setValueAtTime(0.8 * power, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1.2);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), n = c.createGain(); s.buffer = this.noise;
    f.type = 'lowpass'; f.frequency.setValueAtTime(3500, t); f.frequency.exponentialRampToValueAtTime(90, t + 1);
    n.gain.setValueAtTime(0.5 * power, t); n.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    s.connect(f).connect(n).connect(this.master); s.start(t); s.stop(t + 1.3);
  }

  crack() { // claquement du fouet
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise;
    f.type = 'bandpass'; f.Q.value = 0.9; f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.18);
    g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 2); s.stop(t + 0.25);
  }

  chime(i) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    [1, 1.5, 2.01].forEach((m, k) => {
      const o = c.createOscillator(), g = c.createGain(), at = t + k * 0.06; o.type = 'sine';
      o.frequency.value = [220, 293, 392, 494, 330][i] * m;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.12, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      o.connect(g).connect(this.master); o.start(at); o.stop(at + 1);
    });
  }

  // Musique de fond, indépendante des effets. Chargée une seule fois, et seulement si elle est activée.
  async loadMusic() {
    if (this.track) return;
    const src = this.track = this.ctx.createBufferSource();
    try {
      const r = await fetch(MUSIC.url); if (!r.ok) throw new Error(`musique : ${r.status}`);
      src.buffer = await this.ctx.decodeAudioData(await r.arrayBuffer());
      // le fichier reprend son début à la fin : boucler à l'intérieur évite le blanc ajouté par le MP3
      src.loop = true; src.loopStart = 0.2; src.loopEnd = 0.2 + MUSIC.loop; src.connect(this.music); src.start();
      this.fadeMusic(1.5);
    } catch (e) { console.warn(e); this.track = null; }
  }

  fadeMusic(k) { this.music.gain.setTargetAtTime(this.musicOn ? MUSIC.volume : 0, this.ctx.currentTime, k); }

  setMusic(on) { this.musicOn = on; if (!this.ctx) return; if (on) this.loadMusic(); this.fadeMusic(0.25); }

  toggle() { this.on = !this.on; this.master?.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx.currentTime, 0.05); return this.on; }
  pause(p) { if (this.ctx) p ? this.ctx.suspend() : this.ctx.resume(); }
}
