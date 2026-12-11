// 回归测试：标杆迁移的标本（lockFrame、morphInto、pressCompress）——报错写法、关键时刻的状态
// 用法：node tests/specimens-2.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture, specimenDemo } from './lib.mjs';

const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

try {
  const srv = await startServer(fixture('specimens-2'));
  const { page, errors } = await openProject(browser, srv.url);
  ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));

  // ================= 报错写法 =================
  const E = await page.evaluate(() => window.__errs);
  const want = {
    lfNoTarget: /lockFrame.*缺少「target」/,
    lfNoLock: /lockFrame.*缺少「lockAt」/,
    lfNoLabel: /lockFrame.*缺少「label」/,
    lfLen: /lockFrame.*「outside」有 2 个，「tryAt」有 1 个/,
    lfClose: /lockFrame.*离框太近或压在框上/,
    miNoTo: /morphInto.*缺少「to」/,
    miNoAt: /morphInto.*缺少「at」/,
    miSame: /morphInto.*两件分开的东西/,
    sheetRow: /Props\.sheet.*第 1 行有 2 格，表头有 3 列/,
    pcNoItems: /pressCompress.*缺少「items」/,
    pcNoAt: /pressCompress.*缺少「at」/,
    pcOldApi: /pressCompress.*「lose」「fold」「ratio」「foldAt」已经不用了.*lost/,
    pcNoSummary: /pressCompress.*缺少「summary」/,
    pcLostMissing: /pressCompress.*「lost」是「b」，但 summary 里没有.*标出的段：a/,
    pcOutside: /pressCompress.*「items」第 2 个.*不在「box」里面/,
    pcTooShort: /pressCompress.*从第一条上沿到最后一条下沿只有 76px/,
    pcLoseAtStr: /pressCompress.*「loseAt」.*收到：D3@看不清/,
    pcFocusAtStr: /pressCompress.*「focusAt」.*收到：D3@开头/,
    pcTooLong: /pressCompress.*「summary」太长：.*只有 \d+px，这行字要 \d+px/,
    pcLiftNoRoom: /pressCompress.*lift 为 false.*下面只剩 \d+px/,
    pcNoRoom: /pressCompress.*items 上方只留了 30px/,
  };
  for (const [k, re] of Object.entries(want)) ok(`报错写清缺什么：${k}`, re.test(E[k] || ''), E[k] || '没报错');

  const sc = await page.evaluate(() => window.__cm.info().scenes[0].start);
  const at = async (t, fn) => { await seek(page, sc + t); return page.evaluate(fn); };
  const op = 'const op = (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(3); };';
  const tx = 'const tx = (el) => +new DOMMatrixReadOnly(getComputedStyle(el).transform).m41.toFixed(1);';

  // ================= lockFrame =================
  const f0 = await at(1.4, new Function(`${op} return op(window.__t.lf.frame);`));
  const f1 = await at(2.1, new Function(`${op} const f = window.__t.lf.frame; return { o: op(f), s: +new DOMMatrixReadOnly(getComputedStyle(f).transform).a.toFixed(3), tag: op(window.__t.lf.tag) };`));
  ok('lockFrame 收紧前框不可见', f0 < 0.05, `opacity=${f0}`);
  ok('lockFrame 咬死后框到位、锁标签出来', f1.o > 0.95 && Math.abs(f1.s - 1) < 0.03 && f1.tag > 0.3, JSON.stringify(f1));
  // 左边 3.0 冲，3.32 撞上：x 往右移了；1 秒后回到原位
  const h = await at(3.32, new Function(`${tx} return tx(window.__t.left);`));
  const b = await at(4.3, new Function(`${tx} return tx(window.__t.left);`));
  ok('lockFrame 左边的往右冲到框沿', h > 150, `x=${h}`);
  ok('lockFrame 撞上后弹回原位', Math.abs(b) < 3, `x=${b}`);
  // 撞框点：冲到时右沿贴近框的左外沿（框左沿 = 页面左 - 14）
  const edge = await at(3.32, () => {
    const l = window.__t.left.getBoundingClientRect(); const f = window.__t.lf.frame.getBoundingClientRect();
    return +(f.left - l.right).toFixed(1);
  });
  ok('lockFrame 撞上时贴着框沿、不压进框', edge >= 0 && edge < 15, `间距=${edge}px（屏幕坐标）`);
  const n = await at(4.4, new Function(`${op} return { n: window.__t.lf.notes.map(op), t: window.__t.lf.notes.map((e) => e.textContent) };`));
  ok('lockFrame 弹回后下方红字出来，原因按顺序、缺省是“进不去”', n.n[0] > 0.9 && n.t[0] === '不行' && n.t[1] === '进不去', JSON.stringify(n));
  const r = await page.evaluate(() => window.__r);
  ok('lockFrame end 是最后一个弹回之后', Math.abs(r.lfEnd - (3.5 + 0.32 + 0.7)) < 0.01, `end=${r.lfEnd}`);

  // ================= morphInto =================
  const m1 = await at(8.4, new Function(`${op} const t = window.__t; return { to: op(t.tall), from: op(t.card), w: t.mi.shell.getBoundingClientRect().width };`));
  const m2 = await at(r.miEnd + 0.3, new Function(`${op} const t = window.__t; return { to: op(t.tall), from: op(t.card), shell: op(t.mi.shell) };`));
  const wA = await page.evaluate(() => window.__t.card.getBoundingClientRect().width);
  ok('morphInto 变形途中：新的还没出来，外壳宽度在两者之间', m1.to < 0.05 && m1.w < wA - 5, JSON.stringify(m1));
  ok('morphInto 落定后：新的在、旧的藏好、外壳退掉', m2.to > 0.95 && m2.from < 0.05 && m2.shell < 0.05, JSON.stringify(m2));
  // 外壳插在 to 前面：to 浮在外壳上面
  const order = await page.evaluate(() => { const s = window.__t.mi.shell; return s.nextElementSibling === window.__t.tall; });
  ok('morphInto 外壳叠在新东西下面', order);
  // 交接不穿帮：逐帧看，外壳和新东西同时可见的每一帧，两者外框必须重合（外壳还在变形时新东西就浮上来，会看到两层轮廓）
  let worst = { d: 0, t: null, both: 0 };
  for (let t = 8.2; t <= r.miEnd + 0.1; t += 1 / 60) {
    const f = await at(t, new Function(`${op} const t = window.__t; const a = t.mi.shell.getBoundingClientRect(); const b = t.tall.getBoundingClientRect();
      return { s: op(t.mi.shell), o: op(t.tall), d: Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.right - b.right), Math.abs(a.bottom - b.bottom)) };`));
    if (f.s > 0.02 && f.o > 0.02) { worst.both++; if (f.d > worst.d) worst = { ...worst, d: +f.d.toFixed(1), t: +t.toFixed(3) }; }
  }
  ok('morphInto 交接时外壳和新东西外框重合（逐帧，误差 ≤ 1.5px）', worst.both > 0 && worst.d <= 1.5, JSON.stringify(worst));

  // ================= pressCompress =================
  ok('pressCompress 压到底的时间 = at + 0.45 + 0.2 + 1.4', Math.abs(r.pcPressed - 14.05) < 0.01, `pressed=${r.pcPressed}`);
  ok('pressCompress 报错后 box 里不留压板层', r.pcLeftover === 0, `留下 ${r.pcLeftover} 个`);
  const pe = await at(4, new Function(`const t = window.__t; return t.rowsP.map((e) => +new DOMMatrixReadOnly(getComputedStyle(e).transform).d.toFixed(2));`));
  ok('pressCompress 报错的调用不给各条排动画（1 秒那几次报错后，4 秒时各条没被压扁）', pe.every((v) => v === 1), JSON.stringify(pe));
  const camScale = `const camScale = () => { const tf = getComputedStyle(window.__t.cam).transform; return tf === 'none' ? 1 : new DOMMatrixReadOnly(tf).a; };`;
  const p0 = await at(11.9, new Function(`${op} ${camScale} const t = window.__t; return { press: t.pc.press.querySelector('.cm-press').getBoundingClientRect().bottom, top: t.box.getBoundingClientRect().top, layer: op(t.pc.press), inBox: t.box.contains(t.pc.press), cam: camScale() };`));
  ok('pressCompress 落下前压板整块藏在容器上沿外', p0.press <= p0.top + 1, JSON.stringify(p0));
  ok('pressCompress 落下前压板层看不见（投影不会提前露出来）', p0.layer < 0.05, JSON.stringify(p0));
  ok('pressCompress 压板层放在 box 里面（box 退场时一起退场）', p0.inBox, JSON.stringify(p0));
  // 压到一半：字已经压没，摘要还没出来
  const pm = await at(13.6, new Function(`${op} const t = window.__t; const r0 = t.rowsP[0];
    return { sy: +new DOMMatrixReadOnly(getComputedStyle(r0).transform).d.toFixed(3), row: op(r0), sum: op(t.pc.summaryBar) };`));
  ok('pressCompress 压到一半：字已经压没，摘要还没出来', pm.sy < 0.7 && pm.row < 0.05 && pm.sum < 0.05, JSON.stringify(pm));
  // 压到底：三条（共 252px 高）压到摘要那么高（60 / 252），摘要条出现在整摞原来的下沿上
  const pd = await at(r.pcPressed + 0.4, new Function(`${op} const t = window.__t; const s = t.pc.summaryBar;
    return { sy: +new DOMMatrixReadOnly(getComputedStyle(t.rowsP[0]).transform).d.toFixed(3), rows: t.rowsP.map(op), sum: op(s), h: s.offsetHeight, bottom: s.offsetTop + s.offsetHeight };`));
  ok('pressCompress 压到底：整摞压到一行摘要那么高、全部淡掉，原地出现摘要条', Math.abs(pd.sy - 60 / 252) < 0.01 && pd.rows.every((v) => v < 0.05) && pd.sum > 0.9 && pd.h === 60 && pd.bottom === 532, JSON.stringify(pd));
  ok('pressCompress 返回 zone：摘要条那一行', r.pcZone && Math.abs(r.pcZone.h - 60) < 1 && Math.abs(r.pcZone.y + r.pcZone.h - 612) < 1, JSON.stringify(r.pcZone));
  ok('pressCompress 圈出的时间顺延到压板收回、推近到位之后', r.pcCrushAt >= r.pcPressed + 1.15 - 1e-6, `crushAt=${r.pcCrushAt} pressed=${r.pcPressed}`);
  const pf = await at(r.pcCrushAt, new Function(`${camScale} return camScale();`));
  ok('pressCompress 默认在圈出之前推近（镜头倍数变大）', pf > p0.cam * 1.2, `落下前 ${p0.cam.toFixed(2)}，圈出时 ${pf.toFixed(2)}`);
  // 圈出之前：看不清的那一段已经压扁，红圈、标签还没出来
  const pb = await at(r.pcCrushAt - 0.05, new Function(`${op} const t = window.__t; return { ring: op(t.pc.press.querySelector('.cm-lost-ring')), tag: op(t.pc.tag), lostSy: +new DOMMatrixReadOnly(getComputedStyle(t.pc.lostPart).transform).d.toFixed(2) };`));
  ok('pressCompress 摘要里那一段一出现就是压扁的，圈和标签到 loseAt 才出来', pb.lostSy < 0.5 && pb.ring < 0.05 && pb.tag < 0.05, JSON.stringify(pb));
  const p2 = await at(r.pcEnd + 0.2, new Function(`${op} const t = window.__t; const b = (e) => e.getBoundingClientRect();
    const s = b(t.pc.summaryBar); const g = b(t.pc.tag); const L = b(t.pc.lostPart); const ring = t.pc.press.querySelector('.cm-lost-ring'); const R = b(ring); const n = b(t.pc.tag.querySelector('i'));
    return { ring: op(ring), tag: op(t.pc.tag), text: t.pc.tag.textContent, above: g.bottom <= s.top, notch: Math.round((n.left + n.right) / 2 - (L.left + L.right) / 2),
      ringIn: R.left >= s.left && R.right <= s.right && R.top >= s.top && R.bottom <= s.bottom && R.left <= L.left && R.right >= L.right,
      pressY: gsap.getProperty(t.pc.press.querySelector('.cm-press'), 'y') };`));
  ok('pressCompress 圈出看不清的那一段：红圈套住它、在摘要条里面；“看不清了”在摘要条上方，小尖对准那一段', p2.ring > 0.9 && p2.tag > 0.9 && p2.text === '看不清了' && p2.above && Math.abs(p2.notch) <= 2 && p2.ringIn, JSON.stringify(p2));
  ok('pressCompress 压完压板收回去，整块藏在容器上沿外', p2.pressY <= -46, JSON.stringify(p2));

  // lift: false：压板停在摘要条上面，标签在摘要条下面、不压压板
  ok('pressCompress lift: false 时圈出不用等压板收回', Math.abs(r.pc2CrushAt - (r.pc2Pressed + 1.2)) < 0.01, `crushAt=${r.pc2CrushAt} pressed=${r.pc2Pressed}`);
  const pl = await at(r.pc2End + 0.2, new Function(`const t = window.__t; const b = (e) => e.getBoundingClientRect();
    const sum = b(t.pc2.summaryBar), tag = b(t.pc2.tag), plate = b(t.pc2.press.querySelector('.cm-press'));
    const hit = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
    return { below: tag.top >= sum.bottom, tagOverPlate: hit(tag, plate), plateOnSum: Math.abs(plate.bottom - sum.top) <= 3 };`));
  ok('pressCompress lift: false：压板停在摘要条上，“看不清了”在摘要条下面、不压压板', pl.below && !pl.tagOverPlate && pl.plateOnSum, JSON.stringify(pl));
  // 被压坏的那一段字本来就不让人读：放在普通容器里（不是界面道具）也不报字号错误
  const { issues } = await checkProject(srv.url);
  const small = issues.filter((i) => i.code === 'text_too_small' && /这一段/.test(i.msg));
  ok('pressCompress 普通容器里被压坏的那一段不报“字太小”', small.length === 0, small.map((i) => i.msg.slice(0, 60)).join(' | '));
  await srv.close();

  // ================= pressCompress 示范：聊天压成一行摘要 =================
  {
    const srv2 = await startServer(specimenDemo('press-compress'));
    const { page: pg, info } = await openProject(browser, srv2.url);
    await seek(pg, info.duration - 0.1);
    const g = await pg.evaluate(() => {
      const b = (e) => e.getBoundingClientRect();
      const hit = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
      const msgs = [...document.querySelectorAll('.p-win-msgs > .p-wmsg')];
      const sum = b(document.querySelector('.cm-press-summary'));
      const tag = b(document.querySelector('.cm-crush-tag'));
      return { shown: msgs.filter((e) => +getComputedStyle(e).opacity > 0.05).length, tagHitsSum: hit(tag, sum), text: document.querySelector('.cm-press-summary').textContent };
    });
    ok('pressCompress 示范：聊天全部压没，只剩一行摘要；标签不压摘要条', g.shown === 0 && !g.tagHitsSum && /只能用内部数据/.test(g.text), JSON.stringify(g));
    ok('pressCompress 示范：摘要概括了整段聊天，最新那件事（改结论）也在', /改结论/.test(g.text), g.text);
    await pg.close();
    await srv2.close();
  }
} finally {
  await browser.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
