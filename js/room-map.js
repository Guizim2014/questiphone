/**
 * room-map.js: monta a sala em 3D a partir de imagens de profundidade.
 *
 *   align()      a IA devolve profundidade sem escala; o chão, os pontos do rastreador e o que já foi
 *                escaneado dizem quantos metros ela vale
 *   integrate()  funde cada imagem num volume (TSDF): erros soltos somem na média, ar livre é escavado
 *   mesh()       extrai a superfície, com normal, tipo e hora em que apareceu
 *   planes()     reconhece chão, paredes e teto; o resto é móvel
 *   solids()     caixas para a física
 *
 * Metros, Y para cima, chão em y = 0. Sem DOM: roda em worker e no Node.
 */

export const CLASS = { floor: 0, wall: 1, ceiling: 2, object: 3 };
const D2R = Math.PI / 180;

export class RoomMap {
  constructor({ size = 16, height = 3.2, voxel = .08, center = [0, 0] } = {}) {
    this.s = voxel; this.nx = this.nz = Math.round(size / voxel); this.ny = Math.round(height / voxel);
    this.ox = center[0] - size / 2; this.oz = center[1] - size / 2; this.oy = -.24;
    const n = this.nx * this.ny * this.nz;
    this.d = new Float32Array(n).fill(1); this.w = new Float32Array(n); this.born = new Uint16Array(n);
    this.box = null;                                   // faixa de voxels já observada
    this.frames = 0; this.tick = 1; this.eyes = []; this.walls = []; this.ceilingY = 0;
  }
  idx(x, y, z) { return (y * this.nz + z) * this.nx + x; }

