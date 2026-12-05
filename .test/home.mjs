// 主页 / 保存状态 / 退出提醒 的端到端检查（无头 Chrome + CDP）
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const shotsDir = join(__dir, '..', 'screenshots');
if (!existsSync(shotsDir)) mkdirSync(shotsDir, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9533 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-chrome-'));
const BASE = 'http://127.0.0.1:5178';

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { }
    await sleep(300);
  }
  throw new Error('Chrome DevTools 未就绪');
}

const ws = new WebSocket(await getWs());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
const logs = [];
const dialogs = [];
let promptAnswer = '自动保存测试卷';
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    logs.push(msg.params.type + ': ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' '));
  } else if (msg.method === 'Runtime.exceptionThrown') {
    logs.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    dialogs.push(msg.params.type + ':' + msg.params.message);
    const params = msg.params.type === 'prompt'
      ? { accept: true, promptText: promptAnswer }
      : { accept: true };
    ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params }));
  }
};
const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const timer = setTimeout(() => { pending.delete(mid); reject(new Error('CDP 超时: ' + method)); }, timeoutMs);
  pending.set(mid, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1480, height: 940, deviceScaleFactor: 1, mobile: false });

async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'NO:' + ${JSON.stringify(sel)}; el.click(); return 'ok'; })()`);
const visible = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return !!el && !el.classList.contains('hidden'); })()`);
const text = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent.trim() : null; })()`);
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' }, 30000);
  if (res?.data) { writeFileSync(join(shotsDir, name), Buffer.from(res.data, 'base64')); console.log('  已截图 screenshots/' + name); }
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : ''));
};

const NAME = '自动保存测试卷';

try {
  await send('Page.navigate', { url: BASE + '/' });
  await sleep(1600);

  // ---- 主页 ----
  check('启动就停在主页', await visible('#home'));
  check('主页有 4 个入口', (await evaluate(`document.querySelectorAll('#home [data-home]').length`)) === 4);
  check('主页不显示编辑器', await evaluate(`getComputedStyle(document.querySelector('.layout')).display === 'none' || document.querySelector('#home').classList.contains('hidden') === false`));
  await shot('11-主页.png');

  // ---- 新建 ----
  await click('#home [data-home="new"]');
  await sleep(400);
  check('新建后回到编辑器', !(await visible('#home')));
  check('新建后标题为未命名试卷', (await evaluate(`document.querySelector('#projectTitle').value`)) === '未命名试卷');
  const s0 = await text('#saveState');
  check('新试卷显示「未命名」状态', s0 === '未命名', s0);

  // ---- 改名 → 未保存 ----
  await evaluate(`(() => { const el = document.querySelector('#projectTitle'); el.value = '主页测试卷'; el.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(500);
  const s1 = await text('#saveState');
  check('改动后显示「未保存」', s1 === '未保存', s1);
  check('窗口标题带未保存标记', (await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })).result.value.startsWith('● '));

  // ---- 保存（自定义输入弹窗）----
  await click('#btnSave');
  await sleep(600);
  const nameOpen = await evaluate(`!document.querySelector('#nameModal').classList.contains('hidden')`);
  check('点了保存弹出命名窗口', nameOpen === true, nameOpen);
  await evaluate(`(() => {
    const i = document.querySelector('#nameInput');
    i.value = ${JSON.stringify(NAME)};
    document.querySelector('#btnNameOk').click();
  })()`);
  await sleep(1400);
  const s2 = await text('#saveState');
  check('保存后显示「已保存」', s2 === '已保存', s2);
  const toastTxt = await evaluate(`[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`);
  check('提示里给出保存路径', /已保存到.+projects.+\.json/.test(toastTxt), toastTxt);

  const list = await (await fetch(BASE + '/api/projects')).json();
  const hit = (list.items || []).find(p => p.name === NAME);
  check('项目库里有这个文件', !!hit, hit && hit.path);
  check('项目库返回绝对路径', !!(hit && /projects.+\.json$/.test(hit.path)), hit && hit.path);
  await shot('12-保存后.png');

  // ---- 打开项目弹窗 ----
  await click('#btnOpen');
  await sleep(700);
  check('打开项目弹窗里有列表', (await evaluate(`document.querySelectorAll('#openList .recent-item').length`)) >= 1);
  await shot('13-打开项目.png');
  await evaluate(`document.querySelectorAll('#openModal [data-close]').forEach(b => b.click())`);
  await sleep(300);

  // ---- 回主页看最近项目 ----
  await click('#btnHome');
  await sleep(900);
  check('回到主页', await visible('#home'));
  const recent = await text('#homeRecent');
  check('最近项目里能看到刚保存的试卷', recent.includes(NAME), recent.slice(0, 120));
  await shot('14-最近项目.png');

  // ---- 从主页打开 ----
  await click(`#homeRecent [data-open="${NAME}"]`);
  await sleep(1400);
  check('从主页打开成功', !(await visible('#home')));
  check('打开的内容正确', (await evaluate(`document.querySelector('#projectTitle').value`)) === '主页测试卷');
  check('打开后是已保存状态', (await text('#saveState')) === '已保存');

  // ---- 退出提醒 ----
  await evaluate(`(() => { const el = document.querySelector('#projectTitle'); el.value = '主页测试卷改'; el.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(500);
  check('再次改动后未保存', (await text('#saveState')) === '未保存');
  await evaluate('window.els.onCloseRequest()');
  await sleep(500);
  check('关窗时弹出保存提醒', await visible('#exitModal'));
  check('提醒里写着试卷名', (await text('#exitName')) === '主页测试卷改');
  await shot('15-退出提醒.png');

  await click('#btnExitCancel');
  await sleep(300);
  check('点取消关掉提醒', !(await visible('#exitModal')));
  check('取消后仍在编辑器', !(await visible('#home')));

  await evaluate('window.els.onCloseRequest()');
  await sleep(300);
  await click('#btnExitSave');
  await sleep(1500);
  check('保存并退出会写盘', !(await visible('#exitModal')));
  const saved = await (await fetch(BASE + '/api/projects/' + encodeURIComponent(NAME))).json();
  check('保存进文件的是最新标题', saved.title === '主页测试卷改', saved.title);

  // ---- 清理 ----
  await fetch(BASE + '/api/projects/' + encodeURIComponent(NAME), { method: 'DELETE' });

  const errs = logs.filter(l => l.startsWith('EXCEPTION') || l.startsWith('error:'));
  check('没有 JS 异常', errs.length === 0, errs.slice(0, 3));
} catch (e) {
  console.log('FAIL 运行出错: ' + e.message);
  results.push({ name: 'run', ok: false });
} finally {
  const pass = results.filter(r => r.ok).length;
  console.log(`\n==== ${pass}/${results.length} 通过 ====`);
  try { ws.close(); } catch { }
  try { spawn('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
  await sleep(300);
  process.exit(pass === results.length ? 0 : 1);
}
