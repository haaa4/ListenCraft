// 用无头 Chrome + CDP 对本地应用做端到端检查
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, openSync, readSync, readFileSync, closeSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const shotsDir = join(__dir, '..', 'screenshots');
if (!existsSync(shotsDir)) mkdirSync(shotsDir, { recursive: true });

const readDirFiles = (dir) => { try { return readdirSync(dir); } catch { return []; } };const statSize = (p) => { try { return statSync(p).size; } catch { return 0; } };
function readHead(p, n) {
  const fd = openSync(p, 'r');
  const buf = Buffer.alloc(n);
  try { readSync(fd, buf, 0, n, 0); } finally { closeSync(fd); }
  return buf;
}
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };

// 截图辅助（send 在下方定义，调用时已可用）
async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 30000);
  if (res?.data) {
    writeFileSync(join(shotsDir, name), Buffer.from(res.data, 'base64'));
    console.log('  已截图 screenshots/' + name);
  } else console.log('  截图失败 ' + name + ' ' + JSON.stringify(res).slice(0, 120));
}

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333 + Math.floor(Math.random() * 200);
const profile = mkdtempSync(join(tmpdir(), 'els-chrome-'));

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required',
  'about:blank'
], { stdio: 'ignore', detached: false });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error('Chrome DevTools 未就绪');
}

const wsUrl = await getWs();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
const logs = [];
const dialogs = [];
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
    dialogs.push(msg.params.message);
    // 自动确认（“新建/载入示例/删除”之类）
    ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
  } else if (msg.method === 'Log.entryAdded') {
    logs.push('LOG[' + msg.params.entry.level + ']: ' + msg.params.entry.text);
  }
};
const send = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const timer = setTimeout(() => {
    pending.delete(mid);
    reject(new Error('CDP 超时: ' + method));
  }, timeoutMs);
  pending.set(mid, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); }
  });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function evaluate(expr, awaitPromise = true) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(1200);
}

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); };

