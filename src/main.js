import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ELEMENTS, FORMS, FIRE, WATER, AIR, BOLT } from './elements.js';
import { Hands, PuppetHand, G, CAMERA_Z } from './hands.js';
import { Fluid } from './fluid.js';
import { Particles, MODE, ROPE } from './particles.js';
import { createBackdrop, createOrb, createSigil, Ribbons, FinalShader } from './visuals.js';
import { Spells, SPELLS } from './spells.js';
import { Sorcery, ARTS } from './sorcery.js';
import { Tutorial, lessonIndex } from './tutorial.js';
import { Sound } from './audio.js';
import { countVisit } from './visit.js';

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = THREE.MathUtils.clamp, ease = (k, dt) => 1 - Math.exp(-k * dt);

// ---------------------------------------------------------------- Qualité
const QUALITY = [
  { name: 'Éco',       particles: 112, simH: 80,  dyeH: 200, pressure: 8,  maxH: 480,  fps: 30, detect: 15 },
  { name: 'Équilibré', particles: 160, simH: 112, dyeH: 288, pressure: 10, maxH: 648,  fps: 60, detect: 30 },
  { name: 'Maximum',   particles: 256, simH: 160, dyeH: 432, pressure: 16, maxH: 1080, fps: 60, detect: 30 },
];
const phone = matchMedia('(pointer: coarse) and (hover: none)').matches;
let level = phone ? 0 : 1;
try { level = clamp(+(params.get('q') ?? localStorage.getItem('qualite') ?? level) || 0, 0, 2); } catch { /* stockage bloqué */ }
let scale = 1; // réduction automatique de la résolution si la machine peine

// ---------------------------------------------------------------- Scène
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('#stage'), antialias: false, depth: false, stencil: false, powerPreference: 'default' });
} catch {
  $('#status').textContent = 'WebGL 2 est indisponible : active l’accélération matérielle de ton navigateur.';
  throw new Error('WebGL indisponible');
}
renderer.extensions.has('EXT_color_buffer_float'); renderer.extensions.has('OES_texture_float_linear');
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
renderer.setClearColor(0x000000, 1);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.05, 20);
camera.position.z = CAMERA_Z;

const backdrop = createBackdrop(), ribbons = new Ribbons();
const orbs = [createOrb(), createOrb(), createOrb()], sigils = [createSigil(), createSigil()]; // orbe 2 = fusion
scene.add(backdrop.mesh, ribbons.mesh, ...orbs.map(o => o.mesh), ...sigils.map(s => s.mesh));

const composer = new EffectComposer(renderer);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.62, 0.55, 0.85), final = new ShaderPass(FinalShader);
composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(final); composer.addPass(new OutputPass());

let fluid, particles, aspect = 1;
const hands = new Hands(), sound = new Sound();

function applyQuality() {
  const q = QUALITY[level];
  fluid?.dispose(); particles?.dispose();
  fluid = new Fluid(renderer, innerWidth / innerHeight, q);
  particles = new Particles(renderer, q.particles); scene.add(particles.points);
  hands.interval = 1000 / q.detect;
  $('#quality').textContent = q.name;
  resize();
}

function resize() {
  const next = innerWidth / Math.max(1, innerHeight), reshape = Math.abs(next - fluid.splat.uAspect.value) > 1e-3;
  aspect = next; camera.aspect = aspect; camera.updateProjectionMatrix();
  const ratio = Math.min(devicePixelRatio, QUALITY[level].maxH / innerHeight) * scale;
  renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(ratio); composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth * ratio * 0.5, innerHeight * ratio * 0.5); // halo calculé au quart de résolution
  if (reshape) fluid.resize(aspect);
  hands.layout(aspect);
  backdrop.u.uAspect.value = aspect; backdrop.u.uCover.value.copy(hands.cover);
  backdrop.u.uPx.value.set(1.5 / fluid.dye[0].width, 1.5 / fluid.dye[0].height);
  particles.u.uAspect.value = aspect; particles.draw.uH.value = innerHeight * ratio;
}

function setQuality(n, manual) {
  level = n; scale = 1; applyQuality();
  if (manual) { try { localStorage.setItem('qualite', n); } catch { /* stockage bloqué */ } }
  toast(`Qualité : ${QUALITY[n].name}`);
}

// ---------------------------------------------------------------- État des pouvoirs
const newPower = elem => ({
  elem, charge: 0, fistAt: -9, fistPos: new THREE.Vector3(), form: -1, formScale: 0, victory: 0, switched: false,
  tornadoAt: -9, pushAt: -9, rope: Array.from({ length: ROPE }, () => new THREE.Vector3()),
  roped: false, last: G.NONE, spark: 0, mode: MODE.NONE,
});
const powers = [newPower(FIRE), newPower(WATER)];
const fusion = { on: false, t: 0, charge: 0, near: 0, pos: new THREE.Vector3(), radius: 0, vis: 0 };
const tornados = [0, 1].map(() => ({ x: 0, y: -1, vx: 0, left: 0, strength: 0, elem: AIR }));
const waves = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, age: 9, power: 0, elem: 0 }));
const bursts = []; // impulsions encore injectées dans le fluide
let fx = 0; // temps des effets, ralenti par la maîtrise du temps
let waveSlot = 0, blastSlot = 0, shake = 0, aberration = 0, mode = 'demo', lastHandAt = 0, time = 0;
const mid = new THREE.Vector3(), tmp = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

function wave(pos, power, elem) {
  Object.assign(waves[waveSlot++ % 4], { x: pos.x, y: pos.y, age: 0, power: power * (calm ? 0.5 : 1), elem });
}

function blast(pos, power, elem, elemB = elem) {
  particles.u.uBlast.value[blastSlot++ % 2].set(pos.x, pos.y, pos.z, 2.5 + 7 * power);
  bursts.push({ x: pos.x, y: pos.y, left: 0.14, power, elem, elemB });
  wave(pos, 0.4 + power * 0.9, elem);
  if (power > 0.6) wave(pos, power * 0.6, elemB);
  shake = Math.max(shake, calm ? 0 : power); aberration = Math.max(aberration, power);
  if (elem === BOLT || elemB === BOLT) for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5, l = 0.5 + power * 1.1;
    ribbons.bolt(pos, tmp.set(pos.x + Math.cos(a) * l, pos.y + Math.sin(a) * l, pos.z + Math.random() * 0.4), { life: 0.28, width: 0.05, power: 0.9 });
  }
  if (mode !== 'demo') sound.boom(0.35 + power * 0.65);
}

