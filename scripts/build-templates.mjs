// Build-time script: optimizes one template rocket for every motor in src/data/motors.json (Max altitude mode, default
// safety constraints) and writes src/data/templates.json. Other modes are computed on demand in the app.
// Usage: node scripts/build-templates.mjs
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';

const shards = Math.max(1, Math.min(cpus().length - 1, 8));
const dir = mkdtempSync(join(tmpdir(), 'liftoff-templates-'));
const t0 = Date.now();
const jobs = Array.from({ length: shards }, (_, i) => new Promise((resolve, reject) => {
  const out = join(dir, `shard${i}.json`);
  const p = execFile(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite-node', 'scripts/template-shard.ts', String(i), String(shards), out], { shell: process.platform === 'win32', maxBuffer: 1 << 26 }, (err) => (err ? reject(err) : resolve(out)));
  p.stdout?.on('data', (d) => process.stdout.write(String(d)));
}));
const files = await Promise.all(jobs);
const all = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
const order = new Map(JSON.parse(readFileSync('src/data/motors.json', 'utf8')).motors.map((m, i) => [m.id, i]));
all.sort((a, b) => order.get(a.motorId) - order.get(b.motorId));
writeFileSync('src/data/templates.json', JSON.stringify({ generated: new Date().toISOString().slice(0, 10), mode: 'altitude', count: all.length, templates: all }));
console.log(`wrote ${all.length} templates in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
