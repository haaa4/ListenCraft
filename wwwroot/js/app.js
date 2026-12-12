/* 界面与交互 */
import * as C from './core.js';
import { AudioEngine, computePeaks } from './audio.js';
import * as X from './export.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const LS_KEY = 'els.project.v2';

/* 线性图标：统一引用 index.html 里 <symbol id="i-xxx"> 的图形 */
const ICON = (id, cls = '') => `<svg class="i ${cls}"><use href="#i-${id}"/></svg>`;

/* 悬浮说明：把长解释收进小问号，鼠标悬停 / 键盘聚焦时显示 */
const TIP = (text) => `<span class="help-i" tabindex="0" role="note" data-tip="${escapeHtml(text)}">?</span>`;

const engine = new AudioEngine();
const state = {
  project: null,
  selectedId: null,
  voices: C.FALLBACK_VOICES.slice(),
  plan: null,
  mix: null,
  viewMix: null,
  peaks: null,
  synthError: '',
  waveCache: null,
  generating: false,
  stale: false,
  previewMode: false,
  dragId: null,
  saveTimer: null,
  refreshTimer: null,
  importParsed: null,
  importPreview: false,
  projectFile: null,
  projects: [],
  exportDir: '',
  dirty: false,
  savedSnapshot: '',
  home: true
};

/* ---------------- 启动 ---------------- */
async function init() {
  let project = loadLocal();
  const hadDraft = !!project;
  if (!project) {
    project = C.parsedToProject(C.parseScript(C.SAMPLE_SCRIPT));
    state.freshSample = true;
  }
  state.project = C.normalizeProject(project);
  state.selectedId = state.project.sections[0]?.segments[0]?.id || null;
  state.savedSnapshot = JSON.stringify(state.project);
  state.dirty = false;
  state.resumed = hadDraft;

  bindChrome();
  bindTransport();
  bindImport();
  bindHome();
  bindExit();
  bindNameModal();
  bindEncode();
  bindAbout();
  renderAll();
  drawWave();
  showHome(true);
  postDirty();
  if (state.freshSample) setTimeout(() => toast('从主页「新建试卷」开始，或先看看「示例试卷」'), 900);
  loadVoices();
  loadSettingsFromServer().then(() => {
    const p = document.getElementById('exportDirPath');
    if (p && state.exportDir) p.textContent = state.exportDir;
  });
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function scheduleSave() {
  state.stale = true;
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.project)); } catch { }
  }, 500);
}

async function loadVoices() {
  try {
    const r = await fetch('/api/voices');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = await r.json();
    if (Array.isArray(list) && list.length) {
      state.voices = list.map(v => ({
        shortName: v.shortName, locale: v.locale, gender: v.gender,
        name: (v.friendlyName || v.shortName).replace(/^Microsoft\s+/, '').replace(/Neural$/, '').split(' - ')[0]
      }));
      renderSettings();
      renderEditor();
    }
  } catch (e) {
    console.warn('音色列表加载失败，使用内置列表', e);
  }
}

/* ---------------- 全局刷新 ---------------- */
function renderAll() {
  syncWindowTitle();
  renderOutline();
  renderEditor();
  renderSettings();
  refreshPlan();
  updateTransport();
  checkDirty();
  requestAnimationFrame(paintAllRanges);
}

// 滑块已选段着色（CSS 变量 --fill 驱动轨道渐变）
function paintRange(el) {
  if (!el || el.type !== 'range') return;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const v = Number(el.value || 0);
  const pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
  el.style.setProperty('--fill', Math.max(0, Math.min(100, pct)).toFixed(2) + '%');
}
function paintAllRanges() {
  $$('input[type=range]').forEach(paintRange);
}

// 窗口标题 + 顶部保存状态（WebView2 窗口会把标题显示在标题栏）
function syncWindowTitle() {
  const name = String(state.project.title || '').trim() || '未命名试卷';
  document.title = (state.dirty ? '● ' : '') + name + ' · 听匠';

  const el = $('#saveState');
  if (!el) return;
  const file = state.projectFile;
  if (state.dirty) {
    el.textContent = '未保存';
    el.className = 'save-state dirty';
    el.title = file?.path
      ? '有改动还没写进 ' + file.path + '（Ctrl+S 保存）'
      : '有改动还没保存到项目文件（Ctrl+S 保存）';
  } else if (file) {
    el.textContent = '已保存';
    el.className = 'save-state saved';
    el.title = '已保存到 ' + (file.path || file.name + '.json');
  } else {
    el.textContent = '未命名';
    el.className = 'save-state draft';
    el.title = '这份试卷还没保存到项目库（Ctrl+S 保存）';
  }
}

function refreshPlan() {
  if (state.generating) return;
  state.plan = C.buildPlan(state.project);
  renderOutline();
  renderSynth();
  updateTransport();
  checkDirty();
}

function refreshPlanSoon() {
  clearTimeout(state.refreshTimer);
  state.refreshTimer = setTimeout(refreshPlan, 200);
}

function selectedSeg() {
  if (!state.selectedId) return null;
  for (const s of state.project.sections) {
    const g = s.segments.find(x => x.id === state.selectedId);
    if (g) return g;
  }
  return null;
}

function selectedSection() {
  return state.project.sections.find(s => s.segments.some(g => g.id === state.selectedId)) || null;
}

/* ---------------- 大纲 ---------------- */
function renderOutline() {
  const root = $('#outline');
  const frag = document.createDocumentFragment();
  state.project.sections.forEach((sec, si) => {
    const div = document.createElement('div');
    div.className = 'section';
    div.dataset.section = sec.id;

    const head = document.createElement('div');
    head.className = 'section-head';
    head.innerHTML = `<span class="sec-badge">S${si + 1}</span>`;
    const title = document.createElement('input');
    title.className = 'sec-title';
    title.value = sec.title;
    title.spellcheck = false;
    title.addEventListener('change', () => { sec.title = title.value.trim() || '未命名大题'; scheduleSave(); refreshPlanSoon(); });
    title.addEventListener('keydown', e => { if (e.key === 'Enter') title.blur(); });
    head.appendChild(title);

    const tools = document.createElement('div');
    tools.className = 'sec-tools';
    tools.innerHTML = `
      <button class="icon-btn" data-act="add" title="添加段落">＋</button>
      <button class="icon-btn" data-act="up" title="上移">↑</button>
      <button class="icon-btn" data-act="down" title="下移">↓</button>
      <button class="icon-btn" data-act="del" title="删除大题">✕</button>`;
    head.appendChild(tools);
    div.appendChild(head);

    const items = document.createElement('div');
    items.className = 'items';
    items.dataset.section = sec.id;
    sec.segments.forEach(seg => items.appendChild(outlineItem(seg)));
    div.appendChild(items);
    frag.appendChild(div);
  });
  root.replaceChildren(frag);

  const stats = C.projectStats(state.project);
  $('#outlineFoot').innerHTML = `<span>${stats.sections} 大题 · ${stats.segs} 段</span><span>约 ${C.formatTime(state.plan?.estSeconds || 0)}</span>`;
}

let qnoMap = new Map();
function buildQnoMap() {
  qnoMap = new Map();
  let n = 0;
  for (const s of state.project.sections) for (const g of s.segments) if (g.type === 'question') qnoMap.set(g.id, ++n);
}

function segLabel(seg) {
  if (seg.label && seg.label.trim()) return seg.label.trim();
  if (seg.type === 'question') return `第 ${qnoMap.get(seg.id) || '?'} 题`;
  if (seg.type === 'wait') return `等待 ${seg.waitSeconds} 秒`;
  if (seg.type === 'instruction') return '指令';
  if (seg.type === 'dialogue') return '对话';
  if (seg.type === 'passage') return '短文';
  if (seg.type === 'options') return '选项';
  if (seg.type === 'beep') return '提示音';
  if (seg.type === 'audio') return seg.assetName ? '音频 ' + seg.assetName : '自定义音频';
  return seg.type;
}

function outlineItem(seg) {
  const el = document.createElement('div');
  const st = state.project.settings;
  const skipped = (seg.type === 'question' && st.readQuestions === false) || (seg.type === 'options' && st.readOptions === false);
  el.className = 'item t-' + seg.type + (seg.id === state.selectedId ? ' selected' : '') + (skipped ? ' skipped' : '');
  el.draggable = true;
  el.dataset.id = seg.id;
  const meta = C.TYPES[seg.type];
  const text = seg.type === 'wait' ? `静音 ${seg.waitSeconds} 秒`
    : seg.type === 'beep' ? '插入提示音'
      : seg.type === 'audio' ? (seg.assetId ? `${seg.assetName || seg.assetId} · ${C.formatTime(seg.assetDuration)}` : '尚未选择音频')
        : (seg.text || '').replace(/\s+/g, ' ').slice(0, 46) || '（空）';
  el.innerHTML = `    <span class="dot"></span>
    <div class="item-main">
      <div class="item-label"><span>${escapeHtml(segLabel(seg))}</span>${skipped ? '<span class="tag muted tag-skip">不朗读</span>' : ''}<span class="tag t-${seg.type}">${ICON(meta.icon, 'i-sm')} ${meta.label}</span></div>
      <div class="item-text">${escapeHtml(text)}</div>
    </div>
    <button class="item-del" title="删除">${ICON('x', 'i-sm')}</button>`;
  return el;
}