function setElement(i, e) {
  const p = powers[i]; if (p.elem === e) return;
  p.elem = e; updateDock();
  if (mode !== 'demo') { sound.chime(e); label(i, ELEMENTS[e].name); }
}

const spells = new Spells({
  scene, hands: hands.list, powers, wave, blast, ribbons, aspect: () => aspect,
  onCast(id) { castAt = time; if (mode !== 'demo') { toast(SPELLS.find(s => s.id === id).name); sound.boom(0.55); sound.chime(4); } coach(id); },
});

const sorcery = new Sorcery({
  scene, hands: hands.list, powers, spells, ribbons, blast, wave,
  crack: () => { if (mode !== 'demo') sound.crack(); },
  onCast(id) { castAt = time; if (id === 'images') fusion.on = false; if (mode !== 'demo') { toast(ARTS.find(a => a.id === id).name); sound.boom(0.5); sound.chime(0); } coach(id); },
});
spells.onDial = (i, rate) => label(i, `Temps ×${rate.toFixed(1).replace('.', ',')}`);
spells.busy = () => sorcery.lasso.on || sorcery.whip.on;
spells.onPull = () => sorcery.cast('lasso');
spells.onCircle = h => sorcery.holds(h.index); // une main occupée ne trace pas de portail

// Un cercle complet tracé main ouverte invoque une tornade à son centre.
function trackCircle(i, p) {
  const at = spells.openCircle(i); if (!at || time - p.tornadoAt < 3) return;
  p.tornadoAt = time;
  const t = tornados[0].left <= tornados[1].left ? tornados[0] : tornados[1];
  Object.assign(t, { x: at.x, y: -1.02, vx: 0, left: 6.5, elem: p.elem });
  coach('tornado'); if (mode !== 'demo') { toast('Tornade'); sound.boom(0.4); }
}

function updatePowers(dt) {
  const [A, B] = hands.list;
  // --- deux mains : fusion
  const both = A.active && B.active, dist = A.palm.distanceTo(B.palm), size = (A.size + B.size) / 2;
  mid.addVectors(A.palm, B.palm).multiplyScalar(0.5);
  const openish = h => h.gesture === G.OPEN || h.gesture === G.NONE;
  if (!fusion.on) {
    fusion.near = both && A.gesture === G.OPEN && B.gesture === G.OPEN && dist < size * 3.1 && spells.shield.left <= 0 && !sorcery.busy && !sorcery.crossed && !spells.armed ? fusion.near + dt : 0;
    if (fusion.near > 0.25) { fusion.on = true; fusion.charge = 0.15; coach('fusion'); if (mode !== 'demo') { sound.chime(4); toast(fusionName()); } }
  } else {
    fusion.charge = Math.min(1, fusion.charge + dt * 0.38);
    fusion.pos.lerp(mid, ease(14, dt)); fusion.radius += (clamp(dist * 0.27, 0.1, 0.62) - fusion.radius) * ease(9, dt);
    if (!both || dist > size * 6.2 || !openish(A) || !openish(B)) {
      fusion.on = false; fusion.near = 0;
      if (fusion.charge > 0.3) blast(fusion.pos, 0.5 + fusion.charge * 0.7, powers[0].elem, powers[1].elem);
    }
  }
  if (!fusion.on) { if (fusion.vis < 0.02) { fusion.pos.copy(mid); fusion.radius = 0.08; } }
  fusion.vis += ((fusion.on ? 1 : 0) - fusion.vis) * ease(fusion.on ? 6 : 16, dt);
  const duo = both && A.gesture === G.PINCH && B.gesture === G.PINCH;

  hands.list.forEach((h, i) => {
    const p = powers[i], g = h.active ? h.gesture : G.NONE, started = g !== p.last;
    if (h.active) lastHandAt = time;

    // --- poing : charge ; réouverture : explosion
    if (sorcery.holds(i)) p.charge = 0;
    else if (g === G.FIST) { p.charge = Math.min(1, p.charge + dt * 0.55); p.fistAt = time; p.fistPos.copy(h.palm); if (p.charge > 0.5) coach('charge'); }
    else if (g === G.OPEN && p.charge > 0.12 && !spells.armed && time - p.fistAt < 0.6) { blast(h.palm, 0.25 + p.charge, p.elem); p.charge = 0; coach('blast'); }
    else if (time - p.fistAt > 0.3) p.charge *= Math.exp(-dt * 4);

    // --- pincement : nouvelle forme
    if (g === G.PINCH && started) {
      p.form = (p.form + 1) % FORMS.length; p.formScale = 0;
      if (duo) powers[1].form = powers[0].form;
      coach('form'); if (mode !== 'demo') { label(i, FORMS[duo ? powers[0].form : p.form]); sound.chime(p.elem); }
    }
    p.formScale += ((duo ? clamp(dist * 0.36, 0.2, 0.62) : h.size * 1.75) - p.formScale) * ease(6, dt);

    // --- index : serpent
    // il faut pointer un moment, sans tracer de cercle : un doigt aperçu ne suffit pas
    const guiding = g === G.POINT && !(both && A.ell && B.ell) && h.gestureTime > 0.7 && !spells.circling(i);
    if (guiding) {
      const head = h.tips[1];
      if (!p.roped) p.rope.forEach((r, k) => r.copy(head).add(tmp.set(Math.sin(k * 0.5) * 0.05, -k * 0.03, 0)));
      p.roped = true; p.rope[0].copy(head);
      for (let k = 1; k < ROPE; k++) { tmp.subVectors(p.rope[k], p.rope[k - 1]); const l = tmp.length() || 1; p.rope[k].copy(p.rope[k - 1]).addScaledVector(tmp, 0.075 / l); }
      if (h.gestureTime > 1) coach('serpent');
    } else p.roped = false;

    // --- V : élément suivant
    if (g === G.VICTORY && !p.switched && spells.drawing(i) < 0.3 && !(both && A.gesture === B.gesture)) {
      p.victory += dt / 0.55;
      if (p.victory >= 1) { p.switched = true; p.victory = 0; setElement(i, (p.elem + 1) % 5); wave(h.palm, 0.45, p.elem); coach('switch'); }
    } else p.victory = 0;
    if (g !== G.VICTORY) p.switched = false;

    // --- cercle et poussée
    if (g === G.OPEN && !fusion.on && !sorcery.holds(i)) {
      trackCircle(i, p);
      if (h.growth > 2.1 && h.gestureTime > 0.4 && time - p.pushAt > 1.3) { p.pushAt = time; blast(h.palm, spells.shield.left > 0 ? 0.95 : 0.35, p.elem); }
      if (h.gestureTime > 0.8) coach('open');
    }

    p.mode = !h.active ? MODE.NONE : fusion.on ? MODE.FUSION : sorcery.holds(i) || (g === G.POINT && !guiding) ? MODE.NONE
      : g === G.FIST ? MODE.CHARGE : g === G.PINCH ? MODE.FORM : g === G.POINT ? MODE.SERPENT : MODE.OPEN;
    p.last = g;
  });

  for (const t of tornados) {
    t.left = Math.max(0, t.left - dt); t.strength += ((t.left > 0.8 ? 1 : 0) - t.strength) * ease(2.2, dt);
    // la main la plus proche pousse la tornade
    const near = hands.list.find(h => h.active && h.gesture === G.OPEN && Math.abs(h.palm.x - t.x) < 0.7);
    t.vx += ((near ? near.vel.x * 0.55 : 0) - t.vx) * ease(2, dt); t.x = clamp(t.x + t.vx * dt, -aspect * 0.9, aspect * 0.9);
  }
  for (const w of waves) w.age += dt;
  shake *= Math.exp(-dt * 5); aberration *= Math.exp(-dt * 3.5);
}

