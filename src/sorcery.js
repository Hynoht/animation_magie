// Arts mystiques à deux mains : lasso et fouet d'étincelles, sceau carré, bandes de Cyttorak, images d'Ikonn.
import * as THREE from 'three';
import { FIRE } from './elements.js';
import { G } from './hands.js';
import { createMandala } from './visuals.js';

export const ARTS = [
  { id: 'lasso',  name: 'Lasso mystique', key: 'l' },
  { id: 'square', name: 'Sceau carré', key: 'c' },
  { id: 'bands',  name: 'Bandes de Cyttorak', key: 'b' },
  { id: 'images', name: 'Images d’Ikonn', key: 'i' },
];
const AMBER = [2.3, 0.95, 0.2], CRIMSON = [2.6, 0.02, 0.035], GLOW = [1, 0.45, 0.1];
const NODES = 24, STEP = 1 / 120, WHIP = 1.5; // fouet : nombre de points, pas de calcul, longueur
const ease = (k, dt) => 1 - Math.exp(-k * dt), { clamp, lerp, smoothstep } = THREE.MathUtils;
const rnd = k => (Math.random() - 0.5) * 2 * k;
const p = new THREE.Vector3(), q = new THREE.Vector3(), tmp = new THREE.Vector3();

// Étincelles de métal en fusion : elles jaillissent, retombent, rebondissent et refroidissent.
class Sparks {
  constructor(n) { this.list = Array.from({ length: n }, () => ({ life: 0 })); this.next = 0; }
  emit(x, y, z, vx, vy, vz, life) { Object.assign(this.list[this.next++ % this.list.length], { x, y, z, vx, vy, vz, life, max: life }); }
  burst(at, n, v) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = v * (0.2 + Math.random()); this.emit(at.x, at.y, at.z, Math.cos(a) * s, Math.sin(a) * s + 0.4, rnd(s * 0.5), 0.5 + Math.random() * 0.8); } }
  update(dt) {
    const drag = Math.exp(-0.9 * dt);
    for (const s of this.list) {
      if (s.life <= 0) continue;
      s.life -= dt; s.vy -= 2.6 * dt; s.vx *= drag; s.vy *= drag; s.vz *= drag;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.y < -0.98 && s.vy < 0) { s.y = -0.98; s.vy *= -0.4; s.vx *= 0.7; }
    }
  }
  draw(r) {
    for (const s of this.list) {
      if (s.life <= 0) continue;
      const t = s.life / s.max, l = 0.045;
      r.seg(s.x - s.vx * l, s.y - s.vy * l, s.z, s.x, s.y, s.z, 0.022, [2.8, 0.35 + 1.5 * t, 0.05 + 0.9 * t * t], Math.min(1, t * 2));
    }
  }
}

export class Sorcery {
  // ctx : { scene, hands, powers, spells, ribbons, blast, wave, onCast, crack }
  constructor(ctx) {
    Object.assign(this, ctx);
    this.sparks = new Sparks(420); this.frames = [createMandala(1), createMandala(1)];
    this.scene.add(...this.frames.map(f => f.mesh));
    this.ribbons.layers.push(r => this.draw(r));
    this.reset();
  }

  reset() {
    this.now = 0; this.castAt = {}; this.hold = { square: 0, bands: 0, images: 0 };
    this.lasso = { on: false, free: false, k: 0, a: new THREE.Vector3(), b: new THREE.Vector3(), lost: 0, amp: 0, ampV: 0, left: 0 };
    this.whip = { on: false, hand: 0, k: 0, len: 0.2, left: 0, acc: 0, lost: 0, crackAt: -9, tip: 0, pos: Array.from({ length: NODES }, () => new THREE.Vector3()), old: Array.from({ length: NODES }, () => new THREE.Vector3()) };
    this.square = { left: 0, k: 0, held: false, loose: 0, flying: false, spin: 0, roll: 0, half: 0.3, at: new THREE.Vector3(), vel: new THREE.Vector3() };
    this.bands = { left: 0, age: 0, r: 1.5, at: new THREE.Vector3() };
    this.clone = { left: 0, k: 0, x: 0, age: 0, army: true };
    this.sparks.list.forEach(s => { s.life = 0; });
  }

