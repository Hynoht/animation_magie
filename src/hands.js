// Webcam -> MediaPipe -> deux mains lissées et interprétées en gestes.
// Repère : p.x dans [-aspect, aspect], p.y dans [-1, 1], z vers la caméra.
import * as THREE from 'three';

export const G = { NONE: 'none', OPEN: 'open', FIST: 'fist', PINCH: 'pinch', POINT: 'point', VICTORY: 'victory' };
export const CAMERA_Z = 1 / Math.tan((25 * Math.PI) / 180);
export const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 5, 9, 13, 17];
const vec21 = () => Array.from({ length: 21 }, () => new THREE.Vector3());
const a = new THREE.Vector3(), b = new THREE.Vector3();

class Hand {
  constructor(index) {
    this.index = index;
    this.raw = vec21(); this.lm = vec21(); this.drift = new THREE.Vector3(); this.lead = new THREE.Vector3();
    this.palm = new THREE.Vector3(); this.prevPalm = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.tips = vec21().slice(0, 5); this.prevTips = vec21().slice(0, 5);
    this.normal = new THREE.Vector3(0, 0, 1);
    this.size = 0.3; this.roll = 0; this.growth = 0;
    this.seen = -9; this.active = false; this.presence = 0;
    this.gesture = G.NONE; this.candidate = G.NONE; this.candidateTime = 0; this.gestureTime = 0;
  }

  // points : 21 positions écran ; shape : mêmes points pour l'analyse de la pose (mètres ou écran)
  feed(points, shape, now, predict = false) {
    const fresh = !this.active;
    if (predict && !fresh && now > this.seen) { // vitesse de la main entre deux détections
      a.subVectors(points[9], this.raw[9]).divideScalar(Math.max(0.02, now - this.seen)).clampLength(0, 5);
      this.drift.lerp(a, 0.6);
    } else this.drift.set(0, 0, 0);
    for (let i = 0; i < 21; i++) this.raw[i].copy(points[i]);
    if (fresh) {
      for (let i = 0; i < 21; i++) this.lm[i].copy(points[i]);
      this.measure(); this.prevPalm.copy(this.palm); this.vel.set(0, 0, 0); this.growth = 0;
      this.tips.forEach((t, i) => this.prevTips[i].copy(t));
      this.gesture = this.candidate = G.NONE; this.gestureTime = 0;
    }
    this.active = true; this.seen = now;
    this.fingers = fingers(shape); this.pose = classify(shape, this.fingers, this.gesture);
    this.leading = indexLeads(this.fingers); this.fed = (this.fed ?? 0) + 1;
  }

  measure() {
    this.palm.set(0, 0, 0); for (const i of PALM) this.palm.addScaledVector(this.lm[i], 0.2);
    FINGERS.forEach((f, i) => this.tips[i].copy(this.lm[f[3]]));
    this.size = Math.max(0.08, (this.lm[0].distanceTo(this.lm[9]) + this.lm[5].distanceTo(this.lm[17]) * 1.35) / 2);
    a.subVectors(this.lm[5], this.lm[0]); b.subVectors(this.lm[17], this.lm[0]); a.cross(b).normalize();
    if (a.z < 0) a.negate();
    this.normal.copy(a);
    this.roll = Math.atan2(this.lm[9].x - this.lm[0].x, this.lm[9].y - this.lm[0].y);
  }

  update(dt, now) {
    if (this.active && now - this.seen > 0.35) this.active = false;
    this.presence += ((this.active ? 1 : 0) - this.presence) * (1 - Math.exp(-dt * 7));
    if (!this.active) { this.gesture = G.NONE; this.leading = false; this.vel.multiplyScalar(Math.exp(-dt * 5)); return; }

    this.prevPalm.copy(this.palm); this.tips.forEach((t, i) => this.prevTips[i].copy(t));
    const oldSize = this.size;
    // anticipe d'environ une détection (~60 ms) pour que l'effet colle à la main ; nul au repos
    const v = this.drift.length();
    this.lead.copy(this.drift).multiplyScalar(THREE.MathUtils.smoothstep(v, 0.25, 0.9) * Math.min(0.09, 0.045 + now - this.seen)); this.lead.z = 0;
    for (let i = 0; i < 21; i++) { // stable au repos, vif en mouvement
      b.addVectors(this.raw[i], this.lead);
      const d = this.lm[i].distanceTo(b);
      this.lm[i].lerp(b, 1 - Math.exp(-dt * (12 + 45 * Math.min(1, d / 0.12))));
    }
    this.measure();
    a.subVectors(this.palm, this.prevPalm).divideScalar(dt).clampLength(0, 8);
    this.vel.lerp(a, 1 - Math.exp(-dt * 16));
    this.growth += (Math.log(this.size / oldSize) / dt - this.growth) * (1 - Math.exp(-dt * 9));

    // un geste doit tenir un court instant avant d'être validé
    if (this.pose !== this.candidate) { this.candidate = this.pose; this.candidateTime = 0; }
    this.candidateTime += dt; this.gestureTime += dt;
    const hold = this.candidate === G.NONE ? 0.16 : this.candidate === G.OPEN ? 0.06 : 0.1;
    if (this.candidate !== this.gesture && this.candidateTime >= hold) { this.gesture = this.candidate; this.gestureTime = 0; }
  }
}

