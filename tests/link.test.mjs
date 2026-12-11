// 回归测试：S.connect 连线（端点、箭头朝向、拐角、自动选边、报错）和 SVG 缩放入场不残留位移
// 用法：node tests/link.test.mjs [工程目录]（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture } from './lib.mjs';

const dir = process.argv[2] || fixture('link');
const srv = await startServer(dir);
const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

try {
  const { page, errors } = await openProject(browser, srv.url);
  ok('页面没有报错', errors.length === 0, errors.join(' | '));

  // 量一条连线画好之后的样子（屏幕坐标）：线的两端、端点圆心、箭头尖端和朝向、线上最急的转弯
  const measure = () => {
    const toScr = (el, x, y) => { const m = el.getScreenCTM(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }; };
    const out = {};
    for (const [k, svg] of Object.entries(window.__links)) {
      const L = svg.__cmLink;
      const p = L.parts.path;
      const len = p.getTotalLength();
      const s0 = p.getPointAtLength(0);
      const s1 = p.getPointAtLength(len);
      // 进箭头的那截线：取末端 12 个单位的走向（观众看到的“线是朝哪进去的”）
      const s0b = p.getPointAtLength(12);
      const s1b = p.getPointAtLength(len - 12);
      const startScr = toScr(p, s0.x, s0.y);
      const endScr = toScr(p, s1.x, s1.y);
      const endDir = Math.atan2(s1.y - s1b.y, s1.x - s1b.x) * 180 / Math.PI;
      const startDir = Math.atan2(s0.y - s0b.y, s0.x - s0b.x) * 180 / Math.PI;
      const A = toScr(svg, L.A.x, L.A.y);
      const B = toScr(svg, L.B.x, L.B.y);
      const dots = L.parts.dots.map((c) => toScr(c, +c.getAttribute('cx'), +c.getAttribute('cy')));
      const heads = L.parts.heads.map((h) => {
        const tip = toScr(h, 0, 0);
        const back = toScr(h, -10, 0);
        return { tip, deg: Math.atan2(tip.y - back.y, tip.x - back.x) * 180 / Math.PI, op: +getComputedStyle(h).opacity };
      });
      // 最急转弯
      const pts = [];
      for (let s = 0; s <= len; s += 1.5) pts.push(p.getPointAtLength(s));
      let worst = 0;
      for (let i = 8; i < pts.length - 8; i++) {
        const a = { x: pts[i].x - pts[i - 8].x, y: pts[i].y - pts[i - 8].y };
        const b = { x: pts[i + 8].x - pts[i].x, y: pts[i + 8].y - pts[i].y };
        const c = (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1);
        worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI);
      }
      out[k] = { A, B, startScr, endScr, startDir, endDir, dots, heads, worst, ends: L.ends, sides: [L.from.side, L.to.side], d: p.getAttribute('d'), dash: getComputedStyle(p).strokeDashoffset };
    }
    const pt = document.getElementById('pt');
    const pb = pt.getBoundingClientRect();
    out.pt = { cx: pb.left + pb.width / 2, cy: pb.top + pb.height / 2, w: pb.width, tf: pt.getAttribute('transform') || getComputedStyle(pt).transform };
    return out;
  };
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };

  await seek(page, 3.5);
  const m = await page.evaluate(measure);

  // ---------- 自动选边 ----------
  ok('直线 align：左框右边 → 右框左边', m.straight.sides.join() === 'right,left', m.straight.sides.join());
  ok('折线自动选边：左右分开 → right,left', m.elbow.sides.join() === 'right,left', m.elbow.sides.join());
  ok('曲线自动选边：上下分开 → bottom,top', m.curve.sides.join() === 'bottom,top', m.curve.sides.join());

  // ---------- 端点圆心正好在线的两端 ----------
  const s = m.straight;
  ok('直线两端圆点圆心 = 线的起点、终点（误差 ≤ 0.5px）', s.dots.length === 2 && dist(s.dots[0], s.startScr) <= 0.5 && dist(s.dots[1], s.endScr) <= 0.5, JSON.stringify(s.dots.map((d, i) => +dist(d, i ? s.endScr : s.startScr).toFixed(2))));
  ok('直线 align 两行高差 6px 内拉成水平线', Math.abs(s.startScr.y - s.endScr.y) < 0.5, `${s.startScr.y.toFixed(1)} / ${s.endScr.y.toFixed(1)}`);
  ok('折线起点圆点圆心 = 线的起点', dist(m.mixed.dots[0], m.mixed.startScr) <= 0.5);

  // ---------- 箭头尖端在端点上、朝向 = 线末端的走向 ----------
  for (const k of ['elbow', 'curve', 'mixed']) {
    const x = m[k];
    const h = x.heads[x.heads.length - 1];
    ok(`${k} 箭头尖端在终点（误差 ≤ 0.5px）`, dist(h.tip, x.B) <= 0.5, (+dist(h.tip, x.B).toFixed(2)).toString());
    ok(`${k} 箭头朝向 = 进箭头那截线的走向（末端 12px，误差 ≤ 1°）`, angDiff(h.deg, x.endDir) <= 1, `箭头 ${h.deg.toFixed(1)}°，线 ${x.endDir.toFixed(1)}°`);
    ok(`${k} 线头缩在箭头里（线的终点在尖端后方、不超出）`, dist(x.endScr, x.B) > 3 && dist(x.endScr, x.B) < 18, (+dist(x.endScr, x.B).toFixed(1)).toString());
    ok(`${k} 箭头已显示`, h.op > 0.99);
  }
  const v = m.via;
  ok('两头箭头：起点箭头尖端在起点、朝外', v.heads.length === 2 && dist(v.heads[0].tip, v.A) <= 0.5 && angDiff(v.heads[0].deg, v.startDir) <= 1, `${v.heads[0].deg.toFixed(1)} / ${v.startDir.toFixed(1)}`);
  ok('曲线末端垂直进入上边（朝下 90°）', angDiff(m.curve.endDir, 90) <= 1, m.curve.endDir.toFixed(1));
  ok('一左右一上下：末端朝下进入 H 的上边', angDiff(m.mixed.endDir, 90) <= 1, m.mixed.endDir.toFixed(1));

  // ---------- 拐角 ----------
  for (const k of ['straight', 'elbow', 'curve', 'mixed', 'via']) ok(`${k} 线上没有超过 90° 的急转`, m[k].worst <= 92, m[k].worst.toFixed(1) + '°');
  ok('折线拐角是圆弧', /A/.test(m.elbow.d), m.elbow.d);
  ok('画完后描线偏移为 0', ['straight', 'elbow', 'curve', 'mixed', 'via'].every((k) => parseFloat(m[k].dash) < 0.5));

  // ---------- 引擎修复：SVG 缩放入场不残留位移 ----------
  ok('SVG 圆点缩放入场后圆心不偏（1000, 980）', Math.abs(m.pt.cx - 1000) < 0.5 && Math.abs(m.pt.cy - 980) < 0.5, `${m.pt.cx}, ${m.pt.cy}  ${m.pt.tf}`);

  // ---------- 入场途中、往回跳 ----------
  const mid = await page.evaluate(async () => {
    const L = window.__links.elbow.__cmLink;
    return { headOp: +getComputedStyle(L.parts.heads[0]).opacity };
  });
  await seek(page, 0.3);
  const before = await page.evaluate(() => {
    const L = window.__links.straight.__cmLink;
    const p = L.parts.path;
    return { dash: parseFloat(getComputedStyle(p).strokeDashoffset), len: p.getTotalLength(), r: L.parts.dots.map((c) => +c.getAttribute('r')), headOp: +getComputedStyle(window.__links.elbow.__cmLink.parts.heads[0]).opacity };
  });
  ok('出场前：线未画（偏移 ≥ 线长）、圆点半径 0、箭头透明', before.dash >= before.len && before.r.every((r) => r === 0) && before.headOp === 0, JSON.stringify(before));
  await seek(page, 3.5);
  const again = await page.evaluate(measure);
  ok('往回跳再跳回：箭头和圆点位置不变', dist(again.elbow.heads[0].tip, m.elbow.heads[0].tip) < 0.01 && dist(again.straight.dots[1], m.straight.dots[1]) < 0.01);

  // ---------- 应当报错的写法 ----------
  const errs = await page.evaluate(() => window.__errs);
  ok('指定反向的边（折线要绕回头）→ 报发卡弯', /发卡弯/.test(errs.hairpinSides || ''), errs.hairpinSides);
  ok('via 拐出锐角 → 报锐角', /锐角/.test(errs.acuteVia || ''), errs.acuteVia);
  ok('两个外框重叠 → 报错', /重叠/.test(errs.overlap || ''), errs.overlap);
  ok('align 落在边外 → 报错', /align/.test(errs.alignOutside || ''), errs.alignOutside);
  ok('曲线从背面出发 → 报发卡弯', /发卡弯/.test(errs.curveBack || ''), errs.curveBack);
  ok('route 写错 → 报错', /route/.test(errs.badRoute || ''), errs.badRoute);
} finally {
  await browser.close();
  srv.close();
}
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
