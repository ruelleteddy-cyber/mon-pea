{
const $ = id => document.getElementById(id), R = Rules, V = Vision;
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const fr = (x, d = 2) => x.toFixed(d).replace('.', ',');
const x01 = n => ({ id: 'x' + n, name: String(n), kind: 'x01', start: n, rounds: n > 301 ? 20 : 15, opts: ['pro'],
  rule: `On part de ${n} et on descend à zéro pile. Si tu dépasses, le tour est annulé.` });
const GAMES = [x01(101), x01(301), x01(501), x01(701),
  { id: 'cut', name: 'Cricket simple', kind: 'cricket', cut: true, rounds: 20, rule: 'Ferme 20, 19, 18, 17, 16, 15 et bull en les touchant 3 fois. Ensuite, tes touches en plus donnent des points aux adversaires qui ne les ont pas fermés. Le moins de points gagne.' },
  { id: 'std', name: 'Cricket points pour soi', kind: 'cricket', rounds: 20, rule: 'Ferme 20, 19, 18, 17, 16, 15 et bull en les touchant 3 fois. Ensuite, tes touches en plus te rapportent des points tant qu\'un adversaire ne les a pas fermés. Le plus de points gagne.' },
  { id: 'rand', name: 'Cricket aléatoire', kind: 'cricket', random: true, rounds: 20, opts: ['cut', 'still', 'nb', 'bull'], rule: 'Les numéros sont tirés au sort. S\'ils changent, un numéro que personne n\'a touché est remplacé à chaque changement de joueur ; dès la première touche, il reste.' },
  { id: 'count', name: 'Score max', kind: 'count', rounds: 8, rule: 'Tout compte. Le plus gros total après le dernier tour gagne.' },
  { id: 'clock', name: 'Tour de l\'horloge', kind: 'clock', rounds: 20, opts: ['fast'], rule: 'Touche 1, puis 2, 3… jusqu\'à 20, et termine par le bull. Le premier arrivé gagne.' },
  { id: 'shanghai', name: 'Shanghai', kind: 'shanghai', rounds: 7, rule: 'Au tour 1 on vise le 1, au tour 2 le 2, etc. Simple, double et triple du numéro dans le même tour : victoire immédiate.' },
  { id: 'half', name: 'La moitié', kind: 'half', rounds: 9, rule: 'On part de 40. Chaque tour a sa cible : 15, 16, un double, 17, 18, un triple, 19, 20, bull. Rien touché dans le tour : ton score est divisé par deux.' },
  { id: 'killer', name: 'Killer', kind: 'killer', min: 2, rounds: 20, opts: ['pro'], rule: 'Chacun reçoit un numéro et 3 vies. Touche ton numéro pour devenir killer, puis ceux des autres pour leur prendre des vies. Le dernier en vie gagne.' }];
// Options : titre puis [valeur, texte], la première est celle par défaut.
const OPT = {
  pro: g => g.kind === 'x01' ? ['Mode', [false, 'Simple'], [true, 'Pro : finir par un double']] : ['Touches valables', [false, 'Toutes'], [true, 'Pro : doubles seulement']],
  cut: () => ['Points', [false, 'Pour soi'], [true, 'Aux adversaires']],
  still: () => ['Numéros', [false, 'Changent jusqu\'à la première touche'], [true, 'Fixes dès le départ']],
  nb: () => ['Combien, sans le bull', [6, '6'], [4, '4'], [5, '5'], [7, '7']],
  bull: () => ['Bull', ['in', 'Toujours présent'], ['rand', 'Au hasard'], ['out', 'Sans']],
  fast: () => ['Avance', [false, 'Un numéro à la fois'], [true, 'Double +2, triple +3']] };

/* Mémoire */
const KEY = 'flechettes-camera-1';
let st = { game: 'x501', count: 2, names: [], rounds: {}, opt: {}, cam: true, auto: true, sound: true, voice: true, corners: null, cfg: null, ev: [], view: 'setup' };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
let S = null, arm = 1, timer = 0, doneAt = 0, padOpen = false, fix = -1;
const game = () => GAMES.find(g => g.id === st.game);
const rounds = () => st.rounds[st.game] || game().rounds;
const optOf = (g, k) => st.opt[g.id + k] ?? OPT[k](g)[1][0];

/* Sons et voix */
let ac;
function notes(list, type = 'triangle', vol = .3) {
  if (!st.sound) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    ac.resume();
    for (const [f, t, d, to] of list) {
      const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + .01 + t;
      o.type = type; o.frequency.setValueAtTime(f, s);
      if (to) o.frequency.exponentialRampToValueAtTime(to, s + d);
      g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(.001, s + d);
      o.connect(g).connect(ac.destination); o.start(s); o.stop(s + d);
    }
  } catch {}
}
const SND = {
  single: () => notes([[190, 0, .09, 90]]),
  miss: () => notes([[110, 0, .16, 60]], 'sine'),
  double: () => notes([[587, 0, .16], [880, .12, .32]]),
  triple: () => notes([[587, 0, .14], [784, .1, .14], [1175, .2, .45]], 'square', .13),
  bull: () => { notes([[392, 0, .8], [784, 0, .6], [1183, 0, .4]], 'sine', .22); },
  dbull: () => { notes([[300, 0, .4, 1400]], 'sawtooth', .13); notes([[1047, .38, .15], [1319, .5, .15], [1568, .62, .7], [784, .62, .7]], 'square', .1); },
  bust: () => notes([[300, 0, .22, 220], [200, .2, .5, 80]], 'sawtooth', .16),
  win: () => notes([[523, .3, .18], [659, .45, .18], [784, .6, .18], [1047, .75, .8], [659, .75, .8]], 'square', .1) };