  /* ---- 1. escala ---- */
  /**
   * Encontra a, b tais que 1/z = a·D + b. D: saída da rede (W×H, maior = mais perto).
   * cam: { R, p, f, cx, cy } nas coordenadas de D. anchors: [u, v, 1/z, erro]…
   */
  align(D, W, H, cam, anchors, rnd = Math.random) {
    const { R, p, f, cx, cy } = cam, S = [];                    // [D, 1/z, peso, tipo, tolerância]
    for (let i = 0; i < anchors.length; i += 4) {
      const u = anchors[i], v = anchors[i + 1]; if (u < 2 || v < 2 || u > W - 3 || v > H - 3) continue;
      S.push([D[Math.round(v) * W + Math.round(u)], anchors[i + 2], 1 / (1 + anchors[i + 3] * 12), 0]);
    }
    const nA = S.length, wA = nA ? Math.min(1, nA / 40) / S.reduce((s, x) => s + x[2], 0) : 0;
    const floor = [], st = Math.max(6, Math.round(W / 40));
    for (let v = st >> 1; v < H; v += st) for (let u = st >> 1; u < W; u += st) {
      const x = (u - cx) / f, y = -(v - cy) / f, ry = R[3] * x + R[4] * y - R[5];
      if (ry < -.1) { const iz = -ry / p[1]; if (iz > .14) floor.push([D[v * W + u], iz, 1, 1]); }
    }
    const model = [];
    if (this.frames > 1) for (let v = st; v < H; v += st * 1.5 | 0) for (let u = st; u < W; u += st * 1.5 | 0) {
      const x = (u - cx) / f, y = -(v - cy) / f, z = this.raycast(p, [R[0] * x + R[1] * y - R[2], R[3] * x + R[4] * y - R[5], R[6] * x + R[7] * y - R[8]], 5.5, true);
      if (z > .3) model.push([D[v * W + u], 1 / z, 1, 2]);
    }
    const total = Math.ceil(W / st) * Math.ceil(H / st), all = [...S, ...floor, ...model]; if (all.length < 24) return null;
    const kF = 1.1 / total, kM = model.length ? .9 / Math.max(model.length, total * .2) : 0;
    for (const s of all) { s[4] = s[1] * (s[3] === 1 ? .055 : .08) + .006; s[5] = s[3] === 0 ? s[2] * wA * 1.3 : s[3] === 1 ? kF : kM; }
    const score = (a, b) => {
      let g = 0;
      for (const s of all) { const e = Math.abs(a * s[0] + b - s[1]) / s[4]; if (e < 1) g += s[5] * (1 - e * e); }
      for (const s of floor) if (a * s[0] + b < s[1] * .86 - .01) g -= kF * .9;       // nada existe abaixo do chão
      return g;
    };
    let best = 0, A = 0, B = 0;
    const pools = [S, floor, model].filter(x => x.length > 7);
    for (let it = 0; it < 260; it++) {
      const P = pools[it % pools.length], Q = rnd() < .5 ? P : pools[rnd() * pools.length | 0], s = P[rnd() * P.length | 0], t = Q[rnd() * Q.length | 0], dd = s[0] - t[0];
      if (Math.abs(dd) < .02) continue;
      const a = (s[1] - t[1]) / dd, b = s[1] - a * s[0]; if (!(a > .01) || a > 12) continue;
      const g = score(a, b); if (g > best) { best = g; A = a; B = b; }
    }
    if (!A) return null;
    for (let it = 0; it < 4; it++) {
      let w = 0, x = 0, y = 0, xx = 0, xy = 0;
      for (const s of all) { const e = Math.abs(A * s[0] + B - s[1]) / s[4]; if (e > 1.6) continue; const k = s[5] / (s[1] * s[1]) * (1 - e / 1.7); w += k; x += k * s[0]; y += k * s[1]; xx += k * s[0] * s[0]; xy += k * s[0] * s[1]; }
      const det = w * xx - x * x; if (Math.abs(det) < 1e-12) break;
      const a = (w * xy - x * y) / det, b = (y - a * x) / w; if (!(a > .01)) break;
      if (score(a, b) < best * .97) break; A = a; B = b;
    }
    const hit = (l, k = 1) => l.reduce((n, s) => n + (Math.abs(A * s[0] + B - s[1]) < s[4] * k), 0);
    const q = { a: A, b: B, score: best, anchors: hit(S) / Math.max(1, nA), nA, floor: hit(floor) / total, model: model.length ? hit(model, 1.4) / model.length : -1, nM: model.length };
    // Precisa de apoio de verdade: chão visível, pontos do rastreador ou sala já escaneada.
    q.ok = (q.floor > .09 || (nA > 14 && q.anchors > .5) || (q.nM > 20 && q.model > .5)) && !(q.nM > 30 && q.model < .28 && q.floor < .2);
    return q;
  }

