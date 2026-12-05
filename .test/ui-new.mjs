// 新功能冒烟：主页打开项目弹窗、AI 提示词复制、关于弹窗
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_BASE = 'http://127.0.0.1:5178';
const results = [];
const check = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const port = 9600 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'lc-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', 'about:blank'
], { stdio: 'ignore' });

let ws, id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res, rej) => {
  const mid = ++id;
  pending.set(mid, { resolve: res, reject: rej });
  ws.send(JSON.stringify({ id: mid, method, params }));
  setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); rej(new Error('CDP 超时: ' + method)); } }, 20000);
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
};

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = ev => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
          if (m.method === 'Page.javascriptDialogOpening') {
            const params = m.params.type === 'prompt' ? { accept: true, promptText: 'UI 冒烟卷' } : { accept: true };
            ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params }));
          }
        };
        return true;
      }
    } catch { }
    await sleep(250);
  }
  return false;
}

try {
  check('浏览器已连上', await connect());
  await send('Page.enable').catch(() => { });
  await send('Runtime.enable').catch(() => { });
  const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push((m.params.args || []).map(a => a.value || '').join(' '));
  });
  await send('Page.navigate', { url: URL_BASE });
  await sleep(2600);

  // --- 1. BUG：主页点「打开项目」应该看得到弹窗 ---
  check('启动停在主页', await evaluate(`!document.querySelector('#home').classList.contains('hidden')`));
  await evaluate(`document.querySelector('#home [data-home="open"]').click()`);
  await sleep(900);
  const openState = await evaluate(`(() => {
    const m = document.querySelector('#openModal');
    const r = m.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { visible: !m.classList.contains('hidden'), z: getComputedStyle(m).zIndex, hitInside: !!hit && !!hit.closest('#openModal') };
  })()`);
  check('打开项目弹窗可见', openState.visible, openState);
  check('弹窗没被主页盖住（命中测试）', openState.hitInside, openState);
  await evaluate(`document.querySelector('#openModal [data-close="openModal"]').click()`);
  await sleep(300);

  // --- 2. AI 提示词 ---
  await evaluate(`document.querySelector('#btnImport').click()`);
  await sleep(500);
  check('导入面板有复制按钮', await evaluate(`!!document.querySelector('#btnCopyPrompt')`));
  const linkCount = await evaluate(`document.querySelectorAll('.ai-links a').length`);
  check('AI 平台链接 ≥ 5 个', linkCount >= 5, linkCount);
  await send('Browser.grantPermissions', { origin: URL_BASE, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => { });
  await evaluate(`(() => {
    const c = navigator.clipboard;
    if (!c) return 0;
    const orig = c.writeText.bind(c);
    c.writeText = async t => { window.__copied = t; return orig(t); };
    return 1;
  })()`);
  await evaluate(`document.querySelector('#btnCopyPrompt').click()`);
  await sleep(700);
  const copied = await evaluate(`window.__copied || ''`);
  const clip = await evaluate(`navigator.clipboard.readText().catch(() => '')`);
  check('复制到剪贴板（截获 writeText）', typeof copied === 'string' && copied.includes('[Section') && copied.includes('[等待'), (copied || '').slice(0, 40));
  if (clip) check('剪贴板读回一致', clip === copied, (clip || '').slice(0, 40));
  await evaluate(`document.querySelector('#btnShowPrompt').click()`);
  await sleep(400);
  check('提示词预览可见', await evaluate(`!document.querySelector('#promptModal').classList.contains('hidden') && document.querySelector('#promptPre').textContent.length > 200`));
  await evaluate(`document.querySelector('#promptModal [data-close="promptModal"]').click()`);
  await evaluate(`document.querySelector('#importModal [data-close="importModal"]').click()`);
  await sleep(300);

  // --- 3. 关于 ---
  await evaluate(`document.querySelector('#btnAbout').click()`);
  await sleep(1200);
  const about = await evaluate(`(() => ({
    visible: !document.querySelector('#aboutModal').classList.contains('hidden'),
    version: document.querySelector('#aboutVersion').textContent.trim(),
    data: document.querySelector('#aboutData').textContent.trim(),
    log: document.querySelector('#aboutLog').textContent.trim(),
    links: document.querySelectorAll('#aboutLinks > *').length,
    soon: document.querySelectorAll('#aboutLinks .soon').length
  }))()`);
  check('关于弹窗可见', about.visible, about);
  check('显示版本号', about.version === '1.0.0', about.version);
  check('显示数据目录', about.data.includes('data'), about.data);
  check('显示日志路径', about.log.endsWith('app.log'), about.log);
  check('链接位已渲染（4 个占位）', about.links === 4 && about.soon === 4, about);

  // --- 4. 品牌名 ---
  const brand = await evaluate(`document.querySelector('.brand-text b').textContent + '|' + document.title`);
  check('品牌名已改为听匠', brand.startsWith('听匠'), brand);

  // --- 5. 窗口标题（模拟未保存） ---
  await evaluate(`(() => { const el = document.querySelector('#projectTitle'); el.value = '冒烟测试'; el.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  await sleep(600);
  check('未保存时标题带点且后缀为听匠', await evaluate(`document.title === '● 冒烟测试 · 听匠'`), await evaluate('document.title'));

  check('无 JS 异常', errors.length === 0, errors);

  // --- 6. 新的默认设置：提示音=自带叮咚、默认不朗读题目/选项 ---
  await evaluate(`document.querySelector('#aboutModal [data-close="aboutModal"]')?.click()`);
  await sleep(400);
  await evaluate(`window.els && window.els.home(false)`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnSample').click()`);
  await sleep(1800);
  await evaluate(`[...document.querySelectorAll('.tab')].find(t => t.dataset.tab === 'settings').click()`);
  await sleep(600);
  const defaults = await evaluate(`(() => {
    const st = window.els ? (window.__st || null) : null;
    const saved = JSON.parse(localStorage.getItem('els.project.v2') || '{}');
    return {
      beepMode: saved.settings?.beepMode,
      beepName: saved.settings?.beepAssetName || '',
      beepDuration: saved.settings?.beepAssetDuration,
      rq: saved.settings?.readQuestions,
      ro: saved.settings?.readOptions,
      pickerLabel: (document.querySelector('#btnPickBeepAudio') || {}).textContent || '',
      beepSelect: (document.querySelector('[data-setting="beepMode"]') || {}).value || '',
      switches: [...document.querySelectorAll('[data-setting="readQuestions"],[data-setting="readOptions"]')].map(e => e.checked)
    };
  })()`);
  check('默认提示音是自带叮咚', defaults.beepMode === 'file' && /叮咚/.test(defaults.beepName), defaults);
  check('提示音面板显示叮咚', /叮咚/.test(defaults.pickerLabel) && defaults.beepSelect === 'file', defaults.pickerLabel);
  check('默认不朗读题目/选项', defaults.rq === false && defaults.ro === false, [defaults.rq, defaults.ro]);
  check('两个开关默认关闭', defaults.switches.length === 2 && defaults.switches.every(v => v === false), defaults.switches);

  const assets = await evaluate(`(async () => (await (await fetch('/api/audio')).json()).map(a => a.name))()`);
  check('内置素材已在素材库', assets.some(n => n.includes('叮咚')) && assets.some(n => n.includes('舒伯特')), assets);

  // --- 7. 页面顶部仍有关于入口（导出试卷按钮在生成后才出现，见 e2e） ---
  check('关于按钮可用', await evaluate(`!!document.querySelector('#btnAbout')`));
  const ex = await evaluate(`(async () => {
    const h = await (await fetch('/api/health')).json();
    return JSON.stringify({
      btn: !!(document.querySelector('#btnOpenExports') || document.querySelector('#btnOpenExports2')),
      dir: h.exportDir || ''
    });
  })()`);
  check('有「打开导出文件夹」入口且后端给了目录', JSON.parse(ex).btn && /听匠$/.test(JSON.parse(ex).dir), ex);

  // --- 8. 导出位置：可看、可改、可恢复默认 ---
  await evaluate(`[...document.querySelectorAll('.tab')].find(t => t.dataset.tab === 'synth').click()`);
  await sleep(500);
  const ed = await evaluate(`(async () => {
    const h = await (await fetch('/api/settings')).json();
    return JSON.stringify({
      shown: (document.querySelector('#exportDirPath') || {}).textContent || '',
      want: h.exportDir || '',
      change: !!document.querySelector('#btnChangeExports'),
      open: !!document.querySelector('#btnOpenExports')
    });
  })()`);
  const edj = JSON.parse(ed);
  check('合成页显示导出位置', edj.shown === edj.want && edj.shown.length > 4, ed);
  check('有「更改…」与「打开文件夹」按钮', edj.change && edj.open, edj);

  const tmpDir = 'D:\\文档\\英语听力\\data\\tmp\\export-test';
  const setRes = await evaluate(`(async () => {
    const r = await fetch('/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exportDir: ${JSON.stringify(tmpDir)} })
    });
    return JSON.stringify({ status: r.status, body: await r.json() });
  })()`);
  check('可以改导出位置', setRes.includes('export-test'), setRes);
  const back = await evaluate(`(async () => (await (await fetch('/api/settings')).json()).exportDir)()`);
  check('改完能读回', back === tmpDir, back);

  await evaluate(`(async () => fetch('/api/settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: true })
  }))()`);
  const back2 = await evaluate(`(async () => (await (await fetch('/api/settings')).json()).exportDir)()`);
  check('可以恢复默认', /听匠$/.test(back2), back2);
} catch (e) {
  console.log('FAIL 运行出错: ' + e.message);
  results.push({ name: 'run', ok: false });
} finally {
  try { ws?.close(); } catch { }
  chrome.kill();
  await sleep(400);
  const pass = results.filter(r => r.ok).length;
  console.log(`\n==== ${pass}/${results.length} 通过 ====`);
  process.exit(pass === results.length ? 0 : 1);
}
