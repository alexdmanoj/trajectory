import * as THREE from 'three';
import { SUN } from '../../lifelike';

/**
 * One sun, one sky and one set of shadows for everything in the realistic flight view. The materials made by `litMaterial` all read these same
 * values, so the ground, the trees and the houses always agree with each other and with the sky.
 */
const blank = (r: number, g = r, b = r, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };
export const NOTHING = blank(0), WHITE = blank(255);
/** Stands in for a shadow picture before there is one: nothing is in the shade. */
const open = () => { const d = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; return d; };

export const lamp = {
  /** the way to the light that throws the shadows: the sun, or after dark the moon */ sunDir: { value: SUN },
  /** light on a surface that faces the sun, and on level ground from the open sky and from the ground below */
  sunCol: { value: new THREE.Vector3(3, 2.9, 2.7) }, /** the sun some 9.5 km up, above the clouds: stronger, and still there when it has just set down here */ highCol: { value: new THREE.Vector3(3, 2.95, 2.9) }, skyUp: { value: new THREE.Vector3(0.5, 0.6, 0.8) }, /** the same for what is part of the sky, which is darker at night than the ground could be shown */ skyOwn: { value: new THREE.Vector3(0.5, 0.6, 0.8) }, skyDown: { value: new THREE.Vector3(0.2, 0.2, 0.15) },
  cloudMap: { value: WHITE as THREE.Texture }, cloudSpan: { value: 16000 }, /** where the middle of the cloud shadow picture is */ cloudAt: { value: new THREE.Vector2() },
  shadeA: { value: null as THREE.DepthTexture | null }, shadeB: { value: null as THREE.DepthTexture | null }, shadeC: { value: null as THREE.DepthTexture | null },
  shadeMA: { value: new THREE.Matrix4() }, shadeMB: { value: new THREE.Matrix4() }, shadeMC: { value: new THREE.Matrix4() }, shaded: { value: 0 }, shadeTexel: { value: 1 / 2048 }, /** how much land each shadow picture covers, m */ shadeSpan: { value: new THREE.Vector2(420, 6800) },
  skyMap: { value: NOTHING as THREE.Texture }, skyDip: { value: 0 },
  flameAt: { value: new THREE.Vector4(0, 0, 0, 0) }, flameCol: { value: new THREE.Vector3() },
  /** the work light at the pad after dark, and how dark it is, 0 to 1 */ postAt: { value: new THREE.Vector3() }, postCol: { value: new THREE.Vector3() }, night: { value: 0 },
  /** fog on the ground: how much of it the sun has to get through, and how deep it lies, m */ fogUp: { value: 0 }, fogDeep: { value: 140 },
  wind: { value: new THREE.Vector3(1, 0, 0) }, time: { value: 0 },
};
const none = open();
for (const k of ['shadeA', 'shadeB', 'shadeC'] as const) lamp[k].value = none;

const NOON = SUN.clone();
/** Puts the sun back where the simple view has it. */
export const resetSun = () => { SUN.copy(NOON); };

/** For smoke and fire, which are drawn both in the simple view (as they are) and in the realistic one (lit by the day, and brighter than white). */
export const mood = { day: { value: new THREE.Vector3(1, 1, 1) }, hot: { value: 1 } };

/**
 * Smoke and fire leave no distance behind, so the realistic view would fade them with the air and fog up to whatever stands behind them. They mark the
 * dots they cover instead: over something solid, where the fourth number of the picture is 1, they take it down towards -1.
 */
export const wisps = {
  on: false, all: new Set<THREE.Material>(),
  /** `m` lays its colour over what is there, as set by its own blending or in the usual way. */
  add<T extends THREE.Material>(m: T): T {
    if (m.blending !== THREE.CustomBlending) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; }
    m.blendEquation = THREE.AddEquation; this.all.add(m); m.addEventListener('dispose', () => this.all.delete(m)); this.mark(m); return m;
  },
  mark(m: THREE.Material) { m.blendEquationAlpha = this.on ? THREE.ReverseSubtractEquation : THREE.AddEquation; },
  turn(on: boolean) { this.on = on; this.all.forEach((m) => this.mark(m)); },
};

/** How much of the sun gets to one spot past clouds and fog, for things that are lit as a whole, such as the rocket. */
export const sunlit = { at: (_p: THREE.Vector3) => 1 };

