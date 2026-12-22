// 机检：按固定间隔采样，检查观众能否读到、读完、看得出重点，以及压字、骑线、出画、倾斜、构图偏移这些硬伤。
// 只报告可量化的问题；“好不好看”交给四道测试和人审。
// 报告分两层（层级表在 engine/runtime/cm.js 的 CHECK_CODES）：
//   错误：客观毛病，任何剧本都不需要，必须修；
//   提醒：默认做法的建议，剧本确实需要时用 S.allow(代码, 范围, '为哪句台词、为什么') 放行（旧写法 S.declare、S.hold 等价），
//         放行的项不算提醒，cm check 单独列出理由给人看。
// 维护的人加新检查：先在 CHECK_CODES 里归层（判断标准：有没有哪句台词会需要这种画面，想得出合理例子的归“可以拒”），
// 可以拒的要给出放行办法并在提示里写出来；表里没有的代码，这里会直接报错
import { launch, openProject, seek } from './browser.mjs';
import { beatRange } from './part.mjs';

// 透明度低于这个值视为“基本看不见”，所有检查都忽略；高于它的文字至少要检查有没有被画框切掉
const FAINT = 0.1;
// 透明度不低于这个值才算“观众会去读的文字”，参与字号、密度、停留时长检查
const READABLE = 0.35;
// 状态持续不到这么久的不报（入场缩放、飞行途中、落地压扁等过渡瞬间）
const MIN_SPAN = 0.4;
// 静止分两档（秒）：完全不动（和交付前 media-tools 体检的“真死帧”同一标准）超过 2.5 秒就提醒；
// 有一点点动（慢推、轻微漂移）但几乎不变的，超过 5 秒才提醒
export const STATIC_DEAD = 2.5;
export const STATIC_NEAR = 5;
// 判静止的像素口径，cm check 和 cm sheet 读视频文件（engine/cli/lib/video.mjs）共用：
// 只看字幕带以上（上面 930/1080），缩成 w×h 的缩略图比相邻两帧
//   完全不动：只看 band 这一段高度（避开顶部和字幕带），任一颜色通道差超过 deadDelta 的像素占比低于 deadArea
//   几乎不变：灰度差超过 nearDelta 的像素占比低于 nearArea
export const STILL_PIX = { w: 192, h: 93, clipH: 930, band: [0.08, 0.84], deadDelta: 6, deadArea: 0.0005, nearDelta: 10, nearArea: 0.004 };
// 构图偏移持续这么久才报（秒）：短暂的偏移通常是在等后面的元素进场
const THIN_SHARE = 0.36; // 内容的高不到字幕带以上的这个比例，算只占一条
const THIN_SPAN = 2.5; // 停这么久才提示（秒）
const COMPOSITION_SPAN = 1.5;

