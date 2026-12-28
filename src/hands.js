// Webcam -> MediaPipe -> deux mains lissées et interprétées en gestes.
// Repère : p.x dans [-aspect, aspect], p.y dans [-1, 1], z vers la caméra.
import * as THREE from 'three';

export const G = { NONE: 'none', OPEN: 'open', FIST: 'fist', PINCH: 'pinch', POINT: 'point', VICTORY: 'victory' };
export const CAMERA_Z = 1 / Math.tan((25 * Math.PI) / 180);
export const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 5, 9, 13, 17];
const vec21 = () => Array.from({ length: 21 }, () => new THREE.Vector3());
const a = new THREE.Vector3(), b = new THREE.Vector3(), { clamp, smoothstep } = THREE.MathUtils;
const LEAD = 0.14; // extrapolation maximale, en secondes

const CONFIRM = 2; // détections concordantes exigées avant de croire à une main ou à un geste
const FASTEST = 14; // au-delà (unités/s), ce n'est plus un mouvement mais une autre main

class Hand {
  constructor(index) {
    this.index = index;
    // raw : mesure brute ; est, rate : position et vitesse filtrées de chaque point ; lm : points affichés
    this.raw = vec21(); this.est = vec21(); this.rate = vec21(); this.lm = vec21(); this.drift = new THREE.Vector3();
    this.palm = new THREE.Vector3(); this.prevPalm = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.tips = vec21().slice(0, 5); this.prevTips = vec21().slice(0, 5);
    this.normal = new THREE.Vector3(0, 0, 1);
    this.size = 0.3; this.roll = 0; this.growth = 0;
    this.at = 0; this.seen = -9; this.quiet = 0; this.active = false; this.presence = 0; this.side = 0; this.hits = 0; this.live = false;
    this.gesture = G.NONE; this.candidate = G.NONE; this.candidateTime = 0; this.gestureTime = 0; this.votes = 0;
    this.pose = G.NONE; this.fingers = null; this.fed = 0;
  }

  // points : 21 positions écran ; shape : mêmes points pour l'analyse de la pose (mètres ou écran)
  // at : instant de l'image analysée ; live : mesure de caméra, à filtrer et à extrapoler ; side : main gauche ou droite selon le modèle
  feed(points, shape, now, { at = now, live = false, side = 0 } = {}) {
    const dt = clamp(at - this.at, 0.008, 0.25);
    const jump = this.active && live && points[9].distanceTo(this.ahead(9, at, a)) > 0.25 + FASTEST * dt;
    if (live && !this.active) { // une fausse détection isolée n'allume rien
      this.hits = now - this.seen < 0.3 ? this.hits + 1 : 1; this.seen = now;
      if (this.hits < CONFIRM) { this.at = at; return; }
    }
    const fresh = !this.active || jump;
    for (let i = 0; i < 21; i++) this.raw[i].copy(points[i]);
    if (fresh) {
      for (let i = 0; i < 21; i++) { this.lm[i].copy(points[i]); this.est[i].copy(points[i]); this.rate[i].set(0, 0, 0); }
      this.measure(1); this.prevPalm.copy(this.palm); this.vel.set(0, 0, 0); this.drift.set(0, 0, 0); this.growth = 0;
      this.tips.forEach((t, i) => this.prevTips[i].copy(t));
      this.gesture = this.candidate = G.NONE; this.gestureTime = this.candidateTime = this.votes = 0; this.fingers = null;
    } else if (live) this.track(points, dt);
    else for (let i = 0; i < 21; i++) this.est[i].copy(points[i]);
    this.active = true; this.live = live; this.seen = now; this.quiet = 0; this.at = at; this.fed++;
    if (side) this.side += (side - this.side) * (fresh ? 1 : 0.12); // -1 main gauche, 1 main droite

    this.fingers = fingers(shape, this.fingers, fresh ? 1 : 1 - Math.exp(-dt / 0.04));
    const pose = classify(shape, this.fingers, this.gesture);
    this.votes = pose === this.pose ? this.votes + 1 : 1; this.pose = pose;
    this.leading = indexLeads(this.fingers); this.ell = isEll(shape, this.fingers);
  }