const fusionName = () => {
  const names = { '00': 'Soleil', '01': 'Geyser', '02': 'Brasier', '03': 'Plasma', '04': 'Supernova', '11': 'Océan', '12': 'Tempête', '13': 'Orage',
    '14': 'Marée stellaire', '22': 'Cyclone', '23': 'Foudre céleste', '24': 'Souffle astral', '33': 'Cœur électrique', '34': 'Pulsar', '44': 'Singularité' };
  return names[[powers[0].elem, powers[1].elem].sort().join('')];
};

// ---------------------------------------------------------------- Sobriété visuelle
// « sorts » : au repos, seuls les sceaux sont visibles ; la matière n'apparaît que lorsqu'un pouvoir est lancé.
let always = false, castAt = -9, activeAt = 0;
try { always = localStorage.getItem('particules') === 'toujours'; } catch { /* stockage bloqué */ }
const showsMatter = i => always || mode === 'demo' || powers[i].mode !== MODE.OPEN || time - castAt < 1.4;
function setAlways(v) {
  always = v; $('#matter').textContent = v ? 'toujours' : 'sorts seulement';
  try { localStorage.setItem('particules', v ? 'toujours' : 'sorts'); } catch { /* stockage bloqué */ }
}

// ---------------------------------------------------------------- Pouvoirs -> fluide
const ink = (e, k) => ELEMENTS[e].dye.map(v => v * k);
function buildSplats(dt) {
  const out = [];
  hands.list.forEach((h, i) => {
    if (h.presence < 0.2 || !h.active) return;
    const p = powers[i], e = p.elem, sp = h.vel.length(), s = h.size;
    const vx = h.vel.x, vy = h.vel.y, P = h.palm, Q = h.prevPalm;
    if (p.mode === MODE.OPEN) {
      if (!showsMatter(i)) return;
      const lift = e === FIRE ? 0.7 : e === WATER ? 0.1 : 0.25, k = (e === WATER ? 2.0 : e === FIRE ? 5.2 : 2.6) * (0.6 + Math.min(1, sp * 0.5));
      out.push({ x: P.x, y: P.y, px: Q.x, py: Q.y, vx: vx * 0.9, vy: vy * 0.9 + lift, radius: s * 0.62, ink: ink(e, k * 0.75), swirl: e === AIR ? 26 * (i ? -1 : 1) : e === 4 ? 10 : 0 });
      h.tips.forEach((t, j) => {
        const o = h.prevTips[j]; tmp.subVectors(t, P).normalize();
        out.push({ x: t.x, y: t.y, px: o.x, py: o.y, vx: vx * 0.9 + tmp.x * 0.35, vy: vy * 0.9 + tmp.y * 0.35 + lift, radius: s * 0.20, ink: ink(e, k * 1.5) });
      });
    } else if (p.mode === MODE.CHARGE) {
      out.push({ x: P.x, y: P.y, px: Q.x, py: Q.y, vx: vx * 0.6, vy: vy * 0.6, radius: s * 1.3, radial: -9 - 16 * p.charge, swirl: 16 + 30 * p.charge, ink: ink(e, 0.4 - p.charge * 0.15) });
    } else if (p.mode === MODE.SERPENT) {
      const t = h.tips[1], o = h.prevTips[1];
      out.push({ x: t.x, y: t.y, px: o.x, py: o.y, vx: vx * 0.7, vy: vy * 0.7, radius: 0.07, ink: ink(e, 3) });
      for (const k of [6, 13]) { const r = p.rope[k]; out.push({ x: r.x, y: r.y, radius: 0.08, ink: ink(e, 1.1) }); }
    } else if (p.mode === MODE.FORM) {
      out.push({ x: P.x, y: P.y, px: Q.x, py: Q.y, vx: vx * 0.5, vy: vy * 0.5, radius: s * 1.2, swirl: 6, ink: ink(e, 0.25) });
    }
  });
  if (fusion.on) powers.forEach((p, i) => {
    const a = time * 2.6 + i * Math.PI, r = fusion.radius * 1.15;
    out.push({ x: fusion.pos.x + Math.cos(a) * r, y: fusion.pos.y + Math.sin(a) * r, vx: -Math.sin(a) * 1.4, vy: Math.cos(a) * 1.4, radius: fusion.radius * 0.5, ink: ink(p.elem, 1.5) });
  });
  for (const t of tornados) if (t.strength > 0.03) {
    const y = -0.95 + ((time * 1.1) % 1) * 1.9, w = 0.1 + 0.35 * (y + 1) / 2;
    out.push({ x: t.x + Math.sin(time * 11) * w, y, vx: Math.cos(time * 11) * 2.2, vy: 1.7, radius: 0.13, ink: ink(t.elem, 3.4 * t.strength) });
    out.push({ x: t.x, y: -0.85, vx: 0, vy: 1.3, radius: 0.22, radial: -8, ink: ink(t.elem, 1.6 * t.strength) });
  }
  spells.splats(out, ink); sorcery.splats(out, aspect);
  for (const b of bursts) {
    const k = 0.4 + b.power;
    out.push({ x: b.x, y: b.y, radius: 0.18 + 0.28 * b.power, radial: 60 * k, ink: ink(b.elem, 3.6 * k).map((v, c) => v + ELEMENTS[b.elemB].dye[c] * (b.elemB === b.elem ? 0 : 3.6 * k)) });
    b.left -= dt;
  }
  for (let i = bursts.length; i--;) if (bursts[i].left <= 0) bursts.splice(i, 1);
  return out;
}

