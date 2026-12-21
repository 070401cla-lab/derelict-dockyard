// 废弃舰船：放样船体 + 肋骨/纵桁骨架 + 撕裂断口 + 舰桥/引擎/炮塔/舷窗
import * as THREE from 'three';
import { RNG, V3, box, cyl, sph, beam, strut, Batch, lerp, clamp, smoothstep } from './util.js';
import { RING_R } from './dock.js';

const TAU = Math.PI * 2;
const TOP = Math.PI / 2;
const PORT = Math.PI; // x < 0
const STBD = 0; // x > 0
const BOTTOM = Math.PI * 1.5;

const AMBER = (k = 1) => new THREE.Color(5.2 * k, 2.5 * k, 0.8 * k);
const COLD = (k = 1) => new THREE.Color(2.2 * k, 3.4 * k, 4.6 * k);
const DEAD = () => new THREE.Color(0.012, 0.016, 0.022);
const EMBER = (k = 1) => new THREE.Color(1.8 * k, 0.32 * k, 0.05 * k);

function profileAt(profile, t) {
  if (t <= profile[0][0]) return [profile[0][1], profile[0][2]];
  for (let i = 1; i < profile.length; i++) {
    if (t <= profile[i][0]) {
      const a = profile[i - 1];
      const c = profile[i];
      const k = (t - a[0]) / (c[0] - a[0]);
      const s = k * k * (3 - 2 * k);
      return [lerp(a[1], c[1], s), lerp(a[2], c[2], s)];
    }
  }
  const l = profile[profile.length - 1];
  return [l[1], l[2]];
}

const inset = (p, k) => V3(p.x * k, p.y * k, p.z);

const angDist = (a, b) => {
  const d = Math.abs((((a - b) % TAU) + TAU) % TAU);
  return Math.min(d, TAU - d);
};

/** 沿 Z 轴放样出船体网格点 P[i][j]（i 沿船长，j 绕截面一周，j=0 在正上方） */
function hullGrid(spec, rng) {
  const { L, rx, ry, n, m, profile, e = 2.6, flat = 0.72, t0 = 0, t1 = 1 } = spec;
  const P = [];
  for (let i = 0; i <= m; i++) {
    const t = lerp(t0, t1, i / m);
    const [sx, sy] = profileAt(profile, t);
    const row = [];
    for (let j = 0; j < n; j++) {
      const a = (j / n) * TAU + TOP;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / e) * rx * sx;
      let y = Math.sign(s) * Math.pow(Math.abs(s), 2 / e) * ry * sy;
      if (y < 0) y *= flat;
      row.push(V3(x, y, (t - 0.5) * L));
    }
    P.push(row);
  }
  // 断口：参差不齐
  const jag = (row, dir) => {
    for (const p of row) {
      const k = rng.range(0.7, 1.14);
      p.x *= k;
      p.y *= k;
      p.z += dir * rng.range(0, 0.014) * L;
    }
  };
  if (spec.jagStart) jag(P[0], -1);
  if (spec.jagEnd) jag(P[m], 1);
  // 凹陷
  for (const d of spec.dents ?? []) {
    for (let i = 0; i <= m; i++) {
      const t = lerp(t0, t1, i / m);
      for (let j = 0; j < n; j++) {
        const a = (j / n) * TAU + TOP;
        const dd = Math.hypot((t - d.t) / d.rt, angDist(a, d.a) / d.ra);
        if (dd < 1) {
          const k = 1 - d.depth * (1 - dd * dd);
          P[i][j].x *= k;
          P[i][j].y *= k;
        }
      }
    }
  }
  return P;
}

