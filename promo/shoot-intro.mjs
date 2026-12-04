// Frames of the home page's scroll intro (3D renders: design, stability, flight, wind, the print bed, launch) for the commercial.
// Fresh headless Chrome profile. Needs the dev server on :5173. Usage: node promo/shoot-intro.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-in-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9339', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => { try { ws.close(); } catch {} chrome.kill(); process.exit(0); };
setTimeout(() => { console.log('timeout: stopping'); done(); }, 180000);
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9339/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('saved', name); };

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/' });
await sleep(4500);
await shot('in-hero');
// step down the page slowly (the story eases toward the scroll position) and capture each chapter once it is fully shown and settled
const got = new Set();
const ids = ['design', 'stable', 'flight', 'wind', 'print', 'kit', 'ready'];
const labels = { design: 'Design', stable: 'Stability', flight: 'Flight', wind: 'Wind', print: 'Build', kit: '3D-print kit', ready: 'Launch' };
for (let k = 1; k <= 96 && got.size < ids.length; k++) {
  await ev(`(() => { const el = document.querySelector('.scrollintro'); const max = el.getBoundingClientRect().height - innerHeight; window.scrollTo(0, el.offsetTop + max * ${k / 100}); })()`);
  await sleep(450);
  for (const name of ids) {
    if (got.has(name)) continue;
    const o = await ev(`Number(document.querySelector('section[aria-label="${labels[name]}"]')?.style.opacity || 0)`);
    if (o >= 0.98) { await sleep(1300); await shot('in-' + name); got.add(name); }
  }
}
done();
