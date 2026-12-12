/* 数据模型、合成计划、文稿解析 —— 不依赖 DOM */

export const VERSION = 1;

export const TYPES = {
  instruction: { label: '中文指令', icon: 'memo', defGap: 1.2, lang: 'zh', hint: '中文说明文字，使用中文音色。' },
  passage:     { label: '英文短文', icon: 'book', defGap: 1.5, lang: 'en', hint: '英文段落或短文。可勾选「逐句重复」用于听写。' },
  dialogue:    { label: '英文对话', icon: 'chat', defGap: 1.5, lang: 'en', hint: '每行一句，用「A:」「B:」区分说话人。' },
  question:    { label: '英文题目', icon: 'question', defGap: 2.0, lang: 'en', hint: '英文题干。可自动朗读题号。' },
  options:     { label: '英文选项', icon: 'list', defGap: 1.0, lang: 'en', hint: '每行一个选项，如「A. apple」。' },
  wait:        { label: '等待/停顿', icon: 'clock', defGap: 0,   lang: null, hint: '纯静音，用于答题时间。' },
  beep:        { label: '提示音',   icon: 'bell', defGap: 0.5, lang: null, hint: '插入一声提示音。' },
  audio:       { label: '自定义音频', icon: 'music', defGap: 0.8, lang: null, hint: '插入一段你自己的音频（英语新闻、歌曲、现成录音等）。' }
};

export const DEFAULT_SETTINGS = {
  enVoice: 'en-US-AriaNeural',
  enVoiceAlt: 'en-US-GuyNeural',
  zhVoice: 'zh-CN-XiaoxiaoNeural',
  rate: 0, pitch: 0, volume: 0,
  leadIn: 1.5, tailOut: 2.5,
  gapInstruction: 1.2, gapPassage: 1.5, gapDialogue: 1.5, gapQuestion: 2.0, gapOptions: 1.0,
  repeatGap: 1.0, sentenceGap: 1.2,
  dialogueGap: 0.25, trimSpeech: true,
  sayQuestionNumbers: false,
  readQuestions: false, readOptions: false,
  beepEnabled: true, beepBeforeSection: true, beepFreq: 880, beepDuration: 0.35, beepVolume: 0.22,
  beepMode: 'file', beepPattern: 'single',
  beepAssetId: '6facc5a55360c12f23b0', beepAssetName: '（自带）叮咚.mp3', beepAssetDuration: 2.064,
  musicEnabled: false, musicVolume: 0.08, musicFadeIn: 2, musicFadeOut: 3
};

export const FALLBACK_VOICES = [
  ['en-US-AriaNeural', 'en-US', 'Female'], ['en-US-GuyNeural', 'en-US', 'Male'],
  ['en-US-JennyNeural', 'en-US', 'Female'], ['en-US-ChristopherNeural', 'en-US', 'Male'],
  ['en-US-EricNeural', 'en-US', 'Male'], ['en-US-MichelleNeural', 'en-US', 'Female'],
  ['en-US-RogerNeural', 'en-US', 'Male'], ['en-US-SteffanNeural', 'en-US', 'Male'],
  ['en-GB-SoniaNeural', 'en-GB', 'Female'], ['en-GB-RyanNeural', 'en-GB', 'Male'],
  ['en-GB-LibbyNeural', 'en-GB', 'Female'], ['en-GB-ThomasNeural', 'en-GB', 'Male'],
  ['en-AU-NatashaNeural', 'en-AU', 'Female'], ['en-AU-WilliamNeural', 'en-AU', 'Male'],
  ['en-CA-ClaraNeural', 'en-CA', 'Female'], ['en-CA-LiamNeural', 'en-CA', 'Male'],
  ['en-IN-NeerjaNeural', 'en-IN', 'Female'], ['en-IN-PrabhatNeural', 'en-IN', 'Male'],
  ['en-IE-EmilyNeural', 'en-IE', 'Female'], ['en-IE-ConnorNeural', 'en-IE', 'Male'],
  ['en-NZ-MollyNeural', 'en-NZ', 'Female'], ['en-NZ-MitchellNeural', 'en-NZ', 'Male'],
  ['en-ZA-LeahNeural', 'en-ZA', 'Female'], ['en-ZA-LukeNeural', 'en-ZA', 'Male'],
  ['en-HK-SamNeural', 'en-HK', 'Male'], ['en-HK-YanNeural', 'en-HK', 'Female'],
  ['zh-CN-XiaoxiaoNeural', 'zh-CN', 'Female'], ['zh-CN-XiaoyiNeural', 'zh-CN', 'Female'],
  ['zh-CN-YunxiNeural', 'zh-CN', 'Male'], ['zh-CN-YunjianNeural', 'zh-CN', 'Male'],
  ['zh-CN-YunyangNeural', 'zh-CN', 'Male'], ['zh-CN-YunxiaNeural', 'zh-CN', 'Male'],
  ['zh-TW-HsiaoChenNeural', 'zh-TW', 'Female'], ['zh-TW-YunJheNeural', 'zh-TW', 'Male']
].map(([shortName, locale, gender]) => ({ shortName, locale, gender, name: shortName.split('-').pop().replace('Neural', '') }));