const sndOf = d => !d.n ? 'miss' : d.n === 25 ? (d.m === 2 ? 'dbull' : 'bull') : ['single', 'double', 'triple'][d.m - 1];
const label = d => !d.n ? 'Raté' : d.n === 25 ? (d.m === 2 ? 'DB' : 'Bull') : ['', 'D', 'T'][d.m - 1] + d.n;
const spoken = d => !d.n ? 'Raté' : d.n === 25 ? (d.m === 2 ? 'Double boule' : 'Boule') : ['', 'Double ', 'Triple '][d.m - 1] + d.n;
function say(t, cut = true) {
  if (!st.voice || !window.speechSynthesis || !t) return;
  try {
    if (cut) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; u.rate = 1.1;
    const v = speechSynthesis.getVoices().find(v => /^fr/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch {}
}

/* Cible dessinée */
{
  const pt = (r, a) => `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
  const ring = (r, q, a, b, c) => `<path fill="${c}" d="M${pt(r, a)}A${r} ${r} 0 0 1 ${pt(r, b)}L${pt(q, b)}A${q} ${q} 0 0 0 ${pt(q, a)}Z"/>`;
  let h = '<circle cx="5" cy="8" r="222" fill="#8f141e"/><circle r="222" fill="#171512"/>';
  V.NUM.forEach((n, i) => {
    const a = (i - .5) * Math.PI / 10, b = a + Math.PI / 10, dark = i % 2 === 0, c = dark ? '#171512' : '#f1e2bb', k = dark ? '#cf2430' : '#0f8451';
    h += ring(162, 16, a, b, c) + ring(172, 160, a, b, k) + ring(108, 97, a, b, k);
    const [x, y] = pt(195, a + Math.PI / 20).split(' ');
    h += `<text x="${x}" y="${y}" fill="#fbf5e3" font-size="30" font-weight="600" font-family="Barlow Condensed,sans-serif" text-anchor="middle" dominant-baseline="central">${n}</text>`;
  });
  h += '<g fill="none" stroke="#b9b4a5" stroke-width="1"><circle r="172"/><circle r="160"/><circle r="108"/><circle r="97"/></g><circle r="17" fill="#0f8451" stroke="#b9b4a5"/><circle r="7.5" fill="#cf2430" stroke="#b9b4a5"/>';
  $('target').innerHTML = h;
}

/* Écran de préparation */
const seg = (items, cur) => items.map(([v, t]) => `<button data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join('');
function drawSetup() {
  const g = game();
  if (st.count < (g.min || 1)) st.count = g.min;
  $('games').innerHTML = GAMES.map(o => `<button data-v="${o.id}" aria-pressed="${o === g}">${o.name}</button>`).join('');
  $('rule').textContent = g.rule;
  $('opts').innerHTML = (g.opts || []).map(k => { const [t, ...l] = OPT[k](g); return `<div class="opt"><span>${t}</span><div class="seg" data-k="${k}">${seg(k === 'nb' ? l.slice().sort((a, b) => a[0] - b[0]) : l, optOf(g, k))}</div></div>`; }).join('');
  $('count').innerHTML = seg([1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n]), st.count);
  $('count').firstChild.disabled = g.min === 2; $('count').firstChild.style.opacity = g.min === 2 ? .35 : 1;
  $('names').innerHTML = Array.from({ length: st.count }, (_, i) => `<label><span>${i + 1}</span><input type="text" id="name${i}" data-i="${i}" maxlength="16" autocomplete="off" aria-label="Nom du joueur ${i + 1}" placeholder="Joueur ${i + 1}" value="${esc(st.names[i] || '')}"></label>`).join('');
  $('shuffle').hidden = st.count < 2;
  $('mode').innerHTML = seg([[true, 'Caméra'], [false, 'À la main']], st.cam);
  $('auto').innerHTML = seg([[true, st.cam ? 'Quand on retire les fléchettes' : 'Automatique'], [false, 'Avec un bouton']], st.auto);
  $('voice').innerHTML = seg([[true, 'Activée'], [false, 'Coupée']], st.voice);
  $('sound').innerHTML = seg([[true, 'Activés'], [false, 'Coupés']], st.sound);
  $('resume').hidden = !st.cfg || R.play(st.cfg, st.ev).over;
  drawRounds();
}
function drawRounds(skip) {
  const n = rounds();
  if (skip !== 'rounds') $('rounds').value = n;
  $('slide').value = n;
  $('presets').innerHTML = seg([10, 15, 20, 50, 100].map(v => [v, v]), n);
}
function setRounds(v, from) {
  const n = Math.round(+v);
  if (n >= 1) st.rounds[st.game] = Math.min(100, n);
  save(); drawRounds(from);
}
const cast = v => v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v;
const pick = (id, fn) => $(id).addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { fn(b.dataset.v, b); save(); drawSetup(); } });
pick('games', v => st.game = v);
pick('opts', (v, b) => st.opt[st.game + b.parentNode.dataset.k] = cast(v));
pick('count', v => st.count = +v);
pick('mode', v => st.cam = v === 'true');
pick('auto', v => st.auto = v === 'true');
pick('voice', v => { st.voice = v === 'true'; say('Triple 20'); });
pick('sound', v => { st.sound = v === 'true'; SND.double(); });
pick('presets', v => st.rounds[st.game] = +v);
$('names').addEventListener('input', e => { st.names[e.target.dataset.i] = e.target.value; save(); });
$('rounds').addEventListener('input', e => setRounds(e.target.value, 'rounds'));
$('rounds').addEventListener('change', () => drawRounds());
$('slide').addEventListener('input', e => setRounds(e.target.value));
$('try').onclick = () => { st.sound = true; save(); drawSetup(); SND.triple(); setTimeout(SND.dbull, 900); };
const nameOf = i => st.names[i]?.trim() || 'Joueur ' + (i + 1);
$('shuffle').onclick = () => {
  const a = Array.from({ length: st.count }, (_, i) => nameOf(i));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  a.forEach((n, i) => st.names[i] = n); save(); drawSetup();
};
function launch() {
  const g = game(), c = { id: g.id, title: g.name, kind: g.kind, start: g.start, random: !!g.random, cut: !!g.cut,
    rounds: rounds(), seed: Math.floor(Math.random() * 2 ** 31), names: Array.from({ length: st.count }, (_, i) => nameOf(i)) };
  for (const k of g.opts || []) c[k] = optOf(g, k);
  st.cfg = c; st.ev = []; enter();
}
// Le premier appui sert aussi à autoriser le son et la voix sur iPhone.
function enter() {
  notes([[440, 0, .01]], 'sine', .001);
  try { speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); } catch {}
  padOpen = false; fix = -1;
  if (st.cam && !eye.ready) openCam(); else show('game');
}
$('start').onclick = launch;
$('resume').onclick = enter;

