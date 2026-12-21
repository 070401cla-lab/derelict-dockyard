// 后期：HDR 泛光 → ACES 色调映射 + 调色（暗角 / 色散 / 颗粒 / 冷暖分离）
// 色调映射与调色合并成一个通道；低端档位关掉 sanitize，把全屏通道数压到最少
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// 清除非有限值：否则一个 NaN 像素经过泛光模糊会让整屏变黑
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // 用范围比较而不是 isnan：部分着色器编译器会假定不存在 NaN 而把 isnan 优化掉
      float s = c.r + c.g + c.b;
      if (!(s > -1.0e9 && s < 1.0e9)) c = vec3(0.0);
      gl_FragColor = vec4(clamp(c, 0.0, 120.0), 1.0);
    }`,
};

// 色调映射 + 调色合成一个通道
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFade: { value: 1 },
    uExposure: { value: 1 },
    uRes: { value: new THREE.Vector2(1920, 1080) },
    uGrain: { value: 0.05 },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime; uniform float uFade; uniform float uExposure; uniform float uGrain;
    uniform vec2 uRes;
    varying vec2 vUv;

    // ACES Filmic（Stephen Hill 拟合，与 three.js 的 ACESFilmicToneMapping 一致）
    vec3 acesFit(vec3 v){
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 acesFilm(vec3 color){
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= uExposure / 0.6;
      color = inM * color;
      color = acesFit(color);
      color = outM * color;
      return clamp(color, 0.0, 1.0);
    }
    vec3 encodeSRGB(vec3 c){
      return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // 边缘色散
      vec2 off = c * r2 * 0.016;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;

      col = encodeSRGB(acesFilm(max(col, 0.0)));

      // 冷暖分离：暗部偏青，亮部偏暖
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(vec3(0.86, 1.00, 1.14), vec3(1.08, 1.00, 0.90), smoothstep(0.08, 0.62, l));

      // 轻微 S 曲线
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.5);

      // 暗角
      float v = smoothstep(0.92, 0.22, length(c * vec2(1.0, 0.82)));
      col *= mix(0.30, 1.0, v);

      // 胶片颗粒（随亮度衰减）
      float g = hash(vUv * uRes + fract(uTime * 7.31) * 613.0) - 0.5;
      col += g * uGrain * (1.0 - 0.55 * l);

      gl_FragColor = vec4(max(col, 0.0) * uFade, 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  let composer = null;
  let bloom = null;
  let grade = null;
  let samples = -1;
  let sanitize = true;
  let bloomOn = true;
  let bloomScale = 1;
  let w = 2;
  let h = 2;
  let pr = 1;

  const build = (s) => {
    if (composer) {
      composer.dispose();
      if (bloom) bloom.dispose();
    }
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: s });
    composer = new EffectComposer(renderer, rt);
    bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.3, 0.7, 1.0);
    grade = new ShaderPass(GradeShader);
    grade.uniforms.uExposure.value = renderer.toneMappingExposure;
    composer.addPass(new RenderPass(scene, camera));
    if (sanitize) composer.addPass(new ShaderPass(SanitizeShader));
    if (bloomOn) composer.addPass(bloom);
    composer.addPass(grade);
    samples = s;
    apply();
  };

  const apply = () => {
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    bloom.setSize(w * pr * bloomScale, h * pr * bloomScale);
    grade.uniforms.uRes.value.set(w * pr, h * pr);
  };

  return {
    get samples() {
      return samples;
    },
    setSize(width, height, pixelRatio) {
      w = width;
      h = height;
      pr = pixelRatio;
      apply();
    },
    /** 画质档位：MSAA / sanitize / 泛光分辨率；链路变化时重建合成器 */
    setQuality({ samples: s, sanitize: sg, bloomScale: bs, bloom: bo = true }) {
      bloomScale = bs;
      if (s !== samples || sg !== sanitize || bo !== bloomOn) {
        sanitize = sg;
        bloomOn = bo;
        build(s);
      } else {
        apply();
      }
    },
    render(time, fade) {
      grade.uniforms.uTime.value = time;
      grade.uniforms.uFade.value = fade;
      composer.render();
    },
  };
}
