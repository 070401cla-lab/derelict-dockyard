// 船坞结构：环形坞架、笼式桁架、龙骨脊柱、脚手架、桥式/塔式起重机、
// 控制塔、燃料储罐、太阳能翼、散热板、居住舱、管线电缆
import * as THREE from 'three';
import { RNG, V3, box, cyl, sph, beam, strut, cable, Batch, frameOf } from './util.js';
import { makeDecalTexture } from './textures.js';

export const RING_R = 300;
const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

/** 环上的点：角度制，r 为半径 */
export const polar = (deg, r = RING_R, z = 0) => V3(Math.cos(deg * D2R) * r, Math.sin(deg * D2R) * r, z);

function trussBeam(b, key, a, c, w, h, bays, opt = {}) {
  const f = frameOf(a, c);
  const len = a.distanceTo(c);
  const P = (t, sx, sy) =>
    a
      .clone()
      .addScaledVector(f.z, len * t)
      .addScaledVector(f.x, (sx * w) / 2)
      .addScaledVector(f.y, (sy * h) / 2);
  const tw = opt.chord ?? Math.min(w, h) * 0.13;
  const bw = opt.web ?? tw * 0.7;
  const col = opt.color;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    b.add(key, beam(P(0, sx, sy), P(1, sx, sy), tw, tw, f.y), col);
  }
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    b.add(key, beam(P(t, -1, 1), P(t, 1, 1), bw, bw, f.z), col);
    b.add(key, beam(P(t, -1, -1), P(t, 1, -1), bw, bw, f.z), col);
    b.add(key, beam(P(t, 1, -1), P(t, 1, 1), bw, bw, f.z), col);
    b.add(key, beam(P(t, -1, -1), P(t, -1, 1), bw, bw, f.z), col);
    if (i < bays) {
      const t2 = (i + 1) / bays;
      const fl = i % 2 === 0;
      b.add(key, beam(P(t, fl ? -1 : 1, 1), P(t2, fl ? 1 : -1, 1), bw, bw, f.y), col);
      b.add(key, beam(P(t, fl ? 1 : -1, -1), P(t2, fl ? -1 : 1, -1), bw, bw, f.y), col);
      b.add(key, beam(P(t, 1, fl ? -1 : 1), P(t2, 1, fl ? 1 : -1), bw, bw, f.x), col);
      b.add(key, beam(P(t, -1, fl ? 1 : -1), P(t2, -1, fl ? -1 : 1), bw, bw, f.x), col);
    }
  }
}

function latticeMast(b, key, base, height, width, bay, opt = {}) {
  trussBeam(b, key, base.clone(), base.clone().add(V3(0, height, 0)), width, width, Math.max(2, Math.round(height / bay)), {
    chord: width * 0.11,
    web: width * 0.07,
    ...opt,
  });
}