/* ——— Caméra ——— */
const video = $('video');
const eye = { stream: null, corners: null, ready: false, tracker: new V.Tracker(), loop: 0, frame: null, tries: 0, net: null };
eye.net = fetch('reseau.json').then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => { const b = atob(j.poids), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); V.load(j.plan, u.buffer); return true; }).catch(() => false);
const cnv = document.createElement('canvas'), ctx = cnv.getContext('2d', { willReadFrequently: true });
let lock = null;
async function awake() { try { lock = await navigator.wakeLock.request('screen'); } catch {} }

async function startCam() {
  if (eye.stream?.active && video.videoWidth) return true;
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) return 'Ce navigateur ne donne pas accès à la caméra. Ouvre la page dans Safari.';
  try {
    eye.stream = await md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (e) {
    return e.name === 'NotFoundError' ? 'Aucune caméra trouvée sur cet appareil.' : window.claude ? 'Si tu viens d\'autoriser la caméra, appuie sur Retour puis « Reprendre la partie ». Sinon, ouvre ce lien dans Safari : l\'appli Claude ne donne pas accès à la caméra.' : 'La caméra est bloquée. Ouvre la page dans Safari, puis autorise la caméra dans le bouton à gauche de l\'adresse, « Réglages du site web ».';
  }
  video.srcObject = eye.stream;
  try { await video.play(); } catch {}
  for (let i = 0; i < 60 && !video.videoWidth; i++) await new Promise(r => setTimeout(r, 50));
  if (!video.videoWidth) return 'La caméra ne renvoie pas d\'image. Ferme les autres applis qui s\'en servent et réessaie.';
  const t = eye.stream.getVideoTracks()[0], z = t.getCapabilities?.().zoom;
  $('zoomRow').hidden = !z || !(z.max > z.min);
  if (z) { const i = $('zoom'); i.min = z.min; i.max = Math.min(z.max, 6); i.step = .1; i.value = t.getSettings().zoom || 1; }
  awake();
  return true;
}
function stopCam() {
  clearTimeout(eye.loop); eye.stream?.getTracks().forEach(t => t.stop()); eye.stream = null; video.srcObject = null; eye.ready = false;
  lock?.release?.().catch(() => {}); lock = null;
}
$('zoom').addEventListener('input', e => { eye.stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: +e.target.value }] }).catch(() => {}); found = null; drawOver(); });

