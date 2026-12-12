// 生成示例卷后，统计前 40 秒里「语音块之间的静音」长度，验证对话换行是否生效
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9700 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-gap-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 60 && !wsUrl; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find(t => t.type === 'page')?.webSocketDebuggerUrl;
  } catch { }
  if (!wsUrl) await sleep(300);
}
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id).resolve(msg); pending.delete(msg.id); }
};
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id;
  pending.set(mid, { resolve });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr) => {
  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 500));
  return res.result?.result?.value;
};

await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5178/' });
await sleep(3000);
await evaluate(`localStorage.clear()`);
await send('Page.reload');
await sleep(2500);
await evaluate(`document.querySelector('.home-card[data-home="sample"]').click()`);
await sleep(1200);
await evaluate(`document.querySelector('.tab[data-tab="synth"]').click()`);
await sleep(400);
await evaluate(`document.querySelector('#btnGenerate').click()`);

for (let i = 0; i < 120; i++) {
  await sleep(1500);
  const st = await evaluate(`(() => {
    const card = document.querySelector('.result-card');
    const err = document.querySelector('#synthErrors');
    return JSON.stringify({ done: !!card, err: err ? err.innerText.trim() : '' });
  })()`).catch(() => '{}');
  const o = JSON.parse(st || '{}');
  if (o.done || o.err) break;
}

const out = await evaluate(`(() => {
  const mix = (window.els && window.els.mix && window.els.mix()) || null;
  const m = mix || (window.__engineMix || null);
  const samples = m ? m.samples : null;
  if (!samples) return 'NO_MIX';
  const sr = m.sampleRate;
  const limit = Math.min(samples.length, Math.floor(45 * sr));
  const th = 0.004;
  const runs = [];
  let runStart = -1;
  for (let i = 0; i < limit; i++) {
    const silent = Math.abs(samples[i]) < th;
    if (silent && runStart < 0) runStart = i;
    else if (!silent && runStart >= 0) { runs.push({ at: +(runStart / sr).toFixed(2), len: +((i - runStart) / sr).toFixed(2) }); runStart = -1; }
  }
  const speech = runs.length;
  const gaps = runs.filter(r => r.len >= 0.12 && r.len < 3).map(r => r.len);
  return JSON.stringify({ total: +(m.duration || 0).toFixed(1), silentRuns: speech, gaps });
})()`);

console.log(out);
chrome.kill();
process.exit(0);