// Deux indices par doigt : est-il droit (base-bout / longueur), et son bout est-il plus loin du poignet que sa phalange du milieu ?
// Le second distingue bien un vrai poing, dont les doigts paraissent parfois presque droits.
function fingers(p) {
  return FINGERS.map(([m, q, r, t]) => {
    const straight = p[m].distanceTo(p[t]) / (p[m].distanceTo(p[q]) + p[q].distanceTo(p[r]) + p[r].distanceTo(p[t]) + 1e-6);
    const reach = p[0].distanceTo(p[t]) / (p[0].distanceTo(p[q]) + 1e-6);
    return { up: straight > 0.8 && reach > 1.08, down: reach < 1.04 || straight < 0.7, reach };
  });
}

// Tracé d'un cercle : l'index mène, seul ou avec le majeur. Plus tolérant que le geste « index pointé ».
function indexLeads([, i, m, r, l]) {
  return i.up && !r.up && !l.up || i.reach > 1.08 && [m, r, l].filter(f => f.reach < i.reach - 0.25).length >= 2;
}

function classify(p, [, i, m, r, l], current) {
  const pinch = p[4].distanceTo(p[8]) / (p[0].distanceTo(p[9]) + 1e-6);
  if (pinch < (current === G.PINCH ? 0.42 : 0.23) && [m, r, l].filter(f => !f.down).length >= 2) return G.PINCH;
  if (i.down && m.down && r.down && l.down) return G.FIST;
  if (i.up && m.up && !r.up && !l.up) return G.VICTORY;
  if (i.up && !m.up && !r.up && !l.up) return G.POINT;
  if ([i, m, r, l].filter(f => f.up).length >= 3) return G.OPEN;
  return G.NONE;
}

export class Hands {
  constructor() {
    this.list = [new Hand(0), new Hand(1)];
    this.aspect = 16 / 9; this.cover = new THREE.Vector2(1, 1);
    this.wanted = 'CPU'; // laisse le GPU au rendu : détections plus rapides et régulières
     this.inputWidth = 384; this.interval = 1000 / 24; this.busy = false; this.lastSent = 0; this.lastVideoTime = -1;
    this.latest = []; this.pts = [vec21(), vec21()]; this.shapes = [vec21(), vec21()];
  }

  async start(onStatus) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
    onStatus('Autorise la caméra dans ton navigateur…');
    // 640×480 à 30 i/s : suffisant pour l'image assombrie et bien plus léger que la HD
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
    });
    this.stream = stream;
    this.video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true, playsInline: true });
    await this.video.play();
    onStatus('Éveil de la reconnaissance des mains…');
    try {
      await new Promise((resolve, reject) => {
        this.worker = new Worker(new URL(`./hand-worker.js?delegate=${this.wanted}`, import.meta.url), { type: 'module' });
        this.worker.onerror = e => reject(new Error(e.message || 'worker'));
        this.worker.onmessage = ({ data }) => {
          if (data.type === 'ready') { this.delegate = data.delegate; resolve(); }
          else if (data.type === 'fatal') reject(new Error(data.message));
          else if (data.type === 'mask') this.onMask?.(data);
          else if (data.type === 'maskError') { console.warn(data.message); this.noMask = true; } // les clones se limitent alors aux effets
          else {
            this.busy = false;
            if (data.type === 'hands') this.receive(data); else console.warn(data.message);
          }
        };
      });
    } catch (e) { this.stop(); throw e; }
  }

  stop() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.worker?.terminate();
    this.stream = this.worker = this.video = null; this.busy = false;
  }

  layout(aspect) {
    this.aspect = aspect;
    if (!this.video?.videoWidth) return;
    const va = this.video.videoWidth / this.video.videoHeight;
    aspect > va ? this.cover.set(1, va / aspect) : this.cover.set(aspect / va, 1);
  }

  poll(nowMs) {
    const v = this.video;
    if (!this.worker || this.busy || v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    // la détection est ce qui coûte le plus au processeur : lente sans main ou main immobile, rapide dès qu'elle bouge
    const on = this.list.filter(h => h.active);
    if (on.some(h => h.vel.length() > 0.2 || h.gestureTime < 0.5)) this.movedAt = nowMs;
    const wait = this.segment ? this.interval : !on.length ? 180 : nowMs - (this.movedAt ?? 0) < 700 ? this.interval : Math.max(this.interval, 125);
    if (nowMs - this.lastSent < wait - 9) return;
    this.busy = true; this.lastSent = nowMs; this.lastVideoTime = v.currentTime;
    createImageBitmap(v, { resizeWidth: this.inputWidth, resizeHeight: Math.round((this.inputWidth * v.videoHeight) / v.videoWidth) }).then(frame => { this.grabMs = performance.now() - nowMs; return frame; }).then(frame => this.worker ? this.worker.postMessage({ frame, time: nowMs, segment: this.segment && !this.noMask }, [frame]) : frame.close())
      .catch(() => { this.busy = false; });
  }

  receive({ landmarks, world }) {
    // le modèle voit parfois deux fois la même main quand elle bouge vite
    if (landmarks.length > 1) {
      const [p, q] = landmarks, gap = (i, j, r = p) => Math.hypot(r[i].x - j.x, r[i].y - j.y);
      if (gap(9, q[9]) < 0.45 * gap(0, p[9]) && gap(0, q[0]) < 0.45 * gap(0, p[9])) { landmarks = [p]; world = [world[0]]; }
    }
    const now = performance.now() / 1000, n = Math.min(2, landmarks.length), sx = (2 * this.aspect) / this.cover.x;
    for (let h = 0; h < n; h++) for (let i = 0; i < 21; i++) {
      const l = landmarks[h][i], w = world[h][i];
      const z = -l.z * sx * 0.8, k = (CAMERA_Z - z) / CAMERA_Z; // compense la perspective : reste calé sur l'image
      this.pts[h][i].set((0.5 - l.x) * sx * k, ((0.5 - l.y) * 2 / this.cover.y) * k, z);
      this.shapes[h][i].set(w.x, w.y, w.z);
    }
    this.assign(n, now);
    this.latestAt = performance.now(); // pour l'aperçu du tutoriel
    this.latest = landmarks.slice(0, n).map((points, h) => ({ points, up: fingers(this.shapes[h]).map(f => f.up) }));
  }

  // Associe chaque détection à la main la plus proche pour garder « ma main gauche » cohérente.
  assign(n, now) {
    const [A, B] = this.list, P = this.pts;
    const cost = (h, i) => (h.active ? h.lm[9].distanceTo(P[i][9]) : 0.9 + (h.index === 0 ? P[i][9].x : -P[i][9].x) * 0.4);
    if (n === 2) {
      const swap = cost(A, 1) + cost(B, 0) < cost(A, 0) + cost(B, 1);
      A.feed(P[swap ? 1 : 0], this.shapes[swap ? 1 : 0], now, true); B.feed(P[swap ? 0 : 1], this.shapes[swap ? 0 : 1], now, true);
    } else if (n === 1) (cost(A, 0) <= cost(B, 0) ? A : B).feed(P[0], this.shapes[0], now, true);
  }

  update(dt, now) { for (const h of this.list) h.update(dt, now); }
}