// ---------------------------------------------------------------- Pouvoirs -> scène 3D
function randomBolts(dt) {
  hands.list.forEach((h, i) => {
    const p = powers[i]; if (!h.active || p.elem !== BOLT || !showsMatter(i)) return;
    p.spark -= dt; if (p.spark > 0) return;
    p.spark = 0.045 + Math.random() * 0.05;
    const s = h.size, r = () => (Math.random() - 0.5) * s;
    if (p.mode === MODE.OPEN) {
      const j = Math.floor(Math.random() * 5), t = h.tips[j]; tmp.subVectors(t, h.palm).normalize().multiplyScalar(s * (0.8 + Math.random() * 1.5));
      ribbons.bolt(t, { x: t.x + tmp.x + r(), y: t.y + tmp.y + r(), z: t.z + r() }, { width: s * 0.085, jag: 0.22 });
      const k = Math.floor(Math.random() * 4); ribbons.bolt(h.tips[k], h.tips[k + 1], { width: s * 0.05, power: 0.6, forks: 0, jag: 0.3 });
    } else if (p.mode === MODE.CHARGE) {
      for (let n = 0; n < 2; n++) { const a = Math.random() * 6.28, R = s * (1 + p.charge), P = h.palm;
        ribbons.bolt({ x: P.x + Math.cos(a) * R * 0.5, y: P.y + Math.sin(a) * R * 0.5, z: P.z }, { x: P.x + Math.cos(a + 0.5) * R * 1.6, y: P.y + Math.sin(a + 0.5) * R * 1.6, z: P.z + r() }, { width: s * 0.08, forks: 1 }); }
    } else if (p.mode === MODE.SERPENT) { // l'index projette un éclair
      const t = h.tips[1]; tmp.subVectors(t, h.lm[5]).normalize();
      const L = 1.3; ribbons.bolt(t, { x: t.x + tmp.x * L + r(), y: t.y + tmp.y * L + r(), z: t.z }, { width: 0.045, jag: 0.12, forks: 3 });
    }
  });
  const [A, B] = hands.list;
  if (powers.some(p => p.elem === BOLT) && fusion.on && Math.random() < dt * 24) for (const h of [A, B]) ribbons.bolt(h.tips[Math.floor(Math.random() * 5)], fusion.pos, { width: 0.035, forks: 1 });
  else if (powers.every((p, i) => p.elem === BOLT && p.mode === MODE.OPEN && showsMatter(i)) && Math.random() < dt * 14) ribbons.bolt(A.tips[1 + Math.floor(Math.random() * 4)], B.tips[1 + Math.floor(Math.random() * 4)], { width: 0.05, jag: 0.1 });
  for (const t of tornados) if (t.elem === BOLT && t.strength > 0.3 && Math.random() < dt * 12)
    ribbons.bolt({ x: t.x + (Math.random() - 0.5) * 0.8, y: 1, z: 0 }, { x: t.x, y: -1, z: 0 }, { width: 0.05, jag: 0.12 });
}