  /* ---- 2. fusão ---- */
  /** Converte a saída da rede em metros e marca com 0 as bordas de objetos, que a rede borra. */
  static toDepth(D, W, H, a, b, out = new Float32Array(W * H)) {
    for (let i = 0; i < out.length; i++) { const iz = a * D[i] + b; out[i] = iz > .12 ? 1 / iz : 0; }
    const z = Float32Array.from(out), r = Math.max(1, Math.round(W / 220));
    for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) {
      const i = y * W + x, c = z[i]; if (!c) continue;
      // Compara a segunda diferença: superfícies inclinadas passam, degraus não.
      const h = 1 / z[i - r] + 1 / z[i + r] - 2 / c, v = 1 / z[i - r * W] + 1 / z[i + r * W] - 2 / c;
      if (Math.abs(h) * c > .05 || Math.abs(v) * c > .05 || Math.max(z[i - r], z[i + r], z[i - r * W], z[i + r * W]) > c * 1.22) out[i] = 0;
    }
    for (let x = 0; x < W; x++) for (let k = 0; k < r; k++) out[k * W + x] = out[(H - 1 - k) * W + x] = 0;
    for (let y = 0; y < H; y++) for (let k = 0; k < r; k++) out[y * W + k] = out[y * W + W - 1 - k] = 0;
    return out;
  }
  integrate(Z, W, H, { R, p, f, cx, cy }, trust = 1, far = 5) {
    const { s, nx, ny, nz, ox, oy, oz, d, w } = this;
    // Caixa que envolve o cone de visão.
    const lo = [p[0], p[1], p[2]], hi = [p[0], p[1], p[2]];
    for (const [u, v] of [[0, 0], [W, 0], [0, H], [W, H]]) { const x = (u - cx) / f, y = -(v - cy) / f, r = [R[0] * x + R[1] * y - R[2], R[3] * x + R[4] * y - R[5], R[6] * x + R[7] * y - R[8]]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] + r[k] * far); hi[k] = Math.max(hi[k], p[k] + r[k] * far); } }
    const c = (v, n) => Math.max(0, Math.min(n - 1, v));
    const x0 = c(Math.floor((lo[0] - ox) / s), nx), x1 = c(Math.ceil((hi[0] - ox) / s), nx), y0 = c(Math.floor((lo[1] - oy) / s), ny), y1 = c(Math.ceil((hi[1] - oy) / s), ny), z0 = c(Math.floor((lo[2] - oz) / s), nz), z1 = c(Math.ceil((hi[2] - oz) / s), nz);
    const B = this.box ??= [x0, y0, z0, x1, y1, z1]; for (let k = 0; k < 3; k++) { B[k] = Math.min(B[k], [x0, y0, z0][k]); B[k + 3] = Math.max(B[k + 3], [x1, y1, z1][k]); }
    let touched = 0;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const Y = oy + (y + .5) * s - p[1], Zw = oz + (z + .5) * s - p[2]; let X = ox + (x0 + .5) * s - p[0];
      let xc = R[0] * X + R[3] * Y + R[6] * Zw, yc = R[1] * X + R[4] * Y + R[7] * Zw, zc = -(R[2] * X + R[5] * Y + R[8] * Zw), i = this.idx(x0, y, z);
      const ax = R[0] * s, ay = R[1] * s, az = -R[2] * s;
      for (let x = x0; x <= x1; x++, i++, xc += ax, yc += ay, zc += az) {
        if (zc < .25 || zc > far) continue;
        const q = f / zc, u = Math.round(cx + xc * q), v = Math.round(cy - yc * q); if (u < 0 || v < 0 || u >= W || v >= H) continue;
        const m = Z[v * W + u]; if (!m || m > far + .6) continue;
        const tr = Math.max(.2, .055 * m + .1), sd = m - zc; if (sd < -tr) continue;
        const val = sd > tr ? 1 : sd / tr, k = trust * (sd > tr ? .45 : 1) / (.5 + m * m * .22), W0 = w[i];
        d[i] = (d[i] * W0 + val * k) / (W0 + k); w[i] = Math.min(9, W0 + k); touched++;
      }
    }
    this.frames++; this.tick++; if (!this.eyes.some(e => Math.hypot(e[0] - p[0], e[2] - p[2]) < .25)) this.eyes.push([p[0], p[1], p[2]]);
    return touched;
  }

  /* ---- 3. superfície ---- */
  /** Surface nets: um vértice por célula cortada, ligado aos vizinhos. min: confiança mínima. */
  mesh(min = .22) {
    if (!this.box) return null;
    const { s, nx, nz, d, w, born } = this, [x0, y0, z0, x1, y1, z1] = this.box, ny = this.ny, sy = nx * nz, sz = nx;
    const X1 = Math.min(x1, nx - 2), Y1 = Math.min(y1, ny - 2), Z1 = Math.min(z1, nz - 2), wx = X1 - x0 + 2, wz = Z1 - z0 + 2;
    let prev = new Int32Array(wx * wz).fill(-1), cur = new Int32Array(wx * wz).fill(-1);
    const pos = [], nor = [], age = [], idx = []; const c = CORN.map(([a, b, e]) => a + b * sy + e * sz), g = new Float32Array(8);
    for (let y = y0; y <= Y1; y++) {
      cur.fill(-1);
      for (let z = z0; z <= Z1; z++) for (let x = x0; x <= X1; x++) {
        const i = (y * nz + z) * nx + x; let mask = 0, ok = true;
        for (let k = 0; k < 8; k++) { const q = i + c[k]; if (w[q] < min) { ok = false; break; } g[k] = d[q]; if (g[k] < 0) mask |= 1 << k; }
        if (!ok || mask === 0 || mask === 255) continue;
        let px = 0, py = 0, pz = 0, n = 0;
        for (const [a, b] of EDGES) { const A = g[a], Bv = g[b]; if ((A < 0) === (Bv < 0)) continue; const t = A / (A - Bv), P = CORN[a], Q = CORN[b]; px += P[0] + (Q[0] - P[0]) * t; py += P[1] + (Q[1] - P[1]) * t; pz += P[2] + (Q[2] - P[2]) * t; n++; }
        px /= n; py /= n; pz /= n;
        let gx = g[1] + g[3] + g[5] + g[7] - g[0] - g[2] - g[4] - g[6], gy = g[2] + g[3] + g[6] + g[7] - g[0] - g[1] - g[4] - g[5], gz = g[4] + g[5] + g[6] + g[7] - g[0] - g[1] - g[2] - g[3];
        const l = Math.hypot(gx, gy, gz) || 1;
        if (!born[i]) born[i] = this.tick;
        const id = pos.length / 3, o = (z - z0 + 1) * wx + (x - x0 + 1); cur[o] = id;
        pos.push(this.ox + (x + .5 + px) * s, this.oy + (y + .5 + py) * s, this.oz + (z + .5 + pz) * s); nor.push(gx / l, gy / l, gz / l); age.push(born[i]);
        // Faces nas três arestas que saem do canto 0.
        const s0 = g[0] < 0, quad = (a, b, e, f2, flip) => { if (a < 0 || b < 0 || e < 0 || f2 < 0) return; flip ? idx.push(a, b, e, b, f2, e) : idx.push(a, e, b, b, e, f2); };
        if (s0 !== (g[1] < 0)) quad(id, cur[o - wx], prev[o], prev[o - wx], !s0);
        if (s0 !== (g[2] < 0)) quad(id, cur[o - 1], cur[o - wx], cur[o - wx - 1], !s0);
        if (s0 !== (g[4] < 0)) quad(id, prev[o], cur[o - 1], prev[o - 1], !s0);
      }
      const t = prev; prev = cur; cur = t;
    }
    return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), age: Uint16Array.from(age), idx: Uint32Array.from(idx) };
  }

  /* ---- 4. chão, paredes, teto ---- */
  planes(m) {
    const n = m.pos.length / 3, cls = new Uint8Array(n).fill(CLASS.object), { pos, nor } = m, a2 = this.s * this.s;
    // Teto: pico de faces viradas para baixo.
    const hy = new Float32Array(80); let floorN = 0;
    for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1], ny = nor[i * 3 + 1]; if (ny > .7 && Math.abs(y) < .13) { cls[i] = CLASS.floor; floorN++; } else if (ny < -.7 && y > 1.9) hy[Math.min(79, y / .05 | 0)]++; }
    let by = 0; for (let i = 1; i < 79; i++) if (hy[i - 1] + hy[i] + hy[i + 1] > by) { by = hy[i - 1] + hy[i] + hy[i + 1]; this.ceilingY = (i + .5) * .05; }
    if (by * a2 < .5) this.ceilingY = 0;
    if (this.ceilingY) for (let i = 0; i < n; i++) if (nor[i * 3 + 1] < -.55 && Math.abs(pos[i * 3 + 1] - this.ceilingY) < .16) cls[i] = CLASS.ceiling;
    // Rumo das paredes: quase todas são perpendiculares entre si.
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { if (Math.abs(nor[i * 3 + 1]) > .3 || pos[i * 3 + 1] < .25) continue; const a = Math.atan2(nor[i * 3], nor[i * 3 + 2]) * 4; sx += Math.cos(a); sy += Math.sin(a); }
    const th = this.yaw = Math.atan2(sy, sx) / 4, found = [];
    for (let k = 0; k < 4; k++) {
      const a = th + k * Math.PI / 2, nx = Math.sin(a), nz = Math.cos(a), bin = .05, off = 400, hist = new Float32Array(800), list = [];
      for (let i = 0; i < n; i++) { if (nor[i * 3] * nx + nor[i * 3 + 2] * nz < .8) continue; const e = pos[i * 3] * nx + pos[i * 3 + 2] * nz, b = Math.floor(e / bin) + off; if (b > 0 && b < 799) { hist[b]++; list.push(i); } }
      const used = new Uint8Array(800);
      for (let r = 0; r < 6; r++) {
        let bi = 0, bv = 0; for (let b = 2; b < 798; b++) { const v = hist[b - 1] + hist[b] + hist[b + 1]; if (!used[b] && v > bv) { bv = v; bi = b; } }
        if (bv * a2 < .7) break;
        for (let b = Math.max(0, bi - 5); b <= Math.min(799, bi + 5); b++) used[b] = 1;
        // Extensão: ao longo da parede e na altura. Baixa demais é móvel.
        let se = 0, cnt = 0, top = 0, low = 9; const c0 = (bi - off + .5) * bin, along = new Map(), mem = [];
        for (const i of list) { const e = pos[i * 3] * nx + pos[i * 3 + 2] * nz; if (Math.abs(e - c0) > .15) continue; se += e; cnt++; const y = pos[i * 3 + 1]; top = Math.max(top, y); low = Math.min(low, y); mem.push(i); const t = Math.floor((pos[i * 3] * nz - pos[i * 3 + 2] * nx) / .16); const q = along.get(t) || [9, 0]; q[0] = Math.min(q[0], y); q[1] = Math.max(q[1], y); along.set(t, q); }
        const tall = [...along].filter(([, q]) => q[1] > 1.55 && q[1] - q[0] > .5);
        // Sem ver o topo: vale como parede o plano mais externo, com quase nada escaneado atrás dele.
        if (tall.length * .16 < .55 || top < 1.7) {
          if (top < 1.15 || along.size * .16 < .9) continue;
          let behind = 0; for (let i = 0; i < n; i++) if (pos[i * 3] * nx + pos[i * 3 + 2] * nz < c0 - .3 && along.has(Math.floor((pos[i * 3] * nz - pos[i * 3 + 2] * nx) / .16))) behind++;
          if (behind > cnt * .06) continue;
        }
        // Só conta o trecho mais alto que uma mesa ou um sofá.
        const e = se / cnt, ts = [...along].filter(([, q]) => q[1] > 1.1).map(([t]) => t).sort((p, q) => p - q), segs = []; let from = ts[0], last = ts[0];
        for (const t of ts.slice(1)) { if (t - last > 5) { segs.push([from, last + 1]); from = t; } last = t; } segs.push([from, last + 1]);
        found.push({ nx, nz, e, cnt, top, mem, segs: segs.map(([p, q]) => [p * .16, q * .16]).filter(([p, q]) => q - p > .3) });
      }
    }
    this.walls = this.#choose(found);
    for (const W of this.walls) for (const i of W.mem) if (cls[i] === CLASS.object) cls[i] = CLASS.wall;
    for (const W of this.walls) delete W.mem;
    m.cls = cls; m.floorArea = floorN * a2;
    m.count = { walls: this.walls.length, ceiling: this.ceilingY > 0, floor: m.floorArea > .6 };
    return m;
  }
  /** Entre os planos verticais achados, separa as paredes de verdade de móveis altos e de cópias por erro de medida. */
  #choose(found) {
    const len = W => W.segs.reduce((n, [p, q]) => n + q - p, 0), near = (A, B) => A.segs.some(([p, q]) => B.segs.some(([r, t]) => p < t + .5 && r < q + .5));
    // Uma parede só existe se alguma foto foi tirada do lado de dentro dela.
    let list = found.filter(W => W.segs.length && (!this.eyes.length || this.eyes.some(o => o[0] * W.nx + o[2] * W.nz > W.e + .2)));
    for (let again = true; again;) {
      again = false;
      pairs: for (const A of list) for (const B of list) {                    // A está na frente de B
        const gap = A.e - B.e; if (A === B || A.nx * B.nx + A.nz * B.nz < .99 || gap < 0 || gap > 1.15 || !near(A, B)) continue;
        const over = overlap(A.segs, B.segs), la = len(A), lb = len(B); let drop = null;
        if (over < .35 * Math.min(la, lb)) {
          if (gap < .45) { A.e = (A.e * A.cnt + B.e * B.cnt) / (A.cnt + B.cnt); A.cnt += B.cnt; A.top = Math.max(A.top, B.top); A.mem.push(...B.mem); A.segs = union(A.segs, B.segs); drop = B; }        // a mesma parede, medida em duas partes
          else if (la < 1.2 && lb > la * 1.3) drop = A;
          else continue;
        } else drop = lb > la * 1.3 || B.cnt > A.cnt * 1.5 ? A : B;                                  // frente de armário, ou eco atrás da parede
        list = list.filter(W => W !== drop); again = true; break pairs;
      }
    }
    return list;
  }
  /** Encosta no plano os vértices de chão, parede e teto: some o ondulado da profundidade estimada. */
  snap(m) {
    for (let i = 0; i < m.cls.length; i++) {
      const o = i * 3, c = m.cls[i];
      if (c === CLASS.floor) { m.pos[o + 1] = 0; m.nor[o] = m.nor[o + 2] = 0; m.nor[o + 1] = 1; }
      else if (c === CLASS.ceiling) { m.pos[o + 1] = this.ceilingY; m.nor[o] = m.nor[o + 2] = 0; m.nor[o + 1] = -1; }
      else if (c === CLASS.wall) {
        let B = null, bd = .32; for (const W of this.walls) { const e = m.pos[o] * W.nx + m.pos[o + 2] * W.nz - W.e; if (Math.abs(e) < bd && m.nor[o] * W.nx + m.nor[o + 2] * W.nz > .7) { bd = Math.abs(e); B = W; } }
        if (B) { const e = m.pos[o] * B.nx + m.pos[o + 2] * B.nz - B.e; m.pos[o] -= B.nx * e; m.pos[o + 2] -= B.nz * e; m.nor[o] = B.nx; m.nor[o + 1] = 0; m.nor[o + 2] = B.nz; }
      }
    }
    // Fora da malha: faces que nenhuma foto poderia ter visto e o eco logo atrás das paredes.
    const n = m.cls.length, bad = new Uint8Array(n), { pos, nor, idx } = m;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const x = pos[o], y = pos[o + 1], z = pos[o + 2]; if (m.cls[i] !== CLASS.object) continue;
      if (this.eyes.length && !this.eyes.some(e => (e[0] - x) * nor[o] + (e[1] - y) * nor[o + 1] + (e[2] - z) * nor[o + 2] > 0) || this.#behind(x, z)) bad[i] = 1;
    }
    let k = 0; for (let t = 0; t < idx.length; t += 3) if (!bad[idx[t]] && !bad[idx[t + 1]] && !bad[idx[t + 2]]) { idx[k] = idx[t]; idx[k + 1] = idx[t + 1]; idx[k + 2] = idx[t + 2]; k += 3; }
    m.idx = idx.slice(0, k); m.bad = bad;
    return m;
  }
  /** Até um metro atrás de uma parede já reconhecida. */
  #behind(x, z) { for (const W of this.walls) { const e = x * W.nx + z * W.nz - W.e; if (e > -.06 || e < -1) continue; const t = x * W.nz - z * W.nx; for (const [p, q] of W.segs) if (t > p - .1 && t < q + .1) return true; } return false; }

  /* ---- 5. física ---- */
  /** Caixas estáticas [cx, cy, cz, meia largura, meia altura, meia profundidade, rumo]. */
  solids(m) {
    const g = .08, cells = new Map(), out = [];
    for (let i = 0; i < m.cls.length; i++) {
      if (m.cls[i] !== CLASS.object || m.bad?.[i]) continue; const y = m.pos[i * 3 + 1]; if (y < .1 || y > 2.1) continue;
      const k = Math.round(m.pos[i * 3] / g) * 4096 + Math.round(m.pos[i * 3 + 2] / g), up = m.nor[i * 3 + 1] > .55, q = cells.get(k) || { top: 0, up: 0, low: 9 };
      if (up) q.up = Math.max(q.up, y); q.top = Math.max(q.top, y); q.low = Math.min(q.low, y); cells.set(k, q);
    }
    const H = new Map(); for (const [k, q] of cells) H.set(k, Math.max(1, Math.round((q.up || q.top) / .05)));
    // Manchas ligadas: as grandes são móveis; as muito pequenas são ruído e não viram obstáculo.
    const seen = new Set(); this.furniture = 0;
    for (const k of [...H.keys()]) { if (seen.has(k)) continue; const st = [k]; seen.add(k); for (let i = 0; i < st.length; i++) for (const d of [1, -1, 4096, -4096, 4097, -4097, 4095, -4095]) if (H.has(st[i] + d) && !seen.has(st[i] + d)) { seen.add(st[i] + d); st.push(st[i] + d); } if (st.length > 14) this.furniture++; else if (st.length < 5) for (const q of st) H.delete(q); }
    // Junta células vizinhas de mesma altura em retângulos.
    const xz = k => { const z = ((k % 4096) + 4096 + 2048) % 4096 - 2048; return [(k - z) / 4096, z]; }, keys = [...H.keys()].sort((a, b) => a - b), done = new Set();
    for (const k of keys) {
      if (done.has(k)) continue; const [x, z] = xz(k), h = H.get(k), same = (a, b) => { const q = a * 4096 + b; return !done.has(q) && H.has(q) && Math.abs(H.get(q) - h) <= 1; };
      let ez = z; while (ez - z < 40 && same(x, ez + 1)) ez++;
      let ex = x; grow: while (ex - x < 40) { for (let b = z; b <= ez; b++) if (!same(ex + 1, b)) break grow; ex++; }
      for (let a = x; a <= ex; a++) for (let b = z; b <= ez; b++) done.add(a * 4096 + b);
      const top = h * .05; if ((ex - x + 1) * (ez - z + 1) < 2 && top < .2) continue;
      out.push([(x + ex) / 2 * g, top / 2, (z + ez) / 2 * g, (ex - x + 1) * g / 2, top / 2, (ez - z + 1) * g / 2, 0]);
    }
    out.sort((a, b) => b[3] * b[4] * b[5] - a[3] * a[4] * a[5]); out.length = Math.min(out.length, 160);
    for (const W of this.walls) for (const [p, q] of W.segs) { const t = (p + q) / 2, e = W.e - .15; out.push([W.nx * e + W.nz * t, 1.5, W.nz * e - W.nx * t, (q - p) / 2 + .05, 1.7, .15, Math.atan2(W.nx, W.nz)]); }
    return out;
  }

  /* ---- consultas ---- */
  sdf(x, y, z) {
    const { s, nx, ny, nz } = this, X = (x - this.ox) / s - .5, Y = (y - this.oy) / s - .5, Z = (z - this.oz) / s - .5, ix = Math.floor(X), iy = Math.floor(Y), iz = Math.floor(Z);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx - 1 || iy >= ny - 1 || iz >= nz - 1) return 1;
    const fx = X - ix, fy = Y - iy, fz = Z - iz, i = this.idx(ix, iy, iz), a = nx * nz, d = this.d, w = this.w;
    if (w[i] < .15 || w[i + 1 + a + nx] < .15) return 1;
    const L = (p, q, t) => p + (q - p) * t;
    return L(L(L(d[i], d[i + 1], fx), L(d[i + nx], d[i + nx + 1], fx), fz), L(L(d[i + a], d[i + a + 1], fx), L(d[i + a + nx], d[i + a + nx + 1], fx), fz), fy);
  }
  /** Primeira superfície ao longo do raio r (não normalizado). Devolve t, ou 0. */
  raycast(o, r, max, coarse = false) {
    const l = Math.hypot(r[0], r[1], r[2]), st = (coarse ? .1 : .06) / l; let prev = 1;
    for (let t = .2 / l; t < max; t += st) { const v = this.sdf(o[0] + r[0] * t, o[1] + r[1] * t, o[2] + r[2] * t); if (v < 0 && prev > 0 && prev < 1) return t - st * (v / (v - prev)); prev = v; }
    return 0;
  }
  /** Versão compacta para o resto do sistema consultar e guardar. */
  pack() {
    const [x0, y0, z0, x1, y1, z1] = this.box, nx = x1 - x0 + 1, ny = y1 - y0 + 1, nz = z1 - z0 + 1, d = new Int8Array(nx * ny * nz); let o = 0;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++, o++) { const i = this.idx(x, y, z); d[o] = this.w[i] < .2 ? 127 : Math.max(-126, Math.min(126, Math.round(this.d[i] * 126))); }
    return { nx, ny, nz, s: this.s, ox: this.ox + x0 * this.s, oy: this.oy + y0 * this.s, oz: this.oz + z0 * this.s, d };
  }
}

