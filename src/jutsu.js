// Jutsus : signes de mains tenus un instant, ou index qui tourne au-dessus de la paume.
import * as THREE from 'three';
import { NOISE, PALETTE } from './glsl.js';
import { FIRE, WATER, AIR, BOLT, ELEMENTS } from './elements.js';
import { G } from './hands.js';
import { createOrb } from './visuals.js';

export const JUTSU = [
  { id: 'rasengan', name: 'Rasengan', key: 'r' },
  { id: 'chidori',  name: 'Chidori', key: 'c' },
  { id: 'clones',   name: 'Kage Bunshin', key: 'b' },
  { id: 'army',     name: 'Tajuu Kage Bunshin', key: 't' },
  { id: 'katon',    name: 'Katon, boule de feu', key: 'k' },
];
const tmp = new THREE.Vector3();
const ease = (k, dt) => 1 - Math.exp(-k * dt), clamp = THREE.MathUtils.clamp;

// Spirale de chakra ; avec le vent, quatre lames de Rasenshuriken.
function createSwirl() {
  const u = { uTime: { value: 0 }, uI: { value: 0 }, uBlades: { value: 0 }, uE: { value: WATER } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4), new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vP; uniform float uTime,uI,uBlades; uniform int uE; ${NOISE} ${PALETTE}
      void main(){
        float r=length(vP),a=atan(vP.y,vP.x); if(r>3.2) discard; vec3 col=vec3(0.);
        for(int i=0;i<3;i++){ float f=float(i),s=sin(a*(2.+f)+r*(7.-f*2.)-uTime*(15.+f*5.));
          float n=vnoise(vec2(r*6.+f*9.,a*2.+f)); col+=palette(uE,.75)*pow(max(s,0.),14.)*(.4+n)*smoothstep(1.32,.75,r)*smoothstep(.05,.3,r)*.42; }
        col+=palette(uE,.95)*exp(-pow((r-1.04)*15.,2.))*.3+palette(uE,.5)*exp(-max(r-1.,0.)*4.5)*step(1.,r)*.35;
        if(uBlades>.01){ float w=a-uTime*17.+r*.55; float b=abs(mod(w,1.5708)-.7854); // distance angulaire à la lame
          float tip=smoothstep(3.1,1.,r),width=.62*tip*tip*smoothstep(.7,1.2,r)+.004;
          float blade=smoothstep(width,width*.35,b)*smoothstep(3.05,2.6,r)*smoothstep(.75,1.1,r);
          col+=(palette(2,.7)*.55+palette(uE,.8)*.35)*blade*uBlades*(.7+.5*vnoise(vec2(r*8.-uTime*9.,w*4.)));
          col+=palette(2,.55)*exp(-pow((r-2.75)*9.,2.))*.25*uBlades; }
        gl_FragColor=vec4(col*uI,1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false;
  return { mesh, u };
}

export class Jutsu {
  // ctx : { scene, hands, powers, spells, ribbons, blast, wave, setElement, onCast, chirp }
  constructor(ctx) {
    Object.assign(this, ctx);
    this.core = createOrb(); this.swirl = createSwirl(); this.fire = createOrb();
    this.scene.add(this.core.mesh, this.swirl.mesh, this.fire.mesh);
    this.reset();
  }

  reset() {
    this.now = 0; this.castAt = {}; this.hold = { chidori: [0, 0], clones: 0, katon: 0, army: 0, cross: 0 }; this.crossAt = -9;
    this.ras = { left: 0, hand: 0, k: 0, flying: false, wind: false, at: new THREE.Vector3(), vel: new THREE.Vector3(), r: 0.2 };
    this.chi = { left: 0, hand: 0, k: 0, next: 0, note: 0 };
    this.clone = { left: 0, k: 0, x: 0, smoke: 0, army: false, age: 0 };
    this.kat = { left: 0, k: 0, at: new THREE.Vector3(), r: 0.1 };
  }

  ready(id, wait) { return this.now - (this.castAt[id] ?? -99) > wait; }
  holds(i) { return this.ras.left > 0 && !this.ras.flying && this.ras.hand === i; } // cette main porte le Rasengan
  get busy() { return this.ras.left > 0 || this.kat.left > 0 || this.hold.katon > 0.1 || this.hold.clones > 0.1 || this.hold.army > 0.03; }

  cast(id, o = {}) {
    this.castAt[id] = this.now; const i = o.hand ?? 0, h = this.hands[i];
    if (id === 'rasengan') {
      const wind = this.powers[i].elem === AIR; if (!wind) this.setElement(i, WATER);
      Object.assign(this.ras, { left: 12, hand: i, flying: false, wind }); this.ras.at.copy(h.palm);
    }
    if (id === 'chidori') { this.setElement(i, BOLT); Object.assign(this.chi, { left: 8, hand: i, next: 0 }); this.wave(h.palm, 0.5, BOLT); }
    if (id === 'clones' || id === 'army') { const on = this.hands.filter(x => x.active); this.clone.x = on.length ? clamp(on.reduce((s, x) => s + x.palm.x, 0) / on.length, -0.45, 0.45) : 0; Object.assign(this.clone, { army: id === 'army', left: id === 'army' ? 15 : 11, smoke: id === 'army' ? 1.3 : 0.4, age: 0 }); }
    if (id === 'katon') { this.setElement(0, FIRE); this.setElement(1, FIRE); this.kat.left = 3.4; this.kat.r = 0.05; this.kat.at.set(...(o.at ?? [0, 0, 0])); }
    this.onCast(id === 'rasengan' && this.ras.wind ? 'rasenshuriken' : id, id);
  }

  // Cercle de l'index près de l'autre paume ouverte. Renvoie true si le cercle a servi ici.
  circle(h, o, c) {
    if (!o.active || (o.gesture !== G.OPEN && o.gesture !== G.NONE) || Math.hypot(c.x - o.palm.x, c.y - o.palm.y) > o.size * 2.2) return false;
    if (this.ras.left <= 0) this.cast('rasengan', { hand: o.index });
    return true;
  }

  // Signe en T (ou en croix) : même pose des deux mains, l'une verticale, l'autre à l'horizontale.
  crossed(A, B) {
    if (!A.active || !B.active || A.palm.distanceTo(B.palm) > (A.size + B.size) * 1.65) return false;
    const pointing = h => h.gesture === G.VICTORY || h.gesture === G.POINT || (h.leading && h.gesture !== G.OPEN);
    if (!(pointing(A) && pointing(B)) && !(A.gesture === G.OPEN && B.gesture === G.OPEN)) return false;
    const dir = h => { const [p, q] = h.gesture === G.OPEN ? [0, 12] : [5, 8]; return [Math.abs(h.lm[q].x - h.lm[p].x), h.lm[q].y - h.lm[p].y]; };
    const up = ([x, y]) => y > 1.3 * x, flat = ([x, y]) => x > 1.3 * Math.abs(y), a = dir(A), b = dir(B);
    return (up(a) && flat(b)) || (flat(a) && up(b));
  }

  detect(dt) {
    const [A, B] = this.hands, both = A.active && B.active, near = both && A.palm.distanceTo(B.palm) < (A.size + B.size) / 2 * 2.7;
    const keep = (v, on) => clamp(v + (on ? dt : -2 * dt), 0, 1), H = this.hold; // une image mal lue ne remet pas à zéro
    // une main cache souvent l'autre au moment du croisement : on garde le signe en mémoire un court instant
    const cross = this.crossed(A, B); H.cross = keep(H.cross, cross); if (cross && H.cross > 0.1) this.crossAt = this.now;
    H.army = keep(H.army, cross || (this.now - this.crossAt < 0.5 && (A.active || B.active)));
    if (H.army > 0.35 && this.ready('army', 4)) { H.army = H.clones = 0; this.crossAt = -9; this.cast('army'); }
    H.clones = keep(H.clones, near && !cross && A.gesture === G.VICTORY && B.gesture === G.VICTORY);
    H.katon = keep(H.katon, near && !cross && A.gesture === G.POINT && B.gesture === G.POINT);
    if (H.clones > 0.35 && this.ready('clones', 3)) this.cast('clones');
    if (H.katon > 0.4 && this.ready('katon', 5)) this.cast('katon', { at: [(A.palm.x + B.palm.x) / 2, (A.palm.y + B.palm.y) / 2 + A.size * 0.8, 0.1] });
    this.hands.forEach((h, i) => { // doigts vers le bas
      const down = h.active && h.lm[0].y - h.lm[9].y > 0.7 * Math.hypot(h.lm[0].x - h.lm[9].x, h.lm[0].y - h.lm[9].y);
      H.chidori[i] = keep(H.chidori[i], down && h.palm.y > -0.8 && (h.gesture === G.OPEN || h.gesture === G.NONE));
      if (H.chidori[i] > 0.6 && this.chi.left <= 0 && this.ready('chidori', 3)) this.cast('chidori', { hand: i });
    });
  }

  update(dt) {
    this.now += dt; this.detect(dt);
    const R = this.ras, C = this.chi, K = this.kat, D = this.clone;

    // --- Rasengan : porté dans la paume, lancé d'un geste vif
    if (R.left > 0) {
      const h = this.hands[R.hand]; R.left -= dt;
      if (!R.flying) {
        if (h.active) {
          R.at.lerp(tmp.copy(h.palm).addScaledVector(h.normal, h.size * 0.5), ease(20, dt)); R.r = h.size * (R.wind ? 0.72 : 0.85);
          const speed = Math.hypot(h.vel.x, h.vel.y);
          if (R.k > 0.8 && (speed > 2.1 || h.growth > 1.7)) { // poussé vers la caméra, ou jeté sur le côté
            R.flying = true; R.left = 0.75; R.vel.set(h.vel.x, h.vel.y, 0).clampLength(0, 3).multiplyScalar(0.8); R.vel.z = speed > 2.1 ? 0.1 : 1.3;
          }
        } else if (R.k < 0.05 || !h.active && this.now - h.seenAt > 1) R.left = 0;
        if (h.active) h.seenAt = this.now;
      } else { R.at.addScaledVector(R.vel, dt); R.r *= 1 + dt * 0.9; }
      if (R.left <= 0 && R.k > 0.3) { R.left = 0; this.blast(R.at, R.flying ? 1.25 : 0.5, R.wind ? AIR : WATER); R.k = 0; }
    }
    R.k += ((R.left > 0 ? 1 : 0) - R.k) * ease(3.2, dt);
    const show = R.k > 0.02, e = R.wind ? AIR : WATER;
    this.core.mesh.visible = this.swirl.mesh.visible = show;
    if (show) {
      const s = R.r * (0.3 + 0.7 * R.k) * (1 + 0.03 * Math.sin(this.now * 40));
      this.core.mesh.position.copy(R.at); this.core.mesh.scale.setScalar(s * 0.92);
      this.core.u.uTime.value = this.now * 5; this.core.u.uA.value = WATER; this.core.u.uB.value = e; this.core.u.uPower.value = R.k * 0.3;
      this.swirl.mesh.position.copy(R.at); this.swirl.mesh.scale.setScalar(s); this.swirl.mesh.rotation.set(R.wind ? -0.95 : 0, R.wind ? 0.25 : 0, 0);
      this.swirl.u.uTime.value = this.now; this.swirl.u.uI.value = R.k; this.swirl.u.uBlades.value = R.wind ? R.k : 0; this.swirl.u.uE.value = WATER;
    }

    // --- Chidori : gerbe d'éclairs et cri des mille oiseaux
    const c = this.hands[C.hand]; C.left = Math.max(0, C.left - dt);
    if (C.left > 0 && !c.active && this.now - (c.seenAt ?? this.now) > 1) C.left = 0;
    if (c.active) c.seenAt = this.now;
    C.k += ((C.left > 0 && c.active ? 1 : 0) - C.k) * ease(6, dt);
    if (C.k > 0.3 && (C.next -= dt) <= 0) {
      C.next = 0.035; const s = c.size, P = c.palm, v = c.vel;
      for (let n = 0; n < 2; n++) {
        const a = Math.random() * 6.283, l = s * (1.3 + Math.random() * 2.2), t = c.tips[Math.floor(Math.random() * 5)];
        this.ribbons.bolt(n ? t : P, { x: P.x + Math.cos(a) * l - v.x * 0.14, y: P.y + Math.sin(a) * l - v.y * 0.14, z: P.z + (Math.random() - 0.3) * s }, { width: s * 0.11, jag: 0.24, forks: 1, power: 1.1, color: [0.75, 0.95, 2.5] });
      }
      if ((C.note += 0.035) > 0.07) { C.note = 0; this.chirp(); }
    }

    // --- Clones et fumée
    D.age += dt; D.left = Math.max(0, D.left - dt); if (D.left > 0 && D.left < 0.25 && D.smoke <= 0) D.smoke = 0.35;
    D.smoke -= dt; D.k += ((D.left > 0.15 ? 1 : 0) - D.k) * ease(D.left > 0.15 ? 5 : 14, dt);

    // --- Katon : la boule enfle puis explose
    if (K.left > 0) {
      K.left -= dt; const t = 3.4 - K.left; K.r += (clamp((t - 0.35) * 0.36, 0.05, 0.62) - K.r) * ease(6, dt); K.at.y += dt * 0.05;
      if (K.left <= 0) { this.blast(K.at, 0.95, FIRE); K.k = 0; }
    }
    K.k += ((K.left > 0 ? 1 : 0) - K.k) * ease(5, dt);
    const f = this.fire; f.mesh.visible = K.left > 0; f.mesh.position.copy(K.at); f.mesh.scale.setScalar(K.r);
    f.u.uTime.value = this.now * 1.6; f.u.uA.value = f.u.uB.value = FIRE; f.u.uPower.value = K.k * 0.42;
  }

  splats(out, aspect) {
    const { ras: R, kat: K, clone: D } = this;
    if (R.k > 0.3) out.push({ x: R.at.x, y: R.at.y, vx: R.flying ? R.vel.x : 0, vy: R.flying ? R.vel.y : 0, radius: R.r * 1.7, swirl: 60 * R.k, radial: 3, ink: R.wind ? [0, 0, 0.9, 0] : [0, 0.03, 0.22, 0] });
    if (K.left > 0) {
      out.push({ x: K.at.x, y: K.at.y, radius: K.r * 1.25, radial: 14, ink: [0.9, 0, 0, 0] });
      for (let i = 0; i < 3; i++) { const a = this.now * 5 + i * 2.1; out.push({ x: K.at.x + Math.cos(a) * K.r, y: K.at.y + Math.sin(a) * K.r, vx: -Math.sin(a) * 1.5, vy: Math.cos(a) * 1.5 + 0.8, radius: K.r * 0.38, ink: [2.3, 0, 0, 0] }); }
    }
    if (D.smoke > 0 && D.army) for (let n = 0; n < 5; n++) out.push({ x: (Math.random() * 2 - 1) * aspect, y: -0.9 + Math.random() * 1.1, radius: 0.13 + Math.random() * 0.12, radial: 22, ink: [0, 0, 11, 0] });
    else if (D.smoke > 0) for (const s of [-1, 0, 1]) for (const y of [-0.6, 0.1]) out.push({ x: D.x + s * 0.66 * aspect * (s ? 1 : 0), y, radius: 0.34, radial: 16, ink: [0, 0, s ? 7 : 2, 0] });
  }

  // Lumière portée sur la webcam par le jutsu le plus fort.
  light() {
    const K = this.kat, R = this.ras, C = this.chi, c = this.hands[C.hand];
    if (K.left > 0) return [K.at, K.k * (0.6 + K.r * 1.2), ELEMENTS[FIRE].light];
    if (R.k > 0.05) return [R.at, R.k * 1.1, ELEMENTS[WATER].light];
    if (C.k > 0.05) return [c.palm, C.k * (0.7 + 0.5 * Math.random()), ELEMENTS[BOLT].light];
    return null;
  }
}
