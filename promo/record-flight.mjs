// Records real 3D flight footage from Trajectory's flight player, frame by frame at 30 fps, by stepping the player's own
// "Flight time" slider (fresh headless Chrome profile; the real browser is untouched). Chase camera for liftoff and the
// booster letting go, then onboard, then the ground camera.
// Needs the dev server on :5173. Usage: node promo/record-flight.mjs <output folder>  ->  <out>/frames/*.jpg, <out>/log.json
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2]); const framesDir = join(out, 'frames');
mkdirSync(framesDir, { recursive: true });
const W = 1600, H = 1000, DPR = 1.2, FPS = 30;
const dir = mkdtempSync(join(tmpdir(), 'rec-flight-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9342', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('timeout'); try { ws.close(); } catch {} chrome.kill(); process.exit(1); }, 900000);
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9342/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const click = (re) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => ${re}.test(x.textContent.trim()) && x.getBoundingClientRect().width > 0); if (b) { b.click(); return true; } return false; })()`);

let n = 0; const log = [];
async function frame() { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(join(framesDir, `f${String(n).padStart(5, '0')}.jpg`), Buffer.from(r.result.data, 'base64')); n++; }
const setTime = (f) => ev(`(async () => { const i = document.querySelector('input[aria-label="Flight time"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, String(${f.toFixed(3)})); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); for (let k = 0; k < 3; k++) await new Promise((r) => requestAnimationFrame(r)); return i.value; })()`);

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/' });
await sleep(3500);
await click(/^Skip intro/); await sleep(1200);
await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Two-stage rocket'))?.click()`); await sleep(3500);
await ev(`document.querySelector('.tour-card button')?.click()`); await sleep(500);
await click(/Fly in 3D/);
for (let i = 0; i < 60; i++) { if (await ev(`!!document.querySelector('input[aria-label="Flight time"]')`)) break; await sleep(500); }
await sleep(2500);
await click(/Skip countdown/); await sleep(1500);
await click(/Pause/); await sleep(600);
console.log('player ready', await ev(`document.querySelector('input[aria-label="Flight time"]')?.max`));

// (camera button, frames, flight time from, flight time to, ease power)
const SEGS = [['Chase', 78, 0.0, 3.4, 1.6], ['Onboard', 54, 3.4, 6.2, 1.0], ['Ground', 57, 6.2, 9.6, 1.0]];
for (const [cam, k, f0, f1, p] of SEGS) {
  await click(new RegExp('^' + cam + '$')); await setTime(f0); await sleep(700); await setTime(f0); await sleep(300);
  log.push({ t: +(n / FPS).toFixed(3), what: 'camera ' + cam, flight: f0 });
  for (let i = 0; i < k; i++) {
    const u = i / (k - 1), f = f0 + (f1 - f0) * Math.pow(u, p);
    if (f >= 1.1 && !log.find((e) => e.what === 'booster')) log.push({ t: +(n / FPS).toFixed(3), what: 'booster', flight: 1.1 });
    await setTime(f); await sleep(40); await frame();
  }
  console.log(cam, 'done at frame', n);
}
writeFileSync(join(out, 'log.json'), JSON.stringify({ W, H, DPR, FPS, frames: n, log }, null, 1));
console.log('frames', n, (n / FPS).toFixed(2) + ' s');
try { ws.close(); } catch {} chrome.kill(); process.exit(0);
