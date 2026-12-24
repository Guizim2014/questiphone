/**
 * cinema.js: modo cinema do Questub.
 *
 *   tela            uma tela gigante que flutua na sala, parada no lugar: virar a cabeça mostra a sala escura em volta
 *   tamanho         dois dedos na tela do iPhone aumentam e diminuem; um dedo arrasta a tela para outro lugar
 *   luz             a sala inteira escurece (sem ficar preta) e o vídeo joga a cor dele em volta
 *   som             o áudio do sistema é suspenso: só o vídeo toca
 *   mãos            o rastreamento para. Um toque do dedo mostra a engrenagem, que libera as mãos e os controles
 */
import * as THREE from 'three';
import { h, icon, iconButton } from './window-manager.js';

const { clamp } = THREE.MathUtils;
const DIST = 3, PX = .0016, MIN = .5, MAX = 4;                   // distância da tela, em metros, e o quanto ela pode ocupar da vista
const DARK = .9;                                                // o quanto a sala escurece
const TIP_MS = 7000, SHOW_MS = 4500;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export class Cinema {
  constructor(sys) {
    this.sys = sys; this.win = null; this.locked = false; this.eat = 0; this.rot = 0; this.keys = []; this.size = 1; this.touches = new Map();
    this.now = { l: [60, 70, 110], r: [60, 70, 110] };
    this.gear = iconButton('gear', 'Desbloquear as mãos', () => this.unlock(), 'cine-gear');
    const btn = (ic, label, fn) => iconButton(ic, label, () => { fn(); this.#keepTip(); }, 'cine-btn');
    this.tools = h('div', { class: 'cine-tools' }, btn('minus', 'Diminuir a tela', () => this.resize(1 / 1.2)), btn('plus', 'Aumentar a tela', () => this.resize(1.2)), btn('recenter', 'Trazer a tela para a frente', () => this.center()));
    this.text = h('span'); this.tip = h('div', { id: 'cine-tip', role: 'status', hidden: true }, this.text, this.tools, this.gear);
    this.glow = h('div', { class: 'cine-glow', 'aria-hidden': 'true' });
    document.body.append(this.tip);
    // Na captura da janela, antes de qualquer outro: no cinema nenhum toque chega ao resto do sistema.
    addEventListener('pointerdown', e => this.#touch(e), true);
    addEventListener('pointermove', e => this.#moveTouch(e), true);
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => this.#endTouch(e), true);
    addEventListener('click', e => { if (this.win && performance.now() < this.eat && !e.target.closest?.('#cine-tip')) { e.stopPropagation(); e.preventDefault(); } }, true);     // o toque que mostrou os botões não aperta nenhum
    addEventListener('keydown', e => { if (this.win && e.key === 'Escape') { e.stopPropagation(); sys.setTheater(null); } }, true);
  }
  get on() { return !!this.win; }
  get app() { return this.sys.apps.questub; }

  enter(win) {
    const { sys } = this;
    this.win = win; this.t = 0; this.keys = []; this.seen = null; this.paintT = 0; this.awayT = 0; this.touches.clear();
    this.size = clamp(+sys.settings.cineSize || 1, MIN, MAX); this.rot = this.#upright(0);
    win.panel.lambda = 6; this.fit(); this.center(); win.stage.prepend(this.glow);
    document.body.classList.add('cinema'); document.getElementById('dim').style.opacity = DARK;
    sys.sound.hold(true); this.app.cinema(true);
    this.lock(true); this.#colors();
    this.say(sys.view.portrait && !this.rot ? 'Vire o iPhone de lado para ver maior' : 'Bom filme!', 3200, false, 'Dois dedos na tela mudam o tamanho');
  }
  exit() {
    const { sys, win } = this; if (!win) return; const { wm, gyro } = sys;
    if (Math.abs(Math.atan2(Math.sin(gyro.yaw - wm.baseYaw), Math.cos(gyro.yaw - wm.baseYaw))) > .3 || Math.abs(gyro.pitch - wm.basePitch) > .3) wm.recenter(gyro.yaw, clamp(gyro.pitch, -1, 1));      // a janela volta para onde se está olhando
    win.panel.place({ scale: 1 }); setTimeout(() => { if (this.win !== win) win.panel.lambda = win.mini ? 5 : 12; }, 700);
    this.win = null; win.theaterSized = false; for (const k of ['--crop', '--bar']) win.el.style.removeProperty(k); this.glow.remove(); this.touches.clear(); this.#tip(null);
    document.body.classList.remove('cinema'); const dim = document.getElementById('dim'); dim.style.opacity = 0; dim.style.background = '';
    sys.hands.setLocked(false); this.locked = false; sys.sound.hold(false); this.app.cinema(false);
  }

  /* ---- mãos ---- */
  lock(quiet) {
    this.locked = true; this.sys.hands.setLocked(true); this.app.controls(false);
    if (!quiet) this.say('Mãos bloqueadas', 1600, false);
  }
  unlock() {
    this.locked = false; this.sys.hands.setLocked(false); this.app.controls(true); this.#reach(); this.showT = performance.now();
    this.say(this.sys.settings.hands && this.sys.state.camera ? 'Mãos liberadas' : 'Controles liberados', 1800, false);
  }
  /** Aviso no canto. Com gear, a engrenagem fica à mão. */
  say(text, ms, gear = true, sub = '') { this.#tip(text, gear, sub); this.tipT = setTimeout(() => this.#tip(null), ms); }
  #tip(text, gear, sub) {
    clearTimeout(this.tipT);
    if (!text) { this.tip.classList.remove('show'); this.tipT = setTimeout(() => { this.tip.hidden = true; }, 300); return; }
    this.text.replaceChildren(text, sub ? h('small', { text: sub }) : ''); this.gear.hidden = this.tools.hidden = !gear; this.tip.hidden = false; void this.tip.offsetWidth; this.tip.classList.add('show');
  }
  /** Mexeu no tamanho pelos botões: o aviso continua aberto e mostra o valor. */
  #keepTip() { this.say(this.#label(), TIP_MS, this.locked, ''); }
  #label() { return `Tela em ${Math.round(this.size * 100)}%`; }
  #touch(e) {
    if (!this.win || e.target.closest?.('#cine-tip')) return;
    if (!this.locked && e.target.closest?.('.qt-bar, .qt-pop')) { this.showT = performance.now(); return; }
    if (e.target.closest?.('.qt-err')) return;
    e.stopPropagation(); e.preventDefault(); this.eat = performance.now() + 450;
    if (e.button > 0) return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); const T = [...this.touches.values()];
    if (T.length === 2) { this.pinch = { d: Math.max(30, Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y)), size: this.size }; this.dragged = true; }
    else if (T.length === 1) { this.dragged = false; const g = this.win.panel.goal; this.grab = { yaw: g.yaw, pitch: g.pitch }; }
  }
  #moveTouch(e) {
    const p = this.win && this.touches.get(e.pointerId); if (!p) return; e.stopPropagation(); p.x = e.clientX; p.y = e.clientY; const T = [...this.touches.values()];
    if (T.length === 2 && this.pinch) {
      this.#setSize(this.pinch.size * Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y) / this.pinch.d); this.win.panel.lambda = 18;
      const now = performance.now(); if (now - (this.pinchT || 0) > 90) { this.pinchT = now; this.say(this.#label(), 1500, false); } return;
    }
    if (T.length > 1 || this.app.spherical) return; const dx = p.x - p.x0, dy = p.y - p.y0; if (!this.dragged && Math.hypot(dx, dy) < 16) return;
    if (!this.dragged) { this.dragged = true; p.x0 = p.x; p.y0 = p.y; return; }
    const [ux, uy] = this.sys.unroll(dx, dy), f = this.sys.view.f; this.win.panel.lambda = 18; this.win.panel.place({ yaw: this.grab.yaw - ux / f, pitch: clamp(this.grab.pitch - uy / f, -1.3, 1.4) });
  }
  #endTouch(e) {
    if (!this.touches.delete(e.pointerId) || !this.win) return; e.stopPropagation(); this.eat = performance.now() + 450; this.win.panel.lambda = 6;
    if (this.pinch && this.touches.size < 2) { this.pinch = null; this.say(this.#label(), 1500, false); this.sys.set('cineSize', +this.size.toFixed(2)); }
    if (this.touches.size || this.dragged || e.type === 'pointercancel') return;
    if (this.locked) this.say('Mãos bloqueadas', TIP_MS, true, 'A engrenagem desbloqueia');
    else { const on = !this.app.shownControls; this.app.controls(on); if (on) this.#reach(); this.showT = performance.now(); }
  }

  /* ---- tela flutuante ---- */
  /** Como o iPhone está sendo segurado, em passos de 90°, mesmo com a trava de rotação ligada. */
  #upright(old) {
    const u = (this._u ??= new THREE.Vector3()).set(0, 1, 0).applyQuaternion((this._q ??= new THREE.Quaternion()).copy(this.sys.camera.quaternion).invert());
    if (Math.hypot(u.x, u.y) < .5) return old;                   // olhando para o teto ou para o chão, não há "em pé"
    const a = Math.atan2(-u.x, u.y), d = Math.atan2(Math.sin(a - old), Math.cos(a - old));
    return Math.abs(d) > 1.02 ? Math.round(a / (Math.PI / 2)) * (Math.PI / 2) : old;
  }
  /** Tamanho 1 = a tela encosta nas bordas da vista. Maior que isso, dá para passear o olhar por ela, como no cinema. */
  fit() {
    if (!this.win) return;
    const { win, sys } = this, { view } = sys, side = Math.abs(Math.sin(this.rot)) > .5, W = side ? view.H : view.W, H = side ? view.W : view.H, w = W > H ? 1180 : 620, hh = Math.round(w * 9 / 16);
    if (win.w !== w || win.h !== hh || !win.theaterSized) { win.theaterSized = true; win.applySize({ w, h: hh }); }
    const s = Math.min(W / w, H / hh) * this.size * (W > H ? .94 : 1);
    this.half = { x: Math.atan(w * s / 2 / view.f), y: Math.atan(hh * s / 2 / view.f), vx: Math.atan(W / 2 / view.f), vy: Math.atan(H / 2 / view.f) };
    // Os botões do vídeo têm sempre o mesmo tamanho para o olho e ficam na parte da tela que cabe na vista.
    win.el.style.setProperty('--crop', Math.max(0, (hh * s - H) / 2 / s) + 'px'); win.el.style.setProperty('--bar', Math.min(1.1, W / (w * s)).toFixed(3));
    win.panel.place({ dist: DIST, scale: s * DIST / (view.f * PX) });
  }
  #setSize(v) { this.size = clamp(v, MIN, MAX); this.fit(); }
  resize(k) { if (!this.win) return; this.#setSize(this.size * k); this.sys.set('cineSize', +this.size.toFixed(2)); this.showT = performance.now(); }
  /** Os botões vão aparecer: se a tela está de lado, ela vem para a frente, para nenhum ficar fora da vista. */
  #reach() { const { gyro } = this.sys, g = this.win.panel.goal, h = this.half; if (Math.abs(Math.atan2(Math.sin(g.yaw - gyro.yaw), Math.cos(g.yaw - gyro.yaw))) > h.vx * .3 || Math.abs(g.pitch - gyro.pitch) > h.vy * .4) this.center(); }
  /** Traz a tela para onde a pessoa está olhando. */
  center() { const { gyro } = this.sys; this.awayT = 0; this.win?.panel.place({ yaw: gyro.yaw, pitch: clamp(gyro.pitch, -1.3, 1.4) }); this.showT = performance.now(); }

  /* ---- luz do vídeo na sala ---- */
  /** Cores do vídeo em quatro momentos (capa, 25%, 50% e 75%), lidas de miniaturas públicas. */
  #colors() {
    const v = this.app.video; if (!v || this.seen === v.id) return; this.seen = v.id; this.keys = [];
    [['mqdefault', 0], ...(v.live ? [] : [['mq1', .25], ['mq2', .5], ['mq3', .75]])].forEach(([name, at]) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.seen !== v.id) return;
        const c = document.createElement('canvas'); c.width = 16; c.height = 9; const g = c.getContext('2d', { willReadFrequently: true });
        try { g.drawImage(img, 0, 0, 16, 9); const d = g.getImageData(0, 0, 16, 9).data; this.keys.push({ at, l: tint(d, 0, 8), r: tint(d, 8, 16) }); this.keys.sort((a, b) => a.at - b.at); } catch { /* sem leitura: fica a cor neutra */ }
      };
      img.src = `https://i.ytimg.com/vi/${v.id}/${name}.jpg`;
    });
  }
  #light(dt) {
    const K = this.keys, k = this.app.progress; let l = [60, 72, 120], r = l;
    if (K.length) { let i = K.length - 1; while (i > 0 && K[i].at > k) i--; const a = K[i], b = K[i + 1] || a, m = b === a ? 0 : clamp((k - a.at) / (b.at - a.at), 0, 1); l = mix(a.l, b.l, m); r = mix(a.r, b.r, m); }
    // Pulsa de leve, como a luz de uma TV; parado, descansa.
    const t = this.t, live = this.app.playing ? 1 : .55, w = live * (.82 + .1 * Math.sin(t * 2.3) + .08 * Math.sin(t * 5.1 + 1.7));
    const e = 1 - Math.exp(-dt * 2.4); this.now.l = mix(this.now.l, l, e); this.now.r = mix(this.now.r, r, e);
    return [this.now.l.map(v => v * w), this.now.r.map(v => v * w)];
  }

  update(dt) {
    if (!this.win) return;
    this.t += dt; const rot = this.#upright(this.rot); if (rot !== this.rot) { this.rot = rot; this.fit(); }
    const now = performance.now(), A = this.app, { gyro } = this.sys, g = this.win.panel.goal, h = this.half;
    if (A.spherical) this.center();                             // vídeo 360°: quem se move é a imagem, e a tela acompanha o olhar
    else {
      // Mudou de posição (deitou, virou de lado) e a tela ficou fora da vista: depois de um tempo ela vem junto.
      const dx = Math.abs(Math.atan2(Math.sin(g.yaw - gyro.yaw), Math.cos(g.yaw - gyro.yaw))) * Math.cos(gyro.pitch), dy = Math.abs(g.pitch - gyro.pitch);
      this.awayT = dx > h.x + h.vx * .8 || dy > h.y + h.vy * .8 ? this.awayT + dt : 0; if (this.awayT > 2.6) this.center();
    }
    if (!this.locked && A.shownControls) {
      if (this.sys.interaction.over(this.win.el) || A.popKind || !A.playing) this.showT = now;
      if (now - this.showT > SHOW_MS) A.controls(false);
    } else if (!this.locked && this.sys.interaction.over(this.win.el)) { A.controls(true); this.showT = now; }
    if ((this.paintT -= dt) > 0) return; this.paintT = .2; this.#colors();
    // A sala fica toda na penumbra, com um fio da cor do vídeo; a luz mais forte fica logo atrás da tela.
    const [l, r] = this.#light(.2), int = c => c.map(v => Math.round(clamp(v, 0, 255))).join(), avg = l.map((v, i) => (v + r[i]) / 2);
    document.getElementById('dim').style.background = `rgb(${int(avg.map((v, i) => [4, 5, 10][i] + v * .07))})`;
    this.glow.style.background = `radial-gradient(closest-side, rgba(${int(l)}, .34), rgba(${int(l)}, .13) 52%, transparent) 0 0 / 74% 100% no-repeat, radial-gradient(closest-side, rgba(${int(r)}, .34), rgba(${int(r)}, .13) 52%, transparent) 100% 0 / 74% 100% no-repeat`;
  }
}

/** Cor média de um lado do quadro, puxada para as partes vivas e clareada: é a luz que a tela joga na parede. */
function tint(d, x0, x1) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < 9; y++) for (let x = x0; x < x1; x++) { const i = (y * 16 + x) * 4, hi = Math.max(d[i], d[i + 1], d[i + 2]), sat = hi - Math.min(d[i], d[i + 1], d[i + 2]), w = .15 + hi / 255 + sat / 128; r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; }
  const c = [r / n, g / n, b / n], top = Math.max(...c, 1), k = Math.min(3, Math.max(1, 190 / top)) * .75 + .25; return c.map(v => v * k);
}
