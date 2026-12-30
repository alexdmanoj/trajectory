/** A file made from a design, and what the other program cannot hold, in words for the person. */
export interface ExportFile { text: string; notes: string[] }
export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const num = (v: number | string): string => (typeof v === 'string' ? v : Number.isFinite(v) ? String(+v.toPrecision(10)) : '0');
