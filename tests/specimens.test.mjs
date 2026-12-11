// 回归测试：动效标本（specimens/）——合集加载、角色缺失和数量不一致的报错、时间保护、示范工程页面无报错
// 用法：node tests/specimens.test.mjs（全部跑：node tests/run.mjs）
import { startServer, SKILL_ROOT } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { fixture } from './lib.mjs';

// 标本清单按 specimens/ 下的目录生成（有 specimen.js 的才算），新加标本不用改测试；函数名是目录名的驼峰写法
const IDS = fs.readdirSync(path.join(SKILL_ROOT, 'specimens')).filter((d) => fs.existsSync(path.join(SKILL_ROOT, 'specimens', d, 'specimen.js'))).sort();
const FNS = IDS.map((id) => id.replace(/-(\w)/g, (_, c) => c.toUpperCase()));
const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

try {
  // ================= 合集 =================
  {
    const srv = await startServer(fixture('specimens'));
    const js = await (await fetch(`${srv.url}/cm/specimens/all.js`)).text();
    ok(`合集脚本里有公共部分和全部 ${IDS.length} 个标本`, js.includes('specimens/_shared.js') && IDS.every((id) => js.includes(`specimens/${id}/specimen.js`)));

    const { page, errors } = await openProject(browser, srv.url);
    ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));
    const fns = await page.evaluate(() => Object.keys(window.Specimens).filter((k) => typeof window.Specimens[k] === 'function'));
    ok(`window.Specimens 上有全部 ${FNS.length} 个标本函数`, FNS.every((f) => fns.includes(f)), fns.join(','));

    // ================= 报错写法 =================
    const E = await page.evaluate(() => window.__errs);
    const want = {
      zdNoTarget: /zoomDetail.*缺少「target」/,
      zdNoTime: /zoomDetail.*缺少「arriveAt」/,
      fbLen: /fillBlanks.*「slots」有 1 个，「values」有 2 个/,
      fbOwner: /fillBlanks.*需要「owner」/,
      ciCloseNoFrom: /collectIntoFile.*需要「from」/,
      saSame: /strikeAttempt.*不能和「typed」是同一个元素/,
      plLen: /pairLinks.*「leftRows」有 1 个，「rightRows」有 2 个/,
      plToneLen: /pairLinks.*「leftRows」有 1 个，「tone」有 2 个/,
      hrNoHtml: /hoverReveal.*缺少「html」/,
      vvNoText: /verdictVeil.*缺少「text」/,
    };
    for (const [k, re] of Object.entries(want)) ok(`报错写清缺什么：${k}`, re.test(E[k] || ''), E[k] || '没报错');

    // ================= 时间保护 =================
    // 返回值里有页面元素（如 badge），传不出页面，只取数值
    const R = await page.evaluate(() => JSON.parse(JSON.stringify(window.__r, (k, v) => (v instanceof Element ? undefined : v))));
    // zoomDetail：markAt 1.1 早于圈画完（1.0 + 0.55），刷底色推到 1.55，刷完 1.97
    ok('zoomDetail 刷底色等圈画完', near(R.zd.end, 1.97, 0.01), `end=${R.zd.end}`);

    // fillBlanks：徽章很早，章仍至少停 1.2 秒
    const stampOp = async (t) => { await seek(page, t); return page.evaluate(() => {
      const st = document.querySelector('.cm-stamp');
      let o = 1; for (let e = st; e && e !== document.body; e = e.parentElement) o *= +getComputedStyle(e).opacity; return +o.toFixed(3);
    }); };
    // 标本里用的是场景内时间，定位要加上场景起点
    const sc = await page.evaluate(() => window.__cm.info().scenes[0].start);
    const abs = (lt) => sc + lt;
    const o1 = await stampOp(abs(R.fbStampAt + 1.1));
    const o2 = await stampOp(abs(R.fbStampAt + 1.6));
    ok('fillBlanks 章盖下 1.1 秒时还在', o1 > 0.9, `opacity=${o1}`);
    ok('fillBlanks 章在交接后撤掉', o2 < 0.05, `opacity=${o2}`);

    // strikeAttempt：strikeAt 3.2 早于打完（4.0），划线等打完
    const strikeX = async (t) => { await seek(page, t); return page.evaluate(() => {
      // 只取输入框里的划线（填空改写也会画划线）
      const ln = window.__t.win.get('typed').querySelector('.cm-strike'); const m = new DOMMatrixReadOnly(getComputedStyle(ln).transform); return +m.a.toFixed(3);
    }); };
    const s1 = await strikeX(abs(3.6));
    const s2 = await strikeX(abs(R.saTypeEnd + 0.4));
    ok('strikeAttempt 没打完不划', s1 < 0.01, `scaleX=${s1}`);
    ok('strikeAttempt 打完后划掉', s2 > 0.99, `scaleX=${s2}`);

    // zoomDetail until：收起前圈在、字是红的；收起后圈淡掉、字变回原色
    ok('zoomDetail 返回圈的元素', R.zd2HasCircle === true);
    const zdState = async (t) => { await seek(page, abs(t)); return page.evaluate(() => {
      const el = window.__t.win.get('k2');
      return { circle: +getComputedStyle(window.__t.zd2Circle).opacity, color: getComputedStyle(el).color,
        base: getComputedStyle(el.parentElement).color, mk: getComputedStyle(el).getPropertyValue('--mk-o').trim() };
    }); };
    const z1 = await zdState(7.8);
    const z2 = await zdState(8.6);
    ok('zoomDetail 收起前圈在、字变色', z1.circle > 0.9 && z1.color !== z1.base, JSON.stringify(z1));
    ok('zoomDetail until 后圈淡掉、底色退掉、字变回原色', z2.circle < 0.05 && z2.color === z2.base && +z2.mk < 0.05, JSON.stringify(z2));

    // pairLinks 按行语气：两条线颜色不同，分别是 bad 和 good
    await seek(page, abs(10));
    const lc = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const want = ['bad', 'good'].map((k) => root.getPropertyValue('--' + k).trim());
      const got = window.__t.plLinks.map((svg) => getComputedStyle(svg.querySelector('path')).stroke);
      return { want, got };
    });
    ok('pairLinks 按行给 tone：两条线颜色不同', lc.got.length === 2 && lc.got[0] !== lc.got[1], JSON.stringify(lc));
    await srv.close();
  }

  // ================= 示范工程 =================
  for (const id of IDS) {
    const dir = path.join(SKILL_ROOT, 'specimens', id, 'demo');
    const srv = await startServer(dir);
    const { page, errors } = await openProject(browser, srv.url);
    ok(`示范工程 ${id} 页面没有报错`, errors.length === 0, errors.join(' | '));
    await page.close();
    await srv.close();
    const meta = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'specimens', id, 'meta.json'), 'utf8'));
    ok(`标本 ${id} 的索引字段齐全、样片在`, ['title', 'idea', 'call', 'shapes', 'signals', 'carriers', 'fits', 'not_fits'].every((k) => meta[k]) &&
      ['preview.mp4', 'preview-sheet.png', 'preview-key.png'].every((f) => fs.existsSync(path.join(SKILL_ROOT, 'specimens', id, f))));
  }
} finally {
  await browser.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
