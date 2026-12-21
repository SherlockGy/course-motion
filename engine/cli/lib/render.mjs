// 逐帧渲染：画面按固定短分段渲染，支持断点续渲；全程不落序列帧，最后流式封装成成片
//
// 流程：
//   1. 工作目录（默认在成片旁边的 .render-<成片名>/）里有清单 manifest.json，记录工程指纹和已完成的分段
//   2. 多个无头浏览器排队领取分段：截图在内存里直接交给 ffmpeg，编成 MPEG-TS 分段（时间戳按整片位置排好，
//      按顺序首尾相接就是一条连续的流）。分段先写 .part，成功后才改名；中断后重跑同样的命令，只补没完成的分段
//   3. 全部完成后，把分段按顺序灌进 ffmpeg，和音轨一起封装成 mp4（只换封装，不重新编码）。
//      磁盘够就封装成功后再删分段；不够就边封装边删，峰值约等于一份成片
//   4. 渲染中工作盘剩余空间低于阈值就暂停，腾出空间后自动继续
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { launch, openProject, seek } from './browser.mjs';
import { SKILL_ROOT, ENGINE_ROOT } from './server.mjs';

const MB = 1024 * 1024;
const SEG_RE = /^seg-\d{5}\.ts$/;
const PART_RE = /^seg-\d{5}\.ts\.part$/;
const segName = (i) => `seg-${String(i).padStart(5, '0')}.ts`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMB = (b) => `${(b / MB).toFixed(0)} MB`;
// 分段时间戳的统一起点偏移（秒），见 renderSegment 里的说明
const TS_BASE = 1;

