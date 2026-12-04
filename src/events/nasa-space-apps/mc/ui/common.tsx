import type { ReactNode } from 'react';
import { BODIES, type BodyId } from '../data/bodies';

export const fmt = (v: number, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
export const money = (v: number) => (v >= 100 ? `$${fmt(v)}M` : v >= 10 ? `$${fmt(v, 1)}M` : `$${fmt(v, 2)}M`);
export const mass = (kg: number) => (kg >= 100_000 ? `${fmt(kg / 1000)} t` : kg >= 1000 ? `${fmt(kg / 1000, 1)} t` : `${fmt(kg, kg < 10 ? 1 : 0)} kg`);
export const km = (m: number) => (!isFinite(m) ? 'escape' : Math.abs(m) >= 10_000 ? `${fmt(m / 1000)} km` : `${fmt(m / 1000, 1)} km`);
export const ms = (v: number) => `${fmt(v)} m/s`;
export const kn = (n: number) => (n >= 1e6 ? `${fmt(n / 1e6, 2)} MN` : `${fmt(n / 1000, n >= 1e4 ? 0 : 1)} kN`);

export function Stars({ n, of = 3, big = false }: { n: number; of?: number; big?: boolean }) {
  return <span className={big ? 'msn-bigstars' : 'msn-stars-row'} aria-label={`${n} of ${of} stars`}>{Array.from({ length: of }, (_, i) => <span key={i} className={i < n ? 'on msn-star' : 'off'}>★</span>)}</span>;
}

const WORLD_BG: Record<BodyId, string> = {
  earth: 'radial-gradient(circle at 32% 28%, #7fb0ff, #2f6bd1 45%, #123a86 100%)',
  moon: 'radial-gradient(circle at 32% 28%, #e6e6e8, #a8a8ab 50%, #55555a 100%)',
  mars: 'radial-gradient(circle at 32% 28%, #f0a07a, #c4623a 50%, #70301c 100%)',
};
export const World = ({ id }: { id: BodyId }) => <span className="msn-world" style={{ background: WORLD_BG[id] }} title={BODIES[id].name} aria-hidden="true" />;

export function Field({ label, value, children, hint }: { label: string; value?: ReactNode; children: ReactNode; hint?: string }) {
  return <label className="f" title={hint}><span className="row"><span>{label}</span>{value !== undefined && <b>{value}</b>}</span>{children}</label>;
}

export function Meter({ value, max, tone, mark }: { value: number; max: number; tone?: 'ok' | 'bad' | 'warn'; mark?: number }) {
  const w = Math.min(Math.max(value / (max || 1), 0), 1) * 100;
  return <div className={`msn-bar ${tone ?? ''}`} role="meter" aria-valuenow={Math.round(value)} aria-valuemax={Math.round(max)}><i style={{ width: `${w}%` }} />{mark !== undefined && <span className="msn-mark" style={{ left: `${Math.min(Math.max(mark / (max || 1), 0), 1) * 100}%` }} />}</div>;
}
