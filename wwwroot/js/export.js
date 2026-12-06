/* 导出：WAV / MP3 流式编码 + 文本稿 */

export const WAV_SR = 44100;
export const MP3_SR = 44100;
export const MP3_KBPS = 128;

function* resampledBlocks(samples, srcRate, dstRate, frames) {
  const ratio = srcRate / dstRate;
  const total = Math.max(0, Math.floor(samples.length / ratio));
  let pos = 0;
  while (pos < total) {
    const n = Math.min(frames, total - pos);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (pos + i) * ratio;
      const i0 = x | 0;
      const frac = x - i0;
      const a = samples[i0] || 0;
      const b = i0 + 1 < samples.length ? samples[i0 + 1] : a;
      out[i] = a + (b - a) * frac;
    }
    pos += n;
    yield out;
  }
}

function toInt16(block, out) {
  for (let i = 0; i < block.length; i++) {
    let v = block[i];
    v = v < -1 ? -1 : v > 1 ? 1 : v;
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

const tick = () => new Promise(r => setTimeout(r, 0));

export async function* wavStream(mix, opts = {}) {
  const sr = opts.sampleRate || WAV_SR;
  const channels = opts.channels || 2;
  const srcRate = mix.sampleRate;
  const frames = Math.floor(mix.samples.length * sr / srcRate);
  const dataBytes = frames * channels * 2;
  const header = new ArrayBuffer(44);
  const dv = new DataView(header);
  const ws = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); ws(8, 'WAVE');
  ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, channels, true); dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * channels * 2, true); dv.setUint16(32, channels * 2, true);
  dv.setUint16(34, 16, true); ws(36, 'data'); dv.setUint32(40, dataBytes, true);
  yield new Uint8Array(header);

  const blockFrames = 8192;
  const i16 = new Int16Array(blockFrames);
  const bytes = new Uint8Array(blockFrames * channels * 2);
  let count = 0;
  for (const fl of resampledBlocks(mix.samples, srcRate, sr, blockFrames)) {
    toInt16(fl, i16);
    const view = new DataView(bytes.buffer, 0, fl.length * channels * 2);
    let o = 0;
    for (let i = 0; i < fl.length; i++) {
      const v = i16[i];
      for (let c = 0; c < channels; c++) { view.setInt16(o, v, true); o += 2; }
    }
    yield bytes.slice(0, o);
    if ((++count & 15) === 0) await tick();
  }
}

export async function* mp3Stream(mix, opts = {}) {
  if (typeof lamejs === 'undefined') throw new Error('MP3 编码器未加载');
  const enc = new lamejs.Mp3Encoder(2, MP3_SR, MP3_KBPS);
  const blockFrames = 1152;
  const left = new Int16Array(blockFrames);
  const right = new Int16Array(blockFrames);
  let count = 0;
  for (const fl of resampledBlocks(mix.samples, mix.sampleRate, MP3_SR, blockFrames)) {
    const n = fl.length;
    const l = n === blockFrames ? left : new Int16Array(n);
    const r = n === blockFrames ? right : new Int16Array(n);
    toInt16(fl, l);
    r.set(l);
    const data = enc.encodeBuffer(l, r);
    if (data.length > 0) yield new Uint8Array(data);
    if ((++count & 7) === 0) await tick();
  }
  const end = enc.flush();
  if (end.length > 0) yield new Uint8Array(end);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 优先用「另存为」直接流式写盘，避免大文件占用浏览器内存；不支持时退回 Blob 下载。
 */
export async function saveStream(filename, mime, ext, generator, onProgress) {
  // 独立窗口版统一走「下载」通道：由外壳把文件重定向到设置好的导出文件夹，
  // 避免再弹一次系统「另存为」对话框（用户已经在设置里定好位置了）。
  const inShell = !!(window.chrome && window.chrome.webview);
  if (window.showSaveFilePicker && !inShell) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: ext.toUpperCase() + ' 音频', accept: { [mime]: ['.' + ext] } }]
      });
      const writable = await handle.createWritable();
      let bytes = 0;
      for await (const chunk of generator) {
        await writable.write(chunk);
        bytes += chunk.byteLength;
        if (onProgress) onProgress(bytes);
      }
      await writable.close();
      return { mode: 'file', bytes, name: handle.name || filename };
    } catch (e) {
      if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) return { mode: 'cancelled' };
      console.warn('[export] 另存为失败，回退下载', e);
    }
  }
  const parts = [];
  let bytes = 0;
  for await (const chunk of generator) {
    parts.push(chunk);
    bytes += chunk.byteLength;
    if (onProgress) onProgress(bytes);
  }
  const blob = new Blob(parts, { type: mime });
  downloadBlob(blob, filename);
  return { mode: 'download', bytes };
}

