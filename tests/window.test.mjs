// 回归测试：第 3 轮（对话窗口道具、文档新选项、S.carry / S.open / S.close / S.scan / S.gauge、压字检查不算被裁掉的部分）
// 用法：node tests/window.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { fixture } from './lib.mjs';

const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 页面里用的量具：屏幕框、看得见的透明度（乘上所有祖先）、量表填充比例、是否完整在画内（字幕带以上）
const TOOLS = () => {
  window.__m = {
    scr: (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; },
    op: (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(3); },
    fill: (g) => { const gg = g.classList.contains('cm-gauge') ? g : g.querySelector('.cm-gauge'); return +(gg.querySelector('i').getBoundingClientRect().width / gg.getBoundingClientRect().width).toFixed(3); },
    inFrame: (el) => { const r = el.getBoundingClientRect(); return r.left >= -0.5 && r.top >= -0.5 && r.right <= 1920.5 && r.bottom <= 930.5; },
  };
};

try {
  // ================= 单元场景 =================
  {
    const srv = await startServer(fixture('window'));
    const { page, errors } = await openProject(browser, srv.url);
    ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));
    await page.evaluate(TOOLS);
    const E = await page.evaluate(() => window.__errs);
    const R = await page.evaluate(() => window.__r);

    // 窗口道具：部位
    await seek(page, 0.6);
    const parts = await page.evaluate(() => {
      const ps = (el) => Array.from(el.querySelectorAll('[data-part]')).map((e) => e.dataset.part);
      const { winA, winB } = window.__t;
      return { a: ps(winA), b: ps(winB), meterOp: window.__m.op(winA.get('meter')), k: winA.get('k').textContent };
    });
    const wantA = ['head', 'title', 'tag', 'meter', 'meter-label', 'gauge', 'pins', 'pin:置顶A', 'msgs', 'msg:0', 'msg:files', 'msg:late', 'file:文件甲', 'k', 'input', 'typed', 'typed-text'];
    ok('窗口部位齐全（标题、标签、量表、置顶、消息、文件、{{}} 部位、输入框）', wantA.every((p) => parts.a.includes(p)), wantA.filter((p) => !parts.a.includes(p)).join(','));
    ok('不传 pins / tag 时没有这两个部位', !parts.b.includes('pins') && !parts.b.includes('tag'));
    ok('消息里的 {{}} 部位取到的是那段文字', parts.k === '关键', parts.k);
    ok('量表开始时看不见', parts.meterOp < 0.02, `opacity=${parts.meterOp}`);
    ok('取不存在的部位报错并列出可用部位', /没有部位「不存在」/.test(E.winNoPart || '') && /msg:late/.test(E.winNoPart || ''), E.winNoPart);

    // 底部对齐：放不下时旧消息从顶上出去，最新一条贴着底
    const bottom = (id) => page.evaluate((mid) => {
      const { scr } = window.__m;
      const w = window.__t.winA;
      const box = w.get('msgs');
      const pad = parseFloat(getComputedStyle(box).paddingBottom);
      return { overflow: getComputedStyle(box).overflowY, gap: scr(box).b - pad - scr(w.get(mid)).b, firstAbove: scr(w.get('msg:0')).y < scr(box).y, h: scr(w.get(mid)).h, h1: scr(w.get('msg:2')).h };
    }, id);
    const b0 = await bottom('msg:files');
    ok('对话区按 clip 裁切（不是滚动容器）', b0.overflow === 'clip', b0.overflow);
    ok('插入前：最后一条已有消息贴着对话区底部', near(b0.gap, 0, 1), `差 ${b0.gap.toFixed(1)}px`);
    ok('消息放不下时，最早的消息从顶上出去', b0.firstAbove);
    await seek(page, 1.8);
    const b1 = await bottom('msg:late');
    ok('插入后：新消息贴着对话区底部', near(b1.gap, 0, 1), `差 ${b1.gap.toFixed(1)}px`);
    ok('新消息没有被压扁（和同样一行字的消息一样高）', near(b1.h, b1.h1, 1), `${b1.h.toFixed(1)} vs ${b1.h1.toFixed(1)}`);

    // 量表
    const g = await page.evaluate(() => {
      const { fill } = window.__m;
      const { winA, winB } = window.__t;
      return { a: fill(winA.get('meter')), b: fill(winB.get('meter')), cls: winA.get('gauge').className, op: window.__m.op(winA.get('meter')) };
    });
    ok('量表填到 0.75、颜色 warn', near(g.a, 0.75, 0.01) && /is-warn/.test(g.cls), `${g.a} ${g.cls}`);
    ok('超过 1 的值夹到 100%', near(g.b, 1, 0.01), `${g.b}`);
    ok('量表显出来了', g.op > 0.98);
    ok('S.gauge 返回填完的时间', near(R.gauge, 1.5, 1e-6), R.gauge);
    ok('没有量表的元素报错', /找不到量表/.test(E.gaugeNone || ''), E.gaugeNone);

    // 文档新选项
    const doc = await page.evaluate(() => {
      const d = window.__t.docB;
      const ps = Array.from(d.querySelectorAll('[data-part]')).map((e) => e.dataset.part);
      return { ps, vars: [d.style.getPropertyValue('--row-h'), d.style.getPropertyValue('--val-fs'), d.style.getPropertyValue('--key-w')], fs: getComputedStyle(d.get('value:c')).fontSize, keyW: d.get('key:甲').offsetWidth, tag: d.get('tag').className, tagC: window.__t.docC.get('tag').className };
    });
    ok('文档：有键行、分组、无键行的部位', ['field:甲', 'key:甲', 'value:甲', 'group:分组', 'field:c', 'value:c'].every((p) => doc.ps.includes(p)) && !doc.ps.includes('key:c'), doc.ps.join(','));
    ok('文档：rowH / valueSize / keyW 写进样式变量', doc.vars.join() === '60px,26px,90px', doc.vars.join());
    ok('文档：tagTone 给标签加语气色，不传时没有', doc.tag === 'p-doc-tag is-warn' && doc.tagC === 'p-doc-tag', `${doc.tag} / ${doc.tagC}`);
    ok('文档：值的字号和键宽生效', doc.fs === '26px' && near(doc.keyW, 90, 1), `${doc.fs} / ${doc.keyW}`);

    // 展开：起点在文件甲上、看不见；终点回到原位
    await seek(page, 2.0);
    const o0 = await page.evaluate(() => { const { scr, op } = window.__m; return { d: scr(window.__t.docB), f: scr(window.__t.winA.get('file:文件甲')), op: op(window.__t.docB) }; });
    ok('S.open 起点：中心对准来源、看不见', near(o0.d.cx, o0.f.cx, 2) && near(o0.d.cy, o0.f.cy, 2) && o0.op < 0.02, `中心差 ${(o0.d.cx - o0.f.cx).toFixed(1)},${(o0.d.cy - o0.f.cy).toFixed(1)} op=${o0.op}`);
    ok('S.open 起点：等比缩小到不超过来源', o0.d.w <= o0.f.w + 1 && o0.d.h <= o0.f.h + 1, `${o0.d.w.toFixed(0)}×${o0.d.h.toFixed(0)} vs ${o0.f.w.toFixed(0)}×${o0.f.h.toFixed(0)}`);
    await seek(page, 2.55);
    const o1 = await page.evaluate(() => { const d = window.__t.docB; return { tf: getComputedStyle(d).transform, op: window.__m.op(d) }; });
    ok('S.open 终点：回到原位原大小、完全显出', (o1.tf === 'none' || o1.tf === 'matrix(1, 0, 0, 1, 0, 0)') && o1.op > 0.98, `${o1.tf} op=${o1.op}`);
    ok('S.open 返回展开完成的时间', near(R.open, 2.5, 1e-6), R.open);
    ok('S.open 找不到元素报错', /S\.open 找不到元素/.test(E.openNone || ''), E.openNone);

    // 搬运 1：目标不是界面
    ok('S.carry 返回落地时间（at + 0.1 + dur）', near(R.carry1, 3.3, 1e-6) && near(R.carry2, 5.6, 1e-6), `${R.carry1} / ${R.carry2}`);
    await seek(page, 3.1);
    const c0 = await page.evaluate(() => { const { op } = window.__m; const g = document.querySelectorAll('.cm-carry')[0]; return { dst: op(window.__t.docB.get('value:c')), ghost: op(g), src: op(window.__t.winA.get('k')) }; });
    ok('S.carry 飞行中：目标还没显出、卡片看得见、来源留在原处', c0.dst < 0.02 && c0.ghost > 0.9 && c0.src > 0.98, JSON.stringify(c0));
    await seek(page, 3.3);
    const c1 = await page.evaluate(() => { const { scr } = window.__m; const g = document.querySelectorAll('.cm-carry')[0]; return { g: scr(g), d: scr(window.__t.docB.get('value:c')) }; });
    ok('S.carry 落地时卡片中心对准目标', near(c1.g.cx, c1.d.cx, 2) && near(c1.g.cy, c1.d.cy, 2), `差 ${(c1.g.cx - c1.d.cx).toFixed(1)},${(c1.g.cy - c1.d.cy).toFixed(1)}`);
    await seek(page, 3.5);
    const c2 = await page.evaluate(() => { const { op } = window.__m; const gs = document.querySelectorAll('.cm-carry'); return { dst: op(window.__t.docB.get('value:c')), ghost: op(gs[0]), ui0: gs[0].hasAttribute('data-cm-ui'), ui1: gs[1].hasAttribute('data-cm-ui') }; });
    ok('S.carry 落地后：目标显出、卡片消失', c2.dst > 0.98 && c2.ghost < 0.02, JSON.stringify(c2));
    ok('卡片随目标带界面标记：目标不在界面里不带、在界面里带', !c2.ui0 && c2.ui1, `${c2.ui0} / ${c2.ui1}`);
    ok('S.carry 找不到来源报错', /S\.carry 找不到来源/.test(E.carryNone || ''), E.carryNone);

    // 扫读
    await seek(page, 4.02);
    const s0 = await page.evaluate(() => { const { scr } = window.__m; const b = document.querySelector('.cm-scan'); return { b: scr(b), d: scr(window.__t.docB), over: b.hasAttribute('data-cm-over') }; });
    ok('S.scan 光带从目标顶部开始、宽度和目标一样、声明有意压字', near(s0.b.y, s0.d.y, 2) && near(s0.b.w, s0.d.w, 1) && s0.over, `顶差 ${(s0.b.y - s0.d.y).toFixed(1)}`);
    await seek(page, 4.6);
    const s1 = await page.evaluate(() => { const { scr } = window.__m; return { b: scr(document.querySelector('.cm-scan')), d: scr(window.__t.docB) }; });
    ok('S.scan 扫到目标底部', near(s1.b.b, s1.d.b, 2), `底差 ${(s1.b.b - s1.d.b).toFixed(1)}`);
    await seek(page, 4.85);
    const s2 = await page.evaluate(() => window.__m.op(document.querySelector('.cm-scan')));
    ok('S.scan 扫完光带淡出；返回扫完的时间', s2 < 0.02 && near(R.scan, 4.8, 1e-6), `op=${s2} 返回 ${R.scan}`);
    ok('S.scan 找不到目标报错', /S\.scan 找不到目标/.test(E.scanNone || ''), E.scanNone);

    // 收回
    await seek(page, 4.4);
    const k = await page.evaluate(() => { const { scr, op } = window.__m; return { d: scr(window.__t.docC), f: scr(window.__t.winA.get('file:文件甲')), op: op(window.__t.docC) }; });
    ok('S.close 终点：中心对准收回处、缩到不超过它、看不见', near(k.d.cx, k.f.cx, 2) && near(k.d.cy, k.f.cy, 2) && k.d.w <= k.f.w + 1 && k.d.h <= k.f.h + 1 && k.op < 0.02, `中心差 ${(k.d.cx - k.f.cx).toFixed(1)},${(k.d.cy - k.f.cy).toFixed(1)} op=${k.op}`);
    await seek(page, 4.2);
    const kMid = await page.evaluate(() => window.__m.op(window.__t.docC));
    ok('S.close 半途已淡到一半以下（不会半透明地叠在下面的内容上）', kMid < 0.5, `op=${kMid}`);
    ok('S.close 返回收回完成的时间；找不到报错', near(R.close, 4.4, 1e-6) && /S\.close 找不到元素/.test(E.closeNone || ''), `${R.close} / ${E.closeNone}`);
    await srv.close?.();
  }

  // ================= 机检：压字检查不算被裁掉的部分 =================
  {
    const srv = await startServer(fixture('window-overlap'));
    const { issues } = await checkProject(srv.url);
    const ovl = issues.filter((i) => i.code === 'label_overlap');
    ok('真的压字照样报', ovl.some((i) => /压字盒/.test(i.msg)), ovl.map((i) => i.msg.slice(0, 60)).join(' | '));
    ok('对话区顶上被裁掉的旧消息不算被置顶文件、标签压字', !ovl.some((i) => /p-file|p-win-tag|p-wmsg/.test(i.msg)), ovl.map((i) => i.msg.slice(0, 60)).join(' | '));
    await srv.close?.();
  }

} finally {
  await browser.close();
}
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
