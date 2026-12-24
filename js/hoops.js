/**
 * hoops.js: Basquete em Casa. A cesta fica presa na parede de verdade (ou no ar, sem sala escaneada) e a bola
 * tem tamanho, peso e quique reais. Pinçar pega a bola; soltar em movimento arremessa. O dedo na tela também serve.
 */
import * as THREE from 'three';
import { h, icon, segmented } from './window-manager.js';
import { store, merge, canvasTexture, rand } from './apps.js';
import { Game } from './game.js';

const { clamp } = THREE.MathUtils, G = 9.81, R = .12, RIM = .235, ROUND = 60, STEP = 1 / 240;
/** Quanto do erro de mira e de força sobra depois da ajuda. */
const LEVELS = { easy: { label: 'Fácil', keep: .16 }, normal: { label: 'Normal', keep: .38 }, pro: { label: 'Profissional', keep: .8 } };
const ORANGE = new THREE.Color(1, .5, .12), FIRE = new THREE.Color(1, .34, .06), GOLD = new THREE.Color(1, .82, .35);

export class Hoops extends Game {
  constructor(sys) {
    super(sys, { id: 'hoops', title: 'Basquete em Casa', icon: 'hoop', color: 'g-orange', tips: [['Arremessar', 'Pince para pegar a bola, jogue para cima e abra os dedos. Com o dedo, deslize para cima.'], ['Mudar a cesta', 'Olhe para uma parede e toque em Pôr aqui.'], ['Em chamas', 'Três seguidas acendem a bola e os pontos valem o dobro.']] });
    this.level = store.get('hoops.level', 'normal'); this.free = store.get('hoops.free', false);
  }
  options() { return [segmented(Object.entries(LEVELS).map(([k, v]) => [k, v.label]), this.level, v => { this.level = v; store.set('hoops.level', v); }), segmented([['t', '60 segundos'], ['f', 'Livre']], this.free ? 'f' : 't', v => { this.free = v === 'f'; store.set('hoops.free', this.free); })]; }
  extras() { return [h('div', { class: 'bl' }, h('button', { class: 'btn', style: { 'pointer-events': 'auto' }, html: icon('hoop'), on: { pointerdown: e => { e.stopPropagation(); if (this.state === 'playing') { this.#place(true); this.sys.sound.play('snap'); } } } }, 'Pôr aqui'))]; }

  build() {
    // Cesta: a origem é o centro do aro; +Z sai da parede.
    const g = this.hoop = new THREE.Group(); this.root.add(g); const Z = -(RIM + .15);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.1, .74, .03), new THREE.MeshStandardMaterial({ roughness: .25, metalness: .05, map: own(canvasTexture((c, s) => {
      c.fillStyle = '#f7f9fd'; c.fillRect(0, 0, s, s); c.strokeStyle = '#ff5a1f'; c.lineWidth = s * .035; c.strokeRect(s * .02, s * .02, s * .96, s * .96); c.lineWidth = s * .026; c.strokeRect(s * .32, s * .36, s * .36, s * .42); c.fillStyle = 'rgba(20,40,80,.05)'; for (let i = 0; i < 40; i++) c.fillRect(Math.random() * s, Math.random() * s, s * .2, 1);
    }, 512)) })); board.position.set(0, .27, Z); board.castShadow = board.receiveShadow = true; g.add(board); this.boardZ = Z + .015;
    const orange = new THREE.MeshStandardMaterial({ color: 0xff5a1f, metalness: .55, roughness: .35, emissive: 0xff3a00, emissiveIntensity: .12 }), rim = this.rim = new THREE.Mesh(merge([new THREE.TorusGeometry(RIM, .011, 10, 44).rotateX(Math.PI / 2), new THREE.BoxGeometry(.13, .06, .16).translate(0, -.012, Z + .085)]), orange); rim.castShadow = true; g.add(rim);
    // Rede: fios em losango; o balanço e a abertura são feitos no vértice.
    const seg = 14, rows = 6, pos = [], at = (i, j) => { const a = (i + (j % 2) * .5) / seg * Math.PI * 2, k = j / rows; pos.push(Math.cos(a), k, Math.sin(a)); };
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { at(i, j); at(j % 2 ? i + 1 : i, j + 1); at(i, j); at(j % 2 ? i : i - 1, j + 1); }
    const net = new THREE.BufferGeometry(); net.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); this.netU = { uT: { value: 9 }, uS: { value: 0 }, uTime: { value: 0 } };
    const mesh = new THREE.LineSegments(net, new THREE.ShaderMaterial({ uniforms: this.netU, transparent: true, vertexShader: `uniform float uT, uS, uTime; varying float vK; void main(){ float k = position.y, e = exp(-uT * 3.2), w = sin(uT * 15. - k * 5.) * e * uS; float r = ${RIM} * mix(1., .56, smoothstep(0., .8, k)) * (1. + w * .32 * sin(k * 3.14)); vec3 p = vec3(position.x * r, -k * (.42 - w * .10), position.z * r); p.x += (sin(uTime * 1.3) * .008 + cos(uT * 11.) * e * uS * .06) * k * k; p.z += sin(uT * 9.) * e * uS * .05 * k * k; vK = k; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`, fragmentShader: 'varying float vK; void main(){ gl_FragColor = vec4(vec3(.98), .92 - vK * .15); }' })); mesh.frustumCulled = false; g.add(mesh);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(RIM, .02, 8, 44).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); g.add(this.ring);
    this.ballGeo = new THREE.SphereGeometry(R, 36, 24); this.skin = own(canvasTexture((c, s) => {
      c.fillStyle = '#d9702a'; c.fillRect(0, 0, s, s); for (let i = 0; i < 5200; i++) { c.fillStyle = `rgba(${Math.random() < .5 ? '90,35,5' : '255,190,120'},.16)`; c.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
      c.strokeStyle = '#1d120c'; c.lineWidth = s * .012; const L = (...p) => { c.beginPath(); c.moveTo(p[0] * s, p[1] * s); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i] * s, p[i + 1] * s); c.stroke(); }; L(0, .5, 1, .5); L(.25, 0, .25, 1); L(.75, 0, .75, 1);
      for (const x of [0, .5, 1]) { c.beginPath(); c.ellipse(x * s, .5 * s, .135 * s, .30 * s, 0, 0, 7); c.stroke(); }
    }, 512)); this.balls = [];
  }
  clear() { for (const b of this.balls || []) { this.root.remove(b.m); b.m.material.dispose(); } this.balls = []; this.held = null; }
  onRoom() { if (this.state === 'playing') this.#place(false); }

  /** Põe a cesta na parede para onde a pessoa olha; sem parede, no ar à frente. */
  #place(look) {
    const { space, camera, gyro } = this.sys, yaw = look ? gyro.yaw : this.front, eye = camera.position, dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), top = Math.min(2.05, (space.room?.ceilingY || 9) - .72), from = eye.clone().setY(Math.min(top + .2, (space.room?.ceilingY || 9) - .3)), hit = space.wall({ origin: from, direction: dir }, 6), n = new THREE.Vector3(), wall = hit?.d > 1.3;
    if (wall) { n.copy(hit.n); this.hoop.position.copy(from).addScaledVector(dir, hit.d).addScaledVector(n, RIM + .19); }
    if (!wall) { n.copy(dir).negate(); this.hoop.position.copy(eye).addScaledVector(dir, 2.9); }
    this.hoop.position.y = wall ? top : Math.max(1.75, eye.y + .42); this.hoop.rotation.y = Math.atan2(n.x, n.z); this.hoop.updateMatrixWorld(true); this.inv = this.hoop.matrixWorld.clone().invert(); this.normal = n.clone();
    this.pop = 0; this.fx.burst(this.hoop.position, ORANGE, 26, 2, 40, .6); if (look) this.sys.hint(wall ? 'Cesta presa na parede.' : 'Sem parede reconhecida aqui: a cesta ficou no ar.', 2600);
  }
  play() { this.time = ROUND; this.made = this.shots = this.streak = this.bestStreak = 0; this.count = 3; this.countT = 0; this.#place(false); this.#new(); this.banner(this.free ? 'Jogo livre' : 'Valendo', 'Pince a bola e arremesse'); this.#paint(); }
  #new() { const m = new THREE.Mesh(this.ballGeo, new THREE.MeshStandardMaterial({ map: this.skin, roughness: .78, emissive: 0xff4a00, emissiveIntensity: 0 })); m.castShadow = true; const b = { m, p: m.position, v: new THREE.Vector3(), w: new THREE.Vector3(1, .4, 0), state: 'ready', t: 0, scale: 0, touched: false, scored: false }; this.root.add(m); this.balls.push(b); this.ready = b; b.p.copy(this.#rest()); if (this.balls.length > 7) { const o = this.balls.shift(); this.root.remove(o.m); o.m.material.dispose(); } }
  /** Onde a bola espera: embaixo, à frente, presa à visão. */
  #rest() { const { camera, view } = this.sys, hh = view.H / 2 / view.f; return (this._r ??= new THREE.Vector3()).set(0, -hh * .80 * .86, -.86).applyMatrix4(camera.matrixWorld); }

  /* ---- pegar e soltar ---- */
  hands(hand, events) { for (const e of events) { if (e === 'pinchstart') this.#grab(hand, () => hand.cursor); else if ((e === 'pinchend' || e === 'pinchcancel') && this.held?.by === hand) this.#throw(); } }
  down(p) { if (this.state === 'playing' && p.source !== 'hand') this.#grab(p, () => p); return true; }
  up(p) { if (this.held?.by === p) this.#throw(); }
  #grab(by, at) { if (this.held || !this.ready) return; this.held = { by, at, ball: this.ready, trace: [], t: 0 }; this.ready.state = 'held'; this.sys.sound.play('grab'); }
  #throw() {
    const { ball: b, trace } = this.held, { view, camera } = this.sys; this.held = null; const now = performance.now(), T = trace.filter(p => now - p.t < 130); b.state = 'ready'; if (T.length < 2) return;
    const a = T[0], z = T.at(-1), s = Math.max(.02, (z.t - a.t) / 1000), vx = (z.x - a.x) / s / view.H, vy = (a.y - z.y) / s / view.H;          // alturas de tela por segundo
    if (vy < .35) return;                                                                                                               // não foi para cima: a bola volta à mão
    const rim = this.hoop.position, dx = rim.x - b.p.x, dz = rim.z - b.p.z, d = Math.hypot(dx, dz) || .01, dy = rim.y - b.p.y, keep = LEVELS[this.level].keep, look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const want = Math.atan2(dx, dz), aim = Math.atan2(look.x, look.z) - Math.atan2(vx, vy) * .55; let off = Math.atan2(Math.sin(aim - want), Math.cos(aim - want)); if (Math.abs(off) < .5) off *= keep;   // olhando para longe da cesta não há ajuda
    const ang = this.#arc(b.p.y, d, dy), c = Math.cos(ang), v0 = Math.sqrt(Math.max(1, G * d * d / (2 * c * c * Math.max(.05, d * Math.tan(ang) - dy))));
    const speed = Math.hypot(vx, vy), pow = clamp(Math.sqrt(speed / 2.7), .6, 1.4), k = 1 + (pow - 1) * keep * .22 + rand(-.004, .004), yaw = want + off;
    b.v.set(Math.sin(yaw) * c * v0 * k, Math.sin(ang) * v0 * k, Math.cos(yaw) * c * v0 * k); b.w.set(-Math.cos(yaw) * 9, 0, Math.sin(yaw) * 9); b.state = 'fly'; b.t = 0; b.shot = { pow, k, off, ang, d }; b.fire = this.streak >= 3; b.dist = d; b.scored = b.touched = b.missed = false; this.ready = null; this.nextT = .55; this.shots++;
    this.sys.sound.noise({ d: .2, g: .14, ff: 700, ft: 1500, q: 1, bus: 'fx' });
  }
  /** Ângulo em que a bola chega ao aro já descendo (perto de 45°), sem bater no teto. */
  #arc(y, d, dy) { const top = (this.sys.space.room?.ceilingY || 9) - R - .04; let t; for (let e = 1.1; e > .72; e -= .06) { t = Math.max(1, 2 * dy / d + e); if (y + d * d * t * t / (4 * Math.max(.05, d * t - dy)) < top) break; } return Math.min(1.45, Math.atan(t)); }

  /* ---- física ---- */
  #ball(b, dt) {
    const L = this._l ??= new THREE.Vector3(), V = this._v ??= new THREE.Vector3(), Nn = this._n ??= new THREE.Vector3(), rot = this.hoop.rotation.y, up = THREE.Object3D.DEFAULT_UP;
    for (let left = dt; left > 1e-5; left -= STEP) {
      const s = Math.min(STEP, left); b.v.y -= G * s; b.p.addScaledVector(b.v, s);
      // Aro e tabela, no espaço da cesta.
      L.copy(b.p).applyMatrix4(this.inv);
      if (Math.abs(L.x) < 1 && Math.abs(L.y) < 1 && L.z > -.6 && L.z < 1) {
        const was = b.ly ?? L.y, hr = Math.hypot(L.x, L.z); V.copy(b.v).applyAxisAngle(up, -rot); let hit = null;
        const cx = L.x / (hr || 1) * RIM, cz = L.z / (hr || 1) * RIM; Nn.set(L.x - cx, L.y, L.z - cz); let q = Nn.length(); if (q < R + .011) { Nn.divideScalar(q || 1); this.#bounce(L, V, Nn, R + .011 - q, .52, 'rim', b); hit = true; }
        const bx = clamp(L.x, -.55, .55), by = clamp(L.y, -.10, .64), bz = this.boardZ; if (L.z > bz - .05) { Nn.set(L.x - bx, L.y - by, L.z - Math.min(L.z, bz)); q = Nn.length(); if (q < R && q > 0) { Nn.divideScalar(q); this.#bounce(L, V, Nn, R - q, .62, 'board', b); hit = true; } else if (q === 0) { Nn.set(0, 0, 1); this.#bounce(L, V, Nn, R, .62, 'board', b); hit = true; } }
        if (hit) { b.p.copy(L).applyMatrix4(this.hoop.matrixWorld); b.v.copy(V).applyAxisAngle(up, rot); }
        // Dentro da rede a bola perde velocidade.
        if (was >= 0 && L.y < 0 && hr < RIM - .02 && V.y < 0 && !b.scored) this.#basket(b);
        if (b.scored && L.y < 0 && L.y > -.42 && hr < RIM) { b.v.x *= 1 - 6 * s; b.v.z *= 1 - 6 * s; b.v.y *= 1 - 2.6 * s; }
        b.ly = L.y;
      } else b.ly = null;
      if (b.p.y < R && b.v.y < 0) { const v = -b.v.y; b.p.y = R; b.v.y = v > .35 ? v * .76 : 0; b.v.x *= .985; b.v.z *= .985; b.w.set(b.v.z / R, 0, -b.v.x / R); if (v > .5) this.sys.sound.play('dribble', { v, pan: this.pan(b.p) }); if (b.state === 'fly' && !b.scored) this.#miss(b); if (v < .4) { b.v.x *= 1 - 1.2 * s; b.v.z *= 1 - 1.2 * s; } }
    }
    // Paredes e móveis de verdade.
    const { space } = this.sys; if (space.volume) { const q = space.inside(b.p); if (q < R && b.p.y > R + .02) { space.volume.normal(b.p.x, b.p.y, b.p.z, Nn); const vn = b.v.dot(Nn); b.p.addScaledVector(Nn, Math.min(.06, R - q)); if (vn < 0) { b.v.addScaledVector(Nn, -vn * 1.6); if (vn < -.6) this.sys.sound.play('dribble', { v: -vn, pan: this.pan(b.p) }); } } }
    const w = b.w.length(); if (w > .01) b.m.quaternion.premultiply((this._q ??= new THREE.Quaternion()).setFromAxisAngle(this._x ??= new THREE.Vector3(), 0).setFromAxisAngle(this._x.copy(b.w).divideScalar(w), w * dt));
  }
  #bounce(p, v, n, deep, e, kind, b) { p.addScaledVector(n, deep); const vn = v.dot(n); if (vn >= 0) return; v.addScaledVector(n, -vn * (1 + e)); b.w.multiplyScalar(.7); if (kind === 'rim') b.touched = true; if (vn < -.4 && b.t - (b.sfx ?? -1) > .06) { b.sfx = b.t; this.sys.sound.play(kind === 'rim' ? 'rim' : 'dribble', { v: -vn, pan: this.pan(b.p) }); if (kind === 'rim') this.rimT = 1; } }
  #basket(b) {
    b.scored = true; this.made++; this.streak++; this.bestStreak = Math.max(this.bestStreak, this.streak); this.combo = this.streak; const swish = !b.touched, pts = ((swish ? 3 : 2) + (b.dist > 3.6 ? 1 : 0)) * (this.streak > 3 ? 2 : 1), at = this.hoop.position; this.score += pts;
    this.netU.uT.value = 0; this.netU.uS.value = 1; this.glow = 1; this.shake = Math.min(1, this.shake + .35); this.sys.sound.play('swish', { pan: this.pan(at) }); navigator.vibrate?.(25);
    this.fx.burst(at, this.streak >= 3 ? FIRE : GOLD, 34, 2.4, 44, .7); this.fx.burst(at, ORANGE, 18, 1.6, 60, .5); this.float(at, `${swish ? 'Só rede! ' : ''}+${pts}`, swish ? 'head' : '');
    if (this.streak === 3) { this.banner('Em chamas', 'Pontos em dobro'); this.sys.sound.play('power'); } else if (this.streak > 3 && this.streak % 5 === 0) this.banner(`${this.streak} seguidas`);
    if (!this.free) this.time = Math.min(ROUND, this.time + (swish ? 2 : 1)); this.#paint();
  }
  #miss(b) { b.state = 'loose'; if (this.streak >= 3) this.sys.sound.play('miss'); this.streak = this.combo = 0; this.#paint(); }
  #paint() { const e = this.el; e.bar.style.width = (this.free ? 100 : this.time / ROUND * 100) + '%'; e.barBox.classList.toggle('low', !this.free && this.time < 10); e.left.textContent = this.free ? 'LIVRE' : `${Math.ceil(this.time)}s`; e.right.textContent = `${this.made}/${this.shots}`; e.score.textContent = this.score; e.combo.textContent = this.streak > 1 ? `SEQUÊNCIA ${this.streak}` : ''; e.top.textContent = ''; }

  tick(dt) {
    const playing = this.state === 'playing', { camera, view } = this.sys, T = this._t ??= new THREE.Vector3();
    this.netU.uT.value += dt; this.netU.uTime.value += dt; this.glow = Math.max(0, (this.glow || 0) - dt * 1.6); this.ring.material.opacity = this.glow; this.ring.scale.setScalar(1 + (1 - this.glow) * 1.1); this.rimT = Math.max(0, (this.rimT || 0) - dt * 4); this.rim.rotation.x = Math.sin(this.rimT * 16) * this.rimT * .05;
    if (this.pop != null) { this.pop = Math.min(1, this.pop + dt * 2.6); const k = 1 - (1 - this.pop) ** 3; this.hoop.scale.setScalar(Math.max(.001, k + Math.sin(k * Math.PI) * .12)); if (this.pop >= 1) { this.hoop.scale.setScalar(1); this.pop = null; } }
    if (playing) {
      if (!this.ready && !this.held && (this.nextT -= dt) <= 0) this.#new();
      if (!this.free) { const was = this.time; this.time -= dt; if (this.time < 6 && Math.ceil(was) !== Math.ceil(this.time)) this.sys.sound.play('tick', { hi: this.time < 1 }); if (this.time <= 0) { this.sys.sound.play('buzzer'); this.held = null; this.over([[this.score, 'Pontos'], [`${this.made}/${this.shots}`, 'Cestas'], [this.shots ? Math.round(this.made / this.shots * 100) + '%' : '0%', 'Acerto'], [this.bestStreak, 'Sequência']], 'Acabou o tempo'); } }
      if ((this.pt = (this.pt || 0) - dt) <= 0) { this.pt = .15; this.#paint(); }
    }
    for (const b of this.balls) {
      b.t += dt; b.scale = Math.min(1, b.scale + dt * 5); b.m.scale.setScalar(b.scale);
      if (b.state === 'ready') { b.p.lerp(this.#rest(), 1 - Math.exp(-16 * dt)); b.m.rotation.y += dt * .8; }
      else if (b.state === 'held') {
        const p = this.held?.at(); if (!p || (this.held.by.visible === false && (this.held.t += dt) > .35)) { b.state = 'ready'; this.held = null; continue; }
        const H = this.held; H.trace.push({ x: p.x, y: p.y, t: performance.now() }); if (H.trace.length > 24) H.trace.shift();
        T.set((p.x - view.W / 2) / view.f * .72, -(p.y - view.H / 2) / view.f * .72 + .02, -.72).applyMatrix4(camera.matrixWorld); b.p.lerp(T, 1 - Math.exp(-30 * dt));
      } else this.#ball(b, dt);
      const hot = b.state === 'fly' ? b.fire : this.streak >= 3 && b === this.ready; b.m.material.emissiveIntensity += ((hot ? .55 : 0) - b.m.material.emissiveIntensity) * Math.min(1, dt * 8); if (hot) this.fx.burst(b.p, Math.random() < .5 ? FIRE : GOLD, 2, .35, 46, .45, T.set(0, .5, 0));
      if (b.state === 'fly' && b.t > 6) this.#miss(b);
    }
    const old = this.balls.filter(b => b.t > 11 && (b.state === 'loose' || b.scored)); for (const b of old) { this.root.remove(b.m); b.m.material.dispose(); } if (old.length) this.balls = this.balls.filter(b => !old.includes(b));
  }
}
const own = t => { t.userData.own = true; t.anisotropy = 4; return t; };
