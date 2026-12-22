// 回归测试：道具 Props.browser、Props.phone（部位、内容区位置、报错写法）；
//   表格的格子部位，时间条、钟、月历、人：数值一变画面就跟着变、写错参数时说清楚
// 用法：node tests/props.test.mjs（全部跑：node tests/run.mjs）
// 借 morph-into 的示范工程开页面，道具另造一套挂在页面上，不改示范工程的文件
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject } from '../engine/cli/lib/browser.mjs';
import { specimenDemo } from './lib.mjs';

const PROJ = specimenDemo('morph-into');
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

const srv = await startServer(PROJ);
const browser = await launch();
try {
  const { page } = await openProject(browser, srv.url);
  const r = await page.evaluate(() => {
    // 单独造一套，不影响示范场景
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'absolute', left: '0', top: '0', width: '1920px', height: '1080px' });
    document.body.appendChild(host);
    const b = Props.browser(host, { x: 100, y: 100, w: 900, h: 560, url: 'a.example.com/x', tab: '测试页' });
    const p = Props.phone(host, { x: 1200, y: 80, w: 380, h: 780, time: '10:08' });
    const box = (e) => e.getBoundingClientRect();
    const parts = (el, names) => names.every((n) => { try { return !!el.get(n); } catch { return false; } });
    let err = '';
    try { b.get('nope'); } catch (e) { err = e.message; }
    const B = box(b); const bar = box(b.get('bar')); const body = box(b.get('body'));
    const P = box(p); const st = box(p.get('status')); const sc = box(p.get('screen')); const hm = box(p.get('home'));
    const bw = parseFloat(getComputedStyle(p).borderTopWidth);
    return {
      bParts: parts(b, ['bar', 'tab', 'url', 'url-text', 'body']),
      pParts: parts(p, ['status', 'time', 'island', 'screen', 'home']),
      err,
      size: [B.width, B.height, P.width, P.height],
      bodyBelowBar: body.top >= bar.bottom - 0.5 && body.bottom <= B.bottom + 0.5 && body.height > 300,
      screenInside: sc.left >= P.left + bw - 0.5 && sc.right <= P.right - bw + 0.5 && sc.top >= st.bottom - 0.5 && sc.bottom <= hm.top + 0.5 && sc.height > 500,
      text: [b.get('url-text').textContent, b.get('tab').textContent.trim(), p.get('time').textContent],
      ui: !!b.get('bar').closest('[data-cm-ui]') && !!p.get('status').closest('[data-cm-ui]'),
    };
  });
  ok('浏览器窗口的部位都在', r.bParts);
  ok('手机的部位都在', r.pParts);
  ok('部位写错时报错并列出可用部位', /没有部位「nope」.*可用的部位：.*body/.test(r.err), r.err);
  ok('给的宽高生效', JSON.stringify(r.size) === JSON.stringify([900, 560, 380, 780]), JSON.stringify(r.size));
  ok('浏览器内容区在顶栏下面、窗口里面', r.bodyBelowBar);
  ok('手机内容区在边框里、状态栏和底部横条之间', r.screenInside);
  ok('网址、标签页标题、时间写进去了', r.text[0] === 'a.example.com/x' && r.text[1] === '测试页' && r.text[2] === '10:08', JSON.stringify(r.text));
  ok('顶栏、状态栏是界面小字（data-cm-ui）', r.ui);

  const q = await page.evaluate(() => {
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'absolute', left: '0', top: '0', width: '1920px', height: '1080px' });
    document.body.appendChild(host);
    const box = (e) => e.getBoundingClientRect();
    const err = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const near = (a, b, t = 1.5) => Math.abs(a - b) <= t;
    const out = {};

    // 表格：按行号和列名取到那一格的字；放大版的字读得清
    const s = Props.sheet(host, { x: 0, y: 0, w: 700, big: true, cols: ['日期', '项目', '金额'], rows: [['12-02', '高铁票', '553'], ['12-03', '酒店', '880']] });
    out.cell = s.get('cell:2:金额').textContent === '880' && s.get('row:1').textContent.includes('高铁票') && s.get('head:项目').textContent === '项目';
    out.cellTight = box(s.get('cell:2:金额')).width < 80;
    out.big = parseFloat(getComputedStyle(s.get('cell:1:项目')).fontSize) >= 28 && !s.get('cell:1:项目').closest('[data-cm-ui]');
    const small = Props.sheet(host, { x: 0, y: 400, w: 700 });
    out.small = !!small.querySelector('.p-sheet-grid').closest('[data-cm-ui]');

    // 时间条：填色、超出上限的那截、块的位置都跟着数走
    const b = Props.timebar(host, { x: 100, y: 500, w: 900, max: 90, ticks: [0, 30, 90], limit: 30, value: 15, blocks: [{ id: 'a', from: 0, to: 30, text: '甲' }] });
    out.fill = near(box(b.get('fill')).width, 150) && near(box(b.get('over')).width, 0);
    gsap.set(b, { '--v': 90 });
    out.over = near(box(b.get('fill')).width, 300) && near(box(b.get('over')).width, 600);
    const tl = gsap.timeline({ paused: true });
    tl.to(b.get('block:a'), { '--a': 60, '--b': 90, duration: 1, ease: 'none' });
    tl.time(0.5);
    out.blockMid = near(box(b.get('block:a')).left, box(b).left + 303, 3);
    tl.time(1);
    out.blockEnd = near(box(b.get('block:a')).left, box(b).left + 603, 3) && near(box(b.get('block:a')).width, 294, 3);
    out.xOf = b.xOf(30) === 400 && near(box(b.get('tick:30')).left + box(b.get('tick:30')).width / 2, box(b).left + 300);
    out.barErr = [err(() => Props.timebar(host, { x: 0, y: 0, max: 60, ticks: [0, 90] })), err(() => Props.timebar(host, { x: 0, y: 0, blocks: [{ id: 'a', from: 5, to: 5 }] })), err(() => Props.timebar(host, { x: 0, y: 0, blocks: [{ id: 'a', from: 0, to: 5 }, { id: 'a', from: 5, to: 9 }] }))];

    // 钟：10:30 时分针朝下、时针在 10 和 11 中间
    const c = Props.clock(host, { x: 1200, y: 100, size: 300, hour: 9, arc: true });
    const deg = (e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return (Math.atan2(m.b, m.a) * 180 / Math.PI + 360) % 360; };
    out.nine = near(deg(c.get('hour')), 270) && near(deg(c.get('minute')) % 360, 0);
    gsap.set(c, { '--min': 10 * 60 + 30 });
    out.halfTen = near(deg(c.get('hour')), 315) && near(deg(c.get('minute')), 180);

    // 月历：2026 年 12 月 1 日是周二，31 天
    const k = Props.calendar(host, { x: 1100, y: 500, w: 700, year: 2026, month: 12, marks: { 18: '上线' } });
    const cols = getComputedStyle(k.get('grid')).gridTemplateColumns.split(' ').length;
    out.cal = cols === 7 && k.querySelectorAll('[data-part^="day:"]').length === 31 && box(k.get('day:1')).left > box(k.get('day:7')).left && near(box(k.get('day:1')).left, box(k.get('day:8')).left) && k.get('mark:18').textContent === '上线';
    out.calErr = err(() => Props.calendar(host, { x: 0, y: 0, year: 2026, month: 2, marks: { 30: '错' } }));

    // 人：手平时藏在下沿以下，举起来高过肩膀；眯眼、低头时五官还在头上
    const p = Props.person(host, { x: 700, y: 650, h: 320, name: '主持人' });
    const svg = box(p.querySelector('svg'));
    out.armHidden = box(p.get('arm')).top >= svg.bottom - 1;
    gsap.set(p.get('arm'), { y: -190 });
    out.armUp = box(p.get('arm')).top < box(p.get('body')).top;
    const y0 = box(p.get('eyes')); gsap.set(p.get('eyes'), { scaleY: 0.12 }); const y1 = box(p.get('eyes'));
    out.eyes = near(y0.top + y0.height / 2, y1.top + y1.height / 2, 1) && y1.height < y0.height * 0.3;
    gsap.set(p.get('head'), { y: 14 }); gsap.set(p.get('face'), { y: 10 });
    const h = box(p.get('head')); const f = box(p.get('face'));
    out.face = f.top > h.top && f.bottom < h.bottom && p.get('name').textContent === '主持人';
    host.remove();
    return out;
  });
  ok('表格：按行号和列名取到那一格，圈出时贴着字', q.cell && q.cellTight, JSON.stringify([q.cell, q.cellTight]));
  ok('表格：big 时字读得清、算正文；默认仍是界面小字', q.big && q.small, JSON.stringify([q.big, q.small]));
  ok('时间条：填色跟着数走，超过上限的那截另算', q.fill && q.over, JSON.stringify([q.fill, q.over]));
  ok('时间条：一块内容能用动画移到别处，中途位置也对', q.blockMid && q.blockEnd, JSON.stringify([q.blockMid, q.blockEnd]));
  ok('时间条：xOf 和刻度对得上', q.xOf);
  ok('时间条写错：刻度超出、起止反了、id 重复，都说清楚', /刻度 90 不在 0–60/.test(q.barErr[0]) && /to 要大于 from/.test(q.barErr[1]) && /不能重复/.test(q.barErr[2]), q.barErr.join(' | '));
  ok('钟：9:00 和 10:30 的指针角度对', q.nine && q.halfTen, JSON.stringify([q.nine, q.halfTen]));
  ok('月历：星期几排对、天数对、那天的字在', q.cal);
  ok('月历写错日子：说清楚', /2026 年 2 月没有 30 号/.test(q.calErr), q.calErr);
  ok('人：手平时藏着，举起来高过肩膀', q.armHidden && q.armUp, JSON.stringify([q.armHidden, q.armUp]));
  ok('人：眯眼、低头时五官不飞走', q.eyes && q.face, JSON.stringify([q.eyes, q.face]));
} finally {
  await browser.close();
  await srv.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
