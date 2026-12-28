import { Game, KEYS } from './game.js';
import { FileSource, YouTubeSource, videoId, fromTaps, gridNotes, demoSong, audio } from './sources.js';

const $ = s => document.querySelector(s), game = new Game($('#board'));
const read = (k, d) => { try { return localStorage.getItem('cadence-' + k) ?? d; } catch { return d; } }, write = (k, v) => { try { localStorage.setItem('cadence-' + k, v); } catch { /* stockage bloqué */ } };
let level = read('niveau', 'normal'), shift = +read('decalage', 0), source = null, song = null, view = 'menu', state = 'idle', auto = false, taps = [], how = '', horizon = 0, job = 0;

const show = v => { view = v; document.body.dataset.view = v; requestAnimationFrame(() => game.resize()); wake(); };
const status = (text, bad) => { const s = $('#status'); s.textContent = text; s.classList.toggle('bad', !!bad); };
const busy = b => document.body.classList.toggle('busy', b);

// ------------------------------------------------------------ Choix du morceau
async function load(label, make) {
  const mine = ++job; busy(true); status(label);
  try { audio().resume(); const s = await make(); if (mine !== job) { s.stop(); return null; } return s; }
  catch (e) { if (mine === job) { console.warn(e); status(e.name === 'EncodingError' ? 'Ce fichier ne contient pas de son lisible. Essaie un MP3, M4A, OGG ou WAV.' : e.message, true); } return null; }
  finally { if (mine === job) busy(false); }
}
function adopt(s, id, title) { source?.stop(); source = s; song = { id, title }; $('#title').textContent = title; status(''); }

async function openFile(file) {
  if (!file) return;
  const s = await load(`J’écoute « ${file.name} » pour trouver son rythme…`, async () => FileSource.open(await file.arrayBuffer())); if (!s) return;
  if (!s.charts.normal.notes.length) { status('Je n’entends pas de rythme dans ce fichier. Essaie un autre morceau.', true); return; }
  adopt(s, 'f-' + file.name + file.size, file.name.replace(/\.[^.]+$/, '')); how = 'exact'; begin();
}
async function openDemo() { const s = await load('Je prépare le morceau de démonstration…', demoSong); if (s) { adopt(s, 'demo', 'Démonstration'); how = 'exact'; begin(); } }

async function openYouTube(text) {
  const id = videoId(text); if (!id) { status('Ce lien ne ressemble pas à une vidéo YouTube. Copie l’adresse complète de la vidéo.', true); return; }
  document.body.classList.add('video');
  const s = await load('Je charge la vidéo…', () => YouTubeSource.open(id, $('#player'))); if (!s) { if (!source?.player) document.body.classList.remove('video'); return; }
  adopt(s, 'y-' + id, s.title); s.onError = e => { finishEarly(); status(e.message, true); }; s.onLost = () => { how = 'lost'; };
  const map = await s.loadMap().catch(() => null); if (map) { useMap(map); begin(); return; }
  $('#listen').hidden = !s.canListen; show('setup');
}
function useMap(map) { if (map.tap) { how = 'tap'; source.grid = map.tap; } else { how = 'exact'; source.charts = map.charts; } }
async function startListening() {
  try { await source.listen(level, notes => { if (state === 'play') game.add(notes); }); how = 'live'; begin(); }
  catch (e) { console.warn(e); $('#setup-status').textContent = e.message === 'noaudio' ? 'Le son n’a pas été partagé. Choisis « Cet onglet » et coche « Partager aussi l’audio de l’onglet ».' : e.name === 'NotAllowedError' ? 'Partage annulé. Tu peux recommencer, ou donner le rythme toi-même.' : 'Ce navigateur ne permet pas d’écouter l’onglet. Donne le rythme toi-même.'; }
}
function startTapping() { how = 'tapping'; taps = []; begin(); }

