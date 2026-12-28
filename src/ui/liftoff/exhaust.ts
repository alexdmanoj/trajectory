/** Rocket exhaust that fills the screen from the bottom and clears again, drawn by the graphics card at a reduced size (smoke has no sharp edges to lose). */
const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
const FRAGMENT = `
precision highp float;
uniform vec2 res; uniform float time, tail, rise, clear, heat; uniform vec3 lit, shade;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// one layer of round puffs: the height of the nearest ball
float puffs(vec2 p) {
  vec2 i = floor(p), f = fract(p); float near = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = vec2(hash(i + g), hash(i + g + 31.7)), d = g + 0.15 + 0.7 * o - f;
    near = min(near, dot(d, d));
  }
  return max(0.0, 1.0 - near);
}
// big puffs with smaller ones on them, the way thick exhaust folds over itself
float billow(vec2 p) {
  return puffs(p) * 0.56 + puffs(p * 2.1 + 4.7) * 0.27 + puffs(p * 4.3 + 9.2) * 0.12 + noise(p * 9.0) * 0.05;
}
void main() {
  vec2 p = gl_FragCoord.xy / res.y; float x = p.x - 0.5 * res.x / res.y, y = p.y, wide = 0.5 * res.x / res.y;
  // the smoke swells outwards from the middle and climbs
  vec2 q = vec2(x * (1.0 - time * 0.2), y - time * 0.3) * 3.3 + 40.0;
  q += (vec2(noise(q * 0.9 + time * 0.7), noise(q * 0.9 + 7.7 - time * 0.6)) - 0.5) * 0.55;
  float b = billow(q), b2 = billow(q + vec2(-0.1, 0.16));
  // the jet under the tail, and the cloud it throws up from the bottom edge
  float below = tail - y;
  float jet = below > 0.0 ? 0.018 + below * 0.2 + max(0.0, below - 0.3) * 0.25 - abs(x) : -1.0;
  float bank = rise * 1.75 - y - 0.42 * rise * (1.0 - rise) * 4.0 * pow(abs(x) / wide, 1.6) - 0.22;
  float inside = max(jet * 2.2, bank);
  float a = smoothstep(0.0, 0.2, inside + (b - 0.66) * 0.7);
  // it thins from the top down, in holes that grow
  a *= 1.0 - smoothstep(0.0, 0.42, clear * 1.75 - 0.32 + (y - 0.5) * 0.34 - (b - 0.45) * 1.1);
  float light = clamp(0.6 + (b - b2) * 1.5 + (b - 0.66) * 1.1, 0.0, 1.0);
  vec3 c = mix(shade, lit, light);
  // fire lights the smoke from inside
  float glow = heat * exp(-(x * x * 26.0 + pow(max(0.0, abs(below - 0.12) - 0.1), 2.0) * 14.0));
  c = mix(c, vec3(1.0, 0.62, 0.26), clamp(glow * (0.35 + 0.8 * b), 0.0, 0.9));
  // the flame, with the shock diamonds a supersonic jet has
  float fl = 0.34, k = below / fl;
  if (k > 0.0 && k < 1.0) {
    float w = 0.0175 * (1.0 - k * k) * (1.0 + 0.22 * sin(k * 34.0)) + 0.002;
    float core = smoothstep(w, w * 0.35, abs(x)), halo = smoothstep(w * 3.2, 0.0, abs(x));
    float diamond = pow(max(0.0, cos(k * 34.0)), 6.0) * (1.0 - k) * smoothstep(w * 0.8, 0.0, abs(x));
    vec3 f = mix(vec3(1.0, 0.5, 0.14), vec3(1.0, 0.86, 0.6), core) + diamond * 0.5;
    float fa = clamp(core * (1.0 - k * 0.5) + halo * 0.55 * (1.0 - k), 0.0, 1.0) * heat;
    c = mix(c, f, fa); a = max(a, fa);
  }
  c += (hash(gl_FragCoord.xy + time) - 0.5) * 0.012;
  gl_FragColor = vec4(c * a, a);
}`;

export interface Puff {
  /** Seconds, for the rolling. */ time: number;
  /** Height of the rocket's tail: 0 = bottom of the screen, 1 = top. */ tail: number;
  /** 0 = no cloud, 1 = everything covered. */ rise: number;
  /** 0 = thick, 1 = gone. */ clear: number;
  /** Brightness of the fire. */ heat: number;
  dark: boolean;
}

export class Exhaust {
  private at: Record<string, WebGLUniformLocation | null> = {};
  static on(canvas: HTMLCanvasElement): Exhaust | null {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    if (!gl) return null;
    try { return new Exhaust(canvas, gl); } catch { return null; }
  }
  private constructor(private canvas: HTMLCanvasElement, private gl: WebGLRenderingContext) {
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('exhaust');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['res', 'time', 'tail', 'rise', 'clear', 'heat', 'lit', 'shade']) this.at[n] = gl.getUniformLocation(program, n);
  }
  /** At most about 400,000 dots, whatever the screen. */
  resize(w: number, h: number) {
    const s = Math.min(0.8, Math.sqrt(400000 / (w * h)));
    this.canvas.width = Math.round(w * s); this.canvas.height = Math.round(h * s);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }
  draw(p: Puff) {
    const { gl, at } = this;
    gl.uniform2f(at.res!, this.canvas.width, this.canvas.height);
    for (const n of ['time', 'tail', 'rise', 'clear', 'heat'] as const) gl.uniform1f(at[n]!, p[n]);
    if (p.dark) { gl.uniform3f(at.lit!, 0.42, 0.48, 0.58); gl.uniform3f(at.shade!, 0.06, 0.09, 0.15); }
    else { gl.uniform3f(at.lit!, 1, 1, 1); gl.uniform3f(at.shade!, 0.62, 0.67, 0.75); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