  ready(id, wait) { return this.now - (this.castAt[id] ?? -99) > wait; }
  // Main occupée par un sort : elle ne charge pas d'orbe et ne guide pas de serpent.
  holds(i) { return this.lasso.on && !this.lasso.free || (this.whip.on && this.whip.hand === i) || (this.square.left > 0 && this.square.held) || this.bands.left > 0; }
  // Bras croisés : la main gauche se trouve à droite de la main droite.
  get crossed() {
    const [A, B] = this.hands, left = A.side <= B.side ? A : B, right = left === A ? B : A;
    return A.active && B.active && left.side < -0.3 && right.side > 0.3 && left.palm.x > right.palm.x + (A.size + B.size) * 0.3;
  }
  get busy() { return this.lasso.on || this.whip.on || this.square.held || this.hold.images > 0.03 || this.hold.square > 0.05 || this.bands.left > 0; }
  get lively() { return this.busy || this.square.flying || this.square.k > 0.05; }

  cast(id, o = {}) {
    this.castAt[id] = this.now;
    const [A, B] = this.hands, both = A.active && B.active, L = this.lasso;
    if (id === 'lasso') {
      if (o.free && (A.active !== B.active)) { this.lash(o.hand); this.whip.free = true; } // une seule main visible : elle reçoit le fouet
      else { Object.assign(L, { on: true, free: !!o.free, left: 9, lost: 0, amp: 0.12, ampV: 0 }); if (both) { L.a.copy(A.palm); L.b.copy(B.palm); } else { L.a.set(-0.75, 0, 0); L.b.set(0.75, 0, 0); } this.sparks.burst(L.a, 40, 1.6); this.sparks.burst(L.b, 40, 1.6); }
      this.powers.forEach(w => { w.charge = 0; });
    }
    if (id === 'square') { const S = this.square; Object.assign(S, { left: 8, held: !o.free, loose: 0, flying: false, k: 0, half: 0.38, roll: 0 }); S.at.set(0, 0, 0); if (both && !o.free) this.fit(1); this.sparks.burst(S.at, 30, 1.2); }
    if (id === 'bands') { Object.assign(this.bands, { left: 4.6, age: 0, r: 1.5 }); if (both) this.bands.at.addVectors(A.palm, B.palm).multiplyScalar(0.5); else this.bands.at.set(0, 0, 0); }
    if (id === 'images') Object.assign(this.clone, { left: 14, age: 0, x: both ? clamp((A.palm.x + B.palm.x) / 2, -0.45, 0.45) : 0 });
    this.onCast(id);
  }

  // Fouet dans la main i ; to : où se trouve déjà l'autre bout.
  lash(i, to) {
    const W = this.whip, h = this.hands[i].palm; Object.assign(W, { on: true, hand: i, left: 12, lost: 0, acc: 0, k: Math.max(W.k, 0.3), len: to ? clamp(h.distanceTo(to), 0.4, WHIP) : 0.3 });
    W.free = false; W.pos.forEach((n, k) => { to ? n.lerpVectors(h, to, k / (NODES - 1)) : n.set(h.x + k * 0.012, h.y - k * 0.012, h.z); W.old[k].copy(n); });
  }

  // Le carré s'ajuste au cadre formé par les deux mains.
  fit(k) {
    const [A, B] = this.hands, S = this.square; p.addVectors(A.palm, B.palm).multiplyScalar(0.5); S.at.lerp(p, k);
    S.half += (clamp(A.palm.distanceTo(B.palm) * 0.5, 0.16, 0.85) - S.half) * k;
    const a = Math.atan2(B.palm.y - A.palm.y, B.palm.x - A.palm.x), d = Math.atan2(Math.sin(2 * (a - S.roll)), Math.cos(2 * (a - S.roll))) / 2; S.roll += d * k;
  }

  detect(dt) {
    const [A, B] = this.hands, both = A.active && B.active, size = (A.size + B.size) / 2, dist = A.palm.distanceTo(B.palm), H = this.hold;
    const keep = (v, on) => clamp(v + (on ? dt : -2 * dt), 0, 1); // une image mal lue ne remet pas à zéro
    const free = !this.lasso.on && !this.whip.on;
    H.square = keep(H.square, both && free && A.ell && B.ell && dist > size * 1.2 && dist < size * 8);
    H.bands = keep(H.bands, both && A.gesture === G.VICTORY && B.gesture === G.VICTORY && dist < size * 2.9);
    H.images = keep(H.images, both && free && A.gesture === G.OPEN && B.gesture === G.OPEN && this.crossed);
    if (H.square > 0.3 && !this.square.held && this.ready('square', 1.2)) { H.square = 0; this.cast('square'); }
    if (H.bands > 0.35 && this.ready('bands', 6)) this.cast('bands');
    if (H.images > 0.4 && this.ready('images', 4)) this.cast('images');
  }