/** Volume compacto da sala pronta: distância até a superfície e primeiro obstáculo numa direção. */
export class Volume {
  constructor(v) { Object.assign(this, v); this.row = this.nx; this.slab = this.nx * this.nz; }
  /** Distância com sinal, em unidades do volume (-1 a 1). Fora do que foi visto vale 1 (ar livre). */
  sdf(x, y, z) {
    const { s, nx, ny, nz, row, slab, d } = this, X = (x - this.ox) / s - .5, Y = (y - this.oy) / s - .5, Z = (z - this.oz) / s - .5, ix = Math.floor(X), iy = Math.floor(Y), iz = Math.floor(Z);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx - 1 || iy >= ny - 1 || iz >= nz - 1) return 1;
    const i = (iy * nz + iz) * row + ix, fx = X - ix, fy = Y - iy, fz = Z - iz; let v = 0;
    for (let k = 0; k < 8; k++) { const q = d[i + (k & 1) + (k & 2 ? slab : 0) + (k & 4 ? row : 0)]; if (q === 127) return 1; v += q * (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy) * (k & 4 ? fz : 1 - fz); }
    return v / 126;
  }
  /** Distância até a primeira superfície sólida, ou Infinity. Direção unitária. */
  raycast(o, r, max = 12) {
    let prev = 1;
    for (let t = .12; t < max; t += .055) { const v = this.sdf(o.x + r.x * t, o.y + r.y * t, o.z + r.z * t); if (v < 0 && prev < 1) return prev > 0 ? t - .055 * (v / (v - prev)) : t; prev = v; }
    return Infinity;
  }
  normal(x, y, z, out) {
    const e = this.s, a = this.sdf(x + e, y, z) - this.sdf(x - e, y, z), b = this.sdf(x, y + e, z) - this.sdf(x, y - e, z), c = this.sdf(x, y, z + e) - this.sdf(x, y, z - e), l = Math.hypot(a, b, c);
    return l < .05 ? out.set(0, 1, 0) : out.set(a / l, b / l, c / l);
  }
}

const union = (A, B) => { const l = [...A, ...B].map(x => [...x]).sort((p, q) => p[0] - q[0]), out = [l[0]]; for (const x of l.slice(1)) { const o = out.at(-1); if (x[0] <= o[1] + .4) o[1] = Math.max(o[1], x[1]); else out.push(x); } return out; };
const overlap = (A, B) => { let s = 0; for (const [a, b] of A) for (const [c, d] of B) s += Math.max(0, Math.min(b, d) - Math.max(a, c)); return s; };
const CORN = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
