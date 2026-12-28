// Reconnaît un cercle dans les positions brutes de la main. Travaille sur l'ensemble du tracé récent,
// donc quelques images perdues ou mal lues ne l'interrompent pas.
const MEMORY = 2.6; // secondes

export class Tracer {
  constructor(full, minRadius, share, round = 0.38) { Object.assign(this, { full, minRadius, share, round }); // round : 1 = cercle parfait
    this.clear(); }
  clear() { this.p = []; this.progress = 0; this.x = this.y = 0; this.r = 0.4; }

  push(x, y, ok, t) {
    const last = this.p[this.p.length - 1];
    if (last && t - last.t < 0.02) return;
    if (last && t - last.t > 0.7) this.p = [];
    this.p.push({ x, y, ok, t });
  }

  // Meilleur tour accompli, de 0 à 1.
  measure(now) {
    while (this.p.length && now - this.p[0].t > MEMORY) this.p.shift();
    // on ne garde que les images où la pose est la bonne, si elles sont assez nombreuses
    const P = this.p.filter(q => q.ok), n = P.length; this.progress = 0;
    if (n < 6 || now - P[n - 1].t > 0.7) return 0;
    for (let s = 0; s <= n - 6; s++) {
      const m = n - s; let cx = 0, cy = 0, all = 0;
      for (let i = s; i < n; i++) { cx += P[i].x; cy += P[i].y; }
      for (let i = this.p.length; i-- && this.p[i].t >= P[s].t;) all++;
      cx /= m; cy /= m;
      if (m / all < this.share) continue;
      let xx = 0, yy = 0, xy = 0, turn = 0, path = 0, prev = null;
      for (let i = s; i < n; i++) {
        const dx = P[i].x - cx, dy = P[i].y - cy, a = Math.atan2(dy, dx); xx += dx * dx; yy += dy * dy; xy += dx * dy;
        if (prev !== null) { const d = Math.atan2(Math.sin(a - prev), Math.cos(a - prev)); path += Math.abs(d); if (Math.abs(d) < 2.4) turn += d; }
        prev = a;
      }
      const mean = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy), r = Math.sqrt((xx + yy) / m);
      if (r < this.minRadius || Math.sqrt(Math.max(0, mean - diff) / (mean + diff)) < this.round) continue; // trop petit, ou simple aller-retour
      if (Math.abs(turn) < path * 0.72) continue; // le mouvement doit tourner toujours dans le même sens
      const k = Math.min(1, Math.abs(turn) / this.full);
      if (k > this.progress) Object.assign(this, { progress: k, x: cx, y: cy, r });
    }
    return this.progress;
  }
}
