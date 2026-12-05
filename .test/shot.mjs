// 快速截图：只做界面渲染，不合成音频
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const out = join(__dir, '..', 'screenshots');
if (!existsSync(out)) mkdirSync(out, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-shot-'));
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
  const mid = ++id;
  pending.set(mid, { resolve });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (!r.result?.data) { console.log('截图失败: ' + name + ' ' + JSON.stringify(r.error || r)); return; }
  writeFileSync(join(out, name), Buffer.from(r.result.data, 'base64'));
  console.log('OK ' + name);
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 940, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:5178/' });
  await sleep(1500);
  await shot('11-主页.png');
  await evaluate(`window.els && window.els.home(false)`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnSample').click()`);
  await sleep(1500);
  await shot('01-总览.png');

  await evaluate(`document.querySelectorAll('#outline .item')[4].click()`);
  await sleep(800);
  await shot('02-段落编辑.png');

  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='settings').click()`);
  await sleep(800);
  await shot('03-全局设置.png');

  // 默认不朗读题目/选项
  await evaluate(`document.querySelector('[data-setting="readQuestions"]').closest('.set-group').scrollIntoView({block:'center'})`);
  await sleep(500);
  await shot('21-默认不朗读.png');

  // 默认提示音：自带叮咚
  await evaluate(`(() => { const el = document.querySelector('[data-setting="beepMode"]'); if (el) el.closest('.set-row').scrollIntoView({ block: 'center' }); })()`);
  await sleep(500);
  await shot('22-提示音默认叮咚.png');

  // 生成后：导出试卷按钮
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    const done = await evaluate(`!!document.querySelector('.result-card') || !!(document.querySelector('#synthErrors')||{}).innerText`);
    if (done) break;
  }
  await sleep(600);
  await shot('23-导出试卷.png');

  // 自定义音频段落
  await evaluate(`document.querySelectorAll('#outline .sec-tools [data-act="add"]')[0].click()`);
  await sleep(500);
  await evaluate(`document.querySelectorAll('.popmenu .pop-item')[7].click()`);
  await sleep(700);
  await evaluate(`document.querySelector('#btnFromCloud').click()`);
  await sleep(900);
  const picked = await evaluate(`(() => {
    const menu = document.querySelector('.popmenu');
    const items = [...document.querySelectorAll('.popmenu .pop-item')];
    const i = items.findIndex(e => /[.](mp3|wav|m4a|ogg|flac)/i.test(e.innerText));
    if (i >= 0) { items[i].click(); return i; }
    return -1 + '|' + (menu ? menu.innerText.slice(0, 80) : 'no-menu');
  })()`);
  console.log('素材选择 index = ' + picked);
  await sleep(1200);
  await shot('04-自定义音频.png');

  // 提示音换成自定义音频
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='settings').click()`);
  await sleep(400);
  await evaluate(`(() => {
    const sel = document.querySelector('[data-setting="beepMode"]');
    sel.value = 'file';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(700);
  await evaluate(`document.querySelector('#btnPickBeepAudio')?.click()`);
  await sleep(900);
  await evaluate(`(() => { const i=[...document.querySelectorAll('.popmenu .pop-item')]; if(i[0]) i[0].click(); })()`);
  await sleep(900);
  await evaluate(`(() => {
    const el = document.querySelector('[data-setting="beepMode"]');
    if (el) el.closest('.set-row').scrollIntoView({ block: 'center' });
  })()`);
  await sleep(500);
  await shot('05-提示音自定义.png');

  await evaluate(`document.querySelector('#btnImport').click()`);
  await sleep(500);
  await evaluate(`document.querySelector('#btnFillSample').click()`);
  await sleep(1200);
  await shot('06-快速导入.png');

  await evaluate(`document.querySelector('#importModal [data-close="importModal"]')?.click()`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnHelp').click()`);
  await sleep(900);
  await evaluate(`(() => { const b = document.querySelector('.help-body'); if (b) b.scrollTop = b.scrollHeight; })()`);
  await sleep(500);
  await shot('07-使用说明.png');
  await evaluate(`document.querySelector('#helpModal [data-close="helpModal"]')?.click()`);
  await sleep(300);
  await shot('08-作者标识.png');

  // AI 提示词工具带
  await evaluate(`document.querySelector('#btnImport').click()`);
  await sleep(600);
  await shot('17-ai-import.png');
  await evaluate(`document.querySelector('#btnShowPrompt').click()`);
  await sleep(500);
  await shot('18-ai-prompt.png');
  await evaluate(`document.querySelector('#promptModal [data-close="promptModal"]')?.click()`);
  await sleep(300);
  await evaluate(`document.querySelector('#importModal [data-close="importModal"]')?.click()`);
  await sleep(400);

  // 关于
  await evaluate(`document.querySelector('#btnAbout').click()`);
  await sleep(1200);
  await shot('19-关于.png');

  // 保存试卷的命名窗口
  await evaluate(`document.querySelector('#aboutModal [data-close="aboutModal"]')?.click()`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnSave').click()`);
  await sleep(700);
  await evaluate(`(() => { const i = document.querySelector('#nameInput'); i.value = '2026 中考英语听力（样卷）'; i.select(); return 1; })()`);
  await sleep(300);
  await shot('24-命名弹窗.png');
  await evaluate(`document.querySelector('#btnNameOk').click()`);
} catch (e) {
  console.error('ERR ' + (e.stack || e.message));
} finally {
  try { ws.close(); } catch { }
  try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
  try { chrome.kill(); } catch { }
  process.exit(0);
}