/* ---------------- 编辑器 ---------------- */
function renderEditor() {
  const root = $('#editor');
  const seg = selectedSeg();
  buildQnoMap();
  if (!seg) {
    root.innerHTML = `
      <div class="empty-editor">
        <div class="big">${ICON('headphones')}</div>
        <h3>开始制作你的听力试卷</h3>
        <p>从左侧选择段落进行编辑，或点击顶部「快速导入文稿」把整份试卷粘贴进来。也可以先点「示例」看看成品结构。</p>
        <div class="empty-actions">
          <button class="btn primary" id="emptyImport">${ICON('upload', 'i-sm')}快速导入文稿</button>
          <button class="btn ghost" id="emptyHelp">使用说明</button>
        </div>
      </div>`;
    $('#emptyImport')?.addEventListener('click', openImport);
    $('#emptyHelp')?.addEventListener('click', openHelp);
    return;
  }
  const meta = C.TYPES[seg.type];
  const roles = seg.type === 'dialogue' ? [...new Set(C.parseDialogue(seg.text).map(l => l.role))] : [];

  root.innerHTML = `
    <div class="editor-scroll">
      <div class="editor-head">
        <span class="type-badge tag t-${seg.type}">${ICON(meta.icon, 'i-sm')} ${meta.label}</span>
        <input class="seg-label-input" id="segLabel" value="${escapeHtml(seg.label)}" placeholder="段落名称（留空自动命名）" spellcheck="false">
        <button class="btn sm" id="btnPreviewSeg">${ICON('play', 'i-sm')}试听本段</button>
        <button class="icon-btn" id="btnDupSeg" title="复制段落">${ICON('copy', 'i-sm')}</button>
        <button class="icon-btn" id="btnDelSeg" title="删除段落">${ICON('trash', 'i-sm')}</button>
      </div>

      ${seg.type === 'beep' ? `
        <div class="field">
          <label>提示音${TIP('插入一声提示音。来源（合成音 / 自定义音频）、频率、时长、音量都在「全局设置 → 提示音」里调整。')}</label>
          <button class="btn sm" id="btnTryBeep">${ICON('bell', 'i-sm')}试听提示音</button>
        </div>
      ` : seg.type === 'audio' ? `
        <div class="field">
          <label>音频文件${TIP('支持 mp3 / wav / m4a / ogg / flac，单个文件不超过 80 MB。')}</label>
          <div class="audio-row">
            <button class="btn" id="btnPickAudio">${ICON('folder-open', 'i-sm')}选择音频文件</button>
            <button class="btn ghost" id="btnFromCloud">${ICON('folder', 'i-sm')}用已上传的音频</button>
          </div>
          <div class="audio-info ${seg.assetId ? '' : 'empty'}" id="audioInfo">
            ${seg.assetId
              ? `${ICON('music', 'i-sm')}<b>${escapeHtml(seg.assetName || seg.assetId)}</b> · ${fmtTime(seg.assetDuration)}`
              : `尚未选择音频${seg.assetName ? '（文稿里写的是：' + escapeHtml(seg.assetName) + '）' : ''}`}
          </div>
          <input type="file" id="fileAudio" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.webm" class="hidden">
        </div>

        <div class="field">
          <label>音量调整${TIP('dB 单位：正数更响，负数为背景音。')}</label>
          <div class="slider-row">
            <input type="range" id="segGain" min="-30" max="12" step="1" value="${seg.gain || 0}">
            <span class="val" id="segGainVal">${fmtSigned(seg.gain)} dB</span>
          </div>
        </div>

        <div class="seg-section">
          <div class="seg-section-title">节奏与停顿</div>
          <div class="form-row">
            <div class="field">
              <label>播放次数</label>
              <input class="line-input" id="segRepeat" type="number" min="1" max="20" value="${seg.repeat}">
            </div>
            <div class="field">
              <label>重复间隔 <span class="hint">秒</span></label>
              <input class="line-input" id="segRepeatGap" type="number" min="0" step="0.5" value="${seg.repeatGap == null ? '' : seg.repeatGap}" placeholder="默认">
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label>段前静音 <span class="hint">秒</span></label>
              <input class="line-input" id="segGapBefore" type="number" min="0" step="0.5" value="${seg.gapBefore || 0}">
            </div>
            <div class="field">
              <label>段后静音 <span class="hint">秒</span></label>
              <input class="line-input" id="segGapAfter" type="number" min="0" step="0.5" value="${seg.gapAfter == null ? '' : seg.gapAfter}" placeholder="默认">
            </div>
          </div>
        </div>
      ` : seg.type === 'wait' ? `
        <div class="field">
          <label>等待秒数${TIP('这段静音有多长，用来给考生答题或思考。')}</label>
          <div class="chips" id="waitChips">
            ${[5, 10, 15, 20, 30, 45, 60].map(n => `<button class="chip ${Number(seg.waitSeconds) === n ? 'active' : ''}" data-sec="${n}">${n} 秒</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>精确秒数</label>
          <input class="line-input" id="waitSec" type="number" min="0" max="600" step="0.5" value="${seg.waitSeconds}" style="max-width:160px">
        </div>
      ` : `
        <div class="field">
          <label>${seg.type === 'options' ? '选项内容' : seg.type === 'dialogue' ? '对话内容' : '朗读文本'}${TIP(meta.hint)}</label>
          <textarea class="text-input ${meta.lang === 'zh' ? 'zh' : ''} ${seg.type === 'dialogue' || seg.type === 'options' ? 'mono' : ''}"
            id="segText" rows="${seg.type === 'passage' ? 9 : seg.type === 'dialogue' ? 8 : 4}" spellcheck="false">${escapeHtml(seg.text)}</textarea>
        </div>

        ${(seg.type === 'question' && state.project.settings.readQuestions === false) || (seg.type === 'options' && state.project.settings.readOptions === false) ? `
        <p class="rule-note" style="margin:0">全局设置现在是「不朗读${seg.type === 'question' ? '题目' : '选项'}」，这一段只进文本稿、不发声。</p>` : ''}

        ${seg.type === 'dialogue' && roles.length ? `
        <div class="field" id="roleField">
          <label>角色音色${TIP('不同角色用不同音色，听感上更容易分辨。')}</label>
          <div id="roleRows">
            ${roles.map(r => `
              <div class="role-row">
                <span class="role-name">${escapeHtml(r)}</span>
                <select class="role-voice" data-role="${escapeHtml(r)}">${voiceOptions(roleVoiceOf(seg, r, roles), false)}</select>
              </div>`).join('')}
          </div>
        </div>` : ''}

        <div class="form-row">
          <div class="field" style="flex:1.6">
            <label>音色${TIP('留空则按语言使用全局默认音色。')}</label>
            <select class="select" id="segVoice">${voiceOptions(seg.voice, true)}</select>
            <input class="line-input ${seg.voice && !voiceExists(seg.voice) ? '' : 'hidden'}" id="segVoiceCustom"
              value="${seg.voice && !voiceExists(seg.voice) ? escapeHtml(seg.voice) : ''}" placeholder="自定义音色名，如 en-US-AnaNeural" style="margin-top:6px">
          </div>
          <div class="field" style="flex:.7">
            <label>重复次数</label>
            <input class="line-input" id="segRepeat" type="number" min="1" max="20" value="${seg.repeat}">
          </div>
        </div>

        <div class="field">
          <label>语速${TIP('相对全局语速，0 表示沿用全局设置。')}</label>
          <div class="slider-row">
            <input type="range" id="segRate" min="-50" max="50" step="1" value="${seg.rate || 0}">
            <span class="val" id="segRateVal">${fmtSigned(seg.rate)}%</span>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label>音调</label>
            <div class="slider-row">
              <input type="range" id="segPitch" min="-50" max="50" step="1" value="${seg.pitch || 0}">
              <span class="val" id="segPitchVal">${fmtSigned(seg.pitch)}Hz</span>
            </div>
          </div>
          <div class="field">
            <label>音量</label>
            <div class="slider-row">
              <input type="range" id="segVolume" min="-50" max="50" step="1" value="${seg.volume || 0}">
              <span class="val" id="segVolumeVal">${fmtSigned(seg.volume)}%</span>
            </div>
          </div>
        </div>

        <div class="seg-section">
          <div class="seg-section-title">节奏与停顿</div>
          <label class="check" style="display:flex;gap:7px;align-items:center;margin-bottom:12px;font-size:12.5px;color:var(--text-2)">
            <input type="checkbox" id="segSentenceMode" ${seg.sentenceMode ? 'checked' : ''}>
            逐句重复${TIP('按句切分，每句重复上方「重复次数」那么多遍' + (seg.type === 'passage' ? '，适合听写训练。' : '。'))}
          </label>
          <div class="form-row">
            <div class="field">
              <label>段前静音 <span class="hint">秒</span></label>
              <input class="line-input" id="segGapBefore" type="number" min="0" step="0.5" value="${seg.gapBefore || 0}">
            </div>
            <div class="field">
              <label>段后静音 <span class="hint">秒</span></label>
              <input class="line-input" id="segGapAfter" type="number" min="0" step="0.5" value="${seg.gapAfter == null ? '' : seg.gapAfter}" placeholder="默认">
            </div>
            <div class="field">
              <label>重复间隔 <span class="hint">秒</span></label>
              <input class="line-input" id="segRepeatGap" type="number" min="0" step="0.5" value="${seg.repeatGap == null ? '' : seg.repeatGap}" placeholder="默认">
            </div>
            ${seg.type === 'dialogue' ? `
            <div class="field">
              <label>换行间隔${TIP('同一段对话里，上一句结束后停多久再说下一句。留空用全局设置里的「对话换行」。')} <span class="hint">秒</span></label>
              <input class="line-input" id="segLineGap" type="number" min="0" step="0.1" value="${seg.lineGap == null ? '' : seg.lineGap}" placeholder="默认">
            </div>` : ''}
          </div>
        </div>

        ${seg.type === 'question' ? `
        <div class="field">
          <label>题号朗读</label>
          <select class="select" id="segSayNumber" style="max-width:220px">
            <option value="" ${seg.sayNumber == null ? 'selected' : ''}>跟随全局设置</option>
            <option value="1" ${seg.sayNumber === true ? 'selected' : ''}>朗读「Question N.」</option>
            <option value="0" ${seg.sayNumber === false ? 'selected' : ''}>不朗读题号</option>
          </select>
        </div>` : ''}
      `}
    </div>`;

  bindEditor(seg, roles);
}

function roleVoiceOf(seg, role, roles) {
  if (seg.roleVoices?.[role]) return seg.roleVoices[role];
  const i = roles.indexOf(role);
  if (i === 0) return state.project.settings.enVoice;
  if (i === 1) return state.project.settings.enVoiceAlt;
  if (i === 2) return 'en-GB-SoniaNeural';
  return 'en-GB-RyanNeural';
}

function bindEditor(seg, roles) {
  const label = $('#segLabel');
  label?.addEventListener('input', () => { seg.label = label.value; scheduleSave(); refreshPlanSoon(); });

  const text = $('#segText');
  if (text) {
    let rolesTimer = null;
    text.addEventListener('input', () => {
      seg.text = text.value;
      scheduleSave();
      refreshPlanSoon();
      clearTimeout(rolesTimer);
      rolesTimer = setTimeout(() => {
        if (seg.type !== 'dialogue') return;
        const next = [...new Set(C.parseDialogue(seg.text).map(l => l.role))].join(',');
        const cur = roles.join(',');
        if (next !== cur) renderEditor();
      }, 700);
    });
  }

  const voice = $('#segVoice');
  const custom = $('#segVoiceCustom');
  voice?.addEventListener('change', () => {
    if (voice.value === '__custom__') {
      custom.classList.remove('hidden');
      custom.focus();
      seg.voice = custom.value.trim();
    } else {
      custom.classList.add('hidden');
      seg.voice = voice.value;
    }
    scheduleSave(); refreshPlanSoon();
  });
  custom?.addEventListener('input', () => {
    seg.voice = custom.value.trim();
    scheduleSave(); refreshPlanSoon();
  });

  $$('#roleRows select').forEach(sel => sel.addEventListener('change', async () => {
    seg.roleVoices = seg.roleVoices || {};
    if (sel.value === '__custom__') {
      const cur = seg.roleVoices[sel.dataset.role] || roleVoiceOf(seg, sel.dataset.role, roles);
      const typed = await askText({
        title: '自定义音色',
        tip: '填 Edge TTS 的音色代号，例如 en-GB-RyanNeural（英音男）、en-US-AriaNeural。',
        hint: '完整列表可在网上搜「Edge TTS voice list」。',
        value: cur || ''
      });
      if (typed == null) { sel.value = cur || ''; return; }
      const v = typed.trim();
      seg.roleVoices[sel.dataset.role] = v;
      sel.innerHTML = voiceOptions(v, false);
      sel.value = v;
    } else {
      seg.roleVoices[sel.dataset.role] = sel.value;
    }
    scheduleSave(); refreshPlanSoon();
  }));

  const repeat = $('#segRepeat');
  repeat?.addEventListener('change', () => {
    seg.repeat = Math.max(1, Math.min(20, Number(repeat.value) || 1));
    repeat.value = seg.repeat;
    scheduleSave(); refreshPlanSoon();
  });

  const rate = $('#segRate');
  rate?.addEventListener('input', () => {
    seg.rate = Number(rate.value);
    $('#segRateVal').textContent = fmtSigned(seg.rate) + '%';
    scheduleSave(); refreshPlanSoon();
  });
  const pitch = $('#segPitch');
  pitch?.addEventListener('input', () => {
    seg.pitch = Number(pitch.value);
    $('#segPitchVal').textContent = fmtSigned(seg.pitch) + 'Hz';
    scheduleSave(); refreshPlanSoon();
  });
  const vol = $('#segVolume');
  vol?.addEventListener('input', () => {
    seg.volume = Number(vol.value);
    $('#segVolumeVal').textContent = fmtSigned(seg.volume) + '%';
    scheduleSave(); refreshPlanSoon();
  });

  const sm = $('#segSentenceMode');
  sm?.addEventListener('change', () => { seg.sentenceMode = sm.checked; scheduleSave(); refreshPlanSoon(); });

  const gb = $('#segGapBefore');
  gb?.addEventListener('change', () => { seg.gapBefore = Math.max(0, Number(gb.value) || 0); gb.value = seg.gapBefore; scheduleSave(); refreshPlanSoon(); });

  const ga = $('#segGapAfter');
  ga?.addEventListener('change', () => {
    seg.gapAfter = ga.value === '' ? null : Math.max(0, Number(ga.value) || 0);
    scheduleSave(); refreshPlanSoon();
  });
  const rg = $('#segRepeatGap');
  rg?.addEventListener('change', () => {
    seg.repeatGap = rg.value === '' ? null : Math.max(0, Number(rg.value) || 0);
    scheduleSave(); refreshPlanSoon();
  });

  const lg = $('#segLineGap');
  lg?.addEventListener('change', () => {
    seg.lineGap = lg.value === '' ? null : Math.max(0, Number(lg.value) || 0);
    scheduleSave(); refreshPlanSoon();
  });

  $('#segSayNumber')?.addEventListener('change', e => {
    const v = e.target.value;
    seg.sayNumber = v === '' ? null : v === '1';
    scheduleSave(); refreshPlanSoon();
  });

  if (seg.type === 'wait') {
    $('#waitSec')?.addEventListener('change', e => {
      seg.waitSeconds = Math.max(0, Math.min(600, Number(e.target.value) || 0));
      scheduleSave(); renderEditor(); refreshPlanSoon();
    });
    $$('#waitChips .chip').forEach(ch => ch.addEventListener('click', () => {
      seg.waitSeconds = Number(ch.dataset.sec);
      scheduleSave(); renderEditor(); refreshPlanSoon();
    }));
  }

  $('#btnTryBeep')?.addEventListener('click', () => tryBeep());
  $('#btnPreviewSeg')?.addEventListener('click', () => previewSegment(seg));
  $('#btnDelSeg')?.addEventListener('click', () => deleteSegment(seg.id));
  $('#btnDupSeg')?.addEventListener('click', () => duplicateSegment(seg.id));

  // 自定义音频段落
  const gain = $('#segGain');
  gain?.addEventListener('input', () => {
    seg.gain = Number(gain.value);
    $('#segGainVal').textContent = fmtSigned(seg.gain) + ' dB';
    scheduleSave(); refreshPlanSoon();
  });
  $('#btnPickAudio')?.addEventListener('click', () => $('#fileAudio').click());
  $('#fileAudio')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await pickAudioForSegment(seg, file);
  });
  $('#btnFromCloud')?.addEventListener('click', (e) => openAssetPicker(e.currentTarget, seg));
}

/* ---------------- 自定义音频素材 ---------------- */
function fmtTime(sec) {
  const s = Number(sec) || 0;
  if (!s) return '时长未知';
  return C.formatTime(s) + ' · ' + s.toFixed(1) + 's';
}

async function uploadAudioFile(file) {
  const fd = new FormData();
  fd.append('file', file, file.name);
  const resp = await fetch('/api/audio', { method: 'POST', body: fd });
  if (!resp.ok) {
    let msg = '上传失败（HTTP ' + resp.status + '）';
    try { const j = await resp.json(); if (j && j.error) msg = j.error; } catch { }
    throw new Error(msg);
  }
  return await resp.json();
}

/** 上传 + 解码 + 记入项目素材表 */
async function registerAudioFile(file) {
  const info = await uploadAudioFile(file);
  let duration = 0;
  try {
    const buf = await engine.loadClip(info.id);
    duration = buf.duration;
  } catch (e) { console.warn('音频解码失败', e); }
  const ext = (info.name.match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase();
  return C.rememberAsset(state.project, { id: info.id, name: info.name, ext, bytes: info.bytes, duration });
}

function useAssetForSegment(seg, asset) {
  seg.assetId = asset.id;
  seg.assetName = asset.name;
  seg.assetDuration = Number(asset.duration) || 0;
  if (!seg.label || seg.label === '自定义音频') seg.label = '音频 ' + asset.name;
  scheduleSave(); renderEditor(); refreshPlanSoon();
}

async function pickAudioForSegment(seg, file) {
  const btn = $('#btnPickAudio');
  if (btn) { btn.disabled = true; btn.textContent = '上传中…'; }
  try {
    const asset = await registerAudioFile(file);
    useAssetForSegment(seg, asset);
    toast('已添加音频：' + asset.name + '（' + C.formatTime(asset.duration) + '）', 'ok');
  } catch (e) {
    console.error(e);
    toast('添加音频失败：' + e.message, 'err');
  } finally {
    const b = $('#btnPickAudio');
    if (b) { b.disabled = false; b.innerHTML = ICON('folder-open', 'i-sm') + '选择音频文件'; }
  }
}

async function pickExistingAsset(anchor) {
  let list = [];
  try {
    const resp = await fetch('/api/audio');
    if (resp.ok) list = await resp.json();
  } catch { }
  if (!list.length) { toast('还没有已上传的音频，先点「选择音频文件」上传一个'); return null; }
  return await new Promise((resolve) => {
    let settled = false;
    showMenu(anchor, list.map(a => ({
      key: a.id,
      icon: 'music',
      label: escapeHtml(a.name),
      hint: (a.bytes / 1048576).toFixed(2) + ' MB'
    })), async (id) => {
      settled = true;
      const a = list.find(x => x.id === id);
      if (!a) return resolve(null);
      let duration = 0;
      try { duration = (await engine.loadClip(a.id)).duration; } catch (e) { console.warn(e); }
      C.rememberAsset(state.project, { id: a.id, name: a.name, ext: a.ext, bytes: a.bytes, duration });
      resolve({ ...a, duration });
    });
    // 点空白关闭菜单时视为取消
    const t = setInterval(() => {
      if (!document.querySelector('.popmenu')) { clearInterval(t); if (!settled) resolve(null); }
    }, 300);
  });
}

async function openAssetPicker(anchor, seg) {
  const a = await pickExistingAsset(anchor);
  if (a) useAssetForSegment(seg, a);
}

/* ---------------- 设置 ---------------- */
function renderSettings() {
  const st = state.project.settings;
  const root = $('#tabSettings');
  root.innerHTML = `
    <div class="set-group">
      <h4>默认音色</h4>
      <div class="voice-pick"><label>英文主音色</label><select data-setting="enVoice">${voiceOptions(st.enVoice, true)}</select></div>
      <div class="voice-pick"><label>英文对白音色（第二角色）</label><select data-setting="enVoiceAlt">${voiceOptions(st.enVoiceAlt, true)}</select></div>
      <div class="voice-pick"><label>中文音色（指令）</label><select data-setting="zhVoice">${voiceOptions(st.zhVoice, true)}</select></div>
    </div>

    <div class="set-group">
      <h4>朗读风格</h4>
      <div class="set-row"><label>全局语速</label><div class="ctrl"><input type="range" data-setting="rate" min="-30" max="30" step="1" value="${st.rate}"><span class="unit" id="setRateVal">${fmtSigned(st.rate)}%</span></div></div>
      <div class="set-row"><label>音调</label><div class="ctrl"><input type="range" data-setting="pitch" min="-30" max="30" step="1" value="${st.pitch}"><span class="unit" id="setPitchVal">${fmtSigned(st.pitch)}Hz</span></div></div>
      <div class="set-row"><label>音量</label><div class="ctrl"><input type="range" data-setting="volume" min="-30" max="30" step="1" value="${st.volume}"><span class="unit" id="setVolumeVal">${fmtSigned(st.volume)}%</span></div></div>
    </div>

    <div class="set-group">
      <h4>朗读内容${TIP('默认关闭：题干和选项只印在试卷上、不读出来，适合「先给卷子再放录音」。关掉时这些段落整段跳过、不发声，题号计数不受影响；打开就会正常朗读。')}</h4>
      <div class="set-row"><label>朗读英文题目</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="readQuestions" ${st.readQuestions !== false ? 'checked' : ''}><span></span></label></div></div>
      <div class="set-row"><label>朗读英文选项</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="readOptions" ${st.readOptions !== false ? 'checked' : ''}><span></span></label></div></div>
    </div>

    <div class="set-group">
      <h4>节奏</h4>
      <div class="set-row"><label>开头静音</label><div class="ctrl"><input type="number" data-setting="leadIn" min="0" max="20" step="0.5" value="${st.leadIn}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>结尾静音</label><div class="ctrl"><input type="number" data-setting="tailOut" min="0" max="30" step="0.5" value="${st.tailOut}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>指令后停顿</label><div class="ctrl"><input type="number" data-setting="gapInstruction" min="0" max="30" step="0.5" value="${st.gapInstruction}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>短文后停顿</label><div class="ctrl"><input type="number" data-setting="gapPassage" min="0" max="30" step="0.5" value="${st.gapPassage}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>对话后停顿</label><div class="ctrl"><input type="number" data-setting="gapDialogue" min="0" max="30" step="0.5" value="${st.gapDialogue}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>题目后停顿</label><div class="ctrl"><input type="number" data-setting="gapQuestion" min="0" max="30" step="0.5" value="${st.gapQuestion}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>选项后停顿</label><div class="ctrl"><input type="number" data-setting="gapOptions" min="0" max="30" step="0.5" value="${st.gapOptions}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>重复间隔</label><div class="ctrl"><input type="number" data-setting="repeatGap" min="0" max="30" step="0.5" value="${st.repeatGap}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>逐句之间</label><div class="ctrl"><input type="number" data-setting="sentenceGap" min="0" max="30" step="0.5" value="${st.sentenceGap}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>对话换行${TIP('对话里上一句说完到下一句开口的间隔。Edge TTS 每句自带约 0.2 秒开头、0.9 秒结尾的静音，打开下面的「裁掉句子首尾静音」后这个值才是真实听到的停顿。')}</label><div class="ctrl"><input type="number" data-setting="dialogueGap" min="0" max="10" step="0.05" value="${st.dialogueGap}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>裁掉句子首尾静音${TIP('自动去掉每句前后的空白（保留 0.05 秒余量），让对话衔接更自然、总时长更短。关掉则保留 TTS 原样。')}</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="trimSpeech" ${st.trimSpeech !== false ? 'checked' : ''}><span></span></label></div></div>
      <div class="set-row"><label>题目朗读题号</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="sayQuestionNumbers" ${st.sayQuestionNumbers ? 'checked' : ''}><span></span></label></div></div>
    </div>

    <div class="set-group">
      <h4>提示音</h4>
      <div class="set-row"><label>启用提示音</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="beepEnabled" ${st.beepEnabled ? 'checked' : ''}><span></span></label></div></div>
      <div class="set-row"><label>每个大题前</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="beepBeforeSection" ${st.beepBeforeSection ? 'checked' : ''}><span></span></label></div></div>
      <div class="set-row"><label>来源</label><div class="ctrl"><select data-setting="beepMode" class="select tiny">
        <option value="tone" ${st.beepMode !== 'file' ? 'selected' : ''}>合成音（可调频率）</option>
        <option value="file" ${st.beepMode === 'file' ? 'selected' : ''}>自定义音频文件</option>
      </select></div></div>
      ${st.beepMode === 'file' ? `
      <div class="set-row"><label>音频${TIP('响度与长度来自音频文件本身，下面的音量只做微调。')}</label><div class="ctrl"><button class="btn sm" id="btnPickBeepAudio">${st.beepAssetId ? escapeHtml(st.beepAssetName || '已选择') : '选择音频…'}</button></div></div>
      <div class="set-row"><label>音量</label><div class="ctrl"><input type="number" data-setting="beepVolume" min="0.02" max="1" step="0.02" value="${st.beepVolume}"><span class="unit"></span></div></div>
      <input type="file" id="fileBeepAudio" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" class="hidden">
      ` : `
      <div class="set-row"><label>频率</label><div class="ctrl"><input type="number" data-setting="beepFreq" min="200" max="2000" step="20" value="${st.beepFreq}"><span class="unit">Hz</span></div></div>
      <div class="set-row"><label>时长</label><div class="ctrl"><input type="number" data-setting="beepDuration" min="0.05" max="2" step="0.05" value="${st.beepDuration}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>响法</label><div class="ctrl"><select data-setting="beepPattern" class="select tiny">
        <option value="single" ${st.beepPattern !== 'double' ? 'selected' : ''}>单响</option>
        <option value="double" ${st.beepPattern === 'double' ? 'selected' : ''}>双响（嘀·嘀）</option>
      </select></div></div>
      <div class="set-row"><label>音量</label><div class="ctrl"><input type="number" data-setting="beepVolume" min="0.02" max="1" step="0.02" value="${st.beepVolume}"><span class="unit"></span></div></div>
      `}
      <button class="btn sm block" id="btnTestBeep" style="margin-top:8px">${ICON('bell', 'i-sm')}试听提示音</button>
    </div>

    <div class="set-group">
      <h4>背景音乐${TIP('音乐文件不会随项目保存，重新打开后需要重新选择。')}</h4>
      <div class="set-row"><label>启用</label><div class="ctrl"><label class="switch"><input type="checkbox" data-setting="musicEnabled" ${st.musicEnabled ? 'checked' : ''}><span></span></label></div></div>
      <div class="set-row"><label>音量</label><div class="ctrl"><input type="number" data-setting="musicVolume" min="0" max="1" step="0.01" value="${st.musicVolume}"><span class="unit"></span></div></div>
      <div class="set-row"><label>淡入</label><div class="ctrl"><input type="number" data-setting="musicFadeIn" min="0" max="30" step="0.5" value="${st.musicFadeIn}"><span class="unit">s</span></div></div>
      <div class="set-row"><label>淡出</label><div class="ctrl"><input type="number" data-setting="musicFadeOut" min="0" max="30" step="0.5" value="${st.musicFadeOut}"><span class="unit">s</span></div></div>
      <button class="btn sm block" id="btnPickMusic">${engine.musicBuffer ? '更换音乐：' + escapeHtml(engine.musicName) : '选择音乐文件…'}</button>
    </div>
  `;
  bindSettings();
}

function bindSettings() {
  const st = state.project.settings;
  $$('#tabSettings [data-setting]').forEach(el => {
    if (el.tagName === 'SELECT') {
      el.addEventListener('change', () => { applySetting(el); });
    } else {
      el.addEventListener('input', () => { applySetting(el); });
      el.addEventListener('change', () => { applySetting(el); });
    }
  });
  $('#btnTestBeep')?.addEventListener('click', () => tryBeep());
  $('#btnPickMusic')?.addEventListener('click', () => $('#fileMusic').click());
  $('#btnPickBeepAudio')?.addEventListener('click', async (e) => {
    const a = await pickExistingAsset(e.currentTarget);
    if (!a) return;
    st.beepMode = 'file';
    st.beepAssetId = a.id;
    st.beepAssetName = a.name;
    st.beepAssetDuration = a.duration;
    scheduleSave(); renderSettings(); refreshPlanSoon();
    toast('提示音已设为：' + a.name, 'ok');
  });
  $('#fileBeepAudio')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      toast('正在上传提示音…');
      const asset = await registerAudioFile(file);
      st.beepMode = 'file';
      st.beepAssetId = asset.id;
      st.beepAssetName = asset.name;
      st.beepAssetDuration = asset.duration;
      scheduleSave(); renderSettings(); refreshPlanSoon();
      toast('提示音已设为：' + asset.name, 'ok');
    } catch (err) {
      console.error(err);
      toast('设置提示音失败：' + err.message, 'err');
    }
  });
}

async function applySetting(el) {
  const st = state.project.settings;
  const key = el.dataset.setting;
  if (el.tagName === 'SELECT' && el.value === '__custom__') {
    const typed = await askText({
      title: '自定义音色',
      tip: '填 Edge TTS 的音色代号，例如 en-GB-RyanNeural（英音男）、en-US-AriaNeural。',
      hint: '完整列表可在网上搜「Edge TTS voice list」。',
      value: st[key] || ''
    });
    if (typed == null) { el.innerHTML = voiceOptions(st[key], true); el.value = st[key]; return; }
    st[key] = typed.trim();
    el.innerHTML = voiceOptions(st[key], true);
    el.value = st[key];
    scheduleSave(); refreshPlanSoon();
    return;
  }
  if (el.type === 'checkbox') st[key] = el.checked;
  else if (el.type === 'range' || el.type === 'number') st[key] = Number(el.value);
  else st[key] = el.value;

  if (key === 'rate') $('#setRateVal').textContent = fmtSigned(st.rate) + '%';
  if (key === 'pitch') $('#setPitchVal').textContent = fmtSigned(st.pitch) + 'Hz';
  if (key === 'volume') $('#setVolumeVal').textContent = fmtSigned(st.volume) + '%';
  if (key === 'musicEnabled' && st.musicEnabled && !engine.musicBuffer) {
    toast('请选择一个音乐文件');
  }
  if (key === 'beepMode' || key === 'beepPattern') {
    scheduleSave();
    renderSettings();
    refreshPlanSoon();
    return;
  }
  scheduleSave();
  refreshPlanSoon();
}

/* ---------------- 合成面板 ---------------- */
function renderSynth() {
  if (state.generating) return;
  const plan = state.plan || { utterances: new Map(), estSeconds: 0 };
  const stats = C.projectStats(state.project);
  let cached = 0;
  for (const k of plan.utterances.keys()) if (engine.buffers.has(k)) cached++;
  const mix = state.mix;
  const root = $('#tabSynth');
  root.innerHTML = `
    <div class="synth-stats">
      <div class="stat"><div class="k">段落 / 大题</div><div class="v">${stats.segs} <small>/ ${stats.sections}</small></div></div>
      <div class="stat"><div class="k">预计时长${TIP('按字数估算。生成时逐句调用 Edge TTS，相同文字自动复用缓存；导出 MP3 44.1kHz/128kbps、WAV 44.1kHz/16bit，编码需要几十秒。')}</div><div class="v">${C.formatTime(plan.estSeconds)}</div></div>
      <div class="stat"><div class="k">待合成语句</div><div class="v">${plan.utterances.size} <small>条</small></div></div>
      <div class="stat"><div class="k">本地已缓存</div><div class="v">${cached} <small>条</small></div></div>
    </div>

    ${state.stale && mix ? `<div class="warn-box" style="background:#eff6ff;border-color:#bfdbfe;color:#1d4ed8">内容已修改，当前音频为旧版本，记得重新生成。</div>` : ''}

    <div class="progress-wrap hidden" id="progressWrap">
      <div class="progress-bar"><i id="progressBar"></i></div>
      <div class="progress-text"><span class="cur" id="progressCur">准备中…</span><span id="progressPct">0%</span></div>
    </div>

    <div id="synthErrors">${state.synthError || ''}</div>

    <div class="synth-actions">
      <button class="btn primary block" id="btnGenerate">${state.generating ? '取消生成' : ICON('mic', 'i-sm') + '生成音频'}</button>
    </div>

    ${mix ? `
      <div class="result-card" style="margin-top:12px">
        <div class="t">${ICON('check-circle', 'i-sm')}音频已生成</div>
        <div class="d">时长 ${C.formatTime(mix.duration)} · ${plan.utterances.size} 条语句 · ${mix.sampleRate} Hz</div>
      </div>
      <div class="export-grid">
        <button class="btn primary" id="btnMp3">导出 MP3</button>
        <button class="btn" id="btnWav">导出 WAV</button>
      </div>
      <button class="btn block" id="btnScript" style="margin-top:8px">${ICON('text', 'i-sm')}导出文本稿</button>
      <button class="btn block" id="btnExam" style="margin-top:8px">${ICON('exam', 'i-sm')}导出试卷（题目 + 选项）</button>
      <div class="export-dir">
        <div class="ed-label">导出位置</div>
        <div class="ed-path" id="exportDirPath">${escapeHtml(state.exportDir || '读取中…')}</div>
        <div class="ed-actions">
          <button class="btn ghost sm" id="btnChangeExports">更改…</button>
          <button class="btn ghost sm" id="btnOpenExports">打开文件夹</button>
        </div>
        ${state.exportDir && state.defaultExportDir && state.exportDir !== state.defaultExportDir
          ? '<button class="link-btn" id="btnResetExports">恢复默认位置（下载\\听匠）</button>' : ''}
      </div>
      <button class="btn ghost block sm" id="btnClearCache" style="margin-top:6px">清空 TTS 磁盘缓存</button>
    ` : `
      <div class="export-dir">
        <div class="ed-label">导出位置</div>
        <div class="ed-path" id="exportDirPath">${escapeHtml(state.exportDir || '读取中…')}</div>
        <div class="ed-actions">
          <button class="btn ghost sm" id="btnChangeExports">更改…</button>
          <button class="btn ghost sm" id="btnOpenExports">打开文件夹</button>
        </div>
        ${state.exportDir && state.defaultExportDir && state.exportDir !== state.defaultExportDir
          ? '<button class="link-btn" id="btnResetExports">恢复默认位置（下载\\听匠）</button>' : ''}
      </div>
    `}
  `;
  $('#btnGenerate').addEventListener('click', generate);
  $('#btnMp3')?.addEventListener('click', exportMp3);
  $('#btnWav')?.addEventListener('click', exportWav);
  $('#btnScript')?.addEventListener('click', exportScript);
  $('#btnExam')?.addEventListener('click', exportExam);
  $('#btnOpenExports')?.addEventListener('click', openExportsFolder);
  $('#btnChangeExports')?.addEventListener('click', changeExportDir);
  $('#btnResetExports')?.addEventListener('click', resetExportDir);
  $('#btnClearCache')?.addEventListener('click', clearCache);
}

/** 读一次服务端设置（导出位置等） */
async function loadSettingsFromServer() {
  try {
    const s = await api('/api/settings');
    state.exportDir = s.exportDir || '';
    state.defaultExportDir = s.defaultExportDir || '';
  } catch { /* 读不到就用默认文案 */ }
}

/** 改导出位置：窗口版弹系统文件夹对话框，浏览器版让用户手填 */
async function changeExportDir() {
  try {
    const r = await api('/api/pick-folder', {
      method: 'POST', body: JSON.stringify({ initial: state.exportDir || '' })
    });
    let dir = r.ok ? r.path : '';
    if (!dir) {
      if (r.reason === 'cancelled') return;
      dir = await askText({
        title: '导出文件夹',
        tip: '浏览器版没法弹系统的选择文件夹对话框，请直接填完整路径。',
        hint: '例如 D:\\听力成品（目录不存在会自动创建）',
        value: state.exportDir || ''
      });
      if (!dir) return;
    }
    const s = await api('/api/settings', { method: 'POST', body: JSON.stringify({ exportDir: dir }) });
    state.exportDir = s.exportDir;
    toast('导出位置已改为：' + s.exportDir, 'ok');
    renderSynth();
  } catch (e) {
    toast('设置失败：' + (e.message || e), 'err');
  }
}

/** 把导出位置改回默认的「下载\听匠」 */
async function resetExportDir() {
  try {
    const s = await api('/api/settings', { method: 'POST', body: JSON.stringify({ reset: true }) });
    state.exportDir = s.exportDir;
    toast('导出位置已恢复默认：' + s.exportDir, 'ok');
    renderSynth();
  } catch (e) {
    toast('恢复失败：' + (e.message || e), 'err');
  }
}

/** 导出位置的提示（显示目录尾段，避免提示太长） */function savedHint() {
  if (!(window.chrome && window.chrome.webview)) return '';
  const d = state.exportDir || '';
  if (!d) return '';
  return '，位置：' + (d.length > 36 ? '…' + d.slice(-34) : d);
}

/* 导出落盘核对：窗口版能知道最终文件名，浏览器版只能给目录 */
async function getLastExport() {
  if (!(window.chrome && window.chrome.webview)) return null;
  try { return await api('/api/last-export'); } catch { return null; }
}

async function waitNewExport(before, ms = 4000) {
  if (!(window.chrome && window.chrome.webview)) return null;
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const cur = await getLastExport();
    if (cur && cur.path && cur.path !== before) {
      // 刚触发下载时文件可能还是 0 字节，稍等一下再看大小
      if (cur.bytes > 0) return cur;
    }
    await new Promise((r) => setTimeout(r, 220));
  }
  return await getLastExport();
}

/** 导出成功后的说明文字：真实文件名 + 大小，核对不上时给出提醒 */
function exportResultText(cur, expectBytes, kind) {
  if (!cur || !cur.path) return savedHint();
  const size = cur.bytes >= 1048576 ? (cur.bytes / 1048576).toFixed(1) + ' MB' : Math.round(cur.bytes / 1024) + ' KB';
  if (!cur.exists || cur.bytes < 1024) {
    return '，但文件是空的（' + (cur.name || '') + '），请重新导出一次';
  }
  const ratio = expectBytes > 0 ? cur.bytes / expectBytes : 1;
  const odd = ratio < 0.5 || ratio > 1.6;
  return '（' + cur.name + '，' + size + '）' + (odd ? '，大小和预期差得有点多，建议重新导出' : '') + savedHint();
}


/** 打开导出文件夹（MP3 / WAV / 文本稿 / 试卷都落在导出位置） */
async function openExportsFolder() {
  try {
    const r = await api('/api/open-dir', { method: 'POST', body: JSON.stringify({ kind: 'exports' }) });
    toast('已打开导出文件夹：' + (r.path || ''));
  } catch (e) {
    toast('打不开文件夹：' + (e.message || e), 'err');
  }
}

async function generate() {
  if (state.generating) { engine.cancel(); return; }
  const plan = C.buildPlan(state.project);
  const hasSpeech = plan.sections.some(s => s.pieces.some(p => p.kind === 'say'));
  const hasClip = plan.sections.some(s => s.pieces.some(p => p.kind === 'clip'));
  if (!hasSpeech && !hasClip) { toast('没有可合成的内容', 'err'); return; }

  state.generating = true;
  state.stale = false;
  state.previewMode = false;
  engine.abort = new AbortController();
  const btn = $('#btnGenerate');
  if (btn) { btn.textContent = '取消生成'; btn.classList.remove('primary'); btn.classList.add('danger'); }
  $('#progressWrap')?.classList.remove('hidden');
  state.synthError = '';

  const started = performance.now();
  try {
    await engine.resume();
    const res = await engine.synthesizePlan(plan, p => {
      const pct = Math.round(p.done / Math.max(1, p.total) * 100);
      const bar = $('#progressBar'), cur = $('#progressCur'), pctEl = $('#progressPct');
      if (bar) bar.style.width = pct + '%';
      if (cur) cur.textContent = (p.text || '').slice(0, 34);
      if (pctEl) pctEl.textContent = pct + '%';
    }, engine.abort.signal);

    if (res.errors.length) {
      const list = res.errors.slice(0, 4).map(e => `• ${escapeHtml(e.text)}…（${escapeHtml(e.error)}）`).join('<br>');
      state.synthError = `<div class="errors"><b>有 ${res.errors.length} 句合成失败：</b><br>${list}<br>可直接再次点击生成重试（成功的句子已缓存）。</div>`;
      toast('部分语句合成失败', 'err');
      return;
    }

    const ids = engine.needAssetIds(plan, state.project.settings);
    if (ids.length) {
      const cur = $('#progressCur');
      if (cur) cur.textContent = '载入自定义音频…';
      const missing = await engine.loadAssets(ids, p => {
        if (cur) cur.textContent = `载入自定义音频 ${p.done}/${p.total}`;
      });
      if (missing.length) throw new Error(`有 ${missing.length} 段自定义音频无法读取（${missing[0].error}），请重新选择文件`);
    }

    const mix = engine.render(plan, state.project.settings);
    state.mix = mix;
    state.viewMix = mix;
    state.peaks = computePeaks(mix.samples, 1600);
    state.waveCache = null;
    engine.player.load(mix);
    state.generatedPlan = plan;
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    toast(`音频生成完成，用时 ${secs} 秒`, 'ok');
  } catch (e) {
    if (e.name === 'AbortError') toast('已取消生成');
    else { console.error(e); toast('生成失败：' + e.message, 'err'); state.synthError = `<div class="errors">${escapeHtml(e.message)}</div>`; }
  } finally {
    state.generating = false;
    engine.abort = null;
    renderSynth();
    updateTransport();
    drawWave();
  }
}

async function previewSegment(seg) {
  if (state.generating) { toast('正在生成，请稍候'); return; }
  const settings = { ...state.project.settings };
  try {
    await engine.resume();
    const btn = $('#btnPreviewSeg');
    if (btn) { btn.disabled = true; btn.textContent = '合成中…'; }
    const mix = await engine.previewSegment(seg, settings, p => {
      if (btn) btn.textContent = `合成中 ${p.done}/${p.total}`;
    });
    state.previewMode = true;
    state.viewMix = mix;
    state.peaks = computePeaks(mix.samples, 1600);
    state.waveCache = null;
    engine.player.load(mix);
    engine.player.play(0);
    updateTransport('正在试听本段');
    drawWave();
    toast('正在试听：' + segLabel(seg));
  } catch (e) {
    console.error(e);
    toast('试听失败：' + e.message, 'err');
  } finally {
    const btn = $('#btnPreviewSeg');
    if (btn) { btn.disabled = false; btn.textContent = '▶ 试听本段'; }
  }
}

async function tryBeep() {
  const st = state.project.settings;
  try {
    await engine.previewBeep(st);
  } catch (e) {
    console.error(e);
    toast('试听提示音失败：' + e.message, 'err');
  }
}

/* ---------------- 编码进度弹窗 ---------------- */
function openEncode(title, ext) {
  const m = $('#encModal');
  if (!m) return;
  $('#encTitle').textContent = title;
  const tip = $('#encTip');
  if (tip && ext) {
    tip.innerHTML = `写入期间文件名后缀是 <code>.part</code>，完成后才改成 <code>.${ext}</code>，中途不会被播放器打开成半成品。`;
  }
  $('#encFill').style.width = '0%';
  $('#encPct').textContent = '0%';
  $('#encSize').textContent = '';
  m.classList.remove('hidden');
}

function updateEncode(bytes, total) {
  const pct = Math.min(99, Math.round(bytes / Math.max(1, total) * 100));
  const fill = $('#encFill');
  if (fill) fill.style.width = pct + '%';
  const p = $('#encPct');
  if (p) p.textContent = pct + '%';
  const s = $('#encSize');
  if (s) s.textContent = (bytes / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MB';
}

function closeEncode() {
  $('#encModal')?.classList.add('hidden');
}

function bindEncode() {
  // 「后台继续编码」：关掉弹窗，进度继续显示在按钮上
  $('#btnEncBg')?.addEventListener('click', () => {
    closeEncode();
    toast('已转到后台编码，完成后会提示，可在「打开导出文件夹」里查看', 'ok');
  });
}

/* ---------------- 导出 ---------------- */
async function exportMp3() {
  if (!state.mix) return;
  const btn = $('#btnMp3');
  const total = Math.max(1, Math.round(state.mix.duration * 128000 / 8));
  if (btn) { btn.disabled = true; btn.textContent = '编码中 0%'; }
  openEncode('正在编码 MP3', 'mp3');
  try {
    const before = await getLastExport();
    const name = X.safeFileName(state.project.title) + '.mp3';
    const r = await X.saveStream(name, 'audio/mpeg', 'mp3', X.mp3Stream(state.mix), (b) => {
      updateEncode(b, total);
      if (btn) btn.textContent = `编码中 ${Math.min(99, Math.round(b / total * 100))}%`;
    });
    if (r.mode === 'cancelled') return;
    const cur = await waitNewExport(before?.path || null);
    toast(`MP3 已${r.mode === 'file' ? '保存' : '下载'}` + exportResultText(cur, r.bytes), cur && cur.bytes < 1024 ? 'err' : 'ok');
  } catch (e) { console.error(e); toast('MP3 导出失败：' + e.message, 'err'); }
  finally { closeEncode(); if (btn) { btn.disabled = false; btn.textContent = '导出 MP3'; } }
}

async function exportWav() {
  if (!state.mix) return;
  const btn = $('#btnWav');
  const total = Math.max(1, Math.round(state.mix.duration * 44100 * 4));
  if (btn) { btn.disabled = true; btn.textContent = '导出中 0%'; }
  openEncode('正在导出 WAV', 'wav');
  try {
    const before = await getLastExport();
    const name = X.safeFileName(state.project.title) + '.wav';
    const r = await X.saveStream(name, 'audio/wav', 'wav', X.wavStream(state.mix), (b) => {
      updateEncode(b, total);
      if (btn) btn.textContent = `导出中 ${Math.min(99, Math.round(b / total * 100))}%`;
    });
    if (r.mode === 'cancelled') return;
    const cur = await waitNewExport(before?.path || null);
    toast(`WAV 已${r.mode === 'file' ? '保存' : '下载'}` + exportResultText(cur, r.bytes), cur && cur.bytes < 1024 ? 'err' : 'ok');
  } catch (e) { console.error(e); toast('WAV 导出失败：' + e.message, 'err'); }
  finally { closeEncode(); if (btn) { btn.disabled = false; btn.textContent = '导出 WAV'; } }
}

function exportScript() {
  const txt = X.buildScriptText(state.project, state.mix);
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
  X.downloadBlob(blob, X.safeFileName(state.project.title) + '.txt');
  toast('文本稿已导出' + savedHint(), 'ok');
}

/** 导出「试卷」：大题、中文指令、题号、题干与选项，给考生看（不是朗读稿） */
function exportExam() {
  const txt = X.buildExamText(state.project, { withInstruction: true });
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
  X.downloadBlob(blob, X.safeFileName(state.project.title) + '-试卷.txt');
  toast('试卷已导出（题目 + 选项 + 中文指令）' + savedHint(), 'ok');
}

async function clearCache() {
  if (!confirm('确定清空服务器上的 TTS 缓存？下次生成会重新调用 Edge TTS。')) return;
  try {
    await fetch('/api/cache', { method: 'DELETE' });
    engine.buffers.clear();
    toast('缓存已清空', 'ok');
    renderSynth();
  } catch (e) { toast('清空失败：' + e.message, 'err'); }
}

/* ---------------- 播放 / 波形 ---------------- */
function bindTransport() {
  engine.ensureContext();
  $('#btnPlay').addEventListener('click', () => {
    if (!engine.player.buffer) return;
    engine.resume();
    engine.player.toggle();
  });
  $('#wave').addEventListener('click', e => {
    if (!engine.player.buffer) return;
    const rect = $('#wave').getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    engine.player.seek(frac * engine.player.durationSec);
    drawWave();
  });
  engine.player.onTick = t => {
    $('#timeCur').textContent = C.formatTime(t);
    drawWave(t);
  };
  engine.player.onState = playing => {
    $('#btnPlay').classList.toggle('is-playing', !!playing);
  };
  engine.player.onEnded = () => {
    // 试听结束后自动回到整份音频
    if (state.previewMode && state.mix) {
      state.previewMode = false;
      state.viewMix = state.mix;
      state.peaks = computePeaks(state.mix.samples, 1600);
      state.waveCache = null;
      engine.player.load(state.mix);
      updateTransport();
      drawWave();
    }
  };
  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '')) {
      if (!engine.player.buffer) return;
      e.preventDefault();
      engine.resume();
      engine.player.toggle();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveProjectFile(); }
  });
}

function updateTransport(hint) {
  const mix = state.viewMix || state.mix;
  $('#timeTotal').textContent = C.formatTime(engine.player.buffer ? engine.player.durationSec : 0);
  $('#timeCur').textContent = C.formatTime(engine.player.currentTime);
  $('#transportHint').textContent = hint || (mix ? (state.previewMode ? '试听模式（结束后自动回到整份音频）' : '已生成，可拖动波形定位') : '尚未生成音频');
  $('#btnPlay').disabled = !engine.player.buffer;
}

function drawWave(time) {
  const canvas = $('#wave');
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    state.waveCache = null;
  }
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const mix = state.viewMix || state.mix;
  if (!state.peaks || !mix) {
    ctx.fillStyle = '#eef2f8';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#a9b4c6';
    ctx.font = `${12 * dpr}px "Segoe UI","Microsoft YaHei",sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('生成音频后，波形会显示在这里，点击可定位播放', W / 2, H / 2 + 4 * dpr);
    return;
  }

  if (!state.waveCache) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fbfcff'; g.fillRect(0, 0, W, H);
    const peaks = state.peaks;
    const bw = W / peaks.length;
    const mid = H * 0.52;
    for (let i = 0; i < peaks.length; i++) {
      const h = Math.max(1, peaks[i] * H * 0.82);
      const x = i * bw;
      g.fillStyle = i % 2 ? '#c7d2fe' : '#c3cbfa';
      g.fillRect(x, mid - h / 2, Math.max(1, bw - 0.6), h);
    }
    // 大题分隔线
    if (mix.markers?.length) {
      g.font = `${10 * dpr}px "Segoe UI","Microsoft YaHei",sans-serif`;
      g.textAlign = 'left';
      mix.markers.forEach((m, i) => {
        const x = (m.time / mix.duration) * W;
        g.strokeStyle = 'rgba(79,70,229,.45)';
        g.setLineDash([3 * dpr, 3 * dpr]);
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#6366f1';
        g.fillText(`${i + 1}`, x + 3 * dpr, 11 * dpr);
      });
    }
    g.strokeStyle = '#e7ebf3';
    g.beginPath(); g.moveTo(0, mid); g.lineTo(W, mid); g.stroke();
    state.waveCache = c;
  }
  ctx.drawImage(state.waveCache, 0, 0);

  const dur = mix.duration || engine.player.durationSec;
  const t = typeof time === 'number' ? time : engine.player.currentTime;
  if (dur > 0) {
    const x = Math.max(0, Math.min(W, (t / dur) * W));
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    ctx.fillStyle = '#4f46e5';
    ctx.beginPath(); ctx.arc(x, 3 * dpr, 4 * dpr, 0, Math.PI * 2); ctx.fill();
  }
}

