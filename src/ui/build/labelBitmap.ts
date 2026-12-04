import { TEXT_RES, type TextBitmap } from '../../engine/stl';

/**
 * Draw a line of text with the browser's own bold font and read the ink back as a map the print file can raise from the body.
 * `heightMm` is the height of a capital letter. Returns null when there is nothing to print (or no canvas, as in a test).
 */
export function renderLabel(text: string, heightMm: number): TextBitmap | null {
  const t = text.trim().slice(0, 40);
  if (!t || typeof document === 'undefined') return null;
  const cap = Math.max(8, Math.round(heightMm / TEXT_RES)), font = Math.round(cap / 0.72);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const face = `700 ${font}px "Segoe UI", system-ui, Arial, sans-serif`;
  ctx.font = face;
  const width = Math.ceil(ctx.measureText(t).width) + 12, height = Math.ceil(font * 1.6);
  canvas.width = width; canvas.height = height;
  ctx.font = face; ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(t, 6, font * 1.15);
  const img = ctx.getImageData(0, 0, width, height).data;
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (img[(y * width + x) * 4 + 3]! > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < x0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = img[((y + y0) * width + (x + x0)) * 4 + 3]! > 127 ? 1 : 0;
  return { w, h, data };
}
