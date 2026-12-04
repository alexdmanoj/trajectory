import { getEngine } from '../data/engines';
import { groupsOf, type RocketPlan, type RocketSpec } from '../sim/rocket';

const W = 420, H = 540, GROUND = 512;
const FILL = ['#f2f5fb', '#d7deec', '#bcc7de', '#a4b2d2'];

/** A side picture of the rocket as designed: stages in proportion, engines on the bottom, boosters on the sides, fairing on top. Drawn from the numbers, so it changes with them. */
export function RocketSvg({ spec, plan, label }: { spec: RocketSpec; plan: RocketPlan; label?: string }) {
  const d = Math.max(spec.diameter, 0.1);
  const gs = groupsOf(spec);
  const core = gs.filter((g) => !g.boosters);
  const booster = gs.find((g) => g.boosters);
  const fairing = Math.max(d * 2.2, 1.5);
  const nozzle = Math.max(d * 0.35, 0.5);
  const heightM = plan.height + nozzle;
  // pixels per metre: fit the height, but never draw the body narrower than ~26 px or wider than 150 px
  let s = (GROUND - 40) / heightM;
  const extra = booster ? 2 * 0.7 * d : 0;
  s = Math.min(s, 170 / (d + extra));
  if (d * s < 26) s = Math.max(26 / d, s);
  s = Math.min(s, (GROUND - 40) / heightM * 1.0);
  const w = Math.max(d * s, 26);
  const cx = W / 2;
  let y = GROUND - nozzle * s; // top of the lowest engine bells
  const parts: JSX.Element[] = [];

  // booster set: drawn behind
  if (booster) {
    const n = Math.min(Math.max(Math.round(spec.boosters?.boosters ?? 0), 1), 6);
    const len = (core[0] ? plan.stages[0]!.length : 10) * 0.92 * s;
    const bw = Math.max(w * 0.38, 12);
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1, ring = Math.floor(i / 2);
      const x = cx + side * (w / 2 + bw / 2 - 2 + ring * (bw * 0.7)) - bw / 2;
      const top = GROUND - nozzle * s * 0.6 - len;
      parts.push(
        <g key={`b${i}`} opacity={1 - ring * 0.18}>
          <path d={`M${x} ${top + len} V${top + bw * 0.9} Q${x + bw / 2} ${top - bw * 0.7} ${x + bw} ${top + bw * 0.9} V${top + len} Z`} fill="url(#msn-bst)" stroke="#6f7fa6" strokeWidth="0.8" />
          <path d={`M${x + bw * 0.25} ${top + len} l${-bw * 0.12} ${bw * 0.55} h${bw * 0.74} l${-bw * 0.12} ${-bw * 0.55}Z`} fill="#2a3350" />
          <Flame x={x + bw / 2} y={top + len + bw * 0.55} w={bw * 0.5} l={bw * 1.7} />
        </g>,
      );
    }
  }

  // stages from the bottom up
  core.forEach((g, i) => {
    const L = plan.stages[i]!.length * s;
    const e = getEngine(g.engine.id);
    const top = y - L;
    // engines (bells) at the bottom
    const n = Math.min(Math.max(Math.round(g.n), 1), 9);
    const bell = Math.min(Math.max(w / (Math.min(n, 5) + 0.6), 7), 30);
    if (i === 0) {
      for (let k = 0; k < Math.min(n, 5); k++) {
        const bx = cx + (k - (Math.min(n, 5) - 1) / 2) * bell * 1.05;
        parts.push(<g key={`e${i}-${k}`}><path d={`M${bx - bell * 0.22} ${y} L${bx - bell * 0.5} ${y + nozzle * s} L${bx + bell * 0.5} ${y + nozzle * s} L${bx + bell * 0.22} ${y}Z`} fill="#313a58" stroke="#8c9ac0" strokeWidth="0.6" /></g>);
      }
      parts.push(<Flame key="fl" x={cx} y={y + nozzle * s} w={Math.min(w * 0.85, 60)} l={Math.max(26, Math.min(w * 1.7, 90))} />);
    } else {
      parts.push(<path key={`n${i}`} d={`M${cx - w * 0.14} ${y} L${cx - w * 0.3} ${y + Math.min(w * 0.4, 18)} L${cx + w * 0.3} ${y + Math.min(w * 0.4, 18)} L${cx + w * 0.14} ${y}Z`} fill="#313a58" stroke="#8c9ac0" strokeWidth="0.6" />);
    }
    parts.push(
      <g key={`s${i}`}>
        <rect x={cx - w / 2} y={top} width={w} height={L} fill={`url(#msn-st${i % 4})`} stroke="#7684ad" strokeWidth="0.8" />
        <rect x={cx - w / 2} y={top} width={w} height={Math.min(5, L * 0.12)} fill="#2a3350" opacity=".85" />
        <rect x={cx - w / 2} y={top + L - Math.min(5, L * 0.12)} width={w} height={Math.min(5, L * 0.12)} fill="#2a3350" opacity=".85" />
        {L > 40 && w > 30 && <text x={cx} y={top + L / 2 + 4} textAnchor="middle" fontSize={Math.min(13, w / 5)} fill="#26304f" fontWeight="700" letterSpacing="1">{`${i + 1}`}</text>}
        {L > 90 && w > 40 && <text x={cx} y={top + L / 2 + 20} textAnchor="middle" fontSize="9" fill="#46547c">{e.name.split(' ')[0]}</text>}
      </g>,
    );
    y = top;
  });

  // fairing and payload
  const fh = fairing * s;
  parts.push(
    <g key="fair">
      <path d={`M${cx - w / 2} ${y} V${y - fh * 0.35} Q${cx - w / 2} ${y - fh * 0.85} ${cx} ${y - fh} Q${cx + w / 2} ${y - fh * 0.85} ${cx + w / 2} ${y - fh * 0.35} V${y} Z`} fill="url(#msn-fair)" stroke="#7684ad" strokeWidth="0.8" />
      <rect x={cx - w * 0.2} y={y - fh * 0.5} width={w * 0.4} height={fh * 0.22} rx="2" fill="#3d7bff" opacity=".85" />
    </g>,
  );

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label ?? 'Side view of the rocket'} preserveAspectRatio="xMidYMax meet">
      <defs>
        {FILL.map((c, i) => <linearGradient key={i} id={`msn-st${i}`} x1="0" x2="1"><stop offset="0" stopColor="#8f9bbd" /><stop offset=".3" stopColor={c} /><stop offset=".7" stopColor={c} /><stop offset="1" stopColor="#7f8cb0" /></linearGradient>)}
        <linearGradient id="msn-bst" x1="0" x2="1"><stop offset="0" stopColor="#d9d3c4" /><stop offset=".4" stopColor="#fff9ea" /><stop offset="1" stopColor="#a9a392" /></linearGradient>
        <linearGradient id="msn-fair" x1="0" x2="1"><stop offset="0" stopColor="#99a6c8" /><stop offset=".35" stopColor="#f6f8fd" /><stop offset="1" stopColor="#8795b8" /></linearGradient>
        <radialGradient id="msn-flame" cx=".5" cy="0" r="1"><stop offset="0" stopColor="#fff6c8" /><stop offset=".35" stopColor="#ffb02e" /><stop offset="1" stopColor="#fc3d21" stopOpacity="0" /></radialGradient>
      </defs>
      <rect x="0" y={GROUND} width={W} height={H - GROUND} fill="#0b1630" />
      <line x1="0" x2={W} y1={GROUND} y2={GROUND} stroke="#2a4a8a" />
      {parts}
    </svg>
  );
}

function Flame({ x, y, w, l }: { x: number; y: number; w: number; l: number }) {
  return <path d={`M${x - w / 2} ${y} Q${x} ${y + l * 1.1} ${x + w / 2} ${y} Z`} fill="url(#msn-flame)" opacity=".9"><animate attributeName="d" dur="0.18s" repeatCount="indefinite" values={`M${x - w / 2} ${y} Q${x} ${y + l * 1.1} ${x + w / 2} ${y} Z;M${x - w / 2} ${y} Q${x} ${y + l * 0.8} ${x + w / 2} ${y} Z;M${x - w / 2} ${y} Q${x} ${y + l * 1.1} ${x + w / 2} ${y} Z`} /></path>;
}
