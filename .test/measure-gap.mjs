// 测量 Edge TTS 单句音频首尾静音长度（headless Chrome）
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9500 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-measure-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', '--mute-audio', 'about:blank'], { stdio: 'ignore' });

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
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400));
  return res.result?.result?.value;
};

await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5178/' });
await sleep(3000);

const out = await evaluate(`(async () => {
  const sr = 24000;
  const ctx = new AudioContext({ sampleRate: sr });
  const lines = [
    'Excuse me, where is the nearest library?',
    'Go along this street and turn left at the second crossing. It is next to the bank.',
    'Thank you very much.'
  ];
  const res = [];
  for (const text of lines) {
    const r = await fetch('/api/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: 'en-US-GuyNeural', rate: '-5%', pitch: '+0Hz', volume: '+0%' })
    });
    const ab = await r.arrayBuffer();
    const buf = await ctx.decodeAudioData(ab);
    const ch = buf.getChannelData(0);
    const step = Math.max(1, Math.round(buf.sampleRate / sr));
    const mono = [];
    for (let i = 0; i < ch.length; i += step) mono.push(Math.abs(ch[i]));
    const th = 0.004;
    let a = 0, b = mono.length - 1;
    while (a < mono.length && mono[a] < th) a++;
    while (b > a && mono[b] < th) b--;
    res.push({
      text: text.slice(0, 24),
      total: +(buf.duration * 1000).toFixed(0),
      lead: +(a * step / buf.sampleRate * 1000).toFixed(0),
      tail: +((mono.length - 1 - b) * step / buf.sampleRate * 1000).toFixed(0)
    });
  }
  return JSON.stringify(res);
})()`);

console.log(out);
chrome.kill();
process.exit(0);
