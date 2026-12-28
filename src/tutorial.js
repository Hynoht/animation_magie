// Tutoriel : une main animée montre le mouvement, la caméra dit en direct ce qu'elle voit.
import { PuppetHand, G, BONES } from './hands.js';

const NAMES = { none: 'pose non reconnue', open: 'main ouverte', fist: 'poing fermé', pinch: 'pincement', point: 'index pointé', victory: 'deux doigts en V' };
const FINGER = [0, 0, 0, 0, 0, 1, 1, 1, 0, 2, 2, 2, 0, 3, 3, 3, 0, 0, 4, 4, 4]; // os -> doigt
const loop = (t, d) => t % d, mix = (a, b, k) => a + (b - a) * Math.max(0, Math.min(1, k));
const orbit = (t, x, y, r, d) => [x + Math.cos((t / d) * 6.283) * r, y + Math.sin((t / d) * 6.283) * r];

// demo(t) -> [main gauche, main droite], chacune [pose, x, y] ou null
const LESSONS = [
  { id: 'open', name: 'Main ouverte', two: false, steps: [['Montre ta paume à la caméra, doigts écartés', c => c.any(G.OPEN)]],
    demo: t => [null, ['open', Math.sin(t * 1.6) * 0.35, 0]] },
  { id: 'blast', name: 'Explosion', two: false, steps: [['Ferme le poing et tiens une seconde', c => c.powers.some(p => p.charge > 0.45)], ['Rouvre la main d’un coup', () => false]],
    demo: t => [null, [loop(t, 3) < 1.8 ? 'fist' : 'open', 0, 0]] },
  { id: 'portal', name: 'Portail', spell: true, two: false,
    steps: [['Tends l’index, ou l’index et le majeur', c => c.hands.some(h => h.active && h.leading)], ['Trace un cercle grand comme ton visage, sans t’arrêter', () => false]],
    demo: t => [null, ['point', ...orbit(t, 0, -0.25, 0.42, 1.8)]] },
  { id: 'shield', name: 'Boucliers', spell: true, two: true,
    steps: [['Ferme les deux poings', c => c.both(G.FIST)], ['Rapproche-les en laissant quelques centimètres', c => c.spells.fists > 0.1], ['Ouvre les mains', () => false]],
    demo: t => { const s = loop(t, 3.6), x = s < 1.8 ? mix(0.75, 0.27, s / 1) : mix(0.27, 0.65, (s - 1.8) * 2), p = s < 1.8 ? 'fist' : 'open'; return [[p, -x, 0], [p, x, 0]]; } },
  { id: 'time', name: 'Maîtrise du temps', spell: true, two: true,
    steps: [['Ferme un poing et garde-le fermé', c => c.any(G.FIST)], ['Trace un cercle avec l’index de l’autre main', () => false]],
    demo: t => [['fist', -0.7, 0], ['point', ...orbit(t, 0.55, -0.25, 0.36, 1.8)]] },
  { id: 'mirror', name: 'Dimension miroir', spell: true, two: true,
    steps: [['Ouvre les deux mains, bien écartées', c => c.both(G.OPEN) && c.dist > c.size * 2], ['Tourne-les comme un grand volant', () => false]],
    demo: t => { const a = mix(0, 1.5, (loop(t, 2.6) - 0.5) / 1.3); return [['open', -0.75 * Math.cos(a), -0.6 * Math.sin(a)], ['open', 0.75 * Math.cos(a), 0.6 * Math.sin(a)]]; } },
  { id: 'meteors', name: 'Pluie de météores', spell: true, two: true,
    steps: [['Lève les deux mains ouvertes en haut de l’image', c => c.both(G.OPEN) && c.hands.every(h => h.palm.y > 0.12)], ['Abats-les d’un coup sec', () => false]],
    demo: t => { const s = loop(t, 2.4), y = s < 1.4 ? mix(-0.45, 0.5, s / 0.8) : mix(0.5, -0.45, (s - 1.4) / 0.25); return [['open', -0.6, y], ['open', 0.6, y]]; } },
  { id: 'rasengan', name: 'Rasengan', spell: true, two: true, group: 'Naruto',
    steps: [['Ouvre une main, paume vers la caméra', c => c.any(G.OPEN)], ['Tourne l’index de l’autre main juste devant cette paume', c => c.jutsu.ras.left > 0], ['Lance-le d’un geste vif', () => false]],
    demo: t => [['open', -0.2, -0.1], ['point', ...orbit(t, 0.0, -0.45, 0.24, 1.3)]] },
  { id: 'chidori', name: 'Chidori', spell: true, two: false, group: 'Naruto',
    steps: [['Ouvre la main, doigts vers le bas', c => c.jutsu.hold.chidori.some(v => v > 0.1)], ['Garde la pose une demi-seconde', () => false]],
    demo: t => [null, ['open', 0, 0.05, mix(0, 3.14, (loop(t, 2.8) - 0.4) * 2)]] },
  { id: 'clones', name: 'Kage Bunshin (clones)', spell: true, two: true, group: 'Naruto',
    steps: [['Fais un V avec chaque main', c => c.both(G.VICTORY)], ['Rapproche les deux mains', () => false]],
    demo: t => { const x = mix(0.75, 0.3, loop(t, 2.8) - 0.4); return [['victory', -x, 0], ['victory', x, 0]]; } },
  { id: 'army', name: 'Multiclonage (en T)', spell: true, two: true, group: 'Naruto',
    steps: [['Tends l’index et le majeur des deux mains', c => c.hands.every(h => h.active && (h.leading || h.gesture === G.VICTORY))], ['Mets une main debout et l’autre couchée, en T', () => false]],
    demo: t => { const k = mix(0, 1, (loop(t, 3) - 0.5) * 1.5); return [['victory', mix(-0.6, -0.12, k), mix(0, -0.3, k)], ['victory', mix(0.7, 0.2, k), mix(0, 0.34, k), -1.57 * k]]; } },
  { id: 'katon', name: 'Katon (boule de feu)', spell: true, two: true, group: 'Naruto',
    steps: [['Pointe les deux index vers le haut', c => c.both(G.POINT)], ['Rapproche les mains, comme le signe du tigre', () => false]],
    demo: t => { const x = mix(0.75, 0.27, loop(t, 2.8) - 0.4); return [['point', -x, -0.1], ['point', x, -0.1]]; } },
  { id: 'fusion', name: 'Fusion', two: true, steps: [['Ouvre les deux mains', c => c.both(G.OPEN)], ['Rapproche-les, comme pour tenir une balle', () => false]],
    demo: t => { const x = mix(0.8, 0.36, loop(t, 2.6) - 0.3); return [['open', -x, 0], ['open', x, 0]]; } },
  { id: 'form', name: 'Sculpter une forme', two: false, steps: [['Pince le pouce et l’index, les autres doigts ouverts', () => false]],
    demo: t => [null, [loop(t, 2.4) < 0.8 ? 'open' : 'pinch', 0, 0]] },
  { id: 'serpent', name: 'Serpent', two: false, steps: [['Pointe l’index et dessine lentement', () => false]],
    demo: t => [null, ['point', Math.sin(t * 1.4) * 0.6, Math.sin(t * 2.8) * 0.2 - 0.2]] },
  { id: 'switch', name: 'Changer d’élément', two: false, steps: [['Fais un V avec deux doigts, main immobile', () => false]],
    demo: t => [null, [loop(t, 2.4) < 0.8 ? 'open' : 'victory', 0, 0]] },
  { id: 'tornado', name: 'Tornade', two: false, steps: [['Ouvre la main', c => c.any(G.OPEN)], ['Trace de grands cercles, main ouverte', () => false]],
    demo: t => [null, ['open', ...orbit(t, 0, 0, 0.42, 1.8)]] },
];

