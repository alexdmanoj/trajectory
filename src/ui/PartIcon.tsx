import type { ComponentType } from '../engine/model';

const D: Record<ComponentType, string> = {
  nose: 'M1.5 8C5 4.8 9 3.8 14.5 3.8v8.4C9 12.2 5 11.2 1.5 8z',
  tube: 'M2 4.5h12v7H2z',
  transition: 'M2 5.5l12-2v9l-12-2z',
  fins: 'M4 13V3h4l4 10z',
  tubefins: 'M5.2 8a2.6 2.6 0 10.1 0zM10.8 8a2.6 2.6 0 10.1 0z',
  lug: 'M3 6h10v4H3zM3 13.5h10',
  railbutton: 'M4 4h8v3H4zM6.5 7v3h3V7M4 10h8v2.5H4z',
  motor: 'M3 5h8v6H3zM11 6l3-1.2v6.4L11 10',
  innertube: 'M2 3.5h12v9H2zM4.5 6h7v4h-7z',
  ring: 'M8 2.5a5.5 5.5 0 10.1 0zM8 5.8a2.2 2.2 0 10.1 0z',
  mass: 'M4.5 6.5h7l1.5 6.5H3zM6 6.5a2 2 0 114 0',
  parachute: 'M2 7.5C2 4.2 4.7 2 8 2s6 2.2 6 5.5zM2 7.5L8 14l6-6.5M8 7.5V14',
  strapon: 'M5.5 2.5v11M10.5 2.5v11M3.5 4.5l2-2.5 2 2.5M8.5 4.5l2-2.5 2 2.5M3.5 13.5h9',
};

const CAN = 'M4 5v7.5c0 1 1.8 1.7 4 1.7s4-.7 4-1.7V5M4 5c0-1 1.8-1.7 4-1.7S12 4 12 5 10.2 6.7 8 6.7 4 6 4 5zM8 3.3V1.2';
const LANDER = 'M6.5 2h3v9h-3zM6.5 6H3M9.5 6H13M1 5h4M11 5h4M6.5 9L3.5 14M9.5 9l3 5';
const BAY = 'M1.5 4.5h13v7h-13zM4 6.8h4.5v2.4H4zM10.5 7h1.8M10.5 9h1.8M6.2 4.5V2.2';
/** The drawing for a part: some weights have their own. */
const GLIDE: Record<string, string> = { wing: 'M1 9.5l6-4h2l6 4v1.5l-6-1.8H7L1 11zM7 3.5h2v9H7z', tail: 'M3 11.5l4-2.5V3h2v6l4 2.5v1.3l-4-1H7l-4 1z', fin: 'M2 6h12v2.5H2zM10 6l2.5-4H14v4z', pod: 'M2 4.5C3.5 3 5 2.8 7 2.8h6v3.6H7C5 6.4 3.5 6 2 4.5zM8 6.4v3M1.5 9.5h13v1.6h-13z' };
export const iconOf = (type: string, kind?: string): string => (kind && kind in GLIDE && (type === 'fins' || type === 'strapon') ? kind : type === 'mass' && (kind === 'cansat' || kind === 'lander' || kind === 'ebay') ? kind : type);
/** A small line drawing of each kind of part, for the parts list. */
export function PartIcon({ type }: { type: string }) {
  return (
    <svg className="part-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={D[type as ComponentType] ?? GLIDE[type] ?? (type === 'cansat' ? CAN : type === 'lander' ? LANDER : type === 'ebay' ? BAY : D.tube)} />
    </svg>
  );
}