// Silhouette détourée envoyée par le worker pendant le multiclonage.
const silhouette = { x: null, fresh: false };
final.uniforms.tMask.value = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat); final.uniforms.tMask.value.needsUpdate = true;
hands.onMask = ({ mask, w, h, cx }) => {
  let t = final.uniforms.tMask.value;
  if (t.image.width !== w || t.image.height !== h) {
    t.dispose(); t = final.uniforms.tMask.value = new THREE.DataTexture(mask, w, h, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1;
  } else t.image.data = mask;
  t.needsUpdate = true; silhouette.fresh = true;
  if (cx !== null) silhouette.x = clamp(0.5 + (0.5 - cx) / hands.cover.x, 0.2, 0.8);
};

const looks = [{ color: [1, 1, 1], gain: 0 }, { color: [1, 1, 1], gain: 0 }];
function updateScene(dt) {
  const U = backdrop.u, u = particles.u, [A, B] = hands.list;
  U.uTime.value = fx;
  const gate = spells.portal; u.uPortal.value.set(gate.x, gate.y, gate.r * gate.open, gate.open);
  final.uniforms.uMirror.value = spells.mirror.k * (calm ? 0.5 : 1); final.uniforms.uChrono.value = spells.time.k; final.uniforms.uAspect.value = aspect;

  hands.list.forEach((h, i) => {
    const p = powers[i], L = ELEMENTS[p.elem].light, sp = h.vel.length();
    looks[i].color = L; looks[i].gain = mode === 'camera' ? 0.32 : 0.8;
    const flick = 0.9 + 0.1 * Math.sin(time * (p.elem === FIRE ? 23 : 5) + Math.sin(time * 13));
    U.uLight.value[i].set(h.palm.x, h.palm.y, h.presence * flick * (0.55 + Math.min(0.4, sp * 0.15) + p.charge * 0.9) * (1 - fusion.vis * 0.5), 0);
    U.uLightCol.value[i].lerp(tmp.fromArray(L), ease(7, dt));

    const o = orbs[i], R = h.size * (0.42 + 0.5 * p.charge);
    o.mesh.visible = p.charge > 0.02; o.mesh.position.copy(h.active ? h.palm : p.fistPos); o.mesh.position.z += 0.08; o.mesh.scale.setScalar(R);
    o.u.uTime.value = time * (1 + p.charge * 0.6); o.u.uA.value = o.u.uB.value = p.elem; o.u.uPower.value = p.charge;
    U.uLens.value[i].set(h.palm.x, h.palm.y, o.mesh.visible ? R : 0, p.charge * (p.elem === 4 ? -1.1 : 0.45));

    const s = sigils[i], want = h.active && p.mode === MODE.OPEN && h.gestureTime > 0.15 ? 1 : 0;
    s.u.uI.value += (want - s.u.uI.value) * ease(want ? 4 : 11, dt); s.mesh.visible = s.u.uI.value > 0.02;
    s.u.uTime.value = time * (i ? -1 : 1); s.u.uE.value = p.elem; s.mesh.position.copy(h.palm).addScaledVector(h.normal, h.size * 0.12);
    s.mesh.quaternion.setFromUnitVectors(Z, h.normal); s.mesh.scale.setScalar(h.size * 1.55 * (0.75 + 0.25 * s.u.uI.value));

    // Si une seule main est visible, elle commande toutes les particules.
    const j = h.active ? i : hands.list[1 - i].active ? 1 - i : i, H = hands.list[j], W = powers[j];
    const duo = A.active && B.active && powers.every(q => q.mode === MODE.FORM);
    const center = W.mode === MODE.FUSION ? fusion.pos : duo ? mid : H.palm;
    u.uHand.value[i].set(center.x, center.y, center.z + (W.mode === MODE.FORM ? 0.1 : 0), H.size);
    const rate = [2.2, 1.7, 1.5, 3.2, 1.4][W.elem] * (0.6 + Math.min(1.6, H.vel.length()));
    tmp.copy(H.vel); if (center !== H.palm) tmp.addVectors(A.vel, B.vel).multiplyScalar(0.5); // vitesse de ce que suivent les particules
    u.uHandV.value[i].set(tmp.x, tmp.y, tmp.z, rate);
    u.uState.value[i].set(H.active && showsMatter(j) ? W.mode : 0, W.elem, W.charge, duo ? Math.atan2(B.palm.y - A.palm.y, B.palm.x - A.palm.x) % Math.PI : H.roll);
    u.uForm.value[i].set(duo ? powers[0].form : Math.max(0, W.form), W.mode === MODE.FUSION ? fusion.radius * 1.12 : W.formScale, Math.sin(time * 0.5) * 0.5, 0);
    for (let k = 0; k < 6; k++) u.uTips.value[i * 6 + k].copy(k < 5 ? H.tips[k] : H.palm);
    for (let k = 0; k < ROPE; k++) u.uRope.value[i * ROPE + k].copy(W.rope[k]);
    const dense = W.mode === MODE.CHARGE ? 0.11 : W.mode === MODE.SERPENT ? 0.24 : W.mode === MODE.FUSION ? 0.10 : W.mode === MODE.FORM ? 0.75 : 0.8;
    const D = particles.draw.uDense.value, axis = i ? 'y' : 'x'; D[axis] += (dense - D[axis]) * ease(dense < D[axis] ? 9 : 3, dt);
    if (W.mode === MODE.FUSION) u.uState.value[i].y = powers[i].elem;
  });

  // fusion : orbe 2, lumière 2, lentille 2
  const f = orbs[2]; f.mesh.visible = fusion.vis > 0.02; f.mesh.position.copy(fusion.pos); f.mesh.scale.setScalar(Math.max(0.01, fusion.radius * fusion.vis));
  f.u.uTime.value = time * 1.2; f.u.uA.value = powers[0].elem; f.u.uB.value = powers[1].elem; f.u.uPower.value = fusion.vis * (0.35 + 0.65 * fusion.charge);
  const la = ELEMENTS[powers[0].elem].light, lb = ELEMENTS[powers[1].elem].light;
  U.uLight.value[2].set(fusion.pos.x, fusion.pos.y, fusion.vis * (0.6 + fusion.charge * 1.2), 0);
  U.uLightCol.value[2].set((la[0] + lb[0]) / 2 + 0.1, (la[1] + lb[1]) / 2 + 0.1, (la[2] + lb[2]) / 2 + 0.1);
  const glow = sorcery.light(); if (glow) { U.uLight.value[2].set(glow[0].x, glow[0].y, glow[1], 0); U.uLightCol.value[2].fromArray(glow[2]); }
  const cl = sorcery.clone, FU = final.uniforms; hands.segment = mode === 'camera' && (cl.left > 0 || cl.k > 0.05);
  if (!hands.segment) { FU.uHasMask.value = 0; silhouette.x = null; }
  const cx = silhouette.x ?? 0.5 + cl.x / aspect / 2; FU.uClone.value.set(cl.age < 0.1 ? cx : FU.uClone.value.x + (cx - FU.uClone.value.x) * ease(4, dt), cl.k, cl.army ? 1 : 0, cl.age);
  FU.uCover.value.copy(hands.cover); if (silhouette.fresh) FU.uHasMask.value += (1 - FU.uHasMask.value) * ease(8, dt); if (!hands.segment) silhouette.fresh = false;
  U.uLens.value[2].set(fusion.pos.x, fusion.pos.y, f.mesh.visible ? fusion.radius : 0, fusion.vis * 0.7);
  waves.forEach((w, i) => { const c = ELEMENTS[w.elem].light; U.uWave.value[i].set(w.x, w.y, w.age, w.age < 2.2 ? w.power : 0); U.uWaveCol.value[i].fromArray(c); });
  tornados.forEach((t, i) => u.uTor.value[i].set(t.x, t.y, t.strength, t.elem));

  randomBolts(dt); ribbons.update(dt, hands.list, looks, time);
  final.uniforms.uTime.value = time; final.uniforms.uAb.value = aberration * 0.05;
  final.uniforms.uShake.value.set(Math.sin(time * 71) * shake * 0.007, Math.cos(time * 83) * shake * 0.007);

  if (mode !== 'demo') {
    const lv = [0, 0, 0, 0, 0];
    hands.list.forEach((h, i) => { lv[powers[i].elem] += h.presence * (showsMatter(i) ? 1 : 0.12) * (0.45 + powers[i].charge * 0.6); });
    tornados.forEach(t => { lv[t.elem] += t.strength * 0.4; lv[AIR] += t.strength * 0.7; });
    sound.levels(lv, Math.max(A.vel.length(), B.vel.length()));
  }
}

// ---------------------------------------------------------------- Démonstration et souris
const puppets = [new PuppetHand(-1), new PuppetHand(1)];
function demo(dt) { // boucle de 30 s derrière l'accueil
  const T = time % 30, n = Math.floor(time / 30), now = performance.now() / 1000, x = Math.min(0.95, aspect * 0.52);
  const seq = [[FIRE, WATER], [BOLT, 4], [AIR, FIRE]][n % 3]; seq.forEach((e, i) => setElement(i, e));
  let l = ['open', -x + Math.sin(T * 1.1) * 0.12, 0.1 + Math.sin(T * 1.9) * 0.16], r = ['open', x + Math.sin(T * 1.3) * 0.12, 0.1 + Math.cos(T * 1.7) * 0.16];
  if (T > 6 && T < 9) l = ['fist', -x, 0.1]; if (T > 7.2 && T < 10) r = ['fist', x, 0.15];
  if (T > 12 && T < 17) { l = ['pinch', -x, 0.1 + Math.sin(T) * 0.1]; r = ['point', x + Math.cos(T * 2.4) * 0.3, 0.1 + Math.sin(T * 2.4) * 0.35]; }
  if (T > 19 && T < 26) { const k = 0.32 + 0.12 * Math.sin((T - 19) * 1.1); l = ['open', -k, 0.0]; r = ['open', k, 0.0]; }
  puppets.forEach((p, i) => {
    const [pose, tx, ty] = i ? r : l; p.x = (p.x ?? tx) + (tx - (p.x ?? tx)) * ease(5, dt); p.y = (p.y ?? ty) + (ty - (p.y ?? ty)) * ease(5, dt);
    p.feed(hands.list[i], pose, p.x, p.y, 0.27, (i ? 1 : -1) * (0.15 + 0.1 * Math.sin(T)), 0.25 * Math.sin(T * 0.8), dt, now);
  });
}

const mouse = { x: 0, y: 0, left: false, right: false, shift: false, space: false, spread: 0.5, inside: false };
function mouseHands(dt) {
  const now = performance.now() / 1000; if (!mouse.inside) return;
  mouse.spread += ((mouse.space ? 0.34 : 1.9) - mouse.spread) * ease(mouse.space ? 5 : 9, dt);
  const pose = mouse.left ? 'fist' : mouse.right ? 'pinch' : mouse.shift ? 'point' : 'open', two = mouse.space || mouse.spread < 1.5;
  puppets[1].feed(hands.list[1], two ? 'open' : pose, mouse.x + (two ? mouse.spread * 0.9 : 0), mouse.y, 0.27, 0.12, 0, dt, now);
  if (two) puppets[0].feed(hands.list[0], 'open', mouse.x - mouse.spread * 0.9, mouse.y, 0.27, -0.12, 0, dt, now);
}

// ---------------------------------------------------------------- Interface
const dock = $('#dock');
ELEMENTS.forEach((e, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', e.css);
  b.innerHTML = `<i></i><span>${e.name}</span><kbd>${i + 1}</kbd>`;
  b.onclick = () => powers.forEach((_, k) => setElement(k, i)); dock.append(b);
});
function updateDock() {
  [...dock.children].forEach((b, i) => {
    const n = powers.filter(p => p.elem === i).length; b.dataset.on = n;
    b.setAttribute('aria-pressed', n > 0);
  });
}
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1700); }

