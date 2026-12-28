// Plateau : dessin, frappes et score. Ne connaît que l'heure du morceau et la liste des tuiles.
export const KEYS = [['KeyD', 'D'], ['KeyF', 'F'], ['KeyJ', 'J'], ['KeyK', 'K']];
const COLORS = ['#2f66ff', '#f0452c', '#0b9a72', '#8b3dff'];
const PERFECT = 0.055, GOOD = 0.13, LINE = 0.8;

export class Game {
  constructor(canvas) { this.cv = canvas; this.g = canvas.getContext('2d', { alpha: false }); this.down = [0, 0, 0, 0]; this.travel = 1.5; this.reset([]); this.resize(); }
  resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(devicePixelRatio, 1.5); this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); this.g.setTransform(d, 0, 0, d, 0, 0); }
  reset(notes, auto = false) {
    this.notes = []; this.first = 0; this.auto = auto; this.score = 0; this.combo = 0; this.best = 0; this.count = { perfect: 0, good: 0, miss: 0, wrong: 0 };
    this.fx = []; this.flash = [0, 0, 0, 0]; this.word = null; this.stage = 0; this.wipe = 1; this.progress = 0; this.lastT = -99; this.down = [0, 0, 0, 0]; this.add(notes);
  }
  add(notes) { for (const n of notes) this.notes.push({ t: n.t, lane: n.lane, hold: n.hold || 0, state: 0, end: 0 }); this.notes.sort((a, b) => a.t - b.t); }
  get total() { const c = this.count; return c.perfect + c.good + c.miss; }
  get accuracy() { const c = this.count, n = this.total + c.wrong * 0.5; return n ? (c.perfect + c.good * 0.6) / n : 0; }
  get multiplier() { return Math.min(4, 1 + Math.floor(this.combo / 15)); }

  press(lane, t) {
    this.down[lane] = 1; this.flash[lane] = 1; let hit = null, near = false;
    for (let i = this.first; i < this.notes.length; i++) {
      const n = this.notes[i]; if (n.t - t > 0.45) break; if (n.state) continue; if (Math.abs(n.t - t) < 0.45) near = true;
      if (n.lane === lane && Math.abs(n.t - t) <= GOOD) { hit = n; break; }
    }
    if (!hit) { if (near) { this.count.wrong++; this.combo = 0; this.say('À côté', lane); } return null; }
    const d = Math.abs(hit.t - t), perfect = d <= PERFECT; this.count[perfect ? 'perfect' : 'good']++; this.combo++; this.best = Math.max(this.best, this.combo);
    this.score += (perfect ? 100 : 60) * this.multiplier; hit.state = hit.hold ? 2 : 1; hit.hitAt = t; this.early = hit.t - t;
    this.fx.push({ lane, age: 0, perfect }); this.say(perfect ? 'Parfait' : t < hit.t ? 'Un peu tôt' : 'Un peu tard', lane); return hit;
  }
  release(lane, t) { this.down[lane] = 0; for (const n of this.notes) if (n.state === 2 && n.lane === lane) this.endHold(n, t); }
  endHold(n, t) { n.state = 1; const k = Math.max(0, Math.min(1, (t - n.t) / n.hold)); this.score += Math.round(k * n.hold * 120) * this.multiplier; n.cut = k < 0.9; }
  say(text, lane) { this.word = { text, lane, age: 0 }; }

  update(dt, t, progress) {
    if (this.auto) for (let i = this.first; i < this.notes.length && this.notes[i].t <= t; i++) if (!this.notes[i].state) { this.press(this.notes[i].lane, this.notes[i].t); if (!this.notes[i].hold) this.down[this.notes[i].lane] = 0; }
    for (let i = this.first; i < this.notes.length; i++) {
      const n = this.notes[i]; if (n.t > t) break;
      if (!n.state && t - n.t > GOOD) { n.state = 3; this.count.miss++; this.combo = 0; }
      if (n.state === 2 && t >= n.t + n.hold) { this.endHold(n, t); if (this.auto) this.down[n.lane] = 0; }
    }
    while (this.first < this.notes.length && this.notes[this.first].state % 2 === 1 && t - this.notes[this.first].t - this.notes[this.first].hold > 1.5) this.first++;
    for (let i = 0; i < 4; i++) this.flash[i] = Math.max(this.down[i] ? 0.55 : 0, this.flash[i] - dt * 5);
    for (const f of this.fx) f.age += dt; this.fx = this.fx.filter(f => f.age < 0.5); if (this.word && (this.word.age += dt) > 0.6) this.word = null;
    this.progress = progress; const stage = Math.min(3, Math.floor(progress * 4)); if (stage !== this.stage) { this.stage = stage; this.wipe = 0; } this.wipe = Math.min(1, this.wipe + dt * 1.6);
  }

  draw(t, { labels = true, message = '' } = {}) {
    if (this.w < 40) return; // plateau masqué (menu sur téléphone)
    const { g, w, h } = this, L = w / 4, y0 = h * LINE, speed = y0 / this.travel, th = Math.min(h * 0.17, Math.max(46, L * 0.95)), Y = q => y0 - (q - t) * speed;
    g.fillStyle = COLORS[(this.stage + (this.wipe < 1 ? 3 : 0)) % 4]; g.fillRect(0, 0, w, h);
    if (this.wipe < 1) { const e = 1 - (1 - this.wipe) ** 3; g.fillStyle = COLORS[this.stage]; g.fillRect(0, h * (1 - e), w, h * e); }
    for (let i = 0; i < 4; i++) if (this.flash[i] > 0) { g.fillStyle = `rgba(255,255,255,${this.flash[i] * 0.26})`; g.fillRect(i * L, 0, L, h); }
    g.fillStyle = 'rgba(255,255,255,.24)'; for (let i = 1; i < 4; i++) g.fillRect(i * L - 0.5, 0, 1, h);
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, y0 - 1.5, w, 3);

    for (let i = this.first; i < this.notes.length; i++) {
      const n = this.notes[i], y = Y(n.t), len = n.hold * speed; if (y < -th) break;
      if (n.state === 1 && !n.hold) continue; if (y - len - th > h || (n.state === 1 && t > n.t + n.hold)) continue;
      const x = n.lane * L + 2, bw = L - 4, top = y - th / 2 - len, bh = th + len; g.globalAlpha = n.state === 3 ? 0.28 : 1;
      g.fillStyle = '#0c0d12'; g.beginPath(); g.roundRect(x, top, bw, bh, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.roundRect(x + 5, top + 5, bw - 10, Math.min(9, th * 0.14), 4); g.fill();
      if (n.hold) { const mid = x + bw / 2; g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(mid - 2, top + 26, 4, Math.max(0, bh - th * 0.75)); g.beginPath(); g.arc(mid, y, Math.min(13, bw * 0.13), 0, 7); g.fill();
        if (n.state === 2) { g.fillStyle = 'rgba(255,255,255,.42)'; g.save(); g.beginPath(); g.roundRect(x, top, bw, bh, 7); g.clip(); g.fillRect(x, y0, bw, h); g.restore(); } }
      g.globalAlpha = 1;
    }
    for (const f of this.fx) { const k = f.age / 0.5, x = (f.lane + 0.5) * L, s = 1 + k * (f.perfect ? 0.5 : 0.22), bw = (L - 4) * s, bh = th * s; g.globalAlpha = (1 - k) ** 2; g.strokeStyle = '#fff'; g.lineWidth = f.perfect ? 7 * (1 - k) + 1 : 3; g.beginPath(); g.roundRect(x - bw / 2, y0 - bh / 2, bw, bh, 9); g.stroke(); if (k < 0.35) { g.globalAlpha = 0.75 * (1 - k / 0.35); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x - (L - 4) / 2, y0 - th / 2, L - 4, th, 7); g.fill(); } g.globalAlpha = 1; }

    g.textAlign = 'center'; g.fillStyle = '#fff';
    if (labels) {
      g.font = `900 ${Math.min(92, w * 0.2)}px "Big Shoulders"`; g.textBaseline = 'top'; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 16; g.fillText(this.score.toLocaleString('fr'), w / 2, 26);
      if (this.combo > 4) { g.font = '700 19px Figtree'; g.fillText(`${this.combo} d’affilée${this.multiplier > 1 ? `  ×${this.multiplier}` : ''}`, w / 2, 30 + Math.min(92, w * 0.2)); } g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, 0, w, 6); g.fillStyle = '#fff'; g.fillRect(0, 0, w * Math.min(1, this.progress), 6);
      g.textBaseline = 'middle'; g.font = '700 21px Figtree'; KEYS.forEach(([, k], i) => { g.fillStyle = 'rgba(255,255,255,.92)'; g.fillText(k, (i + 0.5) * L, h - (h - y0) * 0.24); });
      if (this.word) { g.font = `800 ${Math.min(34, L * 0.3)}px "Big Shoulders"`; g.globalAlpha = 1 - (this.word.age / 0.6) ** 2; g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 10; g.fillText(this.word.text, (this.word.lane + 0.5) * L, y0 - th * 0.85 - this.word.age * 30); g.shadowBlur = 0; g.globalAlpha = 1; }
    }
    if (message) { g.font = `800 ${Math.min(40, w * 0.085)}px "Big Shoulders"`; g.textBaseline = 'middle'; g.fillStyle = '#fff'; const lines = message.split('\n'); lines.forEach((l, i) => g.fillText(l, w / 2, h * 0.44 + (i - (lines.length - 1) / 2) * 46)); }
  }
}
