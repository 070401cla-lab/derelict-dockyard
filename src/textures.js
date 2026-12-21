// 程序化纹理：锈蚀金属板、太阳能板、尘雾、辉光、标识喷字
import * as THREE from 'three';
import { RNG, fbm2, clamp, lerp, smoothstep } from './util.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(c, { srgb = false, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

const rgb = (c, k = 1) =>
  `rgb(${Math.round(clamp(c[0] * k) * 255)},${Math.round(clamp(c[1] * k) * 255)},${Math.round(clamp(c[2] * k) * 255)})`;

/**
 * 生成一套可平铺的金属板纹理：颜色 / 凹凸 / 粗糙度+金属度
 * 面板划分、铆钉、锈斑、流挂锈痕、污渍全部程序化生成。
 */
export function makeMetalSet({
  size = 1024,
  seed = 1,
  cells = 6,
  base = [0.5, 0.52, 0.55],
  rust = 0.5,
  rustColor = [0.46, 0.22, 0.1],
  streak = 0.6,
  grime = 0.5,
  aniso = 8,
} = {}) {
  const rng = new RNG(seed);
  const S = size;
  const cCol = canvas(S, S);
  const cH = canvas(S, S);
  const cO = canvas(S, S);
  const ctx = cCol.getContext('2d');
  const hctx = cH.getContext('2d');
  const octx = cO.getContext('2d');

  // 1. 面板划分
  const rects = [];
  const cell = S / cells;
  const split = (x, y, w, h, depth) => {
    const canX = w > cell * 0.55;
    const canY = h > cell * 0.55;
    if (depth > 0 && (canX || canY) && rng.chance(0.62)) {
      if (canX && (!canY || rng.chance(0.5))) {
        const k = rng.range(0.3, 0.7) * w;
        split(x, y, k, h, depth - 1);
        split(x + k, y, w - k, h, depth - 1);
      } else {
        const k = rng.range(0.3, 0.7) * h;
        split(x, y, w, k, depth - 1);
        split(x, y + k, w, h - k, depth - 1);
      }
    } else {
      rects.push({ x, y, w, h });
    }
  };
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      split(cx * cell, cy * cell, cell, cell, 2);
    }
  }

  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, S, S);
  for (const r of rects) {
    const replaced = rng.chance(0.05);
    const dark = rng.chance(0.1);
    const k = replaced ? 1.3 : dark ? 0.62 : rng.range(0.8, 1.1);
    ctx.fillStyle = rgb(base, k);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    const hv = Math.round(128 + rng.range(-16, 16) + (replaced ? 12 : 0));
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(r.x, r.y, r.w, r.h);
    const rough = clamp(rng.range(0.36, 0.6) + (dark ? 0.18 : 0));
    const metal = rng.chance(0.14) ? 110 : 235;
    octx.fillStyle = `rgb(255,${Math.round(rough * 255)},${metal})`;
    octx.fillRect(r.x, r.y, r.w, r.h);
  }

  // 2. 逐像素：污渍与锈蚀
  const imgC = ctx.getImageData(0, 0, S, S);
  const imgH = hctx.getImageData(0, 0, S, S);
  const imgO = octx.getImageData(0, 0, S, S);
  const dC = imgC.data;
  const dH = imgH.data;
  const dO = imgO.data;
  const P = 8;
  const th = lerp(0.78, 0.4, rust);
  const rc = rustColor;
  for (let py = 0; py < S; py++) {
    const y = (py / S) * P;
    for (let px = 0; px < S; px++) {
      const x = (px / S) * P;
      const i = (py * S + px) * 4;
      const n1 = fbm2(x, y, P, 4, seed);
      const n2 = fbm2(x + 3.3, y + 1.7, P, 4, seed + 101);
      const n3 = fbm2(x * 4, y * 4, P * 4, 2, seed + 202);
      const rm = smoothstep(th, th + 0.16, n2 + (n3 - 0.5) * 0.3);
      const g = 1 - grime * 0.42 * smoothstep(0.3, 0.75, n1);
      const rk = 0.62 + 0.75 * n3;
      dC[i] = lerp(dC[i] * g, rc[0] * 255 * rk, rm * 0.94);
      dC[i + 1] = lerp(dC[i + 1] * g, rc[1] * 255 * rk, rm * 0.94);
      dC[i + 2] = lerp(dC[i + 2] * g, rc[2] * 255 * rk, rm * 0.94);
      const hv = dH[i] + (n3 - 0.5) * 26 - rm * 14;
      dH[i] = dH[i + 1] = dH[i + 2] = clamp(hv, 0, 255);
      dO[i + 1] = lerp(dO[i + 1], 245, rm);
      dO[i + 2] = lerp(dO[i + 2], 18, rm);
    }
  }
  ctx.putImageData(imgC, 0, 0);
  hctx.putImageData(imgH, 0, 0);
  octx.putImageData(imgO, 0, 0);

  // 3. 面板缝与倒角高光
  ctx.lineWidth = 3;
  hctx.lineWidth = 4;
  octx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.62)';
  hctx.strokeStyle = 'rgb(26,26,26)';
  octx.strokeStyle = 'rgb(255,235,90)';
  for (const r of rects) {
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
    hctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
    octx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  for (const r of rects) {
    ctx.strokeRect(r.x + 2.5, r.y + 2.5, r.w - 4, r.h - 4);
  }

  // 4. 流挂锈痕
  const nStreak = Math.floor(rects.length * streak * 1.3);
  for (let i = 0; i < nStreak; i++) {
    const r = rng.pick(rects);
    const sx = r.x + rng.range(0.04, 0.96) * r.w;
    const len = rng.range(0.03, 0.2) * S;
    const wdt = rng.range(1.5, 8);
    const a = rng.range(0.25, 0.6);
    const dark = rng.chance(0.3);
    const col = dark ? '20,14,10' : `${Math.round(rc[0] * 255)},${Math.round(rc[1] * 220)},${Math.round(rc[2] * 220)}`;
    const g = ctx.createLinearGradient(0, r.y, 0, r.y + len);
    g.addColorStop(0, `rgba(${col},${a})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    for (const oy of [0, -S]) ctx.fillRect(sx, r.y + oy, wdt, len);
    const g2 = octx.createLinearGradient(0, r.y, 0, r.y + len);
    g2.addColorStop(0, 'rgba(255,245,30,0.8)');
    g2.addColorStop(1, 'rgba(255,245,30,0)');
    octx.fillStyle = g2;
    for (const oy of [0, -S]) octx.fillRect(sx, r.y + oy, wdt, len);
  }

  // 5. 铆钉
  for (const r of rects) {
    if (r.w < 36 || r.h < 36) continue;
    const step = 22;
    const dot = (x, y) => {
      hctx.fillStyle = 'rgb(205,205,205)';
      hctx.beginPath();
      hctx.arc(x, y, 1.8, 0, Math.PI * 2);
      hctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.arc(x + 0.6, y + 0.8, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(x - 0.4, y - 0.4, 0.9, 0, Math.PI * 2);
      ctx.fill();
    };
    for (let x = r.x + 8; x < r.x + r.w - 6; x += step) {
      dot(x, r.y + 7);
      dot(x, r.y + r.h - 7);
    }
    for (let y = r.y + 8 + step; y < r.y + r.h - 10; y += step) {
      dot(r.x + 7, y);
      dot(r.x + r.w - 7, y);
    }
  }

  // 6. 划痕
  for (let i = 0; i < 140; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const a = rng.range(0, Math.PI * 2);
    const l = rng.range(8, 70);
    ctx.strokeStyle = `rgba(255,255,255,${rng.range(0.03, 0.09)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  return {
    map: toTexture(cCol, { srgb: true, aniso }),
    bumpMap: toTexture(cH, { aniso }),
    ormMap: toTexture(cO, { aniso }),
  };
}

/** 太阳能板：深蓝电池片 + 栅线 */
export function makeSolarTexture() {
  const S = 256;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a1220';
  ctx.fillRect(0, 0, S, S);
  const n = 8;
  const cs = S / n;
  const rng = new RNG(77);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = rng.range(0.75, 1.25);
      ctx.fillStyle = `rgb(${Math.round(14 * v)},${Math.round(26 * v)},${Math.round(52 * v)})`;
      ctx.fillRect(x * cs + 1, y * cs + 1, cs - 2, cs - 2);
    }
  }
  ctx.strokeStyle = 'rgba(150,170,200,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= n * 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cs * 0.5, 0);
    ctx.lineTo(i * cs * 0.5, S);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(210,220,235,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cs, 0);
    ctx.lineTo(i * cs, S);
    ctx.moveTo(0, i * cs);
    ctx.lineTo(S, i * cs);
    ctx.stroke();
  }
  // 破损与灰尘
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = `rgba(90,70,55,${rng.range(0.05, 0.22)})`;
    ctx.beginPath();
    ctx.arc(rng.range(0, S), rng.range(0, S), rng.range(6, 40), 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c, { srgb: true, repeat: false });
}

/** 柔和尘团：径向衰减 × 分形噪声，白色 + alpha */
export function makeCloudTexture(seed = 5, size = 256) {
  const S = size;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S - 0.5;
      const v = y / S - 0.5;
      const r = Math.sqrt(u * u + v * v) * 2;
      const n = fbm2((x / S) * 4, (y / S) * 4, 4, 4, seed);
      const fall = Math.pow(clamp(1 - r), 1.6);
      const a = clamp(fall * (0.25 + 1.3 * n) * 1.15);
      const i = (y * S + x) * 4;
      const l = 200 + 55 * n;
      d[i] = d[i + 1] = d[i + 2] = l;
      d[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, repeat: false });
}

