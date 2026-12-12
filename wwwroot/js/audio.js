/* 语音合成、混音、播放 —— 依赖 Web Audio */

import { buildPlan } from './core.js';

const SR = 24000;
const CONCURRENCY = 4;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();     // utterance key -> AudioBuffer
    this.trims = new WeakMap();   // AudioBuffer -> { from, to }（裁掉首尾静音后的范围）
    this.clips = new Map();       // assetId -> AudioBuffer（自定义音频）
    this.mix = null;              // 最近一次渲染结果
    this.musicBuffer = null;
    this.musicName = '';
    this.player = null;
    this.abort = null;
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = new AudioContext({ sampleRate: SR });
    } catch (e) {
      this.ctx = new AudioContext();
    }
    this.player = new Player(this.ctx);
    return this.ctx;
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : SR; }

  async resume() {
    this.ensureContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  /** 合成一条语句（带重试），返回 AudioBuffer */
  async synthesize(u, signal) {
    const key = u.key;
    const cached = this.buffers.get(key);
    if (cached) return cached;

    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      try {
        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: u.text, voice: u.voice, rate: u.rate, pitch: u.pitch, volume: u.volume }),
          signal
        });
        if (!resp.ok) {
          let msg = 'HTTP ' + resp.status;
          try { const j = await resp.json(); if (j && j.error) msg = j.error; } catch { }
          throw new Error(msg);
        }
        const buf = await resp.arrayBuffer();
        if (!buf.byteLength) throw new Error('返回空音频');
        const audio = await this.ctx.decodeAudioData(buf);
        this.buffers.set(key, audio);
        return audio;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        lastErr = e;
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw new Error(lastErr ? lastErr.message : '合成失败');
  }

  async synthesizePlan(plan, onProgress, signal) {
    this.ensureContext();
    const all = [...plan.utterances.values()];
    const total = all.length;
    let done = 0, failed = 0;
    const errors = [];
    if (!total) return { total: 0, failed: 0, errors };

    let cursor = 0;
    const worker = async () => {
      while (true) {
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        const i = cursor++;
        if (i >= all.length) return;
        const u = all[i];
        try {
          await this.synthesize(u, signal);
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          failed++;
          errors.push({ text: u.text.slice(0, 40), error: e.message });
        }
        done++;
        onProgress?.({ done, total, text: u.text, failed });
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
    return { total, failed, errors };
  }

  /** 载入一段自定义音频（带缓存），返回 AudioBuffer */
  async loadClip(id) {
    if (!id) throw new Error('未指定音频');
    const hit = this.clips.get(id);
    if (hit) return hit;
    this.ensureContext();
    const resp = await fetch('/api/audio/' + encodeURIComponent(id));
    if (!resp.ok) throw new Error('音频不存在或无法读取（HTTP ' + resp.status + '）');
    const raw = await resp.arrayBuffer();
    const buf = await this.ctx.decodeAudioData(raw);
    this.clips.set(id, buf);
    return buf;
  }

  /** 解码本地选中的文件（上传前先取得时长/试听用） */
  async decodeFile(file) {
    this.ensureContext();
    const raw = await file.arrayBuffer();
    return await this.ctx.decodeAudioData(raw);
  }

  /** 计划里需要用到的自定义音频 id 列表 */
  needAssetIds(plan, settings) {
    const ids = new Set();
    for (const s of plan.sections) {
      for (const p of s.pieces) {
        if (p.kind === 'clip' && p.assetId) ids.add(p.assetId);
        if (p.kind === 'beep' && p.assetId) ids.add(p.assetId);
      }
    }
    if (settings?.beepMode === 'file' && settings.beepAssetId) ids.add(settings.beepAssetId);
    return [...ids];
  }

  /** 预先载入所有自定义音频（render 前必须调用） */
  async loadAssets(ids, onProgress) {
    const missing = [];
    let done = 0;
    for (const id of ids) {
      try {
        await this.loadClip(id);
      } catch (e) {
        missing.push({ id, error: e.message });
      }
      done++;
      onProgress?.({ done, total: ids.length });
    }
    return missing;
  }

  /** 把计划渲染成一条完整音轨 */
  render(plan, settings) {
    this.ensureContext();
    const sr = this.ctx.sampleRate;
    const beep = settings.beepEnabled ? this.makeBeepSamples(settings, sr) : null;

    const len = (p) => {
      if (p.kind === 'gap') return p.sec;
      if (p.kind === 'beep') {
        if (p.assetId) {
          const b = this.clips.get(p.assetId);
          return b ? b.duration : (Number(p.sec) || 0.5);
        }
        return beep ? beep.duration : (Number(p.sec) || 0.35);
      }
      if (p.kind === 'clip') {
        const b = this.clips.get(p.assetId);
        return b ? b.duration : (Number(p.sec) || 0);
      }
      const b = this.buffers.get(p.key);
      if (!b) return 0;
      const r = settings.trimSpeech === false ? { from: 0, to: b.length } : this.trimRange(b);
      return (r.to - r.from) / sr;
    };

    let speech = 0;
    for (const s of plan.sections) for (const p of s.pieces) speech += len(p);

    const leadIn = Math.max(0, Number(settings.leadIn) || 0);
    const tailOut = Math.max(0, Number(settings.tailOut) || 0);
    const duration = leadIn + speech + tailOut;
    const totalSamples = Math.max(1, Math.ceil(duration * sr));

    const buffer = this.ctx.createBuffer(1, totalSamples, sr);
    const out = buffer.getChannelData(0);

    const markers = [];
    let cursor = Math.floor(leadIn * sr);

    for (const section of plan.sections) {
      markers.push({ time: cursor / sr, title: section.title });
      for (const p of section.pieces) {
        if (p.kind === 'gap') { cursor += Math.round(p.sec * sr); continue; }
        if (p.kind === 'beep') {
          if (p.assetId) {
            const b = this.clips.get(p.assetId);
            if (b) this.mixInto(out, cursor, b, 1, totalSamples);
            cursor += Math.round((b ? b.duration : (Number(p.sec) || 0.5)) * sr);
            continue;
          }
          if (beep) {
            const src = beep.samples;
            const n = Math.min(src.length, totalSamples - cursor);
            for (let i = 0; i < n; i++) out[cursor + i] += src[i];
          }
          cursor += Math.round((beep ? beep.duration : (Number(p.sec) || 0.35)) * sr);
          continue;
        }
        if (p.kind === 'clip') {
          const b = this.clips.get(p.assetId);
          if (b) {
            const gain = Math.pow(10, (Number(p.gain) || 0) / 20);
            this.mixInto(out, cursor, b, gain, totalSamples);
            cursor += b.length;
          } else {
            cursor += Math.round((Number(p.sec) || 0) * sr);
          }
          continue;
        }
        const b = this.buffers.get(p.key);
        if (!b) continue;
        const range = settings.trimSpeech === false ? { from: 0, to: b.length } : this.trimRange(b);
        const src = b.getChannelData(0);
        const len = range.to - range.from;
        const n = Math.min(len, totalSamples - cursor);
        for (let i = 0; i < n; i++) out[cursor + i] += src[range.from + i];
        cursor += len;
      }
    }

    // 背景音乐
    if (settings.musicEnabled && this.musicBuffer) {
      const mb = this.musicBuffer.getChannelData(0);
      const vol = Math.max(0, Math.min(1, Number(settings.musicVolume) || 0.08));
      const fi = Math.max(0, Number(settings.musicFadeIn) || 0) * sr;
      const fo = Math.max(0, Number(settings.musicFadeOut) || 0) * sr;
      const end = totalSamples;
      let mi = 0;
      for (let i = 0; i < end; i++) {
        let g = vol;
        if (fi > 0 && i < fi) g *= i / fi;
        const left = end - i;
        if (fo > 0 && left < fo) g *= left / fo;
        out[i] += mb[mi] * g;
        mi++;
        if (mi >= mb.length) mi = 0;
      }
    }

    // 峰值归一，防止削波
    let peak = 0;
    for (let i = 0; i < totalSamples; i++) { const v = Math.abs(out[i]); if (v > peak) peak = v; }
    if (peak > 0.98) { const g = 0.98 / peak; for (let i = 0; i < totalSamples; i++) out[i] *= g; }

    const mix = { buffer, samples: out, markers, duration: totalSamples / sr, sampleRate: sr };
    this.mix = mix;
    return mix;
  }

  /** 生成提示音样本：合成音（单响/双响）；自定义音频由 clip 通道处理 */
  makeBeepSamples(settings, sr) {
    if (settings.beepMode === 'file') return null;
    const d = Math.max(0.05, Number(settings.beepDuration) || 0.35);
    const one = makeBeep(sr, Number(settings.beepFreq) || 880, d, Number(settings.beepVolume) || 0.22);
    if (settings.beepPattern !== 'double') return { samples: one, duration: one.length / sr };
    const gap = Math.round(0.14 * sr);
    const arr = new Float32Array(one.length * 2 + gap);
    arr.set(one, 0);
    arr.set(one, one.length + gap);
    return { samples: arr, duration: arr.length / sr };
  }

  /** 句子首尾静音范围（TTS 每句前后自带零点几秒空白，混音时裁掉） */
  trimRange(buf) {
    let r = this.trims.get(buf);
    if (r) return r;
    const sr = buf.sampleRate;
    const ch = buf.getChannelData(0);
    const th = 0.004;
    let a = 0;
    let b = ch.length - 1;
    while (a < ch.length && Math.abs(ch[a]) < th) a++;
    while (b > a && Math.abs(ch[b]) < th) b--;
    if (a >= b) {
      r = { from: 0, to: buf.length };
    } else {
      const pad = Math.round(0.05 * sr);
      r = { from: Math.max(0, a - pad), to: Math.min(buf.length, b + 1 + pad) };
    }
    this.trims.set(buf, r);
    return r;
  }

  /** 把一个多声道 buffer 叠加到单声道输出里 */
  mixInto(out, offset, buf, gain, total) {
    const ch = buf.numberOfChannels;
    const n = Math.max(0, Math.min(buf.length, total - offset));
    for (let c = 0; c < ch; c++) {
      const src = buf.getChannelData(c);
      const g = gain / ch;
      for (let i = 0; i < n; i++) out[offset + i] += src[i] * g;
    }
    return n;
  }

  /** 试听提示音（播完 resolve） */
  async previewBeep(settings) {
    await this.resume();
    const sr = this.ctx.sampleRate;
    let buffer;
    if (settings.beepMode === 'file' && settings.beepAssetId) {
      const src = await this.loadClip(settings.beepAssetId);
      buffer = this.ctx.createBuffer(1, src.length, sr);
      this.mixInto(buffer.getChannelData(0), 0, src, 1, src.length);
    } else {
      const b = this.makeBeepSamples(settings, sr);
      if (!b) return;
      buffer = this.ctx.createBuffer(1, b.samples.length, sr);
      buffer.getChannelData(0).set(b.samples);
    }
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.ctx.destination);
    await new Promise((resolve) => { node.onended = resolve; node.start(); });
  }

  /** 只试听某一段（不改变整份音频） */
  async previewSegment(seg, settings, onProgress) {
    const mini = {
      settings,
      assets: [],
      sections: [{
        title: '试听',
        segments: [{ ...seg, repeat: Math.max(1, Number(seg.repeat) || 1), gapAfter: 0 }]
      }]
    };
    const plan = buildPlan(mini);
    if (plan.sections[0]?.pieces[0]?.kind === 'beep') plan.sections[0].pieces.shift();
    await this.synthesizePlan(plan, onProgress);
    await this.loadAssets(this.needAssetIds(plan, settings));
    const saved = this.mix;
    const mix = this.render(plan, { ...settings, musicEnabled: false });
    this.mix = saved;
    return mix;
  }

  async loadMusic(file) {
    this.ensureContext();
    const buf = await file.arrayBuffer();
    this.musicBuffer = await this.ctx.decodeAudioData(buf);
    this.musicName = file.name;
    return this.musicBuffer;
  }

  clearMusic() { this.musicBuffer = null; this.musicName = ''; }

  cancel() { if (this.abort) this.abort.abort(); }
}

