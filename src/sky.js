// 天空：锈色星云天穹、死亡行星与大气辉光、裂解的卫星、恒星与变形镜头拉丝
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, fbm3, smoothstep, lerp } from './util.js';
import { makeStreakTexture, makeNoiseTexture3D } from './textures.js';

/** 指向恒星的单位向量：位于船坞「后下方」，从行星边缘升起 */
export const SUN_DIR = new THREE.Vector3(-0.42, -0.25, -0.87).normalize();

export const PLANET_R = 40000;
export const PLANET_ALT = 5000;
export const PLANET_CENTER = new THREE.Vector3(0, -(PLANET_R + PLANET_ALT), 0);

export const GLSL_NOISE = /* glsl */ `
uniform highp sampler3D uNoise;
// 坐标先做 smoothstep 扭曲再采样：一次三线性采样 = 一次平滑插值的值噪声
float vnoise(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (i + f + 0.5) / 64.0).r;
}
float fbm(vec3 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; } return s / 0.9375; }
float fbm3(vec3 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; } return s / 0.875; }
float fbm2(vec3 p){ return 0.6667 * vnoise(p) + 0.3333 * vnoise(p * 2.03 + vec3(17.1, 3.7, 9.2)); }
`;

let noiseTex = null;
const noiseUniform = () => {
  if (!noiseTex) noiseTex = makeNoiseTexture3D();
  return { value: noiseTex };
};

// ───────────────────────── 天穹 ─────────────────────────

function makeDome() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIR },
      uSunDisc: { value: 1 },
      uNoise: noiseUniform(),
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uSunDisc;
      varying vec3 vDir;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float s = max(dot(d, uSunDir), 0.0);

        vec3 col = vec3(0.003, 0.0045, 0.008);
        col += vec3(0.045, 0.019, 0.008) * pow(s, 3.0);
        col += vec3(0.008, 0.022, 0.034) * pow(1.0 - s, 1.5);

        // 锈色 / 青色星云
        vec3 q = d * 2.2 + vec3(1.3, 0.2, -0.7);
        float warp = fbm(q * 1.7 + 4.0);
        float n1 = fbm(q + warp * 1.4);
        float n2 = fbm(q * 2.3 - vec3(3.1, 1.2, 0.4) + n1);
        float cloud = smoothstep(0.40, 0.78, n1);
        vec3 neb = mix(vec3(0.42, 0.15, 0.055), vec3(0.04, 0.17, 0.23), smoothstep(0.30, 0.56, n2));
        col += neb * cloud * (0.05 + 0.32 * pow(s, 2.0));

        // 暗尘带
        float lane = smoothstep(0.50, 0.72, fbm(q * 3.1 + 9.0));
        col *= 1.0 - 0.6 * lane * cloud;

        // 行星反照（下方暖色）
        float down = smoothstep(-0.28, -0.75, d.y);
        col += vec3(0.090, 0.038, 0.014) * down * (0.25 + 1.3 * pow(s, 2.0));

        // 恒星：外晕 + 日冕 + 日面
        col += vec3(1.0, 0.40, 0.13) * pow(s, 60.0) * 0.5;
        col += vec3(1.0, 0.60, 0.30) * pow(s, 900.0) * 2.0;
        col += vec3(1.0, 0.86, 0.66) * smoothstep(0.99975, 0.99992, s) * 20.0 * uSunDisc;

        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 32), mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  mesh.name = 'skyDome';
  return mesh;
}

// ───────────────────────── 星空 ─────────────────────────