// 在页面里执行的采样函数：返回当前时刻所有“观众可见文字”的信息、被画框切掉一部分的元素、互相压盖的小标签
function probe(FAINT, READABLE, now) {
  const W = 1920;
  const H = 1080;
  const subBand = 1080 - 150;
  // 正在显示的字幕条（没有字幕时为空）
  const subEl = document.querySelector('#cm-subs .cm-sub');
  const subRect = subEl && subEl.textContent.trim() ? subEl.getBoundingClientRect() : null;

  // 给每个元素一个稳定编号，跨采样点追踪同一个元素（文字内容可能在变，例如滚动数字、打字）
  if (!window.__cmIds) { window.__cmIds = new WeakMap(); window.__cmIdSeq = 0; }
  const idOf = (el) => {
    let id = window.__cmIds.get(el);
    if (!id) { id = ++window.__cmIdSeq; window.__cmIds.set(el, id); }
    return id;
  };

  const visibleOpacity = (el) => {
    let o = 1;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
      o *= parseFloat(cs.opacity);
      // S.closeup 用滤镜把旁边的东西收走
      const f = /opacity\(([\d.]+)(%?)\)/.exec(cs.filter);
      if (f) o *= parseFloat(f[1]) / (f[2] ? 100 : 1);
    }
    return o;
  };

  // 正在拍特写：被拍的那件东西（和它里面、外面的）伸出画框是正常的，不算被切掉
  const shots = (window.CM?.state?.closeups || []).filter((c) => now >= c.from - 1e-6 && now <= c.to + 1e-6);
  const inShot = (e) => shots.some((c) => c.els.some((s) => e.contains(s) || s.contains(e)));

  // 颜色的不透明度和亮度（计算样式里的颜色是 rgb() / rgba()）
  const colorAlpha = (c) => {
    if (!c || c === 'transparent') return 0;
    const m = c.match(/[\d.]+/g);
    if (!m) return 1;
    return m.length >= 4 ? +m[3] : 1;
  };
  const lumOf = (c) => {
    const m = (c || '').match(/[\d.]+/g);
    return m && m.length >= 3 ? 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] : 245;
  };

  // svg 里真正画出东西的图形
  const SVG_SHAPES = /^(path|rect|circle|ellipse|line|polyline|polygon|text|image|use)$/;

  // 元素在这个点上有没有画东西：有背景色或背景图、是图片视频画布、是 svg 图形、或者它自己的文字正好在这个点上。
  // 透明的容器（例如还没显字的遮罩外框）、svg 根元素不算（svg 里画出来的图形会单独出现在命中列表里）
  const paintsAt = (h, x, y) => {
    const tag = h.tagName.toLowerCase();
    if (h instanceof SVGElement) return SVG_SHAPES.test(tag);
    const cs = getComputedStyle(h);
    if (colorAlpha(cs.backgroundColor) > 0.05) return true;
    if (cs.backgroundImage !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none')) return true;
    if (/^(img|video|canvas|iframe)$/.test(tag)) return true;
    for (const c of h.childNodes) {
      if (c.nodeType !== 3 || !c.nodeValue.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(c);
      for (const rr of rg.getClientRects()) if (x >= rr.left && x <= rr.right && y >= rr.top && y <= rr.bottom) return true;
    }
    return false;
  };

  // 元素的简短描述，用在“被谁挡住”的报告里
  const describe = (el) => {
    let name = el.tagName.toLowerCase();
    if (el.id) name = '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) name = '.' + el.className.trim().split(/\s+/).join('.');
    const t = (el.textContent || '').replace(/\s+/g, '').slice(0, 12);
    return t ? `${name}「${t}」` : name;
  };

  // 某一点上盖在文字上面的元素：从上往下看，跳过几乎透明的、不画东西的、声明为有意压盖的；
  // 先碰到文字自己或它的祖先 = 没被盖住
  const coverAt = (el, x, y) => {
    for (const h of document.elementsFromPoint(x, y)) {
      if (h === el || el.contains(h) || h.contains(el)) return null;
      if (h.closest('[data-cm-over]')) continue;
      if (visibleOpacity(h) < FAINT || !paintsAt(h, x, y)) continue;
      return h;
    }
    return null;
  };

  // 字压字：从上往下看，最上面画东西的是一段没底色的字，而且它和被查的字之间没有任何带底色的东西隔开
  // （卡片、标签带着底色飞过时，底色先把下面的字盖住了，那是“被盖住”，不是两层字叠在一起）
  const textAt = (h, x, y) => {
    for (const c of h.childNodes) {
      if (c.nodeType !== 3 || !c.nodeValue.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(c);
      for (const rr of rg.getClientRects()) if (x >= rr.left && x <= rr.right && y >= rr.top && y <= rr.bottom) return true;
    }
    return false;
  };
  const glyphAt = (el, x, y) => {
    let glyph = null;
    for (const h of document.elementsFromPoint(x, y)) {
      if (h === el || el.contains(h) || h.contains(el)) return glyph;
      if (h.closest('[data-cm-over]') || visibleOpacity(h) < FAINT) continue;
      if (h instanceof SVGElement) { if (SVG_SHAPES.test(h.tagName.toLowerCase())) return null; continue; }
      const cs = getComputedStyle(h);
      const solid = colorAlpha(cs.backgroundColor) > 0.05 || cs.backgroundImage !== 'none' || /^(img|video|canvas|iframe)$/i.test(h.tagName);
      if (solid) return null;
      if (!glyph && textAt(h, x, y)) glyph = h;
    }
    return null;
  };

  // 当前显示中的场景里的全部元素
  const scenes = Array.from(document.querySelectorAll('#cm-scenes > .cm-scene')).filter((s) => s.style.visibility !== 'hidden');
  const all = scenes.flatMap((s) => Array.from(s.querySelectorAll('*')));

  // ---------- 看得见的边线：有边框的边、底色和背后明显不同或带阴影的盒子的四条边、svg 里描边的矩形和直线 ----------
  const bgLumUnder = (e) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p).backgroundColor;
      if (colorAlpha(c) >= 0.25) return lumOf(c);
    }
    return 245; // 引擎背景是浅色
  };
  const segs = [];
  for (const e of all) {
    if (e.closest('[data-cm-over]')) continue; // 声明为有意压盖的（例如划掉文字的线）不算骑线
    if (visibleOpacity(e) < FAINT) continue; // 看不见的元素，它的边也看不见
    const tag = e.tagName.toLowerCase();
    if (e instanceof SVGElement) {
      if (tag !== 'rect' && tag !== 'line') continue;
      const cs = getComputedStyle(e);
      if (cs.stroke === 'none' || colorAlpha(cs.stroke) < 0.25 || !(parseFloat(cs.strokeWidth) > 0)) continue;
      const r = e.getBoundingClientRect();
      if (tag === 'line') {
        if (r.height < 3) segs.push({ e, svg: true, o: 'h', at: (r.top + r.bottom) / 2, a: r.left, b: r.right, side: 'line' });
        else if (r.width < 3) segs.push({ e, svg: true, o: 'v', at: (r.left + r.right) / 2, a: r.top, b: r.bottom, side: 'line' });
        continue;
      }
      segs.push({ e, svg: true, o: 'h', at: r.top, a: r.left, b: r.right, side: 'top' }, { e, svg: true, o: 'h', at: r.bottom, a: r.left, b: r.right, side: 'bottom' });
      segs.push({ e, svg: true, o: 'v', at: r.left, a: r.top, b: r.bottom, side: 'left' }, { e, svg: true, o: 'v', at: r.right, a: r.top, b: r.bottom, side: 'right' });
      continue;
    }
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.display === 'inline') continue; // 行内元素的外接框不是一条线
    const r = e.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) continue;
    if (r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;
    // 自身旋转过的元素，外接框不是它真正的边
    if (cs.transform && cs.transform !== 'none') {
      const m = new DOMMatrixReadOnly(cs.transform);
      if (Math.abs(Math.atan2(m.b, m.a)) > 0.02) continue;
    }
    const filled = cs.boxShadow !== 'none' || (colorAlpha(cs.backgroundColor) >= 0.25 && Math.abs(lumOf(cs.backgroundColor) - bgLumUnder(e)) >= 10);
    const on = (S) => filled || (parseFloat(cs[`border${S}Width`]) >= 1 && cs[`border${S}Style`] !== 'none' && colorAlpha(cs[`border${S}Color`]) >= 0.25);
    if (on('Top')) segs.push({ e, o: 'h', at: r.top, a: r.left, b: r.right, side: 'top' });
    if (on('Bottom')) segs.push({ e, o: 'h', at: r.bottom, a: r.left, b: r.right, side: 'bottom' });
    if (on('Left')) segs.push({ e, o: 'v', at: r.left, a: r.top, b: r.bottom, side: 'left' });
    if (on('Right')) segs.push({ e, o: 'v', at: r.right, a: r.top, b: r.bottom, side: 'right' });
  }

  // 文字是否骑在某条边线上，且这条线在交点处确实看得见。返回 { by, own } 或 null
  const edgeCross = (el, V) => {
    const w = V.right - V.left;
    const h = V.bottom - V.top;
    if (w < 4 || h < 4) return null;
    for (const s of segs) {
      const E = s.e;
      if (E === el || el.contains(E)) continue;
      const own = E.contains(el);
      let px;
      let py;
      if (s.o === 'h') {
        // 别的元素的边：线进了字框就算（字框比笔画上下各高约 12%，线落在这里不是穿过笔画就是贴着笔画顶、底，看起来都是骑线）。
        // 文字自己容器的边：线要落在字框中间 76%，即从笔画上穿过才算（容器内边距小是另一回事，不在这里管）
        const m = own ? 0.12 : 0.02;
        if (!(s.at > V.top + m * h && s.at < V.bottom - m * h)) continue;
        const lo = Math.max(s.a, V.left);
        const hi = Math.min(s.b, V.right);
        if (hi - lo < 0.3 * w) continue;
        px = (lo + hi) / 2;
        py = s.at;
      } else {
        if (!(s.at > V.left + 4 && s.at < V.right - 4)) continue;
        const lo = Math.max(s.a, V.top);
        const hi = Math.min(s.b, V.bottom);
        if (hi - lo < 0.6 * h) continue;
        px = s.at;
        py = (lo + hi) / 2;
      }

      // 衬在字下面的色块（荧光笔式的高亮条）：和字差不多宽、不比字高多少，不算骑线
      const er = E.getBoundingClientRect();
      const coverX = Math.max(0, Math.min(er.right, V.right) - Math.max(er.left, V.left));
      if (!E.contains(el) && coverX >= 0.8 * w && er.height <= 1.5 * h) continue;

      // 文字自己或它和这条线之间的祖先带底色：是“标签压在边框上”的做法，底色盖住了线，不算骑线
      let masked = false;
      for (let p = el; p && !(own ? p === E : p.contains(E)); p = p.parentElement) {
        if (colorAlpha(getComputedStyle(p).backgroundColor) >= 0.5) { masked = true; break; }
      }
      if (masked) continue;

      // 这条线在交点处要真的看得见：从交点往线的内侧挪一点，最上面画东西的元素应当就是它
      if (!own) {
        const d = s.svg || s.side === 'line' ? 0 : 1.5;
        const ix = s.side === 'left' ? px + d : s.side === 'right' ? px - d : px;
        const iy = s.side === 'top' ? py + d : s.side === 'bottom' ? py - d : py;
        let seen = false;
        for (const hh of document.elementsFromPoint(ix, iy)) {
          if (hh === el || el.contains(hh)) continue;
          if (hh === E || E.contains(hh)) { seen = true; break; }
          if (hh.contains(el)) continue;
          if (visibleOpacity(hh) < FAINT || !paintsAt(hh, ix, iy)) continue;
          break; // 别的元素盖住了这条线
        }
        if (!seen) continue;
      }
      // touch：线没从笔画中间穿过，只是贴着笔画顶或底
      const touch = s.o === 'h' && !(s.at > V.top + 0.12 * h && s.at < V.bottom - 0.12 * h);
      return { by: describe(E), own, touch };
    }
    return null;
  };

  // ---------- 文字 ----------
  // 元素里有没有不属于界面小字的文字（结果按元素缓存）
  const readableCache = new Map();
  const hasReadableText = (root) => {
    if (readableCache.has(root)) return readableCache.get(root);
    let found = false;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let tn;
    while (!found && (tn = w.nextNode())) {
      if (!tn.nodeValue.trim()) continue;
      const pe = tn.parentElement;
      const ua = pe.closest('[data-cm-ui]');
      const ra = pe.closest('[data-cm-read]');
      if (!ua || (ra && ua.contains(ra))) found = true;
    }
    readableCache.set(root, found);
    return found;
  };
  // 作者写了理由放行的提醒：元素（或它的祖先）被 S.allow 点名，且此刻在放行的时间段里。返回 { 代码: 理由 }
  const allowList = window.CM?.state?.allows || [];
  const allowOf = (el, codes) => {
    const o = {};
    for (const a of allowList) {
      if (!a.el || !codes.includes(a.code) || !a.el.contains(el)) continue;
      if (a.from != null && (now < a.from - 1e-6 || now > a.to + 1e-6)) continue;
      o[a.code] = a.reason;
    }
    return o;
  };
  // 此刻在时间窗口内的必读声明（动作指着的字）
  const activeReads = (window.CM?.state?.reads || []).filter((p) => p.from != null && now >= p.from - 1e-6 && now <= p.to + 1e-6);
  const texts = [];
  // 字形的上下沿：文字的排版框比字形高，上下各有一段空白（字体行高减实际字形）。
  // 用画布量这段文字实际的字形高度，把排版框上下各收掉这一段；sy 是纵向累计缩放
  const inkCtx = document.createElement('canvas').getContext('2d');
  const inkBox = (el, txt, r, sy) => {
    const cs = getComputedStyle(el);
    inkCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = inkCtx.measureText(txt);
    const top = Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * sy;
    const bottom = Math.max(0, m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * sy;
    return { left: r.left, right: r.right, top: r.top + top, bottom: r.bottom - bottom };
  };
  const walker = document.createTreeWalker(document.getElementById('cm-scenes'), NodeFilter.SHOW_TEXT);
  const seen = new Set();
  let n;
  while ((n = walker.nextNode())) {
    const txt = n.nodeValue.replace(/\s+/g, '');
    if (!txt) continue;
    const el = n.parentElement;
    if (seen.has(el)) continue;
    seen.add(el);

    // 道具内部的小字（界面复刻）声明为 data-cm-ui，不要求可读，但计入密度。
    // 界面里又声明了必读（data-cm-read 比 data-cm-ui 更近）的，按必读算
    const uiAnc = el.closest('[data-cm-ui]');
    const readAnc = el.closest('[data-cm-read]');
    const ui = !!uiAnc && !(readAnc && uiAnc.contains(readAnc));
    // 此刻被动作指着（刷底色、圈出、划掉、连线、提示气泡）：界面小字这段时间也要查字号。
    // 被指的元素里已经有非界面的字（作者指定给人读的部分，例如文档行的值）时，只查那部分，键名这类界面标签不查
    const pointed = ui ? activeReads.find((p) => p.el.contains(el) && !hasReadableText(p.el)) : null;
    const op = visibleOpacity(el);
    if (op < FAINT) continue;

    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const r = rects.map((x) => ({ left: x.left, top: x.top, right: x.right, bottom: x.bottom })).reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }));
    if (r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;

    // 有效字号 = 计算字号 × 祖先累计缩放；横向、纵向分开算（scaleY 展开时字会被压扁）。同时累计旋转角度
    const fs = parseFloat(getComputedStyle(el).fontSize);
    let sx = 1;
    let sy = 1;
    let ang = 0;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const tf = getComputedStyle(e).transform;
      if (tf && tf !== 'none') {
        const m = new DOMMatrixReadOnly(tf);
        sx *= Math.hypot(m.a, m.b);
        sy *= Math.hypot(m.c, m.d);
        ang += Math.atan2(m.b, m.a);
      }
    }

    // 文字有没有被裁掉或挡住：遮罩显字中途、被容器裁掉、中心出画、被别的可见元素盖住
    let clip = null;
    let coveredBy = null;
    let overBy = null;
    let overN = 0;
    let glyphBy = null;
    let vis = { ...r };
    // inner 只算容器的裁切，不算画框（#cm-frame 也是 overflow: hidden）：用来分清“被容器裁掉”和“被画框切掉”
    let inner = { ...r };
    const cut2 = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const b = e.getBoundingClientRect();
        vis = cut2(vis, b);
        if (e.id !== 'cm-frame') inner = cut2(inner, b);
      }
    }
    const area = (x) => Math.max(0, x.right - x.left) * Math.max(0, x.bottom - x.top);
    const cx = (vis.left + vis.right) / 2;
    const cy = (vis.top + vis.bottom) / 2;
    if (area(vis) < 0.5 * area(r)) clip = 'mask';
    else if (cx < 0 || cx > W || cy < 0 || cy > H) clip = 'offscreen';
    else {
      // 沿文字中线取左、中、右三个点看有没有被盖住：中点被盖住算整段被挡，任何一点被盖住算压字
      const xs = [0.2, 0.5, 0.8].map((f) => vis.left + (vis.right - vis.left) * f);
      const hits = xs.map((x) => coverAt(el, x, cy));
      if (hits[1]) { clip = 'covered'; coveredBy = describe(hits[1]); }
      const first = hits.find(Boolean);
      if (first) { overBy = describe(first); overN = hits.filter(Boolean).length; }
      for (let i = 0; i < xs.length && !glyphBy; i++) if (hits[i]) { const g = glyphAt(el, xs[i], cy); if (g) glyphBy = describe(g); }
    }

    // 画框边上只露出一小截：容器没裁它，是画框把大半截切掉了（例如推近后左边缘露出半个“%”）。
    // 这一小截读不了，不算可读字（clipped 照旧为真），但看得见，出画检查要报。
    // 上下方向按字形算：排版框进画几像素时，进来的可能只是字形上下的空白
    let sliver = false;
    if ((clip === 'mask' || clip === 'offscreen') && area(inner) >= 0.5 * area(r)) {
      const v = cut2(vis, inkBox(el, txt, r, sy));
      sliver = v.right - v.left >= 2 && v.bottom - v.top >= 2;
    }
    texts.push({
      id: idOf(el),
      text: txt.slice(0, 40), chars: txt.length,
      effX: Math.round(fs * sx), effY: Math.round(fs * sy), eff: Math.round(fs * Math.min(sx, sy)),
      ui, read: !!readAnc, rolling: !!el.closest('[data-cm-rolling]'),
      // 指着它的动作、被指的元素（报告按被指的元素合并：一行字常拆成几个文字节点）
      pointedBy: pointed ? pointed.by : null, pointedKey: pointed ? idOf(pointed.el) : null,
      pointedText: pointed ? pointed.el.textContent.replace(/\s+/g, '').slice(0, 30) : null,
      op: +op.toFixed(2), clipped: !!clip, clip, sliver, coveredBy, overBy, overN, glyphBy,
      // 倾斜角（度）；声明过有意倾斜的记为 null
      rot: el.closest('[data-cm-tilt]') ? null : +((ang * 180) / Math.PI).toFixed(1),
      edge: clip ? null : edgeCross(el, vis),
      box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
      // 整段在画框里；在画框里但压到底部字幕带；在声明过有意伸出画框的元素里
      inFrame: r.left >= 0 && r.right <= W && r.top >= 0 && r.bottom <= H,
      inBand: r.bottom > subBand,
      bleed: !!el.closest('[data-cm-bleed]') || (shots.length > 0 && inShot(el)),
      allow: allowOf(el, ['text_distorted', 'text_on_edge', 'text_too_brief']),
      // 和正在显示的字幕条（深色底那一块，不是整条字幕带）相交
      underSub: !!subRect && r.right > subRect.left && r.left < subRect.right && r.bottom > subRect.top && r.top < subRect.bottom,
    });
  }

  // ---------- 被画框切掉一部分的元素（卡片、窗口、图片这类画出东西的盒子） ----------
  // 只靠渐变画出来的底纹（光晕、扫光）不算物件，不参与“被切掉”的判断
  const paintsBox = (e, cs) => {
    if (/^(img|video|canvas|svg)$/.test(e.tagName.toLowerCase())) return true;
    if (colorAlpha(cs.backgroundColor) >= 0.25 || cs.boxShadow !== 'none') return true;
    return ['Top', 'Right', 'Bottom', 'Left'].some((S) => parseFloat(cs[`border${S}Width`]) >= 1 && cs[`border${S}Style`] !== 'none' && colorAlpha(cs[`border${S}Color`]) >= 0.25);
  };
  const hasOwnText = (e) => Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.nodeValue.trim());
  const crossing = new Set();
  const cand = [];
  for (const e of all) {
    if (e instanceof SVGElement && e.tagName.toLowerCase() !== 'svg') continue;
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || !paintsBox(e, cs)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) continue;
    const ix = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0));
    const iy = Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
    const frac = (ix * iy) / (r.width * r.height);
    if (frac <= 0.001 || frac >= 0.999) continue;
    // 先被外层裁掉（滚动列表、窗口内容区），露出来的那块完整在画里：不是画框切的
    let vis = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    let masked = false;
    for (let p = e.parentElement; p && p.id !== 'cm-scenes'; p = p.parentElement) {
      const o = getComputedStyle(p);
      if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
      const q = p.getBoundingClientRect();
      if (q.left <= 0 && q.top <= 0 && q.right >= W && q.bottom >= H) continue; // 整个画面大小的容器不算裁切
      vis = { l: Math.max(vis.l, q.left), t: Math.max(vis.t, q.top), r: Math.min(vis.r, q.right), b: Math.min(vis.b, q.bottom) };
      masked = true;
    }
    if (masked && (vis.r <= vis.l || vis.b <= vis.t || (vis.l >= -1 && vis.t >= -1 && vis.r <= W + 1 && vis.b <= H + 1))) continue;
    // 盖满整个画面的底板不算“跨画框的容器”，否则它里面的元素永远不报
    const coversFrame = r.left <= 0 && r.top <= 0 && r.right >= W && r.bottom >= H;
    if (!coversFrame) crossing.add(e);
    // 露在画里的部分：占元素不到一成，但面积有画面的 0.5%（约 100×100）以上，也是看得见的一块（推近时画角露出的卡片一角）
    const shown = ix * iy;
    if ((frac < 0.1 && shown < 0.005 * W * H) || frac > 0.9) continue;
    if (r.width > 0.9 * W || r.height > 0.9 * H) continue; // 比画面还大，只能裁切
    if (r.width * r.height < 4000) continue;
    if (e.closest('[data-cm-ui], [data-cm-bleed]') || inShot(e)) continue; // 界面复刻内部、声明过有意出血的、特写拍的那件不报
    if (hasOwnText(e)) continue; // 直接带字的由“文字出画”那一项报
    cand.push({ e, r, frac });
  }
  const cuts = [];
  for (const c of cand) {
    // 外层容器已经跨画框：只看外层（放大镜头里窗口内部的元素被切到是正常的）
    let outer = false;
    for (let p = c.e.parentElement; p && p.id !== 'cm-scenes'; p = p.parentElement) if (crossing.has(p)) { outer = true; break; }
    if (outer) continue;
    const op = visibleOpacity(c.e);
    if (op < FAINT) continue;
    cuts.push({ id: idOf(c.e), desc: describe(c.e), inside: Math.round(c.frac * 100), op: +op.toFixed(2), box: [Math.round(c.r.left), Math.round(c.r.top), Math.round(c.r.right), Math.round(c.r.bottom)] });
  }

  // ---------- 徽章、印章压到别的标签的字 ----------
  // 盒子露在外面的部分：被 overflow 不是 visible 的祖先容器裁掉的不算（例如对话区顶上滚出去的旧消息）
  const shownRect = (e, r) => {
    let v = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (pcs.overflow === 'visible' && pcs.overflowX === 'visible' && pcs.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      v = { left: Math.max(v.left, b.left), top: Math.max(v.top, b.top), right: Math.min(v.right, b.right), bottom: Math.min(v.bottom, b.bottom) };
    }
    return v;
  };
  // ---------- 卡片、面板的下半截伸到字幕条底下 ----------
  // 只看正在显示的字幕条；底边出画的、特写拍的那件不算。外层已经报了，里面的不再报
  const underSubs = [];
  if (subRect) {
    const hit = [];
    const offBottom = []; // 底边出画的大东西：它里面的也不算
    for (const e of all) {
      if (e instanceof SVGElement) continue; // 画线用的透明层不是一件东西
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || !paintsBox(e, cs)) continue;
      const full = e.getBoundingClientRect();
      const v = shownRect(e, full); // 被滚动区裁掉、看不见的部分不算
      const r = { ...v, width: v.right - v.left, height: v.bottom - v.top };
      if (r.width < 60 || r.height < 40) continue;
      if (offBottom.some((o) => o.contains(e))) continue;
      if (r.bottom > H - 10) offBottom.push(e);
      if (r.bottom > H - 10) continue; // 底边已经出画：推近后的大窗口、铺到底的背景，字幕浮在上面是正常的
      if (Math.min(r.bottom, subRect.bottom) - subRect.top < 8) continue;
      if (Math.min(r.right, subRect.right) - Math.max(r.left, subRect.left) < 40 || r.top >= subRect.bottom) continue;
      if (inShot(e) || e.matches('.cm-svg, .cm-spot') || visibleOpacity(e) < READABLE) continue;
      hit.push({ e, r });
    }
    for (const h of hit) {
      if (hit.some((o) => o.e !== h.e && o.e.contains(h.e))) continue;
      underSubs.push({ id: idOf(h.e), desc: describe(h.e), over: Math.round(h.r.bottom - subRect.top), allow: allowOf(h.e, ['box_under_subtitle']), box: [Math.round(h.r.left), Math.round(h.r.top), Math.round(h.r.right), Math.round(h.r.bottom)] });
    }
  }

  // 小盒子：自带底色或边框、不大（宽不超过 520、高不超过 160）。上面的小盒子和下面的小盒子外框重叠，
  // 并且碰到或贴近（四分之一字高以内）下面那个盒子里的字，算压字。
  // 徽章压在卡片或标签的角上、离字远的不算；下面的盒子里没有字的不算（例如文件插进槽位）
  const smalls = [];
  for (const e of all) {
    if (e instanceof SVGElement || e.closest('[data-cm-over]')) continue;
    const cs = getComputedStyle(e);
    if (cs.display === 'none') continue;
    const solid = colorAlpha(cs.backgroundColor) >= 0.25
      || ['Top', 'Right', 'Bottom', 'Left'].some((S) => parseFloat(cs[`border${S}Width`]) >= 1 && cs[`border${S}Style`] !== 'none' && colorAlpha(cs[`border${S}Color`]) >= 0.25);
    if (!solid) continue;
    const r0 = e.getBoundingClientRect();
    if (r0.width < 8 || r0.height < 8 || r0.width > 520 || r0.height > 160) continue;
    const r = shownRect(e, r0);
    if (r.right - r.left < 4 || r.bottom - r.top < 4) continue; // 整个被裁掉了
    if (r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;
    if (visibleOpacity(e) < READABLE) continue;
    smalls.push({ e, r, hasText: !!(e.textContent || '').trim() });
  }
  // 盒子里看得见的字的外接框
  const textRects = (box) => {
    const out = [];
    const tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let tn;
    while ((tn = tw.nextNode())) {
      const txt = tn.nodeValue.replace(/\s+/g, '');
      if (!txt || visibleOpacity(tn.parentElement) < READABLE) continue;
      const rg = document.createRange();
      rg.selectNodeContents(tn);
      for (const rr of rg.getClientRects()) if (rr.width > 1 && rr.height > 1) out.push({ r: rr, txt });
    }
    return out;
  };
  const overlaps = [];
  for (let i = 0; i < smalls.length; i++) {
    for (let j = i + 1; j < smalls.length; j++) {
      const a = smalls[i];
      const b = smalls[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      if (!a.hasText && !b.hasText) continue;
      const left = Math.max(a.r.left, b.r.left);
      const right = Math.min(a.r.right, b.r.right);
      const top = Math.max(a.r.top, b.r.top);
      const bottom = Math.min(a.r.bottom, b.r.bottom);
      if (right - left < 4 || bottom - top < 4) continue;
      // 谁在上面：重叠区中心点从上往下先碰到谁
      let upper = a;
      let lower = b;
      for (const h of document.elementsFromPoint((left + right) / 2, (top + bottom) / 2)) {
        if (h === a.e || a.e.contains(h)) break;
        if (h === b.e || b.e.contains(h)) { upper = b; lower = a; break; }
      }
      // 上面的盒子离下面盒子里的字多近（重叠算 0）
      let hit = null;
      for (const { r: tr0, txt } of textRects(lower.e)) {
        // 字被裁掉的那部分看不见，只拿露出来的部分比
        const tr = { left: Math.max(tr0.left, lower.r.left), top: Math.max(tr0.top, lower.r.top), right: Math.min(tr0.right, lower.r.right), bottom: Math.min(tr0.bottom, lower.r.bottom), height: tr0.height };
        if (tr.right - tr.left < 2 || tr.bottom - tr.top < 2) continue;
        const dx = Math.max(0, tr.left - upper.r.right, upper.r.left - tr.right);
        const dy = Math.max(0, tr.top - upper.r.bottom, upper.r.top - tr.bottom);
        if (Math.max(dx, dy) <= 0.25 * tr.height) { hit = txt; break; }
      }
      if (!hit) continue;
      overlaps.push({ id: `${idOf(a.e)}-${idOf(b.e)}`, upper: describe(upper.e), lower: describe(lower.e), text: hit.slice(0, 12), box: [Math.round(left), Math.round(top), Math.round(right), Math.round(bottom)] });
    }
  }

  // ---------- 连线 ----------
  // S.connect 画的线：重新按当前画面量两端元素，核对线头还贴在元素边上；端点圆、箭头还在线头上、箭头朝向和进箭头的那截线一致。
  // 手画的描边线（path / polyline / line）：线上有没有超过 100° 的急转（锐角、发卡弯）；线头附近的小圆点有没有对准线头。
  // 坐标统一换成屏幕像素再比，误差按镜头缩放折回镜头层像素
  const lines = [];
  const toScr = (el, x, y) => { const m = el.getScreenCTM(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }; };
  const ctmScale = (el) => { const m = el.getScreenCTM(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1; };
  const gap2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const degOf = (p, q) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
  const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  for (const svg of document.querySelectorAll('svg.cm-link')) {
    const L = svg.__cmLink;
    if (!L || visibleOpacity(svg) < FAINT) continue;
    const cam = svg.closest('.cm-camera') || svg.parentElement;
    const cr = cam.getBoundingClientRect();
    const s = cr.width / (cam.offsetWidth || cr.width) || 1;
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - cr.left) / s, y: (r.top - cr.top) / s, w: r.width / s, h: r.height / s }; };
    // 还没画出来的线不查：描线偏移不小于线长 = 一点都没画，端点圆、箭头也都还没出来
    const p = L.parts.path;
    const len = p.getTotalLength();
    const drawn = (parseFloat(getComputedStyle(p).strokeDashoffset) || 0) < len - 0.5;
    const shown = [...L.parts.dots, ...L.parts.heads].some((x) => visibleOpacity(x) >= FAINT);
    if (!drawn && !shown) continue;
    const probs = [];
    if (window.CM && CM.linkAnchor) {
      [['起点', L.from, L.A], ['终点', L.to, L.B]].forEach(([which, end, drawn]) => {
        if (!end.el) return;
        const now = CM.linkAnchor(end, L.gap, rect);
        const off = gap2(now, drawn);
        if (off > 4) probs.push({ kind: 'detached', which, off: Math.round(off), what: `${which}脱开了 ${describe(end.el)} 约 ${Math.round(off)}px（元素在线画好后移动或缩放了）` });
      });
    }
    const ends = [p.getPointAtLength(0), p.getPointAtLength(len)].map((q) => toScr(p, q.x, q.y));
    const AB = [toScr(svg, L.A.x, L.A.y), toScr(svg, L.B.x, L.B.y)];
    for (const c of L.parts.dots) {
      if (visibleOpacity(c) < FAINT) continue;
      const cc = toScr(c, +c.getAttribute('cx'), +c.getAttribute('cy'));
      const off = Math.min(gap2(cc, ends[0]), gap2(cc, ends[1])) / s;
      if (off > 1.5) probs.push({ kind: 'dot', off: Math.round(off), what: `端点圆点偏离线头约 ${Math.round(off)}px（圆点上另加了位移或缩放）` });
    }
    for (const h of L.parts.heads) {
      if (visibleOpacity(h) < FAINT) continue;
      const tip = toScr(h, 0, 0);
      const back = toScr(h, -10, 0);
      const atStart = gap2(tip, AB[0]) < gap2(tip, AB[1]);
      const off = gap2(tip, atStart ? AB[0] : AB[1]) / s;
      // 进箭头的那截线：末端 12 个单位的走向
      const a = p.getPointAtLength(atStart ? Math.min(12, len) : Math.max(0, len - 12));
      const b = atStart ? p.getPointAtLength(0) : p.getPointAtLength(len);
      const lineDeg = degOf(toScr(p, a.x, a.y), toScr(p, b.x, b.y));
      const dDeg = angDiff(degOf(back, tip), lineDeg);
      if (off > 1.5) probs.push({ kind: 'head', off: Math.round(off), what: `箭头尖端偏离端点约 ${Math.round(off)}px` });
      if (dDeg > 3) probs.push({ kind: 'headDir', off: Math.round(dDeg), what: `箭头朝向和进箭头的那截线差 ${Math.round(dDeg)}°` });
    }
    probs.forEach((x) => lines.push({ id: `${idOf(svg)}-${x.kind}-${x.which || ''}`, code: 'link_detached', desc: L.name, v: x.off, what: x.what }));
  }
  // S.circle 的圈：还套在目标上；目标已经看不见了，圈也要收掉
  for (const svg of document.querySelectorAll('svg.cm-circle')) {
    const C = svg.__cmCircle;
    if (!C || visibleOpacity(svg) < FAINT) continue;
    if ((parseFloat(getComputedStyle(C.path).strokeDashoffset) || 0) >= C.path.getTotalLength() - 0.5) continue; // 还没画出来
    const name = `S.circle 圈出 ${describe(C.target)}`;
    if (visibleOpacity(C.target) < FAINT) { lines.push({ id: `${idOf(svg)}-gone`, code: 'link_detached', desc: name, v: 0, what: '还留在画面上，圈住的东西已经看不见了' }); continue; }
    const tr = C.target.getBoundingClientRect();
    const now = toScr(svg, C.cx, C.cy);
    const off = Math.hypot(now.x - (tr.left + tr.width / 2), now.y - (tr.top + tr.height / 2)) / ctmScale(svg);
    if (off > 8) lines.push({ id: `${idOf(svg)}-circle`, code: 'link_detached', desc: name, v: Math.round(off), what: `没套住目标，偏了约 ${Math.round(off)}px（目标在画圈前后移动过）` });
  }
  // S.tip 的提示气泡：尖端要落在目标的横向范围内、离目标边 gap 处
  for (const b of document.querySelectorAll('.cm-tip')) {
    const tp = b.__cmTip;
    if (!tp || visibleOpacity(b) < FAINT) continue;
    const cam = b.closest('.cm-camera') || b.parentElement;
    const cr = cam.getBoundingClientRect();
    const s = cr.width / (cam.offsetWidth || cr.width) || 1;
    const tr = tp.target.getBoundingClientRect();
    const r = { x: (tr.left - cr.left) / s, y: (tr.top - cr.top) / s, w: tr.width / s, h: tr.height / s };
    const a = toScr(tp.ptr.querySelector('path'), tp.apex.x, tp.apex.y);
    const ax = (a.x - cr.left) / s;
    const ay = (a.y - cr.top) / s;
    const wantY = tp.side === 'below' ? r.y + r.h + tp.gap : r.y - tp.gap;
    const dx = ax < r.x ? r.x - ax : ax > r.x + r.w ? ax - (r.x + r.w) : 0;
    const off = Math.hypot(dx, ay - wantY);
    if (off > 3) lines.push({ id: `${idOf(b)}-tip`, code: 'link_detached', desc: tp.name, v: Math.round(off), what: `尖角脱开目标约 ${Math.round(off)}px（目标在气泡出现后移动或缩放了）` });
  }
  for (const e of all) {
    const tag = e.tagName.toLowerCase();
    if (!(e instanceof SVGElement) || !/^(path|polyline|line)$/.test(tag) || e.closest('.cm-link')) continue;
    const cs = getComputedStyle(e);
    if (cs.stroke === 'none' || colorAlpha(cs.stroke) < 0.25 || !(parseFloat(cs.strokeWidth) > 0)) continue;
    if (tag !== 'line' && cs.fill !== 'none' && colorAlpha(cs.fill) > 0.05) continue; // 填色的图形（图标、箭头三角）不算线
    const br = e.getBoundingClientRect();
    if (Math.max(br.width, br.height) < 60) continue; // 图标里的小笔画不算
    if (br.right < 0 || br.left > W || br.bottom < 0 || br.top > H) continue;
    if (visibleOpacity(e) < FAINT) continue;
    const len = e.getTotalLength();
    if (!(len > 0)) continue;
    const sf = ctmScale(e);
    const step = Math.max(1.5, len / 600);
    const pts = [];
    for (let d = 0; d <= len; d += step) { const q = e.getPointAtLength(d); pts.push(toScr(e, q.x, q.y)); }
    const ends = [pts[0], toScr(e, e.getPointAtLength(len).x, e.getPointAtLength(len).y)];

    // 急转：每个点前后各取约 12 屏幕像素，比较进出方向；子路径之间的跳跃处断开
    const k = Math.max(1, Math.round(12 / (step * sf)));
    let worst = { deg: 0 };
    for (let i = k; i < pts.length - k; i++) {
      let jump = false;
      for (let j = i - k; j < i + k; j++) if (gap2(pts[j], pts[j + 1]) > 3 * step * sf) { jump = true; break; }
      if (jump) continue;
      const a = { x: pts[i].x - pts[i - k].x, y: pts[i].y - pts[i - k].y };
      const b = { x: pts[i + k].x - pts[i].x, y: pts[i + k].y - pts[i].y };
      const la = Math.hypot(a.x, a.y);
      const lb = Math.hypot(b.x, b.y);
      if (la < k * step * sf * 0.5 || lb < k * step * sf * 0.5) continue;
      const deg = (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb)))) * 180) / Math.PI;
      if (deg > worst.deg) worst = { deg, x: pts[i].x, y: pts[i].y };
    }
    if (worst.deg > 100) lines.push({ id: `${idOf(e)}-turn`, code: 'line_sharp_turn', desc: describe(e), v: Math.round(worst.deg), what: `在 (${Math.round(worst.x)}, ${Math.round(worst.y)}) 附近急转 ${Math.round(worst.deg)}°`, allow: allowOf(e, ['line_sharp_turn']) });

    // 线头附近的小圆点：圆心对准线头，或线头正好落在圆周上，都算对齐；差几像素的算没对齐。一条线只报一次，取偏得最多的一头
    let miss = null;
    let missN = 0;
    for (const c of all) {
      if (c.tagName.toLowerCase() !== 'circle' || c.closest('.cm-link') || visibleOpacity(c) < FAINT) continue;
      const rr = (+c.getAttribute('r') || 0) * ctmScale(c);
      if (rr < 2 || rr > 16) continue;
      const cc = toScr(c, +c.getAttribute('cx') || 0, +c.getAttribute('cy') || 0);
      for (const q of ends) {
        const dd = gap2(cc, q);
        if (dd <= 2 || Math.abs(dd - rr) <= 2 || dd >= rr + 10) continue;
        missN++;
        if (!miss || dd > miss.dd) miss = { dd, rr };
      }
    }
    if (miss) lines.push({ id: `${idOf(e)}-dot`, code: 'line_end_offset', desc: describe(e), v: Math.round(miss.dd), what: `${missN > 1 ? `${missN} 个线头` : '线头'}和端点圆心差 ${Math.round(miss.dd)}px（圆半径 ${Math.round(miss.rr)}px）` });
  }

  // ---------- 字幕带以上画面内容的上下边界（构图检查用） ----------
  // 算进来的：看得见的文字、底色和背后明显不同或带阴影或带边框的盒子、图片视频画布。铺满画面的底板、光晕这类渐变底纹不算。
  // svg 图形不算（还没画出来的连线外接框照样在，会误算；画出来的线条颜色深，缩略图像素那一侧能看到）。被 overflow 裁掉的部分不算
  let cTop = Infinity;
  let cBottom = -Infinity;
  const grow = (top, bottom) => {
    const t = Math.max(0, top);
    const b = Math.min(subBand, bottom);
    if (b - t < 2) return;
    cTop = Math.min(cTop, t);
    cBottom = Math.max(cBottom, b);
  };
  for (const x of texts) if (!x.clipped) grow(x.box[1], x.box[3]); // 遮罩还没升起、被挡住的字看不见，不算
  for (const e of all) {
    if (visibleOpacity(e) < FAINT) continue;
    const tag = e.tagName.toLowerCase();
    if (e instanceof SVGElement) continue;
    const cs = getComputedStyle(e);
    if (cs.display === 'none') continue;
    const shows = /^(img|video|canvas)$/.test(tag) || /url\(/.test(cs.backgroundImage) || cs.boxShadow !== 'none'
      || (colorAlpha(cs.backgroundColor) >= 0.25 && Math.abs(lumOf(cs.backgroundColor) - bgLumUnder(e)) >= 10)
      || ['Top', 'Right', 'Bottom', 'Left'].some((S) => parseFloat(cs[`border${S}Width`]) >= 1 && cs[`border${S}Style`] !== 'none' && colorAlpha(cs[`border${S}Color`]) >= 0.25);
    if (!shows) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.right < 0 || r.left > W) continue;
    if (r.width >= 0.9 * W && r.height >= 0.9 * H) continue;
    let top = r.top;
    let bottom = r.bottom;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const pcs = getComputedStyle(p);
      if (pcs.overflow !== 'visible' || pcs.overflowY !== 'visible') {
        const b = p.getBoundingClientRect();
        top = Math.max(top, b.top);
        bottom = Math.min(bottom, b.bottom);
      }
    }
    grow(top, bottom);
  }
  const content = cTop < cBottom ? [Math.round(cTop), Math.round(cBottom)] : null;

  // ---------- 人物（Props.person）的脸被别的东西挡住 ----------
  const faces = [];
  for (const p of document.querySelectorAll('.p-person')) {
    if (visibleOpacity(p) < READABLE) continue;
    const pts = [...p.querySelectorAll('.p-ps-eyes circle, .p-ps-mouth')].map((e) => e.getBoundingClientRect()).map((q) => [(q.left + q.right) / 2, (q.top + q.bottom) / 2]);
    const by = pts.filter(([x, y]) => x > 0 && x < W && y > 0 && y < H).map(([x, y]) => coverAt(p, x, y)).find(Boolean);
    if (by) faces.push({ id: idOf(p), desc: describe(p), by: describe(by), allow: allowOf(p, ['face_covered']) });
  }

  // 这一刻镜头放大了几倍（1 = 全景）
  const scene = [...document.querySelectorAll('.cm-scene')].find((e) => getComputedStyle(e).visibility !== 'hidden');
  const cam = scene && scene.querySelector('.cm-camera');
  const zoom = cam && cam.offsetWidth ? cam.getBoundingClientRect().width / cam.offsetWidth : 1;

  return { zoom, faces, texts, cuts, underSubs, overlaps, lines, content };
}