/** 蒙皮：按网格生成三角面，可缺块（破洞 / 未完工），带逐块色差与焦痕 */
function buildPlating(P, spec, rng) {
  const { L, n, m, t0 = 0, t1 = 1, plated, hole = 0.03, uvScale = 1 / 56, tint = [0.9, 0.88, 0.84] } = spec;
  const cols = n + 1;
  const pos = new Float32Array((m + 1) * cols * 3);
  const uv = new Float32Array((m + 1) * cols * 2);
  const mid = P[Math.floor(m / 2)];
  let perim = 0;
  for (let j = 0; j < n; j++) perim += mid[j].distanceTo(mid[(j + 1) % n]);
  for (let i = 0; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      const p = P[i][j % n];
      const k = i * cols + j;
      pos[k * 3] = p.x;
      pos[k * 3 + 1] = p.y;
      pos[k * 3 + 2] = p.z;
      uv[k * 2] = p.z * uvScale;
      uv[k * 2 + 1] = (j / n) * perim * uvScale;
    }
  }
  const cellTone = new Float32Array(m * n);
  const cellSoot = new Float32Array(m * n);
  const idx = [];
  for (let i = 0; i < m; i++) {
    const t = lerp(t0, t1, (i + 0.5) / m);
    for (let j = 0; j < n; j++) {
      const a = ((j + 0.5) / n) * TAU + TOP;
      let present;
      if (t >= plated[0] && t <= plated[1]) {
        present = !rng.chance(hole);
        if (present && t > plated[1] - 0.035) present = rng.chance(0.5);
        if (present && t < plated[0] + 0.035) present = rng.chance(0.5);
      } else if (spec.skeletonPlates) {
        present = rng.chance(t < plated[1] + 0.22 ? 0.16 : 0.035);
      } else {
        present = false;
      }
      const dmg = spec.damage ? spec.damage(t, a) : 0;
      if (present && dmg > 0.5 && rng.chance((dmg - 0.5) * 2.2)) present = false;
      const c = i * n + j;
      cellTone[c] = rng.chance(0.06) ? 1.28 : rng.range(0.78, 1.08);
      cellSoot[c] = clamp(dmg * 1.15 + (spec.soot ?? 0) * rng.range(0.2, 1));
      if (!present) continue;
      const v00 = i * cols + j;
      const v01 = v00 + 1;
      const v10 = (i + 1) * cols + j;
      const v11 = v10 + 1;
      idx.push(v00, v01, v10, v10, v01, v11);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 接缝处法线取平均
  const nor = geo.attributes.normal;
  for (let i = 0; i <= m; i++) {
    const a = i * cols;
    const b = i * cols + n;
    const x = nor.getX(a) + nor.getX(b);
    const y = nor.getY(a) + nor.getY(b);
    const z = nor.getZ(a) + nor.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nor.setXYZ(a, x / l, y / l, z / l);
    nor.setXYZ(b, x / l, y / l, z / l);
  }
  const g2 = geo.toNonIndexed();
  geo.dispose();
  const count = g2.attributes.position.count;
  const col = new Float32Array(count * 3);
  const soot = [0.05, 0.042, 0.038];
  for (let k = 0; k < count; k += 3) {
    // 一个网格单元的两只三角形取同一个单元的色调（最小顶点号即单元左上角；接缝列归到前一列）
    const v = Math.min(idx[k], idx[k + 1], idx[k + 2]);
    const c = Math.floor(v / cols) * n + Math.min(v % cols, n - 1);
    const tone = cellTone[c];
    const s = cellSoot[c];
    for (let q = 0; q < 3; q++) {
      const o = (k + q) * 3;
      col[o] = lerp(tint[0] * tone, soot[0], s);
      col[o + 1] = lerp(tint[1] * tone, soot[1], s);
      col[o + 2] = lerp(tint[2] * tone, soot[2], s);
    }
  }
  g2.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g2.computeBoundingSphere();
  return g2;
}

const _q = new THREE.Quaternion();
const _up = V3(0, 1, 0);
const _m = new THREE.Matrix4();

/** 在船体表面 (t, a) 处放置部件的工具集 */
function makeKit(P, spec, rng, b) {
  const { m, n, L, rx, ry } = spec;
  const t0 = spec.t0 ?? 0;
  const t1 = spec.t1 ?? 1;
  const tintC = () => {
    const k = rng.range(0.72, 1.05);
    return new THREE.Color(spec.tint[0] * k, spec.tint[1] * k, spec.tint[2] * k);
  };

  const surf = (t, a) => {
    const fi = clamp((t - t0) / (t1 - t0)) * m;
    const i = Math.min(m - 1, Math.floor(fi));
    const ft = fi - i;
    const an = ((((a - TOP) % TAU) + TAU) % TAU) / TAU * n;
    const j = Math.floor(an) % n;
    const fj = an - Math.floor(an);
    const j1 = (j + 1) % n;
    const p00 = P[i][j];
    const p01 = P[i][j1];
    const p10 = P[i + 1][j];
    const p11 = P[i + 1][j1];
    const p = p00.clone().lerp(p01, fj).lerp(p10.clone().lerp(p11, fj), ft);
    const dA = p01.clone().sub(p00).lerp(p11.clone().sub(p10), ft);
    const dT = p10.clone().sub(p00).lerp(p11.clone().sub(p01), fj);
    const N = dA.cross(dT).normalize();
    const T = dT.normalize();
    const B = N.clone().cross(T).normalize();
    return { p, N, T, B };
  };

  /** 贴附在船壳上的盒子：w 沿船长，h 沿周向，d 沿法线向外 */
  const sbox = (key, t, a, w, h, d, color, sink = 0.15) => {
    const s = surf(t, a);
    const g = new THREE.BoxGeometry(w, h, d);
    _m.makeBasis(s.T, s.B, s.N);
    _m.setPosition(s.p.clone().addScaledVector(s.N, d * (0.5 - sink)));
    g.applyMatrix4(_m);
    b.add(key, g, color);
    return s;
  };

  const oriented = (g, pos, N) => {
    _q.setFromUnitVectors(_up, N);
    _m.compose(pos, _q, V3(1, 1, 1));
    return g.applyMatrix4(_m);
  };

  return {
    surf,
    sbox,
    tintC,

    /** 引擎簇 */
    engines(count, { r, len = 0.09, missing = [], ember = -1 } = {}) {
      const zs = (t0 - 0.5) * L;
      const [sx] = profileAt(spec.profile, t0);
      const er = r ?? rx * sx * 0.3;
      const el = len * L;
      for (let k = 0; k < count; k++) {
        if (missing.includes(k)) continue;
        const x = count > 1 ? lerp(-0.6, 0.6, k / (count - 1)) * rx * sx : 0;
        b.add('hull', cyl(er, er * 0.94, el, 14, x, 0, zs - el / 2 + 0.012 * L, Math.PI / 2, 0, 0), tintC());
        const noz = new THREE.CylinderGeometry(er * 0.8, er * 1.14, el * 0.5, 16, 1, true);
        noz.rotateX(Math.PI / 2);
        noz.translate(x, 0, zs - el * 1.22);
        b.add('hull', noz, tintC(0.6));
        for (const f of [0.25, 0.7]) {
          b.add('ribs', cyl(er * 1.07, er * 1.07, Math.max(0.8, er * 0.12), 14, x, 0, zs - el * f, Math.PI / 2, 0, 0), tintC(0.5));
        }
        const disc = new THREE.CircleGeometry(er * 0.78, 16);
        disc.rotateY(Math.PI);
        disc.translate(x, 0, zs - el * 1.0);
        b.add('glow', disc, k === ember ? EMBER(rng.range(0.7, 1.2)) : DEAD());
      }
    },

    /** 舰桥塔 */
    bridge(t, s = 1, lit = 0.12) {
      sbox('hull', t, TOP, 0.085 * L * s, rx * 0.85 * s, ry * 0.75 * s, tintC());
      sbox('hull', t, TOP, 0.05 * L * s, rx * 0.5 * s, ry * 0.9 * s, tintC(0.8), -0.7);
      const top = sbox('hull', t + 0.004, TOP, 0.06 * L * s, rx * 1.15 * s, ry * 0.4 * s, tintC(), -1.95);
      // 舰桥前脸的一排舷窗
      const c = top.p.clone().addScaledVector(top.N, ry * 0.4 * s * 2.45).addScaledVector(top.T, 0.031 * L * s);
      const nW = Math.max(3, Math.round(rx * s * 0.14));
      for (let k = 0; k < nW; k++) {
        const g = new THREE.BoxGeometry(1.0, (rx * 1.05 * s) / nW, ry * 0.2 * s);
        _m.makeBasis(top.T, top.B, top.N);
        _m.setPosition(c.clone().addScaledVector(top.B, (k - (nW - 1) / 2) * ((rx * 1.05 * s) / nW)));
        g.applyMatrix4(_m);
        const on = rng.chance(lit);
        b.add(on ? 'glow' : 'glass', g, on ? AMBER(rng.range(0.5, 1.1)) : DEAD());
      }
      // 桅杆
      b.add('ribs', strut(c.clone().addScaledVector(top.N, ry * 0.3 * s), c.clone().addScaledVector(top.N, ry * 1.6 * s), Math.max(0.35, rx * 0.02), 5), tintC(0.5));
      b.add('ribs', strut(c.clone().addScaledVector(top.N, ry * 0.2 * s).addScaledVector(top.B, rx * 0.4 * s), c.clone().addScaledVector(top.N, ry * 0.9 * s).addScaledVector(top.B, rx * 0.4 * s), Math.max(0.3, rx * 0.015), 5), tintC(0.5));
    },

    /** 炮塔 */
    turret(t, a, s = 1) {
      const sf = surf(t, a);
      const r = Math.max(1.6, rx * 0.09) * s;
      b.add('hull', oriented(new THREE.CylinderGeometry(r * 0.8, r, r * 0.8, 10), sf.p.clone().addScaledVector(sf.N, r * 0.35), sf.N), tintC());
      const base = sf.p.clone().addScaledVector(sf.N, r * 0.6);
      for (const o of [-0.35, 0.35]) {
        b.add('ribs', strut(base.clone().addScaledVector(sf.B, r * o), base.clone().addScaledVector(sf.B, r * o).addScaledVector(sf.T, r * 3.4), r * 0.13, 5), tintC(0.45));
      }
    },

    /** 一排舷窗（多数已熄灭） */
    windows(ta, tb, a, litProb = 0.15, step = Math.max(2.4, L * 0.013)) {
      for (let z = ta * L; z <= tb * L; z += step) {
        const t = z / L + 0.5;
        if (t < t0 + 0.02 || t > t1 - 0.02) continue;
        if (rng.chance(0.12)) continue;
        const on = rng.chance(litProb);
        sbox(on ? 'glow' : 'glass', t, a + rng.gauss() * 0.02, step * 0.42, step * 0.3, 0.5, on ? (rng.chance(0.8) ? AMBER(rng.range(0.4, 1.1)) : COLD(rng.range(0.3, 0.7))) : DEAD(), 0.3);
      }
    },

    /** 掠翼 */
    wings(t, span, chord, sweep = 0.35, droop = -0.08) {
      const z = (t - 0.5) * L;
      for (const sx of [-1, 1]) {
        const g = new THREE.BoxGeometry(span, Math.max(0.8, ry * 0.12), chord);
        g.translate(sx * span * 0.5, 0, 0);
        g.rotateY(-sx * sweep);
        g.rotateZ(sx * droop);
        g.translate(sx * rx * 0.7, -ry * 0.12, z - chord * 0.2);
        b.add('hull', g, tintC(0.85));
      }
    },

    /** 背鳍 / 腹鳍 */
    fin(t, height, chord, dir = 1) {
      const z = (t - 0.5) * L;
      const s = new THREE.Shape();
      s.moveTo(-chord * 0.5, 0);
      s.lineTo(chord * 0.5, 0);
      s.lineTo(chord * 0.1, height * dir);
      s.lineTo(-chord * 0.22, height * dir);
      s.closePath();
      const th = Math.max(0.6, rx * 0.06);
      const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false });
      g.translate(0, 0, -th / 2);
      g.rotateY(-Math.PI / 2);
      g.translate(0, dir * ry * 0.85, z);
      b.add('hull', g, tintC(0.85));
    },

    /** 外挂球形储罐 */
    pods(ta, tb, count, r) {
      for (let k = 0; k < count; k++) {
        const t = lerp(ta, tb, count > 1 ? k / (count - 1) : 0.5);
        const z = (t - 0.5) * L;
        for (const sx of [-1, 1]) {
          if (rng.chance(0.18)) continue;
          b.add('hull', sph(r, 16, 12, sx * rx * 0.86, rng.range(-0.1, 0.1) * ry, z), tintC());
          b.add('ribs', cyl(r * 1.03, r * 1.03, r * 0.16, 16, sx * rx * 0.86, 0, z, Math.PI / 2, 0, 0), tintC(0.5));
        }
      }
    },

    /** 集装箱 / 货柜 */
    cargo(ta, tb, rows, cols) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rng.chance(0.25)) continue;
          const t = lerp(ta, tb, (r + 0.5) / rows);
          const x = lerp(-0.6, 0.6, cols > 1 ? c / (cols - 1) : 0.5) * rx;
          const h = ry * rng.range(0.35, 0.7);
          const z = (t - 0.5) * L;
          const g = box(rx * 0.3, h, (tb - ta) * L / rows * 0.82, x, ry * 0.9 + h / 2, z, rng.gauss() * 0.04, 0, rng.gauss() * 0.04);
          const k = rng.range(0.45, 1);
          const hue = rng.pick([[0.75, 0.4, 0.25], [0.4, 0.5, 0.55], [0.8, 0.72, 0.5], [0.45, 0.5, 0.38]]);
          b.add('hull', g, new THREE.Color(hue[0] * k, hue[1] * k, hue[2] * k));
        }
      }
    },

    /** 表面杂项设备 */
    greebles(count, ta, tb, scale = 1) {
      for (let k = 0; k < count; k++) {
        const t = rng.range(ta, tb);
        const a = rng.range(0, TAU);
        const w = rng.range(1.5, 7) * scale;
        const h = rng.range(1.5, 6) * scale;
        const d = rng.range(0.6, 3) * scale;
        sbox('hull', t, a, w, h, d, tintC(0.6), 0.2);
      }
    },

    /** 顶部天线 */
    antenna(t, a = TOP, h = 12) {
      const s = surf(t, a);
      b.add('ribs', strut(s.p, s.p.clone().addScaledVector(s.N, h), Math.max(0.25, rx * 0.012), 5), tintC(0.5));
      b.add('ribs', strut(s.p.clone().addScaledVector(s.N, h * 0.7).addScaledVector(s.B, -h * 0.2), s.p.clone().addScaledVector(s.N, h * 0.7).addScaledVector(s.B, h * 0.2), Math.max(0.2, rx * 0.008), 4), tintC(0.5));
    },
  };
}