export function safeFileName(name) {
  return String(name || '听力音频').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '听力音频';
}

export function buildScriptText(project, mix) {
  const lines = [];
  lines.push(project.title || '英语听力');
  lines.push('='.repeat(50));
  const total = project.sections.reduce((n, s) => n + s.segments.length, 0);
  lines.push(`共 ${project.sections.length} 个大题，${total} 个段落` + (mix ? `，音频时长 ${fmtDur(mix.duration)}` : ''));
  lines.push('');
  let qno = 0;
  project.sections.forEach((sec, si) => {
    const mark = mix?.markers?.[si];
    lines.push(`【${sec.title}】` + (mark ? `  （${fmtDur(mark.time)}）` : ''));
    for (const seg of sec.segments) {
      if (seg.type === 'wait') { lines.push(`    [等待 ${seg.waitSeconds} 秒]`); continue; }
      if (seg.type === 'beep') { lines.push('    [提示音]'); continue; }
      if (seg.type === 'audio') {
        lines.push(`    [音频] ${seg.assetName || '（未选择）'}（${fmtDur(seg.assetDuration)}）` + (seg.repeat > 1 ? ` 重复 ${seg.repeat} 遍` : ''));
        continue;
      }
      if (seg.type === 'question') {
        qno++;
        const off = project.settings.readQuestions === false ? '（不朗读）' : '';
        lines.push(`  ${qno}. ${seg.text.replace(/\n/g, ' ')}${off}`);
        if (seg.repeat > 1) lines.push(`     （重复 ${seg.repeat} 遍）`);
        continue;
      }
      if (seg.type === 'options') {
        const rows = seg.text.split('\n').filter(t => t.trim());
        rows.forEach((t, i) => {
          const off = i === rows.length - 1 && project.settings.readOptions === false ? '（不朗读）' : '';
          lines.push('     ' + t.trim() + off);
        });
        continue;
      }
      const tag = seg.type === 'instruction' ? '指令' : seg.type === 'dialogue' ? '对话' : '短文';
      lines.push(`  [${tag}]`);
      seg.text.split('\n').forEach(t => t.trim() && lines.push('    ' + t.trim()));
      if (seg.repeat > 1) lines.push(`     （${seg.sentenceMode ? '逐句' : '整段'}重复 ${seg.repeat} 遍）`);
    }
    lines.push('');
  });
  lines.push('（由听匠 ListenCraft 生成）');
  return lines.join('\n');
}

function fmtDur(sec) {
  sec = Math.round(sec || 0);
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

/**
 * 导出「试卷」纯文本（给考生看的题目纸，不是朗读稿）：
 * 大题标题 + 题号 + 题干 + 选项，可选中是否带上中文指令。
 */
export function buildExamText(project, opts = {}) {
  const withInstruction = !!opts.withInstruction;
  const lines = [];
  const title = (project.title || '未命名试卷').trim();
  if (title) { lines.push(title); lines.push(''); }

  let no = 0;
  for (const sec of project.sections || []) {
    const body = [];
    for (const seg of sec.segments || []) {
      if (seg.type === 'question') {
        const text = (seg.text || '').replace(/\n+/g, ' ').trim();
        no++;
        if (body.length) body.push('');
        body.push(`${no}. ${text || '（题干为空）'}`);
      } else if (seg.type === 'options') {
        const rows = (seg.text || '').split('\n').map(t => t.trim()).filter(Boolean);
        rows.forEach(t => body.push('   ' + t.replace(/^([A-Z])[.、)．]\s*/, '$1. ')));
      } else if (withInstruction && seg.type === 'instruction') {
        const text = (seg.text || '').trim();
        if (!text) continue;
        if (body.length) body.push('');
        body.push('【' + text + '】');
      }
    }
    if (!body.length) continue;
    if (lines.length) lines.push('');
    lines.push(sec.title || '');
    lines.push('');
    lines.push(...body);
  }
  if (!no) lines.push('', '（这份试卷还没有题目）');
  lines.push('', '—— 听匠 ListenCraft 导出');
  return lines.join('\n');
}

