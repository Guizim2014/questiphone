/**
 * cinema.js: modo cinema do Questub.
 *
 *   tela cheia      o vídeo fica preso à tela do iPhone, sem moldura e sem nenhum botão
 *   luz             a sala escurece (sem ficar preta) e recebe as cores do vídeo, que mudam com o tempo dele
 *   som             o áudio do sistema é suspenso: só o vídeo toca
 *   mãos            o rastreamento para. Um toque do dedo mostra a engrenagem, que libera as mãos e os controles
 */
import * as THREE from 'three';
import { h, icon, iconButton } from './window-manager.js';

const { clamp } = THREE.MathUtils;
const BASE = [23, 24, 34];                                      // o quanto da sala se vê longe do vídeo, de 0 a 255
const TIP_MS = 7000, SHOW_MS = 4500;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export class Cinema {
  constructor(sys) {
    this.sys = sys; this.win = null; this.locked = false; this.eat = 0; this.fill = false; this.rot = 0; this.keys = [];
    this.now = { l: [60, 70, 110], r: [60, 70, 110] };
    this.gear = iconButton('gear', 'Desbloquear as mãos', () => this.unlock(), 'cine-gear');
    this.text = h('span'); this.tip = h('div', { id: 'cine-tip', role: 'status', hidden: true }, this.text, this.gear);
    document.body.append(this.tip);
    // Na captura da janela, antes de qualquer outro: no cinema nenhum toque chega ao resto do sistema.
    addEventListener('pointerdown', e => this.#touch(e), true);
    addEventListener('click', e => { if (this.win && performance.now() < this.eat && !e.target.closest?.('#cine-tip')) { e.stopPropagation(); e.preventDefault(); } }, true);     // o toque que mostrou os botões não aperta nenhum
    addEventListener('keydown', e => { if (this.win && e.key === 'Escape') { e.stopPropagation(); sys.setTheater(null); } }, true);
  }
  get on() { return !!this.win; }
  get app() { return this.sys.apps.questub; }

  enter(win) {
    const { sys } = this;
    this.win = win; this.t = 0; this.keys = []; this.seen = null; this.paintT = 0;
    this.rot = this.#upright(0); this.fit();
    document.body.classList.add('cinema'); document.getElementById('dim').style.opacity = 1;
    sys.sound.hold(true); this.app.cinema(true);
    this.lock(true); this.#colors();
    this.say(sys.view.portrait && !this.rot ? 'Vire o iPhone de lado para encher a tela' : 'Bom filme! Toque na tela para ver as opções', 2600, false);
  }
  exit() {
    const { sys, win } = this; if (!win) return; const p = win.panel, { f } = sys.view;
    // Sai do ponto em que a tela cheia estava; a janela volta sozinha ao lugar dela.
    if (p.lock) { const s = p.lock.s, d = sys.wm.R * .8; Object.assign(p.now, { yaw: sys.gyro.yaw, pitch: sys.gyro.pitch, dist: d, scale: s * d / f / .0016 }); }
    p.lock = null; p.object.flat = null; this.win = null; win.theaterSized = false; win.el.style.removeProperty('--crop'); this.#tip(null);
    document.body.classList.remove('cinema'); const dim = document.getElementById('dim'); dim.style.opacity = 0; dim.style.background = '';
    sys.hands.setLocked(false); this.locked = false; sys.sound.hold(false); this.app.cinema(false);
  }

  /* ---- mãos ---- */
  lock(quiet) {
    this.locked = true; this.sys.hands.setLocked(true); this.app.controls(false);
    if (!quiet) this.say('Mãos bloqueadas', 1600, false);
  }
  unlock() {
    this.locked = false; this.sys.hands.setLocked(false); this.app.controls(true); this.showT = performance.now();
    this.say(this.sys.settings.hands && this.sys.state.camera ? 'Mãos liberadas' : 'Controles liberados', 1800, false);
  }
  /** Aviso no canto. Com gear, a engrenagem fica à mão. */
  say(text, ms, gear = true, sub = '') { this.#tip(text, gear, sub); this.tipT = setTimeout(() => this.#tip(null), ms); }
  #tip(text, gear, sub) {
    clearTimeout(this.tipT);
    if (!text) { this.tip.classList.remove('show'); this.tipT = setTimeout(() => { this.tip.hidden = true; }, 300); return; }
    this.text.replaceChildren(text, sub ? h('small', { text: sub }) : ''); this.gear.hidden = !gear; this.tip.hidden = false; void this.tip.offsetWidth; this.tip.classList.add('show');
  }
  #touch(e) {
    if (!this.win || e.target.closest?.('#cine-tip')) return;
    if (!this.locked && e.target.closest?.('.qt-bar, .qt-pop')) { this.showT = performance.now(); return; }
    if (e.target.closest?.('.qt-err')) return;
    e.stopPropagation(); e.preventDefault(); this.eat = performance.now() + 450;
    if (this.locked) this.say('Mãos bloqueadas', TIP_MS, true, 'Aperte a engrenagem para desbloquear');
    else { const on = !this.app.shownControls; this.app.controls(on); this.showT = performance.now(); }
  }

  /* ---- tela cheia ---- */
  /** Giro da imagem em passos de 90°: com a trava de rotação do iPhone ligada, o vídeo ainda fica em pé. */
  #upright(old) {
    const u = (this._u ??= new THREE.Vector3()).set(0, 1, 0).applyQuaternion((this._q ??= new THREE.Quaternion()).copy(this.sys.camera.quaternion).invert());
    if (Math.hypot(u.x, u.y) < .5) return old;                   // olhando para o teto ou para o chão, não há "em pé"
    const a = Math.atan2(-u.x, u.y), d = Math.atan2(Math.sin(a - old), Math.cos(a - old));
    return Math.abs(d) > 1.02 ? Math.round(a / (Math.PI / 2)) * (Math.PI / 2) : old;
  }
  fit() {
    if (!this.win) return;
    const { win, sys } = this, side = Math.abs(Math.sin(this.rot)) > .5, W = side ? sys.view.H : sys.view.W, H = side ? sys.view.W : sys.view.H, w = W > H ? 1180 : 620, hh = Math.round(w * 9 / 16);
    if (win.w !== w || win.h !== hh || !win.theaterSized) { win.theaterSized = true; win.applySize({ w, h: hh }); }
    const s = this.fill ? Math.max(W / w, H / hh) : Math.min(W / w, H / hh);
    win.el.style.setProperty('--crop', Math.max(0, (hh * s - H) / 2 / s) + 'px'); win.el.style.setProperty('--crop-x', Math.max(0, (w * s - W) / 2 / s) + 'px');
    this.box = { w: w * s, h: hh * s, wide: W > H, W, H };
    const old = win.panel.lock, o = win.panel.object;
    win.panel.lock = { s, rot: this.rot, k: old ? old.k : 0, from: old?.from || { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.x } };
  }
  toggleFill() { this.fill = !this.fill; this.fit(); this.showT = performance.now(); }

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
    const now = performance.now(), A = this.app;
    if (!this.locked && A.shownControls) {
      if (this.sys.interaction.over(this.win.el) || A.popKind || !A.playing) this.showT = now;
      if (now - this.showT > SHOW_MS) A.controls(false);
    } else if (!this.locked && this.sys.interaction.over(this.win.el)) { A.controls(true); this.showT = now; }
    if ((this.paintT -= dt) > 0) return; this.paintT = .16; this.#colors();
    const [l, r] = this.#light(.16), { w, h: hh, wide } = this.box, rgb = c => `rgb(${c.map(v => Math.round(clamp(v, 0, 255))).join()})`;
    // Multiplicada pela imagem da câmera: perto do vídeo a parede recebe a cor dele, longe fica na penumbra.
    const near = c => rgb(c.map((v, i) => Math.max(BASE[i], v * .62))), far = c => rgb(c.map((v, i) => BASE[i] + v * .1)), side = Math.abs(Math.sin(this.rot)) > .5, span = wide ? w : hh;
    const dir = wide !== side ? '90deg' : '180deg', avg = l.map((v, i) => (v + r[i]) / 2), flip = Math.sin(this.rot) > .5, a = !wide ? avg : flip ? r : l, b = !wide ? avg : flip ? l : r;
    document.getElementById('dim').style.background = `linear-gradient(${dir}, ${far(a)}, ${near(a)} calc(50% - ${span / 2}px), ${near(a)} 50%, ${near(b)} 50%, ${near(b)} calc(50% + ${span / 2}px), ${far(b)})`;
    this.win.el.style.setProperty('--ambient', `rgba(${avg.map(v => Math.round(v)).join()}, .3)`);
  }
}

/** Cor média de um lado do quadro, puxada para as partes vivas e clareada: é a luz que a tela joga na parede. */
function tint(d, x0, x1) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < 9; y++) for (let x = x0; x < x1; x++) { const i = (y * 16 + x) * 4, hi = Math.max(d[i], d[i + 1], d[i + 2]), sat = hi - Math.min(d[i], d[i + 1], d[i + 2]), w = .15 + hi / 255 + sat / 128; r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w; }
  const c = [r / n, g / n, b / n], top = Math.max(...c, 1), k = Math.min(3, Math.max(1, 190 / top)) * .75 + .25; return c.map(v => v * k);
}