const tags = [0, 1].map(() => { const d = document.createElement('div'); d.className = 'tag'; $('#tags').append(d); return { d, until: 0 }; });
function label(i, text) { tags[i].d.textContent = text; tags[i].d.style.setProperty('--c', ELEMENTS[powers[i].elem].css); tags[i].until = time + 1.5; }
function updateTags() {
  hands.list.forEach((h, i) => {
    const { d, until } = tags[i], v = powers[i].victory, c = spells.drawing(i), circling = spells.circling(i) && spells.ready('portal') && spells.ready('time'), show = h.active && (time < until || v > 0.05 || circling);
    d.classList.toggle('show', show); if (!show) return;
    if (v > 0.05) { d.textContent = ELEMENTS[(powers[i].elem + 1) % 5].name; d.style.setProperty('--c', ELEMENTS[(powers[i].elem + 1) % 5].css); }
    if (circling && v <= 0.05) { // le trait se remplit pendant le tracé
      d.textContent = hands.list[1 - i].active && hands.list[1 - i].gesture === G.FIST ? 'Temps' : 'Portail'; d.style.setProperty('--c', '#ffb04a');
    }
    d.style.setProperty('--p', v > 0.05 ? v : circling ? c : 1);
    const y = clamp(h.palm.y - h.size * 1.35, -0.86, 1);
    d.style.transform = `translate(-50%,-50%) translate(${((h.palm.x / aspect) * 0.5 + 0.5) * innerWidth}px,${(0.5 - y * 0.5) * innerHeight}px)`;
  });
}

// Initiation : une consigne à la fois, validée par le geste lui-même.
const LESSONS = [
  ['open', 'Ouvre la main face à la caméra', 'Bouge la souris'],
  ['charge', 'Ferme le poing pour concentrer l’énergie', 'Maintiens le clic gauche pour concentrer l’énergie'],
  ['blast', 'Rouvre la main d’un coup', 'Relâche le clic'],
  ['form', 'Pince le pouce et l’index pour sculpter une forme', 'Maintiens le clic droit pour sculpter une forme'],
  ['serpent', 'Pointe l’index et dessine dans l’air', 'Maintiens Maj et dessine'],
  ['switch', 'Fais un V avec deux doigts pour changer d’élément', null],
  ['fusion', 'Rapproche tes deux mains ouvertes', 'Maintiens Espace pour rapprocher deux mains'],
  ['tornado', 'Trace de grands cercles, main ouverte', 'Trace de grands cercles'],
  ['portal', 'Trace un grand cercle avec l’index pour ouvrir un portail', 'Maintiens Maj et trace un cercle'],
  ['shield', 'Joins tes deux poings, puis ouvre les mains', 'Touche 7 : boucliers'],
  ['lasso', 'Joins tes deux poings, puis écarte-les sans les ouvrir', 'Touche L : fouet mystique'],
  ['square', 'Pouce et index en équerre, cadre un carré avec tes deux mains', 'Touche C : sceau carré'],
  ['meteors', 'Lève les deux mains ouvertes, puis abats-les', 'Touche 0 : météores'],
  ['time', 'Ferme un poing et trace un cercle avec l’autre index', 'Touche 9 : maîtrise du temps'],
  ['mirror', 'Mains ouvertes écartées, tourne un grand volant', 'Touche 8 : dimension miroir'],
];
let lesson = -1, lessonAt = 0;
const learned = new Set(); // un geste découvert seul n'est plus enseigné
function nextLesson() {
  do lesson++; while (LESSONS[lesson] && (learned.has(LESSONS[lesson][0]) || (mode === 'mouse' && !LESSONS[lesson][2])));
  const l = LESSONS[lesson], c = $('#coach'); lessonAt = performance.now();
  c.classList.toggle('show', !!l); if (l) $('#coach p').textContent = l[mode === 'mouse' ? 2 : 1];
}
function coach(id) {
  if (mode !== 'demo') tutorial.event(id);
  if (mode === 'demo' || learned.has(id) || (id === 'open' && performance.now() - lessonAt < 1800)) return;
  learned.add(id); if (LESSONS[lesson]?.[0] !== id) return;
  $('#coach').classList.remove('show'); const at = lesson; setTimeout(() => { if (lesson === at) nextLesson(); }, 900);
}