/* ---------------- 增删改 ---------------- */
function addSegment(sectionId, type) {
  const sec = state.project.sections.find(s => s.id === sectionId);
  if (!sec) return;
  const seg = C.newSegment(type);
  if (type === 'wait') seg.waitSeconds = 15;
  sec.segments.push(seg);
  state.selectedId = seg.id;
  scheduleSave();
  refreshPlan();
  renderEditor();
  scrollSelectedIntoView();
}

function addSection() {
  const sec = C.newSection('第 ' + (state.project.sections.length + 1) + ' 部分');
  state.project.sections.push(sec);
  scheduleSave();
  renderOutline();
  refreshPlan();
  toast('已添加大题，点「＋」添加段落');
}

function deleteSegment(id) {
  const sec = state.project.sections.find(s => s.segments.some(g => g.id === id));
  if (!sec) return;
  const idx = sec.segments.findIndex(g => g.id === id);
  sec.segments.splice(idx, 1);
  if (state.selectedId === id) {
    state.selectedId = sec.segments[Math.min(idx, sec.segments.length - 1)]?.id || null;
  }
  scheduleSave();
  renderAll();
}

function duplicateSegment(id) {
  const sec = state.project.sections.find(s => s.segments.some(g => g.id === id));
  if (!sec) return;
  const idx = sec.segments.findIndex(g => g.id === id);
  const copy = JSON.parse(JSON.stringify(sec.segments[idx]));
  copy.id = C.uid('seg');
  sec.segments.splice(idx + 1, 0, copy);
  state.selectedId = copy.id;
  scheduleSave();
  refreshPlan();
  renderEditor();
  renderOutline();
}

