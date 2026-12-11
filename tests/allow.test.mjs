// 回归测试：机检分两层（错误必须修、提醒可以写理由放行）与 S.allow
// 用法：node tests/allow.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject } from '../engine/cli/lib/browser.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { fixture } from './lib.mjs';

let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

const srv = await startServer(fixture('allow'));
try {
  // ================= 写错的放行 =================
  const browser = await launch();
  try {
    const { page } = await openProject(browser, srv.url);
    const E = await page.evaluate(() => window.__errs);
    const want = {
      unknown: /S\.allow 不认识「nope」。能放行的提醒有：.*text_dense/,
      must: /S\.allow\('text_too_small'\)：这一项是客观毛病.*不能放行/,
      short: /S\.allow\('text_dense'\) 要写明理由：为哪句台词、为什么/,
      noEl: /S\.allow\('text_distorted'\)：这一项按元素放行，给 \{ el/,
      timeEl: /S\.allow\('text_dense'\)：这一项按时间放行.*不给元素/,
      noWin: /S\.allow\('sfx_dense'\)：这一项按时间放行/,
      viaWin: /S\.allow\('element_cut'\)：这一项放行后整段有效/,
      noUntil: /S\.allow\('text_dense'\)：给了 at 也要给 until/,
    };
    for (const [k, re] of Object.entries(want)) ok(`报错写清怎么改：${k}`, re.test(E[k] || ''), E[k] || '没报错');
    const info = await page.evaluate(() => window.__cm.info());
    const tiers = info.checkCodes;
    ok('层级表：客观毛病 10 项、可以拒 15 项', Object.values(tiers).filter((c) => c.tier === 'must').length === 10 && Object.values(tiers).filter((c) => c.tier === 'may').length === 15);
    ok('可以拒的每项都写了放行方式和例子', Object.values(tiers).filter((c) => c.tier === 'may').every((c) => c.scope && c.eg));
    ok('经由旧声明放行：倾斜转成 S.declare', info.declares.some((d) => d.kind === 'tilt' && /吊牌/.test(d.reason)));
  } finally {
    await browser.close();
  }

  // ================= 机检结果 =================
  const { issues, allowed } = await checkProject(srv.url, { step: 0.25 });
  const has = (code, re, level) => issues.some((i) => i.code === code && (!re || re.test(i.msg)) && (!level || i.level === level));
  const al = (code, re) => allowed.some((a) => a.code === code && (!re || re.test(a.msg)));

  ok('压扁：放行的进放行列表、不算提醒', al('text_distorted', /压扁甲/) && !has('text_distorted', /压扁甲/));
  ok('压扁：没放行的照报提醒，提示里写了 S.allow', has('text_distorted', /压扁乙.*S\.allow\('text_distorted'/, 'warn'));
  ok('压扁：放行只盖住一部分时间的照报', has('text_distorted', /压扁丙/, 'warn') && !al('text_distorted', /压扁丙/));
  ok('字太多：L2 放行', allowed.some((a) => a.code === 'text_dense' && /多到看不完/.test(a.reason)));
  ok('字太多：L3 照报，提示里写了按台词放行', has('text_dense', /beat: '台词编号'/, 'warn'));
  const l4 = (await (async () => { const b = await launch(); try { const { page } = await openProject(b, srv.url); return await page.evaluate(() => window.__cm.info().beats.find((x) => x.id === 'L4').start); } finally { await b.close(); } })());
  ok('字太多：一直密到片尾的那段也报，字数报最多的那一刻', issues.some((i) => i.code === 'text_dense' && i.t >= l4 && +(i.msg.match(/最多时可读文字 (\d+) 字/) || [])[1] >= 60), issues.filter((i) => i.code === 'text_dense').map((i) => i.t + ' ' + i.msg.slice(0, 30)).join(' | '));
  ok('急转：折线图放行', al('line_sharp_turn'));
  ok('急转：指向线照报，提示分清指向线和折线图', has('line_sharp_turn', /指向、说明.*数据折线图的尖峰/, 'warn'));
  ok('画框：被切掉的字报“被画框切掉”提醒', has('text_out_of_frame', /被切掉的大字/, 'warn'));
  ok('画框：声明出画的不报', !has('text_out_of_frame', /冲出画面的字/));
  ok('画框：大半截在画外、边上露出一小截的也报，并说明是一小截', has('text_out_of_frame', /露一小截的字.*只在画框边上露出一小截/, 'warn'), issues.filter((i) => i.code === 'text_out_of_frame').map((i) => i.msg.slice(0, 40)).join(' | '));
  ok('画框：整段在画外的不报', !has('text_out_of_frame', /整段在画外/));
  ok('画框：排版框进画、字形还在画外的不报', !has('text_out_of_frame', /下沿外的字/));
  ok('画框：字顶真的露进画框的照样报', has('text_out_of_frame', /露出字顶的字.*只在画框边上露出一小截/, 'warn'));
  ok('画框：被容器裁掉大半的不算出画', !has('text_out_of_frame', /容器裁掉的字/));
  ok('字幕带：压到字幕带报错误', has('text_in_subtitle_band', /压到字幕带/, 'error'));
  ok('旧代码 text_out_of_safe 不再出现', !issues.some((i) => i.code === 'text_out_of_safe'));
  ok('倾斜：经由声明放行后不报', !has('text_tilted', /斜着的/));
  ok('每条报告的级别都按层级表定', issues.every((i) => i.level === 'error' || i.level === 'warn'));
} finally {
  await srv.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