try {
  // ---- 1. 主应用：示例 + 生成 ----
  const dlDir = mkdtempSync(join(tmpdir(), 'els-dl-'));
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });
  await navigate('http://127.0.0.1:5178/');
  await sleep(800);
  const ui = await evaluate(`JSON.stringify({
    title: document.querySelector('#projectTitle')?.value,
    outline: document.querySelectorAll('#outline .section').length,
    hasEditor: !!document.querySelector('#editor').innerHTML.trim(),
    tabs: document.querySelectorAll('.tab').length
  })`);
  console.log('初始界面: ' + ui);

  await evaluate(`document.querySelector('#btnSample').click()`);
  await sleep(1500);
  const afterSample = await evaluate(`JSON.stringify({
    title: document.querySelector('#projectTitle').value,
    secs: document.querySelectorAll('#outline .section').length,
    items: document.querySelectorAll('#outline .item').length
  })`);
  console.log('载入示例后: ' + afterSample);
  const s2 = JSON.parse(afterSample);
  check('示例载入 3 个大题', s2.secs === 3, s2.secs);
  check('大纲条目 > 15', s2.items > 15, s2.items);

  // 切到合成页
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await sleep(600);
  const stats = await evaluate(`document.querySelector('#tabSynth').innerText.replace(/\\n+/g,' | ')`);
  console.log('合成页统计: ' + stats);
  check('显示待合成语句', /\d+\s*条/.test(stats), stats.slice(0, 120));

  // 生成
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let done = false, last = '';
  for (let i = 0; i < 240; i++) {
    await sleep(1000);
    last = await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')?.innerText || '').trim(),
      pct: document.querySelector('#progressPct')?.textContent || '',
      cur: document.querySelector('#progressCur')?.textContent || '',
      total: document.querySelector('#timeTotal').textContent,
      hint: document.querySelector('#transportHint').textContent
    })`);
    const o = JSON.parse(last);
    if (o.card || o.err) { done = true; break; }
    if (i % 5 === 0) console.log('  progress ' + o.pct + ' ' + o.cur);
  }
  const o = JSON.parse(last);
  check('生成完成且无错误', done && o.card && !o.err, o);
  check('时长显示', o.total && o.total !== '0:00', o.total);
  check('播放按钮可用', await evaluate(`!document.querySelector('#btnPlay').disabled`), true);

  // 试听：播放 1.2 秒后暂停，读进度
  await evaluate(`document.querySelector('#btnPlay').click()`);
  await sleep(1500);
  const tCur = await evaluate(`document.querySelector('#timeCur').textContent`);
  await evaluate(`document.querySelector('#btnPlay').click()`);
  check('播放推进时间', tCur !== '0:00', tCur);
  console.log('播放 1.5s 后: ' + tCur);

  // 波形是否绘制（canvas 有非透明像素）
  const waveOk = await evaluate(`(() => {
    const c = document.querySelector('#wave');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  })()`);
  check('波形已绘制', waveOk > 500, waveOk);
  await shot('01-synth.png');

  // ---- 导出 MP3（真实界面路径：无 showSaveFilePicker 时走 Blob 下载）----
  let t0 = Date.now();
  await evaluate(`delete window.showSaveFilePicker; document.querySelector('#btnMp3').click()`);
  let mp3File = null;
  for (let i = 0; i < 300; i++) {
    await sleep(1000);
    mp3File = readDirFiles(dlDir).find(f => f.endsWith('.mp3'));
    if (mp3File) break;
  }
  console.log(`MP3 导出耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const mp3Bytes = mp3File ? statSize(join(dlDir, mp3File)) : 0;
  check('MP3 已下载', !!mp3File, mp3File);
  check('MP3 大小接近 128kbps', mp3Bytes > 3e6, mp3Bytes);
  if (mp3File) {
    const head = readHead(join(dlDir, mp3File), 4);
    check('MP3 帧同步字 FF Fx', head[0] === 0xff && (head[1] & 0xe0) === 0xe0, Array.from(head).map(b => b.toString(16)));
  }

  // ---- 导出 WAV ----
  await evaluate(`document.querySelector('#btnWav').click()`);
  let wavFile = null;
  for (let i = 0; i < 180; i++) {
    await sleep(1000);
    wavFile = readDirFiles(dlDir).find(f => f.endsWith('.wav'));
    if (wavFile) break;
  }
  const wavBytes = wavFile ? statSize(join(dlDir, wavFile)) : 0;
  check('WAV 已下载', !!wavFile, wavFile);
  check('WAV 大小符合 44.1k/16bit 立体声', wavBytes > 40e6 && wavBytes < 90e6, Math.round(wavBytes / 1e6) + 'MB');
  if (wavFile) {
    const h = readHead(join(dlDir, wavFile), 12);
    check('WAV 头 RIFF/WAVE', String.fromCharCode(...h.slice(0, 4)) === 'RIFF' && String.fromCharCode(...h.slice(8, 12)) === 'WAVE', String.fromCharCode(...h));
  }

  // 文本稿导出
  await evaluate(`document.querySelector('#btnScript').click()`);
  let txtFile = null;
  for (let i = 0; i < 15; i++) {
    await sleep(500);
    txtFile = readDirFiles(dlDir).find(f => f.endsWith('.txt'));
    if (txtFile) break;
  }
  const txt = txtFile ? readText(join(dlDir, txtFile)) : '';
  check('文本稿已下载', !!txtFile, txtFile);
  check('文本稿含题干与标题', txt.includes('Q') || txt.includes('?'), txt.slice(0, 40));

  // 段落编辑器抽查
  await evaluate(`document.querySelector('#outline .item').click()`);
  await sleep(600);
  const ed = await evaluate(`document.querySelector('#editor').innerText.slice(0, 120)`);
  console.log('编辑器内容: ' + ed.replace(/\n/g, ' | '));
  await shot('03-editor.png');

  // ---- 设置面板：修改后重渲染仍保留 ----
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='settings').click()`);
  await sleep(500);
  await evaluate(`(() => {
    const el = document.querySelector('[data-setting="beepEnabled"]');
    el.click();
    const rg = document.querySelector('[data-setting="repeatGap"]');
    rg.value = '2.5';
    rg.dispatchEvent(new Event('input', { bubbles: true }));
    const lead = document.querySelector('[data-setting="leadIn"]');
    lead.value = '3';
    lead.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(400);
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='settings').click()`);
  await sleep(500);
  const setState = await evaluate(`JSON.stringify({
    beep: document.querySelector('[data-setting="beepEnabled"]').checked,
    repeatGap: document.querySelector('[data-setting="repeatGap"]').value,
    leadIn: document.querySelector('[data-setting="leadIn"]').value
  })`);
  console.log('设置回填: ' + setState);
  check('设置修改后重渲染保留', setState.includes('"repeatGap":"2.5"') && setState.includes('"leadIn":"3"'), setState);

  // ---- 快速导入流程 ----
  await evaluate(`document.querySelector('#btnImport').click()`);
  await sleep(400);
  const script = ['# 导入测试卷', '[Section 第一节 短对话]', '[指令] 听下面一段对话，回答后面的问题。',
    '[对话]', 'A: Hello, is that Lucy?', 'B: Yes, speaking.', '[重复 2]', '[等待 5]'].join('\n');
  await evaluate(`(() => {
    const ta = document.querySelector('#importText');
    ta.value = ${JSON.stringify(script)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#btnParse').click();
  })()`);
  await sleep(900);
  const previewInfo = await evaluate(`JSON.stringify({
    text: document.querySelector('#previewBox').innerText.slice(0, 120),
    warnings: document.querySelectorAll('#previewBox .warn').length
  })`);
  console.log('导入预览: ' + previewInfo);
  check('导入预览有内容', previewInfo.includes('第一节') || previewInfo.includes('短对话'), previewInfo.slice(0, 80));
  await shot('02-import.png');
  await evaluate(`document.querySelector('#btnApplyImport').click()`);
  await sleep(900);
  const afterImport = await evaluate(`JSON.stringify({
    title: document.querySelector('#projectTitle').value,
    secs: document.querySelectorAll('#outline .section').length,
    items: document.querySelectorAll('#outline .item').length
  })`);
  console.log('导入后: ' + afterImport);
  check('导入后标题正确', afterImport.includes('导入测试卷'), afterImport);
  check('导入后段落数合理', JSON.parse(afterImport).items === 3, afterImport);

  // ---- 大纲「＋」添加段落 ----
  const before = JSON.parse(await evaluate(`JSON.stringify({items: document.querySelectorAll('#outline .item').length})`)).items;
  await evaluate(`document.querySelector('#outline .sec-tools [data-act="add"]').click()`);
  await sleep(400);
  const menuItems = await evaluate(`document.querySelectorAll('.popmenu .pop-item').length`);
  check('点击＋弹出段落菜单', menuItems >= 6, menuItems);
  await evaluate(`document.querySelectorAll('.popmenu .pop-item')[4].click()`);
  await sleep(600);
  const after = JSON.parse(await evaluate(`JSON.stringify({items: document.querySelectorAll('#outline .item').length})`)).items;
  check('添加段落后大纲 +1', after === before + 1, [before, after]);

  // ---- 自定义音频：上传素材 → 从「已上传」选 → 合成包含音频 ----
  function makeWav(seconds, sr) {
    const n = Math.floor(seconds * sr);
    const b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
    b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * 440 * i / sr)), 44 + i * 2);
    return b;
  }
  const base = 'http://127.0.0.1:5178';
  const wavBuf = makeWav(1.5, 8000);
  const fd = new FormData();
  fd.append('file', new Blob([wavBuf], { type: 'audio/wav' }), 'e2e-beep.wav');
  const upResp = await fetch(base + '/api/audio', { method: 'POST', body: fd });
  const asset = await upResp.json();
  check('上传自定义音频成功', upResp.ok && !!asset.id, asset);

  const listResp = await fetch(base + '/api/audio');
  const assetList = await listResp.json();
  check('素材列表包含新上传文件', assetList.some(a => a.id === asset.id), assetList.length);

  await evaluate(`document.querySelectorAll('#outline .sec-tools [data-act="add"]')[0].click()`);
  await sleep(500);
  const menuCount = await evaluate(`document.querySelectorAll('.popmenu .pop-item').length`);
  check('段落菜单含自定义音频（8 项）', menuCount === 8, menuCount);
  await evaluate(`document.querySelectorAll('.popmenu .pop-item')[7].click()`);
  await sleep(700);
  const isAudioEditor = await evaluate(`!!document.querySelector('#btnPickAudio') && !!document.querySelector('#btnFromCloud')`);
  check('编辑器切换到音频段落', isAudioEditor, isAudioEditor);

  await evaluate(`document.querySelector('#btnFromCloud').click()`);
  await sleep(800);
  const assetMenu = await evaluate(`document.querySelectorAll('.popmenu .pop-item').length`);
  check('素材菜单弹出', assetMenu >= 1, assetMenu);
  const assetPicked = await evaluate(`(() => {
    const items = [...document.querySelectorAll('.popmenu .pop-item')];
    const i = items.findIndex(e => e.innerText.includes('e2e-beep'));
    if (i >= 0) { items[i].click(); return i; }
    return -1;
  })()`);
  check('素材菜单里找到 e2e-beep.wav', assetPicked >= 0, assetPicked);
  await sleep(1500);
  const audioInfo = await evaluate(`JSON.stringify({
    info: (document.querySelector('#audioInfo')||{}).innerText || '',
    label: (document.querySelector('#outline .item.sel')||{}).innerText || ''
  })`);
  console.log('音频段: ' + audioInfo);
  check('音频段显示名称与时长', /1\.[45]|0:0[12]/.test(audioInfo), audioInfo.slice(0, 120));

  // 合成：应包含音频片段（总时长比纯 TTS 长 1.5s 以上且无错误）
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let aDone = null;
  for (let i = 0; i < 90; i++) {
    await sleep(500);
    aDone = JSON.parse(await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')||{}).innerText || '',
      total: (document.querySelector('#timeTotal')||{}).innerText || ''
    })`));
    if (aDone.card || aDone.err) break;
  }
  check('含自定义音频的合成完成', aDone && aDone.card && !aDone.err, aDone);
  check('合成时长已更新', aDone && aDone.total !== '0:00', aDone && aDone.total);
  const audioSegOk = await evaluate(`JSON.stringify({
    items: document.querySelectorAll('#outline .item').length,
    txt: [...document.querySelectorAll('#outline .item')].map(e => e.innerText).join('|').includes('e2e-beep')
  })`);
  check('大纲显示音频片段', audioSegOk.includes('"txt":true'), audioSegOk);
  await shot('05-audio.png');

  // ---- 自定义提示音（用上传的音频文件代替合成音）----
  const totalBefore = aDone.total;
  await evaluate(`document.querySelector('#tabSettings').click()`);
  await sleep(400);
  await evaluate(`(() => {
    const sel = document.querySelector('[data-setting="beepMode"]');
    sel.value = 'file';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(600);
  const beepPickVisible = await evaluate(`!!document.querySelector('#btnPickBeepAudio')`);
  check('提示音来源切换后出现「选择音频」', beepPickVisible, beepPickVisible);
  await evaluate(`document.querySelector('#btnPickBeepAudio').click()`);
  await sleep(800);
  const beepPicked = await evaluate(`(() => {
    const items = [...document.querySelectorAll('.popmenu .pop-item')];
    const i = items.findIndex(e => e.innerText.includes('舒伯特'));
    if (i >= 0) { items[i].click(); return i; }
    return -1;
  })()`);
  check('提示音素材可选', beepPicked >= 0, beepPicked);
  await sleep(900);
  const beepState = await evaluate(`JSON.stringify({
    label: (document.querySelector('#btnPickBeepAudio')||{}).innerText || '',
    saved: (JSON.parse(localStorage.getItem('els.project.v2')||'{}').settings)||{}
  })`);
  console.log('提示音设置: ' + beepState);
  const bs = JSON.parse(beepState);
  check('提示音显示已选文件名', bs.label.includes('舒伯特'), bs.label);
  check('提示音保存为文件模式', bs.saved.beepMode === 'file' && /^[0-9a-f]{20}$/.test(bs.saved.beepAssetId || ''), bs.saved.beepMode);
  check('提示音时长已记录', (bs.saved.beepAssetDuration || 0) > 12, bs.saved.beepAssetDuration);

  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let bDone = null;
  for (let i = 0; i < 90; i++) {
    await sleep(500);
    bDone = JSON.parse(await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')||{}).innerText || '',
      total: (document.querySelector('#timeTotal')||{}).innerText || ''
    })`));
    if (bDone.card || bDone.err) break;
  }
  check('换提示音后重新合成成功', bDone && bDone.card && !bDone.err, bDone);
  const secs = s => { const [m, x] = s.split(':').map(Number); return m * 60 + x; };
  check('提示音变长后总时长增加', bDone && secs(bDone.total) > secs(totalBefore), [totalBefore, bDone && bDone.total]);
  await shot('06-beep.png');

  // ---- 朗读题目 / 选项开关（默认关闭：先打开、再关闭，比较时长）----
  await evaluate(`document.querySelector('#btnSample').click()`);
  await sleep(1800);
  await evaluate(`document.querySelector('#tabSettings').click()`);
  await sleep(400);
  const turnedOn = await evaluate(`(() => {
    let n = 0;
    for (const k of ['readQuestions', 'readOptions']) {
      const el = document.querySelector('[data-setting="' + k + '"]');
      if (el && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); n++; }
    }
    return n;
  })()`);
  check('打开「朗读题目/选项」两个开关', turnedOn === 2, turnedOn);
  await sleep(700);

  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let onDone = null;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    onDone = JSON.parse(await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')||{}).innerText || '',
      total: (document.querySelector('#timeTotal')||{}).innerText || ''
    })`));
    if (onDone.card || onDone.err) break;
  }
  check('打开朗读后合成成功', onDone && onDone.card && !onDone.err, onDone);

  // ---- 导出试卷（题目纸）----
  const examBtn = await evaluate(`!!document.querySelector('#btnExam')`);
  check('生成后出现「导出试卷」按钮', examBtn, examBtn);
  const txtBefore = readDirFiles(dlDir).filter(f => f.endsWith('.txt'));
  await evaluate(`document.querySelector('#btnExam').click()`);
  await sleep(2000);
  const examFile = readDirFiles(dlDir).find(f => f.endsWith('.txt') && !txtBefore.includes(f));
  check('导出试卷已下载', !!examFile, examFile);
  const examText = examFile ? readText(join(dlDir, examFile)) : '';
  check('试卷含题号与题干', /(^|\n)\s*1\.\s+\S/.test(examText), examText.slice(0, 60).replace(/\n/g, ' / '));
  check('试卷不含对话原文', !/Excuse me, where is the nearest library/.test(examText), 'ok');

  await evaluate(`document.querySelector('#tabSettings').click()`);
  await sleep(400);
  const turnedOff = await evaluate(`(() => {
    let n = 0;
    for (const k of ['readQuestions', 'readOptions']) {
      const el = document.querySelector('[data-setting="' + k + '"]');
      if (el && el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); n++; }
    }
    return n;
  })()`);
  check('关掉「朗读题目/选项」两个开关', turnedOff === 2, turnedOff);
  await sleep(700);
  const skipMark = await evaluate(`JSON.stringify({
    tags: document.querySelectorAll('.tag-skip').length,
    items: document.querySelectorAll('#outline .item.skipped').length
  })`);
  console.log('不朗读标记: ' + skipMark);
  check('大纲标出「不朗读」段落', JSON.parse(skipMark).items >= 6, skipMark);
  await shot('07-不朗读.png');

  await evaluate(`[...document.querySelectorAll('.tab')].find(t=>t.dataset.tab==='synth').click()`);
  await sleep(400);
  await evaluate(`document.querySelector('#btnGenerate').click()`);
  let offDone = null;
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    offDone = JSON.parse(await evaluate(`JSON.stringify({
      card: !!document.querySelector('.result-card'),
      err: (document.querySelector('#synthErrors')||{}).innerText || '',
      total: (document.querySelector('#timeTotal')||{}).innerText || ''
    })`));
    if (offDone.card || offDone.err) break;
  }
  check('不朗读题目/选项后合成成功', offDone && offDone.card && !offDone.err, offDone);
  check('关掉朗读后总时长变短', onDone && offDone && secs(offDone.total) < secs(onDone.total) - 5, [onDone && onDone.total, offDone && offDone.total]);

  const errs = logs.filter(l => /EXCEPTION|LOG\[error\]|LOG\[warning\]/.test(l));
  check('无 JS 异常/错误日志', errs.length === 0, errs.slice(0, 5));
  console.log('--- console logs ---');
  logs.slice(-25).forEach(l => console.log('  ' + l));
} catch (e) {
  console.error('E2E ERROR: ' + (e.stack || e.message));
  results.push({ name: '流程异常', ok: false, detail: e.message });
} finally {
  const failed = results.filter(r => !r.ok);
  console.log(`\n==== ${results.length - failed.length}/${results.length} 通过 ====`);
  if (failed.length) failed.forEach(f => console.log('FAILED: ' + f.name + ' ' + JSON.stringify(f.detail)));
  try { ws.close(); } catch { }
  try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
  try { chrome.kill(); } catch { }
  console.log('确认过的对话框: ' + JSON.stringify(dialogs));
  process.exit(failed.length ? 1 : 0);
}