/* Écran de calage */
let found = null, manual = false, busy = false;
const vw = () => video.videoWidth || 1080, vh = () => video.videoHeight || 1920;
const guide = () => ({ x: vw() / 2, y: vh() / 2, r: Math.min(vw(), vh()) * .37 });
function msg(t) { $('camMsg').textContent = t; }
async function openCam() {
  show('cam'); $('view').prepend(video);
  found = null; manual = false; $('camGo').disabled = true;
  msg('Autorise la caméra quand le téléphone le demande.'); drawOver();
  const ok = await startCam();
  if (st.view !== 'cam') return;
  if (ok !== true) { msg(ok); return; }
  $('camGo').disabled = false; drawOver();
  msg('Téléphone sur le trépied, un peu de côté pour ne pas gêner. Mets la cible, sans fléchette, dans le cercle, le 20 en haut.');
}
function shot(max = 1280) {
  const s = Math.min(1, max / Math.max(vw(), vh())), w = Math.round(vw() * s), h = Math.round(vh() * s);
  cnv.width = w; cnv.height = h; ctx.drawImage(video, 0, 0, w, h);
  return { img: ctx.getImageData(0, 0, w, h), s };
}
const scaled = (c, s) => c.map(p => [p[0] * s, p[1] * s]);
function drawOver() {
  const s = $('over'), w = vw(), h = vh(), k = Math.min(w, h) / 400;
  s.setAttribute('viewBox', `0 0 ${w} ${h}`);
  let o = '';
  if (found) {
    const H = V.fromCorners(found.corners), P = (a, m) => { const q = V.rim(a, m); return V.map(H, q[0], q[1]).map(v => v.toFixed(1)).join(' '); };
    const line = (d, c, z) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${z * k}"/>`;
    for (const m of V.RING) o += line('M' + Array.from({ length: 61 }, (_, i) => P(i * 6, m)).join('L'), '#fff', 1);
    for (let a = 9; a < 360; a += 18) o += line('M' + P(a, 16) + 'L' + P(a, 170), '#fff', .7);
    V.NUM.forEach((n, i) => { const [x, y] = P(i * 18, 190).split(' '); o += `<text x="${x}" y="${y}" fill="#fff" stroke="#000" stroke-width="${3 * k}" paint-order="stroke" font-size="${17 * k}" font-weight="700" font-family="Barlow Condensed,sans-serif" text-anchor="middle" dominant-baseline="central">${n}</text>`; });
    if (manual) found.corners.forEach((p, i) => { o += `<circle data-c="${i}" cx="${p[0]}" cy="${p[1]}" r="${24 * k}" fill="#0000"/><circle cx="${p[0]}" cy="${p[1]}" r="${9 * k}" fill="#cf2430" stroke="#fff" stroke-width="${2 * k}" pointer-events="none"/>`; });
  } else {
    const g = guide();
    o = `<path fill="#0008" fill-rule="evenodd" d="M0 0H${w}V${h}H0ZM${g.x - g.r * 1.32} ${g.y}a${g.r * 1.32} ${g.r * 1.32} 0 1 0 ${g.r * 2.64} 0a${g.r * 1.32} ${g.r * 1.32} 0 1 0 ${-g.r * 2.64} 0Z"/><circle cx="${g.x}" cy="${g.y}" r="${g.r * 1.32}" fill="none" stroke="#fff" stroke-width="${2.5 * k}"/><path d="M${g.x} ${g.y - 12 * k}v${24 * k}M${g.x - 12 * k} ${g.y}h${24 * k}" stroke="#fff" stroke-width="${2 * k}"/>`;
  }
  s.innerHTML = o;
  $('camGo').textContent = found ? 'C\'est bon, on joue' : 'Caler la cible';
  $('camAlt').hidden = !found; $('camAlt').textContent = manual ? 'Ajuster tout seul' : 'Recommencer';
}
$('camGo').onclick = async () => {
  if (busy || !eye.stream) return;
  if (found) {
    if (!await eye.net) return msg('Le module de détection n\'a pas pu se charger. Vérifie ta connexion et recharge la page.');
    st.corners = eye.corners = found.corners; eye.ready = true; eye.tries = 0; eye.tracker.reset(); save(); show('game'); return;
  }
  busy = true; msg('Je cherche la cible…'); $('camGo').disabled = true;
  await new Promise(r => setTimeout(r, 700)); // le temps que le trépied ne bouge plus
  const { img, s } = shot(), g = guide(), c = V.calibrate(img, { x: g.x * s, y: g.y * s, r: g.r * s });
  busy = false; $('camGo').disabled = false;
  const good = c.fit > .72;
  manual = !good;
  found = { corners: good ? scaled(c.corners, 1 / s) : V.CORNERS.map(p => [g.x + (p[0] - V.S / 2) / V.K / 170 * g.r, g.y + (p[1] - V.S / 2) / V.K / 170 * g.r]), fit: c.fit };
  msg(good ? 'Cible trouvée. Vérifie que les traits blancs tombent sur les fils et que les numéros sont les bons.' : 'Je n\'ai pas trouvé la cible. Rapproche le téléphone ou allume plus de lumière, puis recommence. Sinon, fais glisser les 4 points rouges sur le bord extérieur des doubles, aux fils 5/20, 6/13, 17/3 et 11/8.');
  drawOver();
};
$('camAlt').onclick = () => {
  if (manual) {
    const { img, s } = shot(), r = V.refine(img, scaled(found.corners, s), 10 * s, 3);
    if (r.fit > .6) { found = { corners: scaled(r.corners, 1 / s), fit: r.fit }; msg('Ajusté. Vérifie les traits blancs.'); } else msg('Je ne reconnais pas la cible à cet endroit. Rapproche encore les points.');
    if (r.fit > .72) manual = false;
  } else { found = null; msg('Mets la cible, sans fléchette, dans le cercle, le 20 en haut.'); }
  drawOver();
};
let drag = -1;
const toVideo = e => { const m = $('over').getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [p.x, p.y]; };
$('over').addEventListener('pointerdown', e => { if (e.target.dataset.c) { drag = +e.target.dataset.c; $('over').setPointerCapture(e.pointerId); } });
$('over').addEventListener('pointermove', e => { if (drag >= 0) { found.corners[drag] = toVideo(e); drawOver(); } });
for (const t of ['pointerup', 'pointercancel']) $('over').addEventListener(t, () => drag = -1);
$('camBack').onclick = () => { stopCam(); show('setup'); };
$('camHand').onclick = () => { stopCam(); st.cam = false; show('game'); };

