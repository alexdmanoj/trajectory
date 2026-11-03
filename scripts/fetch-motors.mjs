// Build-time script: downloads the motor database from ThrustCurve.org and writes src/data/motors.json.
// Usage: node scripts/fetch-motors.mjs
import { writeFileSync, mkdirSync } from 'node:fs';

const API = 'https://www.thrustcurve.org/api/v1';
const MAKERS = ['Estes', 'Quest', 'AeroTech', 'Cesaroni', 'Loki', 'Apogee'];
const MAX_POINTS = 28;

async function post(path, body) {
  const r = await fetch(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

function downsample(pts) {
  if (pts.length <= MAX_POINTS) return pts;
  const out = [];
  for (let i = 0; i < MAX_POINTS; i++) out.push(pts[Math.round((i * (pts.length - 1)) / (MAX_POINTS - 1))]);
  return out;
}

const all = [];
for (const m of MAKERS) {
  const res = await post('search.json', { manufacturer: m, maxResults: 2000 });
  console.log(m, res.results.length);
  all.push(...res.results);
}

const motors = [];
let done = 0;
async function one(b) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const dl = await (await fetch(`${API}/download.json?motorId=${b.motorId}&data=samples`)).json();
      // ThrustCurve may hold several data files per motor. Pick the one whose total impulse and burn time best match the motor's listed values.
      const impulse = (smp) => { let t = 0; for (let i = 1; i < smp.length; i++) t += ((smp[i].thrust + smp[i - 1].thrust) / 2) * (smp[i].time - smp[i - 1].time); return t; };
      const score = (x) => Math.abs(impulse(x.samples) - b.totImpulseNs) / Math.max(b.totImpulseNs, 0.01) + Math.abs(x.samples[x.samples.length - 1].time - b.burnTimeS) / Math.max(b.burnTimeS, 0.01) - (x.source === 'cert' ? 0.01 : 0);
      const d = (dl.results ?? []).filter((x) => x.samples?.length > 1).sort((p, q) => score(p) - score(q))[0];
      if (!d) return;
      const pts = downsample(d.samples.map((p) => [Number(p.time.toFixed(3)), Number(p.thrust.toFixed(2))]));
      if (pts[0][0] > 0) pts.unshift([0, 0]);
      motors.push({
        id: b.motorId, maker: b.manufacturerAbbrev, name: b.commonName, cls: b.impulseClass, dia: b.diameter, len: b.length,
        type: b.type, avgN: b.avgThrustN, maxN: b.maxThrustN, impNs: b.totImpulseNs, burn: b.burnTimeS,
        totG: b.totalWeightG, propG: b.propWeightG, delays: b.delays ?? '', prop: b.propInfo ?? '', cert: b.certOrg ?? '', oop: b.availability !== 'regular', curve: pts,
      });
      return;
    } catch { /* retry */ }
  }
}
const queue = [...all];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) { await one(queue.shift()); done++; if (done % 50 === 0) process.stdout.write(`
${done}/${all.length}`); }
}));
motors.sort((x, y) => x.maker.localeCompare(y.maker) || x.impNs - y.impNs);
console.log();
mkdirSync('src/data', { recursive: true });
writeFileSync('src/data/motors.json', JSON.stringify({ fetched: new Date().toISOString().slice(0, 10), source: 'thrustcurve.org', motors }));
console.log('wrote', motors.length, 'motors');