  update(dt) {
    this.now += dt; this.detect(dt);
    this.updateLasso(dt); this.updateWhip(dt); this.updateSquare(dt); this.updateBands(dt);
    const D = this.clone; D.age += dt; D.left = Math.max(0, D.left - dt); D.k += ((D.left > 0.15 ? 1 : 0) - D.k) * ease(D.left > 0.15 ? 5 : 10, dt);
    this.sparks.update(dt * this.spells.timeScale);
  }

  updateLasso(dt) {
    const L = this.lasso, [A, B] = this.hands, S = this.sparks;
    L.k += ((L.on ? 1 : 0) - L.k) * ease(L.on ? 9 : 7, dt);
    if (!L.on) return;
    const before = L.a.distanceTo(L.b); L.left -= dt;
    if (!L.free) { if (A.active) L.a.copy(A.palm); if (B.active) L.b.copy(B.palm); }
    const len = L.a.distanceTo(L.b);
    // la corde vibre quand on la tend ou la détend d'un coup
    L.ampV += (-L.amp * 260 - L.ampV * 7) * dt + (len - before) * 2.2; L.amp = clamp(L.amp + L.ampV * dt, -0.16, 0.16);
    const n = Math.floor(dt * 150 + Math.random());
    for (let i = 0; i < n; i++) { // gerbes aux deux poings, pluie le long des brins
      const end = Math.random(), t = end < 0.35 ? 0 : end < 0.7 ? 1 : Math.random(); p.lerpVectors(L.a, L.b, t);
      const out = t === 0 ? -1 : t === 1 ? 1 : 0, dx = (L.b.x - L.a.x) / (len || 1), dy = (L.b.y - L.a.y) / (len || 1), v = 0.3 + Math.random() * 1.1;
      S.emit(p.x + rnd(0.03), p.y + rnd(0.05), p.z, dx * v * out + rnd(0.5), dy * v * out + rnd(0.5) + 0.2, rnd(0.4), 0.4 + Math.random() * 0.9);
    }
    if (L.free) { if (L.left <= 0) L.on = false; return; }
    L.lost = A.active && B.active ? 0 : L.lost + dt;
    const oa = A.active && A.gesture === G.OPEN, ob = B.active && B.gesture === G.OPEN;
    if (L.lost > 0.9) L.on = false;
    else if (oa && ob) { L.on = false; for (let i = 0; i < 7; i++) S.burst(p.lerpVectors(L.a, L.b, i / 6), 14, 1.5); this.wave(p.lerpVectors(L.a, L.b, 0.5), 0.7, FIRE); }
    else if ((oa || ob) && L.lost === 0) { // une main lâche : le lasso devient un fouet dans l'autre, sauf si les deux s'ouvrent ensemble
      if ((L.half = (L.half ?? 0) + dt) > 0.14) { L.on = false; L.k = 0; L.half = 0; this.lash(oa ? 1 : 0, oa ? L.a : L.b); }
    } else L.half = 0;
  }