/* Suivi pendant la partie */
function grab() {
  const c = eye.corners, H0 = V.fromCorners(c), P = Array.from({ length: 12 }, (_, i) => V.map(H0, ...V.rim(i * 30, 212)));
  const x0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[0])))), y0 = Math.max(0, Math.floor(Math.min(...P.map(p => p[1]))));
  const x1 = Math.min(vw(), Math.ceil(Math.max(...P.map(p => p[0])))), y1 = Math.min(vh(), Math.ceil(Math.max(...P.map(p => p[1]))));
  const s = Math.min(1, 720 / Math.max(x1 - x0, y1 - y0)), w = Math.max(2, Math.round((x1 - x0) * s)), h = Math.max(2, Math.round((y1 - y0) * s));
  if (cnv.width !== w || cnv.height !== h) { cnv.width = w; cnv.height = h; }
  ctx.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  const local = c.map(p => [(p[0] - x0) * s, (p[1] - y0) * s]), img = ctx.getImageData(0, 0, w, h);
  return { img, local, back: q => q.map(p => [p[0] / s + x0, p[1] / s + y0]) };
}
function status(t, s = '') { $('eyeT').textContent = t; $('eyeS').textContent = s; }
function idle() {
  if (S.over) return status('Partie terminée');
  if (S.done) return status('Retire les fléchettes', st.auto ? 'Le joueur suivant arrive tout seul.' : 'Puis appuie sur « Joueur suivant ».');
  status(S.turn.length ? 'Fléchette ' + (S.turn.length + 1) + ' sur 3' : 'À toi, ' + S.players[S.cur].name, S.turn.length ? 'Une erreur ? Touche la case à corriger.' : '');
}
function drawThumb(f) {
  const c = $('thumb').getContext('2d'), I = c.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const p = (y * 2 * V.S + x * 2) * 3, q = (y * 256 + x) * 4; I.data[q] = f[p]; I.data[q + 1] = f[p + 1]; I.data[q + 2] = f[p + 2]; I.data[q + 3] = 255; }
  c.putImageData(I, 0, 0);
  c.lineWidth = 5; c.strokeStyle = '#fff';
  for (const d of eye.tracker.darts) { c.beginPath(); c.arc(d.x / 2, d.y / 2, 9, 0, 7); c.stroke(); }
}
// Le téléphone a bougé : on recale sur l'image actuelle. Renvoie vrai si la cible est bien là.
function realign(g, wide) {
  const c = g.local, r = Math.hypot(c[0][0] - c[2][0], c[0][1] - c[2][1]) / 2;
  const n = wide ? V.calibrate(g.img, { x: (c[0][0] + c[2][0]) / 2, y: (c[0][1] + c[2][1]) / 2, r }) : V.refine(g.img, c, r * .03, 2);
  if (n.fit < .7) return false;
  st.corners = eye.corners = g.back(n.corners); save();
  return V.warp(g.img, n.H);
}
let lastThumb = 0;
function tick() {
  clearTimeout(eye.loop);
  if (st.view !== 'game' || !st.cam || !eye.ready) return;
  const t0 = performance.now();
  try {
    if (video.readyState >= 2 && !document.hidden) {
      const g = grab(), f = V.warp(g.img, V.fromCorners(g.local)), k = eye.tracker;
      k.room = S.done ? 0 : 3 - S.turn.length;
      if (!k.ref) status('Un instant…', 'Je mémorise la cible vide.');
      const had = !!k.ref, ev = k.push(f, () => realign(g, false));
      if (!had && k.ref) {
        // Première image stable : dernier réglage fin du calage
        const n = realign(g, false); if (n) k.ref = k.empty = k.last = n;
        idle();
      }
      for (const e of ev) onEye(e, g, f);
      if (ev.length || t0 - lastThumb > 1000) { lastThumb = t0; drawThumb(k.last); }
    }
  } catch (e) { console.error(e); }
  eye.loop = setTimeout(tick, Math.max(40, 140 - (performance.now() - t0)));
}
function onEye(e, g, f) {
  const k = eye.tracker;
  if (e.type === 'dart') { if (!S.done) { fix = -1; throwDart({ m: e.m, n: e.n, px: Math.round(e.x), py: Math.round(e.y), near: e.near < 1.6 ? 1 : 0 }); } idle(); }
  if (e.type === 'hidden') { eye.tries = 0; status(S.done || S.turn.length ? 'Je vois quelqu\'un devant' : 'Vue cachée', 'J\'attends que la cible soit dégagée.'); }
  if (e.type === 'back') idle();
  if (e.type === 'unsure') { status('Fléchette pas reconnue', 'Touche une case pour l\'entrer, ou « Raté ».'); say('Pas reconnue'); }
  if (e.type === 'clear') {
    if (S.over) return;
    if (st.auto && (S.done || S.turn.length)) { while (!S.done) { st.ev.push({ m: 1, n: 0 }); S = R.play(st.cfg, st.ev); } if (S.over) return finish(); next(); }
    idle();
  }
  if (e.type === 'stuck') {
    if (eye.tries++ > 6) return status('Je ne vois plus la cible', 'Touche la petite image pour recaler.');
    // Cible dégagée mais image différente : lumière changée ou téléphone déplacé
    const n = realign(g, true);
    if (n) { k.ref = k.last = n; if (!k.darts.length) k.empty = n; k.hidden = false; k.quiet = 0; eye.tries = 0; idle(); }
  }
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !st.cam || !eye.ready) return;
  awake();
  if (!eye.stream?.active || eye.stream.getVideoTracks()[0].muted) { eye.stream?.getTracks().forEach(t => t.stop()); eye.stream = null; const ok = await startCam(); if (ok !== true) return status('Caméra arrêtée', ok); }
  video.play().catch(() => {}); tick();
});
$('thumbB').onclick = () => { eye.ready = false; openCam(); };