  // Filtre alpha-bêta : prédit chaque point à vitesse constante puis corrige. Sans retard en mouvement régulier.
  // La confiance dans la mesure dépend du mouvement : faible au repos (tremblement), forte dès que la main bouge.
  track(points, dt) {
    let sum = 0; for (const i of PALM) sum += points[i].distanceTo(this.est[i]) * 0.2;
    const hand = smoothstep(sum / dt, 0.08, 0.8);
    this.drift.set(0, 0, 0);
    for (let i = 0; i < 21; i++) {
      const p = this.est[i], v = this.rate[i];
      a.copy(p).addScaledVector(v, dt); b.subVectors(points[i], a); // b : écart entre mesure et prédiction
      const k = Math.max(hand, smoothstep(Math.hypot(b.x, b.y) / dt, 0.15, 1.2)), alpha = 0.3 + 0.55 * k, beta = 0.04 + 0.5 * k;
      p.set(a.x + b.x * alpha, a.y + b.y * alpha, a.z + b.z * alpha * 0.6); // la profondeur est la mesure la plus bruitée
      v.addScaledVector(b, beta / dt).clampLength(0, 9).multiplyScalar(0.75 + 0.25 * k); v.z *= 0.8; // au repos, l'élan restant s'éteint vite
    }
    for (const i of PALM) this.drift.addScaledVector(this.rate[i], 0.2);
  }

  // Position prévue du point i à l'instant t ; l'avance sature pour ne pas dépasser quand la main s'arrête.
  ahead(i, t, out) {
    const lead = this.live ? LEAD * (1 - Math.exp(-Math.max(0, t - this.at) / LEAD)) : 0;
    return out.copy(this.est[i]).addScaledVector(this.rate[i], lead);
  }

  measure(k) {
    this.palm.set(0, 0, 0); for (const i of PALM) this.palm.addScaledVector(this.lm[i], 0.2);
    FINGERS.forEach((f, i) => this.tips[i].copy(this.lm[f[3]]));
    this.size = Math.max(0.08, (this.lm[0].distanceTo(this.lm[9]) + this.lm[5].distanceTo(this.lm[17]) * 1.35) / 2);
    a.subVectors(this.lm[5], this.lm[0]); b.subVectors(this.lm[17], this.lm[0]); a.cross(b).normalize();
    if (a.z < 0) a.negate();
    this.normal.lerp(a, k).normalize(); // le sceau pivote sans sursaut
    this.roll = Math.atan2(this.lm[9].x - this.lm[0].x, this.lm[9].y - this.lm[0].y);
  }

  update(dt, now) {
    this.quiet += dt; // compté en temps d'affichage : une saccade du rendu ne fait pas perdre la main
    if (this.active && this.quiet > 0.35) { this.active = false; this.hits = 0; }
    this.presence += ((this.active ? 1 : 0) - this.presence) * (1 - Math.exp(-dt * 7));
    if (!this.active) { this.gesture = G.NONE; this.leading = this.ell = false; this.vel.multiplyScalar(Math.exp(-dt * 5)); return; }

    this.prevPalm.copy(this.palm); this.tips.forEach((t, i) => this.prevTips[i].copy(t));
    const oldSize = this.size, speed = this.drift.length();
    // le filtre a déjà lissé : ce suivi ne sert qu'à fondre les corrections entre deux détections
    const follow = 1 - Math.exp(-dt * (22 + 40 * smoothstep(speed, 0.05, 0.6)));
    for (let i = 0; i < 21; i++) this.lm[i].lerp(this.ahead(i, now, b), follow);
    this.measure(1 - Math.exp(-dt * 14));
    a.subVectors(this.palm, this.prevPalm).divideScalar(dt).clampLength(0, 8);
    this.vel.lerp(a, 1 - Math.exp(-dt * 16));
    this.growth += (Math.log(this.size / oldSize) / dt - this.growth) * (1 - Math.exp(-dt * 9));

    // un geste doit tenir un court instant, sur plusieurs images, avant d'être validé
    if (this.pose !== this.candidate) { this.candidate = this.pose; this.candidateTime = 0; }
    this.candidateTime += dt; this.gestureTime += dt;
    // main floue en plein mouvement : on garde plus longtemps le dernier geste sûr
    const hold = this.candidate === G.NONE ? 0.16 + 0.2 * smoothstep(speed, 0.8, 2) : this.candidate === G.OPEN ? 0.05 : 0.08;
    if (this.candidate !== this.gesture && this.candidateTime >= hold && this.votes >= CONFIRM) { this.gesture = this.candidate; this.gestureTime = 0; }
  }
}

