// Screenshots of Mission Control for the demo video, in a fresh headless Chrome profile (the real browser's saved data is untouched).
// Needs the dev server on :5173. Usage: node promo/shoot-mc.mjs <output folder>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), 'shoot-mc-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9335', `--user-data-dir=${dir}`, '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 40; i++) { try { list = await (await fetch('http://127.0.0.1:9335/json')).json(); if (list.find((t) => t.type === 'page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const click = (text, root = '') => ev(`(() => { const b = [...document.querySelectorAll('${root} button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (b) { b.click(); return true; } return false; })()`);
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('saved', name); };
const card = (n) => ev(`(() => { const b = [...document.querySelectorAll('.msn button')].filter((x) => /^MISSION \\d+/i.test(x.textContent.trim()))[${n - 1}]; b?.click(); return !!b; })()`);

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
await send('Page.navigate', { url: 'http://localhost:5173/?event=nasa#/editor' });
await sleep(4500);
await shot('01-welcome');
console.log('enter', await click('Enter Mission Control'));
await sleep(2500);
await shot('02-intro');
await click('Start the programme', '.msn'); await sleep(1200);
await shot('03-map');
await card(1); await sleep(800);
await shot('04-briefing');
await click('Start: build the rocket', '.msn'); await sleep(2500);
await shot('05-builder');
// launch the starter rocket
console.log('go', await ev(`(() => { const b = [...document.querySelectorAll('.msn button')].find((x) => x.className.includes('go') && !x.disabled); b?.click(); return !!b; })()`));
await sleep(5500);
await shot('06-flight-a');
await sleep(7000);
await shot('07-flight-b');
for (let i = 0; i < 60; i++) { if (await ev(`!!document.querySelector('.msn-debrief')`)) break; await sleep(1500); }
await sleep(2500);
await ev(`document.querySelector('.msn-debrief')?.scrollIntoView({ block: 'start' })`); await sleep(800);
await shot('08-debrief');

// open every mission, then show the satellite builder and the Codex
await ev(`(() => { const k = 'trajectory.nasa2026.mc.v1'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.sandbox = true; s.missionId = 3; s.seenIntro = true; localStorage.setItem(k, JSON.stringify(s)); })()`);
await send('Page.reload');
await sleep(4500);
await click('Satellite', '.msn'); await sleep(1800);
await shot('09-satellite');
await click('Missions', '.msn'); await sleep(800);
await card(9); await sleep(600);
await click('Rocket', '.msn'); await sleep(1800);
await shot('10-moon-builder');
await click('Codex', '.msn'); await sleep(1500);
await shot('11-codex');
// restore the clean-state check: nothing of the real profile was touched
ws.close(); chrome.kill();
process.exit(0);
