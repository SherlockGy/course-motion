// 回归测试：第 2 轮（邮件道具、S.tip、S.circle、聚光三种纱）+ 模板 mail-phishing-clues 的关键几何
// 用法：node tests/mail.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { fixture, template } from './lib.mjs';

const browser = await launch();
let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

// 页面里用的量具：尖角尖端（屏幕坐标）、元素屏幕框、镜头缩放
const TOOLS = () => {
  window.__m = {
    scr: (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; },
    apex: (tip) => {
      const T = tip.__cmTip;
      const p = T.ptr.querySelector('path');
      const m = p.getScreenCTM();
      return { x: m.a * T.apex.x + m.c * T.apex.y + m.e, y: m.b * T.apex.x + m.d * T.apex.y + m.f, side: T.side, gap: T.gap };
    },
    camScale: (el) => { const cam = el.closest('.cm-camera'); return cam.getBoundingClientRect().width / cam.offsetWidth; },
  };
};

// 尖角是否正好贴在目标边外 gap 处、横向落在目标范围内（容差按屏幕像素）
const apexCheck = (a, t, s, tol = 1.2) => {
  const wantY = a.side === 'below' ? t.b + a.gap * s : t.y - a.gap * s;
  return { dy: Math.abs(a.y - wantY), inX: a.x >= t.x - tol && a.x <= t.r + tol, pass: Math.abs(a.y - wantY) <= tol && a.x >= t.x - tol && a.x <= t.r + tol };
};

