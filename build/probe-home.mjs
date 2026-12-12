import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9500 + Math.floor(Math.random() * 90);
const profile = mkdtempSync(join(tmpdir(), 'els-probe-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 60 && !wsUrl; i++) {
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); wsUrl = l.find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch { }
  if (!wsUrl) await sleep(300);
}
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Page.javascriptDialogOpening') { ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } })); return; }
  if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m); pending.delete(m.id); }
};
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, { resolve: r }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5178/' });
await sleep(1800);
await ev(`localStorage.removeItem('els.project.v2')`);
await send('Page.reload'); await sleep(1500);
console.log('home class before:', await ev(`document.querySelector('#home').className`));
console.log('sample click:', await ev(`document.querySelector('.home-card[data-home="sample"]') ? 'found' : 'missing'`));
await ev(`document.querySelector('.home-card[data-home="sample"]').click()`);
await sleep(1200);
console.log('home class after:', await ev(`document.querySelector('#home').className`));
console.log('errors:', await ev(`[...document.querySelectorAll('.toast')].map(t=>t.textContent)`));
chrome.kill(); process.exit(0);