// 把每个元素在各采样点的记录串起来：Map<id, [{i, t, x}]>，i 是采样序号
function tracks(samples, key) {
  const m = new Map();
  samples.forEach((s, i) => {
    for (const x of s[key]) {
      if (!m.has(x.id)) m.set(x.id, []);
      m.get(x.id).push({ i, t: s.t, x });
    }
  });
  return m;
}

// 找出连续满足条件的采样段：返回 [{from, to, recs}]，from / to 为首尾时间
function runsOf(recs, pred) {
  const runs = [];
  let cur = null;
  for (let k = 0; k < recs.length; k++) {
    const ok = pred(recs[k], k);
    const adjacent = cur && recs[k].i === cur.recs[cur.recs.length - 1].i + 1;
    if (ok && adjacent) cur.recs.push(recs[k]);
    else if (ok) { cur = { recs: [recs[k]] }; runs.push(cur); } else cur = null;
  }
  return runs.map((r) => ({ from: r.recs[0].t, to: r.recs[r.recs.length - 1].t, recs: r.recs }));
}

// 同一元素前后两次文字是否属于“同一段在变化的文字”：只有数字变了（滚动数字），或一个是另一个的开头（打字）
function continues(a, b) {
  if (a === b) return true;
  const shape = (s) => s.replace(/[0-9０-９.,，:]+/g, '#');
  if (shape(a) === shape(b)) return true;
  return a.startsWith(b) || b.startsWith(a);
}

