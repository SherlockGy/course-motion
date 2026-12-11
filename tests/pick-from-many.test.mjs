// 回归测试：pickFromMany 标本——报错写法、关键时刻的状态、前后跳着定位结果一致、自己管镜头时不动镜头
// 用法：node tests/pick-from-many.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture } from './lib.mjs';

const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

try {
  const srv = await startServer(fixture('pick-from-many'));
  const { page, errors } = await openProject(browser, srv.url);
  ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));

  // ================= 报错写法 =================
  const E = await page.evaluate(() => window.__errs);
  const want = {
    noField: /pickFromMany.*缺少「field」/,
    noCards: /pickFromMany.*缺少「cards」/,
    noPickAt: /pickFromMany.*缺少「pickAt」/,
    countRange: /pickFromMany.*「count」要在 10 到 600 之间/,
    tooMany: /pickFromMany.*挑 4 个、一大片只有 10 个/,
    badItem: /pickFromMany.*「item」只能是/,
    pickEarly: /pickFromMany.*「pickAt」.*要在铺满之后/,
    markWindow: /pickFromMany.*「markAt」要在铺得差不多/,
    pickLen: /pickFromMany.*「pick」要和「cards」一样多（4 个），收到 2 个/,
    pickDup: /pickFromMany.*「pick」里有重复的序号/,
    pickRange: /pickFromMany.*「pick」里的 500 不是 0 到 119 之间的序号/,
    badTone: /pickFromMany.*「releaseTone」只能是/,
  };
  for (const [k, re] of Object.entries(want)) ok(`报错写清缺什么：${k}`, re.test(E[k] || ''), E[k] || '没报错');
  ok('报错时没往区域里放东西', (await page.evaluate(() => window.__spareKids)) === 0);

  const info = await page.evaluate(() => window.__cm.info().scenes.map((s) => s.start));
  const R = await page.evaluate(() => window.__r);
  const at = async (sc, t, fn) => { await seek(page, info[sc] + t); return page.evaluate(fn); };
  const helpers = `
    const op = (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(3); };
    const mx = (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform);`;
  const F = (body) => new Function(`${helpers} ${body}`);

  // ================= 场景 a：标本管镜头，at = 1 =================
  // at 之前：镜头还没切近景，信封还没落
  const a0 = await at(0, 0.3, F(`const t = window.__t.a; return { s: +mx(t.cam).a.toFixed(3), any: t.r.items.filter((e) => +e.style.opacity > 0.05).length };`));
  ok('at 之前镜头不动、一个都没落', Math.abs(a0.s - 1) < 0.01 && a0.any === 0, JSON.stringify(a0));
  const a1 = await at(0, 1.1, F(`const t = window.__t.a; return { s: +mx(t.cam).a.toFixed(3) };`));
  ok('at 时镜头切到近景（放大）', a1.s > 1.5, JSON.stringify(a1));
  const a2 = await at(0, 3.5, F(`const t = window.__t.a; return { n: t.r.bigNum.querySelector('b').textContent, all: t.r.items.every((e) => +e.style.opacity > 0.99), s: +mx(t.cam).a.toFixed(3) };`));
  ok('铺满后全部落下、大数字数到 120、镜头拉远', a2.n === '120' && a2.all && a2.s < 1.5, JSON.stringify(a2));
  const a3 = await at(0, 4.3, F(`const t = window.__t.a; const pk = new Set(t.r.picked); const rest = t.r.items.filter((e) => !pk.has(e));
    return { frame: op(t.r.frame), rest: +rest[0].style.opacity, pick: +t.r.picked[0].style.opacity };`));
  ok('框出后选框出来、其余变淡、被选的不淡', a3.frame > 0.95 && a3.rest < 0.7 && a3.pick > 0.99, JSON.stringify(a3));

  const landed = R.a.landed;
  ok('落位时间 = pickAt + 0.13×3 + 0.8', Math.abs(landed - (5 + 0.39 + 0.8)) < 0.01, `landed=${landed}`);
  const a4 = await at(0, landed + 0.7, F(`const t = window.__t.a; return {
    cards: t.cards.map((c) => { const m = mx(c); return [+m.m41.toFixed(1), +m.m42.toFixed(1), +m.a.toFixed(3)]; }),
    holes: t.r.picked.every((e) => e.classList.contains('is-hole')),
    small: op(t.r.smallNum), smallText: t.r.smallNum.querySelector('b').textContent, frame: op(t.r.frame) };`));
  ok('卡片落到原位、原大', a4.cards.every(([x, y, s]) => Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(s - 1) < 0.01), JSON.stringify(a4.cards));
  ok('飞走的留下虚线空位、小数字是 4、选框收起', a4.holes && a4.small > 0.95 && a4.smallText === '4' && a4.frame < 0.05, JSON.stringify(a4));

  const a5 = await at(0, R.a.released + 0.1, F(`const t = window.__t.a; const pk = new Set(t.r.picked);
    return { done: t.r.items.filter((e) => !pk.has(e)).every((e) => e.classList.contains('is-done')), holeStill: t.r.picked.every((e) => e.classList.contains('is-hole')) };`));
  ok('放手后剩下的全部变色、空位还在', a5.done && a5.holeStill, JSON.stringify(a5));

  const a6 = await at(0, R.a.contrasted + 0.2, F(`const t = window.__t.a; const css = getComputedStyle(document.documentElement);
    const rgb = (v) => { const d = document.createElement('i'); d.style.color = css.getPropertyValue(v).trim(); document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    return { small: getComputedStyle(t.r.smallNum).color, accent: rgb('--accent'), big: getComputedStyle(t.r.bigNum).color, ink4: rgb('--ink-4'),
      glide: +mx(t.cards[0]).m41.toFixed(1), frame: op(t.r.frame) };`));
  ok('同框：小数字变强调色、大数字退暗、空位重新框出', a6.small === a6.accent && a6.big === a6.ink4 && a6.frame > 0.95, JSON.stringify(a6));
  ok('同框：离得远的卡片整排靠拢', a6.glide > 200, `x=${a6.glide}`);

  // 前后跳着定位：先到后面，再回到前面，状态和第一次一样
  await at(0, R.a.contrasted + 1, () => 0);
  const back = await at(0, 4.3, F(`const t = window.__t.a; const pk = new Set(t.r.picked); const rest = t.r.items.filter((e) => !pk.has(e));
    return { frame: op(t.r.frame), rest: +rest[0].style.opacity, done: rest.some((e) => e.classList.contains('is-done')), hole: t.r.picked.some((e) => e.classList.contains('is-hole')),
      card: op(t.cards[0]), small: op(t.r.smallNum) };`));
  ok('倒回去定位：和第一次一样，没有留下后面的状态', back.frame > 0.95 && Math.abs(back.rest - a3.rest) < 0.01 && !back.done && !back.hole && back.card < 0.05 && back.small < 0.05, JSON.stringify(back));

  // 单位字号：拉到最远时也不小于 28px（屏幕上）
  const unit = await at(0, R.a.contrasted + 0.2, F(`const t = window.__t.a; const s = mx(t.cam).a;
    return [t.r.bigNum, t.r.smallNum].map((n) => +(parseFloat(getComputedStyle(n.querySelector('.u')).fontSize) * s * (n === t.r.smallNum ? mx(n).a : 1)).toFixed(1));`));
  ok('单位在最远机位也有 28px 以上', unit.every((v) => v >= 28), JSON.stringify(unit));

  // ================= 场景 b：自己管镜头，pick 指定，releaseTone bad =================
  const b0 = await at(1, R.b.released + 0.2, F(`const t = window.__t.b; const pk = new Set(t.r.picked);
    return { s: +mx(t.cam).a.toFixed(3), x: +mx(t.cam).m41.toFixed(1), bad: t.r.items.filter((e) => !pk.has(e)).every((e) => e.classList.contains('is-bad')),
      pickedIdx: t.r.picked.map((e) => t.r.items.indexOf(e)), unit: !!t.r.bigNum.querySelector('.u') };`));
  ok('camera: null 时镜头一直不动', b0.s === 1 && b0.x === 0, JSON.stringify(b0));
  ok('releaseTone bad：剩下的变红；pick 按给的序号', b0.bad && JSON.stringify(b0.pickedIdx) === '[0,10,59]', JSON.stringify(b0));
  ok('不给 unit 时不出单位', b0.unit === false);
  ok('没给 contrastAt 时 contrasted 是 null', R.b.contrasted === null && R.b.released != null, JSON.stringify(R.b));

  await srv.close();
} finally {
  await browser.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
