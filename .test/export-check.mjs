// 校验导出文件的字节结构：WAV 头/长度一致、MP3 帧连续
import { writeFileSync, readFileSync } from 'node:fs';
import { wavStream, mp3Stream } from '../wwwroot/js/export.js';

const sr = 24000, secs = 3;
const samples = new Float32Array(Math.round(sr * secs));
for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(2 * Math.PI * 440 * i / sr) * 0.4;
const mix = { sampleRate: sr, samples };

async function collect(gen) {
  const chunks = [];
  for await (const c of gen) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

let pass = 0, fail = 0;
const check = (name, ok, info = '') => {
  if (ok) { pass++; console.log('PASS ' + name + (info ? '  ' + JSON.stringify(info) : '')); }
  else { fail++; console.log('FAIL ' + name + (info ? '  ' + JSON.stringify(info) : '')); }
};

// ---------- WAV ----------
const wav = await collect(wavStream(mix, { sampleRate: 44100, channels: 2 }));
writeFileSync('D:/文档/英语听力/.test/out-test.wav', wav);
const riff = wav.toString('ascii', 0, 4);
const wave = wav.toString('ascii', 8, 12);
const riffSize = wav.readUInt32LE(4);
const channels = wav.readUInt16LE(22);
const srate = wav.readUInt32LE(24);
const byteRate = wav.readUInt32LE(28);
const blockAlign = wav.readUInt16LE(32);
const bits = wav.readUInt16LE(34);
const dataTag = wav.toString('ascii', 36, 40);
const dataSize = wav.readUInt32LE(40);
const actualData = wav.length - 44;

check('WAV RIFF/WAVE 标识', riff === 'RIFF' && wave === 'WAVE', { riff, wave });
check('fmt 段正确', dataTag === 'data' && channels === 2 && srate === 44100 && bits === 16, { channels, srate, bits, blockAlign });
check('byteRate 一致', byteRate === srate * channels * 2, byteRate);
check('RIFF 大小 = 文件长 - 8', riffSize === wav.length - 8, { riffSize, fileLen: wav.length });
check('data 大小 = 实际数据长', dataSize === actualData, { dataSize, actualData, diff: dataSize - actualData });
check('data 大小是 blockAlign 整数倍', dataSize % blockAlign === 0, { dataSize, blockAlign });

// ---------- MP3 ----------
{
  const { readFileSync: rf } = await import('node:fs');
  const vm = await import('node:vm');
  vm.runInThisContext(rf('D:/文档/英语听力/wwwroot/vendor/lame.min.js', 'utf8'));
}
const mp3 = await collect(mp3Stream(mix, {}));

writeFileSync('D:/文档/英语听力/.test/out-test.mp3', mp3);
let p = 0, frames = 0, bad = 0;
if (mp3[0] === 0x49 && mp3[1] === 0x44 && mp3[2] === 0x33) p = 10 + ((mp3[6] << 21) | (mp3[7] << 14) | (mp3[8] << 7) | mp3[9]);
const BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
while (p + 4 <= mp3.length) {
  if (mp3[p] !== 0xff || (mp3[p + 1] & 0xe0) !== 0xe0) { bad++; if (bad < 4) console.log('  bad sync at', p, mp3.slice(p, p + 4)); break; }
  const brIdx = (mp3[p + 2] >> 4) & 0x0f;
  const pad = (mp3[p + 2] >> 1) & 1;
  const len = Math.floor(144000 * BR[brIdx] / 44100) + pad;
  frames++; p += len;
}
check('MP3 帧同步连续', bad === 0 && frames > 0, { frames, bad, end: p, len: mp3.length, kbps: BR[(mp3[2] >> 4) & 0x0f] });
check('MP3 末尾对齐（无截断残片）', Math.abs(mp3.length - p) < 8, { tail: mp3.length - p });

console.log(`\n==== ${pass}/${pass + fail} ====`);
process.exit(fail ? 1 : 0);
