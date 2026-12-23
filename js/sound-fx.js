/**
 * sound-fx.js: todos os sons são sintetizados com Web Audio, sem arquivos.
 * Cada efeito é uma receita curta em RECIPES, montada com tone() e noise().
 */

const RECIPES = {
  // ---- Interface ----
  hover: s => s.tone({ f: 1850, to: 2050, d: .035, g: .035, type: 'sine' }),
  press: s => { s.tone({ f: 620, to: 420, d: .05, g: .16, type: 'triangle' }); s.noise({ d: .016, g: .07, ff: 4200, q: 1.2 }); },
  click: s => { s.tone({ f: 980, to: 1320, d: .07, g: .15, rev: .25 }); s.tone({ f: 1960, d: .05, g: .05, at: .012 }); },
  back: s => { s.tone({ f: 880, to: 620, d: .09, g: .13, rev: .2 }); },
  key: s => { s.tone({ f: 1250 + Math.random() * 130, to: 760, d: .03, g: .11, type: 'triangle' }); s.noise({ d: .012, g: .1, ff: 5200, q: .9 }); },
  toggle: s => { s.tone({ f: 740, d: .06, g: .12 }); s.tone({ f: 1110, d: .09, g: .11, at: .055, rev: .25 }); },
  open: s => { [523, 784, 1175].forEach((f, i) => s.tone({ f, d: .24, g: .075, at: i * .045, rev: .5 })); s.noise({ d: .26, g: .035, ff: 900, ft: 4200, q: .8 }); },
  close: s => { [1046, 698, 466].forEach((f, i) => s.tone({ f, d: .17, g: .07, at: i * .04, rev: .35 })); s.noise({ d: .2, g: .03, ff: 3600, ft: 700, q: .8 }); },
  menuOpen: s => { s.tone({ f: 392, to: 587, d: .2, g: .13, rev: .45 }); s.tone({ f: 1175, d: .26, g: .06, at: .07, rev: .5 }); },
  menuClose: s => { s.tone({ f: 587, to: 370, d: .18, g: .12, rev: .35 }); },
  grab: s => { s.tone({ f: 240, to: 360, d: .09, g: .2, type: 'triangle' }); s.noise({ d: .04, g: .05, ff: 1800 }); },
  release: s => { s.tone({ f: 380, to: 220, d: .11, g: .18, type: 'triangle' }); },
  scan: s => { s.noise({ d: 1.1, g: .06, ff: 300, ft: 5200, q: 1.4, rev: .5 }); [330, 440, 587, 880].forEach((f, i) => s.tone({ f, d: .5, g: .06, at: i * .16, rev: .6 })); },
  recenter: s => { s.noise({ d: .42, g: .07, ff: 500, ft: 3200, q: 1.6, rev: .4 }); [440, 660, 880].forEach((f, i) => s.tone({ f, d: .28, g: .075, at: .1 + i * .06, rev: .55 })); },
  toMR: s => { s.noise({ d: .7, g: .13, ff: 2800, ft: 350, q: .7, rev: .35 }); s.tone({ f: 660, to: 440, d: .5, g: .09, rev: .5 }); },
  toVR: s => { s.noise({ d: .7, g: .13, ff: 350, ft: 3200, q: .7, rev: .35 }); s.tone({ f: 330, to: 660, d: .5, g: .09, rev: .5 }); },
  notify: s => { s.tone({ f: 880, d: .16, g: .1, rev: .45 }); s.tone({ f: 1318, d: .28, g: .09, at: .1, rev: .55 }); },
  error: s => { s.tone({ f: 330, d: .13, g: .13, type: 'triangle' }); s.tone({ f: 247, d: .22, g: .13, at: .11, type: 'triangle', rev: .2 }); },
  handOn: s => s.tone({ f: 1320, to: 1760, d: .11, g: .035, rev: .4 }),
  handOff: s => s.tone({ f: 1320, to: 880, d: .11, g: .028, rev: .3 }),
  startup: s => {
    s.noise({ d: 1.9, g: .06, ff: 200, ft: 2600, q: .6, a: .7, rev: .6 });
    [[261.6, 0], [392, .16], [523.3, .32], [784, .52], [1174.7, .74]].forEach(([f, at]) => {
      s.tone({ f, d: 1.7 - at, g: .1, at, a: .03, rev: .8 });
      s.tone({ f: f * 2.002, d: 1.2 - at, g: .025, at, a: .05, rev: .8 });
    });
    s.tone({ f: 65.4, d: 2, g: .22, a: .1 });
  },
  bounce: (s, o) => s.tone({ f: 190 + (o.v || 0) * 40, to: 90, d: .09, g: Math.min(.22, .04 + (o.v || 0) * .04), type: 'triangle', pan: o.pan }),
  pop: s => { s.tone({ f: 420, to: 1250, d: .08, g: .13 }); },

  // ---- Arena ----
  shot: (s, o) => {
    const p = o.pan || 0, det = .96 + Math.random() * .08;
    s.tone({ f: 1750 * det, to: 170, d: .15, g: .2, type: 'sawtooth', lp: 5200, lpTo: 900, pan: p, bus: 'fx' });
    s.tone({ f: 190 * det, to: 48, d: .16, g: .42, type: 'sine', pan: p, bus: 'fx' });
    s.noise({ d: .09, g: .3, ff: 3600, ft: 700, q: .5, pan: p, rev: .3, bus: 'fx' });
  },
  shotHeavy: (s, o) => {
    s.tone({ f: 2300, to: 110, d: .23, g: .23, type: 'sawtooth', lp: 6200, lpTo: 600, pan: o.pan, rev: .3, bus: 'fx' });
    s.tone({ f: 150, to: 36, d: .26, g: .5, pan: o.pan, bus: 'fx' });
    s.noise({ d: .16, g: .34, ff: 2600, ft: 320, q: .4, pan: o.pan, rev: .4, bus: 'fx' });
  },
  empty: s => { s.noise({ d: .02, g: .3, ff: 2600, q: 4, bus: 'fx' }); s.tone({ f: 330, to: 210, d: .04, g: .13, type: 'square', lp: 1500, bus: 'fx' }); },
  hit: (s, o) => { s.tone({ f: 1500, to: 850, d: .05, g: .16, type: 'square', lp: 4200, pan: o.pan, bus: 'fx' }); s.noise({ d: .06, g: .2, ff: 5200, q: 1.5, pan: o.pan, bus: 'fx' }); },
  headshot: (s, o) => { s.tone({ f: 2093, d: .2, g: .17, pan: o.pan, rev: .4, bus: 'fx' }); s.tone({ f: 3136, d: .27, g: .1, at: .035, pan: o.pan, rev: .5, bus: 'fx' }); s.noise({ d: .05, g: .24, ff: 6500, q: 1, pan: o.pan, bus: 'fx' }); },
  shield: (s, o) => { s.tone({ f: 540, to: 680, d: .12, g: .13, type: 'triangle', pan: o.pan, rev: .3, bus: 'fx' }); s.noise({ d: .1, g: .1, ff: 2400, q: 7, pan: o.pan, bus: 'fx' }); },
  explosion: (s, o) => {
    const k = o.big ? 1.6 : 1;
    s.noise({ d: .55 * k, g: .5, ff: 2600, ft: 90, q: .3, pan: o.pan, rev: .4, bus: 'fx', type: 'lowpass' });
    s.tone({ f: 130, to: 28, d: .5 * k, g: .52, pan: o.pan, bus: 'fx' });
    s.noise({ d: .12, g: .22, ff: 5200, q: .7, pan: o.pan, bus: 'fx' });
  },
  reload: s => {
    // Trava, carregador saindo, carregador entrando e ferrolho: quatro estalos metálicos.
    const clank = (at, f, g) => { s.noise({ at, d: .035, g, ff: f, q: 5, bus: 'fx' }); s.tone({ at, f: f * .52, to: f * .4, d: .06, g: g * .35, type: 'square', lp: 3600, bus: 'fx', rev: .12 }); s.tone({ at, f: f * 1.31, d: .09, g: g * .13, bus: 'fx', rev: .2 }); };
    clank(0, 2100, .4); s.noise({ at: .05, d: .15, g: .08, ff: 1300, ft: 2700, q: 2, bus: 'fx' });
    clank(.34, 1500, .5); clank(.4, 2500, .3);
    s.noise({ at: .53, d: .09, g: .13, ff: 2200, ft: 3800, q: 2.5, bus: 'fx' }); clank(.63, 2900, .55); clank(.67, 1800, .36);
  },
  enemyShot: (s, o) => { s.tone({ f: 420, to: 950, d: .17, g: .12, type: 'sawtooth', lp: 2200, pan: o.pan, rev: .3, bus: 'fx' }); },
  charge: (s, o) => s.tone({ f: 160, to: 940, d: .7, g: .1, type: 'sawtooth', lp: 1700, a: .25, pan: o.pan, bus: 'fx' }),
  hurt: s => { s.tone({ f: 210, to: 55, d: .32, g: .45, type: 'sawtooth', lp: 900, bus: 'fx' }); s.noise({ d: .22, g: .3, ff: 800, ft: 200, q: .5, bus: 'fx' }); },
  portal: (s, o) => { s.tone({ f: 85, to: 270, d: .75, g: .15, type: 'sawtooth', lp: 700, lpTo: 2200, a: .15, pan: o.pan, rev: .5, bus: 'fx' }); s.noise({ d: .7, g: .08, ff: 400, ft: 2700, q: 3, a: .1, pan: o.pan, rev: .5, bus: 'fx' }); },
  power: s => [523, 659, 784, 1046, 1318].forEach((f, i) => s.tone({ f, d: .22, g: .12, at: i * .055, type: 'triangle', rev: .4, bus: 'fx' })),
  wave: s => { [196, 294, 392].forEach((f, i) => s.tone({ f, d: .5, g: .13, at: i * .11, type: 'sawtooth', lp: 1500, rev: .5, bus: 'fx' })); s.tone({ f: 58, d: .9, g: .3, bus: 'fx' }); },
  over: s => { [392, 330, 262, 196].forEach((f, i) => s.tone({ f, d: .6, g: .14, at: i * .2, type: 'sawtooth', lp: 1100, rev: .5, bus: 'fx' })); s.tone({ f: 49, d: 1.7, g: .32, at: .3, bus: 'fx' }); },
};

