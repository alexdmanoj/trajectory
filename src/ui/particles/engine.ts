/**
 * Particles that travel from one picture to another, moved entirely by the graphics card so tens of thousands stay
 * smooth. Used for the equations on the home page.
 */
export interface Cloud {
  n: number;
  /** x, y pairs in CSS pixels. */
  at: Float32Array;
  /** r, g, b, a per particle. */
  color: Uint8Array;
}

export interface Look {
  /** 0 = first picture, 1 = second. */
  p: number;
  /** Seconds, for the drifting. */
  time: number;
  /** Side of a particle at rest, CSS px. */
  size: number;
  /** How far particles stray on the way, px. */
  swirl: number;
  /** Constant drifting, px. */
  drift: number;
  /** 0 = all leave together, 1 = strongly one after another. */
  stagger: number;
  /** 'in' speeds up, 'out' slows down, 'both' does both: two journeys joined end to end look like one. */
  ease: 'in' | 'out' | 'both';
  /** How far each particle has been knocked from its place: x, y pairs, px. */
  off?: Float32Array;
  /** The colour they glow on the way, 0 to 1. */
  spark: [number, number, number];
}

const VERTEX = `
attribute vec2 a; attribute vec2 b; attribute vec4 ca; attribute vec4 cb; attribute float s; attribute vec2 o;
uniform vec2 res; uniform float p, time, size, swirl, drift, stagger, ease, dpr; uniform vec3 spark;
varying vec4 c;
void main() {
  float k = clamp(p * (1.0 + stagger) - s * stagger, 0.0, 1.0);
  float e = ease < 0.5 ? k * k : ease < 1.5 ? 1.0 - (1.0 - k) * (1.0 - k) * (1.0 - k) : k * k * (3.0 - 2.0 * k);
  float mid = sin(3.14159 * e);
  vec2 q = mix(a, b, e);
  vec2 flow = vec2(sin(q.y * 0.011 + s * 9.0 + time * 0.9) + 0.5 * sin(q.y * 0.031 - time * 1.3 + s * 21.0),
                   cos(q.x * 0.009 + s * 7.0 + time * 0.8) + 0.5 * cos(q.x * 0.027 + time * 1.1 + s * 17.0));
  q += flow * (mid * swirl * (0.35 + 0.9 * s) + drift);
  q += o;
  gl_Position = vec4(q.x / res.x * 2.0 - 1.0, 1.0 - q.y / res.y * 2.0, 0.0, 1.0);
  gl_PointSize = (size * dpr * mix(1.0, 0.62, mid)) * (1.0 + mid * 1.1) * (1.0 + 0.5 * smoothstep(2.0, 40.0, length(o)));
  c = mix(ca, cb, e);
  c.rgb = mix(c.rgb, spark, mid * (0.25 + 0.6 * fract(s * 13.0)));
}`;
const FRAGMENT = `precision mediump float; varying vec4 c; void main() { gl_FragColor = vec4(c.rgb * c.a, c.a); }`;

export class Particles {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private buffers: Record<'a' | 'b' | 'ca' | 'cb' | 's' | 'o', WebGLBuffer>;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private n = 0;
  /** Where the particles are in the first and in the second picture. */
  from: Float32Array = new Float32Array(0);
  to: Float32Array = new Float32Array(0);
  private dpr = 1;
  private w = 1;
  private h = 1;

  /** Null when this browser or computer can't do it; callers then simply go without. */
  static on(canvas: HTMLCanvasElement): Particles | null {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    try { return new Particles(canvas, gl); } catch { return null; }
  }