export class Tutorial {
  // ctx : { hands (Hands), powers, spells, showSpell(id), onClose() }
  constructor(ctx) {
    Object.assign(this, ctx); this.open = false; this.index = 0; this.reached = 0; this.at = 0; this.acc = 0; this.light = 255; this.tick = 0;
    const $ = s => document.querySelector('#tuto ' + s);
    this.el = { root: document.querySelector('#tuto'), pick: $('select'), steps: $('ol'), demo: $('.demo'), live: $('.live'), seen: $('.seen'), next: $('.next'), show: $('.show'), done: $('.done') };
    const groups = {};
    LESSONS.forEach((l, i) => {
      const name = l.group ?? (l.spell ? 'Docteur Strange' : 'Gestes de base');
      groups[name] ??= this.el.pick.appendChild(Object.assign(document.createElement('optgroup'), { label: name }));
      groups[name].append(new Option(l.name, i));
    });
    this.el.pick.onchange = () => { this.go(+this.el.pick.value); this.el.pick.blur(); };
    this.el.next.onclick = () => this.go((this.index + 1) % LESSONS.length);
    this.el.show.onclick = () => this.showSpell(LESSONS[this.index].id);
    $('.close').onclick = () => this.toggle(false);
    this.puppets = [new PuppetHand(-1), new PuppetHand(1)]; this.trails = [[], []];
  }

  toggle(open = !this.open, at) {
    this.open = open; this.el.root.hidden = !open; document.body.classList.toggle('learning', open);
    if (open) this.go(at ?? this.index); else this.onClose();
  }

  go(i) {
    const l = LESSONS[i]; this.index = i; this.reached = 0; this.at = 0; this.won = 0; this.trails = [[], []];
    this.el.pick.value = i; this.el.show.hidden = !l.spell; this.el.done.hidden = true;
    this.el.steps.replaceChildren(...l.steps.map(([text]) => Object.assign(document.createElement('li'), { textContent: text })));
  }

  // Appelé par le jeu quand un pouvoir se déclenche vraiment.
  event(id) {
    if (!this.open || this.won || LESSONS[this.index].id !== id || this.at < 0.8) return;
    this.won = 2.6; this.reached = 9; this.el.done.hidden = false;
  }

