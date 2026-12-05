// WebView2 窗口的 CDP 检查：确认是 WebView2 内核、能触发下载、存盘对话框 API 是否可用
const PORT = process.env.CDP_PORT || 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPage() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url).includes('127.0.0.1'));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error('no page target on port ' + PORT);
}

const page = await findPage();
console.log('target:', page.url, '|', page.title);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve } = pending.get(msg.id);
    pending.delete(msg.id);
    resolve(msg.result);
  }
};

function send(method, params = {}) {
  const mid = ++id;
  return new Promise((resolve, reject) => {
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.delete(mid)) reject(new Error(method + ' timeout')); }, 20000);
  });
}

async function evaluate(expr) {
  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res?.exceptionDetails) throw new Error(res.exceptionDetails.text + ' ' + (res.exceptionDetails.exception?.description || ''));
  return res?.result?.value;
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : '  -> ' + JSON.stringify(detail)));
}

check('运行在 WebView2 内核（有 chrome.webview）', await evaluate('typeof window.chrome?.webview === "object"'), await evaluate('navigator.userAgent.match(/Edg\\/[\\d.]+/)?.[0] || ""'));
check('Web Audio 可用', await evaluate('typeof AudioContext === "function"'), true);
check('页面主体已渲染', await evaluate('document.querySelectorAll(".item").length'), await evaluate('document.querySelectorAll(".item").length'));
check('存盘对话框 API 可用（导出走原生另存为）', await evaluate('typeof window.showSaveFilePicker === "function"'), await evaluate('typeof window.showSaveFilePicker'));

// 触发一次真实下载，验证 C# 侧的 DownloadStarting 处理
const name = 'wv-download-test-' + Date.now() + '.txt';
await evaluate(`(() => {
  const blob = new Blob(['webview2 download ok'], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = ${JSON.stringify(name)};
  document.body.appendChild(a);
  a.click();
  a.remove();
  return ${JSON.stringify(name)};
})()`);
console.log('triggered download:', name);

const { existsSync, readdirSync, readFileSync } = await import('node:fs');
const { join } = await import('node:path');
const downloads = join(process.env.USERPROFILE, 'Downloads');
let found = null;
for (let i = 0; i < 20; i++) {
  await sleep(300);
  if (existsSync(downloads)) {
    const hit = readdirSync(downloads).find((f) => f.startsWith('wv-download-test-') && f.endsWith('.txt'));
    if (hit) { found = hit; break; }
  }
}
check('下载文件落到「下载」文件夹', !!found, found);
if (found) {
  const text = readFileSync(join(downloads, found), 'utf8');
  check('下载内容正确', text === 'webview2 download ok', text);
  found && (await import('node:fs')).unlinkSync(join(downloads, found));
}

ws.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n==== ${results.length - failed.length}/${results.length} 通过 ====`);
process.exit(failed.length ? 1 : 0);