// Dessine une fois tous les effets hors écran : leur compilation ne figera pas l'image au premier sort.
function warmUp() {
  const shown = new Map(); scene.traverse(o => { shown.set(o, o.visible); o.visible = true; });
  renderer.setRenderTarget(composer.renderTarget1); renderer.render(scene, camera);
  renderer.readRenderTargetPixels(composer.renderTarget1, 0, 0, 1, 1, new Uint16Array(4)); // attend la fin
  renderer.setRenderTarget(null); shown.forEach((v, o) => { o.visible = v; });
}

function begin(next) {
  mode = next; document.body.dataset.mode = mode; hands.list.forEach(h => { h.active = false; });
  powers.forEach((p, i) => { Object.assign(p, newPower(i ? WATER : FIRE)); }); fusion.on = false; tornados.forEach(t => { t.left = 0; }); spells.reset(); sorcery.reset();
  puppets.forEach(p => { p.x = p.y = undefined; }); lastHandAt = time; updateDock(); lesson = -1; learned.clear();
  if (mode === 'mouse') { nextLesson(); return; }
  lesson = LESSONS.length; $('#coach').classList.remove('show');
  let seen = false; try { seen = !!localStorage.getItem('tutoriel'); } catch { /* stockage bloqué */ }
  if (!seen) tutorial.toggle(true, 0);
}

$('#start').onclick = async () => {
  countVisit(); sound.start(); const btn = $('#start'), status = $('#status'); btn.disabled = true; $('#intro').classList.add('busy');
  try {
    await hands.start(t => { status.textContent = t; });
    const tex = new THREE.VideoTexture(hands.video); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    backdrop.u.tCam.value = tex; resize(); warmUp(); begin('camera');
  } catch (e) {
    console.error(e);
    status.textContent = {
      NotAllowedError: document.body.dataset.app ? `${document.body.dataset.app} bloque la caméra. Suis les indications ci-dessous pour ouvrir le site dans ton navigateur.` : 'Accès à la caméra refusé. Autorise-la via l’icône à gauche de l’adresse, puis réessaie.',
      NotFoundError: 'Aucune caméra détectée. Branche-la puis réessaie, ou joue à la souris.',
      NotReadableError: 'La caméra est utilisée par une autre application. Ferme-la puis réessaie.',
    }[e.name] ?? (e.message === 'nocamera' ? 'Ce navigateur ne donne pas accès à la caméra. Ouvre le site dans Chrome ou Safari, à jour.' : `La détection des mains n’a pas pu démarrer (${e.message}).`);
  } finally { btn.disabled = false; $('#intro').classList.remove('busy'); }
};
$('#mouse').onclick = () => { countVisit(); sound.start(); warmUp(); begin('mouse'); };
$('#help-btn').onclick = () => { $('#help').showModal(); sound.pause(true); };
$('#help').addEventListener('close', () => sound.pause(false));
$('#spells-btn').onclick = () => { $('#spells').showModal(); sound.pause(true); };
$('#spells').addEventListener('close', () => sound.pause(false));
$('#spells-close').onclick = () => $('#spells').close();
$('#help-close').onclick = () => $('#help').close();
$('#coach button').onclick = () => { lesson = LESSONS.length; $('#coach').classList.remove('show'); };
const cycleQuality = () => setQuality((level + 1) % 3, true);
$('#quality-btn').onclick = cycleQuality;
$('#matter-btn').onclick = () => setAlways(!always); setAlways(always);
const toggleSound = () => { if (sound.ctx) $('#sound').textContent = sound.toggle() ? 'activé' : 'coupé'; };
$('#sound-btn').onclick = toggleSound;
function setMusic(on) {
  sound.setMusic(on); $('#music').textContent = on ? 'activée' : 'coupée';
  try { localStorage.setItem('musique', on ? 'oui' : 'non'); } catch { /* stockage bloqué */ }
}
let musicOn = true; try { musicOn = localStorage.getItem('musique') !== 'non'; } catch { /* stockage bloqué */ }
setMusic(musicOn);
$('#music-btn').onclick = () => setMusic(!sound.musicOn);

