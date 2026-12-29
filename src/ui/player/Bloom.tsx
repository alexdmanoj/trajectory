import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** How much fire is in the scene now, 0 (none) to 1. The flight sets it every frame; without fire the bloom costs nothing. */
export const fire = { level: 0 };

const FLAT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

/**
 * A little light spilling round flames, as a camera sees them. The picture is drawn straight to the screen as always (so its edges stay smooth and the
 * sky behind it stays as it is); what is hot in it is then picked out, blurred by the bloom pass at half size and added on top. Bright white paint and
 * clouds are left alone: only strong warm or coloured light counts.
 */
export function Bloom({ strength = 0.42 }: { strength?: number }) {
  const { gl, scene, camera } = useThree();
  const kit = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), composer = new EffectComposer(gl, target);
    composer.renderToScreen = false;
    const hot = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { shot: { value: null } }, vertexShader: FLAT,
      fragmentShader: `uniform sampler2D shot; varying vec2 vUv; void main(){ vec3 c = texture2D(shot, vUv).rgb; float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
        gl_FragColor = vec4(c * smoothstep(0.86, 1.0, hi) * smoothstep(0.1, 0.34, hi - lo), 1.0); }`,
    }), 'none');
    const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), strength, 0.55, 0);
    composer.addPass(hot); composer.addPass(bloom);
    const quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { glow: { value: null }, level: { value: 1 } }, vertexShader: FLAT, fragmentShader: 'uniform sampler2D glow; uniform float level; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(glow, vUv).rgb * level, 0.0); }',
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }));
    return { composer, target, hot, bloom, quad, shot: null as THREE.FramebufferTexture | null, size: new THREE.Vector2() };
  }, [gl, strength]);
  useEffect(() => () => { kit.shot?.dispose(); kit.hot.dispose(); kit.bloom.dispose(); kit.composer.dispose(); (kit.quad.material as THREE.Material).dispose(); kit.quad.dispose(); }, [kit]);
  const warm = useRef(0);
  useFrame(() => {
    if (warm.current === 2) gl.compile(scene, camera); // also what is not in view yet
    gl.render(scene, camera);
    if (fire.level < 0.02 && warm.current++ > 2) return; // run a few times at the start, so that nothing has to be prepared at lift-off
    const s = gl.getDrawingBufferSize(new THREE.Vector2());
    if (!kit.shot || !s.equals(kit.size)) {
      kit.shot?.dispose(); kit.size.copy(s); kit.shot = new THREE.FramebufferTexture(s.x, s.y);
      kit.shot.minFilter = kit.shot.magFilter = THREE.LinearFilter;
      kit.composer.setPixelRatio(1); kit.composer.setSize(Math.max(s.x >> 1, 2), Math.max(s.y >> 1, 2));
    }
    gl.copyFramebufferToTexture(kit.shot);
    kit.hot.uniforms.shot!.value = kit.shot;
    kit.composer.render();
    const m = kit.quad.material as THREE.ShaderMaterial, clear = gl.autoClear;
    m.uniforms.glow!.value = kit.bloom.renderTargetsHorizontal[0]!.texture; m.uniforms.level!.value = Math.min(fire.level, 1);
    gl.setRenderTarget(null); gl.autoClear = false; kit.quad.render(gl); gl.autoClear = clear;
  }, 1);
  return null;
}