/** 建造一艘船：蒙皮网格 + 骨架 + 部件，返回 Group */
export function buildShip(spec, seed, mats) {
  const rng = new RNG(seed);
  const full = { t0: 0, t1: 1, ...spec };
  const P = hullGrid(full, rng);
  const b = new Batch();
  const group = new THREE.Group();
  group.name = full.name ?? 'ship';

  const plate = buildPlating(P, full, rng);
  const pm = new THREE.Mesh(plate, mats.hull);
  pm.castShadow = true;
  pm.receiveShadow = true;
  group.add(pm);

  const { m, n, L } = full;
  const t0 = full.t0;
  const t1 = full.t1;
  const K = 0.965;
  const tr = Math.max(0.45, L * 0.0042);
  const ribC = () => new THREE.Color(0.42 * rng.range(0.7, 1.1), 0.38 * rng.range(0.7, 1.1), 0.34 * rng.range(0.7, 1.1));
  const needSkel = (t) => {
    if (full.skeleton === 'all') return true;
    if (full.skeleton === 'ends') return t > t1 - 0.2 || t < t0 + 0.2;
    return false;
  };
  if (full.skeleton) {
    for (let i = 0; i <= m; i++) {
      const t = lerp(t0, t1, i / m);
      if (!needSkel(t)) continue;
      for (let j = 0; j < n; j++) {
        b.add('ribs', beam(inset(P[i][j], K), inset(P[i][(j + 1) % n], K), tr, tr * 1.7), ribC());
      }
      if (i < m && needSkel(lerp(t0, t1, (i + 1) / m))) {
        for (let j = 0; j < n; j++) {
          b.add('ribs', beam(inset(P[i][j], K), inset(P[i + 1][j], K), tr * 0.7, tr * 0.7), ribC());
        }
      }
      // 隔舱壁
      if (full.bulkheads && i % full.bulkheads === 0) {
        const c = V3();
        for (let j = 0; j < n; j++) c.add(P[i][j]);
        c.multiplyScalar(1 / n);
        const pts = [];
        for (let j = 0; j < n; j++) {
          const a = inset(P[i][j], 0.955);
          const d = inset(P[i][(j + 1) % n], 0.955);
          pts.push(c.x, c.y, c.z, a.x, a.y, a.z, d.x, d.y, d.z);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
        g.computeVertexNormals();
        b.add('ribs', g, ribC());
      }
    }
    // 断口处戳出的纵桁
    const poke = (ring, dir) => {
      for (let j = 0; j < n; j++) {
        if (!rng.chance(0.5)) continue;
        const a = inset(ring[j], K);
        b.add('ribs', strut(a, a.clone().add(V3(rng.range(-2, 2), rng.range(-2, 2), dir * rng.range(0.01, 0.06) * L)), tr * 0.5, 4), ribC());
      }
    };
    if (full.jagEnd) poke(P[m], 1);
    if (full.jagStart) poke(P[0], -1);
  }

  const kit = makeKit(P, full, rng, b);
  if (full.build) full.build(kit, rng);

  const parts = b.build(mats, { uvScale: 1 / 56, skipUV: ["glow"] });
  group.add(parts);
  group.userData.spec = full;
  return group;
}

// ───────────────────────── 舰队 ─────────────────────────

const gash = (gt, ga, rt, ra) => (t, a) => 1 - smoothstep(0.35, 1.15, Math.hypot((t - gt) / rt, angDist(a, ga) / ra));

export function createShips(scene, mats, anchors) {
  const fleet = [];
  // 残骸旁的作业灯：有人曾在这里试图抢救
  const wreckLights = [
    { pos: V3(648, 26, 430), color: 0xffa050, intensity: 90000, flicker: 0.45, glow: 18 },
    { pos: V3(585, -170, 255), color: 0x9cc4ff, intensity: 60000, flicker: 0.2, glow: 16 },
  ];

  const place = (g, pos, rot) => {
    g.position.copy(pos);
    g.rotation.set(rot[0], rot[1], rot[2]);
    scene.add(g);
    return g;
  };

  // ① 主力舰：半成品，船首只有骨架
  {
    const g = buildShip(
      {
        name: 'capital',
        L: 520, rx: 64, ry: 42, n: 28, m: 64, e: 3.2, flat: 0.7,
        profile: [[0, 0.82, 0.9], [0.06, 1, 1], [0.55, 1, 1], [0.78, 0.72, 0.8], [0.93, 0.36, 0.5], [1, 0.08, 0.16]],
        plated: [0, 0.56], hole: 0.012, skeletonPlates: true, skeleton: 'all', bulkheads: 4,
        tint: [0.86, 0.84, 0.8],
        build(k, rng) {
          k.engines(6, { r: 15, len: 0.07, ember: 2 });
          k.bridge(0.36, 1, 0.2);
          for (const [t, a] of [[0.2, TOP], [0.48, TOP], [0.24, PORT + 0.5], [0.24, STBD - 0.5]]) k.turret(t, a, 1.5);
          k.windows(0.08, 0.52, PORT - 0.35, 0.1);
          k.windows(0.08, 0.52, STBD + 0.35, 0.1);
          k.greebles(120, 0.03, 0.54, 1.5);
          k.fin(0.1, 46, 70, 1);
          k.antenna(0.3, TOP, 30);
        },
      },
      101,
      mats
    );
    place(g, V3(0, -20, 0), [0, 0, 0]);
    fleet.push({ group: g, name: '主力舰「长夜」· 尚未完工' });
  }

  // ② 护卫舰：系泊在右舷支臂上，倾斜，舷侧有一道裂口
  {
    const g = buildShip(
      {
        name: 'frigate',
        L: 190, rx: 22, ry: 15, n: 18, m: 32, e: 2.6,
        profile: [[0, 0.85, 0.9], [0.1, 1, 1], [0.6, 1, 1], [0.85, 0.6, 0.7], [1, 0.15, 0.25]],
        plated: [0, 1], hole: 0.03, skeleton: 'ends',
        tint: [0.78, 0.77, 0.76],
        damage: gash(0.46, PORT + 0.7, 0.11, 0.8),
        dents: [{ t: 0.3, a: STBD + 0.9, rt: 0.08, ra: 0.7, depth: 0.22 }],
        build(k) {
          k.engines(3, { missing: [0] });
          k.bridge(0.72, 1, 0.25);
          k.turret(0.86, TOP, 1);
          k.turret(0.5, TOP, 1);
          k.wings(0.2, 34, 52, 0.4, -0.12);
          k.fin(0.16, 22, 34, 1);
          k.windows(0.1, 0.9, PORT - 0.3, 0.14);
          k.windows(0.1, 0.9, STBD + 0.3, 0.14);
          k.greebles(46, 0.05, 0.95, 0.8);
          k.antenna(0.66, TOP, 16);
        },
      },
      202,
      mats
    );
    place(g, anchors.frigate, [0.05, 0.03, 0.2]);
    fleet.push({ group: g, name: '护卫舰「余烬」· 失去动力' });
  }

  // ③ 燃料运输船：断成两截，缓慢翻滚
  {
    const common = {
      L: 270, rx: 26, ry: 26, n: 20, m: 34, e: 2.2, flat: 1,
      profile: [[0, 0.8, 0.8], [0.08, 1, 1], [0.92, 1, 1], [1, 0.5, 0.5]],
      hole: 0.03, skeleton: 'ends', tint: [0.8, 0.74, 0.66],
    };
    const stern = buildShip(
      {
        ...common, name: 'tanker-stern', t0: 0, t1: 0.52, plated: [0, 0.52], jagEnd: true, soot: 0.5,
        build(k) {
          k.engines(4, { r: 9 });
          k.pods(0.16, 0.44, 3, 13);
          k.bridge(0.08, 0.9, 0.1);
          k.greebles(30, 0.05, 0.5, 0.8);
        },
      },
      303,
      mats
    );
    const bow = buildShip(
      {
        ...common, name: 'tanker-bow', t0: 0.52, t1: 1, plated: [0.52, 1], jagStart: true, soot: 0.5,
        damage: gash(0.7, TOP, 0.08, 0.9),
        build(k) {
          k.pods(0.6, 0.72, 2, 13);
          k.cargo(0.76, 0.94, 2, 3);
          k.greebles(24, 0.55, 0.95, 0.8);
          k.antenna(0.96, TOP, 20);
        },
      },
      304,
      mats
    );
    // 船体轴线大致垂直于恒星方位：从正面看是侧影，逆光
    place(stern, V3(561, -60, 448), [0.1, 2.016, -0.2]);
    place(bow, V3(735, -15, 352), [-0.25, 2.3, 0.35]);
    fleet.push({ group: stern, name: '运输船「远岸」· 断为两截', spin: V3(0.004, 0.002, 0.003), drift: V3(0.05, 0.01, 0.02) });
    fleet.push({ group: bow, name: '运输船「远岸」· 断为两截', spin: V3(-0.006, 0.004, 0.002), drift: V3(0.07, 0.03, 0.06) });
  }

  // ④ 炮艇：被吊在桥式起重机下，船首朝下
  {
    const g = buildShip(
      {
        name: 'corvette',
        L: 96, rx: 12, ry: 8, n: 14, m: 22, e: 2.4,
        profile: [[0, 0.9, 0.9], [0.15, 1, 1], [0.65, 1, 1], [1, 0.2, 0.3]],
        plated: [0, 1], hole: 0.05, skeleton: 'ends', tint: [0.72, 0.72, 0.7],
        build(k) {
          k.engines(2, { r: 4.5, ember: 0 });
          k.bridge(0.62, 1, 0.2);
          k.turret(0.84, TOP, 0.9);
          k.wings(0.22, 20, 26, 0.45, -0.2);
          k.fin(0.2, 12, 18, 1);
          k.greebles(16, 0.05, 0.95, 0.5);
        },
      },
      404,
      mats
    );
    place(g, V3(-92, 112, -130), [0.85, 0, 0.16]);
    fleet.push({ group: g, name: '炮艇「断弦」· 悬吊待修' });
    // 吊索
    const hook = V3(-90, 157, -130);
    g.updateMatrixWorld(true);
    const cb = new Batch();
    for (const dz of [-6, 6]) cb.add('ribs', strut(hook, g.localToWorld(V3(0, 4, -30 + dz)), 0.5, 5));
    scene.add(cb.build(mats, { uvScale: 1 / 56 }));
  }

  // ⑤ 巡洋舰残骸：远景剪影，舰首一半飘离
  {
    const common = {
      L: 380, rx: 34, ry: 22, n: 18, m: 36, e: 2.8,
      profile: [[0, 0.85, 0.9], [0.1, 1, 1], [0.62, 1, 1], [0.86, 0.6, 0.7], [1, 0.12, 0.2]],
      hole: 0.05, skeleton: 'ends', tint: [0.66, 0.64, 0.62], soot: 0.6,
    };
    const stern = buildShip({ ...common, name: 'cruiser-stern', t0: 0, t1: 0.42, plated: [0, 0.42], jagEnd: true, build(k) { k.engines(5, { r: 9 }); k.bridge(0.3, 1, 0); k.windows(0.1, 0.4, PORT - 0.3, 0.04); } }, 505, mats);
    const bow = buildShip({ ...common, name: 'cruiser-bow', t0: 0.42, t1: 1, plated: [0.42, 1], jagStart: true, build(k) { k.turret(0.6, TOP, 1.3); k.turret(0.8, TOP, 1.3); k.greebles(30, 0.45, 0.95, 1); } }, 506, mats);
    // 摆在全景镜头的右下方：正好落在行星大气辉光带前，成为一道剪影
    place(stern, V3(480, -260, 300), [0.1, -0.5, 0.18]);
    place(bow, V3(690, -225, 190), [-0.35, -0.2, -0.5]);
    fleet.push({ group: stern, name: '巡洋舰「守夜人」· 残骸', spin: V3(0.001, 0.0015, 0.0008), drift: V3(-0.03, 0.01, 0.02) });
    fleet.push({ group: bow, name: '巡洋舰「守夜人」· 残骸', spin: V3(0.002, -0.002, 0.001), drift: V3(-0.05, 0.02, 0.04) });
  }

  // ⑥ 穿梭机残骸：散落各处
  {
    const mk = (seed) =>
      buildShip(
        {
          name: 'shuttle', L: 34, rx: 6.5, ry: 4.6, n: 12, m: 12, e: 2.4,
          profile: [[0, 0.9, 0.9], [0.2, 1, 1], [0.7, 1, 1], [1, 0.3, 0.4]],
          plated: [0, 1], hole: 0.1, skeleton: 'ends', tint: [0.82, 0.8, 0.76],
          build(k) {
            k.engines(2, { r: 2.4, len: 0.14 });
            k.wings(0.25, 12, 12, 0.5, -0.1);
            k.fin(0.2, 7, 9, 1);
            k.greebles(5, 0.1, 0.9, 0.3);
          },
        },
        seed,
        mats
      );
    const spots = [
      [V3(18, -RING_R + 26, 395), [0.1, 1.2, 0.3], V3(0, 0, 0)],
      [V3(300, 360, 70), [0.5, 2.2, 0.7], V3(0.002, 0.004, 0.003)],
      [V3(520, 96, 24), [1.1, 0.4, -0.6], V3(0.003, 0.001, 0.002)],
      [V3(-352, -40, 110), [-0.4, -1.0, 0.9], V3(-0.002, 0.003, 0.001)],
    ];
    spots.forEach(([pos, rot, spin], i) => {
      const g = place(mk(600 + i), pos, rot);
      fleet.push({ group: g, name: '穿梭机残骸', spin, drift: spin.clone().multiplyScalar(6) });
    });
  }

  // ⑦ 远处的舰影：只是雾里的轮廓
  {
    const far = [
      [V3(-2300, 520, -3300), 520, [0.1, 0.6, 0.2]],
      [V3(1900, -260, -4300), 420, [-0.2, -0.9, 0.1]],
      [V3(500, 1000, -5400), 640, [0.3, 0.2, -0.3]],
    ];
    far.forEach(([pos, L, rot], i) => {
      const g = buildShip(
        {
          name: 'ghost', L, rx: L * 0.11, ry: L * 0.07, n: 12, m: 14, e: 2.8,
          profile: [[0, 0.85, 0.9], [0.1, 1, 1], [0.6, 1, 1], [1, 0.15, 0.25]],
          plated: [0, 1], hole: 0.04, tint: [0.5, 0.5, 0.5],
          build(k) {
            k.engines(4, { r: L * 0.028 });
            k.bridge(0.7, 1, 0);
          },
        },
        700 + i,
        mats
      );
      place(g, pos, rot);
    });
  }

  return { fleet, wreckLights };
}
