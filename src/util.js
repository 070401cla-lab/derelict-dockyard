// 通用工具：确定性随机数、噪声、几何体批处理与合并
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** 确定性随机数（mulberry32），保证每次打开都是同一座船坞 */
export class RNG {
  constructor(seed = 1) {
    this.s = seed >>> 0;
  }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  /** 近似正态，范围约 [-1, 1] */
  gauss() {
    return (this.next() + this.next() + this.next() + this.next() - 2) / 2;
  }
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ───────────────────────── 噪声 ─────────────────────────

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hash3i(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const mod = (a, n) => ((a % n) + n) % n;

/** 周期为 period 的二维值噪声，输出 [0,1]，可无缝平铺 */
export function vnoise2(x, y, period, seed = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const xa = mod(x0, period);
  const xb = mod(x0 + 1, period);
  const ya = mod(y0, period);
  const yb = mod(y0 + 1, period);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function fbm2(x, y, period, octaves = 4, seed = 0) {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise2(x * f, y * f, period * f, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** 三维值噪声，输出 [0,1] */
export function vnoise3(x, y, z) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const h = (a, b, c) => hash3i(x0 + a, y0 + b, z0 + c);
  const x00 = lerp(h(0, 0, 0), h(1, 0, 0), sx);
  const x10 = lerp(h(0, 1, 0), h(1, 1, 0), sx);
  const x01 = lerp(h(0, 0, 1), h(1, 0, 1), sx);
  const x11 = lerp(h(0, 1, 1), h(1, 1, 1), sx);
  return lerp(lerp(x00, x10, sy), lerp(x01, x11, sy), sz);
}

export function fbm3(x, y, z, octaves = 4) {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise3(x * f + i * 19.3, y * f - i * 7.1, z * f + i * 3.7);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

// ───────────────────────── 几何体 ─────────────────────────

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const WHITE = new THREE.Color(1, 1, 1);

export function xform(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return geo.applyMatrix4(_m.compose(_p, _q, _s));
}

export const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
  xform(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);

export const cyl = (rt, rb, h, seg = 12, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, open = false) =>
  xform(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), x, y, z, rx, ry, rz);

export const sph = (r, ws = 16, hs = 12, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) =>
  xform(new THREE.SphereGeometry(r, ws, hs), x, y, z, 0, 0, 0, sx, sy, sz);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _up = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** 计算 a→b 的正交标架：z 轴指向 b */
export function frameOf(a, b, upHint = V3(0, 1, 0)) {
  const z = new THREE.Vector3().subVectors(b, a).normalize();
  if (Math.abs(z.dot(upHint)) > 0.98) upHint = V3(1, 0, 0);
  const x = new THREE.Vector3().crossVectors(upHint, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  return { x, y, z };
}

/** 两点之间的矩形截面梁 */
export function beam(a, b, w = 1, h = 1, upHint) {
  const len = a.distanceTo(b);
  const f = frameOf(a, b, upHint);
  const g = new THREE.BoxGeometry(w, h, len);
  _mid.addVectors(a, b).multiplyScalar(0.5);
  _basis.makeBasis(f.x, f.y, f.z);
  _basis.setPosition(_mid);
  return g.applyMatrix4(_basis);
}

/** 两点之间的圆管 */
export function strut(a, b, r = 0.5, seg = 6) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
  _d.subVectors(b, a).normalize();
  _q.setFromUnitVectors(_up.set(0, 1, 0), _d);
  _mid.addVectors(a, b).multiplyScalar(0.5);
  _m.compose(_mid, _q, _s.set(1, 1, 1));
  return g.applyMatrix4(_m);
}

/** 悬链线电缆 */
export function cable(a, b, sag = 10, r = 0.5, segs = 14) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, r, 4, false);
}

/** 统一属性：非索引，只保留 position / normal / uv / color */
export function prep(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      g.deleteAttribute(name);
    }
  }
  const n = g.attributes.position.count;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!g.attributes.color) {
    const c = color ? (color.isColor ? color : new THREE.Color(color)) : WHITE;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

/** 按面法线主轴做盒式投影 UV，让大尺度构件上的纹理密度一致 */
export function boxUV(geo, scale = 1 / 40) {
  const pos = geo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const a = _a;
  const b = _b;
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const t = new THREE.Vector3();
  const P = [a, b, c];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(t.subVectors(c, a));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = P[k];
      let u;
      let v;
      if (ax >= ay && ax >= az) {
        u = p.z;
        v = p.y;
      } else if (ay >= az) {
        u = p.x;
        v = p.z;
      } else {
        u = p.x;
        v = p.y;
      }
      uv[(i + k) * 2] = u * scale;
      uv[(i + k) * 2 + 1] = v * scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** 按材质键收集几何体，最后每种材质合并为一个网格 */
export class Batch {
  constructor() {
    this.parts = new Map();
  }
  add(key, geo, color, matrix) {
    const g = prep(geo, color);
    if (matrix) g.applyMatrix4(matrix);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return this;
  }
  /** 用回调批量添加 */
  build(materials, { uvScale = 1 / 40, skipUV = [], shadows = true } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.parts) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!skipUV.includes(key)) boxUV(merged, uvScale);
      merged.computeBoundingSphere();
      const mat = materials[key];
      if (!mat) throw new Error(`Batch: 缺少材质 "${key}"`);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.name = key;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}
