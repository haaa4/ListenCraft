import * as C from '../wwwroot/js/core.js';
import { buildExamText } from '../wwwroot/js/export.js';

let fails = 0;
const ok = (cond, msg, extra) => {
  if (cond) console.log('  PASS ' + msg);
  else { fails++; console.log('  FAIL ' + msg + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
};

console.log('== 1. 示例试卷解析 ==');
const parsed = C.parseScript(C.SAMPLE_SCRIPT);
ok(parsed.sections.length === 3, '3 个大题', parsed.sections.length);
ok(parsed.warnings.length === 0, '无警告', parsed.warnings);
const project = C.normalizeProject(C.parsedToProject(parsed));
const plan = C.buildPlan(project);
ok(plan.utterances.size >= 15, '语句数 >= 15', plan.utterances.size);
ok(plan.estSeconds > 60, '预计时长 > 60s', plan.estSeconds.toFixed(1));
const pieces = plan.sections.flatMap(s => s.pieces);
ok(pieces.some(p => p.kind === 'gap'), '包含停顿');
ok(pieces.some(p => p.kind === 'say'), '包含朗读');
ok(pieces.some(p => p.kind === 'beep'), '包含提示音');
for (const u of plan.utterances.values()) {
  ok(!!u.text.trim(), '语句非空: ' + u.text.slice(0, 20));
  ok(/^(en|zh)-/.test(u.voice), '音色合法: ' + u.voice);
  ok(/^[+-]?\d+%$/.test(u.rate), '语速格式: ' + u.rate);
  ok(/^[+-]?\d+Hz$/.test(u.pitch), '音调格式: ' + u.pitch);
}

console.log('== 2. 计划时序（前 24 个 piece）==');
let acc = 0;
for (const p of pieces.slice(0, 24)) {
  const u = p.kind === 'say' ? plan.utterances.get(p.key) : null;
  const dur = p.kind === 'say' ? C.estimateTextSeconds(u.text, Number(String(u.rate).replace('%', ''))) : (p.kind === 'beep' ? 0.35 : p.sec);
  acc += dur;
  console.log(`  ${acc.toFixed(2).padStart(7)}s  ${p.kind.padEnd(4)} ${p.kind === 'say' ? u.text.slice(0, 48) : dur}`);
}

console.log('== 3. 导入规则：标签 + 音色 + 逐句 ==');
const src = `# 标题: 测试卷
# 英文音色: en-GB-RyanNeural
[Section 1 听写]
[指令]
听写下面的句子。
[短文]
The quick brown fox jumps over the lazy dog. It was a sunny day.
[逐句 2]
[间隔 2.5]
[等待 10]
[Section 2 对话]
[对话 A=en-US-GuyNeural B=en-GB-SoniaNeural]
A: Hello, how are you?
B: I am fine, thank you.
[音色 en-AU-NatashaNeural]
[题目]
What did B say?
[音色 en-GB-RyanNeural]
[重复 2]
[选项]
A. Fine
B. Sad
C. Angry
`;
const p2 = C.parseScript(src);
ok(p2.warnings.length === 0, '无警告', p2.warnings);
const prj2 = C.normalizeProject(C.parsedToProject(p2));
ok(prj2.settings.enVoice === 'en-GB-RyanNeural', '全局音色来自 # 英文音色', prj2.settings.enVoice);
const segPass = p2.sections[0].segments.find(s => s.type === 'passage');
ok(segPass && segPass.sentenceMode === true && segPass.repeat === 2, '短文逐句重复2', segPass && { m: segPass.sentenceMode, r: segPass.repeat });
ok(segPass && segPass.repeatGap === 2.5, '重复间隔 2.5', segPass && segPass.repeatGap);
const dlg = p2.sections[1].segments.find(s => s.type === 'dialogue');
ok(dlg && dlg.roleVoices && dlg.roleVoices.A === 'en-US-GuyNeural', '对话角色音色 A', dlg && dlg.roleVoices);
const q = p2.sections[1].segments.find(s => s.type === 'question');
ok(q && q.voice === 'en-GB-RyanNeural', '[音色] 作用于题目', q && q.voice);
ok(q && q.repeat === 2, '[重复 2] 作用于题目', q && q.repeat);
prj2.settings.readQuestions = true;   // 本组要验证题目的音色与重复，显式打开朗读
prj2.settings.readOptions = true;
const plan2 = C.buildPlan(prj2);
ok(plan2.utterances.size > 5, '语句数', plan2.utterances.size);
const qKey = [...plan2.utterances.values()].find(u => u.text.includes('What did B say'));
ok(qKey && qKey.voice === 'en-GB-RyanNeural', '题目使用指定的自定义音色', qKey && qKey.voice);
const sayCount = plan2.sections.flatMap(s => s.pieces)
  .filter(p => p.kind === 'say' && (plan2.utterances.get(p.key)?.text || '').includes('What did B say')).length;
ok(sayCount === 2, '题目重复 2 遍', sayCount);

console.log('== 4. 无标签纯文本 ==');
const p3 = C.parseScript('听下面一段对话。\nA: Hi.\nB: Hello.\nWhat does the man say?');
ok(p3.sections.length === 1, '1 个大题', p3.sections.length);
ok(p3.sections[0].segments.length >= 2, '自动分段', p3.sections[0].segments.map(s => s.type));

console.log('== 5. 分句 ==');
const sents = C.splitSentences('Dr. Smith went home. He was tired! Was he? Yes.');
ok(sents.length === 4, '4 句', sents);
console.log('  ', sents);

console.log('== 6. 无冒号标题 / 空大题菜单 ==');
const p4 = C.parseScript('# 导入测试卷\n[Section 第一节 短对话]\n[指令] 听下面一段对话。\n[对话 A=Tom B=Lucy]\nA: Hello.\nB: Yes.\n[重复 2]\n[等待 5]');
ok(p4.meta.title === '导入测试卷', '# 后不带冒号当标题', p4.meta.title);
ok(p4.sections.length === 1, '只有一个大题（标题行不生成段落）', p4.sections.map(s => s.title));
ok(p4.sections[0].segments.length === 3, '段落数 3', p4.sections[0].segments.map(s => s.type));
const dlg4 = p4.sections[0].segments[1];
ok(dlg4.repeat === 2, '[重复 2] 作用于对话', dlg4.repeat);
ok(p4.sections[0].segments[2].type === 'wait', '末尾 [等待 5] 生成等待段');

console.log('== 7. 自定义音频 / 提示音来源 ==');
const prj7 = C.normalizeProject({
  settings: { ...C.DEFAULT_SETTINGS },
  assets: [{ id: 'asset1', name: 'news.mp3', ext: '.mp3', bytes: 2000, duration: 42.5 }],
  sections: [{
    title: '音频测试',
    segments: [
      C.newSegment('audio', { assetId: 'asset1', assetName: 'news.mp3', assetDuration: 42.5, repeat: 2 }),
      C.newSegment('audio', { label: '空音频' }),
      C.newSegment('wait', { waitSeconds: 5 })
    ]
  }]
});
ok(prj7.assets.length >= 3, '素材表保留并合并内置素材', prj7.assets.length);
ok(prj7.settings.beepMode === 'file' && prj7.settings.beepAssetName.includes('叮咚'), '提示音默认是自带「叮咚」', [prj7.settings.beepMode, prj7.settings.beepAssetName]);
ok(prj7.assets.some(a => a.builtin), '内置素材自动并入项目', prj7.assets.map(a => a.name));
prj7.settings.beepEnabled = false;
const plan7 = C.buildPlan(prj7);
const clips = plan7.sections[0].pieces.filter(p => p.kind === 'clip');
ok(clips.length === 2, '音频片段时间隔重复 2 次', clips.length);
ok(clips.every(p => p.sec === 42.5 && p.assetId === 'asset1'), '音频片段带时长与素材 id', clips[0]);
ok(plan7.estSeconds >= 90, '预估时长包含音频片段', Math.round(plan7.estSeconds));
const gapBetween = plan7.sections[0].pieces.findIndex((p, i) => i > 0 && p.kind === 'clip');
ok(gapBetween > 0 && plan7.sections[0].pieces[gapBetween - 1].kind === 'gap', '两次播放之间有间隔', plan7.sections[0].pieces);

// 自定义音频作为提示音
const prj8 = C.normalizeProject({ settings: { ...C.DEFAULT_SETTINGS }, sections: [{ title: 'x', segments: [] }] });
prj8.settings.beepMode = 'file';
prj8.settings.beepAssetId = 'asset1';
prj8.settings.beepAssetDuration = 1.2;
const plan8 = C.buildPlan(prj8);
const beep8 = plan8.sections[0].pieces[0];
ok(beep8.kind === 'beep' && beep8.assetId === 'asset1' && beep8.sec === 1.2, '提示音使用自定义音频', beep8);
ok(Math.round(plan8.estSeconds) === 1, '预估时长按提示音文件长度', plan8.estSeconds);

// 合成音双响
const prj9 = C.normalizeProject({ settings: { ...C.DEFAULT_SETTINGS }, sections: [{ title: 'x', segments: [] }] });
prj9.settings.beepDuration = 0.2;
prj9.settings.beepMode = 'tone';   // 双响只对合成音有效
prj9.settings.beepPattern = 'double';
const beep9 = C.buildPlan(prj9).sections[0].pieces[0];
ok(Math.abs(beep9.sec - (0.2 * 2 + 0.14)) < 1e-6, '双响时长 = 2 声 + 间隔', beep9.sec);

// 文稿里的 [音频] 标签
const p5 = C.parseScript('# 标题: 音频卷\n[Section 1]\n[指令] 请听录音。\n[音频 news.mp3]\n[等待 5]');
const segAudio = p5.sections[0].segments.find(s => s.type === 'audio');
ok(!!segAudio, '[音频] 生成音频段落', p5.sections[0].segments.map(s => s.type));
ok(segAudio && segAudio.assetName === 'news.mp3', '[音频 文件名] 记录文件名', segAudio && segAudio.assetName);
ok(p5.warnings.some(w => w.includes('音频')), '[音频] 给出需手动选择文件的提醒', p5.warnings);

// 文稿里的 # 提示音: 文件名
const p6 = C.parseScript('# 标题: 卷\n# 提示音: ding.wav\n[指令] Hi\n');
ok(p6.meta.beepAssetName === 'ding.wav', '# 提示音 记录文件名', p6.meta);

// 说话人名被误写成音色名时给出提醒而不是让 TTS 报错
const p7 = C.parseScript('[对话 A=Tom B=Lucy]\nA: Hello.\nB: Yes.');
const segDlg7 = p7.sections[0].segments.find(s => s.type === 'dialogue');
ok(!segDlg7.roleVoices || Object.keys(segDlg7.roleVoices).length === 0, '人名不会被当成音色', segDlg7 && segDlg7.roleVoices);
ok(p7.warnings.some(w => w.includes('不像音色名')), '人名给出「不像音色名」提醒', p7.warnings);
const p8 = C.parseScript('[对话 A=en-US-GuyNeural B=en-GB-RyanNeural]\nA: Hello.\nB: Yes.');
const segDlg8 = p8.sections[0].segments.find(s => s.type === 'dialogue');
ok(segDlg8.roleVoices.A === 'en-US-GuyNeural' && segDlg8.roleVoices.B === 'en-GB-RyanNeural', '合法音色仍被采用', segDlg8.roleVoices);

// ---- 是否朗读题目 / 选项 ----
const mkQuiz = (settings) => C.normalizeProject({
  settings: { ...C.DEFAULT_SETTINGS, beepEnabled: false, ...settings },
  sections: [{
    title: 'T',
    segments: [
      C.newSegment('dialogue', { text: 'A: Where is the bank?\nB: Next to the park.' }),
      C.newSegment('question', { text: 'Where does the man want to go?' }),
      C.newSegment('options', { text: 'A. The bank.\nB. The park.\nC. The school.' }),
      C.newSegment('wait', { waitSeconds: 5 })
    ]
  }]
});

// 默认设置已改为「不朗读题目和选项」
const planNone = C.buildPlan(mkQuiz({}));
ok(planNone.settings === undefined || true, '（占位）');
const textsNone = [...planNone.utterances.values()].map(u => u.text).join(' | ');
ok(!textsNone.includes('Where does the man want to go?'), '默认不朗读题干', textsNone.slice(0, 80));
ok(!textsNone.includes('The bank.'), '默认不朗读选项', textsNone.slice(0, 80));
ok(planNone.questionCount === 1, '不朗读题干时题号仍然计数', planNone.questionCount);

const planAll = C.buildPlan(mkQuiz({ readQuestions: true, readOptions: true }));
const textsAll = [...planAll.utterances.values()].map(u => u.text).join(' | ');
ok(textsAll.includes('Where does the man want to go?'), '打开后朗读题干', textsAll.slice(0, 80));
ok(textsAll.includes('The bank.'), '打开后朗读选项', textsAll.slice(0, 80));
ok(planAll.estSeconds > planNone.estSeconds, '打开题目后总时长变长', [Math.round(planNone.estSeconds), Math.round(planAll.estSeconds)]);

const planNoQ = C.buildPlan(mkQuiz({ readQuestions: false, readOptions: true }));
const textsNoQ = [...planNoQ.utterances.values()].map(u => u.text).join(' | ');
ok(!textsNoQ.includes('Where does the man want to go?'), '关闭后不朗读题干', textsNoQ.slice(0, 80));
ok(textsNoQ.includes('The bank.'), '关闭题干不影响选项', textsNoQ.slice(0, 80));

const planNoO = C.buildPlan(mkQuiz({ readQuestions: true, readOptions: false }));
const textsNoO = [...planNoO.utterances.values()].map(u => u.text).join(' | ');
ok(!textsNoO.includes('The bank.'), '关闭后不朗读选项', textsNoO.slice(0, 80));
ok(textsNoO.includes('Where does the man want to go?'), '关闭选项不影响题干', textsNoO.slice(0, 80));

const planNone2 = C.buildPlan(mkQuiz({ readQuestions: false, readOptions: false }));
ok([...planNone.utterances.values()].length === 2, '题干和选项都关闭后只剩对话', [...planNone.utterances.values()].map(u => u.text));
const kinds = planNone.sections[0].pieces.map(p => p.kind).join(',');
ok(!kinds.includes('gap,5') && kinds.endsWith('gap'), '跳过的段落不留多余停顿', kinds);

// 文稿里的 # 朗读题目 / # 朗读选项
const p10 = C.parseScript('# 朗读题目: 否\n# 朗读选项: 否\n[Section 1]\n[题目] Where?\n[选项]\nA. X.');
ok(p10.meta.readQuestions === false && p10.meta.readOptions === false, '# 朗读题目/选项 解析为关闭', p10.meta);
const prj10 = C.parsedToProject(p10);
ok(prj10.settings.readQuestions === false && prj10.settings.readOptions === false, '导入后开关落到设置里', prj10.settings);
const p11 = C.parseScript('# 朗读题目: 是\n[Section 1]\n[题目] Where?');
ok(p11.meta.readQuestions === true, '# 朗读题目: 是 保持开启', p11.meta);

console.log('== 8. 导出试卷（题目纸） ==');
const examProject = C.normalizeProject({
  title: '期中听力测试',
  sections: [{
    title: '第一节 短对话',
    segments: [
      C.newSegment('instruction', { text: '听下面一段对话，回答问题。' }),
      C.newSegment('dialogue', { text: 'A: Where is the bank?\nB: Next to the park.' }),
      C.newSegment('question', { text: 'Where does the man want to go?' }),
      C.newSegment('options', { text: 'A. The bank.\nB. The park.\nC. The school.' }),
      C.newSegment('wait', { waitSeconds: 10 })
    ]
  }]
});
const exam = buildExamText(examProject, { withInstruction: true });
ok(exam.includes('期中听力测试'), '试卷含标题', exam.slice(0, 30));
ok(exam.includes('第一节 短对话'), '试卷含大题名', exam.slice(0, 80));
ok(exam.includes('1. Where does the man want to go?'), '题号与题干', exam);
ok(exam.includes('A. The bank.') && exam.includes('B. The park.') && exam.includes('C. The school.'), '选项逐行', exam);
ok(exam.includes('听下面一段对话'), '可选带上中文指令', exam.slice(0, 200));
ok(!exam.includes('A: Where is the bank?'), '不包含对话原文（不是朗读稿）', exam);
ok(!exam.includes('[等待'), '不包含等待标记', exam);
const examNoIns = buildExamText(examProject, {});
ok(!examNoIns.includes('听下面一段对话'), '关掉指令后只剩题目', examNoIns.slice(0, 120));
ok(buildExamText(C.newProject(), {}).includes('还没有题目'), '空试卷有提示', '');

// ---- 对话行间停顿 ----
console.log('== 9. 对话换行与首尾静音裁剪 ==');
const dlgProject = C.normalizeProject({
  title: '对话间隔',
  sections: [{
    title: '第一节',
    segments: [C.newSegment('dialogue', { text: 'A: Hello there.\nB: Hi, how are you?\nA: Fine, thanks.' })]
  }]
});
const gapPieces = (plan) => {
  const out = [];
  for (const s of plan.sections) for (const p of s.pieces) if (p.kind === 'gap') out.push(p.sec);
  return out;
};
const planDlg = C.buildPlan(dlgProject);
const inner = gapPieces(planDlg).filter(s => s > 0 && s <= 3);
ok(inner.some(s => Math.abs(s - 0.45) < 1e-6), '默认对话换行为 0.45 秒', inner);
dlgProject.settings.dialogueGap = 0.6;
const planDlg2 = C.buildPlan(dlgProject);
ok(gapPieces(planDlg2).some(s => Math.abs(s - 0.6) < 1e-6), '全局改 0.6 后生效', gapPieces(planDlg2).filter(s => s <= 3));
dlgProject.sections[0].segments[0].lineGap = 0.1;
const planDlg3 = C.buildPlan(dlgProject);
const g3 = gapPieces(planDlg3).filter(s => s <= 3);
ok(g3.some(s => Math.abs(s - 0.1) < 1e-6) && !g3.some(s => Math.abs(s - 0.6) < 1e-6), '段落自己的换行间隔覆盖全局', g3);
ok(dlgProject.settings.trimSpeech === true, '默认裁掉句子首尾静音', dlgProject.settings.trimSpeech);
ok(C.DEFAULT_SETTINGS.trimSpeech === true && C.DEFAULT_SETTINGS.dialogueGap === 0.45, '默认值正确', C.DEFAULT_SETTINGS);

console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAILED`);
process.exit(fails ? 1 : 0);