  private constructor(private canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('particles');
    this.program = program;
    gl.useProgram(program);
    for (const name of ['res', 'p', 'time', 'size', 'swirl', 'drift', 'stagger', 'ease', 'dpr', 'spark']) this.at[name] = gl.getUniformLocation(program, name);
    this.buffers = { a: gl.createBuffer()!, b: gl.createBuffer()!, ca: gl.createBuffer()!, cb: gl.createBuffer()!, s: gl.createBuffer()!, o: gl.createBuffer()! };
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(w: number, h: number, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    this.w = w; this.h = h; this.dpr = dpr;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.gl.viewport(0, 0, W, H);
  }

  /** The two pictures. Where one has fewer particles, some of them travel in pairs. */
  journey(from: Cloud, to: Cloud) {
    const n = (this.n = from.n && to.n ? Math.max(from.n, to.n) : 0);
    if (!n) return;
    // both run from left to right, so particle i of one picture goes to about the same place in the next
    const spread = (c: Cloud) => {
      if (c.n === n) return c;
      const at = new Float32Array(n * 2), color = new Uint8Array(n * 4), from = new Uint32Array(c.color.buffer), to = new Uint32Array(color.buffer);
      for (let i = 0; i < n; i++) { const j = Math.floor((i * c.n) / n); at[i * 2] = c.at[j * 2]!; at[i * 2 + 1] = c.at[j * 2 + 1]!; to[i] = from[j]!; }
      return { n, at, color };
    };
    const A = spread(from), B = spread(to), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) seed[i] = 0.72 * (i / n) + 0.28 * ((i * 0.61803398875) % 1); // the left leaves first, each a little on its own
    this.from = A.at; this.to = B.at;
    const { gl, buffers } = this;
    const fill = (name: 'a' | 'b' | 'ca' | 'cb' | 's', data: ArrayBufferView, size: number, type: number, norm: boolean) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[name]); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      const loc = gl.getAttribLocation(this.program, name);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
    };
    fill('a', A.at, 2, gl.FLOAT, false); fill('b', B.at, 2, gl.FLOAT, false);
    fill('ca', A.color, 4, gl.UNSIGNED_BYTE, true); fill('cb', B.color, 4, gl.UNSIGNED_BYTE, true);
    fill('s', seed, 1, gl.FLOAT, false);
  }

  draw(l: Look) {
    const { gl, at } = this;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.n) return;
    gl.uniform2f(at.res!, this.w, this.h); gl.uniform1f(at.dpr!, this.dpr);
    gl.uniform1f(at.p!, l.p); gl.uniform1f(at.time!, l.time); gl.uniform1f(at.size!, l.size);
    gl.uniform1f(at.swirl!, l.swirl); gl.uniform1f(at.drift!, l.drift); gl.uniform1f(at.stagger!, l.stagger);
    gl.uniform1f(at.ease!, l.ease === 'in' ? 0 : l.ease === 'out' ? 1 : 2);
    gl.uniform3f(at.spark!, ...l.spark);
    const o = gl.getAttribLocation(this.program, 'o');
    if (l.off?.length === this.n * 2) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.o); gl.bufferData(gl.ARRAY_BUFFER, l.off, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(o); gl.vertexAttribPointer(o, 2, gl.FLOAT, false, 0, 0);
    } else { gl.disableVertexAttribArray(o); gl.vertexAttrib2f(o, 0, 0); }
    gl.drawArrays(gl.POINTS, 0, this.n);
  }

  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

/**
 * Particles for every spot of a picture that isn't see-through, `step` pixels apart, from left to right with some scatter.
 * `most` caps the number by widening the step.
 */
export function cloudFrom(ctx: CanvasRenderingContext2D, w: number, h: number, step: number, most: number): Cloud & { step: number } {
  const data = ctx.getImageData(0, 0, w, h).data, px = new Uint32Array(data.buffer);
  const spots = (gap: number) => {
    const out: number[] = [];
    for (let y = gap >> 1; y < h; y += gap) for (let x = gap >> 1; x < w; x += gap) if (px[y * w + x]! >>> 24 > 90) out.push(y * w + x);
    return out;
  };
  let list = spots(step);
  while (list.length > most) { step++; list = spots(step); }
  const n = list.length, key = new Float32Array(n), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) { key[i] = (list[i]! % w) + ((i * 0.7548776662) % 1) * w * 0.14; order[i] = i; }
  order.sort((a, b) => key[a]! - key[b]!);
  const at = new Float32Array(n * 2), color = new Uint32Array(n);
  for (let i = 0; i < n; i++) { const s = list[order[i]!]!; at[i * 2] = s % w; at[i * 2 + 1] = Math.floor(s / w); color[i] = px[s]!; }
  return { n, at, color: new Uint8Array(color.buffer), step };
}
