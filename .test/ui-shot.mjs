// UI 精修截图：只做界面渲染，不合成音频
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const out = join(__dir, '..', 'screenshots');
if (!existsSync(out)) mkdirSync(out, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-ui-'));

async function boot(url) {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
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
    if (msg.method === 'Page.javascriptDialogOpening') {
      ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
      return;
    }
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id).resolve(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const n = ++id;
    pending.set(n, { resolve });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluate = async (expr) => {
    const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    return res.result?.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 940, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await sleep(1600);
  return { send, evaluate, chrome, sleep };
}

const shot = async (send, name) => {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(out, name), Buffer.from(res.result.data, 'base64'));
  console.log('shot ' + name);
};

const URL_APP = process.argv[2] || 'http://127.0.0.1:5178/';
const env = await boot(URL_APP);
const { send, evaluate, chrome, sleep } = env;

await evaluate(`localStorage.removeItem('els.project.v2')`);
await send('Page.reload');
await sleep(1500);
await shot(send, 'u1-home.png');

// 示例卷 → 编辑器
await evaluate(`document.querySelector('.home-card[data-home="sample"]').click()`);
await sleep(1100);
await shot(send, 'u2-editor.png');

// 大纲里选一个等待段
await evaluate(`(() => {
  const items = [...document.querySelectorAll('#outline .item')];
  const t = items.find(i => i.innerText.includes('等待'));
  if (t) t.click();
  return items.length;
})()`);
await sleep(500);
await shot(send, 'u3-wait.png');

// 对话段（含换行间隔）
await evaluate(`document.querySelector('.item.t-dialogue').click()`);
await sleep(500);
await shot(send, 'u10-dialogue.png');

// 合成面板
await evaluate(`document.querySelector('.tab[data-tab="synth"]').click()`);
await sleep(500);
await shot(send, 'u4-synth.png');

// 全局设置 · 节奏（含对话换行、裁剪首尾静音）
await evaluate(`document.querySelector('.tab[data-tab="settings"]').click();
  (() => { const p = document.querySelector('#tabSettings'); p.scrollTop = p.scrollHeight; })()`);
await sleep(500);
await shot(send, 'u11-rhythm.png');

// 导入弹窗
await evaluate(`document.querySelector('.tab[data-tab="settings"]').click(); document.querySelector('#btnImport').click()`);
await sleep(600);
await shot(send, 'u5-import.png');

// 关于
await evaluate(`document.querySelector('#importModal [data-close="importModal"]').click(); document.querySelector('#btnAbout').click()`);
await sleep(800);
await shot(send, 'u6-about.png');

// 悬浮说明（问号）展开的样子
await evaluate(`document.querySelector('#aboutModal [data-close="aboutModal"]').click();
  document.querySelector('.tab[data-tab="settings"]').click();
  (() => {
    const el = document.querySelector('#tabSettings .help-i');
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    return el.dataset.tip;
  })()`);
await sleep(500);
await shot(send, 'u9-tip.png');

// 主页再截一张（最近项目有内容）
await evaluate(`document.querySelector('#tip').classList.remove('show'); window.els.home()`);
await sleep(600);
await shot(send, 'u7-home2.png');

// 保存 → 命名弹窗
await evaluate(`window.els.home(false); document.querySelector('#btnSample').click()`);
await sleep(1400);
await evaluate(`document.querySelector('#btnSave').click()`);
await sleep(700);
await shot(send, 'u8-save.png');

chrome.kill();
process.exit(0);