function moveSegment(dragId, targetId, after) {
  if (dragId === targetId) return;
  let fromSec = null, fromIdx = -1;
  for (const s of state.project.sections) {
    const i = s.segments.findIndex(g => g.id === dragId);
    if (i >= 0) { fromSec = s; fromIdx = i; break; }
  }
  if (!fromSec) return;
  const [seg] = fromSec.segments.splice(fromIdx, 1);
  let toSec = null, toIdx = -1;
  for (const s of state.project.sections) {
    const i = s.segments.findIndex(g => g.id === targetId);
    if (i >= 0) { toSec = s; toIdx = i; break; }
  }
  if (!toSec) { fromSec.segments.splice(fromIdx, 0, seg); return; }
  toSec.segments.splice(toIdx + (after ? 1 : 0), 0, seg);
  state.selectedId = seg.id;
  scheduleSave();
  refreshPlan();
  renderOutline();
  renderEditor();
}

function scrollSelectedIntoView() {
  setTimeout(() => {
    const el = $(`.item[data-id="${state.selectedId}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, 20);
}

/* ---------------- 悬浮说明 ---------------- */
function bindTips() {
  const tip = $('#tip');
  if (!tip) return;
  let current = null;
  const isTip = (t) => t instanceof Element && t.closest('.help-i');

  const place = (el) => {
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(8, Math.min(window.innerWidth - tw - 8, left));
    let top = r.bottom + 8;
    if (top + th > window.innerHeight - 8) top = Math.max(8, r.top - th - 8);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  };

  const show = (el) => {
    const text = el.dataset.tip;
    if (!text) return;
    current = el;
    tip.textContent = text;
    tip.style.left = '-9999px';
    tip.style.top = '0px';
    tip.classList.add('show');
    place(el);
  };
  const hide = () => { current = null; tip.classList.remove('show'); };

  document.addEventListener('mouseover', e => { const el = isTip(e.target); if (el && el !== current) show(el); });
  document.addEventListener('mouseout', e => { const el = isTip(e.target); if (el && el === current) hide(); });
  document.addEventListener('focusin', e => { const el = isTip(e.target); if (el) show(el); });
  document.addEventListener('focusout', e => { if (isTip(e.target)) hide(); });
  window.addEventListener('scroll', () => { if (current) hide(); }, true);
  window.addEventListener('resize', () => { if (current) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && current) hide(); });
}

/* ---------------- 顶栏 / 项目 ---------------- */
function bindChrome() {
  bindTips();
  // 右侧标签页切换
  $$('.tab').forEach(t => t.addEventListener('click', () => {
    $$('.tab').forEach(x => x.classList.toggle('active', x === t));
    const name = t.dataset.tab;
    $('#tabSettings').classList.toggle('hidden', name !== 'settings');
    $('#tabSynth').classList.toggle('hidden', name !== 'synth');
    if (name === 'synth') renderSynth();
  }));
  $('#btnAddSection')?.addEventListener('click', addSection);
  document.addEventListener('input', e => { if (e.target?.type === 'range') paintRange(e.target); });
  $('#btnHelp')?.addEventListener('click', openHelp);
  $('#btnAbout')?.addEventListener('click', openAbout);
  bindAiPrompt();
  $('#projectTitle').addEventListener('change', e => {
    state.project.title = e.target.value.trim() || '未命名试卷';
    e.target.value = state.project.title;
    scheduleSave();
    syncWindowTitle();
    checkDirty();
  });
  $('#projectTitle').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#btnNew').addEventListener('click', newProject);
  $('#btnOpen').addEventListener('click', openLibrary);
  $('#btnSave').addEventListener('click', () => saveProject());
  $('#btnSaveAs').addEventListener('click', () => saveProject({ asNew: true }));
  $('#btnSample').addEventListener('click', loadSample);
  $('#fileOpen').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const text = await f.text();
      const data = JSON.parse(text);
      applyProject(data, null, { dirty: false });
      toast('已打开文件：' + f.name + '（这份没进项目库，保存一次就会存进去）', 'ok');
    } catch (err) { toast('打开失败：' + err.message, 'err'); }
  });
  $('#btnImport').addEventListener('click', openImport);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveProject();
    }
  });
  $('#fileMusic').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      await engine.loadMusic(f);
      renderSettings();
      toast('音乐已载入：' + f.name, 'ok');
    } catch (err) { toast('音乐载入失败：' + err.message, 'err'); }
  });

  // 大纲交互
  const outline = $('#outline');
  outline.addEventListener('click', e => {
    const del = e.target.closest('.item-del');
    if (del) { e.stopPropagation(); deleteSegment(del.closest('.item').dataset.id); return; }
    const item = e.target.closest('.item');
    if (item) {
      state.selectedId = item.dataset.id;
      renderEditor();
      $$('#outline .item').forEach(x => x.classList.toggle('selected', x.dataset.id === state.selectedId));
      return;
    }
    const emptyItems = e.target.closest('.items');
    if (emptyItems && !emptyItems.querySelector('.item')) {
      const sectionId = emptyItems.dataset.section;
      showMenu(emptyItems, Object.entries(C.TYPES).map(([k, v]) => ({ key: k, icon: v.icon, label: v.label, hint: v.hint })), key => addSegment(sectionId, key));
      return;
    }
    const sec = e.target.closest('.section');
    if (!sec) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const sectionId = sec.dataset.section;
    if (act === 'add') {
      showMenu(e.target.closest('[data-act]'), Object.entries(C.TYPES).map(([k, v]) => ({ key: k, icon: v.icon, label: v.label, hint: v.hint })), key => addSegment(sectionId, key));
    } else if (act === 'del') {
      const idx = state.project.sections.findIndex(s => s.id === sectionId);
      if (idx < 0) return;
      if (!confirm('删除整个大题「' + state.project.sections[idx].title + '」？')) return;
      state.project.sections.splice(idx, 1);
      if (!state.project.sections.length) state.project.sections.push(C.newSection('第一部分'));
      if (!selectedSeg()) state.selectedId = state.project.sections[0]?.segments[0]?.id || null;
      scheduleSave(); renderAll();
    } else if (act === 'up' || act === 'down') {
      const idx = state.project.sections.findIndex(s => s.id === sectionId);
      const to = idx + (act === 'up' ? -1 : 1);
      if (to < 0 || to >= state.project.sections.length) return;
      const [s] = state.project.sections.splice(idx, 1);
      state.project.sections.splice(to, 0, s);
      scheduleSave(); renderOutline(); refreshPlan();
    }
  });

  // 拖拽排序
  let dropTarget = null;
  outline.addEventListener('dragstart', e => {
    const item = e.target.closest('.item');
    if (!item) return;
    state.dragId = item.dataset.id;
    item.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', state.dragId);
  });
  outline.addEventListener('dragend', () => {
    state.dragId = null;
    $$('#outline .item').forEach(x => x.classList.remove('dragging', 'drop-before', 'drop-after'));
    $$('#outline .section').forEach(x => x.classList.remove('drag-over'));
  });
  outline.addEventListener('dragover', e => {
    const item = e.target.closest('.item');
    if (!item || !state.dragId) return;
    e.preventDefault();
    if (dropTarget && dropTarget !== item) dropTarget.classList.remove('drop-before', 'drop-after');
    dropTarget = item;
    const r = item.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    item.classList.toggle('drop-before', !after);
    item.classList.toggle('drop-after', after);
  });
  outline.addEventListener('drop', e => {
    const item = e.target.closest('.item');
    if (!item || !state.dragId) return;
    e.preventDefault();
    const r = item.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    moveSegment(state.dragId, item.dataset.id, after);
    state.dragId = null;
  });
}

/* ---------------- 项目库 / 主页 / 保存 ---------------- */
async function api(path, opts = {}) {
  const o = { ...opts };
  if (typeof o.body === 'string' && !o.headers) o.headers = { 'Content-Type': 'application/json' };
  const r = await fetch(path, o);
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
  return data;
}

function applyProject(project, file = null, opts = {}) {
  state.project = C.normalizeProject(project);
  state.projectFile = file;
  state.selectedId = state.project.sections[0]?.segments[0]?.id || null;
  state.mix = null; state.viewMix = null; state.peaks = null; state.waveCache = null;
  state.previewMode = false; state.synthError = '';
  engine.player.stop(); engine.player.buffer = null;
  engine.buffers.clear();
  $('#projectTitle').value = state.project.title;
  state.savedSnapshot = JSON.stringify(state.project);
  state.dirty = !!opts.dirty;
  scheduleSave();
  renderAll();
  drawWave();
  updateTransport();
  showHome(false);
  postDirty();
}

function newProject() {
  if (state.dirty && !confirm('当前试卷还有没保存的修改，新建会丢掉它们。继续新建？')) return;
  applyProject(C.newProject(), null, { dirty: false });
  toast('已新建空白试卷');
}

function loadSample() {
  if (state.dirty && !confirm('当前试卷还有没保存的修改，载入示例会替换掉。继续？')) return;
  applyProject(C.parsedToProject(C.parseScript(C.SAMPLE_SCRIPT)), null, { dirty: false });
  toast('示例已载入');
}

async function saveProject(opts = {}) {
  const asNew = !!opts.asNew;
  let name = asNew ? null : state.projectFile?.name;
  if (!name) {
    name = await askName(state.projectFile?.name || state.project.title || '未命名试卷');
    if (!name) return false;
  }
  try {
    const json = JSON.stringify(state.project, null, 2);
    const data = await api('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, json })
    });
    state.projectFile = { name: data.name, path: data.path };
    state.savedSnapshot = JSON.stringify(state.project);
    setDirty(false);
    syncWindowTitle();
    renderHome();
    toast('已保存到 ' + data.path, 'ok');
    return true;
  } catch (e) {
    toast('保存失败：' + e.message, 'err');
    return false;
  }
}

/** 通用输入弹窗：返回输入的文字，取消返回 null */
let nameResolver = null;

function askText({ title = '请输入', tip = '', hint = '', value = '', multiline = false } = {}) {
  return new Promise((resolve) => {
    closeModals();
    $('#nameTitle').textContent = title;
    $('#nameTip').textContent = tip;
    $('#nameTip').classList.toggle('hidden', !tip);
    $('#nameHint').textContent = hint;
    $('#nameHint').classList.toggle('hidden', !hint);
    const input = $('#nameInput');
    input.value = value ?? '';
    input.type = 'text';
    nameResolver = resolve;
    $('#nameModal').classList.remove('hidden');
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

function settleName(text) {
  const r = nameResolver;
  nameResolver = null;
  $('#nameModal').classList.add('hidden');
  if (r) r(text);
}

function bindNameModal() {
  $('#btnNameOk').addEventListener('click', () => {
    const v = $('#nameInput').value;
    if (!String(v).trim()) { toast('不能为空', 'err'); $('#nameInput').focus(); return; }
    settleName(String(v).trim());
  });
  $('#nameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#btnNameOk').click(); }
    if (e.key === 'Escape') { e.preventDefault(); settleName(null); }
  });
  $('#nameModal').addEventListener('click', (e) => {
    if (e.target.id === 'nameModal') settleName(null);
  });
}

async function askName(def) {
  const v = await askText({
    title: '保存试卷',
    tip: '保存在本机项目库，之后从主页「打开项目」就能找到。',
    hint: '不要写 .json，程序会自动加。',
    value: def || '未命名试卷'
  });
  if (v === null) return null;
  return v.trim() || null;
}

async function openProjectByName(name) {
  if (!name) return;
  if (state.dirty && !confirm('当前试卷还有没保存的修改，打开别的项目会丢掉它们。继续？')) return;
  try {
    const list = await fetchProjects();
    const hit = (list.items || []).find(p => p.name === name);
    const r = await fetch('/api/projects/' + encodeURIComponent(name));
    if (!r.ok) {
      const data = await r.json().catch(() => null);
      throw new Error((data && data.error) || ('HTTP ' + r.status));
    }
    const data = await r.json();
    applyProject(data, { name, path: hit?.path || null }, { dirty: false });
    closeModals();
    toast('已打开：' + (hit?.title || name), 'ok');
  } catch (e) {
    toast('打开失败：' + e.message, 'err');
  }
}

async function fetchProjects() {
  try { return await api('/api/projects'); } catch { return { dir: '', items: [] }; }
}

function fmtWhen(v) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d)) return '';
  const pad = n => String(n).padStart(2, '0');
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const md = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  return sameYear ? md : d.getFullYear() + '年' + md;
}

function projectRow(p) {
  return `<div class="recent-item" data-open="${escapeHtml(p.name)}">
    <span class="ri-main">
      <span class="ri-title">${escapeHtml(p.title || p.name)}</span>
      <span class="ri-meta">${escapeHtml(p.name)}.json · ${p.sections} 个大题${p.modified ? ' · ' + fmtWhen(p.modified) : ''}</span>
    </span>
    <span class="ri-tag">项目</span>
    <span class="ri-act"><button class="icon-btn ri-del" data-del="${escapeHtml(p.name)}" title="删除这个项目">${ICON('trash', 'i-sm')}</button></span>
  </div>`;
}

async function renderHome() {
  const data = await fetchProjects();
  state.projects = data.items || [];
  const list = $('#homeRecent');
  if (list) {
    const title = escapeHtml(state.project.title || '未命名试卷');
    let meta = '当前正在编辑的试卷';
    let tag = '当前';
    if (state.projectFile) meta = '项目文件：' + state.projectFile.name + '.json';
    else if (state.dirty) meta = '还没保存成文件 · 改动已自动存在本机';
    else if (state.resumed) meta = '上次的草稿 · 改动已自动存在本机';
    else if (state.freshSample) { meta = '内置示例，可以直接改，也可以新建空白试卷'; tag = '示例'; }
    list.innerHTML = `<div class="recent-item" data-continue="1">
          <span class="ri-main">
            <span class="ri-title">继续编辑：${title}</span>
            <span class="ri-meta">${escapeHtml(meta)}</span>
          </span>
          <span class="ri-tag draft">${tag}</span>
        </div>` +
      (state.projects.length
        ? state.projects.map(projectRow).join('')
        : '<div class="recent-empty">项目库里还没有文件 —— 在编辑器里按 Ctrl+S 保存一份，就会出现在这里。</div>');
  }
  const dir = $('#homeDir');
  if (dir) dir.textContent = data.dir ? '项目文件夹：' + data.dir : '';
  const cont = $('#homeContinue');
  if (cont) cont.classList.toggle('hidden', !(state.projectFile || state.dirty));
}

async function openLibrary() {
  $('#openModal').classList.remove('hidden');
  const list = $('#openList');
  list.innerHTML = '<div class="recent-empty">正在读取…</div>';
  const data = await fetchProjects();
  state.projects = data.items || [];
  list.innerHTML = state.projects.length
    ? state.projects.map(projectRow).join('')
    : '<div class="recent-empty">项目库里还没有文件。保存一次试卷（Ctrl+S）就会出现在这里。</div>';
  $('#openTip').textContent = data.dir ? '项目文件夹：' + data.dir : '';
}

function closeModals() {
  if (nameResolver) { const r = nameResolver; nameResolver = null; r(null); }
  $$('.modal-backdrop').forEach(m => m.classList.add('hidden'));
}

function showHome(on) {
  state.home = !!on;
  $('#home').classList.toggle('hidden', !state.home);
  if (state.home) renderHome();
}

async function revealDir(name) {
  try {
    const d = await api('/api/projects/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name || null })
    });
    toast('已在资源管理器打开：' + d.path, 'ok');
  } catch (e) {
    toast('打开文件夹失败：' + e.message, 'err');
  }
}

function bindHome() {
  $$('#home [data-home]').forEach(btn => btn.addEventListener('click', () => {
    const act = btn.dataset.home;
    if (act === 'new') newProject();
    else if (act === 'open') openLibrary();
    else if (act === 'import') { showHome(false); openImport(); }
    else if (act === 'sample') loadSample();
  }));
  $('#btnHome').addEventListener('click', () => showHome(true));
  $('#btnRevealDir')?.addEventListener('click', () => revealDir());
  $('#btnRevealDir2')?.addEventListener('click', () => revealDir());
  $('#btnOpenFile')?.addEventListener('click', () => { closeModals(); $('#fileOpen').click(); });
  bindRecent($('#homeRecent'));
  bindRecent($('#openList'));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !state.home) return;
    // 有弹窗时先让弹窗的 Esc 处理（捕获阶段先于 bindImport 的冒泡监听）
    if ($('.modal-backdrop:not(.hidden)')) return;
    showHome(false);
  }, true);
}

function bindRecent(box) {
  if (!box) return;
  box.addEventListener('click', async e => {
    const cont = e.target.closest('[data-continue]');
    if (cont) { showHome(false); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      const name = del.dataset.del;
      if (!confirm('删除项目「' + name + '」？文件会从项目库里删掉。')) return;
      try {
        await api('/api/projects/' + encodeURIComponent(name), { method: 'DELETE' });
        if (state.projectFile?.name === name) state.projectFile = null;
        toast('已删除：' + name, 'ok');
        renderHome();
        if (!$('#openModal').classList.contains('hidden')) openLibrary();
        syncWindowTitle();
      } catch (err) { toast('删除失败：' + err.message, 'err'); }
      return;
    }
    const row = e.target.closest('[data-open]');
    if (row) openProjectByName(row.dataset.open);
  });
}

/* ---------------- 保存状态 / 退出提醒 ---------------- */
function setDirty(v) {
  v = !!v;
  if (state.dirty === v) return;
  state.dirty = v;
  syncWindowTitle();
  postDirty();
}

function checkDirty() {
  if (state.dirty) return;
  if (state.savedSnapshot && JSON.stringify(state.project) !== state.savedSnapshot) setDirty(true);
}

function postDirty() {
  try { window.chrome?.webview?.postMessage({ type: 'dirty', dirty: state.dirty }); } catch { }
}

function postClose() {
  try {
    if (window.chrome?.webview) {
      window.chrome.webview.postMessage({ type: 'close' });
      return true;
    }
  } catch { }
  return false;
}

function bindExit() {
  $('#btnExitCancel').addEventListener('click', () => $('#exitModal').classList.add('hidden'));
  $('#btnExitDiscard').addEventListener('click', () => {
    $('#exitModal').classList.add('hidden');
    if (!postClose()) toast('浏览器里请直接关闭标签页', 'err');
  });
  $('#btnExitSave').addEventListener('click', async () => {
    const btn = $('#btnExitSave');
    btn.disabled = true;
    btn.textContent = '保存中…';
    const ok = await saveProject();
    btn.disabled = false;
    btn.textContent = '保存并退出';
    if (!ok) return;
    $('#exitModal').classList.add('hidden');
    if (!postClose()) toast('浏览器里请直接关闭标签页', 'err');
  });
  // 窗口版：关窗前由 AppWindow 调这个函数
  window.els = {
    isDirty: () => state.dirty,
    save: () => saveProject(),
    home: () => showHome(true),
    mix: () => state.mix,   // 调试/自动化用：拿到合成后的样本
    onCloseRequest() {
      if (!state.dirty) { postClose(); return; }
      $('#exitName').textContent = state.project.title || '未命名试卷';
      $('#exitModal').classList.remove('hidden');
    }
  };

  // 浏览器里跑的兜底
  window.addEventListener('beforeunload', e => {
    if (!state.dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

function saveProjectFile() {
  const data = JSON.stringify(state.project, null, 2);
  const blob = new Blob([data], { type: 'application/json;charset=utf-8' });
  X.downloadBlob(blob, X.safeFileName(state.project.title) + '.json');
  toast('已导出副本：' + X.safeFileName(state.project.title) + '.json', 'ok');
}

/* ---------------- 弹出菜单 ---------------- */
function showMenu(anchor, items, cb) {
  $('.popmenu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'popmenu';
  menu.innerHTML = items.map(i => `
    <button class="pop-item" data-key="${i.key}">
      <span class="pi-icon">${ICON(i.icon, 'i-sm')}</span>
      <span class="pi-main"><span class="pi-label">${i.label}</span><span class="pi-hint">${i.hint || ''}</span></span>
    </button>`).join('');
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mr = menu.getBoundingClientRect();
  let left = r.right - mr.width;
  let top = r.bottom + 6;
  if (top + mr.height > window.innerHeight - 10) top = r.top - mr.height - 6;
  menu.style.left = Math.max(8, Math.min(window.innerWidth - mr.width - 8, left)) + 'px';
  menu.style.top = Math.max(8, top) + 'px';
  menu.addEventListener('click', e => {
    const b = e.target.closest('.pop-item');
    if (!b) return;
    menu.remove();
    cb(b.dataset.key);
  });
  setTimeout(() => {
    const close = ev => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', close); } };
    document.addEventListener('mousedown', close);
  }, 0);
}

/* ---------------- 导入 ---------------- */
function openImport() {
  state.importPreview = false;
  state.importParsed = null;
  $('#importModal').classList.remove('hidden');
  $('#rulesBox').classList.remove('hidden');
  $('#previewBox').classList.add('hidden');
  $('#btnParse').style.display = '';
  $('#btnFillSample').style.display = '';
  $('#btnApplyImport').style.display = 'none';
  $('#btnBackEdit').style.display = 'none';
  $('#importTip').textContent = '提示：可以直接粘贴纯文本，系统会按中英文自动分段。';
  $('#rulesBox').innerHTML = RULES_HTML;
  setTimeout(() => $('#importText').focus(), 50);
}

function bindImport() {
  $('#btnFillSample').addEventListener('click', () => {
    $('#importText').value = C.SAMPLE_SCRIPT;
    $('#importText').focus();
  });
  $('#btnParse').addEventListener('click', doParsePreview);
  $('#btnBackEdit').addEventListener('click', () => {
    state.importPreview = false;
    $('#rulesBox').classList.remove('hidden');
    $('#previewBox').classList.add('hidden');
    $('#btnParse').style.display = '';
    $('#btnFillSample').style.display = '';
    $('#btnApplyImport').style.display = 'none';
    $('#btnBackEdit').style.display = 'none';
    $('#importTip').textContent = '提示：可以直接粘贴纯文本，系统会按中英文自动分段。';
  });
  $('#btnApplyImport').addEventListener('click', applyImport);
  $$('[data-close]').forEach(el => el.addEventListener('click', () => $('#' + el.dataset.close).classList.add('hidden')));
  $$('.modal-backdrop').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) m.classList.add('hidden'); }));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { $$('.modal-backdrop').forEach(m => m.classList.add('hidden')); $('.popmenu')?.remove(); }
  });
}

function doParsePreview() {
  const text = $('#importText').value;
  if (!text.trim()) { toast('请先粘贴文稿', 'err'); return; }
  const parsed = C.parseScript(text);
  state.importParsed = parsed;
  state.importPreview = true;

  const segCount = parsed.sections.reduce((n, s) => n + s.segments.length, 0);
  let html = '';
  if (parsed.warnings.length) html += `<div class="warn-box"><b>${parsed.warnings.length} 个提醒：</b><br>${parsed.warnings.slice(0, 8).map(escapeHtml).join('<br>')}</div>`;
  html += `<div class="ok-box">解析出 <b>${parsed.sections.length}</b> 个大题、<b>${segCount}</b> 个段落${parsed.meta.title ? '，标题：' + escapeHtml(parsed.meta.title) : ''}</div>`;
  parsed.sections.forEach((sec, i) => {
    html += `<div class="preview-sec">S${i + 1} · ${escapeHtml(sec.title)}</div>`;
    sec.segments.forEach(seg => {
      const m = C.TYPES[seg.type];
      const textPrev = seg.type === 'wait' ? `静音 ${seg.waitSeconds} 秒` : (seg.text || '').replace(/\s+/g, ' ').slice(0, 60);
      html += `<div class="preview-item"><span class="pt tag t-${seg.type}">${m.label}</span><span>${escapeHtml(textPrev)}${(seg.text || '').length > 60 ? '…' : ''}</span></div>`;
    });
  });
  $('#previewBox').innerHTML = html;
  $('#previewBox').classList.remove('hidden');
  $('#rulesBox').classList.add('hidden');
  $('#btnParse').style.display = 'none';
  $('#btnFillSample').style.display = 'none';
  $('#btnApplyImport').style.display = '';
  $('#btnBackEdit').style.display = '';
  $('#importTip').textContent = '确认无误后点「应用导入」。';
}

function applyImport() {
  const parsed = state.importParsed;
  if (!parsed) return;
  const replace = $('#importReplace').checked;
  const prevAssets = (state.project?.assets || []).slice();
  if (replace) {
    state.project = C.normalizeProject(C.parsedToProject(parsed));
    state.project.assets = prevAssets;
    state.selectedId = state.project.sections[0]?.segments[0]?.id || null;
  } else {
    for (const sec of parsed.sections) state.project.sections.push(sec);
    state.selectedId = parsed.sections[0]?.segments[0]?.id || state.selectedId;
  }
  // 应用元信息（音色等）
  for (const k of ['enVoice', 'enVoiceAlt', 'zhVoice', 'rate', 'pitch', 'volume', 'sayQuestionNumbers']) {
    if (parsed.meta[k] != null) state.project.settings[k] = parsed.meta[k];
  }
  // 「# 提示音: 文件名.mp3」→ 找已上传的同名音频
  if (parsed.meta.beepMode === 'file' || parsed.meta.beepAssetName) {
    const want = String(parsed.meta.beepAssetName || '').toLowerCase();
    const hit = want
      ? state.project.assets.find(a => a.name.toLowerCase() === want)
        || state.project.assets.find(a => a.name.toLowerCase().includes(want) || want.includes(a.name.toLowerCase()))
      : null;
    if (hit) {
      state.project.settings.beepMode = 'file';
      state.project.settings.beepAssetId = hit.id;
      state.project.settings.beepAssetName = hit.name;
      state.project.settings.beepAssetDuration = hit.duration || 0;
      toast('提示音已关联到：' + hit.name, 'ok');
    } else if (want) {
      toast('提示音「' + parsed.meta.beepAssetName + '」不在已上传音频里，请在设置里重新选择', 'err');
    }
  }
  state.mix = null; state.viewMix = null; state.peaks = null; state.waveCache = null; state.previewMode = false;
  engine.player.stop(); engine.player.buffer = null;
  $('#projectTitle').value = state.project.title;
  state.stale = false;
  $('#importModal').classList.add('hidden');
  scheduleSave(); renderAll(); drawWave(); updateTransport();
  toast(`导入成功：${parsed.sections.length} 个大题`, 'ok');
}

/* ---------------- 帮助 ---------------- */
function openHelp() { $('#helpModal').classList.remove('hidden'); }

/* ---------------- 工具 ---------------- */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtSigned(n) { n = Math.round(Number(n) || 0); return (n >= 0 ? '+' : '') + n; }

function voiceExists(name) {
  return state.voices.some(v => v.shortName === name);
}

const VOICE_ORDER = ['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'en-IE', 'en-NZ', 'en-ZA', 'en-HK', 'en-SG', 'zh-CN', 'zh-TW', 'zh-HK'];
function voiceOptions(current, allowDefault) {
  const list = state.voices.filter(v => /^(en|zh)/i.test(v.locale || ''));
  const groups = new Map();
  for (const v of list) {
    if (!groups.has(v.locale)) groups.set(v.locale, []);
    groups.get(v.locale).push(v);
  }
  const locales = [...groups.keys()].sort((a, b) => {
    const ia = VOICE_ORDER.indexOf(a), ib = VOICE_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
  let html = allowDefault ? `<option value="" ${!current ? 'selected' : ''}>（跟随全局默认）</option>` : '';
  let found = false;
  for (const loc of locales) {
    html += `<optgroup label="${escapeHtml(loc)}">`;
    for (const v of groups.get(loc).sort((a, b) => a.shortName.localeCompare(b.shortName))) {
      const sel = v.shortName === current ? ' selected' : '';
      if (sel) found = true;
      const g = v.gender === 'Female' ? '女' : v.gender === 'Male' ? '男' : '';
      html += `<option value="${escapeHtml(v.shortName)}"${sel}>${escapeHtml(v.name)}${g ? ' · ' + g : ''}</option>`;
    }
    html += '</optgroup>';
  }
  if (current && !found) html += `<option value="${escapeHtml(current)}" selected>${escapeHtml(current)}（自定义）</option>`;
  if (allowDefault) html += `<option value="__custom__">自定义音色名…</option>`;
  return html;
}

function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, type === 'err' ? 5200 : 2800);
}

/* ---------------- 规则说明 ---------------- */
const RULES_HTML = `
<h4>① 整体结构</h4>
<p>用 <code># 键: 值</code> 设置整份试卷，用 <code>[Section 标题]</code> 划分大题，再用标签标记每一段的类型。</p>
<pre># 标题: 2026 中考英语听力模拟
# 英文音色: en-US-AriaNeural
# 中文音色: zh-CN-XiaoxiaoNeural
# 语速: -5%

[Section 1 短对话]
[指令]
听下面五段对话……
[对话]
A: Good morning.
B: Morning. Can I help you?
[题目] Where are they?
[选项]
A. At school.
B. At home.
C. In a shop.
[等待 10]</pre>

<h4>② 段落标签</h4>
<ul>
<li><code>[Section 1 短对话]</code> 新大题，也可写 <code>[部分 …]</code> / <code>[大题 …]</code></li>
<li><code>[指令]</code> 中文说明（自动用中文音色）</li>
<li><code>[短文]</code> 英文文章（也可写 <code>[文章]</code> <code>[passage]</code>）</li>
<li><code>[对话]</code> 英文对话，每行 <code>A: …</code> / <code>B: …</code></li>
<li><code>[题目]</code> 题干　<code>[选项]</code> A/B/C 选项（每行一条）</li>
<li><code>[等待 10]</code> 静音 10 秒（可写小数，如 7.5）</li>
<li><code>[提示音]</code> 插入一声提示音（来源可在全局设置里换成自己的音频）</li>
<li><code>[音频 news.mp3]</code> 插入一段自己的音频（导入后点该段选文件；文件名只是备注）</li>
<li><code>[音色 en-GB-RyanNeural]</code> 指定本段音色（冒号可省）</li>
<li><code>[对话 A=en-US-GuyNeural B=en-US-AriaNeural]</code> 指定角色音色</li>
</ul>

<h4>③ 重复与间隔</h4>
<ul>
<li><code>[重复 2]</code> 整段读 2 遍（对话＝整段对话读 2 遍）</li>
<li><code>[逐句 3]</code> 逐句重复 3 遍，适合听写训练</li>
<li><code>[间隔 1.5]</code> 两遍之间的停顿秒数</li>
<li><code>[朗读题号]</code> 题干前加读「Question N.」</li>
</ul>
<p class="rule-note">这几条写在哪个段落的文字里，就作用于哪个段落；如果段落已经结束（例如上面出现过 <code>[等待]</code>），则作用于上一个段落。</p>

<h4>④ 写在标签同一行也行</h4>
<pre>[题目] Where does the man want to go?
[选项]
A. The bank.
[短文] Tom is a schoolboy from a small town.</pre>
<p>标签后面紧跟的文字会被当作该段的第一行，不必换行。</p>

<h4>⑤ 元信息</h4>
<ul>
<li><code># 标题:</code> 试卷名 &nbsp;—&nbsp; 也可以直接写 <code># 试卷名</code>（放在最前面且不带冒号）</li>
<li><code># 英文音色:</code> / <code># 中文音色:</code> / <code># 英文对白音色:</code></li>
<li><code># 语速: -10</code>（百分比）/ <code># 音调: 0</code>（Hz）/ <code># 音量: 0</code></li>
<li><code># 朗读题号: 是</code></li>
<li><code># 朗读题目: 是</code> / <code># 朗读选项: 是</code> 让题干或选项<b>开口朗读</b>（软件默认是不朗读的，只把题目印在试卷上；写「否」等于默认）</li>
<li><code># 提示音: ding.wav</code> 用已上传的音频文件当提示音（文件名要一致）</li>
</ul>

<h4>⑥ 不带标签也能用</h4>
<p>直接粘贴纯文本：含中文的行自动成为指令段；<code>A: …</code> 这种「角色：台词」行自动成为对话段；其余英文行自动成为短文段。</p>

<h4>⑦ 小技巧</h4>
<ul>
<li>「对话读两遍」= 对话最后一行后面加 <code>[重复 2]</code></li>
<li>听写训练 = 短文里加 <code>[逐句 3]</code></li>
<li>每题答题时间 = 选项后加 <code>[等待 10]</code></li>
<li>题号自动连续编号，勾选「朗读题号」即会朗读</li>
</ul>
`;

const HELP_HTML = `
<h3>从主页开始</h3>
<ul>
<li><b>新建试卷</b>：从一张空白试卷开始。</li>
<li><b>打开项目</b>：列出本机项目库里保存过的试卷；也可以「从文件选择」载入任意 <code>.json</code>。</li>
<li><b>导入文稿</b>：粘贴整份试卷，按规则自动分段。</li>
<li><b>示例试卷</b>：载入内置示例，看看完整的一套长什么样。</li>
</ul>
<h3>三步做出一套听力音频</h3>
<ul>
<li><b>1. 组织内容</b>：左侧按大题管理段落；顶部「快速导入文稿」支持整份试卷粘贴导入。</li>
<li><b>2. 调整设置</b>：右侧「全局设置」调音色、语速、停顿、提示音；英文题目和选项默认不朗读（要读就把「朗读内容」里的开关打开）。对话里 A/B 说话的间隔由「对话换行」控制（默认 0.25 秒），句子首尾多余的静音会自动裁掉；觉得某段对话太紧或太松，可以在该段编辑器里单独改「换行间隔」。</li>
<li><b>3. 生成导出</b>：右侧「合成导出」→ 生成音频 → 试听 → 导出 MP3 / WAV；还可以导出「文本稿」（朗读稿）和「试卷」（只有题目选项的题目纸）。</li>
</ul>
<h3>保存与状态</h3>
<ul>
<li>按 <code>Ctrl+S</code>（或顶部「保存」）把试卷存进本机项目库，保存后右下角会提示文件的确切路径，主页「打开项目文件夹」可直接定位。</li>
<li>标题栏右侧显示当前状态：<b>已保存</b> / <b>未保存</b> / <b>未命名</b>；有未保存改动时窗口标题前会多一个橙点。</li>
<li>有未保存改动时关闭窗口，会先问你「保存并退出 / 不保存退出 / 取消」。选「不保存退出」也会留一份本机草稿，下次启动可在主页「继续编辑」找回。</li>
<li>「另存为」= 存成新名字；想拿到独立文件用「导出副本 .json」。</li>
</ul>
<h3>段落类型</h3>
<ul>
<li><b>中文指令</b>：中文音色朗读，如「听下面五段对话……」。</li>
<li><b>英文短文</b>：英文段落；勾选「逐句重复」可做听写。</li>
<li><b>英文对话</b>：每行「A: …」「B: …」，不同角色可用不同音色。</li>
<li><b>英文题目</b> / <b>英文选项</b>：题干与 A/B/C 选项（<b>默认不朗读</b>，只作为试卷文字；需要朗读就把「朗读内容」两个开关打开）。</li>
<li><b>等待/停顿</b>：纯静音，用来留答题时间。</li>
<li><b>提示音</b>：插入一声提示音。默认用自带的「叮咚」（2.1 秒），也可以换成合成音（可调频率、单响/双响）或自己上传的音频文件。</li>
<li><b>自定义音频</b>：把 mp3 / wav 等现成音频插到任意位置（如听力新闻、歌曲、真人录音），可调音量、重复、前后停顿。</li>
</ul>
<h3>用自己的声音 / 音频</h3>
<ul>
<li>提示音：右侧「全局设置 → 提示音 → 来源」默认就是「自定义音频文件 → （自带）叮咚.mp3」，点一下按钮可以换成别的素材或上传新文件；<code>[提示音]</code> 段落与「每个大题前」都会用它。</li>
<li>插入音频：左侧「＋ 段落 → 自定义音频」，选文件后自动上传并解码出时长；也可以「用已上传的音频」复用之前的素材。</li>
<li>上传的文件存在本机 <code>data/assets</code> 目录，项目 json 里只记录素材 id，重新打开仍可用。</li>
<li>软件自带两段音频（「（自带）叮咚.mp3」「（自带）海琼斯小夜曲 —— 舒伯特.mp3」），不需要手动上传，在素材列表里直接能选。</li>
</ul>
<h3>音色</h3>
<p>默认英文 Aria（女声，美音）、英文对白 Guy（男声，美音）、中文 Xiaoxiao。每个段落都能单独换音色，段落编辑器里留空表示跟随全局。</p>
<h3>关于导出</h3>
<p>MP3：44.1kHz / 128kbps，体积小、通用。WAV：44.1kHz / 16bit 立体声，音质无损、体积较大。</p>
<p>编码时会弹出进度窗，看着烦就点<b>「后台继续编码」</b>，进度会退到按钮上。写入期间文件名后缀是 <code>.part</code>，写完才改成 <code>.mp3</code> / <code>.wav</code>，所以中途双击不会打开半成品。</p>
<p><b>文本稿</b>是朗读稿（含对话原文与等待标记）；<b>试卷</b>是只含大题名、题号、题干、A/B/C 选项的题目纸，可直接打印给学生。</p>
<p>导出的文件默认放在 <code>下载\听匠</code>；合成页下方「导出位置」一栏可以看到当前目录，点<b>「更改…」</b>就能换成任意文件夹（比如桌面上自己建的「听力成品」），设置会记住；旁边的<b>「打开文件夹」</b>直接打开资源管理器。</p>
<h3>数据保存</h3>
<p>编辑内容会自动存在本机（应用窗口用自己的存储空间，和系统浏览器里的那份互不影响）；「保存」把试卷存进本机项目库 <code>data/projects</code>，主页可以随时打开；要拷给别人就「导出副本 .json」。</p>
<h3>让 AI 帮你写稿</h3>
<p>「快速导入文稿」顶上有<b>「复制 AI 提示词」</b>：复制后发给豆包 / DeepSeek / Kimi / 通义千问 / 智谱清言 / 文心一言任意一个，让 AI 按本软件的格式产出整套文稿，再把结果粘回左侧「解析预览」即可。提示词里已经写明了所有段落标签与硬性要求，AI 不会跑格式。</p>
<p class="made-by">made by haaa4</p>
`;

/* ---------------- AI 提示词 / 关于 ---------------- */

const AI_PROMPT = `你是资深英语听力命题老师。请按下面的格式输出一套【完整、可直接导入】的英语听力试卷文稿。
只输出文稿纯文本，不要用 \`\`\` 代码块包裹，不要任何解释和前后缀。

【一、整体结构】
1. 用 "# 键: 值" 写元信息（可选），例如：# 标题: 2026 中考英语听力模拟
2. 用 [Section N 大题名] 划分大题，例如：[Section 1 短对话]、[Section 2 长对话]、[Section 3 短文]
3. 每个大题先写一段中文指令 [指令]，说明这一大题怎么听、听几遍、留多少答题时间
4. 再写材料段落：[对话] 或 [短文]
5. 最后写 [题目] 与 [选项]，每题之后加 [等待 10] 给考生作答

【二、段落标签】
[指令] 中文说明文字（用中文音色朗读，所以必须是中文）
[对话] 英文对话，每行一句，写成 "A: 内容" 或 "B: 内容"
[短文] 英文短文，可以多行
[题目] 英文题干，例如：[题目] Where does the man want to go?
[选项] 每行一个选项，例如：A. The bank.
[等待 10] 静音 10 秒（数字可带小数，如 [等待 7.5]）
[重复 2] 让紧挨着的材料读两遍（写在材料段之后）
[提示音] 插入一声提示音（可选）
[音色 en-GB-RyanNeural] 给本段指定音色（可选）

【三、内容要求】
- 中文指令用中文；对话、短文、题目、选项一律用英文
- 对话自然口语化，2～6 轮；短文 80～150 词
- 每段材料配 1 个题目、3 个选项（A/B/C），难度按"高中/中考"水平
- 每段材料都要读两遍：在材料段后面写 [重复 2]
- 每道题后面写 [等待 10]
- 不要写答案，不要写解析

【四、格式示例（严格照抄这个结构）】
[Section 1 短对话]
[指令]
听下面一段对话，回答第 1 题。听完后你有 10 秒钟的时间作答。对话读两遍。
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
[等待 10]`;

const LINKS = [
  { label: 'GitHub 仓库', url: 'https://github.com/haaa4/listencraft' },
  { label: '项目主页', url: 'https://github.com/haaa4/listencraft#readme' },
  { label: '反馈与建议', url: 'https://github.com/haaa4/listencraft/issues' },
  { label: '更新日志', url: 'https://github.com/haaa4/listencraft/blob/main/CHANGELOG.md' }
];

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) { return false; }
  }
}

function bindAiPrompt() {
  const copy = async () => {
    const ok = await copyText(AI_PROMPT);
    toast(ok ? '提示词已复制，去粘给 AI 吧' : '复制失败，可以点「看看提示词」手动复制', ok ? 'ok' : 'err');
  };
  $('#btnCopyPrompt')?.addEventListener('click', copy);
  $('#btnCopyPrompt2')?.addEventListener('click', copy);
  $('#btnShowPrompt')?.addEventListener('click', () => {
    $('#promptPre').textContent = AI_PROMPT;
    $('#promptModal').classList.remove('hidden');
  });
}

function openAbout() {
  const modal = $('#aboutModal');
  modal.classList.remove('hidden');
  const box = $('#aboutLinks');
  box.innerHTML = LINKS.map(l => l.url
    ? `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">${escapeHtml(l.label)}</a>`
    : `<span class="soon" title="待补充">${escapeHtml(l.label)} · 待补充</span>`).join('');
  loadAboutInfo();
}

let _aboutInfo = null;
async function loadAboutInfo() {
  try {
    const h = await api('/api/health');
    _aboutInfo = h;
    $('#aboutVersion').textContent = h.version || '1.0.0';
    $('#aboutBuild').textContent = h.bundled ? '独立窗口版' : '源码运行';
    $('#aboutData').textContent = h.dataRoot || '—';
    $('#aboutLog').textContent = h.logFile || (h.dataRoot ? h.dataRoot + '\\logs\\app.log' : '—');
    $('#aboutProjects').textContent = h.dataRoot ? h.dataRoot + '\\projects' : '—';
    $('#aboutExports').textContent = h.exportDir || '—';
  } catch (e) {
    $('#aboutData').textContent = '读取失败：' + e.message;
  }
}

async function openPath(kind) {
  try {
    const r = await api('/api/open-dir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind })
    });
    toast('已打开：' + r.path, 'ok');
  } catch (e) { toast('打开失败：' + e.message, 'err'); }
}

function bindAbout() {
  $('#btnOpenData')?.addEventListener('click', () => openPath('data'));
  $('#btnOpenLog')?.addEventListener('click', () => openPath('logs'));
  $('#btnOpenProjects')?.addEventListener('click', () => openPath('projects'));
  $('#btnOpenExports2')?.addEventListener('click', () => openPath('exports'));
  $('#btnCopyDiag')?.addEventListener('click', async () => {
    const h = _aboutInfo || {};
    const text = [
      '听匠 ListenCraft ' + (h.version || ''),
      '模式：' + (h.bundled ? '独立窗口版' : '源码运行'),
      '端口：' + (h.port || ''),
      '数据目录：' + (h.dataRoot || ''),
      '日志：' + (h.logFile || ''),
      '浏览器内核：' + navigator.userAgent
    ].join('\n');
    const ok = await copyText(text);
    toast(ok ? '诊断信息已复制' : '复制失败', ok ? 'ok' : 'err');
  });
}

/* ---------------- go ---------------- */
$('#helpBody').innerHTML = HELP_HTML;
init().catch(e => { console.error(e); toast('初始化失败：' + e.message, 'err'); });
