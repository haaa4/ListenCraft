// 窗口版导出落盘检查：连 WebView2 的 CDP，生成后导出文本稿，确认文件进了「下载\听匠」
import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PORT = 9333;
const exportDir = join(homedir(), 'Downloads', '听匠');
let pass = 0, fail = 0;
const check = (name, ok, info = '') => {
  if (ok) { pass++; console.log('PASS ' + name + (info !== '' ? '  -> ' + JSON.stringify(info) : '')); }
  else { fail++; console.log('FAIL ' + name + '  -> ' + JSON.stringify(info)); }
};

// 启动打包好的 exe（带 CDP 端口），已有实例先关掉
try { execFileSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' }); } catch { }
await sleep(1500);
const exe = join(process.cwd(), '听匠.exe');
execFileSync('powershell', ['-NoProfile', '-Command',
  `$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=${PORT}'; Start-Process -FilePath '${exe}'`],
  { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 80 && !wsUrl; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find(t => t.type === 'page' && /5178/.test(t.url))?.webSocketDebuggerUrl
      || list.find(t => t.type === 'page')?.webSocketDebuggerUrl;
  } catch { }
  if (!wsUrl) await sleep(400);
}
check('连上窗口内核', !!wsUrl, wsUrl ? 'ok' : 'no target');
if (!wsUrl) { console.log(`==== ${pass}/${pass + fail} 通过 ====`); process.exit(1); }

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
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id;
  const timer = setTimeout(() => { pending.delete(mid); reject(new Error('timeout ' + method)); }, 20000);
  pending.set(mid, { resolve: (m) => { clearTimeout(timer); resolve(m); } });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result?.result?.value;
};

try {
  await send('Runtime.enable');
  await sleep(1200);
  const ready = await evaluate(`!!document.querySelector('#btnSample')`);
  check('页面已加载', ready, ready);
  await evaluate(`window.els && window.els.home(false)`);
  await sleep(300);
  await evaluate(`document.querySelector('#btnSample').click()`);
  await sleep(2000);
  check('示例卷已载入', await evaluate(`document.querySelectorAll('#outline .item').length > 5`));

  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await sleep(400);
  check('合成页有「打开导出文件夹」', await evaluate(`!!document.querySelector('#btnOpenExports')`));

  const before = existsSync(exportDir) ? readdirSync(exportDir).filter(f => f.endsWith('.mp3')) : [];
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let done = null;
  for (let i = 0; i < 150; i++) {
    await sleep(500);
    done = await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')||{}).innerText || ''
    })`);
    const d = JSON.parse(done);
    if (d.card || d.err) break;
  }
  check('音频已生成', JSON.parse(done).card && !JSON.parse(done).err, done);

  await evaluate(`document.querySelector('#btnMp3').click()`);
  let toastText = '';
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    toastText = (await evaluate(`[...document.querySelectorAll('#toasts .toast')].map(t=>t.innerText).join(' | ')`)) || '';
    if (/MP3 已/.test(toastText)) break;
  }
  check('MP3 导出后弹出提示', /MP3 已/.test(toastText), toastText);
  check('提示里带真实文件名', /\.mp3/.test(toastText), toastText);

  const after = existsSync(exportDir) ? readdirSync(exportDir).filter(f => f.endsWith('.mp3')) : [];
  const fresh = after.find(f => !before.includes(f)) || after[0];
  check('MP3 落进「下载\\听匠」', !!fresh, fresh || 'empty');

  const info = await evaluate(`(async () => JSON.stringify(await (await fetch('/api/last-export')).json()))()`);
  console.log('  last-export:', info);
  if (fresh) {
    const p = join(exportDir, fresh);
    check('MP3 有内容', statSync(p).size > 100000, statSync(p).size);
    check('提示与实际文件一致', toastText.includes(fresh), { toastText, fresh });
  }

  // 「打开导出文件夹」按钮：后端应返回同一目录（只验接口，不真的弹资源管理器）
  const dir = await evaluate(`(async () => (await (await fetch('/api/health')).json()).exportDir)()`);
  check('后端导出目录一致', dir === exportDir, { dir, exportDir });
} catch (e) {
  console.log('FAIL 运行出错: ' + e.message);
  fail++;
} finally {
  try { ws.close(); } catch { }
  try { execFileSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' }); } catch { }
  console.log(`\n==== ${pass}/${pass + fail} 通过 ====`);
  process.exit(fail ? 1 : 0);
}
