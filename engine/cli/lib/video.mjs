// 读视频文件（外部做的成片，没有工程目录）：读基本信息、按时间抽帧、找画面长时间不动的段落，给 cm sheet 用
// 判静止和 cm check 同一口径（check.mjs 的 STILL_PIX、STATIC_DEAD、STATIC_NEAR），两边说的“静止”是一回事
import { spawn } from 'node:child_process';
import { STILL_PIX, STATIC_DEAD, STATIC_NEAR } from './check.mjs';

const logPrefix = '[video 读视频文件]';

// 一张帧条最多放这么多帧：再多，格子缩到看不清，读图工具也看不全
export const MAX_VIDEO_FRAMES = 60;
// 不给 --every 时，按片长挑一个整齐的间隔，让帧数不超过 DEFAULT_FRAMES
const DEFAULT_FRAMES = 30;
const NICE_STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 60];
// 找静止段时每隔多少秒取一帧，和 cm check 默认的 --step 一致
const STILL_STEP = 0.25;

// 跑一个命令，收集标准输出（Buffer）；失败时带上标准错误的末尾
function capture(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${logPrefix} 找不到 ${cmd}：先运行 cm doctor，按提示装好 ffmpeg`) : e));
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${logPrefix} ${cmd} 退出码 ${code}：${err.slice(-800)}`))));
  });
}

/** 读视频的时长、尺寸、帧率。不是视频（没有画面轨）时报错 */
export async function probeVideo(file) {
  let j;
  try {
    const buf = await capture('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,duration:format=duration', '-of', 'json', file]);
    j = JSON.parse(buf.toString('utf8'));
  } catch (e) {
    if (/找不到 ffprobe/.test(e.message)) throw e;
    throw new Error(`读不出这个视频：${file}（不是视频文件，或者文件坏了）`);
  }
  const st = (j.streams || [])[0];
  // 时长优先用画面轨自己的（有的文件声音比画面长，整个文件的时长会多出一截）；读不到再用整个文件的
  const vd = parseFloat(st?.duration);
  const duration = vd > 0 ? vd : parseFloat(j.format?.duration);
  if (!st || !(duration > 0)) throw new Error(`这个文件里没有画面：${file}（不是视频文件，或者文件坏了）`);
  const [n, d] = String(st.avg_frame_rate || '0/1').split('/').map(Number);
  return { duration, width: st.width, height: st.height, fps: d ? n / d : 0 };
}

/** 不给 --every 时的抽帧间隔（秒）：从整齐的间隔里挑最小的一个，帧数不超过 DEFAULT_FRAMES */
export function autoEvery(span) {
  return NICE_STEPS.find((s) => Math.floor(span / s) + 1 <= DEFAULT_FRAMES) ?? Math.ceil(span / DEFAULT_FRAMES);
}

/**
 * 抽帧时间点：从 from 起每隔 every 秒一帧，到 to 为止；最后一帧不到片尾时补上片尾那一帧
 * 时间点不超过最后一帧开始的时刻（片长减一帧多一点），免得落到最后一帧之后取不到画面
 */
export function videoTimes(meta, { from = 0, to = meta.duration, every }) {
  const last = Math.max(0, meta.duration - 1.2 / (meta.fps || 30));
  const end = Math.min(to, last);
  const ts = [];
  for (let k = 0; from + k * every <= end + 1e-6; k++) ts.push(+(from + k * every).toFixed(3));
  if (to >= meta.duration - 1e-6 && end - ts[ts.length - 1] > every / 2) ts.push(+end.toFixed(3));
  return ts;
}

/** 取一帧，返回 JPEG 的 base64。width 是输出宽度，高度按比例；先转成全色域，新版 ffmpeg 的 JPEG 编码器不收普通视频的有限色域 */
// 片尾那一帧的时刻因文件而异（时间戳不从 0 开始、最后一帧偏短）：取不到时往前退，最多退 1 秒
export async function grabFrame(file, t, { width = 960 } = {}) {
  for (const back of [0, 0.1, 0.25, 0.5, 1]) {
    if (t - back < 0 && back > 0) break;
    const at = Math.max(0, t - back);
    const buf = await capture('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2:out_range=pc,format=yuvj420p`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', '-']);
    if (buf.length) return buf.toString('base64');
  }
  throw new Error(`${logPrefix} ${t.toFixed(2)} 秒处取不到画面：${file}`);
}

