// 电影感雾：远处物体不是褪成一片灰，而是朝太阳方向融进暖色逆光，
// 背光方向沉入冷暗 —— 这是整个画面「空气透视」的来源。
import * as THREE from 'three';

/**
 * 数值保护：凹凸贴图在掠射角下会对零向量做 normalize，得到 NaN；
 * 一个 NaN 像素经过泛光模糊就会让整屏变黑。这里把零向量安全化。
 */
export function installNaNGuards() {
  THREE.ShaderChunk.bumpmap_pars_fragment = /* glsl */ `
#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 sx = dFdx( surf_pos.xyz );
		vec3 sy = dFdy( surf_pos.xyz );
		float lx = length( sx );
		float ly = length( sy );
		vec3 vSigmaX = lx > 1e-9 ? sx / lx : vec3( 1.0, 0.0, 0.0 );
		vec3 vSigmaY = ly > 1e-9 ? sy / ly : vec3( 0.0, 1.0, 0.0 );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		vec3 r = abs( fDet ) * surf_norm - vGrad;
		float lr = length( r );
		return lr > 1e-9 ? r / lr : vN;
	}
#endif`;
  // 退化三角形的插值法线可能为零
  THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace(
    'vec3 normal = normalize( vNormal );',
    'vec3 normal = vNormal;\n\tfloat normalLen = length( normal );\n\tnormal = normalLen > 1e-6 ? normal / normalLen : vec3( 0.0, 0.0, 1.0 );'
  );
}

export function installCinematicFog(sunDir, sunColor = [0.34, 0.135, 0.05], power = 6.0, strength = 0.85) {
  const f = (v) => v.toFixed(5);
  const vec = (a) => {
    const c = Array.isArray(a) ? a : [a.x, a.y, a.z];
    return `vec3(${f(c[0])}, ${f(c[1])}, ${f(c[2])})`;
  };
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorldDir;
#endif`;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorldDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogWorldDir;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	vec3 fogDirN = normalize( vFogWorldDir );
	float fogSun = max( dot( fogDirN, ${vec(sunDir)} ), 0.0 );
	vec3 fogTint = mix( fogColor, ${vec(sunColor)}, pow( fogSun, ${power.toFixed(2)} ) * ${strength.toFixed(2)} );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );
#endif`;
}
