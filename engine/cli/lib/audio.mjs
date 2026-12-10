// 混音：音效按动画里的语义标记自动对位；铺底音乐整段铺、首尾淡入淡出、按标记让位；有配音文件时一并放入
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ENGINE_ROOT } from './server.mjs';

const SR = 48000;

// 混音参数：只在这里定义，cm sfx 从这里读出来打印
export const DEFAULT_BGM = 'bed-bright';
export const MIX = {
  bgmFadeIn: 1.5,    // 铺底音乐开头淡入（秒）
  bgmFadeOut: 2.5,   // 铺底音乐结尾淡出（秒）
  voiceDuckDb: 4,    // 有配音时铺底音乐整体再降多少 dB
  dipPre: 0.3,       // bgm-dip：标记前多久开始压低（秒）
  dipHold: 1.3,      // bgm-dip：压到最低后保持到标记后多久（秒）
  dipRecover: 0.6,   // bgm-dip：之后用多久恢复（秒）
  dipDepth: 0.75,    // bgm-dip：压低的比例（0.75 约等于降 12 dB）
};

// 用 ffmpeg 把任意音频解码成 48kHz 双声道 float32
function decode(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-']);
    const bufs = [];
    let err = '';
    p.stdout.on('data', (d) => bufs.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => {
      if (c !== 0) return reject(new Error(`解码失败 ${file}：${err}`));
      const b = Buffer.concat(bufs);
      resolve(new Float32Array(b.buffer, b.byteOffset, b.length / 4));
    });
  });
}

function writeWav16(file, data) {
  const n = data.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, buf);
}

const db = (x) => Math.pow(10, x / 20);

/**
 * info：运行时导出的 { duration, cues, beats }
 * opts：{ projectDir, bgm: 'bed-bright' | 文件路径 | null, bgmGainDb, sfxGainDb, voice: true }
 */
export async function mixAudio(info, opts) {
  const lib = JSON.parse(fs.readFileSync(path.join(ENGINE_ROOT, 'sfx/index.json'), 'utf8'));
  const len = Math.ceil(info.duration * SR) * 2;
  const sfxBus = new Float32Array(len);
  const cache = new Map();
  const counters = {};
  const report = { placed: 0, missing: new Set() };

  // 音效：同一类型轮换使用不同变体，避免机械重复
  for (const c of info.cues) {
    if (c.type.startsWith('bgm-')) continue;
    const def = lib.sfx[c.type];
    if (!def) { report.missing.add(c.type); continue; }
    const k = (counters[c.type] = (counters[c.type] ?? -1) + 1);
    const f = path.join(ENGINE_ROOT, 'sfx', def.files[k % def.files.length]);
    if (!cache.has(f)) cache.set(f, await decode(f));
    const src = cache.get(f);
    const g = db(def.gain_db + (opts.sfxGainDb ?? 0)) * (c.gain ?? 1) / db(-3);
    const off = Math.round(c.t * SR) * 2;
    for (let i = 0; i < src.length && off + i < len; i++) sfxBus[off + i] += src[i] * g;
    report.placed++;
  }

  // 配音：节拍表里写了 audio 字段时，按句子开始时间放入
  const voiceBus = new Float32Array(len);
  let hasVoice = false;
  for (const b of info.beats) {
    if (!b.audio || opts.voice === false) continue;
    const src = await decode(path.resolve(opts.projectDir, b.audio));
    const off = Math.round(b.start * SR) * 2;
    for (let i = 0; i < src.length && off + i < len; i++) voiceBus[off + i] += src[i];
    hasVoice = true;
  }

  // 铺底音乐：循环铺满，首尾淡入淡出；bgm-dip 标记处让位；有配音时整体再降几 dB（参数见 MIX）
  const bgmBus = new Float32Array(len);
  if (opts.bgm) {
    const def = lib.bgm[opts.bgm];
    const file = def ? path.join(ENGINE_ROOT, 'sfx', def.file) : path.resolve(opts.projectDir, opts.bgm);
    const src = await decode(file);
    const gDb = opts.bgmGainDb ?? (def ? def.gain_db : -22);
    const g = db(gDb - (hasVoice ? MIX.voiceDuckDb : 0)) / db(-6);
    const dips = info.cues.filter((c) => c.type === 'bgm-dip').map((c) => c.t);
    const frames = len / 2;
    for (let i = 0; i < frames; i++) {
      const t = i / SR;
      let e = Math.min(1, t / MIX.bgmFadeIn, (info.duration - t) / MIX.bgmFadeOut);
      for (const d of dips) {
        const x = t - d;
        const endX = MIX.dipHold + MIX.dipRecover;
        if (x > -MIX.dipPre && x < endX) e *= 1 - MIX.dipDepth * Math.min(1, (x + MIX.dipPre) / MIX.dipPre, (endX - x) / MIX.dipRecover);
      }
      const j = (i % (src.length / 2)) * 2;
      bgmBus[i * 2] = src[j] * g * Math.max(0, e);
      bgmBus[i * 2 + 1] = src[j + 1] * g * Math.max(0, e);
    }
  }

  // 合并并做简单限幅
  const mix = new Float32Array(len);
  let peak = 0;
  for (let i = 0; i < len; i++) {
    mix[i] = sfxBus[i] + bgmBus[i] + voiceBus[i];
    peak = Math.max(peak, Math.abs(mix[i]));
  }
  const lim = peak > 0.95 ? 0.95 / peak : 1;
  if (lim < 1) for (let i = 0; i < len; i++) mix[i] *= lim;

  writeWav16(opts.out, mix);
  return { placed: report.placed, missing: [...report.missing], peak: +(peak).toFixed(3), limited: lim < 1 };
}

export function mux(video, audio, out) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-y', '-v', 'error', '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(err))));
  });
}

// 读音频文件的时长（秒）；读不出来返回 null
export function probeDuration(file) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(null));
    p.on('close', (c) => resolve(c === 0 && Number.isFinite(parseFloat(out)) ? parseFloat(out) : null));
  });
}

/**
 * 节拍表里各句配音文件的情况。beats 来自运行时导出的 info.beats
 * 返回 [{ id, audio: 节拍表里写的路径, abs: 按工程目录解析后的绝对路径, exists, voice: 配音实际时长, beat: 节拍时长, durGiven }]
 */
export async function voiceReport(beats, projectDir) {
  const out = [];
  for (const b of beats) {
    if (!b.audio) continue;
    const abs = path.resolve(projectDir, b.audio);
    const exists = fs.existsSync(abs);
    const voice = exists ? await probeDuration(abs) : null;
    out.push({ id: b.id, audio: b.audio, abs, exists, voice, beat: b.end - b.start, durGiven: b.durGiven });
  }
  return out;
}

// 配音比节拍长多少秒以上算“对不上”：会和下一句叠在一起，画面也会比声音先走
export const VOICE_TOLERANCE = 0.1;