/** The colour of the sky in any direction, from the picture `sky.ts` paints of it. */
export const SKY_AT = /* glsl */ `
  uniform sampler2D skyMap; uniform float skyDip;
  vec3 skyAt(vec3 d) {
    float a = atan(d.z, d.x + 1e-6) / 6.2831853 + 0.5, e = asin(clamp(d.y, -1.0, 1.0));
    float v = e > skyDip ? 0.5 + 0.5 * max(sqrt((e - skyDip) / (1.5707963 - skyDip)), 0.006) : 0.5 - 0.5 * max(sqrt((skyDip - e) / (1.5707963 + skyDip)), 0.006);
    return textureLod(skyMap, vec2(a, v), 0.0).rgb;
  }
  /** The same without the edges between the dots of the picture, for the sky itself. */
  vec3 skySoft(vec3 d) {
    vec2 size = vec2(textureSize(skyMap, 0)); float a = atan(d.z, d.x + 1e-6) / 6.2831853 + 0.5, e = asin(clamp(d.y, -1.0, 1.0));
    vec3 plain = skyAt(d); bool low = e < skyDip + 0.02;
    vec2 q = vec2(a, 0.5 + 0.5 * sqrt(max(e - skyDip, 0.0) / (1.5707963 - skyDip))) * size - 0.5, i = floor(q), f = q - i, g = 1.0 - f;
    vec2 w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3, s0 = w0 + w1, s1 = w2 + w3, p0 = (i - 0.5 + w1 / s0) / size, p1 = (i + 1.5 + w3 / s1) / size; p1.y = min(p1.y, 1.0 - 0.5 / size.y);
    vec3 soft = (textureLod(skyMap, p0, 0.0).rgb * s0.x + textureLod(skyMap, vec2(p1.x, p0.y), 0.0).rgb * s1.x) * s0.y + (textureLod(skyMap, vec2(p0.x, p1.y), 0.0).rgb * s0.x + textureLod(skyMap, p1, 0.0).rgb * s1.x) * s1.y;
    return low ? plain : soft;
  }`;

/** `spin` turns the pattern of the shadow look-ups from dot to dot, which hides that there are only four of them. */
export const SHADE = (spin: string) => /* glsl */ `
  uniform float fogUp, fogDeep; uniform sampler2D cloudMap; uniform float cloudSpan, shaded, shadeTexel; uniform vec2 cloudAt, shadeSpan;
  uniform highp sampler2DShadow shadeA, shadeB, shadeC; uniform mat4 shadeMA, shadeMB, shadeMC;
  float shadeTaps(highp sampler2DShadow m, vec3 q, float wide) {
    float a = ${spin}, c = cos(a) * wide * shadeTexel, s = sin(a) * wide * shadeTexel;
    return 0.25 * (texture(m, q + vec3(c, s, 0.0)) + texture(m, q + vec3(-s, c, 0.0)) + texture(m, q + vec3(-c, -s, 0.0) * 0.55) + texture(m, q + vec3(s, -c, 0.0) * 0.55));
  }
  bool inBox(vec3 q) { vec3 k = abs(q - 0.5); return max(k.x, k.y) < 0.492 && k.z < 0.5; }
  float cloudShade(vec3 p) { vec2 c = (p.xz - sunDir.xz * (p.y / max(sunDir.y, 0.05)) - cloudAt) / cloudSpan; float e = smoothstep(0.5, 0.42, max(abs(c.x), abs(c.y))); return mix(0.8, textureLod(cloudMap, c + 0.5, 0.0).r, e); }
  /** How much of the sun reaches a place: past the clouds, the trees, the houses and the hills. */
  float sunlight(vec3 p, vec3 n, float lift) {
    float s = cloudShade(p) * exp(-fogUp * exp(-max(p.y, -60.0) / fogDeep));
    if (shaded < 0.5) return s;
    // the flatter the light, the further one dot of the shadow picture reaches over the surface
    float c = max(dot(n, sunDir), 0.09), slope = sqrt(1.0 - c * c) / c, d1 = shadeSpan.x * shadeTexel, d2 = shadeSpan.y * shadeTexel;
    vec3 near = p + n * 0.08 + sunDir * (lift + d1 * 2.2 * slope), q = (shadeMA * vec4(near, 1.0)).xyz;
    if (inBox(q)) return s * shadeTaps(shadeA, q, 1.6);
    q = (shadeMB * vec4(near, 1.0)).xyz;
    if (inBox(q)) return s * shadeTaps(shadeB, q, 1.6);
    q = (shadeMC * vec4(p + n * 1.0 + sunDir * (lift + d2 * (0.6 + 1.9 * slope)), 1.0)).xyz;
    if (inBox(q)) return s * shadeTaps(shadeC, q, 1.2);
    return s;
  }`;
const LIGHT = `
  uniform vec3 sunDir, sunCol, skyUp, skyDown, flameCol, postAt, postCol; uniform vec4 flameAt; uniform float night; varying vec3 vWorldAt; varying vec3 vWorldN;`;