  updateWhip(dt) {
    const W = this.whip, h = this.hands[W.hand];
    W.k += ((W.on ? 1 : 0) - W.k) * ease(W.on ? 10 : 6, dt); if (W.k < 0.02) return;
    W.left -= dt; W.lost = h.active ? 0 : W.lost + dt;
    W.open = h.active && h.gesture === G.OPEN && this.now - this.castAt.lasso > 0.6 ? (W.open ?? 0) + dt : 0;
    if (W.on && (W.left <= 0 || W.lost > 0.9 || (W.open > 0.25 && !W.free))) { W.on = false; this.sparks.burst(W.pos[NODES - 1], 25, 1.2); }
    W.len += (WHIP - W.len) * ease(3, dt); const rest = W.len / (NODES - 1);
    W.acc = Math.min(W.acc + dt, 0.05); const steps = Math.floor(W.acc / STEP); W.acc -= steps * STEP;
    q.copy(W.pos[0]); let fast = 0;
    for (let s = 1; s <= steps; s++) { // intégration de Verlet à pas fixe : même claquement quelle que soit la cadence
      for (let i = 1; i < NODES; i++) { const n = W.pos[i], o = W.old[i]; tmp.subVectors(n, o).multiplyScalar(0.991).clampLength(0, 0.09); o.copy(n); n.add(tmp); n.y -= 1.6 * STEP * STEP; }
      W.pos[0].lerpVectors(q, h.active ? h.palm : q, s / steps); W.old[0].copy(W.pos[0]);
      for (let c = 0; c < 10; c++) for (let i = 1; i < NODES; i++) {
        const a = W.pos[i - 1], b = W.pos[i]; tmp.subVectors(b, a); const l = tmp.length() || 1e-4; tmp.multiplyScalar((l - rest) / l);
        if (i === 1) b.sub(tmp); else { a.addScaledVector(tmp, 0.35); b.addScaledVector(tmp, -0.65); }
      }
      fast = Math.max(fast, W.pos[NODES - 1].distanceTo(W.old[NODES - 1]) / STEP);
    }
    W.tip = fast; const end = W.pos[NODES - 1];
    if (W.on && Math.random() < dt * (30 + fast * 30)) { const n = W.pos[Math.floor(Math.random() * NODES)]; this.sparks.emit(n.x, n.y, n.z, rnd(0.6), rnd(0.6), rnd(0.3), 0.4 + Math.random() * 0.6); }
    if (W.on && fast > 5.5 && this.now - W.crackAt > 0.7 && this.now - this.castAt.lasso > 0.8) { W.crackAt = this.now; this.sparks.burst(end, 60, 2.4); this.blast(end, 0.3, FIRE); this.crack(); }
  }

  updateSquare(dt) {
    const S = this.square, [A, B] = this.hands; S.left = Math.max(0, S.left - dt);
    if (S.left > 0 && S.held) {
      const on = A.active && B.active && (A.ell || B.ell); S.loose = on ? 0 : S.loose + dt; S.left = 8;
      if (A.active && B.active && S.loose < 0.15) this.fit(ease(16, dt));
      if (S.loose > 0.35) { S.held = false; this.wave(S.at, 0.4, FIRE); } // les mains lâchent : le sceau reste en place
    } else if (S.left > 0 && !S.flying) for (const h of this.hands) { // une paume qui le traverse vivement le projette
      const v = Math.hypot(h.vel.x, h.vel.y);
      if (h.active && h.gesture === G.OPEN && S.k > 0.7 && v > 1.9 && Math.hypot(h.palm.x - S.at.x, h.palm.y - S.at.y) < S.half * 1.15) { S.flying = true; S.left = 0.7; S.vel.set(h.vel.x, h.vel.y, 0).clampLength(0, 3).multiplyScalar(0.8); this.crack(); break; }
    }
    if (S.flying) {
      S.at.addScaledVector(S.vel, dt); if (Math.random() < dt * 90) this.sparks.emit(S.at.x + rnd(S.half), S.at.y + rnd(S.half), 0, S.vel.x * 0.3, S.vel.y * 0.3, 0, 0.7);
      if (S.left <= 0) { S.flying = false; S.k = 0; this.sparks.burst(S.at, 90, 2.4); this.blast(S.at, 0.8, FIRE); }
    }
    S.k += ((S.left > 0 ? 1 : 0) - S.k) * ease(S.left > 0 ? 6 : 5, dt); S.spin += dt * (S.flying ? 9 : 0.5);
    this.frames.forEach((f, i) => { // deux plans décalés en profondeur
      f.mesh.visible = S.k > 0.02 && (!i || !S.held); f.u.uI.value = S.k * (i ? 0.45 : 1); f.u.uTime.value = this.now * (i ? -1 : 1);
      f.mesh.position.copy(S.at); f.mesh.position.z += i ? -0.25 : 0.02;
      f.mesh.rotation.set(0.12 * Math.sin(this.now * 1.3), 0.16 * Math.sin(this.now), S.roll + (S.flying ? S.spin : 0) + (i ? Math.PI / 4 : 0)); f.mesh.scale.setScalar(S.half * (0.6 + 0.4 * S.k));
    });
  }