export function run(cmd, args, { quiet = true } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.stdout.on('data', (d) => { if (!quiet) process.stdout.write(d); });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} 退出码 ${code}\n${err.slice(-2000)}`))));
  });
}

// 目录所在磁盘的可用空间（字节）
export function freeBytes(dir) {
  const s = fs.statfsSync(dir);
  return s.bavail * s.bsize;
}

/**
 * 工程指纹：工程目录里影响画面的文件（不含 out/、隐藏文件和音频）、引擎运行时、道具，加上渲染参数。
 * 指纹没变才允许接着用上次的分段；音频不影响画面，改配音不会让画面重渲
 */
export function projectFingerprint(projectDir, params) {
  const h = crypto.createHash('sha1');
  const AUDIO = /\.(wav|mp3|m4a|aac|flac|ogg)$/i;
  const walk = (label, root, rel = '') => {
    const dir = path.join(root, rel);
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      // out/ 是渲染产物；审片意见.md 是用户在审片页交的，不影响画面，渲染中途交了意见也能接着渲
      if (!rel && root === projectDir && (name === 'out' || name === '审片意见.md')) continue;
      const r = path.join(rel, name);
      const st = fs.statSync(path.join(root, r));
      if (st.isDirectory()) walk(label, root, r);
      else if (!AUDIO.test(name)) {
        h.update(`${label}:${r}\0`);
        h.update(fs.readFileSync(path.join(root, r)));
      }
    }
  };
  walk('project', projectDir);
  for (const [label, d] of [['runtime', path.join(ENGINE_ROOT, 'runtime')], ['props', path.join(SKILL_ROOT, 'props')]]) {
    if (fs.existsSync(d)) walk(label, d);
  }
  try {
    h.update(JSON.parse(fs.readFileSync(path.join(ENGINE_ROOT, 'node_modules/gsap/package.json'), 'utf8')).version);
  } catch { /* 读不到 gsap 版本不影响指纹的其余部分 */ }
  h.update(JSON.stringify(params));
  return h.digest('hex').slice(0, 16);
}

const readJSON = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

// 清单先写临时文件再改名：中途断电也不会留下半截清单
function writeManifest(file, man) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(man, null, 2));
  fs.renameSync(tmp, file);
}

// 正式截图前先预热一帧：保证字体、图片都已画上，避免每个浏览器的第一帧缺字
async function warmUp(page, t) {
  await seek(page, t);
  await page.screenshot({ type: 'jpeg', quality: 50, optimizeForSpeed: true });
}

/** 渲染一个分段：逐帧截图交给 ffmpeg 编成 TS，成功后把 .part 改成正式文件名，返回文件大小 */
async function renderSegment(page, s, { fps, f0, quality, onFrame }) {
  const part = s.file + '.part';
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-',
    // 浏览器截图是全范围、BT.601 的 JPEG：显式换成标准范围、BT.709，并写进码流标记。
    // 不换的话成片被标成全范围（yuvj420p），不认这个标记的播放器会显示得发灰或过曝
    // 原色、传输特性要在滤镜里写到帧上（只给编码器参数时，这两项写不进码流）
    '-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(quality), '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    // 每段的时间戳从它在整片里的位置开始，接起来就是一条连续的时间线。
    // 统一再加 TS_BASE 秒：带 B 帧时每段开头的解码时间戳比显示时间戳早一两帧，
    // 第一段不加偏移会出现负数并被单独后移，交界处时间戳就会倒退一帧。封装成 mp4 时整体偏移会被归零
    '-muxdelay', '0', '-muxpreload', '0', '-output_ts_offset', String(TS_BASE + (s.from - f0) / fps),
    '-f', 'mpegts', part,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ff.stderr.on('data', (d) => (ffErr += d));
  ff.stdin.on('error', () => { /* ffmpeg 提前退出时写入会报错，真正的原因由下面的退出码给出 */ });
  const done = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg 编码失败：' + ffErr.slice(-1500)))));
  });

  try {
    for (let f = s.from; f < s.to; f++) {
      await seek(page, f / fps);
      const buf = await page.screenshot({ type: 'jpeg', quality: 95, optimizeForSpeed: true });
      if (!ff.stdin.write(buf)) await Promise.race([new Promise((r) => ff.stdin.once('drain', r)), done]);
      onFrame();
    }
    ff.stdin.end();
    await done;
  } catch (e) {
    ff.kill('SIGKILL');
    try { fs.unlinkSync(part); } catch { /* 可能还没创建 */ }
    throw e;
  }
  fs.renameSync(part, s.file);
  return fs.statSync(s.file).size;
}

// 把一个文件的内容灌进 ffmpeg 的输入管道（不关闭管道），读完即返回
function pipeInto(file, stdin, done) {
  return new Promise((res, rej) => {
    const rs = fs.createReadStream(file);
    rs.on('error', rej);
    rs.on('end', res);
    done.catch(rej);
    rs.pipe(stdin, { end: false });
  });
}

/** 把全部分段按顺序封装成 mp4，可带音轨 */
async function assemble({ segs, out, audio, work, man, manFile, minFree, logPrefix }) {
  const outDir = path.dirname(out);
  fs.mkdirSync(outDir, { recursive: true });
  const segBytes = segs.reduce((a, s) => a + fs.statSync(s.file).size, 0);
  const audioBytes = audio ? fs.statSync(audio).size : 0;
  const free = freeBytes(outDir);

  // 成片所在磁盘能再放一整份成片：分段保留到封装成功再删（封装失败不用重渲）；放不下就边封装边删
  const streamDelete = free < segBytes + audioBytes + minFree;
  if (streamDelete) {
    console.log(`${logPrefix} 成片所在磁盘剩余 ${fmtMB(free)}，不够再放一份约 ${fmtMB(segBytes)} 的成片，改为边封装边删除分段（万一封装失败，已删的分段需要重渲）`);
  }

  const part = out + '.part';
  const args = ['-y', '-v', 'error', '-f', 'mpegts', '-i', 'pipe:0'];
  if (audio) args.push('-i', audio);
  args.push('-map', '0:v');
  if (audio) args.push('-map', '1:a', '-shortest');
  args.push('-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', part);
  const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ff.stderr.on('data', (d) => (ffErr += d));
  ff.stdin.on('error', () => { /* 原因由退出码给出 */ });
  const done = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`${logPrefix} 封装失败：${ffErr.slice(-1500)}`))));
  });

  try {
    for (const s of segs) {
      await pipeInto(s.file, ff.stdin, done);
      if (streamDelete) {
        // 先改清单再删文件：中断后续渲时，这一段会被当作未完成重新渲染
        man.done = man.done.filter((i) => i !== s.i);
        writeManifest(manFile, man);
        fs.unlinkSync(s.file);
      }
    }
    ff.stdin.end();
    await done;
  } catch (e) {
    ff.kill('SIGKILL');
    try { fs.unlinkSync(part); } catch { /* 可能还没创建 */ }
    throw e;
  }
  fs.renameSync(part, out);

  // 封装成功：删掉本次的分段和清单；工作目录空了就移除（只删本工具命名的文件）
  for (const s of segs) if (fs.existsSync(s.file)) fs.unlinkSync(s.file);
  fs.unlinkSync(manFile);
  try { fs.rmdirSync(work); } catch { /* 目录里还有别的文件（例如音轨），由调用方清理 */ }
}

/**
 * 渲染整片或一段，并封装成 mp4。
 * opts: {
 *   fps, from, to（秒）, workers, quality（crf）,
 *   out：成片路径；audio：已编码好的音轨文件（可空）；
 *   workDir：工作目录（放分段和清单）；fingerprint：工程指纹（见 projectFingerprint）；fresh：丢弃旧分段从头渲；
 *   minFreeMB：工作盘至少保留的空间，低于它就暂停（默认 150）；segmentSeconds：每段时长（默认按总长自动定，2–4 秒）
 * }
 */
export async function renderVideo(baseUrl, info, opts) {
  const logPrefix = `[renderVideo 分段渲染][${path.basename(opts.out)}]`;
  const fps = opts.fps || 60;
  const quality = opts.quality ?? 16;
  const f0 = Math.round((opts.from ?? 0) * fps);
  const f1 = Math.round(Math.min(opts.to ?? info.duration, info.duration) * fps);
  const total = f1 - f0;
  // 每段时长：默认按总长切成约 30 段，限制在 2–4 秒之间。短片段数够多，并行进程不会在最后几段空等；
  // 每段开头是关键帧，段太短会让体积变大，所以不短于 2 秒。
  // 段长只由总帧数决定、和进程数无关，换 --workers 续渲也能接上
  const segFrames = opts.segmentSeconds
    ? Math.max(1, Math.round(opts.segmentSeconds * fps))
    : Math.min(4 * fps, Math.max(2 * fps, Math.ceil(total / 30)));
  const minFree = (opts.minFreeMB ?? 150) * MB;
  const work = opts.workDir;
  fs.mkdirSync(work, { recursive: true });

  const segs = [];
  for (let a = f0, i = 0; a < f1; a += segFrames, i++) {
    segs.push({ i, from: a, to: Math.min(f1, a + segFrames), file: path.join(work, segName(i)) });
  }

  // ---------- 清单：判断能不能续渲 ----------
  const manFile = path.join(work, 'manifest.json');
  let man = readJSON(manFile);
  const sameJob = !opts.fresh && man && man.fingerprint === opts.fingerprint && man.segCount === segs.length && man.segFrames === segFrames && man.f0 === f0 && man.f1 === f1;

  // 中断时留下的半截分段一律作废
  for (const f of fs.readdirSync(work)) if (PART_RE.test(f)) fs.unlinkSync(path.join(work, f));

  if (!sameJob) {
    if (man) console.log(`${logPrefix} ${opts.fresh ? '按 --fresh 要求' : '工程内容或渲染参数变了，'}旧分段作废，从头渲染`);
    for (const f of fs.readdirSync(work)) if (SEG_RE.test(f)) fs.unlinkSync(path.join(work, f));
    man = { version: 1, fingerprint: opts.fingerprint, segCount: segs.length, segFrames, fps, f0, f1, done: [], sizes: {} };
    writeManifest(manFile, man);
  } else {
    // 清单记着完成、但文件已经不在的分段（例如被边封装边删过），重新渲
    man.done = man.done.filter((i) => fs.existsSync(segs[i].file));
    if (man.done.length) console.log(`${logPrefix} 续渲：已有 ${man.done.length}/${segs.length} 段完成，只渲剩下的`);
  }
  const doneSet = new Set(man.done);
  const pending = segs.filter((s) => !doneSet.has(s.i));
  const nWorkers = Math.max(1, Math.min(opts.workers || Math.min(6, Math.floor(os.cpus().length / 3)), pending.length));

  // ---------- 磁盘守卫 ----------
  // 单段体积估计：已有分段取最大值；还没有时按每秒 3 MB 估（1080p60、crf16 的课程画面实测约每秒 0.1–0.4 MB，留足余量）
  const estSeg = () => {
    const v = Object.values(man.sizes);
    return v.length ? Math.max(...v) : (segFrames / fps) * 3 * MB;
  };
  let paused = false;
  let lastNotice = 0;
  async function waitForDisk() {
    for (;;) {
      const need = minFree + estSeg() * nWorkers;
      const free = freeBytes(work);
      if (free >= need) {
        if (paused) {
          paused = false;
          console.log(`\n${logPrefix} 磁盘空间恢复（剩余 ${fmtMB(free)}），继续渲染`);
        }
        return;
      }
      if (!paused || Date.now() - lastNotice > 60000) {
        console.log(`\n${logPrefix} 工作目录所在磁盘剩余 ${fmtMB(free)}，低于需要保留的 ${fmtMB(need)}，已暂停。腾出空间后会自动继续；也可以按 Ctrl+C 退出，之后用同样的命令续渲，已完成的分段会保留`);
        lastNotice = Date.now();
      }
      paused = true;
      await sleep(3000);
    }
  }

  // 前几段完成后按实际大小估算一次总量，空间明显不够时提前说明
  let estimated = false;
  function maybeEstimate() {
    const v = Object.values(man.sizes);
    if (estimated || v.length < Math.min(3, segs.length)) return;
    estimated = true;
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    const remain = avg * (segs.length - man.done.length);
    const free = freeBytes(work);
    if (free - remain < minFree) {
      console.log(`\n${logPrefix} 按已完成的分段估算，画面约 ${fmtMB(avg * segs.length)}；工作盘剩余 ${fmtMB(free)}，放不下剩余约 ${fmtMB(remain)} 的分段，渲染途中会暂停等待空间。可以现在腾空间，或按 Ctrl+C 后用 --work-dir 和 -o 指到空间更大的磁盘重新开始`);
    }
  }

  // ---------- 并行渲染：浏览器排队领取分段 ----------
  let doneFrames = man.done.reduce((a, i) => a + (segs[i].to - segs[i].from), 0);
  let framesThisRun = 0;
  const t0 = Date.now();
  const progress = () => {
    const sec = Math.max(0.001, (Date.now() - t0) / 1000);
    process.stdout.write(`\r渲染 ${doneFrames}/${total} 帧（${man.done.length}/${segs.length} 段），${(framesThisRun / sec).toFixed(1)} 帧/秒   `);
  };

  let next = 0;
  let failed = null;
  async function worker() {
    let browser = null;
    let page = null;
    try {
      while (!failed) {
        const s = pending[next++];
        if (!s) break;

        // 单段失败只重试这一段；浏览器可能已经坏了，关掉重开
        for (let attempt = 1; attempt <= 3; attempt++) {
          let n = 0;
          try {
            await waitForDisk();
            if (!page) {
              browser = await launch();
              ({ page } = await openProject(browser, baseUrl));
              await warmUp(page, s.from / fps);
            }
            const size = await renderSegment(page, s, {
              fps, f0, quality,
              onFrame: () => { n++; doneFrames++; framesThisRun++; if (framesThisRun % 30 === 0) progress(); },
            });
            man.done.push(s.i);
            man.sizes[s.i] = size;
            writeManifest(manFile, man);
            maybeEstimate();
            break;
          } catch (e) {
            doneFrames -= n;
            framesThisRun -= n;
            console.warn(`\n${logPrefix} 第 ${s.i + 1} 段（${(s.from / fps).toFixed(2)}–${(s.to / fps).toFixed(2)} 秒）第 ${attempt} 次渲染失败：${String(e.message || e).split('\n')[0]}`);
            try { if (browser) await browser.close(); } catch { /* 已经坏了 */ }
            browser = null;
            page = null;
            if (attempt === 3) failed = e;
          }
        }
      }
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
  if (pending.length) {
    await Promise.all(Array.from({ length: nWorkers }, worker));
    progress();
    process.stdout.write('\n');
  }
  if (failed) {
    throw new Error(`${logPrefix} 有分段连续 3 次渲染失败，已停止。已完成的分段保留在 ${work}，排除问题后重跑同样的命令会续渲。最后的错误：${failed.message}`);
  }

  // ---------- 封装 ----------
  await assemble({ segs, out: opts.out, audio: opts.audio, work, man, manFile, minFree, logPrefix });
  return { frames: total, seconds: (Date.now() - t0) / 1000, segments: segs.length, resumed: segs.length - pending.length };
}
