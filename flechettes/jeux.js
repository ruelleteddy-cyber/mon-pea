// Règles des jeux, reprises de « Partie de fléchettes » et de « Cricket aléatoire ».
// Une partie = une configuration + la liste des actions ; l'état est toujours recalculé depuis le début,
// donc « annuler » retire juste la dernière action et « corriger » en remplace une.
// Action : {m, n} une fléchette (m = 1, 2, 3 ; n = 0 raté, 1-20, 25 bull) ou {x: 1} joueur suivant.
(function () {
  const HALF = [15, 16, 'D', 17, 18, 'T', 19, 20, 25];
  const CRICKET = [20, 19, 18, 17, 16, 15, 25];

  function rng(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function draw(pool, count, rand) {
    const p = pool.slice(), out = [];
    while (out.length < count) out.push(p.splice(Math.floor(rand() * p.length), 1)[0]);
    return out;
  }
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const clockTarget = pos => (pos >= 21 ? 25 : pos);

  function play(cfg, events) {
    const rand = rng(cfg.seed), nb = cfg.nb || 6, bull = cfg.bull || 'rand';
    const start = cfg.kind === 'x01' ? cfg.start : cfg.kind === 'half' ? 40 : cfg.kind === 'killer' ? 3 : 0;
    const S = {
      cur: 0, round: 1, turn: [], idx: [], done: false, bust: false, halved: false,
      over: false, reason: '', winner: -1, targets: [], locked: [], turnPts: 0, turnMarks: 0,
      players: cfg.names.map(name => ({
        name, score: start, marks: 0, darts: 0, pts: 0, singles: 0, doubles: 0, triples: 0, bulls: 0, dbulls: 0,
        bestPts: 0, bestMarks: 0, hits: {}, pos: 1, number: 0, killer: false, out: 0
      }))
    };
    if (cfg.kind === 'cricket') {
      S.targets = CRICKET.slice();
      if (cfg.random) {
        S.targets = bull === 'rand' ? draw([...range(1, 20), 25], nb + 1, rand) : [...draw(range(1, 20), nb, rand), ...(bull === 'in' ? [25] : [])];
        if (cfg.still) S.targets.sort((a, b) => (a === 25) - (b === 25) || b - a);
      }
    }
    if (cfg.kind === 'killer') draw(range(1, 20), S.players.length, rand).forEach((n, i) => (S.players[i].number = n));
    let turnStart = start;

    const alive = p => cfg.kind !== 'killer' || p.score > 0;
    function following() {
      let c = S.cur, r = S.round;
      do { c++; if (c >= S.players.length) { c = 0; r++; } } while (!alive(S.players[c]));
      return { c, r };
    }
    function win(i, reason) { S.over = true; S.done = true; S.winner = i; S.reason = reason; }

    function endTurn() {
      const p = S.players[S.cur];
      S.done = true;
      if (cfg.kind === 'half' && !S.turn.some(d => d.hit)) { p.score = Math.floor(p.score / 2); S.halved = true; }
      p.bestPts = Math.max(p.bestPts, S.turnPts);
      p.bestMarks = Math.max(p.bestMarks, S.turnMarks);
      if (!S.over && following().r > cfg.rounds) { S.over = true; S.reason = 'limit'; }
    }

    function dart(m, n) {
      const p = S.players[S.cur], v = m * n, d = { m, n, hit: false };
      let marks = 0;
      S.turn.push(d);
      p.darts++;
      if (n === 25) m === 2 ? p.dbulls++ : p.bulls++;
      else if (n) m === 3 ? p.triples++ : m === 2 ? p.doubles++ : p.singles++;
      p.pts += v; S.turnPts += v;

      if (cfg.kind === 'x01' || cfg.kind === 'count') {
        if (n >= 15) marks = m;
        d.hit = n > 0;
      }
      if (cfg.kind === 'count') p.score += v;
      if (cfg.kind === 'x01') {
        const left = p.score - v;
        if (left < 0 || (cfg.pro && (left === 1 || (left === 0 && m !== 2)))) {
          p.score = turnStart; S.bust = true;
          p.pts -= S.turnPts; S.turnPts = 0;
          p.darts += 3 - S.turn.length; // un tour brûlé compte 3 fléchettes
        } else {
          p.score = left;
          if (left === 0) win(S.cur, 'finish');
        }
      }
      if (cfg.kind === 'cricket' && S.targets.includes(n)) {
        d.hit = true;
        if (!S.locked.includes(n)) S.locked.push(n);
        const had = p.hits[n] || 0, closing = Math.min(m, 3 - had), extra = m - closing;
        const open = S.players.filter(o => o !== p && (o.hits[n] || 0) < 3);
        p.hits[n] = had + closing;
        marks = closing + (open.length ? extra : 0);
        if (extra) { if (cfg.cut) open.forEach(o => (o.score += extra * n)); else if (open.length) p.score += extra * n; }
      }
      if (cfg.kind === 'cricket' && S.targets.every(t => (p.hits[t] || 0) >= 3) &&
          S.players.every(o => (cfg.cut ? p.score <= o.score : p.score >= o.score))) win(S.cur, 'finish');
      if (cfg.kind === 'clock' && n === clockTarget(p.pos)) {
        d.hit = true; marks = m;
        if (p.pos === 21) { p.pos = 22; p.score = 21; win(S.cur, 'finish'); }
        else { p.pos = Math.min(21, p.pos + (cfg.fast ? m : 1)); p.score = p.pos - 1; }
      }
      if (cfg.kind === 'shanghai' && n === roundTarget(cfg, S.round)) {
        d.hit = true; marks = m; p.score += v;
        if (n !== 25 && [1, 2, 3].every(k => S.turn.some(t => t.hit && t.m === k))) win(S.cur, 'shanghai');
      }
      if (cfg.kind === 'half') {
        const t = roundTarget(cfg, S.round);
        if (n && (t === 'D' ? m === 2 : t === 'T' ? m === 3 : t === n)) { d.hit = true; marks = m; p.score += v; }
      }
      if (cfg.kind === 'killer' && n && (!cfg.pro || m === 2)) {
        const o = S.players.find(q => q.number === n);
        if (o === p && !p.killer) { p.killer = d.hit = true; marks = m; }
        else if (o && o !== p && p.killer && o.score > 0) {
          d.hit = true; marks = m; o.score--;
          if (!o.score) o.out = S.players.filter(q => q.out).length + 1;
          if (S.players.filter(q => q.score > 0).length === 1) win(S.cur, 'finish');
        }
      }
      p.marks += marks; S.turnMarks += marks;
      if (S.over || S.bust || S.turn.length === 3) endTurn();
    }

    function next() {
      const f = following();
      S.cur = f.c; S.round = f.r;
      S.turn = []; S.idx = []; S.done = S.bust = S.halved = false; S.turnPts = S.turnMarks = 0;
      turnStart = S.players[S.cur].score;
      if (cfg.random && !cfg.still) {
        // Les numéros jamais touchés sont remplacés par d'autres, différents de ceux affichés.
        const free = S.targets.map((t, i) => i).filter(i => !S.locked.includes(S.targets[i]) && !(bull === 'in' && S.targets[i] === 25));
        const pool = [...range(1, 20), ...(bull === 'rand' ? [25] : [])].filter(n => !S.targets.includes(n));
        draw(pool, Math.min(free.length, pool.length), rand).forEach((n, k) => (S.targets[free[k]] = n));
      }
    }

    events.forEach((e, i) => {
      if (S.over) return;
      if (e.x) { if (S.done) next(); } else if (!S.done) { S.idx.push(i); dart(e.m, e.n); }
    });
    return S;
  }

  function roundTarget(cfg, round) {
    if (cfg.kind === 'shanghai') return clockTarget(((round - 1) % 21) + 1);
    if (cfg.kind === 'half') return HALF[(round - 1) % HALF.length];
    return null;
  }

  const mpr = p => (p.darts ? (p.marks / p.darts) * 3 : 0);
  const avg = p => (p.darts ? (p.pts / p.darts) * 3 : 0);

  // Classement final, avec rang partagé en cas d'égalité parfaite.
  function ranking(cfg, S) {
    const hits = p => Object.values(p.hits).reduce((a, b) => a + b, 0);
    const low = cfg.kind === 'x01' || (cfg.kind === 'cricket' && cfg.cut);
    const cmp = (a, b) => {
      const w = (b.i === S.winner) - (a.i === S.winner);
      if (w) return w;
      const s = low ? a.p.score - b.p.score : b.p.score - a.p.score;
      if (s) return s;
      if (cfg.kind === 'cricket') return hits(b.p) - hits(a.p);
      if (cfg.kind === 'killer') return b.p.out - a.p.out || b.p.killer - a.p.killer;
      return 0;
    };
    const list = S.players.map((p, i) => ({ p, i })).sort(cmp);
    list.forEach((r, k) => (r.rank = k && !cmp(list[k - 1], r) ? list[k - 1].rank : k + 1));
    return list;
  }

  // Proposition de finition pour les jeux 01 : liste de fléchettes, ou null.
  const ORDER = [20, 16, 18, 12, 10, 8, 14, 4, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];
  const singles = [...range(1, 20).reverse(), 25].map(n => ({ m: 1, n }));
  const doubles = [...ORDER, 25].map(n => ({ m: 2, n }));
  const triples = range(1, 20).reverse().map(n => ({ m: 3, n }));
  function checkout(left, darts, pro) {
    const ends = pro ? doubles : [...singles, ...doubles, ...triples];
    const one = v => [...singles, ...triples, ...doubles].find(d => d.m * d.n === v);
    for (const e of ends) if (e.m * e.n === left) return [e];
    if (darts > 1) for (const e of ends) { const a = one(left - e.m * e.n); if (a) return [a, e]; }
    if (darts > 2) for (const mid of [singles, [...triples, ...doubles]])
      for (const e of ends) for (const a of [...triples, { m: 2, n: 25 }]) {
        const b = mid.find(d => d.m * d.n === left - e.m * e.n - a.m * a.n);
        if (b) return [a, b, e];
      }
    return null;
  }

  const api = { play, ranking, mpr, avg, checkout, roundTarget, clockTarget };
  if (typeof module !== 'undefined') module.exports = api; else globalThis.Rules = api;
})();
