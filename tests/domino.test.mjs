// 回归测试：多米诺连锁（Specimens.dominoChain）
//   报错写清缺什么、怎么改；逐帧看物理：倒下的块不立回来、块和块不穿进去、停稳后真的靠在一起；
//   有结果时最后一块按 hitAt 砸中、结果被震一下再回原位；没有结果时最后一块倒平；
//   3D 骨牌（row3d）：报错写法；示范三十步按块自己的位置逐帧看物理、越传越快、镜头跟着走、影子拉长、计数涨到 30 再掉到 0
// 用法：node tests/domino.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture, specimenDemo, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const browser = await launch();

// 页面里：按每块的版面位置和此刻的转角，算出四个角（转轴是右下角），和下一个东西左边那条边的距离
const GEOM = `
  const ang = (el) => { const m = new DOMMatrixReadOnly(getComputedStyle(el).transform); return Math.atan2(m.b, m.a); };
  const box = (el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  const rot = (dx, dy, a) => ({ x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) });
  const corners = (el) => { const r = box(el); const a = ang(el); const P = { x: r.x + r.w, y: r.y + r.h }; const at = (v) => ({ x: P.x + v.x, y: P.y + v.y });
    return { a, P, BL: at(rot(-r.w, 0, a)), TL: at(rot(-r.w, -r.h, a)), TR: at(rot(0, -r.h, a)) }; };
  // 点到线段 BL→TL 所在直线的有符号距离：正数表示还在这条边的左边（没穿进去）
  const sideDist = (C, B, T) => { const ux = T.x - B.x; const uy = T.y - B.y; const L = Math.hypot(ux, uy); return -(ux * (C.y - B.y) - uy * (C.x - B.x)) / L; };
  // 结果（只会左右震，不转）左边那条竖边
  const wallFace = (el) => { const x = el.offsetLeft + new DOMMatrixReadOnly(getComputedStyle(el).transform).m41; return { B: { x, y: el.offsetTop + el.offsetHeight }, T: { x, y: el.offsetTop } }; };
  // 一串块此刻的角度（度）和每块右上角压进下一面的深度（负数是穿进去了；右上角不在那一面的高度范围里记 999）
  const probe = (tiles, wall) => {
    const c = tiles.map(corners);
    const pen = [];
    for (let i = 0; i < c.length; i++) {
      const face = i < c.length - 1 ? { B: c[i + 1].BL, T: c[i + 1].TL } : wall ? wallFace(wall) : null;
      if (!face) { pen.push(999); continue; }
      const C = c[i].TR; const tt = ((C.x - face.B.x) * (face.T.x - face.B.x) + (C.y - face.B.y) * (face.T.y - face.B.y)) / ((face.T.x - face.B.x) ** 2 + (face.T.y - face.B.y) ** 2);
      pen.push(tt >= 0 && tt <= 1 ? sideDist(C, face.B, face.T) : 999);
    }
    return { a: c.map((x) => x.a * 180 / Math.PI), pen, c };
  };
`;

// 逐帧扫一段时间：记录最多往回转了多少、最深穿进去多少、每块开始倒的时刻
async function sweep(at, from, to, step, body, backUntil = Infinity) {
  let worstBack = 0;
  let worstPen = { d: 0, t: null, k: null };
  let prev = null;
  const began = [];
  for (let t = from; t <= to; t += step) {
    const s = await at(t, body);
    if (prev && t < backUntil) s.a.forEach((v, i) => { worstBack = Math.max(worstBack, prev[i] - v); });
    s.pen.forEach((d, k) => { if (d < worstPen.d) worstPen = { d: +d.toFixed(2), t: +t.toFixed(3), k }; });
    s.a.forEach((v, i) => { if (began[i] === undefined && v > 0.5) began[i] = t; });
    prev = s.a;
  }
  return { worstBack, worstPen, began };
}

