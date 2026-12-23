/**
 * gyroscope.js: olhar ao redor em 360° com os sensores do iPhone.
 *
 * orientação final = giro do mundo (recentrar + arraste) × sensor suavizado
 * Sem sensor (computador ou permissão negada), arrastar a tela gira a câmera.
 */
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

const DEG = Math.PI / 180;
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
/** A câmera traseira aponta para -Z do aparelho, não para o topo dele. */
const BACK_CAMERA = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);

const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

export class GyroscopeController {
  constructor(camera) {
    this.camera = camera;
    this.active = false;        // o sensor já entregou dados
    this.smoothing = .5;        // 0 = resposta direta, 1 = bem suave
    this.yaw = 0; this.pitch = 0; this.roll = 0;

    this.raw = new Quaternion();
    this.smooth = new Quaternion();
    this.primed = false;
    this.worldYaw = 0;          // rotação aplicada ao mundo
    this.worldYawGoal = 0;
    this.free = { yaw: 0, pitch: 0, vYaw: 0, vPitch: 0 };

    this._e = new Euler(); this._q = new Quaternion(); this._v = new Vector3();
    this._onOrient = e => this.#onOrientation(e);
  }

  /** Tem que ser chamado de forma síncrona dentro do clique (exigência do iOS 13+). */
  static async requestPermission() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return 'unsupported';
    if (typeof DOE.requestPermission !== 'function') return 'granted';
    try { return await DOE.requestPermission(); } catch { return 'denied'; }
  }

  start() { window.addEventListener('deviceorientation', this._onOrient, true); }

  static screenAngle() {
    return (screen.orientation?.angle ?? window.orientation ?? 0) * DEG;
  }

  #onOrientation(e) {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;   // navegador sem sensor real
    this._e.set(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, 'YXZ');
    this.raw.setFromEuler(this._e)
      .multiply(BACK_CAMERA)
      .multiply(this._q.setFromAxisAngle(Z_AXIS, -GyroscopeController.screenAngle()));
    if (!this.primed) {
      this.primed = true; this.active = true;
      this.smooth.copy(this.raw);
      this.worldYaw = this.worldYawGoal = -this.#yawOf(this.raw);
      this.onfirst?.();
    }
  }

  #yawOf(q) {
    // Perto da vertical, o vetor "frente" perde o rumo; o "cima" da tela ainda o tem.
    this._v.set(0, 0, -1).applyQuaternion(q);
    if (Math.abs(this._v.y) > .94) {
      const s = this._v.y > 0 ? -1 : 1;
      this._v.set(0, s, 0).applyQuaternion(q);
    }
    return Math.atan2(-this._v.x, -this._v.z);
  }

  /** Arraste na tela, em radianos. Com sensor, só o giro horizontal faz sentido. */
  addLook(dYaw, dPitch) {
    if (this.active) { this.worldYaw += dYaw; this.worldYawGoal = this.worldYaw; return; }
    this.free.yaw += dYaw;
    this.free.pitch = MathUtils.clamp(this.free.pitch + dPitch, -1.45, 1.45);
    this.free.vYaw = dYaw; this.free.vPitch = dPitch;
  }

  /** Faz a direção atual do olhar virar a frente do mundo. */
  recenter() {
    if (this.active) this.worldYawGoal = this.worldYaw + wrapPi(-this.#yawOf(this.smooth) - this.worldYaw);
    else { this.free.yaw = 0; this.free.vYaw = 0; }
  }

  update(dt) {
    const cam = this.camera;
    if (this.active) {
      // Corte adaptativo: parado filtra o tremor, em movimento segue sem atraso.
      const speed = this.smooth.angleTo(this.raw) / Math.max(dt, .001);
      const cutoff = MathUtils.lerp(14, 2.2, this.smoothing) + speed * MathUtils.lerp(14, 5, this.smoothing);
      this.smooth.slerp(this.raw, 1 - Math.exp(-2 * Math.PI * cutoff * dt * .5));
      this.worldYaw += (this.worldYawGoal - this.worldYaw) * (1 - Math.exp(-11 * dt));
      cam.quaternion.setFromAxisAngle(Y_AXIS, this.worldYaw).multiply(this.smooth);
    } else {
      cam.quaternion.setFromEuler(this._e.set(this.free.pitch, this.free.yaw, 0, 'YXZ'));
    }
    this._v.set(0, 0, -1).applyQuaternion(cam.quaternion);
    this.pitch = Math.asin(MathUtils.clamp(this._v.y, -1, 1));
    this.yaw = this.#yawOf(cam.quaternion);
    this._v.set(1, 0, 0).applyQuaternion(cam.quaternion);
    this.roll = Math.asin(MathUtils.clamp(this._v.y, -1, 1));
  }
}

export { wrapPi };