/* Partie */
const MARK = ['', '<path d="M6 18 18 6"/>', '<path d="M6 18 18 6M6 6l12 12"/>', '<path d="M7.5 16.5l9-9M7.5 7.5l9 9"/><circle cx="12" cy="12" r="10"/>'];
const tname = t => t === 25 ? 'Bull' : t === 'D' ? 'un double' : t === 'T' ? 'un triple' : t;
const aim = () => {
  const c = st.cfg, p = S.players[S.cur];
  if (c.kind === 'cricket') return S.targets;
  if (c.kind === 'clock') return [R.clockTarget(p.pos)];
  if (c.kind === 'shanghai' || c.kind === 'half') return [R.roundTarget(c, S.round)];
  if (c.kind === 'killer') return p.killer ? S.players.filter(o => o !== p && o.score > 0).map(o => o.number) : [p.number];
  return null;
};
function info() {
  const c = st.cfg, p = S.players[S.cur], t = aim(), nb = S.targets.length;
  if (S.bust) return 'Trop haut, tour annulé : retour à ' + p.score;
  if (S.halved) return 'Rien touché : score divisé par deux';
  if (c.kind === 'x01') {
    if (S.done) return '';
    const o = R.checkout(p.score, 3 - S.turn.length, c.pro);
    return o ? 'Finition possible : ' + o.map(label).join(', ') : c.pro ? 'Finir par un double' : '';
  }
  if (c.kind === 'cricket') return c.random && !c.still && S.locked.length < nb ? `Fixés : ${S.locked.length} sur ${nb}. Les autres vont changer.` : '';
  if (c.kind === 'killer') return p.killer ? 'Killer ! Vise : ' + t.join(', ') : 'Touche le ' + (c.pro ? 'double ' : '') + p.number + ' pour devenir killer';
  return t ? 'À viser : ' + tname(t[0]) : '';
}
function drawGame() {
  const c = st.cfg, p = S.players[S.cur], t = aim(), many = S.players.length;
  const pro = c.pro && c.kind !== 'cricket' ? ' pro' : '';
  $('title').textContent = c.title + pro;
  $('round').textContent = `${c.kind === 'cricket' ? p.name + ', tour' : 'Tour'} ${S.round} sur ${c.rounds}`;
  $('mute').textContent = st.sound || st.voice ? 'Son activé' : 'Son coupé';
  const withAvg = c.kind === 'x01' || c.kind === 'count';
  const stat = q => 'MPR ' + fr(R.mpr(q)) + (withAvg ? ', moy.\u00a0' + fr(R.avg(q), 1) : '');
  const unit = c.kind === 'killer' ? ' vies' : c.kind === 'clock' ? ' sur 21' : '';
  const extra = q => c.kind === 'killer' ? ` (n° ${q.number}${q.killer ? ', killer' : ''})` : '';
  let h;
  if (c.kind === 'cricket') {
    const cell = (cls, i, x) => `<div class="${cls}${i === S.cur ? ' on' : ''}">${x}</div>`;
    h = `<div class="cricket" style="grid-template-columns:60px repeat(${many},minmax(0,1fr))"><div class="name"></div>` + S.players.map((q, i) => cell('name', i, esc(many > 4 ? q.name.replace(/^Joueur (?=\d$)/, 'J') : q.name))).join('') +
      '<div><small>Points</small></div>' + S.players.map((q, i) => cell('pt', i, q.score)).join('') +
      S.targets.map(n => {
        const shut = S.players.every(q => (q.hits[n] || 0) >= 3) ? ' shut' : '', free = c.random && !c.still && !S.locked.includes(n) ? ' free' : '';
        return `<div class="t${shut}${free}">${n === 25 ? 'Bull' : n}</div>` + S.players.map((q, i) => cell('c' + shut, i, `<svg viewBox="0 0 24 24" role="img" aria-label="${q.hits[n] || 0} touches">${MARK[q.hits[n] || 0]}</svg>`)).join('');
      }).join('') + '<div><small>MPR</small></div>' + S.players.map((q, i) => cell('m', i, fr(R.mpr(q)))).join('') + '</div>';
    h += `<p class="info" role="status">${esc(info())}</p>`;
  } else {
    h = `<div class="now"><div><div class="who">${esc(p.name)}</div><div class="soft">${stat(p)}${extra(p)}</div><p class="info" role="status">${esc(info())}</p></div><div class="big">${p.score}</div></div>`;
    if (many > 1) h += '<div class="rows">' + S.players.map((q, i) => `<div class="${i === S.cur ? 'on' : ''}${c.kind === 'killer' && !q.score ? ' dead' : ''}"><b>${esc(q.name)}</b><strong>${q.score}</strong><small>${stat(q)}${extra(q)}</small></div>`).join('') + '</div>';
    if (unit) h += `<p class="info soft">Score affiché : ${c.kind === 'killer' ? 'vies restantes' : 'numéros validés sur 21'}</p>`;
  }
  $('board').innerHTML = h;
  $('board').classList.toggle('far', st.cam);
  const sum = c.kind === 'cricket' ? [S.turnMarks, S.turnMarks > 1 ? 'marques' : 'marque'] : withAvg ? [S.turnPts, 'points'] : [S.turn.filter(d => d.hit).length, 'touché'];
  $('darts').innerHTML = [0, 1, 2].map(i => { const d = S.turn[i], e = d && st.ev[S.idx[i]]; return `<button class="d ${d ? (d.n ? 's' + (d.n === 25 ? d.m + 1 : d.m) : '') + (d.hit ? '' : ' off') + (e?.near ? ' near' : '') : ''}${fix === i ? ' fix' : ''}" data-i="${i}" aria-label="Fléchette ${i + 1}${d ? ' : ' + label(d) : ''}, corriger">${d ? label(d) : ''}</button>`; }).join('') +
    `<output>${sum[0]}<small>${sum[1]}</small></output><button id="undo" ${st.ev.length ? '' : 'disabled'}>Annuler</button>`;
  const cont = S.done && !S.over, padOn = !st.cam || padOpen;
  $('eye').hidden = $('quick').hidden = !st.cam;
  $('miss').disabled = S.done; $('miss').style.opacity = S.done ? .4 : 1;
  $('kb').textContent = padOpen ? 'Fermer' : 'Clavier';
  $('pad').hidden = !padOn; $('game').classList.toggle('compact', st.cam);
  $('fixT').hidden = fix < 0; $('fixT').textContent = `Bonne valeur pour la fléchette ${fix + 1} :`;
  $('keys').className = 'keys arm' + arm;
  for (const b of $('keys').children) {
    const k = b.dataset.k, n = +k;
    if (n >= 1 && n <= 20) b.textContent = ['', 'D', 'T'][arm - 1] + n;
    if (k === 'D' || k === 'T') b.setAttribute('aria-pressed', arm === (k === 'D' ? 2 : 3));
    const num = n === 50 ? 25 : n;
    b.classList.toggle('dim', num > 0 && !!t && typeof t[0] === 'number' && !t.includes(num));
  }
  const btn = cont && !st.cam && fix < 0;
  $('pad').classList.toggle('done', btn);
  $('next').hidden = !btn;
  if (btn) {
    let i = S.cur; do i = (i + 1) % many; while (c.kind === 'killer' && !S.players[i].score);
    $('next').innerHTML = `${many > 1 ? 'Au tour de ' + esc(S.players[i].name) : 'Tour suivant'}<small>Retire les fléchettes, puis appuie ici</small>`;
  }
}
$('keys').innerHTML = Array.from({ length: 20 }, (_, i) => `<button data-k="${i + 1}" class="${(i + Math.floor(i / 5)) % 2 ? 'b' : 'a'}">${i + 1}</button>`).join('') +
  [['D', 'dbl', 'Double'], ['T', 'tpl', 'Triple'], ['25', 'bull', 'Bull'], ['50', 'dbull', 'Double bull'], ['0', 'miss', 'Raté']].map(([k, c, t]) => `<button data-k="${k}" class="x ${c}">${t}</button>`).join('');