  updateBands(dt) {
    const K = this.bands, [A, B] = this.hands; if (K.left <= 0) return;
    K.left -= dt; K.age += dt; const both = A.active && B.active;
    if (both) { p.addVectors(A.palm, B.palm).multiplyScalar(0.5); K.at.lerp(p, ease(8, dt)); }
    const want = K.left < 0.35 ? 0.06 : both ? clamp(A.palm.distanceTo(B.palm) * 0.55, 0.28, 0.62) : 0.45;
    K.r += (want - K.r) * ease(K.left < 0.35 ? 12 : 4.5, dt);
    if (K.left <= 0) { this.sparks.burst(K.at, 80, 2.2); this.blast(K.at, 0.75, FIRE); }
  }

  draw(r) {
    const L = this.lasso, W = this.whip, K = this.bands, t = this.now;
    if (L.k > 0.02) {
      const dx = L.b.x - L.a.x, dy = L.b.y - L.a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      for (let s = 0; s < 6; s++) { // brins tendus, qui s'évasent près des poings
        const oa = Math.sin(s * 2.4 + 1) * 0.085, ob = Math.sin(s * 3.7 + 2) * 0.085, main = s < 2, glow = L.k * (main ? 1 : 0.55) * (0.75 + 0.25 * Math.sin(t * 31 + s * 5));
        let X, Y, Z;
        for (let i = 0; i <= 20; i++) {
          const u = i / 20, bow = Math.sin(Math.PI * u), o = lerp(oa, ob, u) + bow * (L.amp * Math.sin(u * 9.42 + s) + 0.008 * Math.sin(u * 23 - t * 24 + s * 2));
          const x = L.a.x + dx * u + nx * o, y = L.a.y + dy * u + ny * o, z = lerp(L.a.z, L.b.z, u) + 0.03;
          if (i) r.seg(X, Y, Z, x, y, z, main ? 0.07 : 0.035, AMBER, 0.6 * glow * (0.7 + 0.5 * Math.abs(2 * u - 1)));
          X = x; Y = y; Z = z;
        }
      }
      for (const e of [L.a, L.b]) this.flare(r, e, 0.13, L.k);
    }
    if (W.k > 0.02) {
      for (let s = 0; s < 3; s++) {
        let X, Y, Z;
        W.pos.forEach((n, i) => {
          const u = i / (NODES - 1), a = u * 26 - t * 13 + s * 2.09, R = 0.022 * Math.sin(Math.PI * Math.min(1, u * 1.1)), x = n.x + Math.cos(a) * R, y = n.y + Math.sin(a) * R;
          if (i) r.seg(X, Y, Z, x, y, n.z, (s ? 0.045 : 0.085) * (1.15 - u * 0.6), AMBER, W.k * (s ? 0.45 : 0.7)); X = x; Y = y; Z = n.z;
        });
      }
      this.flare(r, W.pos[0], 0.1, W.k); this.flare(r, W.pos[NODES - 1], 0.03 + Math.min(0.09, W.tip * 0.012), W.k);
    }
    if (K.left > 0) {
      const I = Math.min(1, K.age * 3);
      for (let b = 0; b < 6; b++) { // cerceaux inclinés qui se referment
        const tilt = 0.9 + 0.5 * Math.sin(b * 2.1), roll = b * 1.047 + t * (b % 2 ? 0.7 : -0.5), R = K.r * (1 + 0.05 * b), c = Math.cos(roll), s = Math.sin(roll), ct = Math.cos(tilt), st = Math.sin(tilt);
        const draw = Math.min(1, K.age * 1.6 - b * 0.12); if (draw <= 0) continue;
        for (let e = -1; e <= 1; e++) {
          let X, Y, Z;
          for (let i = 0; i <= 32; i++) {
            const a = i / 32 * 6.283 * draw + b, x0 = Math.cos(a) * R, y0 = Math.sin(a) * R * ct + e * 0.022, z = Math.sin(a) * R * st * 0.6, x = K.at.x + x0 * c - y0 * s, y = K.at.y + x0 * s + y0 * c;
            if (i) r.seg(X, Y, Z, x, y, z, e ? 0.028 : 0.07, CRIMSON, I * (0.35 + 0.65 * smoothstep(z, -R * 0.5, R * 0.5)) * (e ? 0.55 : 0.3)); X = x; Y = y; Z = z;
          }
        }
      }
    }
    this.trails(r); this.sparks.draw(r);
  }

