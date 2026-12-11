// 回归测试：cm sheet 给视频文件（外部做的成片，没有工程目录）
//   抽帧时间点、默认间隔；静止段找得准（字幕带里的变化不算）；输出放在视频旁边、自动加序号；各种写错的情况说清楚
//   和 cm check 同一标准：同一个工程，机检报的静止段和渲出视频后 cm sheet 找到的对得上
// 测试用的视频和工程都临时生成在系统临时目录，跑完删掉，不往仓库里写
// 用法：node tests/video-sheet.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { autoEvery, videoTimes } from '../engine/cli/lib/video.mjs';
import { SKILL_ROOT, specimenDemo, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const CM = path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-video-sheet-'));

// 跑一条 cm 命令，返回退出码和全部输出
const cm = (...args) => {
  const r = spawnSync(process.execPath, [CM, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
};
// PNG 的宽高在文件头 IHDR 里
const pngSize = (f) => { const b = fs.readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
// 从输出里取静止段：[{ kind, a, b }]
const stillRows = (out) => [...out.matchAll(/\[(完全不动|几乎不变)\] ([\d.]+)s → ([\d.]+)s/g)].map((m) => ({ kind: m[1], a: +m[2], b: +m[3] }));
const near = (x, y, tol) => Math.abs(x - y) <= tol;

try {
  // 1. 时间点和默认间隔
  ok('默认间隔：14 秒的片子每 1 秒一帧', autoEvery(14) === 1);
  ok('默认间隔：40 秒的片子每 2 秒一帧（帧数不超过 30）', autoEvery(40) === 2);
  ok('默认间隔：3 分钟的片子每 10 秒一帧', autoEvery(180) === 10);
  const ts = videoTimes({ duration: 14, fps: 30 }, { every: 1 });
  ok('时间点：从 0 起每秒一帧，最后补上片尾那一帧（落在最后一帧开始之前）', ts.length === 15 && ts[0] === 0 && ts[13] === 13 && ts[14] > 13.9 && ts[14] < 14 - 1 / 30, JSON.stringify(ts.slice(-3)));
  ok('时间点：--from 3 --to 4 --every 0.5 取三帧，不补片尾', JSON.stringify(videoTimes({ duration: 14, fps: 30 }, { from: 3, to: 4, every: 0.5 })) === '[3,3.5,4]');

  // 2. 生成一段已知结构的视频（14 秒）：
  //    0–2 在动；2–5.5 完全不动（底部字幕带里的条每半秒变色，不该算动）；5.5–7 在动；
  //    7–13 几乎不变（只有一个小方块慢慢移动）；13–14 在动
  const clip = path.join(tmp, 'clip.mp4');
  const still = "color=c=0xf4f6fa:s=1920x1080:r=30:d=3.5,drawbox=x=500:y=300:w=900:h=400:c=0x334155:t=fill,"
    + "drawbox=x=400:y=960:w=1100:h=70:c=0x111111:t=fill:enable='lt(mod(t,1),0.5)',drawbox=x=400:y=960:w=1100:h=70:c=0xdd3333:t=fill:enable='gte(mod(t,1),0.5)'";
  const slow = "color=c=0xf4f6fa:s=1920x1080:r=30:d=6[bg];color=c=0x1e293b:s=40x40:r=30:d=6[sq];[bg][sq]overlay=x='300+100*t':y=400:eval=frame";
  const gen = spawnSync('ffmpeg', ['-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=2', '-f', 'lavfi', '-i', still, '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=1.5',
    '-f', 'lavfi', '-i', slow, '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=1',
    '-filter_complex', '[0:v][1:v][2:v][3:v][4:v]concat=n=5:v=1:a=0,format=yuv420p[v]', '-map', '[v]', '-c:v', 'libx264', '-crf', '20', clip], { encoding: 'utf8' });
  ok('生成测试视频', gen.status === 0, gen.stderr);

  // 3. 默认用法
  const r1 = cm('sheet', clip);
  const rows = stillRows(r1.out);
  const dead = rows.filter((x) => x.kind === '完全不动');
  const nearly = rows.filter((x) => x.kind === '几乎不变');
  ok('默认用法：成功，每 1 秒一帧共 15 帧', r1.code === 0 && /已导出帧条（15 帧，每 1 秒一帧）/.test(r1.out), r1.out);
  ok('完全不动：只找到 2–5.5 秒那一段，字幕带里变色的条不算动', dead.length === 1 && dead[0].a >= 2 && dead[0].a <= 2.5 && near(dead[0].b, 5.5, 0.25), JSON.stringify(rows));
  ok('几乎不变：只找到 7–13 秒那一段（小方块在动，所以不是完全不动）', nearly.length === 1 && dead.every((d) => d.b < nearly[0].a) && nearly[0].a >= 7 && nearly[0].a <= 7.5 && near(nearly[0].b, 13, 0.25), JSON.stringify(rows));
  const first = path.join(tmp, 'clip-sheet-01.png');
  ok('帧条默认放在视频旁边，文件名带视频名和序号', fs.existsSync(first), r1.out.split('\n').pop());
  if (fs.existsSync(first)) {
    const sz = pngSize(first);
    ok('帧条 4 列、4 行', sz.w === 4 * 600 + 3 * 14 + 40 && sz.h > 1400, JSON.stringify(sz));
  }
  const r2 = cm('sheet', clip);
  ok('再导一次不覆盖上一张：生成 clip-sheet-02.png', r2.code === 0 && fs.existsSync(path.join(tmp, 'clip-sheet-02.png')) && fs.existsSync(first));

  // 4. 只看一段
  const r3 = cm('sheet', clip, '--from', '4', '--to', '8', '--every', '0.5', '--cols', '3');
  ok('--from 4 --to 8 --every 0.5：9 帧，文件名里有时间段', r3.code === 0 && /已导出帧条（9 帧，每 0.5 秒一帧）/.test(r3.out) && /clip-sheet-4-8-every0\.5-01\.png/.test(r3.out), r3.out);

  // 5. 写错的情况：退出码 1，说清楚怎么改，不生成帧条
  const before = fs.readdirSync(tmp).length;
  const e1 = cm('sheet', clip, '--every', '0.1');
  ok('帧数太多：说一张最多 60 帧、怎么办', e1.code === 1 && /最多 60 帧/.test(e1.out) && /--every/.test(e1.out), e1.out);
  const e2 = cm('sheet', clip, '--from', '9', '--to', '3');
  ok('--from 不小于 --to：说清楚视频总长和要求', e2.code === 1 && /视频总长 14\.00 秒/.test(e2.out), e2.out);
  const e3 = cm('sheet', clip, '--every', 'abc');
  ok('--every 不是数字：说要写秒数', e3.code === 1 && /大于 0 的秒数/.test(e3.out), e3.out);
  const e4 = cm('sheet', path.join(tmp, 'nope.mp4'));
  ok('视频文件不存在：说找不到这个视频文件', e4.code === 1 && /找不到这个视频文件/.test(e4.out), e4.out);
  const notVideo = path.join(tmp, 'notes.txt');
  fs.writeFileSync(notVideo, '不是视频');
  const e5 = cm('sheet', notVideo);
  ok('不是视频的文件：说读不出这个视频', e5.code === 1 && /读不出这个视频/.test(e5.out), e5.out);
  ok('写错时不生成帧条', fs.readdirSync(tmp).length === before + 1);

  // 6. 视频在某个工程的 out/ 下：提示改那个工程
  const proj = path.join(tmp, 'proj');
  fs.mkdirSync(path.join(proj, 'out'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'index.html'), '');
  fs.writeFileSync(path.join(proj, 'beats.json'), '{}');
  fs.copyFileSync(clip, path.join(proj, 'out', 'video.mp4'));
  const r4 = cm('sheet', path.join(proj, 'out', 'video.mp4'), '-o', path.join(tmp, 'in-proj.png'));
  ok('视频在工程的 out/ 下：提示要改就改这个工程', r4.code === 0 && r4.out.includes(`提示：这个视频在工程 ${proj} 的 out/ 下`), r4.out);

  // 7. 给工程目录时照旧：按台词取帧（在临时副本上跑，不往仓库里写 out/）
  const demo = path.join(tmp, 'demo');
  fs.cpSync(specimenDemo('press-compress'), demo, { recursive: true, filter: (p) => !p.split(path.sep).includes('out') });
  const r5 = cm('sheet', demo);
  ok('给工程目录：照旧导出按台词取帧的帧条', r5.code === 0 && /已导出帧条（\d+ 帧）/.test(r5.out) && fs.existsSync(path.join(demo, 'out', 'sheet-01.png')), r5.out);

  // 8. 和 cm check 同一标准：两张卡片各自出现后完全不动，机检报的静止段和渲出视频后找到的对得上
  //    渲出的视频经过压缩，入场动画最后极轻的那一点可能被抹平，所以起点可能早一次采样
  const sp = path.join(tmp, 'stillproj');
  const mk = cm('new', sp, '--from', '_blank');
  ok('建验证工程', mk.code === 0, mk.out);
  fs.writeFileSync(path.join(sp, 'beats.json'), JSON.stringify({ lead: 0.6, gap: 0.35, tail: 1.4, beats: [
    { id: 'L01', text: '第一张卡片出来以后一直不动。', dur: 3.5 },
    { id: 'L02', text: '第二张卡片出来以后也一直不动。', dur: 3.5 },
  ] }));
  fs.writeFileSync(path.join(sp, 'scene.js'), `CM.scene('main', { from: 'L01', to: 'L02', pre: 0.6, post: 1.4 }, (tl, S) => {
  const card = (x, txt) => {
    const d = document.createElement('div');
    d.textContent = txt;
    Object.assign(d.style, { position: 'absolute', left: x + 'px', top: '330px', width: '640px', height: '300px', background: '#fff', borderRadius: '16px', fontSize: '56px', display: 'flex', alignItems: 'center', justifyContent: 'center' });
    S.camera.appendChild(d);
    return d;
  };
  S.appear(card(260, '第一张'), { at: 0.1, dur: 0.6 });
  S.appear(card(1020, '第二张'), { at: S.t('L02'), dur: 0.6 });
});
CM.init({ beats: 'beats.json' });
`);
  const ck = cm('check', sp);
  const checkRuns = [...ck.out.matchAll(/画面从 ([\d.]+)s 到 ([\d.]+)s 完全不动/g)].map((m) => [+m[1], +m[2]]);
  ok('cm check 报出两段完全不动', checkRuns.length === 2, ck.out);
  const rd = cm('render', sp, '--draft', '--no-audio');
  ok('渲出验证视频', rd.code === 0, rd.out.split('\n').slice(-3).join(' '));
  const vs = cm('sheet', path.join(sp, 'out', 'video.silent.mp4'), '-o', path.join(tmp, 'still.png'));
  const videoRuns = stillRows(vs.out).filter((x) => x.kind === '完全不动').map((x) => [x.a, x.b]);
  // 允许差一次采样（0.25 秒），再加上机检提示里时间只保留一位小数的舍入
  const match = checkRuns.length === videoRuns.length && checkRuns.every(([a, b], i) => near(a, videoRuns[i][0], 0.35) && near(b, videoRuns[i][1], 0.35));
  ok('cm sheet 在渲出的视频里找到同样的两段（起止差一次采样以内）', match, `机检 ${JSON.stringify(checkRuns)}，视频 ${JSON.stringify(videoRuns)}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
done();