// 在页面里执行：把缩略图和纯背景图缩到 192×93 的灰度，算相邻帧变化面积（判断静止）和内容上下边界（判断构图）
// P 是 STILL_PIX（在页面里执行的函数拿不到模块里的常量，作为参数传进来）
async function analyzeThumbs(frames, bg, P) {
  const load = (b64) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/jpeg;base64,' + b64; });
  const CW = P.w;
  const CH = P.h;
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const g = c.getContext('2d', { willReadFrequently: true });
  // 灰度用来算变化面积和内容边界；原始 RGB 留着按体检的口径判“完全不动”
  let rgb = null;
  const gray = async (b64) => {
    g.drawImage(await load(b64), 0, 0, CW, CH);
    const d = g.getImageData(0, 0, CW, CH).data;
    rgb = d;
    const out = new Float32Array(CW * CH);
    for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return out;
  };
  const base = await gray(bg);
  let prev = null;
  let prevRgb = null;
  const res = [];
  for (const f of frames) {
    const cur = await gray(f);
    let changed = 0;
    // 完全不动：和体检同一口径——只看上 8% 到 84% 这一带（避开顶部和字幕带），任一颜色通道差超过 6 的像素算动了
    let moved = 0;
    const y0 = Math.round(CH * P.band[0]);
    const y1 = Math.round(CH * P.band[1]);
    const curRgb = rgb.slice();
    if (prev) for (let i = 0; i < cur.length; i++) {
      if (Math.abs(cur[i] - prev[i]) > P.nearDelta) changed++;
      const y = Math.floor(i / CW);
      if (y < y0 || y >= y1) continue;
      const k = i * 4;
      if (Math.max(Math.abs(curRgb[k] - prevRgb[k]), Math.abs(curRgb[k + 1] - prevRgb[k + 1]), Math.abs(curRgb[k + 2] - prevRgb[k + 2])) > P.deadDelta) moved++;
    }
    // 和纯背景差别明显的像素算“有内容”；一行里至少 3 个这样的像素算这一行有内容
    let ink = 0;
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < CH; y++) {
      let row = 0;
      for (let x = 0; x < CW; x++) if (Math.abs(cur[y * CW + x] - base[y * CW + x]) > 14) row++;
      ink += row;
      if (row >= 3) { if (top < 0) top = y; bottom = y; }
    }
    res.push({ diff: prev ? changed / cur.length : 1, dead: prev ? moved / (CW * (y1 - y0)) < P.deadArea : false, ink: ink / cur.length, top, bottom, rows: CH });
    prev = cur;
    prevRgb = curRgb;
  }
  return res;
}

