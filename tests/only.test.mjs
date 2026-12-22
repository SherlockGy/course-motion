// 回归测试：--only 只看其中几句（先做一小块时用），cm check、cm sheet、cm render 共用同一个时间段
//   审片页带 only 时只请用户看这几句：从这块开头播、播到末尾停、其余句子变灰
//   台词编号的各种写法；写错时说清楚；只查这一段（别的句子的问题不报，这一段的照报）；开场检查只在从头查时做
// 测试工程临时生成在系统临时目录，跑完删掉
// 用法：node tests/only.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { beatRange } from '../engine/cli/lib/part.mjs';
import { reviewMessage, sampleHint, sampleGate } from '../engine/cli/lib/review.mjs';
import { startDesk } from '../engine/cli/lib/desk.mjs';
import { launch } from '../engine/cli/lib/browser.mjs';
import { SKILL_ROOT, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const CM = path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-only-'));
const dir = path.join(tmp, 'video');
const cm = (...args) => {
  const r = spawnSync(process.execPath, [CM, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
const error = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };

try {
  // 1. 台词编号 → 时间段
  const info = { duration: 12, beats: [{ id: 'L01', start: 0.6, end: 2.6 }, { id: 'L02', start: 3, end: 5 }, { id: 'L03', start: 5.4, end: 7.4 }, { id: 'L04', start: 7.8, end: 11 }] };
  const mid = beatRange(info, 'L02-L03');
  ok('L02-L03：从 L02 开口到 L04 开口之前', near(mid.from, 3) && near(mid.to, 7.8) && mid.ids.join() === 'L02,L03' && mid.label === 'L02-L03', JSON.stringify(mid));
  ok('带第一句从 0 秒起，带最后一句到结尾', near(beatRange(info, 'L01').from, 0) && near(beatRange(info, 'L03-L04').to, 12));
  ok('中文连接号、“到”、小写都认', ['L02–L03', 'L02 到 L03', 'l02-l03', 'L02~L03'].every((x) => beatRange(info, x).label === 'L02-L03'));
  ok('写错：说清楚怎么写、这个工程有哪几句', ['X9', 'L03-L02', '', true, 'L02-'].every((x) => /--only 要写台词编号.*L01、L02、L03、L04/.test(error(() => beatRange(info, x)))));

  // 2. 三句的小工程：L01 空着，L02 有一行太小的字，L03 有一行正常的字
  ok('建测试工程', cm('new', dir, '--from', '_blank').code === 0);
  fs.writeFileSync(path.join(dir, 'beats.json'), JSON.stringify({ beats: [
    { id: 'L01', text: '第一句先空着', dur: 2 }, { id: 'L02', text: '第二句的字太小', dur: 2 }, { id: 'L03', text: '第三句正常', dur: 2 },
  ] }));
  fs.writeFileSync(path.join(dir, 'scene.js'), `CM.scene('main', { from: 'L01', to: 'L03', pre: 0.6, post: 1.4 }, (tl, S) => {
  const line = (text, size, a, b) => {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = 'position:absolute;left:700px;top:400px;font-size:' + size + 'px;opacity:0';
    S.camera.appendChild(el);
    tl.to(el, { opacity: 1, x: 40, duration: 0.3 }, a);
    if (b) tl.to(el, { opacity: 0, duration: 0.1 }, b);
  };
  line('太小的字', 18, S.t('L02'), S.t('L03') - 0.2);
  line('正常大小', 60, S.t('L03'));
});
CM.init({ beats: 'beats.json' });
`);
  const c2 = cm('check', dir, '--only', 'L02');
  const c3 = cm('check', dir, '--only', 'L03');
  const c1 = cm('check', dir, '--only', 'L01');
  ok('只查 L02：报字太小，退出码 2，说明其余没查', c2.code === 2 && /text_too_small/.test(c2.out) && /只查了 L02，其余句子没查/.test(c2.out), c2.code === 2 ? '' : c2.out);
  ok('只查 L03：不报 L02 的字，也不报开场空着', c3.code === 0 && !/text_too_small|opening_empty/.test(c3.out), c3.code === 0 ? '' : c3.out);
  ok('只查 L01：从头查，照报开场空着', /opening_empty/.test(c1.out), /opening_empty/.test(c1.out) ? '' : c1.out);
  const all = cm('check', dir);
  ok('不加 --only：整片都查，字太小和开场空着都报', /text_too_small/.test(all.out) && /opening_empty/.test(all.out) && !/其余句子没查/.test(all.out));

  // 3. 帧条和小样
  const sh = cm('sheet', dir, '--only', 'L02-L03');
  ok('帧条只导这两句，文件名带编号', sh.code === 0 && fs.existsSync(path.join(dir, 'out', 'sheet-L02-L03-01.png')), sh.out.trim());
  const rd = cm('render', dir, '--only', 'L03', '--draft');
  ok('只渲这一句，文件名带编号，不占用整片的 video.mp4', rd.code === 0 && fs.existsSync(path.join(dir, 'out', 'video-L03.mp4')) && !fs.existsSync(path.join(dir, 'out', 'video.mp4')), rd.out.trim().split('\n').pop());

  // 4. 该先做小样却没做：提醒
  const plan = path.join(tmp, 'plan');
  fs.mkdirSync(path.join(plan, 'out'), { recursive: true });
  const doc = (more = '') => fs.writeFileSync(path.join(plan, '设计说明.md'), `# 设计说明\n\n分镜状态：已确认（2026-01-02）\n${more}`);
  fs.writeFileSync(path.join(plan, '设计说明.md'), '# 设计说明\n\n分镜状态：待确认\n');
  ok('小样提醒：分镜没确认、短片、没有设计说明的，都不提醒', sampleHint(plan, 30) === null && (doc(), sampleHint(plan, 12) === null) && sampleHint(dir, 30) === null);
  ok('小样提醒：分镜确认了、没渲过小样：说先做最关键的两三句', /还没做小样.*--only L02-L03 --draft/.test(sampleHint(plan, 30)));
  doc('| 段落 | 台词 | 主角物件 | 开头的状态 | 结尾的状态 | 最关键的一下 |\n|---|---|---|---|---|---|\n| 一 | L01–L04 | 表 | 空 | 满 | L04 盖章 |\n\n| 台词 | 谁做了什么 |\n|---|---|\n| L01 甲 | 你：写 |\n| L03 乙 | 你：改 |\n| L04 丙 | 你：盖章 |\n');
  ok('整片机检先停：按段落表最关键的那句挑出该先做哪几句', /先停：小样还没做[\s\S]*--only L03-L04 --draft/.test(sampleGate(plan, 30)) && sampleGate(plan, 12) === null, sampleGate(plan, 30));
  doc('小样状态：已确认（2026-01-02）\n');
  ok('整片机检：用户点过头、只是小样文件不在了：不停', sampleGate(plan, 30) === null);
  const long = path.join(tmp, 'long');
  spawnSync(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), 'new', long, '--from', '_blank']);
  fs.writeFileSync(path.join(long, 'beats.json'), JSON.stringify({ beats: [{ id: 'L01', text: '第一句', dur: 9 }, { id: 'L02', text: '第二句', dur: 9 }] }));
  fs.writeFileSync(path.join(long, '设计说明.md'), '# 设计说明\n\n分镜状态：自己先定（2026-01-02）\n');
  const stop = cm('check', long);
  ok('cm check 整片：停下、退出码 1、不出机检结果；--only 照查', stop.code === 1 && /先停：小样还没做/.test(stop.out) && !/机检完成/.test(stop.out) && /机检完成/.test(cm('check', long, '--only', 'L01').out), stop.out);
  doc('小样状态：自己先定（2026-01-02）\n');
  ok('小样提醒：只写了状态、没渲出小样：照样提醒', /还没做小样/.test(sampleHint(plan, 30)));
  fs.writeFileSync(path.join(plan, 'out', 'video-L02-L03.mp4'), 'x');
  ok('小样提醒：渲了也定了：不提醒', sampleHint(plan, 30) === null);
  doc('小样状态：待确认\n');
  ok('小样提醒：渲了还没定：提醒先请用户点头', /还没定/.test(sampleHint(plan, 30)));
  fs.writeFileSync(path.join(plan, 'out', 'video.mp4'), 'x');
  ok('小样提醒：已经出过成片：不提醒', sampleHint(plan, 30) === null);

  fs.renameSync(path.join(plan, 'out', 'video.mp4'), path.join(plan, 'out', 'video-改前.mp4'));
  fs.rmSync(path.join(plan, 'out', 'video-L02-L03.mp4'));
  ok('小样提醒：旧成片改名成“改前”留着对比：算出过成片，不提醒、不停', sampleHint(plan, 30) === null && sampleGate(plan, 30) === null, sampleHint(plan, 30) || '');

  // 5. 审片页只放这一小块
  const msg = reviewMessage(dir, 'http://x/review.html?p=1&only=L02-L03', 'L02-L03');
  ok('发给用户的话：说清先看哪几句、看什么、其余还没做', /先做了 L02 到 L03 这一小块/.test(msg) && /风格、节奏/.test(msg) && /灰掉的还没做/.test(msg), msg.split('\n')[1]);
  const srv = await startDesk({ port: 0, project: dir });
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 960 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const open = async (q) => {
      await page.goto(`${srv.url}/review.html?p=${srv.project.id}${q}`, { waitUntil: 'networkidle0' });
      await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
      await new Promise((r) => setTimeout(r, 300));
    };
    const now = () => page.evaluate(() => parseFloat(document.getElementById('tm').textContent));
    const start = JSON.parse(cm('info', dir).out.match(/L02 +([\d.]+)/)?.[1] ?? 'null');
    await open('&only=L02');
    const s = await page.evaluate(() => ({ off: [...document.querySelectorAll('.rv-seg.off b')].map((b) => b.textContent).join(), banner: document.getElementById('banner').textContent, hint: document.getElementById('hint').textContent }));
    ok('停在这块开头，其余句子变灰，顶上说明先看哪几句', Math.abs((await now()) - start) < 0.05 && s.off === 'L01,L03' && /先看 L02 这一小块/.test(s.banner), JSON.stringify({ ...s, t: await now(), start }));
    await page.click('#ctrl [data-a="play"]');
    await new Promise((r) => setTimeout(r, 3200));
    const end = await now();
    const playing = await page.evaluate(() => document.querySelector('#ctrl [data-a="play"]').textContent);
    ok('播到这块末尾自己停，停在这一句里', playing === '▶' && end > start + 1.8 && end < start + 2.8, `停在 ${end}`);
    await page.click('#ctrl [data-a="play"]');
    await new Promise((r) => setTimeout(r, 500));
    ok('再点播放：从这块开头重放', (await now()) < start + 1.2, `现在 ${await now()}`);
    await open('');
    ok('不带 only：没有变灰的句子，从头开始', (await page.$$('.rv-seg.off')).length === 0 && (await now()) === 0);
    await open('&only=L09');
    ok('编号对不上（台词改过）：照常看整片，不报错', (await page.$$('.rv-seg.off')).length === 0 && !errors.length, errors.join('；'));
  } finally {
    await browser.close();
    srv.server?.close?.();
    srv.close?.();
  }
  const bad = cm('desk', dir, '--only', 'L09', '--port', '5297');
  ok('cm desk 编号写错：当场说清楚，不起页面', bad.code === 1 && /--only 要写台词编号/.test(bad.out), bad.out.trim());
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
done();
