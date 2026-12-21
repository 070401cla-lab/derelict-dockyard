// 废弃船坞 · 入口：渲染器、灯光、场景装配、画质档位、界面与主循环
import * as THREE from 'three';
import { installCinematicFog, installNaNGuards } from './fog.js';
import { createSky, SUN_DIR } from './sky.js';
import { makeMetalSet, makeSolarTexture } from './textures.js';
import { createDock } from './dock.js';
import { createShips } from './ships.js';
import { createAtmosphere } from './atmosphere.js';
import { createPost } from './post.js';
import { Director, SHOTS } from './camera.js';

const $ = (s) => document.querySelector(s);
const pause = (ms = 24) => new Promise((r) => setTimeout(r, ms));

// 画质档位。mp = 内部渲染像素数上限（百万）：核显上填充率是唯一的瓶颈，
// 限制像素数比固定缩放比例更稳（窗口再大，帧时间也不变）。
const TIERS = [
  { name: '极简', mp: 0.45, maxPr: 1, samples: 0, sanitize: false, shadow: 0, bloom: 0, lights: 0, dust: 0 },
  { name: '流畅', mp: 0.85, maxPr: 1, samples: 0, sanitize: false, shadow: 1024, bloom: 0.5, lights: 3, dust: 0.3 },
  { name: '均衡', mp: 1.5, maxPr: 1, samples: 0, sanitize: false, shadow: 2048, bloom: 0.5, lights: 6, dust: 0.5 },
  { name: '高', mp: 2.6, maxPr: 1.25, samples: 4, sanitize: true, shadow: 4096, bloom: 1, lights: 6, dust: 1 },
  { name: '极高', mp: 4.2, maxPr: 1.5, samples: 4, sanitize: true, shadow: 4096, bloom: 1, lights: 6, dust: 1 },
];