export async function checkProject(baseUrl, { step = 0.25, only = null } = {}) {
  const browser = await launch();
  const issues = [];
  const allowed = [];
  let codes = null;
  // 报告的级别查层级表：客观毛病是错误，其余是提醒。表里没有的代码说明新检查还没归层，直接报错
  const add = (code, t, msg) => {
    const c = codes && codes[code];
    if (!c) throw new Error(`机检代码 ${code} 没有在 engine/runtime/cm.js 的 CHECK_CODES 里归层（必须修 / 可以拒）：先归层再报`);
    issues.push({ level: c.tier === 'must' ? 'error' : 'warn', code, t: t == null ? null : +t.toFixed(2), msg });
  };
  // 放行的提示：按元素放行的给 el，按时间放行的给 beat
  const hint = (code) => {
    const c = codes[code];
    const scope = c.scope === 'time' ? "{ beat: '台词编号' }" : '{ el: 元素 }';
    return `。确实是剧本需要（例如${c.eg}）：S.allow('${code}', ${scope}, '为哪句台词、为什么')`;
  };
  // 按元素放行：这段里每个采样都被放行了才算放行（只盖住一部分的照报）
  const reportRun = (code, run, msg) => {
    const rs = run.recs.map((r) => r.x.allow && r.x.allow[code]);
    if (rs.every(Boolean)) allowed.push({ code, t: +run.from.toFixed(2), reason: rs[0], msg });
    else add(code, run.from, msg);
  };
  try {
    const { page, info, errors } = await openProject(browser, baseUrl);
    codes = info.checkCodes;
    // 只查其中几句时：采样、音效、场景覆盖都只看这一段
    const part = only ? beatRange(info, only) : { from: 0, to: info.duration, ids: null, label: null };
    // 按时间放行：有一条同代码的放行把 [a, b] 整段盖住
    const timeAllow = (code, a, b) => (info.allows || []).find((x) => x.code === code && x.from != null && x.from <= a + 1e-6 && x.to >= b - 1e-6);
    const reportSpan = (code, a, b, msg) => {
      const hit = timeAllow(code, a, b);
      if (hit) allowed.push({ code, t: +a.toFixed(2), reason: hit.reason, msg });
      else add(code, a, msg);
    };
    errors.forEach((e) => add('page_error', null, e));

    // 机检要靠命中测试判断遮挡：让场景里所有元素都参与命中（有的道具设了 pointer-events:none，否则会被漏掉）
    await page.addStyleTag({ content: '#cm-scenes, #cm-scenes * { pointer-events: auto !important; }' });

    const samples = [];
    const thumbs = [];
    const clip = { x: 0, y: 0, width: 1920, height: STILL_PIX.clipH };
    for (let t = part.from; t <= part.to; t += step) {
      await seek(page, t);
      samples.push({ t, ...(await page.evaluate(probe, FAINT, READABLE, t)) });
      // 低分辨率灰度缩略图，用来判断画面是否长时间不变、构图是否偏移（只看字幕带以上）
      const buf = await page.screenshot({ type: 'jpeg', quality: 50, clip });
      thumbs.push({ t, buf });
    }

    // 纯背景（隐藏全部场景和字幕）：用来区分“有内容”和“只是背景”
    await page.evaluate(() => { for (const id of ['cm-scenes', 'cm-subs']) { const e = document.getElementById(id); if (e) e.style.opacity = '0'; } });
    const bgBuf = await page.screenshot({ type: 'jpeg', quality: 50, clip });
    await page.evaluate(() => { for (const id of ['cm-scenes', 'cm-subs']) { const e = document.getElementById(id); if (e) e.style.opacity = ''; } });

    const tr = tracks(samples, 'texts');
    const span = (run) => run.to - run.from + step;
    const range = (run) => `${run.from.toFixed(2)}–${(run.to + step).toFixed(2)} 秒`;

    // 同一元素在相邻采样里某个值变化超过 tol：说明正处在过渡中（缩放、飞行、推镜），这一刻不下结论
    const changing = (recs, k, fn, tol) => {
      const cur = fn(recs[k].x);
      const near = [];
      if (k > 0 && recs[k - 1].i === recs[k].i - 1) near.push(fn(recs[k - 1].x));
      if (k < recs.length - 1 && recs[k + 1].i === recs[k].i + 1) near.push(fn(recs[k + 1].x));
      return near.some((v) => (Array.isArray(v) ? v.some((a, j) => Math.abs(a - cur[j]) > tol) : Math.abs(v - cur) > tol));
    };

    // 1. 字号：观众需要读的字有效字号不得小于 28px。按元素逐段报，缩放过渡中的瞬间不报
    const pointedRuns = new Map();
    for (const recs of tr.values()) {
      const small = (r, k) => !r.x.ui && !r.x.clipped && r.x.op > 0.6 && r.x.eff < 28 && !changing(recs, k, (x) => x.eff, 1);
      for (const run of runsOf(recs, small)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[run.recs.length - 1].x;
        const min = Math.min(...run.recs.map((r) => r.x.eff));
        const squash = x.effY < x.effX - 1 ? `，纵向被压到 ${x.effY}px（横向 ${x.effX}px）` : '';
        add('text_too_small', run.from, `「${x.text}」在 ${range(run)}有效字号 ${min}px${squash}，观众读不清（下限 28px；界面道具内部的小字请放进 data-cm-ui 容器）`);
      }

      // 1a. 被动作指着的界面小字：平时不查，被刷底色、圈出、连线指着的那段时间要读得清（先收集，循环后按被指的元素合并）
      const pointedSmall = (r, k) => r.x.ui && r.x.pointedBy && !r.x.clipped && r.x.op > 0.6 && r.x.eff < 28 && !changing(recs, k, (x) => x.eff, 1);
      for (const run of runsOf(recs, pointedSmall)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[run.recs.length - 1].x;
        const min = Math.min(...run.recs.map((r) => r.x.eff));
        const key = `${x.pointedKey}@${x.pointedBy}@${run.from.toFixed(2)}`;
        const old = pointedRuns.get(key);
        if (!old) pointedRuns.set(key, { run, x, min });
        else { old.min = Math.min(old.min, min); if (run.to > old.run.to) old.run = run; }
      }

      // 1b. 文字被不等比缩放（例如用 scaleY 展开含文字的窗口）：字被压扁或拉长，持续到可察觉就提醒
      const distorted = (r) => !r.x.clipped && r.x.op >= READABLE && r.x.effY > 0 && Math.abs(Math.log(r.x.effX / r.x.effY)) > Math.log(1.15);
      for (const run of runsOf(recs, distorted)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[Math.floor(run.recs.length / 2)].x;
        reportRun('text_distorted', run, `「${x.text}」在 ${range(run)}被不等比缩放（横向 ${x.effX}px、纵向 ${x.effY}px），字被压扁或拉长。展开含文字的元素时用遮罩或裁切，不要直接拉伸${hint('text_distorted')}`);
      }
    }

    for (const { run, x, min } of pointedRuns.values()) {
      add('pointed_too_small', run.from, `「${x.pointedText}」在 ${range(run)}被 ${x.pointedBy} 指着，有效字号只有 ${min}px。界面小字平时不查，但动作指着它、台词点到它时，观众那一刻要读得清（下限 28px）：在这之前把镜头推近，或把道具字号调大`);
    }

    // 2. 文字密度：同屏可读文字（不含字幕、不含界面小字）超过 40 字即为“密密麻麻”
    // 字数报这一段里最多的那一刻，作者才知道要删到多少
    let denseRun = null;
    const flushDense = () => {
      if (!denseRun) return;
      reportSpan('text_dense', denseRun.t, denseRun.last, `同屏文字过多：最多时可读文字 ${denseRun.chars} 字、界面小字 ${denseRun.uiChars} 字（上限 40 / 160）。考虑拆拍、让位或删字${hint('text_dense')}`);
      denseRun = null;
    };
    for (const s of samples) {
      const chars = s.texts.filter((x) => !x.ui && !x.clipped && x.op >= READABLE).reduce((a, x) => a + x.chars, 0);
      const uiChars = s.texts.filter((x) => x.ui && x.op >= READABLE).reduce((a, x) => a + x.chars, 0);
      if (chars > 40 || uiChars > 160) {
        if (!denseRun) denseRun = { t: s.t, chars, uiChars };
        denseRun.chars = Math.max(denseRun.chars, chars);
        denseRun.uiChars = Math.max(denseRun.uiChars, uiChars);
        denseRun.last = s.t;
      } else flushDense();
    }
    // 一直密到片尾的那一段也要报（原来循环结束时没收尾，这段永远不报）
    flushDense();

    // 3b. 界面小字不参加安全区检查（推近时界面被画框切掉是正常的），但字幕条压在界面文字上是两段字叠在一起，要报
    for (const recs of tr.values()) {
      const under = (r, k) => r.x.ui && !r.x.clipped && r.x.underSub && r.x.op >= READABLE && !changing(recs, k, (x) => x.box, 4);
      for (const run of runsOf(recs, under)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        add('text_under_subtitle', run.from, `界面文字「${x.text}」在 ${range(run)}被字幕条压住，位置 ${x.box.join(',')}。推近时，落在字幕带的内容要么整个出画，要么整个留在字幕带以上：调镜头倍数或镜头中心`);
      }
    }

    // 3. 安全区，分两项：文字被画框切掉（可以是镜头语言，声明 bleed 放行）；文字在画框里但压到底部字幕带（客观毛病，关了字幕的不查）。
    //    按元素逐段报；飞行、推镜途中的瞬间不报。淡到半透明也照样检查：只有基本看不见（透明度低于 FAINT）才不算
    const hasSubs = (info.subs || []).length > 0;
    for (const recs of tr.values()) {
      // 被画框切掉：大半在画内、边上切掉一点；或者大半在画外、边上露出一小截（sliver）
      const cut = (r, k) => !r.x.ui && !r.x.bleed && ((!r.x.clipped && !r.x.inFrame) || r.x.sliver) && !changing(recs, k, (x) => x.box, 4);
      for (const run of runsOf(recs, cut)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        const minOp = Math.min(...run.recs.map((r) => r.x.op));
        const faint = minOp < READABLE ? `（透明度 ${minOp}，淡出不等于出画：让位的元素要么完整留在画内，要么完全出画）` : '';
        const bit = x.sliver ? '（大半截已在画外，只在画框边上露出一小截：要么整个出画，要么整个留在画内）' : '';
        add('text_out_of_frame', run.from, `「${x.text}」在 ${range(run)}被画框切掉，位置 ${x.box.join(',')}${bit}${faint}。确实要冲出画框（例如巨大的字）：S.declare(元素, 'bleed', '为哪句台词、为什么')`);
      }
      if (!hasSubs) continue;
      const inBand = (r, k) => !r.x.ui && !r.x.clipped && r.x.inFrame && r.x.inBand && !changing(recs, k, (x) => x.box, 4);
      for (const run of runsOf(recs, inBand)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        add('text_in_subtitle_band', run.from, `「${x.text}」在 ${range(run)}压到底部字幕带（画面最下面 150px 留给字幕），位置 ${x.box.join(',')}。移到字幕带以上；推镜时调镜头倍数或镜头中心`);
      }
    }

    // 4. 停留时长：每段可读文字在屏上的时间要够读完（每秒 5 字 + 0.5 秒反应）
    //    按元素算：同一元素的文字只是数字在变（滚动数字）或在逐字增加（打字），合并成一段，按最终文字算
    const globalLife = new Map(); // 按去掉空白的文字记：副本和原件只差一个空格也算同一句
    const plain = (t) => t.replace(/\s+/g, '');
    for (const s of samples) for (const x of s.texts) {
      if (x.ui || x.clipped || x.op < READABLE) continue;
      const v = globalLife.get(plain(x.text)) || { first: s.t, last: s.t };
      v.last = s.t;
      globalLife.set(plain(x.text), v);
    }
    for (const recs of tr.values()) {
      const units = [];
      for (const r of recs) {
        if (r.x.ui) continue;
        const u = units[units.length - 1];
        if (u && continues(u.text, r.x.text)) { u.recs.push(r); u.text = r.x.text; } else units.push({ text: r.x.text, recs: [r] });
      }
      for (const u of units) {
        const readable = u.recs.filter((r) => !r.x.clipped && r.x.op >= READABLE);
        if (!readable.length) continue;
        const first = readable[0].t;
        const last = readable[readable.length - 1].t;
        const final = readable[readable.length - 1].x;
        const need = final.chars / 5 + 0.5;
        const has = last - first + step;
        if (has >= need || last >= part.to - step) continue;
        // 只查其中几句时，这一段开头就已经在屏上的字，之前停了多久不知道，不判太短
        if (part.from > 0 && first <= part.from + 1e-6) continue;

        // 同样的文字在别的元素上已经停留够久（例如原件和飞行中的副本），不算太短
        const g = globalLife.get(plain(final.text));
        if (g && g.last - g.first + step >= need) continue;

        // 其间被别的元素挡住的时间也写出来，方便定位真正原因
        const covered = u.recs.filter((r) => r.x.clip === 'covered');
        const why = covered.length ? `；其间约 ${(covered.length * step).toFixed(1)} 秒被 ${covered[0].x.coveredBy} 挡住` : '';
        const msg = `「${final.text}」只停留约 ${has.toFixed(1)} 秒，读完约需 ${need.toFixed(1)} 秒${why}${hint('text_too_brief')}`;
        const ok = readable.map((r) => r.x.allow && r.x.allow.text_too_brief);
        if (ok.every(Boolean)) allowed.push({ code: 'text_too_brief', t: +first.toFixed(2), reason: ok[0], msg });
        else add('text_too_brief', first, msg);
      }
    }

    // 5. 压字、骑线、倾斜（构图硬伤，按元素逐段报，过渡瞬间不报）
    for (const recs of tr.values()) {
      // 5a. 文字被别的可见元素压住（中线上左、中、右三个点任何一个被盖住）
      const over = (r) => !r.x.ui && r.x.op >= READABLE && r.x.overBy && r.x.clip !== 'mask' && r.x.clip !== 'offscreen';
      for (const run of runsOf(recs, over)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        const who = x.read ? '必读文字' : '文字';
        const part = x.overN >= 3 ? '整段' : `中线上 3 个检测点有 ${x.overN} 个`;
        add('text_covered', run.from, `${who}「${x.text}」在 ${range(run)}被 ${x.overBy} 压住（${part}被盖住）。挪开压住它的元素；确实是有意压盖（例如印章盖在作废内容上），用 S.declare(压在上面的那个元素, 'over', '理由') 声明`);
      }

      // 5a2. 字压字：界面字平时不查压盖（被卡片、弹层盖住是正常的），但两层字叠在一起谁都读不了，界面字也查
      //      （非界面字在 5a 已经查过）
      const glyph = (r) => r.x.ui && r.x.op >= READABLE && r.x.glyphBy && r.x.clip !== 'mask' && r.x.clip !== 'offscreen';
      for (const run of runsOf(recs, glyph)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        add('text_on_text', run.from, `界面字「${x.text}」在 ${range(run)}和 ${x.glyphBy} 的字叠在一起。常见原因：格子、行太窄，字折到下一行；两段文字摆在同一处。放宽容器或删字；有意叠放的用 S.declare(元素, 'over', '理由') 声明`);
      }

      // 5b. 文字骑在别的元素的边线上：线从字中间穿过，或贴着字的顶、底
      const onEdge = (r, k) => !r.x.ui && r.x.op >= READABLE && !r.x.clipped && r.x.edge && !changing(recs, k, (x) => x.box, 4);
      for (const run of runsOf(recs, onEdge)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        const msg = x.edge.own
          ? `「${x.text}」在 ${range(run)}超出所在容器 ${x.edge.by} 的边，边线从字中间穿过。把字放回容器里，或把容器放大`
          : `「${x.text}」在 ${range(run)}骑在 ${x.edge.by} 的边线上，${x.edge.touch ? '边线贴着字的顶或底' : '边线从字中间穿过'}。让文字完整落在框内或框外，和边线至少隔开半个字高；如果是标签压在边框上的做法，给标签加底色盖住边线`;
        reportRun('text_on_edge', run, msg + hint('text_on_edge'));
      }

      // 5c. 文字静止时被旋转：默认不倾斜
      const tilted = (r, k) => !r.x.ui && r.x.op >= READABLE && !r.x.clipped && r.x.rot != null && Math.abs(r.x.rot) > 1.5 && !changing(recs, k, (x) => x.rot ?? 0, 0.5);
      for (const run of runsOf(recs, tilted)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        add('text_tilted', run.from, `「${x.text}」在 ${range(run)}倾斜了 ${x.rot}°。默认不倾斜；印章、吊牌这类现实中本来斜或会晃的物件，用 S.declare(元素, 'tilt', '理由') 声明`);
      }
    }

    // 5d. 徽章、印章压到别的标签的字
    for (const recs of tracks(samples, 'overlaps').values()) {
      for (const run of runsOf(recs, (r, k) => !changing(recs, k, (x) => x.box, 4))) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        add('label_overlap', run.from, `${x.upper} 在 ${range(run)}压在 ${x.lower} 上，碰到或贴近了字「${x.text}」。挪到离字至少半个字高的地方；徽章压在卡片或标签的角上、不碰字是可以的。确实是有意压盖（例如印章盖在作废的单据上），用 S.declare(元素, 'over', '理由') 声明`);
      }
    }

    // 6. 元素被画框切掉一部分：卡片、窗口这类盒子半进半出。淡到半透明也照样报
    for (const recs of tracks(samples, 'cuts').values()) {
      const cut = (r, k) => !changing(recs, k, (x) => x.box, 4);
      for (const run of runsOf(recs, cut)) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        const minOp = Math.min(...run.recs.map((r) => r.x.op));
        const faint = minOp < READABLE ? `（透明度 ${minOp}，淡出不等于出画）` : '';
        add('element_cut', run.from, `${x.desc} 在 ${range(run)}只有约 ${x.inside}% 在画面里，位置 ${x.box.join(',')}${faint}。让位的元素要么完整留在画内，要么完全出画；确实要伸出画框（例如暗示内容很长的文档），用 S.declare(元素, 'bleed', '理由') 声明`);
      }
    }

    // 6a. 卡片、面板的下半截被字幕条压住。镜头慢慢推近时位置一直在变，也算；一闪而过的不算。同一件东西合成一条
    for (const recs of tracks(samples, 'underSubs').values()) {
      const long = (f) => runsOf(recs, f).filter((run) => span(run) >= 0.8);
      const bad = long((r) => !r.x.allow.box_under_subtitle);
      for (const run of long((r) => !!r.x.allow.box_under_subtitle)) {
        allowed.push({ code: 'box_under_subtitle', t: +run.from.toFixed(2), reason: run.recs[0].x.allow.box_under_subtitle, msg: `${run.recs[0].x.desc} 在 ${range(run)}下半截被字幕条压住` });
      }
      if (!bad.length) continue;
      const x = bad.flatMap((run) => run.recs).reduce((m, r) => (r.x.over > m.over ? r.x : m), bad[0].recs[0].x);
      add('box_under_subtitle', bad[0].from, `${x.desc} 在 ${bad.map((run) => range(run).trim()).join('、')}下半截被字幕条压住，最多伸进去 ${x.over}px，那时位置 ${x.box.join(',')}。往上挪，或调镜头：S.focus 的 dy 给负数，看细节用 S.closeup（自动让开字幕）${hint('box_under_subtitle')}`);
    }

    // 6a-2. 人物的脸被挡住：卡片飞过一瞬不算
    for (const recs of tracks(samples, 'faces').values()) {
      const long = (f) => runsOf(recs, f).filter((run) => span(run) >= 0.8);
      for (const run of long((r) => !!r.x.allow.face_covered)) {
        allowed.push({ code: 'face_covered', t: +run.from.toFixed(2), reason: run.recs[0].x.allow.face_covered, msg: `${run.recs[0].x.desc} 的脸在 ${range(run)}被 ${run.recs[0].x.by} 挡住` });
      }
      const bad = long((r) => !r.x.allow.face_covered);
      if (!bad.length) continue;
      const by = [...new Set(bad.flatMap((run) => run.recs.map((r) => r.x.by)))].slice(0, 3).join('、');
      add('face_covered', bad[0].from, `${bad[0].recs[0].x.desc} 的脸在 ${bad.map((run) => range(run).trim()).join('、')}被 ${by} 挡住。把挡住的东西挪到人旁边或胸口以下，或把人挪开${hint('face_covered')}`);
    }

    // 6b. 连线：线头脱开元素、端点圆或箭头没贴在线头上、箭头朝向不对、线拐出锐角或发卡弯。
    // 过渡瞬间（元素压扁回弹、飞行途中）不报：同一问题持续不到 MIN_SPAN 的跳过
    const LINE_MSG = {
      link_detached: (x, run) => `${x.desc} 在 ${range(run)}${x.what}。连线、提示气泡、圈是按出现那一刻的位置算的，之后元素再动就会脱开：让元素先动完再出线、气泡或圈，或在元素移动前把它们收掉（S.vanish，或 S.tip、S.circle 的 until）`,
      line_sharp_turn: (x, run) => `${x.desc} 在 ${range(run)}${x.what}，拐出了锐角或发卡弯。指向、说明、连接两件东西的线拐锐角是毛病：改用 S.connect（自动选边、拐角倒圆、拐弯超过 90° 时直接报错）。数据折线图的尖峰是数据本身，是正常的：S.allow('line_sharp_turn', { el: 这条线 }, '为哪句台词、为什么')`,
      line_end_offset: (x, run) => `${x.desc} 在 ${range(run)}${x.what}，端点没对齐。连线改用 S.connect(从, 到, { ends: ['dot', 'dot'] })，端点圆和箭头由引擎放在线头上`,
    };
    for (const recs of tracks(samples, 'lines').values()) {
      for (const run of runsOf(recs, (r, k) => !changing(recs, k, (x) => x.v, 2))) {
        if (span(run) < MIN_SPAN) continue;
        const x = run.recs[0].x;
        if (x.code === 'line_sharp_turn') reportRun('line_sharp_turn', run, LINE_MSG[x.code](x, run));
        else add(x.code, run.from, LINE_MSG[x.code](x, run));
      }
    }

    // 7. 开场：前 1.5 秒内必须有可见主体（文字或道具），避免观众不知道在看什么
    const early = samples.filter((s) => s.t <= 1.5);
    if (part.from === 0 && !early.some((s) => s.texts.some((x) => x.op >= READABLE))) reportSpan('opening_empty', 0, 1.5, `前 1.5 秒画面没有任何文字或道具文字，观众不知道在看什么${hint('opening_empty')}`);

    // 8. 缩略图分析：长时间静止、构图重心偏移
    const th = await page.evaluate(analyzeThumbs, thumbs.map((x) => Buffer.from(x.buf).toString('base64')), Buffer.from(bgBuf).toString('base64'), STILL_PIX);

    // 8a. 长时间静止，作者没有声明“有意静止”时提醒。分两档：
    //     完全不动超过 STATIC_DEAD 秒（交付前体检会报“真死帧”的那种，渲染前就拦住，免得渲完再重渲）；
    //     几乎不变（变化面积很小）超过 STATIC_NEAR 秒。同一段两档都够时只报一次
    const held = (t) => info.holds.some((h) => t >= h.start && t <= h.end);
    const stillRuns = (test) => {
      const out = [];
      let run = null;
      th.forEach((d, i) => {
        const t = thumbs[i].t;
        if (test(d) && !held(t)) { if (run == null) run = t; } else if (run != null) { out.push([run, t]); run = null; }
      });
      // 一直不动到片尾的那段也要算（片尾停住同样会被体检报出来）
      if (run != null && thumbs.length) out.push([run, thumbs[thumbs.length - 1].t + step]);
      return out;
    };
    // 和体检一样，满 2.5 秒就算（留一点浮点余量）
    const deadRuns = stillRuns((d) => d.dead).filter(([a, b]) => b - a >= STATIC_DEAD - 1e-6);
    const nearRuns = stillRuns((d) => d.diff < STILL_PIX.nearArea).filter(([a, b]) => b - a > STATIC_NEAR);
    const tail = '回分镜表看这句让主角物件发生了什么，把那个动作演出来；慢慢推近、加装饰动画都不算。只有结果刚出来、要给观众看清时，才用 S.hold() 声明，理由写停在哪个结果上（“配音在讲”不算）';
    for (const [a, b] of deadRuns) add('static_span', a, `画面从 ${a.toFixed(1)}s 到 ${b.toFixed(1)}s 完全不动（${(b - a).toFixed(1)} 秒），交付前体检会报死帧。${tail}`);
    for (const [a, b] of nearRuns) {
      if (deadRuns.some(([x, y]) => x < b && y > a)) continue;
      add('static_span', a, `画面从 ${a.toFixed(1)}s 到 ${b.toFixed(1)}s 几乎不变（${(b - a).toFixed(1)} 秒）。${tail}`);
    }

    // 8b. 构图重心：字幕带以上的画面里，内容长时间挤在上部、下方大片空着（或反过来）
    // 内容上下边界 = 缩略图里和纯背景有明显差别的行 ∪ 页面里看得见的元素外接框（白卡片放在浅背景上，像素差太小，要靠后者）
    const bounds = (d, i) => {
      const c = samples[i] && samples[i].content;
      const px = d.ink >= 0.01 && d.top >= 0 ? [d.top / d.rows, (d.bottom + 1) / d.rows] : null;
      const dom = c ? [c[0] / 930, c[1] / 930] : null;
      if (!px && !dom) return null;
      if (!px) return dom;
      if (!dom) return px;
      return [Math.min(px[0], dom[0]), Math.max(px[1], dom[1])];
    };
    const offset = (d, i) => {
      const b = bounds(d, i);
      if (!b) return null;
      const topGap = b[0];
      const botGap = 1 - b[1];
      if (botGap >= 0.28 && botGap - topGap >= 0.18) return { dir: 'up', topGap, botGap };
      if (topGap >= 0.28 && topGap - botGap >= 0.18) return { dir: 'down', topGap, botGap };
      return null;
    };
    // 只占一条的画面：上下都空着，内容的高不到字幕带以上的 THIN_SHARE，停了 THIN_SPAN 秒以上。给 cm check 末尾的“看一眼大小”用，不算提醒
    const thin = [];
    thumbs.forEach((d, i) => {
      const b = bounds(d, i);
      if (!b || b[1] - b[0] >= THIN_SHARE) return;
      const run = thin[thin.length - 1];
      if (run && run.i === i - 1) { run.i = i; run.to = d.t + step; run.share = Math.max(run.share, b[1] - b[0]); } else thin.push({ i, from: d.t, to: d.t + step, share: b[1] - b[0] });
    });

    let comp = null;
    const flushComp = (endT) => {
      if (comp && endT - comp.from >= COMPOSITION_SPAN) {
        const pct = (v) => Math.round(v * 100) + '%';
        const where = comp.dir === 'up' ? `内容挤在上部，下方约 ${pct(comp.botGap)} 空着（上方留白 ${pct(comp.topGap)}）` : `内容沉在下部，上方约 ${pct(comp.topGap)} 空着（下方留白 ${pct(comp.botGap)}）`;
        reportSpan('composition_offset', comp.from, endT, `画面在 ${comp.from.toFixed(2)}–${endT.toFixed(2)} 秒重心偏移：${where}（只算字幕带以上）。把主体移到画面中部或放大；如果下方马上有元素进场，把它提前或缩短这段等待${hint('composition_offset')}`);
      }
      comp = null;
    };
    th.forEach((d, i) => {
      const t = thumbs[i].t;
      const o = offset(d, i);
      const pb = i > 0 ? bounds(th[i - 1], i - 1) : null;
      const cb = bounds(d, i);
      const steady = pb && cb && Math.abs(pb[0] - cb[0]) <= 0.035 && Math.abs(pb[1] - cb[1]) <= 0.035;
      if (o && comp && comp.dir === o.dir && steady) return;
      flushComp(t);
      if (o) comp = { from: t, ...o };
    });
    flushComp(part.to);

    // 9. 音效密度：任意 1 秒内超过 5 个音效标记会显得吵
    const cues = info.cues.filter((c) => c.t >= part.from && c.t <= part.to);
    for (let i = 0; i < cues.length; i++) {
      const j = cues.findIndex((c) => c.t > cues[i].t + 1);
      const cnt = (j < 0 ? cues.length : j) - i;
      if (cnt > 5 && !cues.slice(i, i + cnt).every((c) => c.type === 'type')) { reportSpan('sfx_dense', cues[i].t, cues[i + cnt - 1].t, `1 秒内有 ${cnt} 个音效标记，会显得吵，挑最重要的动作配音效${hint('sfx_dense')}`); i += cnt; }
    }

    // 10. 场景覆盖：台词时间里必须有场景在显示
    for (const b of info.beats) {
      if (part.ids && !part.ids.includes(b.id)) continue;
      const covered = info.scenes.some((s) => s.start <= b.start && s.end >= b.end);
      if (!covered) add('beat_uncovered', b.start, `台词 ${b.id} 的时间段没有被任何场景完整覆盖`);
    }

    return { info, issues, allowed, samples: samples.length, part, thin: thin.filter((x) => x.to - x.from >= THIN_SPAN), zoomMax: Math.max(...samples.map((s) => s.zoom)) };
  } finally {
    await browser.close();
  }
}
