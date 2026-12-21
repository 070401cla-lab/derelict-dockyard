// 电影运镜：预设机位循环推进（硬切 + 黑场过渡），用户一拖拽即接管为自由视角
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const SHOTS = [
  {
    key: 'wide', name: '全景', en: 'ESTABLISHING', dur: 28,
    from: { p: [1040, 205, 1130], t: [-60, -130, -80], fov: 46 },
    to: { p: [900, 185, 1280], t: [-40, -125, -60], fov: 46 },
  },
  {
    key: 'low', name: '船台仰视', en: 'LOW ANGLE', dur: 24,
    from: { p: [60, -225, 560], t: [0, 20, 120], fov: 50 },
    to: { p: [30, -215, 470], t: [0, 30, 100], fov: 50 },
  },
  {
    key: 'fly', name: '龙骨飞越', en: 'FLY-BY', dur: 26,
    from: { p: [-250, 40, 480], t: [0, -10, 150], fov: 46 },
    to: { p: [-190, 20, -60], t: [0, -20, -260], fov: 46 },
  },
  {
    key: 'wreck', name: '残骸', en: 'DERELICT', dur: 26,
    from: { p: [630, 30, 720], t: [650, -40, 410], fov: 44 },
    to: { p: [670, 5, 660], t: [650, -45, 410], fov: 44 },
  },
  {
    key: 'top', name: '俯瞰', en: 'OVERHEAD', dur: 26,
    from: { p: [60, 760, 420], t: [0, -40, 0], fov: 46 },
    to: { p: [-40, 700, 330], t: [0, -40, -20], fov: 46 },
  },
  {
    key: 'back', name: '逆光', en: 'BACKLIT', dur: 24,
    from: { p: [120, -150, 620], t: [-200, -330, -400], fov: 46 },
    to: { p: [90, -140, 560], t: [-200, -325, -400], fov: 46 },
  },
];

const IDLE_RESUME = 24;

export class Director {
  constructor(camera, dom, ignoreSelector = null) {
    this.camera = camera;
    this.index = 0;
    this.t = 0;
    this.mode = 'auto';
    this.phase = 'in';
    this.fade = 0;
    this.idle = 0;
    this.paused = false;
    this.onChange = null;
    this._p = new THREE.Vector3();
    this._t = new THREE.Vector3();

    this.controls = new OrbitControls(camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 30;
    this.controls.maxDistance = 4200;
    this.controls.enabled = false;

    // 捕获阶段先于 OrbitControls 自己的监听器，这样第一次拖拽就能直接生效；
    // 点击界面按钮不触发接管
    const takeOver = (e) => {
      if (ignoreSelector && e.target?.closest?.(ignoreSelector)) return;
      this.takeOver();
    };
    window.addEventListener('pointerdown', takeOver, { capture: true });
    window.addEventListener('wheel', takeOver, { capture: true, passive: true });
    window.addEventListener('touchstart', takeOver, { capture: true, passive: true });

    this.applyShot(0, 0);
  }

  applyShot(i, t) {
    const s = SHOTS[i];
    const k = Math.min(1, t / s.dur);
    const a = s.from;
    const b = s.to;
    this._p.set(a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k, a.p[2] + (b.p[2] - a.p[2]) * k);
    this._t.set(a.t[0] + (b.t[0] - a.t[0]) * k, a.t[1] + (b.t[1] - a.t[1]) * k, a.t[2] + (b.t[2] - a.t[2]) * k);
    // 极轻微的呼吸感
    this._p.x += Math.sin(t * 0.21) * 2.0;
    this._p.y += Math.sin(t * 0.17 + 1.3) * 1.4;
    this.camera.position.copy(this._p);
    this.camera.lookAt(this._t);
    const fov0 = a.fov + (b.fov - a.fov) * k;
    // 机位按 16:9 设计；窗口更窄时加大纵向视角以保住横向构图（竖屏上限 75°）
    const aspect = this.camera.aspect;
    const fov = aspect < 16 / 9 ? Math.min(75, (2 * Math.atan((Math.tan((fov0 * Math.PI) / 360) * (16 / 9)) / aspect) * 180) / Math.PI) : fov0;
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  get progress() {
    return this.mode === 'auto' ? Math.min(1, this.t / SHOTS[this.index].dur) : 0;
  }

  takeOver() {
    this.idle = 0;
    if (this.mode === 'free') return;
    this.mode = 'free';
    this.controls.target.copy(this._t);
    this.controls.enabled = true;
    this.controls.update();
    this.onChange?.();
  }

  resume() {
    if (this.mode === 'auto') return;
    this.mode = 'auto';
    this.controls.enabled = false;
    this.t = 0;
    this.phase = 'in';
    this.fade = 0;
    this.onChange?.();
  }

  goto(i) {
    this.index = ((i % SHOTS.length) + SHOTS.length) % SHOTS.length;
    this.t = 0;
    this.mode = 'auto';
    this.controls.enabled = false;
    this.phase = 'in';
    this.fade = 0;
    this.applyShot(this.index, 0);
    this.onChange?.();
  }

  toggle() {
    if (this.mode === 'auto') this.takeOver();
    else this.resume();
  }

  update(dt) {
    if (this.mode === 'free') {
      this.controls.update();
      this.idle += dt;
      this.fade = Math.min(1, this.fade + dt * 1.6);
      if (this.idle > IDLE_RESUME) this.resume();
      return;
    }
    if (!this.paused) this.t += dt;
    const s = SHOTS[this.index];
    if (this.phase === 'in') {
      this.fade += dt / 1.2;
      if (this.fade >= 1) {
        this.fade = 1;
        this.phase = 'hold';
      }
    } else if (this.phase === 'hold') {
      if (this.t >= s.dur - 0.75) this.phase = 'out';
    } else if (this.phase === 'out') {
      this.fade -= dt / 0.75;
      if (this.fade <= 0) {
        this.fade = 0;
        this.index = (this.index + 1) % SHOTS.length;
        this.t = 0;
        this.phase = 'in';
        this.onChange?.();
      }
    }
    this.applyShot(this.index, this.t);
  }
}
