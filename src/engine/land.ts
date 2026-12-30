/**
 * What stands on the ground round a launch site: building outlines from OpenStreetMap, heights of the land, and trees found
 * in the photograph itself. Only for the picture.
 */
export type Pt = [number, number];
export interface Feature { layer: string; props: Record<string, string | number | boolean>; /** one entry per polygon, the outside ring first and then its holes; 0..1 across the tile, y down */ polygons: Pt[][][]; /** the same for lines, such as roads */ lines?: Pt[][] }

/** Reads the polygons of some layers, and the lines of others, from a map tile in the Mapbox Vector Tile format, which OpenFreeMap serves. */
export function readTile(buf: Uint8Array, wanted: string[], lined: string[] = []): Feature[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), text = new TextDecoder();
  let at = 0;
  const varint = () => { let r = 0, m = 1, b; do { b = buf[at++]!; r += (b & 127) * m; m *= 128; } while (b > 127 && at < buf.length); return r; };
  const fields = (end: number, each: (field: number, wire: number) => boolean | void) => {
    while (at < end) {
      const k = varint(), wire = k & 7;
      if (each(k >> 3, wire)) continue;
      if (wire === 0) varint(); else if (wire === 1) at += 8; else if (wire === 2) { const n = varint(); at += n; } else if (wire === 5) at += 4; else throw new Error('This is not a map tile.');
    }
    at = end;
  };
  const block = () => { const n = varint(); return at + n; };
  const str = () => { const end = block(), s = text.decode(buf.subarray(at, end)); at = end; return s; };
  const out: Feature[] = [];
  fields(buf.length, (f, w) => {
    if (f !== 3 || w !== 2) return false;
    const end = block(), keys: string[] = [], values: Array<string | number | boolean> = [], raw: Array<{ tags: number[]; type: number; geo: number[] }> = [];
    let name = '', extent = 4096;
    fields(end, (g) => {
      if (g === 1) name = str();
      else if (g === 5) extent = varint();
      else if (g === 3) keys.push(str());
      else if (g === 4) {
        let v: string | number | boolean = 0;
        fields(block(), (h) => {
          if (h === 1) v = str(); else if (h === 2) { v = view.getFloat32(at, true); at += 4; } else if (h === 3) { v = view.getFloat64(at, true); at += 8; }
          else if (h === 6) { const z = varint(); v = z % 2 ? -(z + 1) / 2 : z / 2; } else if (h === 7) v = varint() === 1; else if (h === 4 || h === 5) v = varint(); else return false;
          return true;
        });
        values.push(v);
      } else if (g === 2) {
        const feat = { tags: [] as number[], type: 0, geo: [] as number[] }, stop = block();
        fields(stop, (h) => {
          if (h === 3) { feat.type = varint(); return true; }
          if (h !== 2 && h !== 4) return false;
          const to = block(), list = h === 2 ? feat.tags : feat.geo;
          while (at < to) list.push(varint());
          return true;
        });
        raw.push(feat);
      } else return false;
      return true;
    });
    const areas = wanted.includes(name), ways = lined.includes(name);
    if (areas || ways) for (const r of raw) {
      if (!(r.type === 3 && areas) && !(r.type === 2 && ways)) continue;
      const props: Feature['props'] = {};
      for (let i = 0; i + 1 < r.tags.length; i += 2) props[keys[r.tags[i]!]!] = values[r.tags[i + 1]!]!;
      out.push(r.type === 3 ? { layer: name, props, polygons: polygons(r.geo, extent) } : { layer: name, props, polygons: [], lines: lines(r.geo, extent) });
    }
    return true;
  });
  return out;
}

/**
 * Whether water on the map is there only now and then: flood basins (many parks and airfields lie in one) and dry lakes, which are also well-known launch
 * sites. They are left as they are in the photograph.
 */
export const mostlyDry = (f: Pick<Feature, 'props'>): boolean => Number(f.props.intermittent ?? 0) === 1;

export const signedArea = (r: Pt[]) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1]; return a / 2; };

function polygons(cmd: number[], extent: number): Pt[][][] {
  const un = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2), out: Pt[][][] = [];
  let x = 0, y = 0, ring: Pt[] = [];
  const close = () => { if (ring.length > 2) { if (signedArea(ring) > 0 || !out.length) out.push([ring]); else out[out.length - 1]!.push(ring); } ring = []; };
  for (let i = 0; i < cmd.length;) {
    const c = cmd[i++]!, id = c & 7, n = Math.floor(c / 8);
    if (id === 7) { close(); continue; }
    for (let k = 0; k < n && i + 1 < cmd.length; k++) { x += un(cmd[i++]!); y += un(cmd[i++]!); if (id === 1) ring = []; ring.push([x / extent, y / extent]); }
  }
  return out;
}

function lines(cmd: number[], extent: number): Pt[][] {
  const un = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2), out: Pt[][] = [];
  let x = 0, y = 0;
  for (let i = 0; i < cmd.length;) {
    const c = cmd[i++]!, id = c & 7, n = Math.floor(c / 8);
    for (let k = 0; k < n && i + 1 < cmd.length && id !== 7; k++) { x += un(cmd[i++]!); y += un(cmd[i++]!); if (id === 1) out.push([]); out[out.length - 1]?.push([x / extent, y / extent]); }
  }
  return out.filter((l) => l.length > 1);
}

export function inside(p: Pt, rings: Pt[][]): boolean {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

export function toSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, 0), 1) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Height in metres from one pixel of a Terrarium height picture. */
export const terrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768;

export const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export interface TreeSpot { /** 0..1 across the picture */ x: number; y: number; /** 0..255 */ colour: [number, number, number]; r: number }
/**
 * Finds trees in an aerial photograph: dark, green and uneven. Lawns and crops are smooth or bright, water and shadow are not
 * green. It is a good guess and not a survey: a tree here may be a bush, and bare winter trees are missed.
 */
export function findTrees(px: Uint8ClampedArray, size: number, cell: number, seed: number): TreeSpot[] {
  const r = seeded(seed), out: TreeSpot[] = [], n = Math.max(1, Math.round(size / cell)), step = size / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const fx = (i + 0.5 + (r() - 0.5) * 0.8) * step, fy = (j + 0.5 + (r() - 0.5) * 0.8) * step, k = r();
    const cx = Math.min(Math.max(Math.floor(fx), 3), size - 4), cy = Math.min(Math.max(Math.floor(fy), 3), size - 4);
    let R = 0, G = 0, B = 0, s = 0, ss = 0;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const q = ((cy + y) * size + cx + x) * 4; R += px[q]! / 9; G += px[q + 1]! / 9; B += px[q + 2]! / 9; }
    const light = 0.3 * R + 0.59 * G + 0.11 * B, green = 2 * G - R - B;
    if (light >= 92 || green <= Math.max(7, light * 0.1)) continue; // most places are ruled out by colour alone
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const q = ((cy + y) * size + cx + x) * 4, l = 0.3 * px[q]! + 0.59 * px[q + 1]! + 0.11 * px[q + 2]!; s += l; ss += l * l; }
    if (Math.sqrt(Math.max(ss / 49 - (s / 49) ** 2, 0)) > 5.5) out.push({ x: fx / size, y: fy / size, colour: [R, G, B], r: k });
  }
  return out;
}
