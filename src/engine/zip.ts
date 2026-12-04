/** A zip file with the files stored as they are (no compression: STL files are already dense). Enough for people to unpack with any tool. */

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
  const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n, true);
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data);
    const head = new Uint8Array(30 + name.length), h = new DataView(head.buffer);
    u32(h, 0, 0x04034b50); u16(h, 4, 20); u16(h, 6, 0x0800); u16(h, 8, 0); u16(h, 10, 0); u16(h, 12, 0x21);
    u32(h, 14, crc); u32(h, 18, f.data.length); u32(h, 22, f.data.length); u16(h, 26, name.length); u16(h, 28, 0);
    head.set(name, 30);
    const rec = new Uint8Array(46 + name.length), r = new DataView(rec.buffer);
    u32(r, 0, 0x02014b50); u16(r, 4, 20); u16(r, 6, 20); u16(r, 8, 0x0800); u16(r, 10, 0); u16(r, 12, 0); u16(r, 14, 0x21);
    u32(r, 16, crc); u32(r, 20, f.data.length); u32(r, 24, f.data.length); u16(r, 28, name.length); u32(r, 42, offset);
    rec.set(name, 46);
    chunks.push(head, f.data); central.push(rec);
    offset += head.length + f.data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  u32(e, 0, 0x06054b50); u16(e, 8, files.length); u16(e, 10, files.length); u32(e, 12, size); u32(e, 16, offset);
  const all = [...chunks, ...central, end], out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let o = 0; for (const c of all) { out.set(c, o); o += c.length; }
  return out;
}
