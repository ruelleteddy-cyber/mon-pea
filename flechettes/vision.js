// Vision de l'appli fléchettes : calage de la cible, comparaison avant/après, repérage de la pointe.
// Repère « redressé » : image SxS, centre de la cible au milieu, K pixels par millimètre, le 20 en haut.
(function () {
  const S = 512, K = S / 410, NET = 160;
  const RING = [6.35, 15.9, 99, 107, 162, 170];
  const NUM = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

  /* Homographies (tableaux de 9) */
  function homography(s, d) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = s[i], [u, v] = d[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        if (f) for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    return [...A.map((r, i) => r[8] / r[i]), 1];
  }
  const map = (H, x, y) => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };
  // Quatre repères sur le bord extérieur du double, aux fils 5/20, 3/17, 11/8 et 6/13.
  const rim = (deg, mm = 170) => { const a = deg * Math.PI / 180; return [S / 2 + mm * K * Math.sin(a), S / 2 - mm * K * Math.cos(a)]; };
  const CORNERS = [-9, 81, 171, 261].map(a => rim(a));
  const fromCorners = c => homography(CORNERS, c);

  /* Image redressée, 3 octets par pixel. img = {data: RGBA, width, height}, H : redressé -> img */
  function warp(img, H, n = S) {
    const out = new Uint8Array(n * n * 3), { data: D, width: W, height: Q } = img, z = S / n;
    for (let j = 0, o = 0; j < n; j++) {
      const v = (j + .5) * z;
      for (let i = 0; i < n; i++, o += 3) {
        const u = (i + .5) * z, w = H[6] * u + H[7] * v + H[8];
        const x = (H[0] * u + H[1] * v + H[2]) / w - .5, y = (H[3] * u + H[4] * v + H[5]) / w - .5;
        const x0 = Math.floor(x), y0 = Math.floor(y);
        if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= Q - 1) continue;
        const fx = x - x0, fy = y - y0, p = (y0 * W + x0) * 4, q = p + W * 4;
        const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
        out[o] = D[p] * a + D[p + 4] * b + D[q] * c + D[q + 4] * d + .5;
        out[o + 1] = D[p + 1] * a + D[p + 5] * b + D[q + 1] * c + D[q + 5] * d + .5;
        out[o + 2] = D[p + 2] * a + D[p + 6] * b + D[q + 2] * c + D[q + 6] * d + .5;
      }
    }
    return out;
  }

  /* Points d'une fléchette plantée en (x, y) du repère redressé */
  function score(x, y) {
    const dx = (x - S / 2) / K, dy = (y - S / 2) / K, r = Math.hypot(dx, dy);
    if (r <= RING[0]) return { m: 2, n: 25 };
    if (r <= RING[1]) return { m: 1, n: 25 };
    if (r > RING[5]) return { m: 1, n: 0 };
    const n = NUM[Math.floor(((Math.atan2(dx, -dy) * 180 / Math.PI + 369) % 360) / 18)];
    return { m: r > RING[2] && r <= RING[3] ? 3 : r > RING[4] ? 2 : 1, n };
  }
  // Distance (mm) au fil le plus proche : sert à signaler les cas serrés.
  function margin(x, y) {
    const dx = (x - S / 2) / K, dy = (y - S / 2) / K, r = Math.hypot(dx, dy);
    let m = Math.min(...RING.map(q => Math.abs(r - q)));
    if (r > RING[1] && r < RING[5]) { const a = ((Math.atan2(dx, -dy) * 180 / Math.PI + 369) % 18); m = Math.min(m, r * Math.sin(Math.min(a, 18 - a) * Math.PI / 180)); }
    return m;
  }

  /* Calage : on cherche l'homographie dont le dessin de cible colle le mieux à l'image.
     Clarté (cases noires/blanches) et rouge/vert (anneaux), par corrélation, donc insensible à l'éclairage. */
  const PTS = (() => {
    const p = [];
    const add = (r, a, l, c) => p.push([...rim(a, r), l, c]);
    for (let s = 0; s < 20; s++) {
      const dark = s % 2 === 0, l = dark ? -1 : 1, c = dark ? 1 : -1;
      for (const o of [-7, -3.5, 0, 3.5, 7]) {
        const a = s * 18 + o;
        for (const r of [30, 45, 60, 75, 90, 95.5, 110.5, 120, 135, 150, 158.5]) add(r, a, l, 0);
        for (const r of [100.5, 103, 105.5, 163.5, 166, 168.5]) add(r, a, null, c);
        for (const r of [174, 180]) add(r, a, -1, 0);
      }
      for (const r of [9, 11, 13.5]) add(r, s * 18, null, -1);
      if (s % 4 === 0) add(3, s * 18, null, 1);
    }
    return p;
  })();
  function planes(img, max) {
    const f = Math.max(1, Math.max(img.width, img.height) / max), w = Math.floor(img.width / f), h = Math.floor(img.height / f);
    const L = new Float32Array(w * h), C = new Float32Array(w * h), N = Math.max(1, Math.round(f));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, k = 0;
      const X = Math.floor(x * f), Y = Math.floor(y * f);
      for (let j = 0; j < N && Y + j < img.height; j++) for (let i = 0; i < N && X + i < img.width; i++, k++) {
        const p = ((Y + j) * img.width + X + i) * 4; r += img.data[p]; g += img.data[p + 1]; b += img.data[p + 2];
      }
      r /= k; g /= k; b /= k;
      L[y * w + x] = Math.sqrt((r + g + b) / 3); C[y * w + x] = (r - g) / (r + g + b + 40);
    }
    return { L, C, w, h, f };
  }
  function blur(P, r) {
    const run = (A, w, h) => {
      const T = new Float32Array(w * h), O = new Float32Array(w * h);
      for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x < w; x++) { if (x + r < w) s += A[y * w + x + r]; if (x - r - 1 >= 0) s -= A[y * w + x - r - 1]; if (x >= 0) T[y * w + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1); } }
      for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y < h; y++) { if (y + r < h) s += T[(y + r) * w + x]; if (y - r - 1 >= 0) s -= T[(y - r - 1) * w + x]; if (y >= 0) O[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1); } }
      return O;
    };
    return { ...P, L: run(run(P.L, P.w, P.h), P.w, P.h), C: run(run(P.C, P.w, P.h), P.w, P.h) };
  }
  function fit(P, H, step = 1) {
    if (!H) return -2;
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0, m = 0, c = 0, d = 0, cc = 0, dd = 0, cd = 0, off = 0;
    for (let i = 0; i < PTS.length; i += step) {
      const [u, v, l, k] = PTS[i], w = H[6] * u + H[7] * v + H[8];
      const x = Math.floor((H[0] * u + H[1] * v + H[2]) / w / P.f), y = Math.floor((H[3] * u + H[4] * v + H[5]) / w / P.f);
      if (!(w > 0) || x < 0 || y < 0 || x >= P.w || y >= P.h) { off++; continue; }
      const q = y * P.w + x;
      if (l !== null) { const z = P.L[q]; n++; a += z; b += l; aa += z * z; bb += l * l; ab += z * l; }
      const z = P.C[q]; m++; c += z; d += k; cc += z * z; dd += k * k; cd += z * k;
    }
    if (n < 50) return -2;
    const r1 = (n * ab - a * b) / Math.sqrt(Math.max(1e-9, (n * aa - a * a) * (n * bb - b * b))), r2 = (m * cd - c * d) / Math.sqrt(Math.max(1e-9, (m * cc - c * c) * (m * dd - d * d)));
    return (r1 + r2) / 2 - off * step / PTS.length;
  }
  function descend(P, c, size, min, step) {
    let best = fit(P, fromCorners(c), step), d = size;
    c = c.map(p => p.slice());
    // Mouvements d'ensemble (déplacer, agrandir, tourner, étirer) puis coin par coin
    const cx = () => c.reduce((s, p) => s + p[0], 0) / 4, cy = () => c.reduce((s, p) => s + p[1], 0) / 4;
    const R = Math.max(1, Math.hypot(c[0][0] - c[2][0], c[0][1] - c[2][1]) / 2);
    const moves = [(p, e) => [p[0] + e, p[1]], (p, e) => [p[0], p[1] + e], (p, e, X, Y) => [p[0] + (p[0] - X) * e / R, p[1]], (p, e, X, Y) => [p[0], p[1] + (p[1] - Y) * e / R],
      (p, e, X, Y) => [p[0] - (p[1] - Y) * e / R, p[1] + (p[0] - X) * e / R], (p, e, X, Y) => [p[0] + (p[0] - X) * e / R, p[1] + (p[1] - Y) * e / R]];
    while (d > min) {
      let moved = false;
      const attempt = t => { const s = fit(P, fromCorners(t), step); if (s > best + 1e-6) { best = s; c = t; moved = true; return true; } return false; };
      for (const m of moves) for (const e of [d, -d]) { const X = cx(), Y = cy(); while (attempt(c.map(p => m(p, e, X, Y)))); }
      for (let i = 0; i < 4; i++) for (const [x, y] of [[d, 0], [-d, 0], [0, d], [0, -d]]) attempt(c.map((p, k) => k === i ? [p[0] + x, p[1] + y] : p));
      if (!moved) d /= 2;
    }
    return { corners: c, fit: best };
  }
  // guide = {x, y, r} : cercle où la cible est attendue, en pixels de l'image.
  function calibrate(img, guide) {
    const base = planes(img, 480), P0 = blur(base, Math.max(2, Math.round(guide.r / base.f / 28)));
    const tries = [];
    for (let s = .7; s <= 1.36; s *= 1.1) for (const sx of [1, .85, .7]) for (const sy of sx < 1 ? [1] : [1, .85, .7])
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const a of [-7, 0, 7]) {
        const r = guide.r * s, x = guide.x + i * guide.r * .1, y = guide.y + j * guide.r * .1;
        const c = [-9, 81, 171, 261].map(t => { const q = (t + a) * Math.PI / 180; return [x + r * sx * Math.sin(q), y - r * sy * Math.cos(q)]; });
        tries.push({ c, f: fit(P0, fromCorners(c), 5) });
      }
    tries.sort((a, b) => b.f - a.f);
    let best = null;
    for (const t of tries.slice(0, 14)) {
      const d = descend(P0, t.c, guide.r * .06, guide.r * .012, 3);
      if (!best || d.fit > best.fit) best = d;
    }
    return refine(img, best.corners, guide.r * .03, 2);
  }
  function refine(img, corners, size, wide) {
    const P = planes(img, 1000);
    let c = corners;
    if (wide) c = descend(blur(P, wide), c, size, 1, 2).corners;
    const d = descend(blur(P, 1), c, Math.min(size, 4), .12, 1);
    return { ...d, H: fromCorners(d.corners) };
  }

  /* Comparaison de deux images redressées */
  const INNER = (() => { const m = new Uint8Array(256 * 256); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) m[y * 256 + x] = Math.hypot(x - 127.5, y - 127.5) < 200 * K / 2 ? 1 : 0; return m; })();
  function gains(a, b) {
    const g = [];
    for (let c = 0; c < 3; c++) {
      const h = [];
      for (let y = 40; y < S - 40; y += 12) for (let x = 40; x < S - 40; x += 12) { const p = (y * S + x) * 3 + c; if (a[p] > 25 && a[p] < 245) h.push((b[p] + 1) / (a[p] + 1)); }
      h.sort((p, q) => p - q);
      g.push(h.length ? Math.min(2, Math.max(.5, h[h.length >> 1])) : 1);
    }
    return g;
  }
  // Ombre portée, lumière qui change d'un côté : gain local, médiane par carreau de 32 pixels.
  function shade(a, b, g) {
    const N = 16, R = new Float32Array(N * N), O = new Float32Array(N * N);
    const med = h => { h.sort((p, q) => p - q); return h.length ? h[h.length >> 1] : 1; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = [];
      for (let y = 2; y < 32; y += 4) for (let x = 2; x < 32; x += 4) { const p = ((j * 32 + y) * S + i * 32 + x) * 3, q = a[p] * g[0] + a[p + 1] * g[1] + a[p + 2] * g[2]; if (q > 45) h.push((b[p] + b[p + 1] + b[p + 2]) / q); }
      R[j * N + i] = h.length > 8 ? med(h) : 1;
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h = [];
      for (let y = Math.max(0, j - 1); y <= Math.min(N - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(N - 1, i + 1); x++) h.push(R[y * N + x]);
      O[j * N + i] = Math.min(1.8, Math.max(.55, med(h)));
    }
    return (x, y) => { // x, y sur 512
      const u = Math.min(N - 1.001, Math.max(0, x / 32 - .5)), v = Math.min(N - 1.001, Math.max(0, y / 32 - .5)), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * N + i;
      return (O[k] * (1 - p) + O[k + 1] * p) * (1 - q) + (O[k + N] * (1 - p) + O[k + N + 1] * p) * q;
    };
  }
  // Renvoie la part de la cible qui a changé et les taches, de la plus grande à la plus petite.
  function compare(a, b, thr = 26) {
    const n = 256, g = gains(a, b), lo = shade(a, b, g), D = new Float32Array(n * n), T = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (!INNER[i]) continue;
      let m = 0; const z = lo(x * 2 + 1, y * 2 + 1);
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const o of [0, 3, S * 3, S * 3 + 3]) { const p = (y * 2 * S + x * 2) * 3 + o + c; s += b[p] - a[p] * g[c] * z; }
        m = Math.max(m, Math.abs(s) / 4);
      }
      D[i] = m;
    }
    let total = 0;
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      const s = (D[i] * 2 + D[i - 1] + D[i + 1] + D[i - n] + D[i + n]) / 6;
      if (s > thr) { T[i] = 1; total++; }
    }
    // Taches : on relie les pixels à moins de 3 pixels
    const seen = new Uint8Array(n * n), blobs = [];
    for (let i = 0; i < n * n; i++) if (T[i] && !seen[i]) {
      const st = [i]; seen[i] = 1; let k = 0, sx = 0, sy = 0, w = 0, xx = 0, yy = 0, xy = 0, x0 = n, x1 = 0, y0 = n, y1 = 0;
      while (st.length) {
        const p = st.pop(), x = p % n, y = (p / n) | 0; k++; sx += x * D[p]; sy += y * D[p]; w += D[p]; xx += x * x * D[p]; yy += y * y * D[p]; xy += x * y * D[p];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let j = Math.max(0, y - 3); j <= Math.min(n - 1, y + 3); j++) for (let q = Math.max(0, x - 3); q <= Math.min(n - 1, x + 3); q++) { const r = j * n + q; if (T[r] && !seen[r]) { seen[r] = 1; st.push(r); } }
      }
      if (k >= 14) {
        // Axe principal : sur une fléchette vue de côté, la pointe est à un bout de la tache.
        const mx = sx / w, my = sy / w, a = xx / w - mx * mx, c = yy / w - my * my, b = xy / w - mx * my, t = Math.atan2(2 * b, a - c) / 2, l = Math.sqrt(Math.max(0, (a + c) / 2 + Math.hypot((a - c) / 2, b))) * 1.5;
        blobs.push({ area: k, x: mx * 2 + 1, y: my * 2 + 1, long: Math.hypot(x1 - x0, y1 - y0) * 2, dx: Math.cos(t) * l * 2, dy: Math.sin(t) * l * 2 });
      }
    }
    blobs.sort((p, q) => q.area - p.area);
    return { share: total / 48000, blobs };
  }

  /* Réseau de neurones (petit U-Net) : deux images -> carte de probabilité de la nouvelle pointe */
  let W = null;
  function load(meta, buf) {
    // Poids en float16
    const u = new Uint16Array(buf), f = new Float32Array(u.length);
    for (let i = 0; i < u.length; i++) {
      const h = u[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
      f[i] = s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024));
    }
    W = {}; let o = 0;
    for (const [k, len] of meta) { W[k] = f.subarray(o, o + len); o += len; }
  }
  function conv(x, ci, n, name, co, k, s, act = true) {
    const w = W[name + '.w'], b = W[name + '.b'], m = n / s, out = new Float32Array(co * m * m), p = k >> 1;
    if (k === 1) {
      for (let o = 0; o < co; o++) {
        const O = out.subarray(o * m * m, (o + 1) * m * m); O.fill(b[o]);
        for (let i = 0; i < ci; i++) { const v = w[o * ci + i], I = x.subarray(i * n * n, (i + 1) * n * n); for (let q = 0; q < O.length; q++) O[q] += v * I[q]; }
        if (act) for (let q = 0; q < O.length; q++) if (O[q] < 0) O[q] = 0;
      }
      return out;
    }
    // Bord de zéros
    const N = n + 2, X = new Float32Array(ci * N * N);
    for (let i = 0; i < ci; i++) for (let y = 0; y < n; y++) X.set(x.subarray((i * n + y) * n, (i * n + y + 1) * n), (i * N + y + 1) * N + 1);
    for (let o = 0; o < co; o++) {
      const O = out.subarray(o * m * m, (o + 1) * m * m); O.fill(b[o]);
      for (let i = 0; i < ci; i++) {
        const q = (o * ci + i) * 9, a0 = w[q], a1 = w[q + 1], a2 = w[q + 2], a3 = w[q + 3], a4 = w[q + 4], a5 = w[q + 5], a6 = w[q + 6], a7 = w[q + 7], a8 = w[q + 8], B = i * N * N;
        for (let y = 0; y < m; y++) {
          let r = B + y * s * N, t = r + N, u = t + N, z = y * m;
          for (let c = 0; c < m; c++, r += s, t += s, u += s, z++)
            O[z] += a0 * X[r] + a1 * X[r + 1] + a2 * X[r + 2] + a3 * X[t] + a4 * X[t + 1] + a5 * X[t + 2] + a6 * X[u] + a7 * X[u + 1] + a8 * X[u + 2];
        }
      }
      if (act) for (let q = 0; q < O.length; q++) if (O[q] < 0) O[q] = 0;
    }
    return out;
  }
  function upcat(a, ca, n, b, cb) {
    const m = n * 2, o = new Float32Array((ca + cb) * m * m);
    for (let c = 0; c < ca; c++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) o[(c * m + y) * m + x] = a[(c * n + (y >> 1)) * n + (x >> 1)];
    o.set(b, ca * m * m); return o;
  }
  function run(x) {
    const a = conv(conv(x, 6, 160, 'e0', 24, 3, 2), 24, 80, 'e1', 24, 3, 1);
    const b = conv(conv(a, 24, 80, 'e2', 48, 3, 2), 48, 40, 'e3', 48, 3, 1);
    const c = conv(conv(b, 48, 40, 'e4', 96, 3, 2), 96, 20, 'e5', 96, 3, 1);
    const d = conv(conv(c, 96, 20, 'e6', 128, 3, 2), 128, 10, 'e7', 128, 3, 1);
    let y = conv(conv(upcat(d, 128, 10, c, 96), 224, 20, 'l3', 64, 1, 1), 64, 20, 'd3', 64, 3, 1);
    y = conv(conv(upcat(y, 64, 20, b, 48), 112, 40, 'l2', 48, 1, 1), 48, 40, 'd2', 48, 3, 1);
    y = conv(conv(upcat(y, 48, 40, a, 24), 72, 80, 'l1', 24, 1, 1), 24, 80, 'd1', 24, 3, 1);
    const h = conv(y, 24, 80, 'out', 1, 1, 1, false);
    let none = W['none.b'][0];
    for (let k = 0; k < 128; k++) { let s = 0; for (let i = 0; i < 100; i++) s += d[k * 100 + i]; none += W['none.w'][k] * s / 100; }
    return { h, none };
  }
  // Cherche une pointe nouvelle dans la fenêtre centrée sur (cx, cy). Renvoie {x, y, p} ou p faible.
  function tip(a, b, cx, cy) {
    const x = new Float32Array(6 * NET * NET), X = Math.round(cx) - NET / 2, Y = Math.round(cy) - NET / 2, A = NET * NET, g = gains(a, b);
    for (let j = 0; j < NET; j++) for (let i = 0; i < NET; i++) {
      const u = X + i, v = Y + j, q = j * NET + i, inb = u >= 0 && v >= 0 && u < S && v < S, p = (v * S + u) * 3;
      for (let c = 0; c < 3; c++) {
        const k = 2 - c, bb = inb ? b[p + k] / 255 : 0, aa = inb ? Math.min(1, a[p + k] * g[k] / 255) : 0; // ordre bleu, vert, rouge
        x[c * A + q] = bb - .5; x[(c + 3) * A + q] = (bb - aa) * 2;
      }
    }
    const { h, none } = run(x);
    let mx = none, bi = 0;
    for (let i = 0; i < h.length; i++) { if (h[i] > mx) mx = h[i]; if (h[i] > h[bi]) bi = i; }
    let Z = Math.exp(none - mx);
    for (let i = 0; i < h.length; i++) Z += Math.exp(h[i] - mx);
    const bx = bi % 80, by = (bi / 80) | 0; let s = 0, sx = 0, sy = 0, near = 0;
    for (let y = Math.max(0, by - 4); y <= Math.min(79, by + 4); y++) for (let q = Math.max(0, bx - 4); q <= Math.min(79, bx + 4); q++) {
      const e = Math.exp(h[y * 80 + q] - mx); near += e;
      if (Math.abs(y - by) <= 2 && Math.abs(q - bx) <= 2) { s += e; sx += e * q; sy += e * y; }
    }
    return { x: X + sx / s * 2 + 1, y: Y + sy / s * 2 + 1, p: near / Z };
  }

  /* Suivi image par image. push(img redressée) renvoie des événements :
     {type:'dart', x, y, p, m, n}, {type:'clear'}, {type:'hidden'}, {type:'back'} */
  class Tracker {
    constructor() { this.reset(); }
    reset() { this.empty = this.ref = this.last = null; this.quiet = 0; this.darts = []; this.hidden = false; this.touched = false; this.room = 3; }
    // Nouveau point de départ : la cible telle qu'elle est maintenant.
    rebase() { this.ref = this.empty = null; this.quiet = 0; this.darts = []; this.touched = false; this.hidden = false; }
    motion(a, b) {
      let n = 0, t = 0;
      for (let y = 20; y < S - 20; y += 6) for (let x = 20; x < S - 20; x += 6) { const p = (y * S + x) * 3; t++; if (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]) > 66) n++; }
      return n / t;
    }
    push(f, realign = null, calm = 2) {
      const ev = [], L = this.last; this.last = f;
      if (!L) return ev;
      const mv = this.motion(L, f);
      this.quiet = mv < .0025 ? this.quiet + 1 : 0;
      if (this.quiet < calm) return ev;
      if (!this.ref) { this.ref = this.empty = f; return ev; }
      if (this.quiet > calm && this.quiet % 8) return ev;   // déjà regardé, on revient de temps en temps
      let d = compare(this.ref, f);
      if (d.share > .16) { // quelqu'un devant la cible, ou lumière changée
        if (!this.hidden) { this.hidden = true; ev.push({ type: 'hidden' }); }
        this.touched = true;
        // Lumière changée : l'image ressemble toujours à une cible vide ? L'appli tranche (voir recheck).
        if (this.quiet >= 24) ev.push({ type: 'stuck' });
        return ev;
      }
      if (this.hidden) { this.hidden = false; ev.push({ type: 'back' }); }
      if ((this.darts.length || this.touched) && this.same(f)) {
        this.ref = this.empty = f; this.darts = []; this.touched = false; ev.push({ type: 'clear' }); return ev;
      }
      let { cand, found } = this.search(d, f);
      if (!cand.length) { if (!d.blobs.length) { this.ref = f; if (!this.darts.length && !this.touched && this.same(f)) this.empty = f; } return ev; }
      if (!found.length && this.room > 0 && d.blobs.length >= 3 && d.share > .01 && realign) {
        // Rien de net mais des différences partout : le téléphone a pu bouger. On recale et on regarde encore.
        const n = realign();
        if (n) { const e = compare(this.ref, n); if (e.share < d.share) { f = this.last = n; d = e; ({ cand, found } = this.search(d, f)); if (!cand.length) { this.ref = f; return ev; } } }
      }
      if (!found.length && this.room > 0 && cand[0].area >= 90 && cand[0].long >= 30 && !this.touched) ev.push({ type: 'unsure' });
      this.ref = f;
      this.darts.push(...found); ev.push(...found);
      return ev;
    }
    search(d, f) {
      const cand = d.blobs.filter(b => b.area >= 22 && b.long >= 14).slice(0, 6), found = [];
      if (!this.room) return { cand, found };
      // De la plus grande tache à la plus petite ; on s'arrête dès qu'une fléchette est nette et que le reste est négligeable.
      const seen = [];
      for (const b of cand) {
        const sure = seen.find(o => o.t.p > .7);
        if (sure && b.area < cand[0].area * .35) break;
        let t = tip(this.ref, f, b.x, b.y);
        if (b.long > 60 && t.p < .95) for (const e of [1, -1]) { const u = tip(this.ref, f, b.x + e * b.dx, b.y + e * b.dy); if (u.p > t.p) t = u; }
        seen.push({ b, t });
      }
      seen.sort((p, q) => q.t.p - p.t.p);
      for (const { b, t } of seen) {
        // Une deuxième fléchette en même temps doit être très nette.
        if (found.length >= this.room || t.p < (found.length ? .8 : .2)) break;
        if (found.some(o => Math.hypot(o.x - t.x, o.y - t.y) < 12) || (found.length && b.area < cand[0].area * .35)) continue;
        const u = this.again(this.ref, f, b, t);
        if (u.p >= .35) found.push({ type: 'dart', ...u, ...score(u.x, u.y), near: margin(u.x, u.y) });
      }
      return { cand, found };
    }
    // Deuxième regard, recentré sur la pointe trouvée
    again(a, b, blob, t) {
      const u = tip(a, b, (t.x + blob.x) / 2, (t.y + blob.y) / 2);
      if (Math.hypot(u.x - t.x, u.y - t.y) < 3) return { x: (t.x + u.x) / 2, y: (t.y + u.y) / 2, p: Math.max(t.p, u.p) };
      return u.p > t.p ? u : t;
    }
    same(f) { if (!this.empty) return false; const d = compare(this.empty, f); return d.share < .004 && !d.blobs.some(b => b.area >= 60); }
  }

  const api = { S, K, RING, NUM, CORNERS, rim, homography, map, fromCorners, warp, score, margin, planes, fit, calibrate, refine, compare, load, tip, run, Tracker };
  if (typeof module !== 'undefined') module.exports = api; else globalThis.Vision = api;
})();
