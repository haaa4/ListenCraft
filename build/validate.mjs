import fs from 'node:fs';
import { parseScript, parseOptions } from './core.mjs';

const files = [
  'D:/文档/英语听力/三年级上册听力_成品/讲稿/A卷_讲稿.txt',
  'D:/文档/英语听力/三年级上册听力_成品/讲稿/B卷_讲稿.txt',
  'D:/文档/英语听力/三年级上册听力_成品/讲稿/C卷_讲稿.txt'
];

for (const f of files) {
  const p = parseScript(fs.readFileSync(f, 'utf8'));
  console.log('\n===', f.split('/').pop());
  console.log('meta:', p.meta);
  console.log('sections:', p.sections.map(s => s.title).join(' | '));
  console.log('warnings:', p.warnings.length, p.warnings);
  let qTotal = 0, optTotal = 0, waitTotal = 0;
  for (const s of p.sections) {
    const qs = s.segments.filter(x => x.type === 'question');
    const opts = s.segments.filter(x => x.type === 'options');
    const waits = s.segments.filter(x => x.type === 'wait');
    qTotal += qs.length; optTotal += opts.length; waitTotal += waits.length;
    console.log(`- ${s.title}: segs=${s.segments.length} q=${qs.length} opt=${opts.length} wait=${waits.length}`);
    for (const o of opts) {
      const arr = parseOptions(o.text);
      console.log('   options:', arr.map(x => x.letter + ':' + x.text).join(' / '));
    }
    for (const q of qs) console.log('   Q:', q.text);
    for (const m of s.segments.filter(x => x.repeat === 2)) {
      console.log('   repeat2:', m.type, m.text.slice(0, 40));
    }
  }
  console.log('TOTAL q=', qTotal, 'options=', optTotal, 'wait=', waitTotal);
}