// Extension de chaque doigt, de 0 (replié) à 1 (tendu), lissée dans le temps puis lue avec hystérésis.
// Deux indices : le doigt est-il droit (base-bout / longueur), et son bout est-il plus loin du poignet que sa phalange du milieu ?
// Le second distingue bien un vrai poing, dont les doigts paraissent parfois presque droits.
function fingers(p, before, k) {
  return FINGERS.map(([m, q, r, t], f) => {
    const old = before?.[f], straight = p[m].distanceTo(p[t]) / (p[m].distanceTo(p[q]) + p[q].distanceTo(p[r]) + p[r].distanceTo(p[t]) + 1e-6);
    let reach = p[0].distanceTo(p[t]) / (p[0].distanceTo(p[q]) + 1e-6);
    let ext = Math.min(clamp((straight - 0.7) / 0.2, 0, 1), clamp((reach - 1) / 0.16, 0, 1));
    if (old) { ext = old.ext + (ext - old.ext) * k; reach = old.reach + (reach - old.reach) * k; }
    return { ext, reach, up: ext > (old?.up ? 0.4 : 0.55), down: ext < (old?.down ? 0.35 : 0.2) };
  });
}

// Tracé d'un cercle : l'index mène, seul ou avec le majeur. Plus tolérant que le geste « index pointé ».
function indexLeads([, i, m, r, l]) {
  return i.up && !r.up && !l.up || i.reach > 1.08 && [m, r, l].filter(f => f.reach < i.reach - 0.25).length >= 2;
}

// Équerre : pouce et index écartés à angle droit, les autres doigts repliés. Deux équerres forment un cadre.
function isEll(p, [thumb, i, m, r, l]) {
  if (thumb.ext < 0.5 || !i.up || m.up || r.up || l.up) return false;
  a.subVectors(p[4], p[2]).normalize(); b.subVectors(p[8], p[5]).normalize();
  return a.dot(b) < 0.6 && p[4].distanceTo(p[5]) > 0.55 * p[0].distanceTo(p[9])
    && p[4].distanceTo(p[17]) > 1.2 * p[5].distanceTo(p[17]); // pouce vers l'extérieur, pas replié sur la paume
}

