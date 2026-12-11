// 回归测试：运行时接口 S.drive、CM.random、CM.spring / S.spring、fly 落地压扁回弹、fly 缩放落地
// 用法：node tests/runtime.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture } from './lib.mjs';
const srv = await startServer(fixture('runtime'));
const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };
try {
  const { page } = await openProject(browser, srv.url);
  const at = async (t, fn) => { await seek(page, t); return page.evaluate(fn); };
  const T0 = 12;

  // 5a 逐帧计算
  const d1 = await at(T0 + 0.25, () => [document.getElementById('pct').textContent, document.getElementById('bar').style.width]);
  const d2 = await at(T0 + 1.5, () => [document.getElementById('pct').textContent, document.getElementById('bar').style.width]);
  const d3 = await at(T0 + 3.5, () => [document.getElementById('pct').textContent, document.getElementById('bar').style.width]);
  const d4 = await at(T0 + 1.5, () => [document.getElementById('pct').textContent, document.getElementById('bar').style.width]); // 往回跳再跳回来
  ok('S.drive 起点前停在 0', d1[0] === '0%' && parseFloat(d1[1]) === 0, d1.join(' '));
  ok('S.drive 中点 50%、条宽 300', d2[0] === '50%' && parseFloat(d2[1]) === 300, d2.join(' '));
  ok('S.drive 终点后停在 100%', d3[0] === '100%' && parseFloat(d3[1]) === 600, d3.join(' '));
  ok('S.drive 往回跳后结果一致', d4.join() === d2.join(), d4.join(' '));

  // 5b 可复现随机数
  const r = await page.evaluate(() => {
    const a = CM.random('unit2'); const b = CM.random('unit2'); const c = CM.random('unit3'); const n = CM.random(42); const m = CM.random(42);
    const sa = Array.from({ length: 5 }, () => a()); const sb = Array.from({ length: 5 }, () => b()); const sc = Array.from({ length: 5 }, () => c());
    const ints = Array.from({ length: 200 }, () => n.int(1, 6)); const ints2 = Array.from({ length: 200 }, () => m.int(1, 6));
    const rg = Array.from({ length: 200 }, () => n.range(10, 20));
    return { same: sa.join() === sb.join(), diff: sa.join() !== sc.join(), inRange: sa.every((v) => v >= 0 && v < 1), intOk: ints.every((v) => Number.isInteger(v) && v >= 1 && v <= 6) && new Set(ints).size === 6, intSame: ints.join() === ints2.join(), rangeOk: rg.every((v) => v >= 10 && v < 20), pick: ['甲', '乙', '丙'].includes(n.pick(['甲', '乙', '丙'])) };
  });
  ok('CM.random 同种子同序列', r.same);
  ok('CM.random 不同种子不同序列', r.diff);
  ok('CM.random 值在 [0,1)', r.inRange);
  ok('CM.random int 含两端且是整数', r.intOk && r.intSame);
  ok('CM.random range 在区间内', r.rangeOk);
  ok('CM.random pick 取到数组元素', r.pick);
  // 两次打开页面，点位置一致（渲染分段时每个进程独立打开页面）
  const dots1 = await at(T0 + 1, () => Array.from(document.querySelectorAll('.dot')).map((d) => d.style.left + ',' + d.style.top).join(' '));
  const { page: page2 } = await openProject(browser, srv.url);
  await seek(page2, T0 + 1);
  const dots2 = await page2.evaluate(() => Array.from(document.querySelectorAll('.dot')).map((d) => d.style.left + ',' + d.style.top).join(' '));
  ok('CM.random 两个页面排出同样的点', dots1 === dots2 && dots1.length > 0, dots1.slice(0, 40) + '…');

  // 5c 弹簧
  const sp = await page.evaluate(() => {
    const p = CM.spring('bouncy'); const g = CM.spring('gentle'); const f = CM.spring('firm'); const c = CM.spring({ stiffness: 220, damping: 12 });
    let max = 0; for (let i = 0; i <= 100; i++) max = Math.max(max, p.ease(i / 100));
    return { dur: [p.duration, g.duration, f.duration].map((v) => +v.toFixed(2)), cached: p === c || p.ease === c.ease, e0: p.ease(0), e1: +p.ease(1).toFixed(4), max: +max.toFixed(3), firmMax: +Math.max(...Array.from({ length: 101 }, (_, i) => f.ease(i / 100))).toFixed(3) };
  });
  ok('CM.spring 起点 0、终点 1', sp.e0 === 0 && sp.e1 === 1, `e(0)=${sp.e0} e(1)=${sp.e1}`);
  ok('CM.spring bouncy 有回弹（中途超过 1）', sp.max > 1.02, `峰值 ${sp.max}`);
  ok('CM.spring firm 轻微过冲（阻尼比 0.75，理论约 2.8%）', sp.firmMax > 1.02 && sp.firmMax < 1.035, `峰值 ${sp.firmMax}`);
  ok('CM.spring 三个预设都有合理时长', sp.dur.every((v) => v > 0.2 && v < 4), `bouncy/gentle/firm = ${sp.dur.join(' / ')} 秒`);
  let spMax = 0;
  for (let t = 0.5; t <= 3.5; t += 0.05) { const x = await at(T0 + t, () => gsap.getProperty('#sp', 'x')); spMax = Math.max(spMax, x); }
  const spEnd = await at(T0 + 3.9, () => gsap.getProperty('#sp', 'x'));
  ok('S.spring 中途超过目标再回到目标', spMax > 405 && Math.abs(spEnd - 400) < 0.5, `最大 ${spMax.toFixed(1)}，最后 ${spEnd.toFixed(2)}`);

  // 5d 飞行落地压扁回弹（0.5 起飞 1 秒，1.5 秒落地）
  const sc = [];
  for (const dt of [-0.1, 0.0, 0.03, 0.06, 0.1, 0.2, 0.4, 0.8]) {
    const v = await at(T0 + 1.5 + dt, () => { const e = document.getElementById('flyer'); return [gsap.getProperty(e, 'scaleX'), gsap.getProperty(e, 'scaleY')]; });
    sc.push(`${dt >= 0 ? '+' : ''}${dt}s ${v.map((x) => x.toFixed(3)).join('/')}`);
  }
  const squashed = sc.some((s) => { const [x, y] = s.split(' ')[1].split('/').map(Number); return Math.abs(x - y) > 0.05; });
  console.log('     落地前后缩放 scaleX/scaleY：', sc.join('  '));
  const fl = await at(T0 + 3.9, () => { const e = document.getElementById('flyer'); const r = e.getBoundingClientRect(); return { sx: gsap.getProperty(e, 'scaleX'), sy: gsap.getProperty(e, 'scaleY'), cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2, rot: gsap.getProperty(e, 'rotation') }; });
  ok('fly 落地瞬间被压扁', squashed);
  ok('fly 停稳后缩放回 1、不旋转', Math.abs(fl.sx - 1) < 0.002 && Math.abs(fl.sy - 1) < 0.002 && fl.rot === 0, `scale ${fl.sx.toFixed(3)}/${fl.sy.toFixed(3)} rot ${fl.rot}`);
  ok('fly 停稳后中心在目标点 (1300,700)', Math.abs(fl.cx - 1300) < 1 && Math.abs(fl.cy - 700) < 1, `(${fl.cx.toFixed(1)}, ${fl.cy.toFixed(1)})`);

  // 5e 飞行中缩小再落地
  const f2 = await at(T0 + 3.9, () => { const e = document.getElementById('flyer2'); const r = e.getBoundingClientRect(); return { sx: gsap.getProperty(e, 'scaleX'), sy: gsap.getProperty(e, 'scaleY'), cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 }; });
  ok('fly 缩小落地后保持 0.5', Math.abs(f2.sx - 0.5) < 0.002 && Math.abs(f2.sy - 0.5) < 0.002, `scale ${f2.sx.toFixed(3)}/${f2.sy.toFixed(3)}`);
  ok('fly 缩小落地后中心在目标点 (1600,860)', Math.abs(f2.cx - 1600) < 1 && Math.abs(f2.cy - 860) < 1, `(${f2.cx.toFixed(1)}, ${f2.cy.toFixed(1)})`);

  // 声明记录
  const dec = await page.evaluate(() => window.__cm.info().declares);
  ok('S.declare 记录三条声明', dec.length === 3, JSON.stringify(dec.map((d) => d.kind)));
} finally { await browser.close(); await srv.close(); }
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