const stage = $('#stage');
addEventListener('pointermove', e => { mouse.inside = true; mouse.x = ((e.clientX / innerWidth) * 2 - 1) * aspect; mouse.y = 1 - (e.clientY / innerHeight) * 2; });
stage.addEventListener('pointerdown', e => { if (e.button === 0) mouse.left = true; if (e.button === 2) mouse.right = true; });
addEventListener('pointerup', e => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (mode !== 'mouse' || $('dialog[open]')) return; const s = Math.sign(e.deltaY); if (performance.now() - (mouse.wheelAt ?? 0) > 220 && s) { mouse.wheelAt = performance.now(); powers.forEach((p, i) => setElement(i, (p.elem + s + 5) % 5)); } }, { passive: true });
addEventListener('blur', () => { mouse.left = mouse.right = mouse.shift = mouse.space = false; });
addEventListener('keyup', e => { if (e.key === 'Shift') mouse.shift = false; if (e.code === 'Space') mouse.space = false; });
const tutorial = new Tutorial({
  hands, powers, spells, sorcery,
  showSpell(id) { (ARTS.some(a => a.id === id) ? sorcery : spells).cast(id, { hand: (hands.list.find(x => x.active) ?? hands.list[1]).index, free: true }); },
  onClose() { try { localStorage.setItem('tutoriel', 'vu'); } catch { /* stockage bloqué */ } },
});
$('#tuto-btn').onclick = () => tutorial.toggle();
document.querySelectorAll('[data-learn]').forEach(b => { b.onclick = () => { b.closest('dialog').close(); tutorial.toggle(true, lessonIndex(b.dataset.learn)); }; });
function castKey(n) { // raccourci clavier : le sort part de la main visible
  const h = hands.list.find(x => x.active) ?? hands.list[1];
  spells.cast(SPELLS[n].id, { hand: h.index, free: true });
}
addEventListener('keydown', e => {
  if (mode === 'demo' || $('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Shift') mouse.shift = true;
  else if (e.code === 'Space') { if (e.target.tagName !== 'BUTTON') { mouse.space = true; e.preventDefault(); } }
  else if (/^Digit[1-5]$/.test(e.code) || /^[1-5]$/.test(e.key)) { const n = +(e.code.match(/[1-5]$/)?.[0] ?? e.key) - 1; powers.forEach((_, i) => setElement(i, n)); }
  else if (e.repeat) return;
  else if (/^Digit[67890]$/.test(e.code)) castKey('67890'.indexOf(e.code[5]));
  else if (ARTS.some(a => a.key === e.key)) sorcery.cast(ARTS.find(a => a.key === e.key).id, { hand: (hands.list.find(x => x.active) ?? hands.list[1]).index, free: true });
  else if (e.key === 'h') document.body.classList.toggle('bare');
  else if (e.key === 'q') cycleQuality();
  else if (e.key === 'p') setAlways(!always);
  else if (e.key === 'm') toggleSound();
  else if (e.key === 'n') setMusic(!sound.musicOn);
  else if (e.key === 'f') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
});
// un clic ne doit pas laisser le focus sur un bouton : Espace sert à la fusion
addEventListener('click', e => { if (e.detail) e.target.closest?.('button')?.blur(); });
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => {
  sound.pause(document.hidden); hands.stream?.getTracks().forEach(t => { t.enabled = !document.hidden; }); lastFrame = 0;
});

// ---------------------------------------------------------------- Boucle
let camFade = 0;
function frame(dt) {
  time += dt;
  const now = performance.now();
  if (mode === 'demo') demo(dt); else if (mode === 'mouse') mouseHands(dt); else hands.poll(now);
  hands.update(dt, now / 1000);
  updatePowers(dt); spells.update(dt, fx); sorcery.update(dt);
  const slow = Math.min(0.05, dt * spells.timeScale); fx += slow;
  camFade += ((mode === 'camera' ? 1 : 0) - camFade) * ease(2, dt); backdrop.u.uCam.value = camFade;
  const splats = buildSplats(dt);
  if (splats.length || hands.list.some((h, i) => h.active && showsMatter(i)) || spells.portal.open > 0.01 || tornados.some(t => t.strength > 0.01) || spells.time.k > 0.01) activeAt = time;
  const awake = time - activeAt < 6; // plus rien à l'écran : fluide et particules ne sont plus calculés
  particles.points.visible = awake;
  if (awake) fluid.step(slow, fx, splats);
  backdrop.u.tDye.value = fluid.dye[0].texture; backdrop.u.tVel.value = fluid.vel[0].texture;
  updateScene(dt);
  if (awake) particles.step(slow, fx, fluid.vel[0].texture);
  composer.render(dt);
  updateTags(); tutorial.update(dt);
}

// Pleine cadence seulement quand il se passe quelque chose.
let busyAt = -9, lastFps = 0;
function targetFps(q) {
  if (mode === 'demo') return 24;
  const away = time - lastHandAt;
  if (away > 45) return 8;
  if (away > 4) return 20;
  if (hands.list.some(h => h.active && (h.vel.length() > 0.35 || h.gestureTime < 0.4)) || shake > 0.05 || sorcery.lively || spells.meteors.length) busyAt = time;
  return time - busyAt < 0.8 ? q.fps : 30;
}

let lastFrame = 0, slow = 0, good = 0, patience = 6, raised = false, counted = 0, acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if ($('dialog[open]')) { lastFrame = 0; return; } // rien à calculer derrière l'aide
  const q = QUALITY[level], fps = targetFps(q);
  if (fps !== lastFps) { lastFps = fps; acc = counted = 0; } // ne pas confondre ralenti voulu et machine à la peine
  const el = now - lastFrame;
  if (lastFrame && el < 1000 / fps - 3) return;
  const first = !lastFrame; lastFrame = now;
  frame(first ? 1 / 60 : clamp(el / 1000, 0.004, 1 / 20));
  if (first || el > 400) return;
  // adaptation : si la cadence visée n'est pas tenue, on réduit la résolution puis le niveau
  acc += el; if (++counted < 75) return;
  const mean = acc / counted; acc = counted = 0; stats.ms = mean;
  slow = mean > (1000 / fps) * 1.3 ? slow + 1 : 0;
  // cadence tenue assez longtemps : on rend la résolution, de plus en plus prudemment après chaque rechute
  good = mean < (1000 / fps) * 1.08 ? good + 1 : 0;
  if (scale < 1 && good >= patience) { good = 0; scale = Math.min(1, scale * 1.25); raised = true; resize(); }
  if (slow >= 2) { good = 0; if (raised) patience = Math.min(96, patience * 2); raised = false; slow = 0; if (scale > 0.6) { scale *= 0.8; resize(); } else if (level > 0) { level--; scale = 0.8; applyQuality(); } }
}

const stats = { ms: 0 };
applyQuality(); updateDock();
if (params.has('debug')) window.app = { THREE, get awake() { return time - activeAt < 6; }, setAlways, spells, sorcery, tutorial, renderer, hands, powers, fusion, tornados, puppets, mouse, stats, frame, begin, blast, setElement, setQuality, sound, get mode() { return mode; }, get time() { return time; }, get scale() { return scale; }, get level() { return level; } };
if (params.get('debug') !== 'manual') requestAnimationFrame(loop);