function classify(p, [, i, m, r, l], current) {
  const pinch = p[4].distanceTo(p[8]) / (p[0].distanceTo(p[9]) + 1e-6);
  if (pinch < (current === G.PINCH ? 0.42 : 0.26) && [m, r, l].filter(f => !f.down).length >= 2) return G.PINCH;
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
    this.wanted = new URLSearchParams(location.search).get('delegate') === 'CPU' ? 'CPU' : 'GPU'; // le GPU analyse une image environ cinq fois plus vite
    this.inputWidth = 512; this.interval = 1000 / 24; this.busy = false; this.lastSent = 0; this.lastVideoTime = -1;
    this.latest = []; this.pts = [vec21(), vec21()]; this.shapes = [vec21(), vec21()];
  }

  async start(onStatus) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocamera');
    onStatus('Autorise la caméra dans ton navigateur…');
    // 640×480 à 30 i/s : suffisant pour l'image assombrie et bien plus léger que la HD
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' },
    });
    this.stream = stream; this.frameAt = 0;
    this.video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true, playsInline: true });
    // date exacte de chaque image : sans elle, la vitesse et l'avance des mains seraient mesurées de travers
    const v = this.video, stamp = t => { this.frameAt = t; if (this.video === v) v.requestVideoFrameCallback(stamp); };
    v.requestVideoFrameCallback?.(stamp);
    await v.play();
    onStatus('Éveil de la reconnaissance des mains…');
    try {
      try { await this.connect(true); } catch (e) { // certains téléphones refusent le modèle dans un worker : on le fait tourner dans la page
        console.warn(e); this.worker?.terminate(); await this.connect(false);
      }
    } catch (e) { this.stop(); throw e; }
  }

  connect(background) {
    return new Promise((resolve, reject) => {
      const receive = data => {
        if (data.type === 'ready') { this.delegate = data.delegate; this.background = background; resolve(); }
        else if (data.type === 'fatal') reject(new Error(data.message));
        else if (data.type === 'mask') this.onMask?.(data);
        else if (data.type === 'maskError') { console.warn(data.message); this.noMask = true; } // les clones se limitent alors aux effets
        else {
          this.busy = false;
          if (data.type === 'hands') this.receive(data); else console.warn(data.message);
        }
      };
      if (background) {
        this.worker = new Worker(new URL(`./hand-worker.js?delegate=${this.wanted}`, import.meta.url), { type: 'module' });
        this.worker.onerror = e => reject(new Error(e.message || 'worker'));
        this.worker.onmessage = ({ data }) => receive(data);
      } else import('./detector.js').then(async d => {
        this.worker = { postMessage: data => { d.handle(data); }, terminate() {} };
        await d.init(receive, this.wanted);
      }).catch(reject);
    });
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
    if (on.some(h => h.vel.length() > 0.15 || h.gestureTime < 0.5 || h.pose !== h.gesture)) this.movedAt = nowMs;
    const wait = this.segment ? this.interval : !on.length ? 100 : nowMs - (this.movedAt ?? 0) < 700 ? this.interval : Math.max(this.interval, 66);
    if (nowMs - this.lastSent < wait - 9) return;
    this.busy = true; this.lastSent = nowMs; this.lastVideoTime = v.currentTime;
    const at = nowMs - this.frameAt < 100 ? Math.min(nowMs, this.frameAt) : nowMs;
    const k = this.inputWidth / Math.max(v.videoWidth, v.videoHeight); // téléphone tenu debout : l'image est en hauteur
    createImageBitmap(v, { resizeWidth: Math.round(k * v.videoWidth), resizeHeight: Math.round(k * v.videoHeight) }).catch(() => createImageBitmap(v))
      .then(frame => this.worker ? this.worker.postMessage({ frame, time: nowMs, at, segment: this.segment && !this.noMask }, [frame]) : frame.close())
      .catch(() => { this.busy = false; });
  }

  receive({ landmarks, world, sides, at }) {
    // le modèle voit parfois deux fois la même main quand elle bouge vite
    if (landmarks.length > 1) {
      const [p, q] = landmarks, gap = (i, j, r = p) => Math.hypot(r[i].x - j.x, r[i].y - j.y);
      if (gap(9, q[9]) < 0.45 * gap(0, p[9]) && gap(0, q[0]) < 0.45 * gap(0, p[9])) { // on garde la plus sûre
        const k = Math.abs(sides[1]) > Math.abs(sides[0]) ? 1 : 0; landmarks = [landmarks[k]]; world = [world[k]]; sides = [sides[k]];
      }
    }
    const now = performance.now() / 1000, n = Math.min(2, landmarks.length), sx = (2 * this.aspect) / this.cover.x;
    for (let h = 0; h < n; h++) for (let i = 0; i < 21; i++) {
      const l = landmarks[h][i], w = world[h][i];
      const z = -l.z * sx * 0.8, k = (CAMERA_Z - z) / CAMERA_Z; // compense la perspective : reste calé sur l'image
      this.pts[h][i].set((0.5 - l.x) * sx * k, ((0.5 - l.y) * 2 / this.cover.y) * k, z);
      this.shapes[h][i].set(w.x, w.y, w.z);
    }
    this.assign(n, now, at / 1000, sides);
    this.latestAt = performance.now(); // pour l'aperçu du tutoriel
    this.latest = landmarks.slice(0, n).map((points, h) => ({ points, up: fingers(this.shapes[h]).map(f => f.up) }));
  }

  // Associe chaque détection à la main dont la position prévue est la plus proche. Quand deux mains se croisent,
  // la distance ne suffit plus : le côté (gauche ou droite) reconnu par le modèle départage.
  assign(n, now, at, sides) {
    const [A, B] = this.list, P = this.pts;
    const cost = (h, i) => (h.active ? P[i][9].distanceTo(h.ahead(9, at, a)) : 0.9 + (h.index === 0 ? P[i][9].x : -P[i][9].x) * 0.4)
      + 0.3 * Math.max(0, -(h.active ? h.side : h.index ? 1 : -1) * sides[i]);
    const feed = (h, i) => h.feed(P[i], this.shapes[i], now, { at, live: true, side: sides[i] });
    if (n === 2) {
      const swap = cost(A, 1) + cost(B, 0) < cost(A, 0) + cost(B, 1) ? 1 : 0;
      feed(A, swap); feed(B, 1 - swap);
    } else if (n === 1) {
      const on = this.list.filter(h => h.active); // une main déjà suivie garde sa place tant que le déplacement est plausible
      if (on.length === 1 && P[0][9].distanceTo(on[0].ahead(9, at, a)) < 0.25 + FASTEST * clamp(at - on[0].at, 0.008, 0.25)) feed(on[0], 0);
      else feed(cost(A, 0) <= cost(B, 0) ? A : B, 0);
    }
  }

  update(dt, now) { for (const h of this.list) h.update(dt, now); }
}

// ---- Main procédurale : mode souris et démonstration ----
const CURL = {
  open: [0, 0, 0, 0, 0], fist: [1, 1, 1, 1, 1], point: [1, 0, 1, 1, 1], ell: [0, 0, 1, 1, 1], victory: [1, 0, 0, 1, 1], pinch: [0.2, 0.45, 0.12, 0.05, 0],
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
        const L = LENGTHS[f][s], dir = f ? ang : ang + c * 1.5 - (pose === 'ell' ? 0.5 : 0);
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