export function uid(prefix = 's') {
  return prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }

export function newSection(title) {
  return { id: uid('sec'), title: title || '新大题', segments: [] };
}

export function newSegment(type, patch = {}) {
  const base = {
    id: uid('seg'), type, label: '', text: '', voice: '',
    roleVoices: {}, rate: 0, pitch: 0, volume: 0,
    repeat: 1, repeatGap: null, sentenceMode: false,
    gapBefore: 0, gapAfter: null,
    waitSeconds: 15, sayNumber: null, muted: false,
    assetId: '', assetName: '', assetDuration: 0, gain: 0
  };
  return Object.assign(base, patch);
}

/**
 * 随软件一起分发的内置音频（服务端启动时会释放到素材目录）。
 * id 由文件内容哈希生成，任何机器上都一样，所以这里可以直接写死。
 */
export const BUILTIN_ASSETS = [
  { id: '6facc5a55360c12f23b0', name: '（自带）叮咚.mp3', ext: '.mp3', bytes: 40137, duration: 2.064, builtin: true },
  { id: 'd3d4a6e8aa5e4bacaf7a', name: '（自带）海琼斯小夜曲 —— 舒伯特.mp3', ext: '.mp3', bytes: 208234, duration: 13.009, builtin: true }
];

export const BEEP_DEFAULT_ASSET = BUILTIN_ASSETS[0];


export function newProject() {
  const p = { version: VERSION, title: '未命名试卷', settings: { ...DEFAULT_SETTINGS }, sections: [], assets: BUILTIN_ASSETS.map(a => newAsset(a)) };
  const s = newSection('第一部分');
  s.segments.push(newSegment('instruction', { text: '请听下面一段录音，完成后面的题目。' }));
  p.sections.push(s);
  return p;
}

/** 自定义音频素材（提示音、插入的音频片段共用一份清单） */
export function newAsset(patch = {}) {
  return { id: '', name: '', ext: '', bytes: 0, duration: 0, ...patch };
}

export function findAsset(project, id) {
  if (!id) return null;
  return (project.assets || []).find(a => a.id === id) || null;
}

/** 记住某个素材（去重），并补充时长 */
export function rememberAsset(project, asset) {
  if (!project.assets) project.assets = [];
  const i = project.assets.findIndex(a => a.id === asset.id);
  if (i >= 0) project.assets[i] = { ...project.assets[i], ...asset };
  else project.assets.push(newAsset(asset));
  return project.assets.find(a => a.id === asset.id);
}

export function normalizeProject(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const out = {
    version: VERSION,
    title: typeof p.title === 'string' && p.title.trim() ? p.title : '未命名试卷',
    settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}) },
    sections: [],
    assets: []
  };
  const assets = Array.isArray(p.assets) ? p.assets : [];
  for (const a of assets) {
    if (!a || typeof a.id !== 'string' || !a.id) continue;
    out.assets.push(newAsset({
      id: a.id,
      name: typeof a.name === 'string' ? a.name : a.id,
      ext: typeof a.ext === 'string' ? a.ext : '',
      bytes: Number(a.bytes) || 0,
      duration: Number(a.duration) || 0
    }));
  }
  // 内置素材始终可见（旧项目里没有也补上）
  for (const b of BUILTIN_ASSETS) {
    if (!out.assets.some(a => a.id === b.id)) out.assets.push(newAsset(b));
  }
  // 默认提示音引用的素材若不在清单里（比如换了素材名），回退到自带「叮咚」
  if (out.settings.beepMode === 'file' && out.settings.beepAssetId && !out.assets.some(a => a.id === out.settings.beepAssetId)) {
    out.settings.beepAssetId = BEEP_DEFAULT_ASSET.id;
    out.settings.beepAssetName = BEEP_DEFAULT_ASSET.name;
    out.settings.beepAssetDuration = BEEP_DEFAULT_ASSET.duration;
  }
  const secs = Array.isArray(p.sections) ? p.sections : [];
  for (const s of secs) {
    const sec = newSection(s.title || '新大题');
    const segs = Array.isArray(s.segments) ? s.segments : [];
    for (const g of segs) {
      if (!g || !TYPES[g.type]) continue;
      const seg = newSegment(g.type);
      for (const k of Object.keys(seg)) {
        if (g[k] !== undefined && g[k] !== null) seg[k] = g[k];
      }
      if (typeof seg.text !== 'string') seg.text = '';
      seg.repeat = clamp(Number(seg.repeat) || 1, 1, 20);
      seg.waitSeconds = clamp(Number(seg.waitSeconds) || 0, 0, 600);
      seg.roleVoices = (g.roleVoices && typeof g.roleVoices === 'object') ? g.roleVoices : {};
      sec.segments.push(seg);
    }
    out.sections.push(sec);
  }
  if (!out.sections.length) out.sections.push(newSection('第一部分'));
  return out;
}