/** 按时间点取一组帧，同时最多跑 4 个 ffmpeg；返回 [{ t, data }]，顺序和 times 一致 */
export async function grabFrames(file, times) {
  const shots = new Array(times.length);
  let next = 0;
  const worker = async () => {
    while (next < times.length) {
      const i = next++;
      shots[i] = { t: times[i], data: await grabFrame(file, times[i]) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, times.length) }, worker));
  return shots;
}

/**
 * 找画面长时间不动的段落，返回 { dead: [[开始, 结束]], near: [[开始, 结束]] }（秒）
 *   dead：完全不动满 STATIC_DEAD 秒（交付前体检会报死帧的那种）
 *   near：几乎不变超过 STATIC_NEAR 秒；和 dead 重叠的不再列
 * 做法和 cm check 一样：每 STILL_STEP 秒取一帧，只看字幕带以上，缩成小图和上一帧比
 * duration 是画面轨时长（probeVideo 读出的）：一直不动到片尾的那段，结束时刻记成片尾
 */
export async function findStill(file, { duration } = {}) {
  const P = STILL_PIX;
  const frameBytes = P.w * P.h * 3;
  const vf = `fps=${1 / STILL_STEP},crop=iw:trunc(ih*${P.clipH}/1080/2)*2:0:0,scale=${P.w}:${P.h}:flags=area,format=rgb24`;
  const raw = await capture('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', vf, '-f', 'rawvideo', '-']);
  const n = Math.floor(raw.length / frameBytes);
  const y0 = Math.round(P.h * P.band[0]);
  const y1 = Math.round(P.h * P.band[1]);

  // 逐帧和上一帧比：dead 看色差，near 看灰度差（第一帧没有上一帧，算“在动”）
  const marks = [];
  for (let f = 0; f < n; f++) {
    if (f === 0) { marks.push({ t: 0, dead: false, near: false }); continue; }
    const cur = f * frameBytes;
    const prev = cur - frameBytes;
    let moved = 0;
    let changed = 0;
    for (let i = 0; i < P.w * P.h; i++) {
      const a = cur + i * 3;
      const b = prev + i * 3;
      const dr = Math.abs(raw[a] - raw[b]);
      const dg = Math.abs(raw[a + 1] - raw[b + 1]);
      const db = Math.abs(raw[a + 2] - raw[b + 2]);
      const gray = Math.abs((raw[a] + raw[a + 1] + raw[a + 2]) - (raw[b] + raw[b + 1] + raw[b + 2])) / 3;
      if (gray > P.nearDelta) changed++;
      const y = Math.floor(i / P.w);
      if (y >= y0 && y < y1 && Math.max(dr, dg, db) > P.deadDelta) moved++;
    }
    marks.push({ t: +(f * STILL_STEP).toFixed(3), dead: moved / (P.w * (y1 - y0)) < P.deadArea, near: changed / (P.w * P.h) < P.nearArea });
  }

  // 连续标记成段；一直不动到片尾的那段也算（片尾停住同样会被体检报出来）
  const runs = (key) => {
    const out = [];
    let start = null;
    for (const m of marks) {
      if (m[key]) { if (start == null) start = m.t; } else if (start != null) { out.push([start, m.t]); start = null; }
    }
    if (start != null && marks.length) out.push([start, duration > start ? +duration.toFixed(3) : marks[marks.length - 1].t + STILL_STEP]);
    return out;
  };
  const dead = runs('dead').filter(([a, b]) => b - a >= STATIC_DEAD - 1e-6);
  const near = runs('near').filter(([a, b]) => b - a > STATIC_NEAR && !dead.some(([x, y]) => x < b && y > a));
  return { dead, near, step: STILL_STEP };
}