  update(dt) {
    if (!this.open || (this.acc += dt) < 1 / 30) return;
    dt = this.acc; this.acc = 0; this.at += dt; this.tick++;
    const l = LESSONS[this.index], H = this.hands.list;
    if (this.won && (this.won -= dt) <= 0) { this.go((this.index + 1) % LESSONS.length); return; }
    const c = { hands: H, powers: this.powers, spells: this.spells, jutsu: this.jutsu, any: g => H.some(h => h.gesture === g), both: g => H.every(h => h.gesture === g),
      dist: H[0].palm.distanceTo(H[1].palm), size: (H[0].size + H[1].size) / 2 };
    if (!this.won && this.reached < l.steps.length) {
      if (l.steps[this.reached][1](c)) { this.reached++; this.idle = 0; }
      else if (this.reached && (this.idle += dt) > 5) this.reached = 0; // trop attendu : on reprend au début
    }
    [...this.el.steps.children].forEach((li, i) => { li.className = i < this.reached ? 'ok' : i === this.reached ? 'now' : ''; });
    this.drawDemo(l, dt); this.drawLive();
    if (this.tick % 5 === 0) { const text = this.advice(l); if (this.el.seen.textContent !== text) this.el.seen.textContent = text; }
  }

  advice(l) {
    const on = this.hands.list.filter(h => h.active), video = !!this.hands.video;
    if (!on.length && video && this.light < 60) return 'Je ne vois pas de main et l’image est sombre. Allume une lampe devant toi.';
    if (!on.length) return video ? 'Je ne vois pas de main. Recule un peu et lève-la dans le cadre.' : 'Déplace la souris.';
    if (on.some(h => h.size > 0.8)) return 'Ta main est trop près. Recule un peu.';
    if (on.some(h => h.size < 0.13)) return 'Ta main est trop loin. Approche-toi.';
    if (l.two && on.length < 2) return 'Je ne vois qu’une main. Montre les deux.';
    if (l.id === 'portal' || l.id === 'time') {
      const k = Math.max(...on.map(h => this.spells.drawing(h.index)));
      if (k > 0.15) return `Continue le cercle : ${Math.round(k * 100)} %`;
      if (l.id === 'portal' && !on.some(h => h.leading)) return 'Tends l’index et replie l’annulaire et l’auriculaire.';
    }
    return 'Je vois : ' + on.map(h => NAMES[h.gesture]).join(' et ') + '.';
  }

  drawDemo(l, dt) {
    const cv = this.el.demo, g = cv.getContext('2d'), W = cv.width, S = cv.height / 2.5, poses = l.demo(this.at);
    g.clearRect(0, 0, W, cv.height); g.lineCap = g.lineJoin = 'round';
    poses.forEach((p, i) => {
      if (!p) return;
      const P = []; this.puppets[i].feed({ feed: pts => pts.forEach(q => P.push([W / 2 + q.x * S, cv.height / 2 - q.y * S])) }, p[0], p[1], p[2], 0.62, p[3] ?? 0, 0, dt, this.at);
      const tip = p[0] === 'point' ? P[8] : P[9], T = this.trails[i]; T.push(tip); if (T.length > 34) T.shift();
      for (let k = 1; k < T.length; k++) { g.strokeStyle = `rgba(255,150,60,${(k / T.length) * 0.85})`; g.lineWidth = 5; g.beginPath(); g.moveTo(...T[k - 1]); g.lineTo(...T[k]); g.stroke(); }
      g.strokeStyle = g.fillStyle = '#f3f1ec'; g.lineWidth = 14; g.beginPath(); [0, 1, 5, 9, 13, 17].forEach((k, j) => (j ? g.lineTo(...P[k]) : g.moveTo(...P[k]))); g.closePath(); g.fill(); g.stroke();
      const line = (color, w) => { g.strokeStyle = color; g.lineWidth = w; for (const [a, b] of BONES) if (b % 4 !== 1 && a) { g.beginPath(); g.moveTo(...P[a]); g.lineTo(...P[b]); g.stroke(); } };
      line('#0c1217', 23); line('#f3f1ec', 17);
    });
  }

  drawLive() {
    const v = this.hands.video, cv = this.el.live; cv.hidden = !v; if (!v || v.readyState < 2) return;
    const g = cv.getContext('2d', { willReadFrequently: true }), W = cv.width, H = cv.height;
    g.save(); g.scale(-1, 1); g.drawImage(v, -W, 0, W, H); g.restore();
    if (this.tick % 30 === 1) { const d = g.getImageData(0, 0, W, H).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 404) { s += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; n++; } this.light = s / n; }
    if (performance.now() - (this.hands.latestAt ?? 0) > 400) return;
    g.lineCap = 'round'; g.lineWidth = 3.5;
    for (const { points, up } of this.hands.latest) BONES.forEach(([a, b], i) => {
      g.strokeStyle = up[FINGER[i]] ? '#ffb04a' : 'rgba(243,241,236,.6)'; g.beginPath(); g.moveTo((1 - points[a].x) * W, points[a].y * H); g.lineTo((1 - points[b].x) * W, points[b].y * H); g.stroke();
    });
  }
}
export const lessonIndex = id => LESSONS.findIndex(l => l.id === id);