// ------------------------------------------------------------ Partie
function begin() {
  if (how === 'exact') game.reset(source.charts[level].notes, auto);
  else game.reset([], auto);
  horizon = 0; taps = []; $('#pause').hidden = true; state = 'play'; document.body.classList.toggle('video', !!source.player); show('play');
  if (how === 'live') source.listen(level, notes => { if (state === 'play') game.add(notes); }).catch(() => { how = 'lost'; });
  waitFrom = performance.now();
  if (how === 'lost') { how = source.grid ? 'tap' : 'tapping'; }
  source.restart(game.travel + 0.8);
}
function pause() { if (state !== 'play') return; state = 'pause'; source.pause(); $('#pause').hidden = false; $('#resume').focus(); wake(); }
function resume() { if (state !== 'pause') return; $('#pause').hidden = true; state = 'play'; source.play(source.player ? undefined : source.at - 1); document.activeElement?.blur(); wake(); }
function finishEarly() { state = 'idle'; document.body.classList.remove('video'); $('#pause').hidden = true; source?.stop(); source = null; game.reset([]); show('menu'); }
function finish() {
  state = 'done'; let note = '';
  if (how === 'live' && source.saveMap()) { note = 'Rythme mémorisé : la prochaine partie suivra chaque note.'; }
  if (how === 'live' && note) source.loadMap().then(m => { if (m && state === 'done') useMap(m); }).catch(() => {});
  const a = game.accuracy, stars = a >= 0.93 ? 3 : a >= 0.8 ? 2 : a >= 0.55 ? 1 : 0, key = `record-${song.id}-${level}`, old = +read(key, 0); if (!auto && game.score > old) write(key, game.score);
  $('#stars').replaceChildren(...[0, 1, 2].map(i => Object.assign(document.createElement('i'), { className: i < stars ? 'on' : '' }))); $('#stars').setAttribute('aria-label', `${stars} étoiles sur 3`);
  $('#final').textContent = game.score.toLocaleString('fr'); $('#r-title').textContent = song.title;
  $('#record').textContent = !auto && game.score > old && old ? `Nouveau record ! Avant : ${old.toLocaleString('fr')}` : old ? `Record : ${Math.max(old, game.score).toLocaleString('fr')}` : '';
  const c = game.count; $('#stats').textContent = `${Math.round(a * 100)} % de précision, ${c.perfect} parfaites, ${c.good} bien, ${c.miss} ratées, ${game.best} d’affilée au mieux`;
  $('#r-note').textContent = note; show('result'); $('#again').focus();
}

// ------------------------------------------------------------ Boucle : active seulement quand il y a quelque chose à voir
let last = 0, looping = false, idleT = 0, songAt = 0, waitFrom = 0;
const attract = Array.from({ length: 64 }, (_, i) => ({ t: 1.6 + i * 0.42, lane: [0, 2, 1, 3, 2, 0, 3, 1][(i + (i >> 3)) % 8], hold: i % 16 === 15 ? 0.9 : 0 }));
function wake() { if (!looping) { looping = true; last = 0; requestAnimationFrame(loop); } }
function loop(ms) {
  if (view === 'play' && state === 'pause') { game.draw(songAt); looping = false; return; }
  if (document.hidden || view === 'result') { looping = false; return; }
  requestAnimationFrame(loop);
  if (view !== 'play') { // menu : démonstration silencieuse à 30 images/s
    if (last && ms - last < 30) return; const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0; last = ms; idleT += dt;
    if (!game.notes.length || idleT > 29.5) { game.reset(attract, true); idleT = 0; } game.update(dt, idleT, idleT / 30); game.draw(idleT, { labels: false }); return;
  }
  const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0; last = ms; const t = songAt = source.time() + shift / 1000, d = source.duration || 1;
  if (how === 'tap' && source.grid && t + 3 > horizon) { const to = Math.min(d - 0.5, t + 8); game.add(gridNotes(source.grid, level, Math.max(horizon, t + (horizon ? 0 : 1)), to)); horizon = Math.max(to, t + 3.01); }
  if (source.playing || !source.player) game.update(dt, t, Math.max(0, t / d));
  const waiting = source.player && !source.playing;
  if (!waiting) waitFrom = ms;
  const message = waiting ? (ms - waitFrom > 5000 ? 'Clique sur la vidéo\npour la lancer.' : 'La vidéo se lance…') : how === 'tapping' ? `Tape sur le rythme\nEspace ou écran : ${taps.length} / 8` : how === 'live' && !game.notes.length ? (t > 4 && !(source.level > 0.003) ? 'Je n’entends rien.\nMonte le son de la vidéo.' : 'J’écoute le rythme…') : '';
  game.draw(t, { message }); if (source.ended) finish();
}