function createMaterials({ hull, dock, solar }) {
  const std = (set, o = {}) =>
    new THREE.MeshStandardMaterial({
      map: set.map,
      bumpMap: set.bumpMap,
      bumpScale: 1.4,
      roughnessMap: set.ormMap,
      metalnessMap: set.ormMap,
      roughness: 1,
      metalness: 1,
      vertexColors: true,
      ...o,
    });
  const full = {
    dock: std(dock, { color: 0xc9bfb4 }),
    frame: std(dock, { color: 0x8d8378 }),
    ribs: std(dock, { color: 0x7a6f66 }),
    hull: std(hull, { color: 0xd6d0c6, side: THREE.DoubleSide }),
    panel: new THREE.MeshStandardMaterial({ map: solar, roughness: 0.28, metalness: 0.9, vertexColors: true, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0.95, vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  return full;
}

/** 识别渲染设备：WebGL 无法自行选择显卡，但可以据此挑起始画质并提示用户 */
function detectGPU(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const software = /swiftshader|llvmpipe|software|basic render/i.test(raw);
  const integrated =
    !software &&
    ((/intel|uhd|iris|hd graphics|mali|adreno|powervr|videocore/i.test(raw) && !/arc\b/i.test(raw)) ||
      /radeon\(tm\) graphics|radeon r\d graphics|vega \d/i.test(raw));
  const short = raw
    .replace(/^ANGLE \(/, '')
    .split(',')
    .slice(1, 2)
    .join('')
    .replace(/\)$/, '')
    .replace(/\s+Direct3D.*$/, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { raw, short: short || raw, software, integrated };
}

async function boot() {
  const loader = $('#loader');
  const bar = $('#loader .bar i');
  const label = $('#loader .label');
  const step = async (p, text) => {
    bar.style.transform = `scaleX(${p})`;
    label.textContent = text;
    await pause();
  };

  await step(0.04, '点燃恒星');
  installCinematicFog(SUN_DIR);
  installNaNGuards();

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  const gpu = detectGPU(renderer.getContext());
  console.info(`[废弃船坞] 渲染设备：${gpu.raw}`);
  let pixelRatio = 1;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  $('#stage').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color(0.012, 0.0095, 0.008), 0.0004);
  const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 4, 60000);

  // ── 天空与行星 ──
  const sky = createSky(scene, renderer);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(sky.makeEnvScene(), 0.02, 1, 60000).texture;
  scene.environmentIntensity = 3.0;
  pmrem.dispose();

  // ── 灯光：低角度的恒星逆光 + 冷天光 / 暖地照 ──
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.64, 0.4), 4.6);
  sun.position.copy(SUN_DIR).multiplyScalar(1500);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -780;
  sc.right = 780;
  sc.top = 780;
  sc.bottom = -780;
  sc.near = 200;
  sc.far = 3300;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 1.4;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.15, 0.25, 0.36), new THREE.Color(0.44, 0.2, 0.085), 1.7));
  // 来自镜头一侧的冷色辅光：让背光的结构在逆光里仍然有体积
  const fill = new THREE.DirectionalLight(new THREE.Color(0.32, 0.52, 0.74), 1.5);
  fill.position.set(700, 420, 900);
  scene.add(fill);

  // ── 纹理与材质 ──
  await step(0.12, '生成锈蚀纹理');
  const hullSet = makeMetalSet({ seed: 11, cells: 7, rust: 0.4, base: [0.56, 0.57, 0.58], streak: 0.7, grime: 0.55 });
  await step(0.3, '生成锈蚀纹理');
  const dockSet = makeMetalSet({ seed: 23, cells: 5, rust: 0.72, base: [0.5, 0.47, 0.44], streak: 1.0, grime: 0.7 });
  await step(0.48, '搭建船坞结构');
  const mats = createMaterials({ hull: hullSet, dock: dockSet, solar: makeSolarTexture() });

  // ── 船坞、舰船、氛围 ──
  const dock = createDock(scene, mats);
  await step(0.64, '拖入废弃舰船');
  const ships = createShips(scene, mats, dock.anchors);
  const fleet = ships.fleet;
  dock.lights.push(...ships.wreckLights);
  await step(0.8, '播撒尘埃与残骸');
  const atmo = createAtmosphere(scene, mats, dock);
  await step(0.9, '校准镜头');

  // ── 画质档位 ──
  const post = createPost(renderer, scene, camera);
  const pointLights = scene.children.filter((c) => c.isPointLight);
  let tier = -1;
  let autoQuality = true;
  let shadowDirty = true;
  let settleUntil = 0;
  const gpuBtn = $('#gpu');
  const gpuTip = $('#gpuTip');
  const showGpu = () => {
    gpuBtn.textContent = `画质 ${TIERS[tier].name}${autoQuality ? ' · 自动' : ''} · ${gpu.short}`;
    gpuBtn.classList.toggle('warn', gpu.software || gpu.integrated);
  };
  const applyTier = (i, manual = false) => {
    tier = Math.max(0, Math.min(TIERS.length - 1, i));
    if (manual) autoQuality = false;
    const t = TIERS[tier];
    const dpr = window.devicePixelRatio || 1;
    const cssPx = Math.max(1, innerWidth * innerHeight);
    pixelRatio = Math.max(0.3, Math.min(dpr, t.maxPr, Math.sqrt((t.mp * 1e6) / cssPx)));
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(innerWidth, innerHeight);
    post.setQuality({ samples: t.samples, sanitize: t.sanitize, bloomScale: t.bloom || 0.5, bloom: t.bloom > 0 });
    post.setSize(innerWidth, innerHeight, pixelRatio);
    pointLights.forEach((L, k) => (L.visible = k < t.lights));
    atmo.setDetail(t.dust);
    // 阴影：0 = 关闭
    if (sun.castShadow !== t.shadow > 0) sun.castShadow = t.shadow > 0;
    if (t.shadow > 0 && sun.shadow.mapSize.x !== t.shadow) {
      sun.shadow.mapSize.set(t.shadow, t.shadow);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    shadowDirty = true;
    settleUntil = performance.now() + 900;
    showGpu();
  };
  const q = new URLSearchParams(location.search);
  const forced = q.has('q') ? Math.max(0, Math.min(TIERS.length - 1, +q.get('q'))) : null;
  // 起始档位：软件渲染 → 极简；核显 → 均衡；独显 → 高 / 极高
  applyTier(forced ?? (gpu.software ? 0 : gpu.integrated ? 2 : (window.devicePixelRatio || 1) > 1.3 ? 4 : 3), forced !== null);

  if (gpu.software || gpu.integrated) {
    gpuTip.innerHTML =
      `<b>${gpu.software ? '当前为软件渲染' : '当前由核显渲染'}（${gpu.short}）</b>` +
      `<span>已自动降低画质。${gpu.software ? '' : '启用独显：设置 › 系统 › 屏幕 › 图形 › 在应用列表里选本应用或浏览器 › 高性能'}</span>`;
    gpuTip.classList.add('show');
  }
  gpuBtn.addEventListener('click', () => applyTier((tier + 1) % TIERS.length, true));

  const director = new Director(camera, renderer.domElement, '#hud');

  // 调试参数：?shot=2&t=10&pause=1&clean=1&q=0
  if (q.has('shot')) {
    director.goto(+q.get('shot'));
    director.fade = 1;
    director.phase = 'hold';
  }
  if (q.has('t')) director.t = +q.get('t');
  if (q.has('pause')) director.paused = true;
  if (q.has('clean')) document.body.classList.add('clean');

  // ── 界面 ──
  const shotsEl = $('#shots');
  const mkBtn = (no, name, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<b>${no}</b><span>${name}</span>`;
    b.addEventListener('click', onClick);
    shotsEl.appendChild(b);
    return b;
  };
  const btns = SHOTS.map((s, i) => mkBtn(`0${i + 1}`, s.name, () => director.goto(i)));
  const freeBtn = mkBtn('∞', '自由', () => (director.mode === 'free' ? director.resume() : director.takeOver()));
  const refresh = () => {
    const free = director.mode === 'free';
    btns.forEach((b, i) => b.classList.toggle('on', !free && i === director.index));
    freeBtn.classList.toggle('on', free);
    $('#shotNo').textContent = free ? '∞' : `0${director.index + 1}`;
    $('#shotName').textContent = free ? '自由视角' : SHOTS[director.index].name;
    $('#shotEn').textContent = free ? 'FREE CAMERA' : SHOTS[director.index].en;
    document.body.classList.toggle('free', free);
  };
  director.onChange = refresh;
  refresh();

  addEventListener('keydown', (e) => {
    if (e.key >= '1' && e.key <= String(SHOTS.length)) director.goto(+e.key - 1);
    else if (e.code === 'Space') {
      e.preventDefault();
      director.toggle();
    } else if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('clean');
    else if (e.key === 'l' || e.key === 'L') document.body.classList.toggle('wide');
    else if (e.key === 'q' || e.key === 'Q') applyTier((tier + 1) % TIERS.length, true);
    else if (e.key === 'f' || e.key === 'F') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.();
    }
  });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    applyTier(tier);
  });

  // ── 主循环 ──
  let last = performance.now();
  let time = 0;
  let lastShadow = -1;
  let acc = 0;
  let cnt = 0;
  const pxScale = { px: pixelRatio, scale: 1000 };

  const frame = (now) => {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(0.05, raw);
    time += dt;

    director.update(dt);
    for (const s of fleet) {
      if (!s.spin) continue;
      s.group.rotation.x += s.spin.x * dt;
      s.group.rotation.y += s.spin.y * dt;
      s.group.rotation.z += s.spin.z * dt;
      if (s.drift) s.group.position.addScaledVector(s.drift, dt);
    }

    sky.update(camera, time, pixelRatio);
    pxScale.px = pixelRatio;
    pxScale.scale = (innerHeight * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    atmo.update(time, dt, camera, pxScale);

    // 场景几乎静止：阴影贴图每 0.4 秒重算一次即可
    if (shadowDirty || time - lastShadow > 0.4) {
      renderer.shadowMap.needsUpdate = true;
      lastShadow = time;
      shadowDirty = false;
    }
    post.render(time, director.fade);
    $('#shotBar i').style.transform = `scaleX(${director.progress})`;

    // 自适应画质：按时间窗口评估，掉帧严重时一次降两档
    if (autoQuality && raw < 0.5) {
      acc += raw;
      cnt++;
      if (acc >= 1.2 && cnt >= 3) {
        const avg = acc / cnt;
        acc = 0;
        cnt = 0;
        if (now > settleUntil && avg > 1 / 40 && tier > 0) {
          applyTier(avg > 1 / 16 ? Math.max(0, tier - 2) : tier - 1);
        }
      }
    }
    requestAnimationFrame(frame);
  };

  // 预热一帧（编译着色器、上传纹理）后再淡出加载层
  await step(0.97, '就绪');
  director.update(0.001);
  sky.update(camera, 0, pixelRatio);
  atmo.update(0, 0.016, camera, pxScale);
  post.render(0, 1);
  await pause(120);
  loader.classList.add('done');
  setTimeout(() => loader.remove(), 1600);
  requestAnimationFrame(frame);

  window.__dock = {
    THREE, scene, camera, renderer, director, post, sky, atmo, fleet, dock, gpu, applyTier,
    get tier() {
      return tier;
    },
  };
}

boot().catch((err) => {
  console.error(err);
  const label = document.querySelector('#loader .label');
  if (label) label.textContent = `启动失败：${err.message}`;
});