/** Intervalo mínimo entre repetições do mesmo som, em segundos. */
const MIN_GAP = { hover: .045, bounce: .05, hit: .03, key: .02 };

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.last = {};
    this.music = null;
  }

  /** Precisa rodar dentro de um toque real para o iOS liberar o áudio. */
  async unlock() {
    if (!this.ctx) this.#build();
    // Sem isto a chave de silencioso do iPhone corta o Web Audio.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* API opcional */ }
    if (this.ctx.state !== 'running') {
      const blip = this.ctx.createBufferSource();
      blip.buffer = this.ctx.createBuffer(1, 1, 22050);
      blip.connect(this.ctx.destination);
      blip.start();
      await this.ctx.resume();
    }
    return this.ctx.state === 'running';
  }

  #build() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = this.ctx = new Ctx({ latencyHint: 'interactive' });
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12; limiter.ratio.value = 9; limiter.attack.value = .002; limiter.release.value = .14;
    this.master.connect(limiter).connect(ctx.destination);

    this.buses = { ui: ctx.createGain(), fx: ctx.createGain(), music: ctx.createGain() };
    this.buses.ui.gain.value = .9; this.buses.fx.gain.value = .75; this.buses.music.gain.value = .3;
    for (const b of Object.values(this.buses)) b.connect(this.master);

    // Reverb curto com resposta impulsiva gerada.
    const len = Math.floor(ctx.sampleRate * 1.3), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4);
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = .38;
    this.reverb.connect(wet).connect(this.master);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .02);
  }

  play(name, opts = {}) {
    if (!this.ctx || this.volume <= 0) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - (this.last[name] ?? -1) < (MIN_GAP[name] ?? .012)) return;
    this.last[name] = now;
    RECIPES[name]?.(this, opts);
  }

  #out(gainNode, { pan, rev, bus = 'ui' }) {
    let node = gainNode;
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = gainNode.connect(p);
    }
    node.connect(this.buses[bus]);
    if (rev) {
      const send = this.ctx.createGain();
      send.gain.value = rev;
      node.connect(send).connect(this.reverb);
    }
  }

  #env(g, t, a, d) {
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(.0001, t);
    amp.gain.exponentialRampToValueAtTime(Math.max(.0002, g), t + a);
    amp.gain.exponentialRampToValueAtTime(.0001, t + Math.max(a + .01, d));
    return amp;
  }

  tone({ f, to, d, g, at = 0, a = .004, type = 'sine', lp, lpTo, ...route }) {
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    const amp = this.#env(g, t, a, d);
    if (lp) {
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass'; flt.frequency.setValueAtTime(lp, t);
      if (lpTo) flt.frequency.exponentialRampToValueAtTime(lpTo, t + d);
      o.connect(flt).connect(amp);
    } else o.connect(amp);
    this.#out(amp, route);
    o.start(t); o.stop(t + d + .03);
  }

  noise({ d, g, ff, ft, q = 1, at = 0, a = .003, type = 'bandpass', ...route }) {
    const t = this.ctx.currentTime + at, src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(ff, t);
    if (ft) flt.frequency.exponentialRampToValueAtTime(ft, t + d);
    const amp = this.#env(g, t, a, d);
    src.connect(flt).connect(amp);
    this.#out(amp, route);
    src.start(t, Math.random() * 1.5); src.stop(t + d + .03);
  }

  // ---- Trilha da Arena: baixo e percussão agendados com antecedência ----
  startMusic() {
    if (!this.ctx || this.music) return;
    this.music = { next: this.ctx.currentTime + .1, step: 0, level: 1 };
  }
  stopMusic() { this.music = null; }
  setMusicLevel(level) { if (this.music) this.music.level = level; }

  /** Chamado pelo loop principal; agenda 200 ms à frente para não falhar com queda de FPS. */
  update() {
    const m = this.music;
    if (!m || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (m.next < now - .5) m.next = now + .05;
    while (m.next < now + .2) {
      const at = m.next - now, i = m.step % 16, bar = Math.floor(m.step / 16) % 4;
      const root = [55, 55, 65.4, 49][bar], route = { bus: 'music' };
      if (i % 4 === 0) this.tone({ f: 125, to: 40, d: .16, g: .85, at, ...route });
      if (i % 4 !== 0) this.tone({ f: root * (i % 8 === 6 ? 2 : 1), d: .11, g: .34, at, type: 'sawtooth', lp: 380 + m.level * 110, ...route });
      if (m.level > 1 && i % 8 === 4) this.noise({ d: .13, g: .45, ff: 1900, q: .7, at, ...route });
      if (m.level > 2 && i % 2 === 1) this.noise({ d: .03, g: .2, ff: 8500, q: 1.2, at, ...route });
      if (m.level > 3 && i % 3 === 0) this.tone({ f: root * [8, 9.6, 12, 14.4][(m.step >> 1) % 4], d: .1, g: .1, at, type: 'square', lp: 2400, rev: .3, ...route });
      m.next += 60 / (118 + Math.min(5, m.level) * 4) / 4;
      m.step++;
    }
  }
}