export function createDock(scene, mats) {
  const rng = new RNG(7041);
  const b = new Batch();
  const beacons = [];
  const lights = [];
  const anchors = {};

  const tint = (lo = 0.7, hi = 1.08) => {
    const k = rng.range(lo, hi);
    const rust = rng.chance(0.22) ? rng.range(0.3, 1) : 0;
    return new THREE.Color(k, k * (0.98 - 0.14 * rust), k * (0.95 - 0.3 * rust));
  };
  const AMBER = (k = 1) => new THREE.Color(5.2 * k, 2.5 * k, 0.8 * k);
  const COLD = (k = 1) => new THREE.Color(2.2 * k, 3.4 * k, 4.6 * k);
  const RED = (k = 1) => new THREE.Color(6.0 * k, 0.5 * k, 0.25 * k);
  const DEAD = () => new THREE.Color(0.012, 0.016, 0.022);

  /** 沿 Z 轴的圆环，由盒段拼成，可缺段、错位 */
  const ring = (key, { z = 0, r = RING_R, segs = 72, w = 22, h = 36, from = 0, to = TAU, skip = 0, jitter = 0, color }) => {
    const step = (to - from) / segs;
    const len = 2 * r * Math.sin(step / 2) * 1.03;
    for (let i = 0; i < segs; i++) {
      const a = from + (i + 0.5) * step;
      if (rng.chance(skip)) continue;
      const jit = rng.chance(0.16) ? jitter : 0;
      const rr = r + (jit ? rng.gauss() * jit : 0);
      const p = V3(Math.cos(a) * rr, Math.sin(a) * rr, z + (jit ? rng.gauss() * jit * 0.6 : 0));
      const tilt = jit ? rng.gauss() * jit * 0.03 : 0;
      b.add(key, box(len, w, h, p.x, p.y, p.z, tilt, tilt * 0.7, a + Math.PI / 2), color ?? tint());
    }
  };

  // ───────────── 主环（z = 0） ─────────────
  ring('dock', { segs: 72, w: 22, h: 38, skip: 0.07, jitter: 9 });
  ring('frame', { segs: 72, r: RING_R - 34, w: 7, h: 13, skip: 0.13, jitter: 4 });
  for (let i = 0; i < 72; i++) {
    const deg = i * 5;
    if (rng.chance(0.1)) continue;
    b.add('frame', beam(polar(deg, RING_R - 10), polar(deg, RING_R - 34), 3.2, 9), tint());
  }
  // 外侧装甲板与杂项设备
  for (let i = 0; i < 72; i++) {
    const deg = i * 5 + 2.5;
    if (rng.chance(0.3) && Math.abs(deg - 77) > 14 && Math.abs(deg - 297) > 14) {
      const p = polar(deg, RING_R + 12.5);
      b.add('dock', box(20, 4, 30, p.x, p.y, p.z, 0, 0, deg * D2R + Math.PI / 2), tint(0.55, 0.9));
    }
    if (rng.chance(0.55)) {
      const p = polar(deg, RING_R + 11 + rng.range(2, 14));
      const kind = rng.next();
      if (kind < 0.4) {
        const s = rng.range(6, 16);
        b.add('dock', box(s * rng.range(1, 2.4), s, s * rng.range(1, 3), p.x, p.y, p.z, 0, 0, deg * D2R), tint());
      } else if (kind < 0.7) {
        b.add('dock', cyl(rng.range(4, 9), rng.range(4, 9), rng.range(14, 40), 10, p.x, p.y, p.z, Math.PI / 2, 0, 0), tint());
      } else {
        b.add('frame', sph(rng.range(5, 11), 12, 8, p.x, p.y, p.z), tint());
      }
    }
    // 内侧灯带：大多已熄灭
    if (rng.chance(0.4)) {
      const p = polar(deg, RING_R - 11.6);
      const lit = rng.chance(0.2);
      b.add(lit ? 'glow' : 'glass', box(16, 1.2, 3.4, p.x, p.y, p.z, 0, 0, deg * D2R + Math.PI / 2), lit ? (rng.chance(0.7) ? AMBER(rng.range(0.5, 1)) : COLD(rng.range(0.4, 0.8))) : DEAD());
    }
  }
  for (const deg of [90, 268, 15, 195]) beacons.push({ pos: polar(deg, RING_R + 20, 0), kind: 'slow' });

  // ───────────── 笼式纵桁（连接前后端弧） ─────────────
  const cage = [
    [15, 1], [62, 0], [118, 0], [165, 1], [210, 1], [250, 1], [290, 1], [335, 1],
  ];
  for (const [deg, intact] of cage) {
    const z0 = -300;
    const z1 = intact ? 300 : rng.range(-70, 130);
    trussBeam(b, 'frame', polar(deg, RING_R, z0), polar(deg, RING_R, z1), 14, 14, Math.max(4, Math.round((z1 - z0) / 40)), { color: tint(0.6, 0.95) });
    if (!intact) {
      // 断裂的一截向下垂落
      const a = polar(deg, RING_R, z1);
      const c = a.clone().add(V3(rng.range(-30, 30), -rng.range(50, 110), rng.range(50, 110)));
      trussBeam(b, 'frame', a, c, 14, 14, 3, { color: tint(0.5, 0.8) });
      beacons.push({ pos: c.clone(), kind: 'dead' });
    }
  }
  // 前后端弧（残缺）
  for (const z of [-300, 300]) {
    ring('dock', { z, segs: 36, w: 16, h: 24, from: 190 * D2R, to: 350 * D2R, skip: 0.1, jitter: 6 });
    ring('dock', { z, segs: 16, w: 16, h: 24, from: 350 * D2R, to: 390 * D2R, skip: 0.45, jitter: 8 });
    ring('dock', { z, segs: 16, w: 16, h: 24, from: 150 * D2R, to: 190 * D2R, skip: 0.45, jitter: 8 });
    ring('frame', { z, segs: 36, r: RING_R - 28, w: 5, h: 9, from: 190 * D2R, to: 350 * D2R, skip: 0.2, jitter: 4 });
  }

  // ───────────── 龙骨脊柱 ─────────────
  const SY = -RING_R;
  trussBeam(b, 'frame', V3(0, SY, -540), V3(0, SY, 540), 84, 38, 27, { chord: 5, web: 2.6, color: tint(0.6, 0.9) });
  for (let i = 0; i < 13; i++) {
    if (rng.chance(0.1)) continue;
    const z = -500 + i * 83;
    b.add('dock', box(rng.range(56, 78), 2.4, 80, rng.range(-3, 3), SY + 20.4, z, rng.gauss() * 0.01, 0, rng.gauss() * 0.012), tint(0.6, 1));
  }
  // 甲板护栏
  for (const sx of [-1, 1]) {
    b.add('frame', box(0.7, 0.7, 1060, sx * 34, SY + 28.5, 0), tint(0.6, 0.9));
    for (let z = -520; z <= 520; z += 13) {
      if (rng.chance(0.14)) continue;
      b.add('frame', box(0.9, 7, 0.9, sx * 34, SY + 25, z, rng.gauss() * 0.05, 0, rng.gauss() * 0.05), tint(0.6, 0.9));
    }
  }
  // 甲板灯：一条通向远方的灯带
  for (let z = -520; z <= 520; z += 52) {
    for (const sx of [-1, 1]) {
      const lit = rng.chance(0.42);
      b.add(lit ? 'glow' : 'glass', box(2.2, 1.4, 5, sx * 30, SY + 22.6, z), lit ? AMBER(rng.range(0.45, 1.1)) : DEAD());
    }
  }
  lights.push({ pos: V3(0, SY + 40, 240), color: 0xffa050, intensity: 90000, flicker: 0.25 });
  lights.push({ pos: V3(0, SY + 40, -260), color: 0xff8a3c, intensity: 70000, flicker: 0.5 });
  lights.push({ pos: V3(0, -185, 310), color: 0xff9a4a, intensity: 70000, flicker: 0.35, glow: 20 });
  // 坞首与坞尾的端梁
  for (const z of [-540, 540]) {
    b.add('dock', box(120, 30, 26, 0, SY + 6, z), tint());
    b.add('frame', box(150, 8, 12, 0, SY + 26, z), tint(0.6, 0.9));
    beacons.push({ pos: V3(0, SY + 44, z), kind: 'red' });
  }

  // ───────────── 龙骨墩与脚手架 ─────────────
  for (let z = -210; z <= 210; z += 60) {
    const top = -50;
    b.add('dock', box(16, SY + 22 - top, 16, 0, (SY + 22 + top) / 2, z), tint());
    b.add('dock', box(64, 7, 20, 0, top - 3.5, z), tint(0.6, 0.95));
    for (const sx of [-1, 1]) {
      b.add('frame', beam(V3(sx * 46, SY + 22, z), V3(sx * 6, -120, z), 4, 4), tint(0.6, 0.9));
      b.add('frame', beam(V3(sx * 46, SY + 22, z), V3(sx * 6, -200, z), 3, 3), tint(0.6, 0.9));
    }
  }
  const TOWER_X = 104;
  const towerTop = 78;
  const towerZ = [-200, -100, 0, 100, 200];
  for (const sx of [-1, 1]) {
    for (const z of towerZ) {
      latticeMast(b, 'frame', V3(sx * TOWER_X, SY + 22, z), towerTop - SY - 22, 20, 24, { color: tint(0.55, 0.9) });
      // 作业平台
      for (let y = SY + 60; y < towerTop; y += 72) {
        if (rng.chance(0.2)) continue;
        b.add('dock', box(28, 1.6, 28, sx * TOWER_X, y, z, rng.gauss() * 0.02, 0, rng.gauss() * 0.02), tint(0.6, 1));
      }
      beacons.push({ pos: V3(sx * TOWER_X, towerTop + 6, z), kind: rng.chance(0.7) ? 'red' : 'dead' });
    }
    // 相邻塔架之间的连廊
    for (let i = 0; i < towerZ.length - 1; i++) {
      for (const y of [-150, -40]) {
        const r = rng.next();
        if (r < 0.35) continue;
        const a = V3(sx * TOWER_X, y, towerZ[i]);
        const c = V3(sx * TOWER_X, y, towerZ[i + 1]);
        if (r < 0.8) trussBeam(b, 'frame', a, c, 7, 6, 5, { color: tint(0.55, 0.85) });
        else {
          // 脱落的一端
          const c2 = c.clone().add(V3(sx * rng.range(10, 30), -rng.range(40, 70), 0));
          trussBeam(b, 'frame', a, c2, 7, 6, 5, { color: tint(0.5, 0.8) });
        }
      }
    }
  }
  // 横跨船体上方的栈桥
  trussBeam(b, 'frame', V3(-TOWER_X, towerTop + 4, 0), V3(TOWER_X, towerTop + 4, 0), 9, 8, 9, { color: tint(0.55, 0.9) });
  trussBeam(b, 'frame', V3(-TOWER_X, towerTop + 4, -200), V3(TOWER_X, towerTop + 4 + 8, -200), 9, 8, 9, { color: tint(0.55, 0.9) });
  {
    const a = V3(-TOWER_X, towerTop + 4, 100);
    const c = V3(TOWER_X - 30, towerTop - 95, 118);
    trussBeam(b, 'frame', a, c, 9, 8, 9, { color: tint(0.5, 0.8) });
  }

  // ───────────── 桥式起重机（横跨笼顶） ─────────────
  const CY = 215;
  const half = Math.sqrt(RING_R * RING_R - CY * CY) - 12;
  const bridge = (z, x0, x1, y1 = CY) => trussBeam(b, 'frame', V3(x0, CY, z), V3(x1, y1, z), 24, 28, Math.max(6, Math.round(Math.abs(x1 - x0) / 28)), { chord: 3.4, web: 2.2, color: tint(0.6, 0.95) });
  bridge(-130, -half, half);
  bridge(60, -half, half);
  bridge(220, -half, 105, 52); // 坍塌的一段
  // 端梁：桥架搭在环架内侧的轨道上
    const ang = Math.asin(CY / RING_R) / D2R;
    for (const z of [-130, 60]) {
      for (const sx of [-1, 1]) {
        b.add('dock', box(26, 34, 44, sx * (half + 4), CY, z), tint());
        b.add('frame', beam(V3(sx * (half + 4), CY, z), polar(sx > 0 ? ang : 180 - ang, RING_R - 12, z), 8, 8), tint(0.6, 0.9));
      }
    }
  // 小车、钢索与吊钩
  const hoist = (x, y, z, drop, load) => {
    b.add('dock', box(26, 10, 26, x, y - 18, z), tint());
    const hookY = y - 18 - drop;
    for (const [dx, dz] of [[-6, -5], [6, -5], [-6, 5], [6, 5]]) {
      b.add('frame', strut(V3(x + dx, y - 22, z + dz), V3(x + dx * 0.35, hookY + 8, z + dz * 0.35), 0.55, 5), tint(0.5, 0.8));
    }
    b.add('dock', box(9, 12, 9, x, hookY + 3, z), tint());
    if (load === 'panel') {
      // 吊着一块船壳板
      const g = new THREE.CylinderGeometry(66, 66, 52, 14, 1, true, 0.2, 1.15);
      g.rotateX(Math.PI / 2);
      g.rotateZ(Math.PI);
      g.translate(x, hookY - 58, z);
      b.add('hull', g, tint(0.75, 1));
      for (const dz of [-18, 18]) b.add('frame', strut(V3(x, hookY - 2, z), V3(x - 6, hookY - 12, z + dz), 0.6, 5), tint(0.5, 0.8));
    } else if (load === 'beam') {
      b.add('frame', beam(V3(x - 40, hookY - 6, z + 8), V3(x + 46, hookY - 12, z - 6), 5, 5), tint(0.5, 0.8));
    }
  };
  hoist(-34, CY, 60, 70, 'panel');
  hoist(70, CY, -130, rng.range(90, 150), 'beam');
  hoist(-90, CY, -130, 40, null);
  lights.push({ pos: V3(0, CY - 40, 60), color: 0xbcd8ff, intensity: 120000, flicker: 0.12 });
  lights.push({ pos: V3(0, CY - 40, -130), color: 0xffb070, intensity: 80000, flicker: 0.6 });

  // ───────────── 塔式起重机 ─────────────
  const towerCrane = (batch, opt = {}) => {
    const H = 700;
    const marks = [];
    latticeMast(batch, 'frame', V3(0, 0, 0), H, 28, 30, { color: tint(0.6, 0.95) });
    batch.add('dock', box(34, 20, 34, 0, H + 10, 0), tint());
    // 驾驶室
    batch.add('dock', box(18, 14, 18, 26, H - 4, 0), tint());
    batch.add('glass', box(19, 5, 19, 26, H - 2, 0), DEAD());
    // 起重臂与平衡臂
    trussBeam(batch, 'frame', V3(0, H + 16, 0), V3(opt.jib ?? 460, H + 16, 0), 16, 20, 16, { color: tint(0.6, 0.95) });
    trussBeam(batch, 'frame', V3(0, H + 16, 0), V3(-150, H + 16, 0), 16, 20, 5, { color: tint(0.6, 0.95) });
    batch.add('dock', box(34, 30, 26, -128, H + 4, 0), tint(0.5, 0.8));
    // 塔帽与拉索
    batch.add('frame', strut(V3(0, H + 20, 0), V3(0, H + 86, 0), 1.6, 6), tint());
    batch.add('frame', strut(V3(0, H + 86, 0), V3(opt.jib ?? 460, H + 24, 0), 0.7, 4), tint(0.5, 0.8));
    batch.add('frame', strut(V3(0, H + 86, 0), V3(-146, H + 24, 0), 0.7, 4), tint(0.5, 0.8));
    // 变幅小车与吊索
    const tx = opt.trolley ?? 300;
    batch.add('dock', box(14, 6, 18, tx, H + 2, 0), tint());
    const drop = opt.drop ?? 200;
    batch.add('frame', strut(V3(tx, H, 0), V3(tx, H - drop, 0), 0.6, 5), tint(0.5, 0.8));
    batch.add('dock', box(7, 10, 7, tx, H - drop - 5, 0), tint());
    marks.push({ pos: V3(0, H + 92, 0), kind: 'red' });
    marks.push({ pos: V3(opt.jib ?? 460, H + 30, 0), kind: 'slow' });
    return marks;
  };
  const placeCrane = (opt, pos, rot, strutTo) => {
    const cb = new Batch();
    const marks = towerCrane(cb, opt);
    const g = cb.build(mats, { uvScale: 1 / 70 });
    g.position.copy(pos);
    g.rotation.set(rot[0], rot[1], rot[2]);
    scene.add(g);
    g.updateMatrixWorld(true);
    for (const m of marks) beacons.push({ pos: m.pos.applyMatrix4(g.matrixWorld), kind: m.kind });
    // 塔身根部与环架之间的支撑臂
    b.add('frame', beam(pos, strutTo, 12, 12), tint(0.55, 0.9));
    b.add('dock', box(46, 14, 46, pos.x, pos.y - 4, pos.z), tint());
  };
  placeCrane({ jib: 470, trolley: 330, drop: 330 }, V3(-400, -250, -110), [0.02, 0.12, -0.035], polar(212, RING_R + 8, -110));
  // 倾倒中的另一座
  placeCrane({ jib: 380, trolley: 150, drop: 120 }, V3(420, -230, -150), [-0.06, Math.PI - 0.3, -0.2], polar(322, RING_R + 8, -150));

  // ───────────── 控制塔 ─────────────
  {
    const base = polar(52, RING_R + 46);
    b.add('dock', box(74, 54, 84, base.x, base.y, 0, 0, 0, 52 * D2R), tint());
    const s0 = V3(base.x + 6, base.y + 10, 0);
    latticeMast(b, 'frame', s0, 160, 34, 27, { color: tint(0.6, 0.95) });
    b.add('dock', box(18, 160, 18, s0.x, s0.y + 80, 0), tint(0.7, 1));
    const ty = s0.y + 172;
    b.add('dock', box(78, 22, 60, s0.x, ty, 0, 0, 0.25, 0), tint());
    b.add('dock', box(46, 9, 44, s0.x, ty + 15, 0, 0, 0.25, 0), tint(0.6, 0.9));
    // 舷窗带：只剩零星几扇还亮着
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      const px = s0.x + Math.cos(a) * 37;
      const pz = Math.sin(a) * 29;
      const lit = rng.chance(0.28);
      b.add(lit ? 'glow' : 'glass', box(1.2, 6, 9, px, ty + 1, pz, 0, -a, 0), lit ? AMBER(rng.range(0.6, 1.2)) : DEAD());
    }
    // 天线与雷达
    b.add('frame', strut(V3(s0.x + 8, ty + 18, 4), V3(s0.x + 8, ty + 96, 4), 0.9, 5), tint());
    b.add('frame', strut(V3(s0.x - 12, ty + 18, -8), V3(s0.x - 12, ty + 62, -8), 0.7, 5), tint());
    b.add('frame', strut(V3(s0.x, ty + 18, 14), V3(s0.x + 20, ty + 44, 30), 0.6, 5), tint());
    const dish = new THREE.SphereGeometry(24, 20, 8, 0, TAU, 0, 0.95);
    dish.rotateX(-2.1);
    dish.translate(s0.x - 34, ty + 22, 22);
    b.add('hull', dish, tint(0.8, 1));
    b.add('frame', strut(V3(s0.x - 34, ty + 6, 10), V3(s0.x - 34, ty + 22, 22), 1.4, 6), tint());
    beacons.push({ pos: V3(s0.x + 8, ty + 100, 4), kind: 'red' });
    lights.push({ pos: V3(s0.x - 20, ty - 6, 30), color: 0xffa860, intensity: 60000, flicker: 0.2 });
    anchors.tower = V3(s0.x, ty, 0);
  }

  // ───────────── 燃料储罐区 ─────────────
  {
    const a0 = 200;
    const p0 = polar(a0, RING_R + 10);
    const p1 = polar(a0, RING_R + 215);
    trussBeam(b, 'frame', p0, p1, 22, 22, 8, { color: tint(0.55, 0.9) });
    const dir = p1.clone().sub(p0).normalize();
    const side = V3(-dir.y, dir.x, 0);
    for (let i = 0; i < 5; i++) {
      const c = p0.clone().addScaledVector(dir, 34 + i * 40);
      const ruptured = i === 3;
      const h = ruptured ? 34 : rng.range(62, 92);
      const r = rng.range(15, 19);
      b.add('dock', cyl(r, r, h, 16, c.x, c.y + h / 2, c.z), tint(0.75, 1.1));
      if (!ruptured) b.add('dock', sph(r, 16, 8, c.x, c.y + h, c.z, 1, 0.45, 1), tint(0.75, 1.1));
      b.add('frame', cyl(r + 1.5, r + 1.5, 3, 16, c.x, c.y + h * 0.33, c.z), tint(0.5, 0.8));
      b.add('frame', cyl(r + 1.5, r + 1.5, 3, 16, c.x, c.y + h * 0.7, c.z), tint(0.5, 0.8));
      b.add('frame', strut(c.clone().add(V3(0, h * 0.8, 0)), polar(a0, RING_R + 8, rng.range(-30, 30)), 1.6, 6), tint(0.5, 0.8));
      if (i % 2 === 0) b.add('frame', sph(rng.range(20, 26), 16, 12, c.x + side.x * 8, c.y - 30, c.z + side.z * 8 + rng.range(-30, 30)), tint(0.7, 1));
    }
    lights.push({ pos: p1.clone().add(V3(0, 40, 0)), color: 0xff3a1a, intensity: 50000, flicker: 0.9 });
    beacons.push({ pos: p1.clone().add(V3(0, 20, 0)), kind: 'red' });
  }

  // ───────────── 太阳能翼 ─────────────
  for (const [deg, broken] of [[350, 0], [14, 0], [158, 1], [186, 0.4]]) {
    const p0 = polar(deg, RING_R + 10);
    const p1 = polar(deg, RING_R + 340);
    trussBeam(b, 'frame', p0, p1, 10, 10, 11, { color: tint(0.55, 0.9) });
    const dir = p1.clone().sub(p0).normalize();
    for (let k = 0; k < 5; k++) {
      for (const sz of [-1, 1]) {
        const r = rng.next();
        if (r < 0.12 + broken * 0.4) continue;
        const c = p0.clone().addScaledVector(dir, 62 + k * 56);
        const bent = r > 0.82 - broken * 0.3;
        const g = box(48, 1.2, 54, 0, 0, 0);
        g.rotateZ(deg * D2R + (bent ? rng.gauss() * 0.6 : 0));
        g.rotateX(bent ? rng.gauss() * 0.5 : 0);
        g.translate(c.x, c.y + (bent ? rng.range(-20, 20) : 0), sz * 33 + (bent ? rng.range(-15, 15) : 0));
        b.add('panel', g, tint(0.8, 1.15));
        if (rng.chance(0.3)) b.add('frame', strut(c.clone().add(V3(0, 0, sz * 3)), c.clone().add(V3(0, 0, sz * 60)), 0.8, 4), tint(0.5, 0.8));
      }
    }
    beacons.push({ pos: p1.clone(), kind: broken > 0.5 ? 'dead' : 'slow' });
  }

  // ───────────── 散热板 ─────────────
  for (let i = 0; i < 6; i++) {
    const deg = 100 + i * 5.5;
    const torn = rng.chance(0.4);
    const len = torn ? rng.range(40, 90) : 150;
    const p0 = polar(deg, RING_R + 12);
    const p1 = polar(deg + (torn ? rng.range(-8, 8) : 0), RING_R + 12 + len);
    b.add('dock', beam(p0, p1, 1.4, 56, V3(0, 0, 1)), new THREE.Color(1.25, 1.2, 1.12));
    b.add('frame', beam(p0, p1, 3, 3, V3(0, 0, 1)), tint(0.5, 0.8));
  }

  // ───────────── 居住舱 ─────────────
  for (const deg of [75, 132, 248, 292, 322, 8]) {
    const c = polar(deg, RING_R + 30, rng.range(-20, 20));
    const r = rng.range(17, 23);
    const len = rng.range(80, 130);
    b.add('dock', cyl(r, r, len, 18, c.x, c.y, c.z, Math.PI / 2, 0, 0), tint(0.8, 1.1));
    for (const s of [-1, 1]) b.add('dock', sph(r, 18, 10, c.x, c.y, c.z + (s * len) / 2, 1, 1, 0.4), tint(0.8, 1.1));
    b.add('frame', cyl(r + 1.2, r + 1.2, 4, 18, c.x, c.y, c.z, Math.PI / 2, 0, 0), tint(0.5, 0.8));
    // 舷窗
    const n = Math.floor(len / 13);
    for (let i = 0; i < n; i++) {
      const z = c.z - len / 2 + 8 + i * 13;
      const a = (deg + 90 + rng.range(-60, 60)) * D2R;
      const lit = rng.chance(0.16);
      b.add(lit ? 'glow' : 'glass', box(1.4, 3.2, 5.5, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, z, 0, 0, a), lit ? AMBER(rng.range(0.5, 1.1)) : DEAD());
    }
    b.add('frame', beam(polar(deg, RING_R + 8), c, 5, 5), tint(0.5, 0.8));
  }

  // ───────────── 护卫舰系泊臂 ─────────────
  {
    const deg = 22;
    const a = polar(deg, RING_R + 8, 150);
    const c = polar(deg, RING_R + 128, 150);
    trussBeam(b, 'frame', a, c, 18, 18, 6, { color: tint(0.55, 0.9) });
    for (const dz of [-42, 42]) {
      const tip = polar(deg + rng.range(-3, 3), RING_R + 172, 150 + dz);
      b.add('dock', beam(c.clone().add(V3(0, 0, dz * 0.4)), tip, 9, 9), tint());
      b.add('dock', box(8, 30, 22, tip.x, tip.y, tip.z, 0, 0, deg * D2R), tint(0.6, 0.9));
    }
    b.add('dock', box(26, 26, 30, c.x, c.y, c.z), tint());
    beacons.push({ pos: c.clone().add(V3(0, 22, 0)), kind: 'red' });
    anchors.frigate = polar(deg, RING_R + 208, 150);
    anchors.frigateDir = polar(deg, 1);
  }

  // ───────────── 垂落与悬拉的电缆 ─────────────
  const cablePts = [];
  for (let i = 0; i < 16; i++) {
    const a = polar(rng.range(0, 360), RING_R - rng.range(0, 30), rng.range(-280, 280));
    const c = rng.chance(0.5)
      ? polar(rng.range(0, 360), RING_R - rng.range(0, 30), rng.range(-280, 280))
      : a.clone().add(V3(rng.range(-20, 20), -rng.range(60, 190), rng.range(-20, 20)));
    cablePts.push([a, c]);
  }
  for (const [a, c] of cablePts) b.add('frame', cable(a, c, a.distanceTo(c) * rng.range(0.06, 0.2), rng.range(0.5, 0.9)), tint(0.35, 0.6));
  for (let i = 0; i < 10; i++) {
    const a = rng.chance(0.5) ? polar(rng.range(200, 340), RING_R - 12, rng.range(-300, 300)) : V3(rng.sign() * TOWER_X, towerTop, rng.pick(towerZ));
    const c = a.clone().add(V3(rng.range(-14, 14), -rng.range(50, 150), rng.range(-14, 14)));
    b.add('frame', cable(a, c, 6, 0.6, 8), tint(0.35, 0.6));
  }

  // ───────────── 坠落的残骸 ─────────────
  trussBeam(b, 'frame', V3(-170, -262, 250), V3(40, -178, 345), 22, 26, 9, { chord: 3.2, web: 2, color: tint(0.5, 0.8) });
  trussBeam(b, 'frame', V3(150, -255, -330), V3(262, -120, -420), 14, 14, 8, { color: tint(0.5, 0.8) });
  for (let i = 0; i < 26; i++) {
    const p = polar(rng.range(190, 350), RING_R - rng.range(-20, 60), rng.range(-330, 330));
    b.add('dock', box(rng.range(8, 34), rng.range(0.8, 2), rng.range(8, 30), p.x, p.y, p.z, rng.range(0, 3), rng.range(0, 3), rng.range(0, 3)), tint(0.5, 0.9));
  }

  const group = b.build(mats, { uvScale: 1 / 70 });
  group.name = 'dock';
  scene.add(group);

  // ───────────── 喷字标识 ─────────────
  const decal = (tex, w, h, pos, deg) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.85, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
    );
    m.rotation.order = 'ZYX';
    m.rotation.set(0, Math.PI / 2, deg * D2R);
    m.position.copy(pos);
    group.add(m);
    return m;
  };
  const d07 = makeDecalTexture('07', { seed: 9, sub: 'ORBITAL DOCKYARD' });
  decal(d07, 60, 30, polar(77, RING_R + 11.4, 0), 77);
  decal(d07, 60, 30, polar(297, RING_R + 11.4, 0), 297);
  {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 60),
      new THREE.MeshStandardMaterial({ map: makeDecalTexture('KEEP CLEAR', { seed: 12, font: 'bold 86px "Bahnschrift","Arial Narrow",sans-serif', sub: 'DOCK 07 · 船坞作业区' }), transparent: true, roughness: 0.85, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
    );
    m.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    m.position.set(0, SY + 21.8, 420);
    group.add(m);
  }

  return { group, beacons, lights, anchors };
}
