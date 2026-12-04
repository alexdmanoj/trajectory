// Records real footage of building a rocket in Trajectory's editor, frame by frame at 30 fps (fresh headless Chrome profile; the real browser is untouched).
// Each cursor step is one frame, so the motion is smooth however slowly the headless browser paints. A drawn cursor and click ripple show in the footage.
// Every action is logged with its frame time and screen box so the edit can follow the action.
// Needs the dev server on :5173. Usage: node promo/record-build.mjs <output folder>   ->  <out>/frames/*.jpg, <out>/log.json
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2]); const framesDir = join(out, 'frames');
mkdirSync(framesDir, { recursive: true });
const W = 1600, H = 1000, DPR = 1.2, FPS = 30;
const dir = mkdtempSync(join(tmpdir(), 'rec-build-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9341', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('timeout'); try { ws.close(); } catch {} chrome.kill(); process.exit(1); }, 600000);
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9341/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

const CURSOR = `(() => { if (window.__cur) return; const c = document.createElement('div'); window.__cur = c;
  c.innerHTML = '<svg width="34" height="34" viewBox="0 0 46 46"><path d="M6 4 L6 36 L14 28 L20 42 L26 39.5 L20 26 L32 26 Z" fill="#fff" stroke="#0a1226" stroke-width="2.6" stroke-linejoin="round"/></svg>';
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 4px 6px rgba(0,0,0,.45));transform:translate(-100px,-100px)';
  document.documentElement.appendChild(c);
  addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX - 5) + 'px,' + (e.clientY - 3) + 'px)'; }, true);
  addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;left:' + (e.clientX - 22) + 'px;top:' + (e.clientY - 22) + 'px;width:44px;height:44px;border-radius:50%;border:3px solid rgba(255,106,43,.95);transition:transform .3s ease-out,opacity .3s ease-out;transform:scale(.3);opacity:1'; document.documentElement.appendChild(r); requestAnimationFrame(() => { r.style.transform = 'scale(1.6)'; r.style.opacity = '0'; }); setTimeout(() => r.remove(), 400); }, true);
})()`;

let n = 0, mx = W * 0.55, my = H * 0.55; const log = [];
async function frame() { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(join(framesDir, `f${String(n).padStart(5, '0')}.jpg`), Buffer.from(r.result.data, 'base64')); n++; }
async function hold(k, gap = 30) { for (let i = 0; i < k; i++) { await sleep(gap); await frame(); } }
const mark = (what, b) => { log.push({ t: +(n / FPS).toFixed(3), what, box: b }); console.log((n / FPS).toFixed(2), what); };
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
async function move(x, y, buttons = 0) { mx = x; my = y; await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons, button: buttons ? 'left' : 'none' }); }
async function glide(x, y, frames = 16, buttons = 0) { const sx = mx, sy = my; for (let i = 1; i <= frames; i++) { const u = ease(i / frames); await move(sx + (x - sx) * u, sy + (y - sy) * u, buttons); await frame(); } }
async function press() { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mx, y: my, button: 'left', buttons: 1, clickCount: 1 }); }
async function release() { await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mx, y: my, button: 'left', buttons: 0, clickCount: 1 }); }
async function click() { await press(); await frame(); await release(); await frame(); }
const box = (js) => ev(`(() => { const e = ${js}; if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.x, r.y, r.width, r.height] : null; })()`);
const byText = (t, sel = 'button') => `[...document.querySelectorAll('${sel}')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.getBoundingClientRect().width > 0)`;
const treeRow = (t) => `[...document.querySelectorAll('.tree-row')].find((r) => r.textContent.includes(${JSON.stringify(t)}))`;
async function clickOn(js, what, frames = 16, after = 12) { const b = await box(js); if (!b) { console.log('missing', what); return null; } await glide(b[0] + b[2] / 2, b[1] + b[3] / 2, frames); await hold(2); mark(what, b); await click(); await hold(after); return b; }
async function dragHandle(dx, dy, what, frames = 28) {
  const b = await box(`document.querySelector('svg.viewport2d circle.handle')`); if (!b) { console.log('missing', what); return; }
  await glide(b[0] + b[2] / 2, b[1] + b[3] / 2, 12); await hold(2); mark(what, b);
  await press(); await frame(); await glide(mx + dx, my + dy, frames, 1); await release(); await hold(14);
}
const statsBox = `document.querySelector('.stat-label')?.closest('div')?.parentElement?.parentElement`;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => ${CURSOR});` });
await send('Page.navigate', { url: 'http://localhost:5173/?event=off#/' });
await sleep(3500);
await ev(`[...document.querySelectorAll('button')].find((b) => /Skip intro/i.test(b.textContent))?.click()`); await sleep(1200);
await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Start from scratch'))?.click()`); await sleep(3000);
await ev(`document.querySelector('.tour-card button')?.click()`); await sleep(500);
await ev(CURSOR); await move(mx, my);

// ---------------------------------------------------------------- the build
await hold(12);
mark('bare rocket: unstable', await box(statsBox));
await clickOn(byText('Add fins'), 'add fins', 18, 28);
mark('stable', await box(statsBox));
await clickOn(byText('Choose a motor'), 'choose a motor', 18, 16);
const sb = await clickOn(`document.querySelector('.modal input[placeholder*="Search"], .modal input[type=search]')`, 'search motors', 12, 2);
if (sb) { for (const ch of 'C6') { await send('Input.insertText', { text: ch }); await hold(4); } await hold(10); }
await clickOn(`[...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'Use' && b.getBoundingClientRect().width > 0)`, 'use motor', 14, 6);
await ev(`[...document.querySelectorAll('.modal button')].find((b) => /^Close$/.test(b.textContent.trim()))?.click()`); await hold(20);
mark('apogee', await box(statsBox));
await clickOn(byText('Add a parachute'), 'add parachute', 18, 22);
mark('ready', await box(statsBox));
// fins: paint, then reshape
await clickOn(treeRow('Fin set'), 'select fins', 16, 8);
await clickOn(`document.querySelector('[aria-label="Colour #e8470b"]')`, 'paint fins', 14, 10);
await dragHandle(38, -28, 'drag fins', 26);
// nose: paint, then lengthen
await clickOn(treeRow('Nose cone'), 'select nose', 16, 8);
await clickOn(`document.querySelector('[aria-label="Colour #d1302a"]')`, 'paint nose', 14, 10);
await dragHandle(-55, 0, 'drag nose', 22);
// body: paint blue
await clickOn(treeRow('Body tube'), 'select body', 16, 8);
await clickOn(`document.querySelector('[aria-label="Colour #1f5fd1"]')`, 'paint body', 14, 14);
// 3D and orbit
await clickOn(byText('3D'), '3D view', 16, 30);
const vp = await box(`document.querySelector('canvas')`);
if (vp) { await glide(vp[0] + vp[2] * 0.5, vp[1] + vp[3] * 0.55, 12); mark('orbit', vp); await press(); await frame(); await glide(mx + 300, my - 30, 48, 1); await glide(mx - 140, my + 20, 26, 1); await release(); await hold(20); }
await glide(W - 80, H - 60, 14);

writeFileSync(join(out, 'log.json'), JSON.stringify({ W, H, DPR, FPS, frames: n, log }, null, 1));
console.log('frames', n, (n / FPS).toFixed(2) + ' s');
try { ws.close(); } catch {} chrome.kill(); process.exit(0);