function makeBeep(sr, freq, seconds, volume) {
  const n = Math.max(1, Math.round(seconds * sr));
  const arr = new Float32Array(n);
  const amp = Math.max(0.01, Math.min(0.9, volume)) * 0.8;
  const attack = Math.min(n, Math.round(0.012 * sr));
  const release = Math.min(n, Math.round(0.05 * sr));
  for (let i = 0; i < n; i++) {
    let g = 1;
    if (i < attack) g = i / attack;
    if (i > n - release) g = Math.min(g, (n - i) / release);
    arr[i] = Math.sin((2 * Math.PI * freq * i) / sr) * amp * g;
  }
  return arr;
}

export function computePeaks(samples, buckets = 1400) {
  const peaks = new Float32Array(buckets);
  if (!samples.length) return peaks;
  const step = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * step), end = Math.min(samples.length, Math.floor((b + 1) * step));
    let m = 0;
    for (let i = start; i < end; i++) { const v = Math.abs(samples[i]); if (v > m) m = v; }
    peaks[b] = m;
  }
  return peaks;
}

export class Player {
  constructor(ctx) {
    this.ctx = ctx;
    this.buffer = null;
    this.source = null;
    this.playing = false;
    this.offset = 0;
    this.startedAt = 0;
    this.onTick = null;
    this.onState = null;
    this.onEnded = null;
    this._raf = null;
  }