try {
  // ================= 单元场景 =================
  {
    const srv = await startServer(fixture('mail'));
    const { page, errors } = await openProject(browser, srv.url);
    ok('单元场景页面没有报错', errors.length === 0, errors.join(' | '));
    await page.evaluate(TOOLS);
    const E = await page.evaluate(() => window.__errs);

    // 邮件道具
    await seek(page, 1.2);
    const mail = await page.evaluate(() => {
      const m = window.__t.mail;
      return {
        parts: Array.from(m.querySelectorAll('[data-part]')).map((e) => e.dataset.part),
        meta: m.get('meta').textContent.trim(), addr: m.get('addr').textContent, bad: m.get('bad').textContent, word: m.get('word').textContent,
      };
    });
    ok('邮件部位齐全（主题、发件人、头像、名字、地址、时间、正文、按钮、{{}} 部位）', ['toolbar', 'subject', 'sender', 'avatar', 'name', 'addr', 'meta', 'body', 'btn:回复', 'bad', 'word'].every((p) => mail.parts.includes(p)), mail.parts.join(','));
    ok('不传收件人时只显示时间', mail.meta === '今天 09:12', mail.meta);
    ok('地址部位不含尖括号、{{}} 部位取到的是那一个字符', mail.addr === 'a@b1.com' && mail.bad === '1', `${mail.addr} / ${mail.bad}`);
    ok('取不存在的部位报错并列出可用部位', /没有部位「不存在的部位」/.test(E.mailNoPart || '') && /可用的部位：.*subject/.test(E.mailNoPart || ''), E.mailNoPart);
    ok('不传 link 时没有 link 部位（报错）', !!E.mailNoLink);

    // 提示气泡
    const tips = await page.evaluate(() => {
      const { scr, apex, camScale } = window.__m;
      const one = (tip, target) => ({ a: apex(tip), t: scr(target), b: scr(tip), s: camScale(tip) });
      return {
        auto: one(window.__t.tipAuto, document.getElementById('low')),
        edge: one(window.__t.tipEdge, document.getElementById('edge')),
        icon: { ...one(window.__t.tipIcon, document.getElementById('ic')), ico: !!window.__t.tipIcon.querySelector('.cm-tip-ico svg'), part: window.__t.tipIcon.get('part').textContent, color: getComputedStyle(window.__t.tipIcon.querySelector('.cm-tip-ico')).color },
      };
    });
    ok('auto：目标靠底部时气泡翻到上方', tips.auto.a.side === 'above' && tips.auto.b.b <= tips.auto.t.y, `side=${tips.auto.a.side}`);
    for (const k of ['auto', 'edge', 'icon']) {
      const c = apexCheck(tips[k].a, tips[k].t, tips[k].s);
      ok(`${k} 气泡尖角贴在目标边外 gap 处、横向落在目标上`, c.pass, `dy=${c.dy.toFixed(2)} inX=${c.inX}`);
    }
    ok('靠左边的气泡往里收：不出画框（左边距 ≥ 24）', tips.edge.b.x >= 23.5, `left=${tips.edge.b.x.toFixed(1)}`);
    ok('气泡图标渲染出来、按语气着色（good = 绿）', tips.icon.ico && /rgb\(\s*\d+,\s*1[2-9]\d|rgb\(\s*\d+,\s*\d{3}/.test(tips.icon.color), tips.icon.color);
    ok('气泡里的 {{}} 部位能取到', tips.icon.part === '部位');
    ok('place 写错报错', /place 只能是/.test(E.tipBadPlace || ''), E.tipBadPlace);
    ok('目标贴边、尖角对不到时报错', /尖角对不到目标/.test(E.tipCantReach || ''), E.tipCantReach);
    await seek(page, 2.6);
    const gone = await page.evaluate(() => +getComputedStyle(window.__t.tipIcon).opacity);
    ok('until 之后气泡收起', gone < 0.02, `opacity=${gone}`);

    // 聚光三种纱
    await seek(page, 1.0);
    const light = await page.evaluate(() => {
      const sp = window.__t.spotLight;
      const veil = sp.querySelector(':scope > rect');
      return { op: +getComputedStyle(sp).opacity, fill: veil.getAttribute('fill'), holes: sp.querySelectorAll('mask g rect').length, filter: !!sp.querySelector('filter feGaussianBlur'), over: sp.hasAttribute('data-cm-over') };
    });
    ok('默认白纱：显示中、白色、挖 1 个洞、边缘羽化、声明有意覆盖', light.op > 0.98 && /255,\s*255,\s*255/.test(light.fill) && light.holes === 1 && light.filter && light.over, JSON.stringify(light));
    await seek(page, 2.0);
    const dim = await page.evaluate(() => {
      const sp = window.__t.spotDim;
      const veil = sp.querySelector(':scope > rect');
      return { op: +getComputedStyle(sp).opacity, opLight: +getComputedStyle(window.__t.spotLight).opacity, fill: veil.getAttribute('fill'), holes: sp.querySelectorAll('mask rect[fill="#000"]').length, filter: !!sp.querySelector('filter') };
    });
    ok('旧写法 dim：压暗、挖 2 个洞、feather 0 不加模糊', dim.op > 0.98 && /^rgba\(\s*(1[0-9]|[0-9]|2[0-9])\s*,/.test(dim.fill) && dim.holes === 2 && !dim.filter, JSON.stringify(dim));
    ok('前一个聚光的 until 生效（白纱已退）', dim.opLight < 0.02, `opacity=${dim.opLight}`);
    ok('找不到目标时报错', /找不到目标/.test(E.spotNone || ''), E.spotNone);

    // 手绘圈
    await seek(page, 1.5);
    const circ = await page.evaluate(() => {
      const { scr } = window.__m;
      const enc = (c, t) => { const a = scr(c.querySelector('path')); const b = scr(t); return { a, b, pass: a.x <= b.x && a.y <= b.y && a.r >= b.r && a.b >= b.b }; };
      return { small: enc(window.__t.circleSmall, document.getElementById('dot')), word: enc(window.__t.circleWord, window.__t.mail.get('word')) };
    });
    ok('小目标的圈不小于最小半径（宽 ≥ 32、高 ≥ 28）', circ.small.a.w >= 31 && circ.small.a.h >= 27, `${circ.small.a.w.toFixed(1)}×${circ.small.a.h.toFixed(1)}`);
    ok('圈的外接框包住目标（小目标、正文里的词）', circ.small.pass && circ.word.pass);
    await srv.close?.();
  }

  // ================= 模板 mail-phishing-clues =================
  {
    const srv = await startServer(template('mail-phishing-clues'));
    const { page, errors } = await openProject(browser, srv.url);
    ok('模板页面没有报错', errors.length === 0, errors.join(' | '));
    await page.evaluate(TOOLS);
    const at = (t) => page.evaluate((tt) => CM.t ? null : tt, t);
    void at;

    // L02：圈住被换掉的字符
    await seek(page, 9.0);
    const flaw = await page.evaluate(() => {
      const { scr } = window.__m;
      const c = document.querySelector('.cm-circle path');
      const f = document.querySelector('[data-part="flaw"]');
      const a = scr(c);
      const b = scr(f);
      return { text: f.textContent, pass: a.x <= b.x && a.y <= b.y && a.r >= b.r && a.b >= b.b, a, b };
    });
    ok('L02 圈住的是字符「0」，圈包住它', flaw.text === '0' && flaw.pass, `圈 ${flaw.a.w.toFixed(0)}×${flaw.a.h.toFixed(0)}，字 ${flaw.b.w.toFixed(0)}×${flaw.b.h.toFixed(0)}`);

    // L03：悬停提示的尖角在推近后的镜头里仍贴着链接
    await seek(page, 13.8);
    const hov = await page.evaluate(() => {
      const { scr, apex, camScale } = window.__m;
      const tip = document.querySelector('.cm-tip');
      return { a: apex(tip), t: scr(document.querySelector('[data-part="link"]')), s: camScale(tip), domain: tip.get('domain').textContent, op: +getComputedStyle(tip).opacity };
    });
    const hc = apexCheck(hov.a, hov.t, hov.s, 1.5);
    ok('L03 悬停提示显示中、尖角贴着链接（镜头 1.7 倍下）', hov.op > 0.98 && hc.pass, `dy=${hc.dy.toFixed(2)} 缩放=${hov.s.toFixed(2)}`);
    ok('L03 真实网址里标出的域名部位', hov.domain === 'xingyun-pay.top', hov.domain);

    // L04：白纱挖出的三个洞对准发件人地址、链接、悬停提示
    await seek(page, 16.6);
    const spot = await page.evaluate(() => {
      const { scr } = window.__m;
      const sp = document.querySelector('.cm-spot');
      // 遮罩里的图形不参与渲染，getBoundingClientRect 恒为 0：用坐标变换矩阵把洞的矩形换到屏幕上
      const m = sp.getScreenCTM();
      const holes = Array.from(sp.querySelectorAll('mask g rect')).map((r) => {
        const x = +r.getAttribute('x'), y = +r.getAttribute('y'), w = +r.getAttribute('width'), h = +r.getAttribute('height');
        const x0 = m.a * x + m.e, y0 = m.d * y + m.f;
        return { x: x0, y: y0, r: x0 + m.a * w, b: y0 + m.d * h };
      });
      const targets = [document.querySelector('[data-part="addr"]'), document.querySelector('[data-part="link"]'), document.querySelector('.cm-tip')].map(scr);
      return { op: +getComputedStyle(sp).opacity, n: holes.length, ok: targets.every((t, i) => holes[i].x <= t.x && holes[i].y <= t.y && holes[i].r >= t.r && holes[i].b >= t.b) };
    });
    ok('L04 白纱显示中、3 个洞各自包住地址、链接、悬停提示', spot.op > 0.98 && spot.n === 3 && spot.ok, JSON.stringify(spot));

    // L05：确认气泡尖角贴着“报告钓鱼”按钮，且不压印章
    await seek(page, 22.4);
    const fin = await page.evaluate(() => {
      const { scr, apex, camScale } = window.__m;
      const tips = Array.from(document.querySelectorAll('.cm-tip')).filter((t) => +getComputedStyle(t).opacity > 0.5);
      const tip = tips[0];
      const btn = document.querySelector('[data-part="btn:报告钓鱼"]');
      const stamp = scr(document.querySelector('.cm-stamp'));
      const b = scr(tip);
      const apart = b.r < stamp.x || stamp.r < b.x || b.b < stamp.y || stamp.b < b.y;
      return { n: tips.length, a: apex(tip), t: scr(btn), s: camScale(tip), text: tip.textContent.trim(), apart, spot: +getComputedStyle(document.querySelector('.cm-spot')).opacity };
    });
    const fc = apexCheck(fin.a, fin.t, fin.s, 1.5);
    ok('L05 只剩一个气泡：“已上报”的确认（悬停提示已收起）', fin.n === 1 && /已上报/.test(fin.text), `${fin.n} 个：${fin.text}`);
    ok('L05 确认气泡尖角贴着“报告钓鱼”按钮', fc.pass, `dy=${fc.dy.toFixed(2)}`);
    ok('L05 确认气泡和印章不相交', fin.apart);
    ok('L05 白纱已退', fin.spot < 0.02, `opacity=${fin.spot}`);
    await srv.close?.();
  }
} finally {
  await browser.close();
}
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
