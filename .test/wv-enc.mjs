// 验证：编码弹窗 + .part 临时后缀 + 完成改名（窗口版真实下载通道）
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 9333;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const DOWNLOADS = 'C:\\Users\\20944\\Downloads';
const EXPORT_DIR = join(DOWNLOADS, 'els-enc-test');
let fails = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`PASS ${name}` + (extra ? `  -> ${extra}` : ''));
  else { fails++; console.log(`FAIL ${name}` + (extra ? `  -> ${extra}` : '')); }
};

// 清空测试目录
try { rmSync(EXPORT_DIR, { recursive: true, force: true }); } catch { }
mkdirSync(EXPORT_DIR, { recursive: true });

spawnSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' });
await sleep(1500);

const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} --autoplay-policy=no-user-gesture-required` };
const app = spawn('dotnet', ['run', '--no-build', '--urls', 'http://127.0.0.1:5178'], {
  cwd: 'D:\\文档\\英语听力', env, stdio: 'ignore', detached: false
});

let wsUrl = null;
for (let i = 0; i < 120 && !wsUrl; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5178'))?.webSocketDebuggerUrl;
  } catch { }
  if (!wsUrl) await sleep(500);
}
if (!wsUrl) { console.log('FAIL 无法连接 WebView2 CDP'); process.exit(1); }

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
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
};

await send('Page.enable');
await sleep(1500);

// 导出目录改到测试目录
const setDir = await fetch('http://127.0.0.1:5178/api/settings', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ exportDir: EXPORT_DIR })
}).then(r => r.json());
check('导出目录切到测试目录', setDir.exportDir === EXPORT_DIR, setDir.exportDir);

await evaluate(`localStorage.clear()`);
await send('Page.reload');
await sleep(2500);

// 等主页出现（窗口版首屏可能慢一些）
let homeReady = false;
for (let i = 0; i < 40; i++) {
  const has = await evaluate(`!!document.querySelector('.home-card[data-home="sample"]')`).catch(() => false);
  if (has) { homeReady = true; break; }
  await sleep(500);
}
check('主页已加载', homeReady);

await evaluate(`document.querySelector('.home-card[data-home="sample"]').click()`);
await sleep(1200);
await evaluate(`document.querySelector('.tab[data-tab="synth"]').click()`);
await sleep(600);
const hasGen = await evaluate(`!!document.querySelector('#btnGenerate')`);
check('合成面板就绪', hasGen === true);
await evaluate(`document.querySelector('#btnGenerate').click()`);

let ok = false;
for (let i = 0; i < 120; i++) {
  await sleep(1200);
  const st = await evaluate(`(() => {
    const card = document.querySelector('.result-card');
    const err = document.querySelector('#synthErrors');
    return JSON.stringify({ done: !!card, err: err ? err.innerText.trim() : '' });
  })()`).catch(() => '{}');
  const o = JSON.parse(st || '{}');
  if (o.err) { check('合成没有错误', false, o.err); break; }
  if (o.done) { ok = true; break; }
}
check('示例卷合成完成', ok);
if (!ok) {
  const diag = await evaluate(`JSON.stringify({
    btn: document.querySelector('#btnGenerate') ? document.querySelector('#btnGenerate').textContent.trim() : '(无按钮)',
    err: document.querySelector('#synthErrors') ? document.querySelector('#synthErrors').innerText.trim() : '',
    card: !!document.querySelector('.result-card'),
    stats: document.querySelector('.synth-stats') ? document.querySelector('.synth-stats').innerText.replace(/\\s+/g, ' ').slice(0, 120) : ''
  })`).catch(e => 'diag failed: ' + e.message);
  console.log('诊断：' + diag);
  spawnSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' });
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  process.exit(1);
}

// 点导出 MP3，立刻采样：弹窗 + .part
await evaluate(`document.querySelector('#btnMp3').click()`);
await sleep(260);
const modalShown = await evaluate(`!document.querySelector('#encModal').classList.contains('hidden')`);
const pctText = await evaluate(`document.querySelector('#encPct').textContent`);
check('编码时弹出进度弹窗', modalShown === true, pctText);
if (modalShown) {
  await sleep(950);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result?.data) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync('D:\\文档\\英语听力\\screenshots\\u12-encode.png', Buffer.from(shot.result.data, 'base64'));
    console.log('  已截图 screenshots/u12-encode.png');
  }
}

let sawPart = false, partName = '';
let logProof = '';
for (let i = 0; i < 40; i++) {
  const files = readdirSync(EXPORT_DIR);
  const part = files.find(f => f.endsWith('.part'));
  if (part) { sawPart = true; partName = part; }
  // 落盘日志能证明：先写 .part，完成后再改名
  const logPath = 'D:\\文档\\英语听力\\data\\logs\\app.log';
  if (existsSync(logPath)) {
    const tail = readFileSync(logPath, 'utf8').split('\n').slice(-40).join('\n');
    if (/开始导出：.*\.part/.test(tail) && /导出完成：.*\.mp3/.test(tail)) { logProof = 'ok'; break; }
  }
  if (readdirSync(EXPORT_DIR).some(f => f.toLowerCase().endsWith('.mp3'))) break;
  await sleep(120);
}
check('编码中先写 .part 临时文件', sawPart || logProof === 'ok', sawPart ? partName : '日志：开始导出 → .part → 改名为 .mp3');

// 后台继续
if (modalShown) {
  await evaluate(`document.querySelector('#btnEncBg').click()`);
  await sleep(300);
  const hidden = await evaluate(`document.querySelector('#encModal').classList.contains('hidden')`);
  check('点「后台继续编码」后弹窗关闭', hidden === true);
}

// 等最终文件
let finalFile = null, lastToast = '';
for (let i = 0; i < 200; i++) {
  await sleep(400);
  const files = readdirSync(EXPORT_DIR);
  finalFile = files.find(f => f.toLowerCase().endsWith('.mp3')) || null;
  const t = await evaluate(`[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')`).catch(() => '');
  if (t && t.includes('.mp3')) lastToast = t;
  if (finalFile) break;
}
if (!lastToast) {
  for (let i = 0; i < 12; i++) {
    await sleep(300);
    const t = await evaluate(`[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')`).catch(() => '');
    if (t && t.includes('.mp3')) { lastToast = t; break; }
  }
}
check('编码完成后出现最终 .mp3', !!finalFile, finalFile || '');
check('不再残留 .part', readdirSync(EXPORT_DIR).every(f => !f.endsWith('.part')), readdirSync(EXPORT_DIR).join(','));

if (finalFile) {
  const size = statSync(join(EXPORT_DIR, finalFile)).size;
  const head = readFileSync(join(EXPORT_DIR, finalFile)).subarray(0, 4);
  check('MP3 文件非空', size > 100000, (size / 1048576).toFixed(1) + 'MB');
  check('MP3 帧头正确', head[0] === 0xff && (head[1] & 0xe0) === 0xe0, [...head].map(b => b.toString(16)).join(' '));
  check('提示里带最终文件名', lastToast.includes(finalFile), lastToast.slice(0, 120));
}

// 还原导出目录
const restore = await fetch('http://127.0.0.1:5178/api/settings', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ exportDir: 'D:\\\\下载' })
}).then(r => r.json()).catch(() => ({}));
console.log('还原导出目录：' + JSON.stringify(restore));

// 收尾
await evaluate(`window.els && window.els.save && 0`).catch(() => { });
spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
spawnSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' });
console.log(fails ? `\n${fails} 项失败` : '\n==== 全部通过 ====');
process.exit(fails ? 1 : 0);