/** 径向辉光 */
export function makeGlowTexture(size = 128, power = 2.2) {
  const S = size;
  const c = canvas(S, S);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S - 0.5;
      const v = (y + 0.5) / S - 0.5;
      const r = Math.sqrt(u * u + v * v) * 2;
      const a = Math.pow(clamp(1 - r), power);
      const i = (y * S + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, repeat: false });
}

/** 横向拉丝（变形镜头光晕） */
export function makeStreakTexture(w = 512, h = 32) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5;
      const v = (y + 0.5) / h - 0.5;
      const a = Math.exp(-u * u * 22) * Math.exp(-v * v * 40) + Math.exp(-u * u * 260) * Math.exp(-v * v * 12) * 0.9;
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = clamp(a) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, repeat: false });
}

/**
 * 三维值噪声查找表：着色器里把坐标做 smoothstep 扭曲后采样，
 * 一次三线性采样就等价于一次「平滑插值的值噪声」，比分形噪声里的哈希运算便宜得多。
 */
export function makeNoiseTexture3D(size = 64, seed = 7) {
  const rng = new RNG(seed);
  const data = new Uint8Array(size * size * size * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rng.next() * 256);
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** 喷漆标识：模板字 + 风化剥落 */export function makeDecalTexture(text, { w = 512, h = 256, seed = 3, color = '#d8d2c4', font = 'bold 150px "Bahnschrift","DIN Alternate","Arial Narrow","Microsoft YaHei",sans-serif', sub = '' } = {}) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const rng = new RNG(seed);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.fillText(text, w / 2, sub ? h * 0.42 : h * 0.52);
  if (sub) {
    ctx.font = '600 34px "Bahnschrift","Microsoft YaHei",sans-serif';
    ctx.fillText(sub, w / 2, h * 0.84);
  }
  // 边框条
  ctx.fillRect(w * 0.06, h * 0.06, w * 0.88, 5);
  ctx.fillRect(w * 0.06, h * 0.94 - 5, w * 0.88, 5);
  // 风化：随机擦除
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rng.range(0.2, 0.9)})`;
    const s = rng.range(1, 9);
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s * rng.range(0.4, 2.5));
  }
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(0,0,0,${rng.range(0.15, 0.5)})`;
    ctx.beginPath();
    ctx.arc(rng.range(0, w), rng.range(0, h), rng.range(10, 46), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  return toTexture(c, { srgb: true, repeat: false });
}