try {
  // ================= 单元场景：报错写法、没有结果的一串、砸中结果的一串 =================
  const srv = await startServer(fixture('domino'));
  try {
    const { page, errors } = await openProject(browser, srv.url);
    ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));
    const E = await page.evaluate(() => window.__errs);
    const want = {
      few: /dominoChain.*只有 2 块：至少 3 块/,
      noAt: /dominoChain.*缺少「at」/,
      hitStr: /dominoChain.*缺少「hitAt」.*收到：A@砸中/,
      hitFast: /dominoChain.*「hitAt」1\.20 让整串倒得太快.*hitAt 要在 [\d.]+–[\d.]+ 之间/,
      hitSlow: /dominoChain.*「hitAt」9\.00 让整串倒得太慢/,
      notTarget: /dominoChain.*「target」要是一个页面元素/,
      flat: /dominoChain.*第 1 块 120×100 不是立着的/,
      baseline: /dominoChain.*第 2 块的底边.*不在同一条地面上/,
      overlap: /dominoChain.*第 1 块和第 2 块挨在一起或重叠了/,
      far: /dominoChain.*第 1 块离第 2 块太远.*间隔不超过这一块高度的 0\.8/,
      targetLeft: /dominoChain.*「target」要在最后一块右边/,
      followBad: /dominoChain.*「follow」只能是 false、true 或镜头倍数.*收到：5/,
      rowCount: /row3d.*「count」要是 3–80 之间的整数.*收到：2/,
      rowFace: /row3d.*「face」要是一个函数/,
      rowGap: /row3d.*间隔 300 超过高 240 的 0\.8 倍/,
      rowThin: /row3d.*骨牌高 40 不到厚 40 的 1\.2 倍/,
      rowNotRow: /dominoChain.*「row」要是 Specimens\.dominoChain\.row3d/,
      rowBoth: /dominoChain.*「pieces」和「row」只给一个/,
      rowTarget: /dominoChain.*3D 骨牌（row）还不支持砸中结果/,
      rowFollowNum: /dominoChain.*「follow」只写 true 或 false.*收到：0\.8/,
      lookKey: /row3d.*row\.look 只认 cx、rx、ry、back、sx、sy.*zoom=2/,
      markTone: /row3d.*tone 只能是 bad \/ warn \/ good.*收到：blue/,
      markIndex: /row3d.*row\.mark 的块号要在 0–3 之间.*收到：9/,
      placeRange: /row3d.*row\.place 的块号要在 0–3 之间/,
      placeTime: /row3d.*row\.place 要给 at 和 until/,
    };
    for (const [k, re] of Object.entries(want)) ok(`报错写清缺什么：${k}`, re.test(E[k] || ''), E[k] || '没报错');

    // 没有结果的一串：最后一块倒平在地上，contacts 和 starts 首尾相接
    const sc = await page.evaluate(() => window.__cm.info().scenes[0].start);
    const at = (t, body) => seek(page, sc + t).then(() => page.evaluate(new Function(`${GEOM} const { chain, grow, wall } = window.__t; ${body}`)));
    const r = await page.evaluate(() => window.__r.chain);
    ok('一块碰到下一块的那一刻，下一块开始倒', r.starts.slice(1).every((s, i) => Math.abs(s - r.contacts[i]) < 1e-6), JSON.stringify({ starts: r.starts, contacts: r.contacts }));
    const last = await at(r.end + 0.1, `return +(ang(chain[chain.length - 1]) * 180 / Math.PI).toFixed(1);`);
    ok('没有结果时最后一块倒平（90°）', Math.abs(last - 90) < 0.5, `${last}°`);

    // 砸中结果的一串：逐帧（每 1/60 秒）不穿进去，砸中之前不往回转
    const g = await page.evaluate(() => window.__r.grow);
    ok('给了 hitAt 就按它砸中（返回的 hitAt 对上）', Math.abs(g.hitAt - 2.5) < 1e-6, `hitAt=${g.hitAt}`);
    const gs = await sweep(at, 0.9, g.end + 0.2, 1 / 60, `return probe(grow, wall);`, g.hitAt);
    ok('一块比一块大的一串：砸中之前倒下的块不立回来', gs.worstBack < 0.3, `最多往回 ${gs.worstBack.toFixed(2)}°`);
    ok('一块比一块大的一串：块和块、最后一块和结果都不穿进去（最多 2px 误差）', gs.worstPen.d > -2, JSON.stringify(gs.worstPen));

    // 停稳后：靠着的块贴着下一个东西，最后一块靠在结果上，结果震完回原位
    const rest = await at(g.end + 0.2, `
      const p = probe(grow, wall);
      const wx = wallFace(wall).B.x;
      const d = p.c.map((x, i) => i < p.c.length - 1 ? sideDist(x.TR, p.c[i + 1].BL, p.c[i + 1].TL) : wx - x.TR.x);
      return { a: p.a.map((v) => +v.toFixed(1)), d: d.map((v) => +v.toFixed(1)), x: new DOMMatrixReadOnly(getComputedStyle(wall).transform).m41 };`);
    ok('停稳后每块都贴着下一个东西（不悬空，3px 内）', rest.d.every((v) => Math.abs(v) < 3), JSON.stringify(rest));
    ok('最后一块靠在结果上（倒下 20°–65°）', rest.a[3] > 20 && rest.a[3] < 65, JSON.stringify(rest.a));
    ok('结果震完回到原位', Math.abs(rest.x) < 0.5, `x=${rest.x}`);
    const cues = await page.evaluate(() => window.__cm.info().cues);
    const thud = cues.filter((c) => c.type === 'thud').map((c) => c.t - sc);
    ok('砸中结果时“咚”一声对上 hitAt', thud.some((t) => Math.abs(t - 2.5) < 0.02), JSON.stringify(thud));
    const jolt = await at(2.5 + 0.07, `return new DOMMatrixReadOnly(getComputedStyle(wall).transform).m41;`);
    ok('砸中时结果被往右震开', jolt > 5, `x=${jolt}`);
  } finally {
    await srv.close();
  }

  // ================= 示范：三十块 3D 骨牌，越传越快，镜头跟着走 =================
  const srv2 = await startServer(specimenDemo('domino-chain'));
  try {
    const { page, errors } = await openProject(browser, srv2.url);
    ok('示范页面没有报错', errors.length === 0, errors.join(' | '));
    const info = await page.evaluate(() => {
      const sc = window.__cm.info().scenes[0];
      const tiles = [...document.querySelectorAll('.cm-dm3-box')];
      window.__dm = { tiles, tint: tiles[0].querySelector('.cm-dm3-tint'), soft: [...document.querySelectorAll('.cm-dm3-soft')], num: document.querySelector('.dm-count b'), count: document.querySelector('.dm-count') };
      return { start: sc.start, n: tiles.length };
    });
    ok('示范是三十块（台词里的三十步）', info.n === 30, `${info.n} 块`);
    const at = (t, body) => seek(page, info.start + t).then(() => page.evaluate(new Function(`${GEOM} const { tiles, tint, soft, num, count } = window.__dm; ${body}`)));
    // 台词里某个词的场景内时间：和引擎 S.t('D2@词') 同一算法（词前的字数 / 整句字数 × 这句时长）
    const beat = (id) => page.evaluate((id) => window.__cm.info().beats.find((x) => x.id === id), id);
    const T = (id, word) => page.evaluate((id, word, start) => {
      const b = window.__cm.info().beats.find((x) => x.id === id);
      const clean = (s) => s.replace(/[\s，。、！？：；“”"',.!?]/g, '').length;
      return b.start + (clean(b.text.slice(0, b.text.indexOf(word))) / Math.max(1, clean(b.text))) * (b.end - b.start) - start;
    }, id, word, info.start);

    // D2：念“一步接一步”之前只立着第一块，念到“三十步”后三十块立齐、计数到 30
    const shown = (t) => at(t, `return { n: tiles.filter((el) => getComputedStyle(el).visibility === 'visible').length, num: num.textContent };`);
    const before = await shown((await T('D2', '一步')) - 0.1);
    const after = await shown((await T('D2', '三十步')) + 0.4);
    ok('念“一步接一步”之前只立着第一块，念到“三十步”时三十块立齐、计数到 30', before.n === 1 && after.n === 30 && after.num === '30', JSON.stringify({ before, after }));

    // 计数跟着落地的块走：任何时刻计数不超过已经出现的块数，最多落后 3 块
    let worstLag = { lag: 0, t: null };
    for (let t = (await T('D2', '一步')); t <= (await T('D2', '三十步')) + 0.3; t += 0.1) {
      const r = await shown(t);
      const lag = r.n - Number(r.num);
      if (lag < 0 || lag > worstLag.lag) worstLag = { lag, t: +t.toFixed(2), ...r };
    }
    ok('立起来时计数跟着落地的块走（不超前，最多落后 3 块）', worstLag.lag >= 0 && worstLag.lag <= 3, JSON.stringify(worstLag));

    // D3：念“猜错”时第一块才整块变红
    const red = await T('D3', '猜错');
    const o1 = await at(red - 0.2, `return +getComputedStyle(tint).opacity;`);
    const o2 = await at(red + 0.5, `return +getComputedStyle(tint).opacity;`);
    ok('念“猜错”时第一块才变红', o1 < 0.05 && o2 > 0.95, `之前 ${o1}，之后 ${o2}`);

    // D4：逐帧（每 1/60 秒）按块在舞台平面里的位置看物理
    const cues = await page.evaluate(() => window.__cm.info().cues);
    const tap = cues.find((c) => c.type === 'flick').t - info.start;
    const thud = cues.find((c) => c.type === 'land').t - info.start;
    ok('念“一倒”时第一块被手指轻碰（flick 对上）', Math.abs(tap - (await T('D4', '一倒'))) < 0.02, `碰 ${tap.toFixed(2)}`);
    ok('倒完是木块平拍在地上的“啪嗒”（land），不是砸中结果的“咚”', !cues.some((c) => c.type === 'thud') && cues.filter((c) => c.type === 'land').length === 1, JSON.stringify(cues.filter((c) => /thud|land/.test(c.type)).map((c) => c.type)));
    const s = await sweep(at, tap - 0.05, thud + 1.3, 1 / 60, `return probe(tiles, null);`);

    // 声音跟着撞：每块撞上下一块都有一声木块相撞，时间对上逐帧看到的开始倒（逐帧采样看到的比真正碰上晚一点，误差 2 帧内）；前几块轻，后面到顶
    const clacks = cues.filter((c) => c.type === 'clack').map((c) => ({ t: c.t - info.start, g: c.gain }));
    const offBy = clacks.map((c, i) => Math.abs(c.t - s.began[i + 1]));
    ok('每块撞上下一块都有一声“嗒”（29 声，对上下一块开始倒）', clacks.length === 29 && Math.max(...offBy) < 2 / 60 + 0.002, JSON.stringify({ n: clacks.length, maxOff: +Math.max(...offBy).toFixed(4) }));
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    ok('前几块撞得轻，后面到顶（前 3 声平均比后 10 声轻）', avg(clacks.slice(0, 3).map((c) => c.g)) < 0.85 * avg(clacks.slice(-10).map((c) => c.g)), JSON.stringify(clacks.map((c) => +c.g.toFixed(2))));
    ok('旧的界面音（tap、snap）不再用在多米诺上', !cues.some((c) => c.type === 'tap' || c.type === 'snap'));
    ok('三十块：倒下的块不会自己立回来', s.worstBack < 0.3, `最多往回 ${s.worstBack.toFixed(2)}°`);
    ok('三十块：块和块逐帧都不穿进去（最多 2px 误差）', s.worstPen.d > -2, JSON.stringify(s.worstPen));

    // 越传越快：前两块之间的间隔明显比后面长，后面接近匀速
    const gaps = s.began.slice(1).map((t, i) => t - s.began[i]);
    const tailGaps = gaps.slice(15);
    ok('每一块都倒了', s.began.length === 30 && s.began.every((t) => t !== undefined), `${s.began.filter((t) => t !== undefined).length} 块`);
    ok('越传越快：第一块到第二块的间隔是后面的 3 倍以上', gaps[0] > 3 * Math.max(...tailGaps), JSON.stringify(gaps.map((x) => +x.toFixed(3))));
    ok('后半段接近匀速（间隔差不超过 1.5 倍）', Math.max(...tailGaps) / Math.min(...tailGaps) < 1.5, JSON.stringify(tailGaps.map((x) => +x.toFixed(3))));

    // 停稳后：靠着的块都贴着下一块，最后一块倒平；影子跟着拉长；计数停在 0
    const rest = await at(thud + 1.3, `
      const p = probe(tiles, null);
      const d = p.c.map((x, i) => i < p.c.length - 1 ? sideDist(x.TR, p.c[i + 1].BL, p.c[i + 1].TL) : 0);
      const sx = (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a;
      return { a: p.a.map((v) => +v.toFixed(1)), d: d.map((v) => +v.toFixed(1)), shadow: [sx(soft[5]), sx(soft[29])], num: num.textContent, color: getComputedStyle(count).color };`);
    const leaning = rest.a.map((a, i) => (a < 89 && i < 29 ? i : -1)).filter((i) => i >= 0);
    ok('停稳后靠着的块都贴着下一块（不悬空，3px 内）', leaning.length >= 25 && leaning.every((i) => Math.abs(rest.d[i]) < 3), JSON.stringify({ a: rest.a, d: rest.d }));
    ok('最后一块倒平（90°）', Math.abs(rest.a[29] - 90) < 0.5, `${rest.a[29]}°`);
    ok('倒下的块影子拉长（斜靠的 1.5 倍以上，倒平的更长）', rest.shadow[0] > 1.5 && rest.shadow[1] > rest.shadow[0], JSON.stringify(rest.shadow));
    ok('倒完计数停在 0 并变红', rest.num === '0' && /229|23[0-9]/.test(rest.color), JSON.stringify({ num: rest.num, color: rest.color }));

    // 计数跟着倒下往下掉：每块开始倒，少一步
    const mid = await at(s.began[10] + 0.02, `return num.textContent;`);
    ok('倒到第 11 块时计数是 19', mid === '19', mid);

    // 镜头跟拍：正在开始倒的那块一直在画面里同一带（左右不出 30%–60%）
    let worst = { lo: 1, hi: 0 };
    for (let i = 3; i < 29; i += 2) {
      const x = await at(s.began[i] + 0.01, `const r = tiles[${i}].getBoundingClientRect(); return (r.left + r.right) / 2 / 1920;`);
      worst = { lo: Math.min(worst.lo, x), hi: Math.max(worst.hi, x) };
    }
    ok('镜头跟着倒下的地方走（正在倒的块停在画面 30%–60% 之间）', worst.lo > 0.3 && worst.hi < 0.6 && worst.hi - worst.lo < 0.08, JSON.stringify(worst));

    // 最后一块倒下（咚）在 D4 念完后 1 秒内：台词说完，整排正好倒完
    const d4 = await beat('D4');
    const d4End = d4.end - info.start;
    ok('整排倒完的“啪嗒”在 D4 念完后 1 秒内', thud > d4End - 0.5 && thud < d4End + 1, `啪嗒 ${thud.toFixed(2)} / D4 结束 ${d4End.toFixed(2)}`);
  } finally {
    await srv2.close();
  }
} finally {
  await browser.close();
}
done();