// ---- Main procédurale : mode souris et démonstration ----
const CURL = {
  open: [0, 0, 0, 0, 0], fist: [1, 1, 1, 1, 1], point: [1, 0, 1, 1, 1], victory: [1, 0, 0, 1, 1], pinch: [0.2, 0.45, 0.12, 0.05, 0],
};
const BASES = [[-0.3, 0.2], [-0.32, 0.95], [-0.08, 1], [0.15, 0.93], [0.36, 0.8]];
const LENGTHS = [[0.36, 0.3, 0.24], [0.44, 0.27, 0.2], [0.48, 0.3, 0.21], [0.44, 0.28, 0.2], [0.34, 0.2, 0.17]];
const SPREAD = [-0.85, -0.16, -0.02, 0.12, 0.3];
const local = vec21(), euler = new THREE.Euler();

export class PuppetHand {
  constructor(side) { this.side = side; this.curl = [0, 0, 0, 0, 0]; this.pinch = 0; }
  feed(hand, pose, x, y, size, roll, yaw, dt, now) {
    const k = 1 - Math.exp(-dt * 16), t = now * 1.7 + this.side * 2;
    this.pinch += ((pose === 'pinch' ? 1 : 0) - this.pinch) * k;
    local[0].set(0, 0, 0);
    for (let f = 0; f < 5; f++) {
      this.curl[f] += (CURL[pose][f] - this.curl[f]) * k;
      const c = this.curl[f], ang = SPREAD[f] * (1 - c * 0.7);
      let bend = 0.06 + 0.05 * Math.sin(t + f), X = BASES[f][0], Y = BASES[f][1], Z = 0;
      local[1 + f * 4].set(X, Y, Z);
      for (let s = 0; s < 3; s++) {
        bend += c * (f ? [1.3, 1.6, 1.0][s] : [0.5, 0.9, 0.9][s]);
        const L = LENGTHS[f][s], dir = f ? ang : ang + c * 1.5;
        X += Math.sin(dir) * Math.cos(bend) * L; Y += Math.cos(dir) * Math.cos(bend) * L; Z += Math.sin(bend) * L;
        local[2 + f * 4 + s].set(X, Y, Z);
      }
    }
    if (this.pinch > 0.01) {
      a.addVectors(local[4], local[8]).multiplyScalar(0.5); local[4].lerp(a, this.pinch * 0.95); local[8].lerp(a, this.pinch * 0.95);
    }
    euler.set(-0.15, yaw, -roll);
    for (const p of local) { p.y -= 0.7; p.x *= -this.side; p.multiplyScalar(size).applyEuler(euler); p.x += x; p.y += y; }
    hand.feed(local, local, now);
  }
}
