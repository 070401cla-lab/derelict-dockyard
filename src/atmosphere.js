// 氛围：尘团、逆光光束、漂浮碎片、镜头前的尘埃、闪烁的信标与作业灯
import * as THREE from 'three';
import { RNG, V3, prep } from './util.js';
import { SUN_DIR } from './sky.js';
import { makeCloudTexture, makeGlowTexture } from './textures.js';

// ───────────────────────── 尘团（实例化公告板） ─────────────────────────

function makeDust(rng) {
  const N = 110;
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const off = new Float32Array(N * 3);
  const prm = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(260, 1700);
    off[i * 3] = Math.cos(a) * r;
    off[i * 3 + 1] = rng.range(-620, 520);
    off[i * 3 + 2] = Math.sin(a) * r;
    prm[i * 4] = rng.range(320, 1100);
    prm[i * 4 + 1] = rng.range(0, Math.PI * 2);
    prm[i * 4 + 2] = rng.range(0.008, 0.032);
    prm[i * 4 + 3] = rng.next();
  }
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
  geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(prm, 4));
  geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: makeCloudTexture(5) }, uSunDir: { value: SUN_DIR }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aOffset; attribute vec4 aParam;
      uniform float uTime;
      varying vec2 vUv; varying float vAlpha; varying vec3 vWorld;
      void main(){
        float size = aParam.x;
        float rot = aParam.y + uTime * 0.006 * (aParam.w - 0.5);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float c = cos(rot); float s = sin(rot);
        vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * size;
        vec3 wp = aOffset + right * p.x + up * p.y;
        vWorld = wp;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vAlpha = aParam.z * smoothstep(size * 0.22, size * 1.05, -mv.z);
        vUv = uv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uSunDir;
      varying vec2 vUv; varying float vAlpha; varying vec3 vWorld;
      void main(){
        float a = texture2D(uMap, vUv).a * vAlpha;
        vec3 V = normalize(vWorld - cameraPosition);
        float s = max(dot(V, uSunDir), 0.0);
        vec3 col = mix(vec3(0.05, 0.035, 0.03), vec3(0.8, 0.34, 0.12), pow(s, 3.0)) * (0.4 + 1.2 * pow(s, 8.0));
        gl_FragColor = vec4(col * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.name = 'dust';
  mesh.userData.count = N;
  return mesh;
}

// ───────────────────────── 逆光光束 ─────────────────────────

function makeShafts(rng) {
  const N = 12;
  const base = new THREE.PlaneGeometry(1, 1, 1, 6);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const start = new Float32Array(N * 3);
  const dir = new Float32Array(N * 3);
  const size = new Float32Array(N * 2);
  const seed = new Float32Array(N);
  const dirV = SUN_DIR.clone().multiplyScalar(-1);
  const d = dirV.clone();
  for (let i = 0; i < N; i++) {
    // 从环架与笼架的缝隙里穿过，在画面上呈扇形自太阳向外辐射
    const a = rng.range(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * 330;
    start[i * 3] = Math.cos(a) * r - d.x * 300;
    start[i * 3 + 1] = Math.sin(a) * r - d.y * 300;
    start[i * 3 + 2] = rng.range(-340, 240) - d.z * 300;
    dir[i * 3] = d.x + rng.gauss() * 0.025;
    dir[i * 3 + 1] = d.y + rng.gauss() * 0.025;
    dir[i * 3 + 2] = d.z + rng.gauss() * 0.025;
    size[i * 2] = rng.range(1300, 2300);
    size[i * 2 + 1] = rng.range(80, 260);
    seed[i] = rng.next();
  }
  geo.setAttribute('aStart', new THREE.InstancedBufferAttribute(start, 3));
  geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(dir, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
  geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uStrength: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aStart; attribute vec3 aDir; attribute vec2 aSize; attribute float aSeed;
      varying vec2 vUv; varying float vFade; varying float vSeed;
      void main(){
        vec3 axis = normalize(aDir);
        vec3 toCam = cameraPosition - aStart;
        float along = dot(toCam, axis);
        vec3 perp = toCam - axis * along;
        vec3 side = normalize(cross(axis, perp));
        float t = position.y + 0.5;
        vec3 wp = aStart + axis * (t * aSize.x) + side * (position.x * aSize.y);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vUv = uv;
        // 镜头几乎正对光束时，宽度方向会退化：按偏离轴线的距离淡出
        vFade = smoothstep(25.0, 240.0, length(perp)) * smoothstep(80.0, 420.0, -mv.z);
        vSeed = aSeed;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uStrength;
      varying vec2 vUv; varying float vFade; varying float vSeed;
      void main(){
        float x = abs(vUv.x - 0.5) * 2.0;
        float edge = pow(1.0 - x, 2.2);
        float len = smoothstep(0.0, 0.1, vUv.y) * pow(1.0 - vUv.y, 1.4);
        float st = 0.75 + 0.25 * sin(vUv.x * 7.0 + vSeed * 30.0 + uTime * 0.05);
        float a = edge * len * st * vFade * 0.075 * uStrength;
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.2) * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  mesh.name = 'shafts';
  mesh.userData.count = N;
  return mesh;
}

// ───────────────────────── 漂浮碎片 ─────────────────────────

function makeDebris(rng, mats) {
  const group = new THREE.Group();
  group.name = 'debris';
  const kinds = [
    { geo: prep(new THREE.TetrahedronGeometry(1, 0)), mat: mats.frame, count: 520, sMin: 0.5, sMax: 3.2 },
    { geo: prep(new THREE.BoxGeometry(1, 0.06, 0.7)), mat: mats.hull, count: 110, sMin: 4, sMax: 12 },
    { geo: prep(new THREE.BoxGeometry(1, 1, 1)), mat: mats.frame, count: 70, sMin: 1.5, sMax: 7 },
  ];
  const dummy = new THREE.Object3D();
  const items = [];
  for (const k of kinds) {
    const mesh = new THREE.InstancedMesh(k.geo, k.mat, k.count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const data = [];
    const c = new THREE.Color();
    for (let i = 0; i < k.count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.pow(rng.next(), 0.7) * 1500 + 120;
      const p = V3(Math.cos(a) * r, rng.gauss() * 420, Math.sin(a) * r);
      const s = rng.range(k.sMin, k.sMax);
      const scale = V3(s * rng.range(0.6, 1.6), s * rng.range(0.6, 1.6), s * rng.range(0.6, 1.6));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)));
      const axis = V3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
      data.push({ p, s: scale, q, axis, w: rng.range(-0.25, 0.25), v: V3(rng.gauss() * 0.6, rng.gauss() * 0.3, rng.gauss() * 0.6) });
      const t = rng.range(0.35, 1.05);
      c.setRGB(t, t * 0.96, t * 0.9);
      mesh.setColorAt(i, c);
    }
    mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
    items.push({ mesh, data });
  }
  const dq = new THREE.Quaternion();
  return {
    group,
    update(dt) {
      for (const { mesh, data } of items) {
        for (let i = 0; i < data.length; i++) {
          const d = data[i];
          d.p.addScaledVector(d.v, dt);
          dq.setFromAxisAngle(d.axis, d.w * dt);
          d.q.premultiply(dq);
          dummy.position.copy(d.p);
          dummy.quaternion.copy(d.q);
          dummy.scale.copy(d.s);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

// ───────────────────────── 镜头前的尘埃 ─────────────────────────

function makeMotes(rng) {
  const N = 3200;
  const seed = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) seed[i] = rng.next();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uSunDir: { value: SUN_DIR }, uBox: { value: new THREE.Vector3(900, 900, 900) } },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime; uniform float uPx; uniform vec3 uSunDir; uniform vec3 uBox;
      varying vec3 vCol; varying float vA;
      void main(){
        vec3 p = aSeed * uBox;
        p += vec3(uTime * 5.0, uTime * 1.2, uTime * 2.5);
        p.x += sin(uTime * 0.31 + aSeed.y * 40.0) * 9.0;
        p.z += cos(uTime * 0.27 + aSeed.x * 40.0) * 9.0;
        p = mod(p - cameraPosition, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = clamp(uPx * 240.0 / max(d, 1.0), 1.0, 16.0) * (0.45 + aSeed.z);
        vA = smoothstep(450.0, 180.0, d) * smoothstep(6.0, 40.0, d);
        float s = max(dot(normalize(p), uSunDir), 0.0);
        vCol = mix(vec3(0.22, 0.18, 0.15), vec3(1.7, 0.82, 0.34), pow(s, 4.0));
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main(){
        float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vCol * a * vA * 0.7, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 20;
  pts.name = 'motes';
  pts.userData.count = N;
  return pts;
}

// ───────────────────────── 光点（信标 / 作业灯） ─────────────────────────

class GlowPoints {
  constructor(n, tex) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: tex }, uScale: { value: 1000 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor; attribute float aSize; uniform float uScale;
        varying vec3 vColor;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 1.0), 2.0, 380.0);
          vColor = aColor;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying vec3 vColor;
        void main(){
          float a = texture2D(uMap, gl_PointCoord).a;
          gl_FragColor = vec4(vColor * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 15;
  }
  set(i, p, size, r, g, b) {
    this.pos[i * 3] = p.x;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z;
    this.size[i] = size;
    this.col[i * 3] = r;
    this.col[i * 3 + 1] = g;
    this.col[i * 3 + 2] = b;
  }
  commit() {
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

const hash1 = (x) => {
  const s = Math.sin(x * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export function createAtmosphere(scene, mats, { beacons, lights }) {
  const rng = new RNG(9001);
  const dust = makeDust(rng);
  const shafts = makeShafts(rng);
  const debris = makeDebris(rng, mats);
  const motes = makeMotes(rng);
  scene.add(dust, shafts, debris.group, motes);

  // 信标：灯体 + 光晕
  const glow = new GlowPoints(beacons.length + lights.length, makeGlowTexture(128, 2.4));
  scene.add(glow.points);
  const lampGeo = prep(new THREE.SphereGeometry(1, 8, 6));
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, beacons.length);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  beacons.forEach((bk, i) => {
    dummy.position.copy(bk.pos);
    dummy.scale.setScalar(1.7);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
    lamps.setColorAt(i, c.setRGB(0.02, 0.004, 0.004));
  });
  lamps.frustumCulled = false;
  scene.add(lamps);

  const pointLights = lights.map((l) => {
    const pl = new THREE.PointLight(l.color, l.intensity, 1100, 2);
    pl.position.copy(l.pos);
    scene.add(pl);
    return { pl, base: l.intensity, flicker: l.flicker, glow: l.glow ?? 48, seed: rng.range(0, 100) };
  });

  return {
    dust,
    shafts,
    debris,
    /** 0..1：按画质档位减少大面积半透明层的数量（它们在核显上是最贵的填充） */
    setDetail(k) {
      dust.visible = shafts.visible = motes.visible = k > 0;
      dust.geometry.instanceCount = Math.max(14, Math.round(dust.userData.count * k));
      shafts.geometry.instanceCount = Math.max(4, Math.round(shafts.userData.count * k));
      motes.geometry.setDrawRange(0, Math.round(motes.userData.count * (0.35 + 0.65 * k)));
    },
    update(time, dt, camera, pxScale) {
      dust.material.uniforms.uTime.value = time;
      shafts.material.uniforms.uTime.value = time;
      motes.material.uniforms.uTime.value = time;
      motes.material.uniforms.uPx.value = pxScale.px;
      debris.update(dt);
      glow.mat.uniforms.uScale.value = pxScale.scale;

      beacons.forEach((bk, i) => {
        let k = 0;
        if (bk.kind === 'red') {
          const p = (time + i * 0.37) % 2.6;
          k = p < 0.12 || (p > 0.34 && p < 0.46) ? 1 : 0.02;
        } else if (bk.kind === 'slow') {
          k = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(time * 1.3 + i), 3);
        } else if (bk.kind === 'flicker') {
          k = hash1(Math.floor(time * 18) + i * 7.3) > 0.55 ? 1 : 0.03;
        }
        glow.set(i, bk.pos, 46, 6.5 * k, 0.5 * k, 0.22 * k);
        lamps.setColorAt(i, c.setRGB(0.05 + 7 * k, 0.01 + 0.5 * k, 0.01 + 0.22 * k));
      });
      lamps.instanceColor.needsUpdate = true;

      pointLights.forEach((L, j) => {
        const n = hash1(Math.floor(time * 22) + L.seed * 13.7);
        const drop = hash1(Math.floor(time * 0.7) + L.seed * 3.1) > 0.86 ? 0.15 : 1;
        const k = (1 - L.flicker + L.flicker * n) * drop;
        L.pl.intensity = L.base * k;
        const i = beacons.length + j;
        const col = L.pl.color;
        glow.set(i, L.pl.position, L.glow, col.r * 1.9 * k, col.g * 1.9 * k, col.b * 1.9 * k);
      });
      glow.commit();
    },
  };
}