/* ---------------- 文本切分 ---------------- */

const ABBR = /\b(Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|e\.g|i\.e)\.$/i;

export function splitSentences(text) {
  const clean = String(text || '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!clean) return [];
  const rough = clean.split(/(?<=[.!?…])\s+(?=["'“‘(]?[A-Z0-9])/);
  const out = [];
  for (const part of rough) {
    let s = part.trim();
    if (!s) continue;
    if (out.length && ABBR.test(out[out.length - 1])) {
      out[out.length - 1] += ' ' + s;
    } else {
      out.push(s);
    }
  }
  // 超长句按分号/逗号再切，避免单次 TTS 过长
  const final = [];
  for (const s of out) {
    if (s.length <= 420) { final.push(s); continue; }
    let buf = '';
    for (const piece of s.split(/(?<=[;,，；])\s+/)) {
      if (buf && buf.length + piece.length > 320) { final.push(buf); buf = piece; }
      else buf = buf ? buf + ' ' + piece : piece;
    }
    if (buf) final.push(buf);
  }
  return final;
}

export function matchRole(line) {
  const m = String(line).match(/^\s*([A-Za-z][A-Za-z0-9]{0,3})\s*[:：]\s*([\s\S]*)$/);
  if (!m) return null;
  return { role: m[1].toUpperCase(), text: m[2].trim() };
}

export function parseDialogue(text) {
  const out = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const chunks = line.split(/(?=(?:^|\s)[A-Z][A-Za-z]?\s*[:：]\s*)/).map(x => x.trim()).filter(Boolean);
    for (const ch of chunks) {
      const r = matchRole(ch);
      if (r) { if (r.text) out.push(r); }
      else if (out.length) out[out.length - 1].text += ' ' + ch;
      else out.push({ role: 'A', text: ch });
    }
  }
  return out;
}

export function parseOptions(text) {
  const out = [];
  for (const raw of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^\(?([A-Da-d])[.、)．:：]\s*(.+)$/);
    if (m) out.push({ letter: m[1].toUpperCase(), text: m[2].trim() });
    else if (out.length) out[out.length - 1].text += ' ' + line;
    else out.push({ letter: 'A', text: line });
  }
  return out;
}

/* ---------------- 音色与语速 ---------------- */

export function fmtRate(n) { return (n >= 0 ? '+' : '') + Math.round(n) + '%'; }
export function fmtPitch(n) { return (n >= 0 ? '+' : '') + Math.round(n) + 'Hz'; }

export function effectiveVoice(seg, settings) {
  if (seg.voice) return seg.voice;
  return TYPES[seg.type] && TYPES[seg.type].lang === 'zh' ? settings.zhVoice : settings.enVoice;
}

/* ---------------- 合成计划 ---------------- */

function addUtterance(map, text, voiceKey, rate, pitch, volume) {
  text = text.trim();
  if (!text) return null;
  rate = fmtRate(rate);
  pitch = fmtPitch(pitch);
  volume = fmtRate(volume);
  const key = [voiceKey, rate, pitch, volume, text].join('\u0001');
  if (!map.has(key)) map.set(key, { key, text, voice: voiceKey, rate, pitch, volume });
  return key;
}

/**
 * 把项目展开成可渲染的计划。
 * 返回 { sections:[{title,pieces}], utterances:Map, questionCount, charCount, estSeconds }
 * piece: {kind:'say',key} | {kind:'gap',sec} | {kind:'beep',sec,assetId} | {kind:'clip',assetId,gain,sec}
 */
export function beepSeconds(st) {
  if (st.beepMode === 'file') return Math.max(0.05, Number(st.beepAssetDuration) || 0.5);
  const d = Math.max(0.05, Number(st.beepDuration) || 0.35);
  return st.beepPattern === 'double' ? d * 2 + 0.14 : d;
}

function beepPiece(st) {
  return {
    kind: 'beep',
    sec: beepSeconds(st),
    assetId: st.beepMode === 'file' ? (st.beepAssetId || '') : ''
  };
}

export function buildPlan(project) {
  const st = project.settings;
  const utterances = new Map();
  const sections = [];
  let questionNo = 0;

  const say = (pieces, text, voice, rate, pitch, volume) => {
    const key = addUtterance(utterances, text, voice, rate, pitch, volume);
    if (key) pieces.push({ kind: 'say', key });
    return !!key;
  };

  for (const sec of project.sections) {
    const pieces = [];
    if (st.beepEnabled && st.beepBeforeSection) pieces.push(beepPiece(st));

    for (const seg of sec.segments) {
      if (seg.muted) continue;
      const meta = TYPES[seg.type];
      if (!meta) continue;

      // 「不朗读题目 / 选项」：题号照常计数，但整段跳过（不留多余停顿）
      if (seg.type === 'question') {
        questionNo++;
        if (st.readQuestions === false) continue;
      } else if (seg.type === 'options' && st.readOptions === false) {
        continue;
      }
      const gapBefore = Number(seg.gapBefore) || 0;
      if (gapBefore > 0) pieces.push({ kind: 'gap', sec: gapBefore });

      if (seg.type === 'wait') {
        pieces.push({ kind: 'gap', sec: Math.max(0, Number(seg.waitSeconds) || 0) });
        continue;
      }
      if (seg.type === 'beep') {
        pieces.push(beepPiece(st));
        if (Number(seg.gapAfter) > 0) pieces.push({ kind: 'gap', sec: Number(seg.gapAfter) });
        continue;
      }
      if (seg.type === 'audio') {
        const asset = findAsset(project, seg.assetId);
        const dur = Number(seg.assetDuration) || Number(asset?.duration) || 0;
        if (seg.assetId) {
          const repeat = clamp(Number(seg.repeat) || 1, 1, 20);
          const repeatGap = seg.repeatGap == null ? st.repeatGap : Math.max(0, Number(seg.repeatGap) || 0);
          for (let r = 0; r < repeat; r++) {
            if (r > 0) pieces.push({ kind: 'gap', sec: repeatGap });
            pieces.push({ kind: 'clip', assetId: seg.assetId, gain: Number(seg.gain) || 0, sec: dur });
          }
        }
        let gapAfter = seg.gapAfter == null ? meta.defGap : Number(seg.gapAfter) || 0;
        if (gapAfter > 0) pieces.push({ kind: 'gap', sec: gapAfter });
        continue;
      }

      const text = String(seg.text || '').trim();
      if (!text) continue;

      const rate = clamp((Number(st.rate) || 0) + (Number(seg.rate) || 0), -60, 100);
      const pitch = clamp((Number(st.pitch) || 0) + (Number(seg.pitch) || 0), -100, 100);
      const volume = clamp((Number(st.volume) || 0) + (Number(seg.volume) || 0), -100, 100);
      const repeat = clamp(Number(seg.repeat) || 1, 1, 20);
      const repeatGap = seg.repeatGap == null ? st.repeatGap : Math.max(0, Number(seg.repeatGap) || 0);
      const sentenceGap = st.sentenceGap;

      // 组装本段要朗读的单元
      const units = [];
      if (seg.type === 'dialogue') {
        const lines = parseDialogue(text);
        const roles = [...new Set(lines.map(l => l.role))];
        const lineGap = seg.lineGap == null ? (st.dialogueGap ?? 0.25) : Math.max(0, Number(seg.lineGap) || 0);
        lines.forEach((l, i) => {
          let v = seg.roleVoices?.[l.role];
          if (!v) {
            if (roles.indexOf(l.role) === 0) v = st.enVoice;
            else if (roles.indexOf(l.role) === 1) v = st.enVoiceAlt;
            else if (roles.indexOf(l.role) === 2) v = 'en-GB-SoniaNeural';
            else v = 'en-GB-RyanNeural';
          }
          units.push({ text: l.text, voice: v, gapAfter: i === lines.length - 1 ? 0 : lineGap });
        });
      } else if (seg.type === 'options') {
        const opts = parseOptions(text);
        opts.forEach((o, i) => {
          units.push({ text: o.text, voice: effectiveVoice(seg, st), gapAfter: i === opts.length - 1 ? 0 : 0.45 });
        });
      } else {
        const voice = effectiveVoice(seg, st);
        const sentences = (seg.type === 'passage' && (seg.sentenceMode || repeat > 1))
          ? splitSentences(text) : [text];
        sentences.forEach((s) => units.push({ text: s, voice, gapAfter: 0 }));
      }

      if (!units.length) continue;

      // 题号前缀
      if (seg.type === 'question') {
        const wantNo = seg.sayNumber == null ? !!st.sayQuestionNumbers : !!seg.sayNumber;
        if (wantNo) {
          const first = units[0];
          if (!/^(question|q)\s*\d+/i.test(first.text) && !/^\d+\s*[.、)]/.test(first.text)) {
            first.text = `Question ${questionNo}. ${first.text}`;
          }
        }
      }

      if (seg.sentenceMode) {
        // 逐句模式：每句重复 N 次，句与句之间留 sentenceGap
        for (const u of units) {
          for (let r = 0; r < repeat; r++) {
            if (r > 0) pieces.push({ kind: 'gap', sec: repeatGap });
            say(pieces, u.text, u.voice, rate, pitch, volume);
            if (r < repeat - 1) pieces.push({ kind: 'gap', sec: 0.05 });
          }
          pieces.push({ kind: 'gap', sec: sentenceGap });
        }
        // 去掉末尾多余的句间隔
        if (pieces[pieces.length - 1]?.kind === 'gap') pieces.pop();
      } else {
        for (let r = 0; r < repeat; r++) {
          if (r > 0) pieces.push({ kind: 'gap', sec: repeatGap });
          for (const u of units) {
            say(pieces, u.text, u.voice, rate, pitch, volume);
            if (u.gapAfter) pieces.push({ kind: 'gap', sec: u.gapAfter });
          }
        }
      }

      let gapAfter = seg.gapAfter == null ? meta.defGap : Number(seg.gapAfter) || 0;
      if (seg.type === 'options' && seg.gapAfter == null) gapAfter = st.gapOptions;
      if (seg.type === 'instruction' && seg.gapAfter == null) gapAfter = st.gapInstruction;
      if (seg.type === 'passage' && seg.gapAfter == null) gapAfter = st.gapPassage;
      if (seg.type === 'dialogue' && seg.gapAfter == null) gapAfter = st.gapDialogue;
      if (seg.type === 'question' && seg.gapAfter == null) gapAfter = st.gapQuestion;
      if (gapAfter > 0) pieces.push({ kind: 'gap', sec: gapAfter });
    }
    sections.push({ title: sec.title, pieces });
  }

  let charCount = 0;
  for (const u of utterances.values()) charCount += u.text.length;
  const estSeconds = estimatePlan(sections, utterances);
  return { sections, utterances, questionCount: questionNo, charCount, estSeconds };
}

/* 估算时长：英文约 13.5 字符/秒，中文约 4.6 字符/秒（受语速影响） */
export function estimateTextSeconds(text, ratePct) {
  const t = String(text || '');
  if (!t) return 0;
  let cjk = 0, other = 0;
  for (const ch of t) {
    if (/[\u4e00-\u9fff]/.test(ch)) cjk++;
    else other++;
  }
  const speed = 1 + (Number(ratePct) || 0) / 100;
  const sec = (cjk / 4.6 + other / 13.5) / Math.max(0.4, speed);
  return sec + 0.18;
}

export function estimatePlan(sections, utterances) {
  let t = 0;
  for (const sec of sections) {
    for (const p of sec.pieces) {
      if (p.kind === 'gap') t += p.sec;
      else if (p.kind === 'beep') t += Number(p.sec) || 0.35;
      else if (p.kind === 'clip') t += Number(p.sec) || 0;
      else {
        const u = utterances.get(p.key);
        if (u) t += estimateTextSeconds(u.text, Number(String(u.rate).replace('%', '')) || 0);
      }
    }
  }
  return t;
}

export function projectStats(project) {
  let segs = 0, waits = 0, questions = 0;
  for (const s of project.sections) {
    for (const g of s.segments) {
      segs++;
      if (g.type === 'wait') waits += Number(g.waitSeconds) || 0;
      if (g.type === 'question') questions++;
    }
  }
  return { segs, waits, questions, sections: project.sections.length };
}

export function formatTime(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}

/* ---------------- 文稿解析 ---------------- */

const RE_TAG = /^\[([^\]]+)\]\s*(.*)$/;
const RE_SPEAKER_LINE = /^[A-Z][A-Za-z0-9 .'’\-]{0,14}\s*[:：]\s*\S/;

function parseMetaValue(key, value, meta) {
  key = key.toLowerCase();
  if (key === '标题' || key === 'title') meta.title = value;
  else if (key === '英文音色' || key === '音色' || key === 'envoice') meta.enVoice = value;
  else if (key === '英文对白音色' || key === '对白音色' || key === 'envoicealt') meta.enVoiceAlt = value;
  else if (key === '中文音色' || key === 'zhvoice') meta.zhVoice = value;
  else if (key === '语速' || key === 'rate') meta.rate = parseInt(value, 10) || 0;
  else if (key === '语调' || key === 'pitch') meta.pitch = parseInt(value, 10) || 0;
  else if (key === '音量' || key === 'volume') meta.volume = parseInt(value, 10) || 0;
  else if (key === '朗读题号' || key === '题号') meta.sayQuestionNumbers = /^(是|yes|true|1|开)$/i.test(value.trim());
  else if (key === '朗读题目' || key === '朗读题干' || key === 'readquestions' || key === '朗读问题')
    meta.readQuestions = !/^(否|不|no|false|0|关)$/i.test(value.trim());
  else if (key === '朗读选项' || key === 'readoptions')
    meta.readOptions = !/^(否|不|no|false|0|关)$/i.test(value.trim());
  else if (key === '提示音' || key === 'beep' || key === '提示音文件') {
    const v = value.trim();
    if (/\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i.test(v)) meta.beepAssetName = v;
    else if (/^(自定义|文件|file)$/i.test(v)) meta.beepMode = 'file';
  }
}

export function parseScript(source) {
  const text = String(source || '').replace(/\r\n/g, '\n');
  const warnings = [];
  const meta = {};
  const sections = [];
  let cur = null;
  let block = null;     // {type, lines, roleVoices}
  let lastSeg = null;
  let hasContent = false; // 是否已经产生过任何段落（用于判断「还在试卷开头」）

  const ensureSection = (title) => {
    cur = newSection(title || ('第 ' + (sections.length + 1) + ' 部分'));
    sections.push(cur);
    return cur;
  };
  ensureSection('第一部分');

  const flush = () => {
    if (!block) return;
    const body = block.lines.join('\n').trim();
    const type = block.type;
    const rv = block.roleVoices;
    const pend = {
      voice: block.pendingVoice,
      repeat: block.pendingRepeat,
      repeatGap: block.pendingRepeatGap,
      sentenceMode: block.pendingSentenceMode,
      sayNumber: block.pendingSayNumber
    };
    block = null;
    if (!body) {
      if (type !== 'beep') warnings.push('有一个空的「' + (TYPES[type]?.label || type) + '」块被忽略');
      return;
    }
    const seg = newSegment(type, { text: body });
    hasContent = true;
    if (pend.voice) seg.voice = pend.voice;
    if (pend.repeat) seg.repeat = pend.repeat;
    if (pend.repeatGap != null) seg.repeatGap = pend.repeatGap;
    if (pend.sentenceMode) seg.sentenceMode = true;
    if (pend.sayNumber != null) seg.sayNumber = pend.sayNumber;
    if (rv && Object.keys(rv).length) seg.roleVoices = rv;
    if (type === 'dialogue') {
      const roles = [...new Set(parseDialogue(body).map(l => l.role))];
      seg.label = roles.length ? '对话 ' + roles.join('/') : '对话';
    } else if (type === 'question') {
      seg.label = '第 ' + (sections.reduce((n, s) => n + s.segments.filter(x => x.type === 'question').length, 0) + 1) + ' 题';
    } else if (type === 'instruction') {
      seg.label = '指令';
    } else {
      seg.label = body.slice(0, 14).replace(/\s+/g, ' ');
    }
    cur.segments.push(seg);
    lastSeg = seg;
  };

  const openBlock = (type, extra = {}) => {
    flush();
    block = { type, lines: [], roleVoices: extra.roleVoices || null };
  };

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();

    if (!line) {
      // 空行：对话/短文块内保留分段意义，其余忽略
      if (block) block.lines.push('');
      continue;
    }

    // 元信息
    const metaM = line.match(/^#\s*([^:：]+)\s*[:：]\s*(.+)$/);
    if (metaM) { flush(); parseMetaValue(metaM[1].trim(), metaM[2].trim(), meta); continue; }
    // 「# 试卷标题」这种不带冒号的写法，仅在试卷开头视为标题
    if (/^#/.test(line) && !hasContent) {
      const bare = line.replace(/^#\s*/, '').trim();
      if (bare) { meta.title = bare; continue; }
    }

    const tagM = line.match(RE_TAG);
    if (tagM) {
      const inner = tagM[1].trim();
      const tail = (tagM[2] || '').trim();
      let m;
      // 打开一个文本块，标签后同一行的文字作为块的第一行（支持「[题目] 题干」写法）
      const openWithTail = (type, extra) => {
        openBlock(type, extra);
        if (tail) block.lines.push(tail);
      };

      if ((m = inner.match(/^(?:section|部分|大题)\s*[:：]?\s*(.*)$/i))) {
        flush();
        const title = m[1].trim();
        // 第一个 [Section] 直接复用仍为空白的首节，避免出现「第一部分」空壳
        if (sections.length === 1 && !hasContent && !sections[0].segments.length) {
          if (title) sections[0].title = title;
        } else {
          ensureSection(title || null);
        }
        if (tail) { cur.segments.push(newSegment(/[\u4e00-\u9fff]/.test(tail) ? 'instruction' : 'passage', { text: tail, label: tail.slice(0, 14) })); hasContent = true; }
        continue;
      }
      if ((m = inner.match(/^(?:指令|说明)\s*$/i))) { openWithTail('instruction'); continue; }
      if ((m = inner.match(/^(?:短文|文章|段落|独白|passage)\s*$/i))) { openWithTail('passage'); continue; }
      if ((m = inner.match(/^(?:题目|问题|question)\s*$/i))) { openWithTail('question'); continue; }
      if ((m = inner.match(/^(?:选项|choices?|options?)\s*$/i))) { openWithTail('options'); continue; }
      if ((m = inner.match(/^(?:对话|听力对话|dialogue)\s*(.*)$/i))) {
        const rv = {};
        const rest = m[1].trim();
        if (rest) {
          for (const pair of rest.split(/[,，\s]+/)) {
            const pm = pair.match(/^([A-Za-z][A-Za-z0-9]{0,2})\s*[=:：]\s*(.+)$/);
            if (pm) {
              const val = pm[2].trim();
              if (/^[A-Za-z]{2,3}-[A-Za-z]/.test(val)) rv[pm[1].toUpperCase()] = val;
              else warnings.push('「' + pm[0] + '」里的「' + val + '」不像音色名（音色形如 en-US-GuyNeural），已忽略；如果这是人名，直接写 [对话] 即可');
            } else warnings.push('无法识别的对话音色参数：' + pair);
          }
        }
        openWithTail('dialogue', { roleVoices: Object.keys(rv).length ? rv : null });
        continue;
      }
      if ((m = inner.match(/^(?:等待|停顿|静音|pause|wait)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?$/i))) {
        flush();
        const sec = Math.min(600, Math.max(0, parseFloat(m[1])));
        const seg = newSegment('wait', { waitSeconds: sec, label: '等待 ' + sec + ' 秒' });
        cur.segments.push(seg); lastSeg = seg; hasContent = true;
        continue;
      }
      if ((m = inner.match(/^(?:提示音|beep|滴)\s*(.*)$/i))) {
        flush();
        const seg = newSegment('beep', { label: '提示音' });
        cur.segments.push(seg); lastSeg = seg; hasContent = true;
        continue;
      }
      if ((m = inner.match(/^(?:音频|录音|插入音频|audio|clip)\s*(.*)$/i))) {
        flush();
        const name = m[1].trim();
        const seg = newSegment('audio', {
          label: name ? '音频 ' + name : '自定义音频',
          assetName: name
        });
        cur.segments.push(seg); lastSeg = seg; hasContent = true;
        if (name) warnings.push('「[音频 ' + name + ']」插入后请在右侧选择对应的音频文件（文件名只能手动指定）');
        continue;
      }
      // 修饰命令：如果正在收集文字的块尚未结束，就作用于该块（由 flush 落到新段）；
      // 否则作用于上一个已生成的段落。
      const applyMod = (blockKey, segKey, value) => {
        if (block) block[blockKey] = value;
        else if (lastSeg) lastSeg[segKey] = value;
        else warnings.push('「' + inner + '」前面没有可作用的段落');
      };
      if ((m = inner.match(/^(?:重复|repeat)\s*[:：]?\s*(\d+)\s*(?:遍|次)?$/i))) {
        applyMod('pendingRepeat', 'repeat', clamp(parseInt(m[1], 10) || 1, 1, 20));
        continue;
      }
      if ((m = inner.match(/^(?:逐句|逐句重复)\s*[:：]?\s*(\d+)\s*(?:遍|次)?$/i))) {
        applyMod('pendingSentenceMode', 'sentenceMode', true);
        applyMod('pendingRepeat', 'repeat', clamp(parseInt(m[1], 10) || 1, 1, 20));
        continue;
      }
      if ((m = inner.match(/^(?:间隔|重复间隔|停顿间隔)\s*[:：]?\s*(\d+(?:\.\d+)?)$/i))) {
        applyMod('pendingRepeatGap', 'repeatGap', parseFloat(m[1]));
        continue;
      }
      if ((m = inner.match(/^(?:音色|voice)\s*[:：]?\s*(.+)$/i))) {
        applyMod('pendingVoice', 'voice', m[1].trim());
        continue;
      }
      if ((m = inner.match(/^(?:朗读题号|题号|number)\s*$/i))) {
        applyMod('pendingSayNumber', 'sayNumber', true);
        continue;
      }
      // 未知标签：当作普通文本行（可能是 [music] 之类）
      warnings.push('未识别的标签「[' + inner + ']」，已按普通文本处理');
      if (!block) openBlock(/[\u4e00-\u9fff]/.test(line) ? 'instruction' : 'passage');
      block.lines.push(line);
      continue;
    }

    // 普通文本
    const autoOpen = (type) => { openBlock(type); block.auto = true; };
    if (!block) {
      const cjkCount = (line.match(/[\u4e00-\u9fff]/g) || []).length;
      if (cjkCount < 4 && RE_SPEAKER_LINE.test(line)) {
        autoOpen('dialogue');
      } else {
        openBlock(cjkCount > line.length * 0.3 ? 'instruction' : 'passage');
      }
    } else if (block.auto && !RE_SPEAKER_LINE.test(line)) {
      // 自动识别的对话在遇到非「角色：」行时结束
      openBlock((line.match(/[\u4e00-\u9fff]/g) || []).length > line.length * 0.3 ? 'instruction' : 'passage');
    } else if (!block.auto && block.type !== 'dialogue' && (line.match(/[\u4e00-\u9fff]/g) || []).length < 4 && RE_SPEAKER_LINE.test(line)) {
      // 连续的「角色：台词」行自动成为对话段
      autoOpen('dialogue');
    }
    block.lines.push(line);
  }
  flush();

  // 去掉空大题
  for (let i = sections.length - 1; i >= 0; i--) {
    if (!sections[i].segments.length) sections.splice(i, 1);
  }
  if (!sections.length) sections.push(newSection('第一部分'));

  return { meta, sections, warnings };
}

export function parsedToProject(parsed) {
  const settings = { ...DEFAULT_SETTINGS, ...parsed.meta };
  return {
    version: VERSION,
    title: parsed.meta.title || '导入的试卷',
    settings,
    sections: parsed.sections,
    assets: BUILTIN_ASSETS.map(a => newAsset(a))
  };
}

/* ---------------- 示例 ---------------- */

export const SAMPLE_SCRIPT = `# 标题: 英语听力模拟试题（示例卷）
# 英文音色: en-US-AriaNeural
# 中文音色: zh-CN-XiaoxiaoNeural
# 语速: -5%

[Section 1 短对话]
[指令]
听下面三段对话。每段对话后有一个小题，从题中所给的 A、B、C 三个选项中选出最佳选项。听完每段对话后，你都有 10 秒钟的时间来回答有关小题和阅读下一小题。每段对话读两遍。
[对话]
A: Excuse me, where is the nearest library?
B: Go along this street and turn left at the second crossing. It's next to the bank.
A: Thank you very much.
[重复 2]
[题目] Where does the man want to go?
[选项]
A. The bank.
B. The library.
C. The post office.
[等待 10]

[对话]
A: Hi, Mary. You look tired today. Did you stay up late?
B: Yes. I was preparing for the math test until midnight.
A: You should go to bed earlier. It's important to get enough sleep.
B: I know, but I'm a little worried about the test.
[重复 2]
[题目] Why does Mary look tired?
[选项]
A. She was ill.
B. She stayed up late.
C. She had a fight.
[等待 10]

[对话]
A: Good morning. I'd like to book a table for four at seven this evening.
B: I'm sorry, sir. All the tables are booked at seven. Would eight o'clock be OK?
A: Eight is fine. Thank you.
[重复 2]
[题目] What time will the man have dinner?
[选项]
A. At seven.
B. At eight.
C. At nine.
[等待 10]

[Section 2 长对话]
[指令]
听下面一段较长对话，回答后面的两个问题。
[对话]
A: Hello, this is the City Museum. How can I help you?
B: Hi, I'm calling to ask about the opening hours this weekend.
A: We open at nine in the morning and close at five in the afternoon.
B: Is there a guided tour?
A: Yes, there is one at ten thirty every morning. It lasts about an hour.
B: Great. How much is the ticket?
A: It's free for students with a student card.
B: That's wonderful. Thank you.
[题目] When does the guided tour start?
[选项]
A. At nine.
B. At ten thirty.
C. At five.
[等待 10]
[题目] How much is the ticket for students?
[选项]
A. Free.
B. Ten yuan.
C. Twenty yuan.
[等待 10]

[Section 3 短文理解]
[指令]
听下面一段短文，回答后面的两个问题。短文读两遍。
[短文]
Tom is a schoolboy from a small town. Every Saturday morning, he goes to the town library to help sort books. He has done this for two years. Tom says he enjoys the quietness there and he has made many friends. Last month, the library gave him a special prize for his hard work. Tom plans to keep helping there until he goes to college.
[重复 2]
[题目] What does Tom do every Saturday morning?
[选项]
A. He plays football.
B. He helps at the library.
C. He visits his friends.
[等待 10]
[题目] What did Tom receive last month?
[选项]
A. A special prize.
B. A new book.
C. A student card.
[等待 15]
`;
