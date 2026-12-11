// 回归测试：第 3 步第 1 轮新增的载体道具和呈现动作（在 prompt-add-context 模板的副本上跑）
// 用法：node tests/carrier.test.mjs [工程目录]（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { template } from './lib.mjs';

const dir = process.argv[2] || template('prompt-add-context');
const srv = await startServer(dir);
const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

try {
  const { page } = await openProject(browser, srv.url);
  const at = async (t, fn, arg) => { await seek(page, t); return page.evaluate(fn, arg); };
  const T = (ref) => page.evaluate((r) => CM.absTime(r), ref);

  // ---------- 先撑开再落入 ----------
  const insAt = await T('L03@四样');
  const lineState = () => {
    const ls = Array.from(document.querySelectorAll('.p-prompt-line'));
    const send = document.querySelector('.p-prompt-send').getBoundingClientRect();
    const cam = document.querySelector('#prompt .cm-camera');
    const s = gsap.getProperty(cam, 'scale');
    return { h: ls.map((e) => e.offsetHeight), sendY: send.top / s, op: ls.map((e) => +getComputedStyle(e.children[0]).opacity) };
  };
  const before = await at(insAt - 0.05, lineState);
  const after = await at(insAt + 1.6, lineState);
  ok('insert 开始前四行都收起（高 0）', before.h.every((h) => h === 0), JSON.stringify(before.h));
  ok('insert 结束后四行恢复原高 76', after.h.every((h) => h === 76), JSON.stringify(after.h));
  ok('insert 结束后内容不透明', after.op.every((o) => o > 0.99), JSON.stringify(after.op));
  const back = await at(insAt - 0.05, lineState);
  ok('insert 往回跳后又收起', back.h.every((h) => h === 0), JSON.stringify(back.h));
  const mid = await at(insAt + 0.17, lineState);
  ok('insert 第一行撑开途中：空位已开、内容未落', mid.h[0] > 0 && mid.h[0] < 76 && mid.h[1] === 0, `h0=${mid.h[0]} h1=${mid.h[1]} op0=${mid.op[0]}`);

  // ---------- 荧光笔标记 ----------
  const markState = () => Array.from(document.querySelectorAll('.p-doc-val .is-blank')).map((e) => +getComputedStyle(e).getPropertyValue('--mk'));
  const m0 = await at((await T('L02@你是谁')) - 0.2, markState);
  const m1 = await at((await T('L02@你是谁')) + 0.6, markState);
  ok('mark 标记前为 0', m0.every((v) => v === 0), JSON.stringify(m0));
  ok('mark 只刷开念到的第一项', Math.abs(m1[0] - 1) < 0.01 && m1.slice(1).every((v) => v === 0), JSON.stringify(m1.map((v) => +v.toFixed(2))));

  // ---------- 原地改写（在 flex 行里 inline-grid 会被算成 grid，两者都算叠放） ----------
  const rwState = () => Array.from(document.querySelectorAll('.p-doc-val.cm-rw')).map((v) => {
    const o = v.querySelector('.cm-rw-old');
    const n = v.querySelector('.cm-rw-new');
    return { dx: Math.round(n.getBoundingClientRect().left - o.getBoundingClientRect().left), oldOp: +getComputedStyle(o).opacity, newOp: +getComputedStyle(n).opacity, disp: getComputedStyle(v).display };
  });
  const rwDone = await at(16.6, rwState);
  ok('rewrite 新旧内容左对齐叠在同一格（不并排）', rwDone.every((r) => Math.abs(r.dx) <= 1 && /grid/.test(r.disp)), JSON.stringify(rwDone.map((r) => [r.dx, r.disp])));
  ok('rewrite 结束后旧内容透明、新内容不透明', rwDone.every((r) => r.oldOp < 0.01 && r.newOp > 0.99));
  const rwBack = await at(12.0, rwState);
  ok('rewrite 往回跳后旧内容回来、新内容隐藏', rwBack.every((r) => r.oldOp > 0.99 && r.newOp < 0.01), JSON.stringify(rwBack.map((r) => [r.oldOp, r.newOp])));

  // ---------- 印章：不压字、倾斜已声明 ----------
  const stampState = () => {
    const st = document.querySelector('.cm-stamp');
    const r = st.getBoundingClientRect();
    const doc = st.parentElement;
    const hits = [];
    const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!n.nodeValue.trim() || st.contains(n)) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const t of rg.getClientRects()) if (t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top) hits.push(n.nodeValue.trim());
    }
    return { hits, tilt: st.getAttribute('data-cm-tilt'), op: +getComputedStyle(st).opacity, rot: +gsap.getProperty(st, 'rotation') };
  };
  const stp = await at(5.0, stampState);
  ok('stamp 落定后可见、不压任何字', stp.op > 0.99 && stp.hits.length === 0, `压到：${stp.hits.join('、') || '无'}`);
  ok('stamp 自带倾斜且已声明', stp.rot === -8 && !!stp.tilt, `rot=${stp.rot} 声明=${stp.tilt}`);

  // ---------- 徽章：骑在右上角、不旋转、不压字 ----------
  const badgeState = () => {
    const b = document.querySelector('.cm-badge');
    const r = b.getBoundingClientRect();
    const d = b.parentElement.getBoundingClientRect();
    return { op: +getComputedStyle(b).opacity, rot: +gsap.getProperty(b, 'rotation'), sc: +gsap.getProperty(b, 'scale'), onCorner: r.top < d.top && r.bottom > d.top && r.right > d.right && r.left < d.right };
  };
  const bd = await at(17.6, badgeState);
  const bdMid = await at(16.5, badgeState);
  ok('badge 弹出途中不透明度不回落（只有缩放回弹）', bdMid.op > 0.99, `op=${bdMid.op} scale=${bdMid.sc}`);
  ok('badge 弹出后不透明、原大、不旋转', bd.op > 0.99 && Math.abs(bd.sc - 1) < 0.01 && bd.rot === 0, JSON.stringify(bd));
  ok('badge 骑在目标右上角', bd.onCorner);

  // ---------- 道具部位 ----------
  const partErr = await page.evaluate(() => { try { document.querySelector('.p-doc').get('不存在'); return null; } catch (e) { return e.message; } });
  ok('部位名写错时报错并列出可用部位', !!partErr && partErr.includes('可用的部位') && partErr.includes('value:预算'), partErr?.slice(0, 80));
} finally {
  await browser.close();
  await srv.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exitCode = fail ? 1 : 0;
