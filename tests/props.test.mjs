// 回归测试：道具 Props.browser、Props.phone（部位、内容区位置、报错写法）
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
} finally {
  await browser.close();
  await srv.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