  // Traînée de l'index : on voit le cercle se dessiner, plus vive à mesure qu'il se ferme.
  trails(r) {
    this.hands.forEach((h, i) => {
      const T = this.spells.index[i], P = T.p, now = this.spells.now; T.shown = (T.shown ?? 0) + ((this.spells.circling(i) ? 1 : 0) - (T.shown ?? 0)) * 0.15; // apparaît en fondu
      if (!h.active || !h.leading || this.holds(i) || T.shown < 0.03) return;
      const at = k => P[clamp(k, 0, P.length - 1)], gain = T.shown * (0.35 + 0.65 * T.progress);
      let X, Y; const go = (x, y, age) => { const k = smoothstep(1.3 - age, 0, 1.1) * gain; if (X !== undefined && k > 0.02) r.seg(X, Y, 0.02, x, y, 0.02, 0.07 * (0.5 + 0.5 * k), AMBER, k); X = x; Y = y; };
      for (let k = 0; k < P.length - 1; k++) {
        if (now - P[k].t > 1.4) continue;
        const a = at(k - 1), b = at(k), c = at(k + 1), d = at(k + 2);
        for (let j = 0; j < 3; j++) { // courbe de Catmull-Rom entre deux détections
          const u = j / 3, w = (e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * u + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * u * u + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * u * u * u);
          go(w('x'), w('y'), now - lerp(b.t, c.t, u));
        }
      }
      if (X !== undefined) { go(h.tips[1].x, h.tips[1].y, 0); if (Math.random() < 0.35 * T.progress) this.sparks.emit(X, Y, 0, rnd(0.7), rnd(0.7), 0, 0.5); }
    });
  }

  flare(r, at, size, k) {
    for (let i = 0; i < 4; i++) { const a = this.now * 9 + i * 1.7 + Math.random(), l = size * (0.5 + Math.random() * 0.7), x = Math.cos(a) * l, y = Math.sin(a) * l; r.seg(at.x - x, at.y - y, at.z, at.x + x, at.y + y, at.z, size * 0.9, [2.6, 1.1, 0.3], k * 0.32); }
  }

  splats(out, aspect) {
    const L = this.lasso, W = this.whip, S = this.square, D = this.clone;
    if (L.on) { for (const e of [L.a, L.b]) out.push({ x: e.x, y: e.y, vx: 0, vy: 0.5, radius: 0.09, radial: 5, ink: [1.5, 0, 0, 0] }); out.push({ x: L.b.x, y: L.b.y, px: L.a.x, py: L.a.y, vx: 0, vy: 0.35, radius: 0.045, ink: [0.8, 0, 0, 0] }); }
    if (W.on) { const e = W.pos[NODES - 1], o = W.old[NODES - 1]; out.push({ x: e.x, y: e.y, px: o.x, py: o.y, vx: (e.x - o.x) / STEP * 0.4, vy: (e.y - o.y) / STEP * 0.4, radius: 0.05, ink: [2, 0, 0, 0] }); }
    if (S.k > 0.3) out.push({ x: S.at.x, y: S.at.y, radius: S.half * 0.9, radial: 7, ink: [0.05, 0, 0, 0] });
    if (D.left > 0 && D.age < 0.9) for (let n = 0; n < 3; n++) out.push({ x: (Math.random() * 2 - 1) * aspect, y: -0.9 + Math.random() * 1.1, radius: 0.12, radial: 18, ink: [0.9, 0, 4, 0] });
  }

  // Lumière portée sur la webcam par le sort le plus fort : [position, force, couleur].
  light() {
    const L = this.lasso, W = this.whip, S = this.square, K = this.bands, f = 0.88 + 0.12 * Math.sin(this.now * 37) * Math.sin(this.now * 13);
    if (K.left > 0) return [K.at, 0.5, [1, 0.06, 0.05]];
    if (L.k > 0.05) return [tmp.lerpVectors(L.a, L.b, 0.5), L.k * 0.75 * f, GLOW];
    if (W.k > 0.05) return [W.pos[4], W.k * 0.6 * f, GLOW];
    if (S.k > 0.05) return [S.at, S.k * 0.5, GLOW];
    return null;
  }
}