export interface Hooks { /** small pieces only: their depth is worked out at the corners, so that the graphics card can skip what is hidden without shading it */ small?: boolean; /** looks the shadows up at the corners only: for things in many layers, such as grass, where every dot counts */ coarse?: boolean; vertexTop?: string; /** sets `transformed` and may change `objectN` */ vertex?: string; top?: string; /** works on `diffuseColor` */ albedo?: string; /** works on `N` (world) and `shade` (light in corners, 0 to 1) */ normal?: string; /** adds to `lit` */ after?: string; /** leaves let light through */ leaf?: boolean; /** how far towards the sun its own shadow is looked up, m */ lift?: number; uniforms?: Record<string, { value: unknown }> }

/** A MeshStandardMaterial lit by `lamp` alone: a matt surface in sun and sky, with the shared shadows, and nothing else to pay for. */
export function litMaterial(key: string, params: THREE.MeshStandardMaterialParameters, h: Hooks = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...params });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, lamp, h.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorldAt; varying vec3 vWorldN; uniform float time; uniform vec3 wind, sunDir;\n${h.coarse ? `varying float vSunny; ${SHADE('0.6')}` : ''}\n${h.vertexTop ?? ''}`)
      .replace('#include <begin_vertex>', `vec3 objectN = normal;\n#include <begin_vertex>\n${h.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 atW = vec4(transformed, 1.0); vec3 nW = objectN;
        #ifdef USE_INSTANCING
          atW = instanceMatrix * atW; nW = mat3(instanceMatrix) * (nW / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)));
        #endif
        vWorldAt = (modelMatrix * atW).xyz; vWorldN = mat3(modelMatrix) * nW;
        ${h.coarse ? `vSunny = sunlight(vWorldAt, vec3(0.0, 1.0, 0.0), ${(h.lift ?? 0).toFixed(2)});` : ''}`);
    if (h.small) {
      s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_pars_vertex>', '#ifdef USE_LOGDEPTHBUF\nuniform float logDepthBufFC;\n#endif').replace('#include <logdepthbuf_vertex>', '#ifdef USE_LOGDEPTHBUF\ngl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;\n#endif');
      s.fragmentShader = s.fragmentShader.replace('#include <logdepthbuf_pars_fragment>', '').replace('#include <logdepthbuf_fragment>', '');
    } else {
      // at the edge of the far ground the way to it can come out below nothing, which would put it right before the eye, without air or fog
      s.fragmentShader = s.fragmentShader.replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n#ifdef USE_LOGDEPTHBUF\nif (!(vFragDepth > 0.0)) gl_FragDepth = 0.95;\n#endif');
    }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${LIGHT}\n${h.coarse ? 'varying float vSunny;' : SHADE('6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))')}\n${h.top ?? ''}`)
      .replace('#include <map_fragment>', h.albedo ?? '#include <map_fragment>')
      .replace('#include <lights_physical_fragment>', '').replace('#include <lights_fragment_maps>', '').replace('#include <lights_fragment_end>', '')
      .replace('#include <lights_fragment_begin>', `
        vec3 N = normalize(vWorldN), toEye = normalize(cameraPosition - vWorldAt); float shade = 1.0; vec3 lit = vec3(0.0);
        ${params.side === THREE.DoubleSide && !h.leaf ? 'if (dot(N, toEye) < 0.0) N = -N;' : ''}
        ${h.normal ?? ''}
        float sunny = ${h.coarse ? 'vSunny' : `sunlight(vWorldAt, normalize(vWorldN), ${(h.lift ?? 0).toFixed(2)})`}, facing = dot(N, sunDir);
        ${h.leaf ? 'float direct = max((facing + 0.32) / 1.32, 0.0) * mix(0.55, 1.0, shade) + 0.5 * pow(max(dot(toEye, -sunDir), 0.0), 3.0) * shade;' : 'float direct = max(facing, 0.0);'}
        vec3 fireway = flameAt.xyz - vWorldAt; float fireD = dot(fireway, fireway);
        lit += diffuseColor.rgb * RECIPROCAL_PI * (sunCol * direct * sunny + mix(skyDown, skyUp, 0.5 + 0.5 * N.y) * shade + flameCol * flameAt.w * max(dot(N, fireway) / sqrt(fireD + 1e-4), 0.0) / (fireD + 0.02));
        if (night > 0.01) { vec3 postway = postAt - vWorldAt; float postD = dot(postway, postway) + 0.05; lit += diffuseColor.rgb * RECIPROCAL_PI * postCol * (0.15 + 0.85 * max(dot(N, postway) / sqrt(postD), 0.0)) / postD; }
        ${h.after ?? ''}
        reflectedLight.directDiffuse = lit;`);
  };
  m.customProgramCacheKey = () => `lit-${key}`;
  return m;
}
