import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const plan = JSON.parse(readFileSync(new URL('./icon-repl.json', import.meta.url), 'utf8'));
let bad = 0;
for (const [file, pairs] of Object.entries(plan)) {
  const path = new URL('wwwroot/js/' + file, root);
  let text = readFileSync(path, 'utf8');
  for (const [from, to] of pairs) {
    if (!text.includes(from)) { console.log('MISS in ' + file + ': ' + from.slice(0, 70)); bad++; continue; }
    text = text.split(from).join(to);
  }
  writeFileSync(path, text, 'utf8');
}
console.log(bad ? bad + ' misses' : 'all replaced');