  load(mix) {
    this.stop();
    let b = mix.buffer;
    if (!b || b.sampleRate !== this.ctx.sampleRate) {
      b = this.ctx.createBuffer(1, mix.samples.length, mix.sampleRate);
      b.copyToChannel(mix.samples, 0);
    }
    this.buffer = b;
    this.offset = 0;
    this.onState?.(false);
    this.onTick?.(0);
  }

  get currentTime() {
    if (!this.buffer) return 0;
    if (!this.playing) return Math.min(this.offset, this.buffer.duration);
    return Math.min(this.buffer.duration, this.offset + (this.ctx.currentTime - this.startedAt));
  }

  get durationSec() { return this.buffer ? this.buffer.duration : 0; }

  play(from) {
    if (!this.buffer) return;
    if (this.playing) this.stopSource();
    if (typeof from === 'number') this.offset = Math.max(0, Math.min(from, this.buffer.duration - 0.05));
    if (this.offset >= this.buffer.duration - 0.02) this.offset = 0;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.ctx.destination);
    src.onended = () => {
      if (this.source !== src) return;
      this.playing = false;
      this.offset = this.buffer.duration;
      this.source = null;
      this.onState?.(false);
      this.onTick?.(this.currentTime);
      this.onEnded?.();
    };
    this.source = src;
    this.startedAt = this.ctx.currentTime;
    this.playing = true;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    src.start(0, this.offset);
    this.onState?.(true);
    this._tick();
  }

  _tick() {
    cancelAnimationFrame(this._raf);
    const step = () => {
      if (!this.playing) return;
      this.onTick?.(this.currentTime);
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.currentTime;
    this.stopSource();
    this.onState?.(false);
    this.onTick?.(this.currentTime);
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  stopSource() {
    if (this.source) {
      try { this.source.onended = null; this.source.stop(); } catch { }
      this.source = null;
    }
    this.playing = false;
  }

  stop() {
    this.stopSource();
    this.offset = 0;
    this.onState?.(false);
    this.onTick?.(0);
  }

  seek(t) {
    const was = this.playing;
    this.stopSource();
    this.offset = Math.max(0, Math.min(t, this.durationSec));
    this.onTick?.(this.offset);
    if (was) this.play(this.offset);
  }
}