// ------------------------------------------------------------ Commandes
const eventTime = e => source.time() + shift / 1000 - Math.min(0.05, Math.max(0, (performance.now() - e.timeStamp) / 1000)); // retire le retard de traitement
function tap(e) {
  const now = eventTime(e); if (taps.length && now - taps.at(-1) > 2.2) taps = []; taps.push(now);
  if (taps.length === 8) { source.grid = fromTaps(taps); how = 'tap'; horizon = 0; source.store({ tap: source.grid }); }
}
function press(lane, e) { if (state !== 'play' || auto) return; if (how === 'tapping') tap(e); else if (source.playing || !source.player) game.press(lane, eventTime(e)); }
const release = (lane, e) => { if (state === 'play' && !auto) game.release(lane, eventTime(e)); };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || view !== 'play') return; const lane = KEYS.findIndex(k => k[0] === e.code);
  if (e.key === 'Escape' || e.key === 'p') { e.preventDefault(); state === 'pause' ? resume() : pause(); return; }
  if (state !== 'play') return; if (lane >= 0) { e.preventDefault(); if (!e.repeat) press(lane, e); } else if (e.code === 'Space') { e.preventDefault(); if (!e.repeat && how === 'tapping') tap(e); }
});
addEventListener('keyup', e => { const lane = KEYS.findIndex(k => k[0] === e.code); if (lane >= 0 && view === 'play') release(lane, e); });
const fingers = new Map(), board = $('#board');
board.addEventListener('pointerdown', e => { if (view !== 'play') return; e.preventDefault(); const r = board.getBoundingClientRect(), lane = Math.max(0, Math.min(3, Math.floor(((e.clientX - r.left) / r.width) * 4))); fingers.set(e.pointerId, lane); press(lane, e); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (fingers.has(e.pointerId)) { release(fingers.get(e.pointerId), e); fingers.delete(e.pointerId); } });

$('#file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => { e.preventDefault(); if (view === 'menu') document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); if (view === 'menu') openFile(e.dataTransfer.files[0]); });
$('#yt').onsubmit = e => { e.preventDefault(); openYouTube($('#link').value); };
$('#demo').onclick = openDemo; $('#listen').onclick = startListening; $('#tap').onclick = startTapping;
$('#pause-btn').onclick = () => { pause(); }; $('#resume').onclick = resume; $('#retry').onclick = begin; $('#again').onclick = begin;
document.querySelectorAll('.quit').forEach(b => { b.onclick = finishEarly; });
document.querySelectorAll('[name^=niveau]').forEach(r => { r.checked = r.value === level; r.onchange = () => { level = r.value; write('niveau', level); document.querySelectorAll(`[name^=niveau][value=${level}]`).forEach(x => { x.checked = true; }); }; });
const speed = $('#speed'), off = $('#shift'); speed.value = read('vitesse', 3); off.value = shift;
const setSpeed = () => { game.travel = [2.4, 1.9, 1.5, 1.15, 0.9][speed.value - 1]; write('vitesse', speed.value); $('#speed-out').textContent = ['Très lente', 'Lente', 'Normale', 'Rapide', 'Très rapide'][speed.value - 1]; }; speed.oninput = setSpeed; setSpeed();
const setShift = () => { shift = +off.value; write('decalage', shift); $('#shift-out').textContent = `${shift > 0 ? '+' : ''}${shift} ms`; }; off.oninput = setShift; setShift();
addEventListener('resize', () => { game.resize(); wake(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else wake(); });

if (new URLSearchParams(location.search).has('debug')) window.app = { game, openFile, openDemo, openYouTube, get source() { return source; }, get state() { return state; }, get how() { return how; }, set auto(v) { auto = v; }, begin };
document.fonts.ready.then(() => { game.resize(); wake(); }); show('menu');