$('keys').addEventListener('click', e => {
  const k = e.target.closest('button')?.dataset.k;
  if (!k || (S.done && fix < 0)) return;
  if (k === 'D' || k === 'T') { const m = k === 'D' ? 2 : 3; arm = arm === m ? 1 : m; return drawGame(); }
  const n = +k, d = n === 50 ? { m: 2, n: 25 } : n === 25 ? { m: arm === 2 ? 2 : 1, n } : n === 0 ? { m: 1, n } : { m: arm, n };
  if (fix >= 0) {
    // Correction d'une fléchette du tour en cours
    clearTimeout(timer); $('pad').inert = false;
    st.ev[S.idx[fix]] = d; fix = -1; arm = 1; if (st.cam) padOpen = false;
    update(); say(spoken(d));
    if (S.over) finish(); else if (st.cam) idle();
  } else throwDart(d);
  if (st.cam) idle();
});
function throwDart(d) {
  if (S.done) return;
  st.ev.push(d); arm = 1; update();
  S.bust ? SND.bust() : SND[sndOf(d)]();
  const p = S.players[S.cur], c = st.cfg;
  let t = spoken(d);
  if (S.bust) t = 'Trop haut';
  else if (S.done && !S.over && c.kind === 'x01') t += `. ${S.turnPts} points. Reste ${p.score}`;
  else if (S.done && !S.over && c.kind === 'count') t += `. ${S.turnPts} points`;
  if (st.cam) say(t);
  if (S.done) doneAt = Date.now();
  if (S.over) finish();
  else if (S.done && st.auto && !st.cam) timer = setTimeout(next, 1500);
}
function finish() {
  const l = R.ranking(st.cfg, S).filter(r => r.rank === 1);
  SND.win(); if (st.cam) say(S.players.length > 1 ? (l.length > 1 ? 'Égalité' : l[0].p.name + ' gagne la partie') : 'Partie terminée', false);
  $('pad').inert = true; clearTimeout(timer); timer = setTimeout(() => show('end'), st.cam ? 3500 : 900);
}
function next() {
  clearTimeout(timer); st.ev.push({ x: 1 }); arm = 1; fix = -1; update();
  if (st.cam) { say(S.players.length > 1 ? 'À toi, ' + S.players[S.cur].name : '', false); idle(); }
}
$('next').onclick = () => { if (Date.now() - doneAt > 350) next(); };
$('miss').onclick = () => { throwDart({ m: 1, n: 0 }); idle(); };
$('skip').onclick = () => {
  if (S.over) return;
  while (!S.done) { st.ev.push({ m: 1, n: 0 }); S = R.play(st.cfg, st.ev); }
  if (S.over) { update(); return finish(); }
  next();
};
$('kb').onclick = () => { padOpen = !padOpen; fix = -1; arm = 1; drawGame(); };
function undo() {
  clearTimeout(timer); $('pad').inert = false;
  if (st.ev.at(-1)?.x) st.ev.pop();
  st.ev.pop(); arm = 1; fix = -1; update(); if (st.cam) idle();
}
$('darts').addEventListener('click', e => {
  if (e.target.id === 'undo') return undo();
  const b = e.target.closest('.d'); if (!b) return;
  const i = +b.dataset.i;
  if (i < S.turn.length) { fix = fix === i ? -1 : i; if (st.cam) padOpen = fix >= 0; clearTimeout(timer); }
  else if (st.cam && !S.done) { fix = -1; padOpen = true; }
  arm = 1; drawGame();
});
$('mute').onclick = () => { const on = !(st.sound || st.voice); st.sound = st.voice = on; if (!on) try { speechSynthesis.cancel(); } catch {} save(); drawGame(); SND.double(); };
$('quit').onclick = () => { stopCam(); show('setup'); };
function update() { S = R.play(st.cfg, st.ev); save(); drawGame(); }

