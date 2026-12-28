// Sorts : enchaînements de gestes, le plus souvent à deux mains.
import * as THREE from 'three';
import { NOISE, PALETTE } from './glsl.js';
import { ELEMENTS } from './elements.js';
import { G } from './hands.js';
import { Tracer } from './tracer.js';
import { createMandala, createSigil } from './visuals.js';

export const SPELLS = [
  { id: 'portal',  name: 'Portail' },
  { id: 'shield',  name: 'Boucliers' },
  { id: 'mirror',  name: 'Dimension miroir' },
  { id: 'time',    name: 'Maîtrise du temps' },
  { id: 'meteors', name: 'Pluie de météores' },
];
const FROZEN = 0.07, FASTEST = 1.8, TURN = 0.9; // cours du temps : figé, accéléré ; rotation de la main pour l'atteindre (rad)
const CIRCLING = 0.5;
const TIME_ELEMENT = 5; // teinte émeraude de la palette
const CENTER = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), tmp = new THREE.Vector3();
const ease = (k, dt) => 1 - Math.exp(-k * dt), clamp = THREE.MathUtils.clamp;

function createPortal() {
  const u = { uTime: { value: 0 }, uOpen: { value: 0 }, uE: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vP; uniform float uTime,uOpen; uniform int uE; ${NOISE} ${PALETTE}
      void main(){
        float r=length(vP),a=atan(vP.y,vP.x); if(r>1.58) discard;
        vec2 dir=vP/max(r,1e-3);
        float edge=1.+(vnoise(dir*5.+uTime*2.)-.5)*.07;
        float in_=smoothstep(edge+.01,edge-.03,r); vec3 col=vec3(0.);
        if(in_>0.){ // l'autre monde : tunnel de nuages et d'étoiles filant vers le centre
          float d=.42/(r+.10); vec2 q=dir*1.7; float s=uTime*.55;
          float n=fbm3(vec3(q,d*1.6+s)),m=fbm3(vec3(q*2.+n*2.,d*2.6+s*1.4));
          col=palette(uE,m*m*1.5)*(.05+.95*n*m*m)*smoothstep(-.1,.9,r)+palette(uE,.8)*exp(-r*r*40.)*.45;
          vec2 g=vec2(a/6.2831853*36.,d*3.+uTime*1.3),id=floor(g); id.x=mod(id.x,36.); vec4 h=hash42(id+7.);
          vec2 c=(fract(g)-.2-.6*h.xy)*vec2(1.,.45); col+=vec3(1.6,1.5,1.7)*step(.66,h.z)*exp(-dot(c,c)*190.)*smoothstep(.12,.7,r);
        }
        // couronne d'étincelles qui tourne
        float x=(r-edge); float w=a+uTime*7.;
        float streak=vnoise(vec2(cos(w),sin(w))*13.+x*7.)*vnoise(vec2(cos(w*1.),sin(w))*31.-x*11.);
        vec3 ring=vec3(2.6,1.25,.32)*exp(-x*x*1400.)*.95+vec3(2.,.52,.06)*exp(-abs(x)*13.)*streak*3.+vec3(.55,.13,.015)*exp(-abs(x)*8.)*.22;
        float al=in_*.96; gl_FragColor=vec4((col*in_+ring)*uOpen,al*uOpen);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = -2; mesh.visible = false;
  return { mesh, u };
}

export class Spells {
  // ctx : { scene, hands, powers, blast, wave, bursts, ribbons, onCast, calm, aspect() }
  constructor(ctx) {
    Object.assign(this, ctx);
    this.portalFx = createPortal();
    this.shieldFx = [0, 1].map(() => [createMandala(0), createMandala(0)]);
    this.clockFx = [createSigil(), createSigil()];
    this.scene.add(this.portalFx.mesh, ...this.shieldFx.flat().map(s => s.mesh), ...this.clockFx.map(s => s.mesh));
    this.reset();
  }

  reset() {
    this.now = 0; this.castAt = {};
    this.portal = { x: 0, y: 0, r: 0.5, left: 0, open: 0, speed: 0, elem: 0 };
    this.shield = { left: 0, vis: [0, 0] };
    this.mirror = { left: 0, k: 0 };
    this.time = { on: false, hand: 0, left: 0, k: 0, rate: FROZEN, dial: false, turned: 0, spin: 0 };
    this.meteors = []; this.toDrop = 0; this.dropIn = 0;
    this.fists = 0; this.armedAt = -9; this.wheel = 0; this.angle = null; this.highAt = -9;
    this.index = [0, 1].map(() => new Tracer(5.9, 0.17, 0.6, 0.58)); this.palm = [0, 1].map(() => new Tracer(5.4, 0.13, 0.7)); this.fed = [0, 0];
  }

  get timeScale() { return 1 + (this.time.rate - 1) * this.time.k; }
  ready(id, wait = 2) { return this.now - (this.castAt[id] ?? -99) > wait; }

  cast(id, o = {}) {
    this.castAt[id] = this.now;
    const [A, B] = this.hands, e = this.powers[o.hand ?? 0].elem;
    if (id === 'portal') Object.assign(this.portal, { x: o.x ?? 0, y: o.y ?? 0, r: clamp(o.r ?? 0.55, 0.38, 0.72), left: 14, elem: e });
    if (id === 'shield') { this.shield.left = 14; for (const h of [A, B]) if (h.active) this.wave(h.palm, 0.45, this.powers[h.index].elem); }
    if (id === 'mirror') this.mirror.left = this.mirror.left > 0 ? 0 : 10; // refaire le geste referme la dimension
    if (id === 'time') Object.assign(this.time, { on: true, hand: o.hand ?? 0, left: 9, rate: FROZEN, dial: false, turned: 0, free: !!o.free });
    if (id === 'meteors') { this.toDrop = 16; this.dropIn = 0; }
    this.onCast(id);
  }

  get armed() { return this.now - this.armedAt < 1.6; }

  // Un vrai cercle est en cours (environ un demi-tour) : avant cela, un doigt visible ne montre rien.
  circling(i) { return this.index[i].progress > CIRCLING; }

  // Cadran : l'autre main, ouverte, tourne comme un bouton. Dans le sens des aiguilles d'une montre le temps ralentit
  // jusqu'à se figer, dans l'autre il accélère un peu ; main droite, il s'écoule normalement.
  turnDial(dt) {
    const T = this.time, h = this.hands[T.free && !this.hands[1 - T.hand].active ? T.hand : 1 - T.hand];
    if (!h.active || h.gesture !== G.OPEN || Math.abs(h.roll) > 2) { T.turned = 0; return; } // main fermée ou absente : le réglage reste
    T.turned = Math.abs(h.roll) > 0.35 ? T.turned + dt : 0;
    if (!T.dial && T.turned < 0.2) return; // le temps reste figé tant que la main n'a pas vraiment tourné
    T.dial = true; T.left = Math.max(T.left, 6);
    const a = clamp(h.roll / TURN, -1, 1), k = Math.sign(a) * clamp((Math.abs(a) - 0.15) / 0.85, 0, 1);
    T.rate += ((k > 0 ? 1 - (1 - FROZEN) * k : 1 - (FASTEST - 1) * k) - T.rate) * ease(8, dt);
    this.onDial?.(h.index, T.rate);
  }

  // Avancement du cercle en cours, de 0 à 1.
  drawing(i) { return this.index[i].progress; }

  // Suit les positions brutes de chaque main : index pour les sorts, paume ouverte pour la tornade.
  trackCircles() {
    this.hands.forEach((h, i) => {
      const fresh = h.active && h.fed !== this.fed[i]; this.fed[i] = h.fed;
      if (fresh) {
        this.index[i].push(h.raw[8].x, h.raw[8].y, h.leading && h.pose !== G.OPEN && h.pose !== G.FIST ? 1 : 0, this.now);
        this.palm[i].push(h.raw[9].x, h.raw[9].y, h.pose === G.OPEN ? 1 : 0, this.now);
      }
      for (const t of [this.index[i], this.palm[i]]) if (fresh || t.progress) t.measure(this.now); // rien de neuf : rien à recalculer
    });
  }

  // Cercle main ouverte : renvoie son centre, une seule fois.
  openCircle(i) {
    const t = this.palm[i]; if (t.progress < 1) return null;
    const at = { x: t.x, y: t.y }; t.clear(); return at;
  }

  detect(dt) {
    this.trackCircles();
    const [A, B] = this.hands, both = A.active && B.active, dist = A.palm.distanceTo(B.palm), size = (A.size + B.size) / 2;
    for (const h of this.hands) if (this.index[h.index].progress >= 1) {
      const o = this.hands[1 - h.index], { x, y, r } = this.index[h.index]; this.index[h.index].clear();
      if (this.onCircle?.(h, o, { x, y, r })) continue;
      if (o.active && o.gesture === G.FIST) { if (!this.time.on && this.ready('time')) this.cast('time', { hand: o.index }); }
      else if (this.ready('portal')) this.cast('portal', { hand: h.index, x, y, r: r * 1.15 });
    }
    // poings joints : le sort est armé. Ouvrir les mains dresse les boucliers, écarter les poings fermés tend le lasso
    this.fists = both && A.gesture === G.FIST && B.gesture === G.FIST && dist < size * 2.5 && !this.busy?.() ? this.fists + dt : Math.max(0, this.fists - 2 * dt);
    if (this.fists > 0.25) this.armedAt = this.now;
    if (both && this.armed) {
      if (A.gesture === G.OPEN && B.gesture === G.OPEN && this.ready('shield', 2)) { this.fists = 0; this.armedAt = -9; this.cast('shield'); }
      else if (A.gesture === G.FIST && B.gesture === G.FIST && dist > size * 3.3) { this.fists = 0; this.armedAt = -9; this.onPull?.(); }
    }
    // volant : la droite qui relie les deux mains ouvertes tourne d'un bon quart de tour
    const flat = both && A.gesture === G.OPEN && B.gesture === G.OPEN;
    if (flat && dist > size * 2 && (this.angle === null || Math.min(A.vel.length(), B.vel.length()) > 0.12)) {
      const a = Math.atan2(B.palm.y - A.palm.y, B.palm.x - A.palm.x);
      if (this.angle !== null) this.wheel += clamp(Math.atan2(Math.sin(a - this.angle), Math.cos(a - this.angle)), -0.5, 0.5);
      this.angle = a; this.wheel *= Math.exp(-dt * 0.35);
      if (Math.abs(this.wheel) > 1.2 && this.ready('mirror', 2.5)) { this.wheel = 0; this.cast('mirror'); }
    } else { this.angle = null; this.wheel = 0; }
    // mains levées puis abattues
    if (flat && A.palm.y > 0.12 && B.palm.y > 0.12) this.highAt = this.now;
    if (flat && this.now - this.highAt < 0.6 && A.vel.y < -1.3 && B.vel.y < -1.3 && this.ready('meteors', 4)) this.cast('meteors');
  }

  update(dt, fx) {
    this.now += dt; this.detect(dt);
    const P = this.portal, T = this.time, S = this.shield, M = this.mirror;
    P.left = Math.max(0, P.left - dt);
    if (P.left > 0) { P.speed = (P.speed + (1 - P.open) * 45 * dt) / (1 + 9 * dt); P.open += P.speed * dt; } // s'ouvre avec un léger rebond
    else { P.speed = 0; P.open -= P.open * ease(6, dt); }
    S.left = Math.max(0, S.left - dt); M.left = Math.max(0, M.left - dt); M.k += ((M.left > 0 ? 1 : 0) - M.k) * ease(2.2, dt);
    // le temps reste figé tant que le poing est fermé
    if (T.on) { const h = this.hands[T.hand]; T.left -= dt; if (T.left <= 0 || (!T.free && (!h.active || h.gesture === G.OPEN))) T.on = false; }
    if (T.on) this.turnDial(dt);
    T.spin += dt * (T.dial ? T.rate * 1.6 : 0.8); // les horloges tournent au rythme choisi
    T.k += ((T.on ? 1 : 0) - T.k) * ease(T.on ? 5 : 12, dt);

    // météores : ils sortent du portail s'il est ouvert
    if (this.toDrop > 0 && (this.dropIn -= dt * this.timeScale) <= 0 && this.meteors.length < 6) {
      this.dropIn = 0.16 + Math.random() * 0.16; const n = this.toDrop--, w = this.aspect(), from = P.open > 0.5;
      const x = from ? P.x : (Math.random() * 1.7 - 0.5) * w, y = from ? P.y : 1.15;
      const tx = from ? (Math.random() * 2 - 1) * w * 0.9 : x - 0.55 - Math.random() * 0.4, ty = -0.6 - Math.random() * 0.35, L = Math.hypot(tx - x, ty - y), v = 2.3 + Math.random();
      this.meteors.push({ x, y, px: x, py: y, vx: (tx - x) / L * v, vy: (ty - y) / L * v, left: L / v, elem: this.powers[n % 2].elem, size: 0.7 + Math.random() * 0.6 });
    }
    const md = dt * this.timeScale;
    for (const m of this.meteors) {
      m.px = m.x; m.py = m.y; m.x += m.vx * md; m.y += m.vy * md; m.left -= md;
      const c = ELEMENTS[m.elem].light, l = 0.16 * m.size;
      const at = d => ({ x: m.x - m.vx * l * d, y: m.y - m.vy * l * d, z: 0 });
      for (let k = 0; k < 7; k++) { // traînée effilée : tête blanche, queue couleur de l'élément
        const f = 1 - k / 7, hot = f * f * f * 1.1;
        this.ribbons.streak(at(k / 7 * 1.8), at((k + 1) / 7 * 1.8), 0.13 * m.size * f, c.map(v => v * 1.9 * f + hot));
      }
      if (m.left <= 0) this.blast(tmp.set(m.x, m.y, 0), 0.22 * m.size, m.elem);
    }
    this.meteors = this.meteors.filter(m => m.left > 0);

    // visuels
    const p = this.portalFx; p.mesh.visible = P.open > 0.02; p.mesh.position.set(P.x, P.y, -0.02);
    p.mesh.scale.setScalar(Math.max(0.001, P.r * P.open)); p.u.uTime.value = fx; p.u.uOpen.value = Math.min(1, P.open * 1.6); p.u.uE.value = P.elem;
    this.hands.forEach((h, i) => {
      const on = S.left > 0 && h.active && h.gesture !== G.FIST && h.gesture !== G.POINT ? 1 : 0; S.vis[i] += (on - S.vis[i]) * ease(on ? 5 : 9, dt);
      this.shieldFx[i].forEach((s, k) => this.placeSigil(s, h.palm, h.normal, h.size * (k ? 1.3 : 2.7) * (0.6 + 0.4 * S.vis[i]), h.size * (k ? 0.75 : 0.35), S.vis[i], this.powers[i].elem, fx * (k ? -1.3 : 0.7)));
    });
    const h = this.hands[T.hand];
    this.clockFx.forEach((s, k) => {
      const a = fx * 0.3 + T.spin; tmp.set(Math.sin(a) * 0.75 * (k ? -1 : 0.35), k ? 0.75 : 0.2, 0.75).normalize();
      this.placeSigil(s, T.free ? CENTER : h.palm, tmp.clone(), (T.free ? 0.3 : h.size) * (k ? 1.7 : 2.3), 0, T.k, TIME_ELEMENT, T.spin * (k ? -1.9 : 1));
    });
  }

  placeSigil(s, at, normal, scale, lift, vis, elem, t) {
    s.mesh.visible = vis > 0.02; s.u.uI.value = vis; if (s.u.uE) s.u.uE.value = elem; s.u.uTime.value = t;
    s.mesh.position.copy(at).addScaledVector(normal, lift); s.mesh.quaternion.setFromUnitVectors(Z, normal); s.mesh.scale.setScalar(scale);
  }

  splats(out, ink) {
    this.hands.forEach((h, i) => { if (this.shield.vis[i] > 0.3) out.push({ x: h.palm.x, y: h.palm.y, radius: h.size * 1.9, radial: 9, swirl: 14, ink: ink(this.powers[i].elem, 0.25) }); });
    for (const m of this.meteors) out.push({ x: m.x, y: m.y, px: m.px, py: m.py, vx: m.vx * 0.5, vy: m.vy * 0.5, radius: 0.085 * m.size, ink: ink(m.elem, 7) });
    if (this.portal.open > 0.2) { const a = this.now * 5, P = this.portal, r = P.r * P.open;
      out.push({ x: P.x + Math.cos(a) * r, y: P.y + Math.sin(a) * r, vx: -Math.sin(a) * 1.6, vy: Math.cos(a) * 1.6, radius: 0.1, ink: [0.8, 0, 0, 0] }); }
  }
}
