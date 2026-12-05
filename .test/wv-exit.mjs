// 独立窗口（WebView2）里的「未保存退出提醒」整链验证：窗口 X → 页面弹框 → 保存并退出 → 进程退出
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const root = join(__dir, '..');
const EXE = join(root, '听匠.exe');
const PORT = 9411;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : ''));
};

function ps(cmd) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' });
  return (r.stdout || '').trim();
}

console.log('→ 启动窗口版…');
spawnSync('taskkill', ['/IM', '听匠.exe', '/F'], { stdio: 'ignore' });
await sleep(1800);
const child = spawn(EXE, [], {
  stdio: 'ignore',
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }
});

let ws, id = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page' && /127\.0\.0\.1/.test(t.url));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
          if (m.method === 'Page.javascriptDialogOpening') {
            const params = m.params.type === 'prompt' ? { accept: true, promptText: '关窗测试卷' } : { accept: true };
            ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params }));
          }
        };
        return true;
      }
    } catch { }
    await sleep(400);
  }
  return false;
}
const send = (method, params = {}, timeoutMs = 8000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const timer = setTimeout(() => { pending.delete(mid); reject(new Error('CDP 超时: ' + method)); }, timeoutMs);
  pending.set(mid, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); }
  });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

try {
  const ok = await connect();
  check('窗口内核已连上', ok);
  await sleep(1200);
  await send('Page.enable').catch(() => { });
  check('页面是应用本体', await evaluate(`!!document.querySelector('#home')`));

  // 进编辑器，先保存成文件（顺带验证窗口里能写盘）
  await evaluate(`document.querySelector('#home [data-home="new"]').click()`);
  await sleep(500);
  await evaluate(`document.querySelector('#btnSave').click()`);
  await sleep(600);
  await evaluate(`(() => {
    const i = document.querySelector('#nameInput');
    i.value = '关窗测试卷';
    document.querySelector('#btnNameOk').click();
  })()`);
  await sleep(1500);
  check('窗口里保存后是已保存状态', (await evaluate(`document.querySelector('#saveState').textContent.trim()`)) === '已保存');

  // 再制造未保存改动
  await evaluate(`(() => { const el = document.querySelector('#projectTitle'); el.value = '关窗测试卷改'; el.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(500);
  check('改动后是未保存状态', (await evaluate(`document.querySelector('#saveState').textContent.trim()`)) === '未保存');

  // 模拟用户点窗口的 ✕
  const hwnd = ps(`(Get-Process '听匠' | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle`);
  check('拿到窗口句柄', !!hwnd && hwnd !== '0', hwnd);
  ps(`Add-Type -Namespace N -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd,int Msg,IntPtr wParam,IntPtr lParam);'; [N.U]::PostMessage([IntPtr]${hwnd},0x0010,[IntPtr]::Zero,[IntPtr]::Zero) | Out-Null`);
  await sleep(1500);
  const aliveAfterClose = ps(`(Get-Process '听匠' -ErrorAction SilentlyContinue).Count`);
  console.log('   关窗后进程数: ' + aliveAfterClose);
  if (!aliveAfterClose || aliveAfterClose === '0') {
    console.log('   --- app.log ---');
    console.log(ps(`Get-Content '${join(root, 'data', 'logs', 'app.log')}' -Tail 12 | Out-String`));
  }

  check('关窗被拦下并弹出提醒', !(await evaluate(`document.querySelector('#exitModal').classList.contains('hidden')`)));
  check('提醒里是当前试卷名', (await evaluate(`document.querySelector('#exitName').textContent.trim()`)) === '关窗测试卷改');
  const alive1 = ps(`(Get-Process '听匠' -ErrorAction SilentlyContinue).Count`);
  check('此时进程还在', String(alive1) === '1', alive1);

  // 保存并退出（窗口会在几毫秒内销毁，CDP 回包可能来不及，忽略超时）
  await evaluate(`document.querySelector('#btnExitSave').click()`).catch(() => { });
  await sleep(3000);
  const alive2 = ps(`(Get-Process '听匠' -ErrorAction SilentlyContinue).Count`);
  check('保存并退出后进程结束', !alive2 || alive2 === '0', alive2);
  const file = join(root, 'data', 'projects', '关窗测试卷.json');
  let savedTitle = null;
  try { savedTitle = JSON.parse(readFileSync(file, 'utf8')).title; } catch { }
  check('已写入项目文件', savedTitle === '关窗测试卷改', savedTitle);
  try { unlinkSync(file); } catch { }
} catch (e) {
  console.log('FAIL 运行出错: ' + e.message);
  results.push({ name: 'run', ok: false });
} finally {
  try { ws?.close(); } catch { }
  ps(`Stop-Process -Name '听匠' -Force -ErrorAction SilentlyContinue`);
  const pass = results.filter(r => r.ok).length;
  console.log(`\n==== ${pass}/${results.length} 通过 ====`);
  process.exit(pass === results.length ? 0 : 1);
}