/* Synthèse */
function drawEnd() {
  const c = st.cfg, list = R.ranking(c, S), first = list.filter(r => r.rank === 1), solo = list.length === 1;
  const done = S.reason !== 'limit';
  const title = solo ? (done ? 'Partie réussie, ' + list[0].p.name : 'Partie terminée') : first.length > 1 ? 'Égalité : ' + first.map(r => r.p.name).join(', ') : first[0].p.name + ' gagne';
  const why = S.reason === 'shanghai' ? 'Shanghai au tour ' + S.round : done ? 'Terminé au tour ' + S.round : 'Limite de ' + c.rounds + ' tours atteinte';
  const top = Math.max(...list.map(r => R.mpr(r.p)), .01);
  const x = c.kind === 'x01' || c.kind === 'count';
  const cols = [['Joueur', (p, r) => (solo ? '' : r.rank + '. ') + esc(p.name)],
    [{ x01: 'Reste', killer: 'Vies', clock: 'Validés' }[c.kind] || 'Points', p => p.score], ['MPR', p => fr(R.mpr(p))],
    ...(x ? [['Moyenne', p => fr(R.avg(p), 1)]] : []), ['Meilleur tour', p => x ? p.bestPts : p.bestMarks + (p.bestMarks > 1 ? ' marques' : ' marque')],
    ['Doubles', p => p.doubles], ['Triples', p => p.triples], ['Bulls', p => p.bulls], ['Doubles bulls', p => p.dbulls], ['Fléchettes', p => p.darts]];
  $('end').innerHTML = `<div class="win"><div class="wrap"><h1>${esc(title)}</h1><p>${esc(c.title)}${c.pro ? ' pro' : ''}. ${why}.</p></div></div><div class="wrap">
    <div class="bars"><h2>MPR, marques par tour</h2>${list.map(({ p }) => `<div><b>${esc(p.name)}</b><span><i style="width:${R.mpr(p) / top * 100}%"></i></span><strong>${fr(R.mpr(p))}</strong></div>`).join('')}</div>
    <table><thead><tr>${cols.map(k => `<th>${k[0]}</th>`).join('')}</tr></thead><tbody>${list.map(r => '<tr>' + cols.map(k => `<td data-l="${k[0]}">${k[1](r.p, r)}</td>`).join('') + '</tr>').join('')}</tbody></table>
    <div class="acts"><button id="again">Rejouer</button><button id="menu">Changer de jeu</button><button id="fix">Corriger la dernière fléchette</button></div></div>`;
  $('again').onclick = () => { st.cfg = { ...c, seed: Math.floor(Math.random() * 2 ** 31) }; st.ev = []; enter(); };
  $('menu').onclick = () => { stopCam(); show('setup'); };
  $('fix').onclick = () => { st.ev.pop(); enter(); };
}
function show(v) {
  clearTimeout(timer); clearTimeout(eye.loop); arm = 1; $('pad').inert = false;
  if (v === 'game' || v === 'end') { S = R.play(st.cfg, st.ev); v = S.over ? 'end' : 'game'; }
  st.view = v; save();
  if (v !== 'cam') document.body.append(video);
  for (const id of ['setup', 'cam', 'game', 'end']) $(id).hidden = id !== v;
  ({ setup: drawSetup, cam: drawOver, game: drawGame, end: drawEnd })[v]();
  if (v === 'game' && st.cam) { eye.tracker.rebase(); idle(); video.play().catch(() => {}); tick(); }
  scrollTo(0, 0);
}
function boot(d) {
  let old = d && d.view ? d : null;
  if (!old) try { old = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (old) st = { ...st, ...old };
  // La caméra demande un appui : une partie en cours se reprend depuis l'accueil.
  try { show(st.cfg && st.view !== 'setup' && !(st.cam && st.view !== 'end') ? st.view : 'setup'); } catch { st.cfg = null; st.ev = []; show('setup'); }
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => st);
hot?.ready ? hot.ready(boot) : boot(hot?.data);
if ('serviceWorker' in navigator && location.hostname.endsWith('github.io')) navigator.serviceWorker.register('sw.js').catch(() => {});
globalThis.__eye = eye;
}