function makeStars(rng) {
  const N = 9000;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const phase = new Float32Array(N);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    // 球面均匀分布
    const u = rng.next() * 2 - 1;
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    v.set(r * Math.cos(a), u, r * Math.sin(a));
    pos[i * 3] = v.x * 19000;
    pos[i * 3 + 1] = v.y * 19000;
    pos[i * 3 + 2] = v.z * 19000;
    const m = Math.pow(rng.next(), 3.2); // 少数亮星
    const warm = rng.chance(0.25);
    const k = 0.35 + 3.4 * m;
    col[i * 3] = k * (warm ? 1.0 : 0.78);
    col[i * 3 + 1] = k * (warm ? 0.8 : 0.9);
    col[i * 3 + 2] = k * (warm ? 0.6 : 1.0);
    size[i] = 1.1 + 3.2 * m;
    phase[i] = rng.next() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; attribute float aPhase;
      uniform float uTime; uniform float uPx;
      varying vec3 vColor;
      void main(){
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        float tw = 0.82 + 0.18 * sin(uTime * 1.7 + aPhase);
        gl_PointSize = aSize * uPx;
        vColor = aColor * tw;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main(){
        float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor * a * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: false,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.renderOrder = -900;
  pts.frustumCulled = false;
  pts.name = 'stars';
  return pts;
}

// ───────────────────────── 死亡行星 ─────────────────────────

const PLANET_VERT = /* glsl */ `
  varying vec3 vN; varying vec3 vObj; varying vec3 vWorldPos;
  void main(){
    vObj = position;
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

function makePlanet() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: { value: SUN_DIR }, uNoise: noiseUniform() },
    vertexShader: PLANET_VERT,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vN; varying vec3 vObj; varying vec3 vWorldPos;
      ${GLSL_NOISE}
      void main(){
        vec3 p = normalize(vObj);
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // 可见的只是行星靠近地平线的一小片，所以噪声频率要高
        float w = fbm3(p * 10.0 + 1.7);
        float bands = fbm3(vec3(p.x * 5.0, p.y * 44.0, p.z * 5.0) + vec3(0.0, w * 4.0, 0.0));
        float storm = fbm3(p * 40.0 + vec3(w * 5.0));
        float scorch = fbm3(p * 9.0 + 5.0);
        float fine = fbm2(p * 130.0);
        vec3 dust = mix(vec3(0.26, 0.12, 0.06), vec3(0.62, 0.36, 0.19), smoothstep(0.3, 0.7, bands));
        dust = mix(dust, vec3(0.80, 0.58, 0.38), smoothstep(0.6, 0.85, storm) * 0.65);
        dust = mix(dust, vec3(0.045, 0.038, 0.042), smoothstep(0.48, 0.7, scorch) * 0.9);
        dust *= 0.72 + 0.56 * fine;

        float ndl = dot(N, uSunDir);
        float diff = smoothstep(-0.08, 0.45, ndl);
        vec3 col = dust * diff * vec3(1.0, 0.76, 0.56);

        // 夜面：熔融裂隙（噪声等值线形成的细线）+ 极弱的冷色环境光
        float cr = abs(fbm3(p * 40.0 + 2.0) - 0.5);
        float cr2 = abs(fbm2(p * 100.0 + 7.0) - 0.5);
        float cr3 = abs(vnoise(p * 220.0 + 3.0) - 0.5);
        float ember = (smoothstep(0.014, 0.0, cr) + 0.55 * smoothstep(0.011, 0.0, cr2) + 0.35 * smoothstep(0.01, 0.0, cr3)) * smoothstep(0.40, 0.60, scorch) * (1.0 - diff);
        col += vec3(1.0, 0.26, 0.05) * ember * 1.2;
        col += dust * vec3(0.05, 0.05, 0.065) * (1.0 - diff);

        // 边缘大气雾霾
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.5);
        col += vec3(1.0, 0.48, 0.20) * fres * (0.03 + 0.9 * diff);

        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R, 256, 160), mat);
  mesh.position.copy(PLANET_CENTER);
  mesh.name = 'planet';
  return mesh;
}

function makeAtmosphere() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: { value: SUN_DIR }, uCenter: { value: PLANET_CENTER } },
    vertexShader: PLANET_VERT,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir; uniform vec3 uCenter;
      varying vec3 vN; varying vec3 vObj; varying vec3 vWorldPos;
      void main(){
        vec3 N = normalize(vN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float d = dot(N, V);
        float t = clamp(-d / 0.215, 0.0, 1.0);
        float glow = pow(t, 3.2);
        // 视线与行星的切点处，太阳照度决定晨昏弧
        vec3 D = -V;
        float tc = dot(uCenter - cameraPosition, D);
        vec3 Nt = normalize(cameraPosition + D * tc - uCenter);
        float lit = smoothstep(-0.12, 0.55, dot(Nt, uSunDir));
        float fwd = pow(max(dot(D, uSunDir), 0.0), 12.0);
        vec3 col = mix(vec3(0.50, 0.17, 0.07), vec3(1.0, 0.52, 0.22), lit) * glow * (0.06 + 0.8 * lit + 1.6 * fwd);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(PLANET_R * 1.028, 256, 160), mat);
  mesh.position.copy(PLANET_CENTER);
  mesh.renderOrder = -500;
  mesh.name = 'atmosphere';
  return mesh;
}

// ───────────────────────── 裂解的卫星 ─────────────────────────

function makeMoon(rng) {
  const R = 430;
  let geo = new THREE.IcosahedronGeometry(R, 26);
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo, 1e-4);
  const pos = geo.attributes.position;
  const glow = new Float32Array(pos.count);
  const gashN = new THREE.Vector3(0.35, 0.8, 0.48).normalize();
  const biteDir = new THREE.Vector3(-0.75, 0.25, 0.6).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    let r = R * (1 + (fbm3(dir.x * 2.2, dir.y * 2.2, dir.z * 2.2) - 0.5) * 0.14);
    const g = Math.abs(dir.dot(gashN) + (fbm3(dir.x * 3 + 5, dir.y * 3, dir.z * 3) - 0.5) * 0.3);
    if (g < 0.1) {
      const k = 1 - g / 0.1;
      r *= 1 - 0.3 * k * k;
      glow[i] = k * k;
    }
    const bd = dir.dot(biteDir) + (fbm3(dir.x * 5, dir.y * 5 + 9, dir.z * 5) - 0.5) * 0.22;
    if (bd > 0.68) r *= lerp(1, 0.52, smoothstep(0.68, 0.86, bd));
    v.copy(dir).multiplyScalar(r);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: { value: SUN_DIR }, uTime: { value: 0 }, uNoise: noiseUniform() },
    vertexShader: /* glsl */ `
      attribute float aGlow;
      varying vec3 vN; varying vec3 vObj; varying float vGlow;
      void main(){
        vObj = position / ${R.toFixed(1)};
        vGlow = aGlow;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir; uniform float uTime;
      varying vec3 vN; varying vec3 vObj; varying float vGlow;
      ${GLSL_NOISE}
      void main(){
        vec3 N = normalize(vN);
        float n = fbm(vObj * 5.0);
        float cr = fbm(vObj * 17.0);
        vec3 alb = mix(vec3(0.15, 0.13, 0.12), vec3(0.44, 0.39, 0.34), n) * (0.65 + 0.7 * cr);
        float diff = smoothstep(-0.03, 0.32, dot(N, uSunDir));
        vec3 col = alb * diff * vec3(1.7, 1.3, 0.98);
        float pulse = 0.85 + 0.15 * sin(uTime * 0.6 + n * 30.0);
        col += vec3(1.0, 0.30, 0.06) * pow(vGlow, 1.5) * 2.6 * pulse;
        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const moon = new THREE.Mesh(geo, mat);
  moon.position.set(-1500, 700, -5600);
  moon.name = 'moon';

  // 碎屑环
  const N = 2600;
  const p = new Float32Array(N * 3);
  const c = new Float32Array(N * 3);
  const s = new Float32Array(N);
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.15, 0.25, 0.4));
  for (let i = 0; i < N; i++) {
    const a = rng.next() * Math.PI * 2;
    const rr = rng.range(560, 1650) * (rng.chance(0.15) ? 1.5 : 1);
    v.set(Math.cos(a) * rr, rng.gauss() * 26, Math.sin(a) * rr).applyQuaternion(tilt);
    p[i * 3] = v.x;
    p[i * 3 + 1] = v.y;
    p[i * 3 + 2] = v.z;
    const lit = 0.08 + 1.5 * Math.max(0, v.clone().normalize().dot(SUN_DIR)) * rng.range(0.3, 1);
    c[i * 3] = 0.62 * lit;
    c[i * 3 + 1] = 0.5 * lit;
    c[i * 3 + 2] = 0.4 * lit;
    s[i] = rng.range(1.2, 4.5);
  }
  const dgeo = new THREE.BufferGeometry();
  dgeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  dgeo.setAttribute('aColor', new THREE.BufferAttribute(c, 3));
  dgeo.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  const dmat = new THREE.ShaderMaterial({
    uniforms: { uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; uniform float uPx; varying vec3 vColor;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPx * 5200.0 / -mv.z, 1.0, 9.0);
        vColor = aColor;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main(){
        float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const debris = new THREE.Points(dgeo, dmat);
  debris.name = 'moonDebris';
  moon.add(debris);
  moon.userData.debris = debris;
  return moon;
}

// ───────────────────────── 恒星拉丝 ─────────────────────────

function makeSunFlare() {
  const mat = new THREE.SpriteMaterial({
    map: makeStreakTexture(),
    color: new THREE.Color(0.55, 0.78, 1.25),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    opacity: 0.5,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(12000, 260, 1);
  s.name = 'sunFlare';
  return s;
}

// ───────────────────────── 汇总 ─────────────────────────

export function createSky(scene, renderer) {
  const rng = new RNG(2024);
  const group = new THREE.Group();
  group.name = 'sky';

  // 天穹的星云是低频的：烘焙成一张 HDR 立方体贴图当背景，省掉每帧的分形噪声
  const dome = makeDome();
  const cubeRT = new THREE.WebGLCubeRenderTarget(1024, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const bakeScene = new THREE.Scene();
  bakeScene.add(dome);
  new THREE.CubeCamera(1, 50000, cubeRT).update(renderer, bakeScene);
  bakeScene.remove(dome);
  scene.background = cubeRT.texture;

  const stars = makeStars(rng);
  const planet = makePlanet();
  const atmo = makeAtmosphere();
  const moon = makeMoon(rng);
  const flare = makeSunFlare();

  group.add(stars, planet, atmo, moon, flare);
  scene.add(group);

  return {
    group,
    stars,
    moon,
    flare,
    /** 烘焙环境贴图用：只留天穹，且关闭日面（高光交给平行光） */
    makeEnvScene() {
      const s = new THREE.Scene();
      const m = makeDome();
      m.material.uniforms.uSunDisc.value = 0;
      s.add(m);
      return s;
    },
    update(camera, time, pixelRatio) {
      stars.position.copy(camera.position);
      stars.material.uniforms.uTime.value = time;
      stars.material.uniforms.uPx.value = pixelRatio;
      moon.material.uniforms.uTime.value = time;
      moon.userData.debris.material.uniforms.uPx.value = pixelRatio;
      moon.rotation.y = time * 0.004;
      flare.position.copy(camera.position).addScaledVector(SUN_DIR, 15000);
    },
  };
}
