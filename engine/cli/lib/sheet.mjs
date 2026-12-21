// 帧条与单帧：把若干时间点的画面拼成一张带时间和台词标注的图，给 agent 和用户看
import fs from 'node:fs';
import { launch, openProject, seek } from './browser.mjs';

// 计算抽帧时间点：默认每句台词取“开始后 0.3 秒、中点、结束前 0.1 秒”，并补上场景边界
export function defaultTimes(info, every) {
  if (every) {
    const ts = [];
    for (let t = info.from ?? 0; t <= (info.to ?? info.duration) + 1e-6; t += every) ts.push(+t.toFixed(3));
    return ts;
  }
  const ts = new Set([0.2]);
  for (const b of info.beats) {
    ts.add(+(b.start + 0.3).toFixed(2));
    ts.add(+((b.start + b.end) / 2).toFixed(2));
    ts.add(+(b.end - 0.1).toFixed(2));
  }
  ts.add(+(info.duration - 0.1).toFixed(2));
  return [...ts].sort((a, b) => a - b);
}

export async function captureFrames(baseUrl, times, { width = 640 } = {}) {
  const browser = await launch();
  try {
    const { page, info } = await openProject(browser, baseUrl);
    const shots = [];
    for (const t of times) {
      await seek(page, t);
      const buf = await page.screenshot({ type: 'jpeg', quality: 82 });
      shots.push({ t, data: Buffer.from(buf).toString('base64') });
    }
    return { shots, info, browser };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

/**
 * 生成帧条 PNG。cols 列，每格宽 cellW。标注：时间、所在台词 id、台词前若干字、该时刻附近的音效标记
 */
export async function makeSheet(baseUrl, times, out, { cols = 4, cellW = 600, title = '' } = {}) {
  const { shots, info, browser } = await captureFrames(baseUrl, times);
  try {
    const beatAt = (t) => info.beats.find((b) => t >= b.start - 0.15 && t < b.end + 0.3);
    const cuesNear = (t) => info.cues.filter((c) => Math.abs(c.t - t) < 0.2).map((c) => c.type);
    const cells = shots.map((s) => {
      const b = beatAt(s.t);
      const cues = cuesNear(s.t);
      const meta = `<b>${s.t.toFixed(2)}s</b>${b ? `<i>${b.id}</i><span>${escapeHtml(b.text.slice(0, 26))}</span>` : '<span class="n">（台词间隙）</span>'}${cues.length ? `<em>♪ ${cues.join(' ')}</em>` : ''}`;
      return { data: s.data, meta };
    });
    await layoutSheet(browser, cells, out, { cols, cellW, title });
  } finally {
    await browser.close();
  }
}

/**
 * 把截好的帧拼成一张帧条图。cells 每项 { data: JPEG 的 base64, meta: 格子下面那一行标注的 HTML }
 * 标注里可用的样式：b 时间（白）、i 台词编号（蓝）、span 台词（灰）、span.n 弱提示、em 靠右的提示（橙）
 * 格子按 16:9 排；画面比例不同（例如竖屏视频）时整张放进格子里，两边留黑
 */
export async function layoutSheet(browser, cells, out, { cols = 4, cellW = 600, title = '' } = {}) {
  const cellH = Math.round((cellW * 9) / 16);
  const body = cells.map((c) => `<div class="c"><img src="data:image/jpeg;base64,${c.data}"><div class="m">${c.meta}</div></div>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#1b2230;font-family:'PingFang SC','Noto Sans SC',sans-serif;color:#e8edf5}
    h1{font-size:22px;font-weight:600;margin:18px 20px 6px}
    .g{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:14px;padding:14px 20px 20px}
    .c img{width:${cellW}px;height:${cellH}px;display:block;border-radius:4px;object-fit:contain;background:#000}
    .m{font-size:15px;line-height:1.4;padding:6px 2px 0;display:flex;gap:8px;align-items:baseline;white-space:nowrap;overflow:hidden}
    .m b{color:#fff}.m i{font-style:normal;color:#7fb6ff}.m span{color:#aab4c3;overflow:hidden;text-overflow:ellipsis}.m .n{color:#6b7686}
    .m em{font-style:normal;color:#ffc36b;margin-left:auto}
  </style><h1>${escapeHtml(title)}</h1><div class="g">${body}</div>`;
  const page = await browser.newPage();
  const rows = Math.ceil(cells.length / cols);
  const w = cols * cellW + (cols - 1) * 14 + 40;
  const h = rows * (cellH + 34) + (rows - 1) * 14 + 34 + 60;
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.screenshot({ path: out, type: out.endsWith('.png') ? 'png' : 'jpeg', fullPage: true });
}

export async function makeStill(baseUrl, t, out) {
  const browser = await launch();
  try {
    const { page } = await openProject(browser, baseUrl);
    await seek(page, t);
    await page.screenshot({ path: out, type: out.endsWith('.png') ? 'png' : 'jpeg' });
  } finally {
    await browser.close();
  }
}

/**
 * 审片意见的位置图：每条意见一格，取那一刻的画面，在用户点的位置画红圈和序号。
 * items：[{ n, t, x, y, meta }]，x、y 是 1920×1080 画面里的坐标，没标位置的不画圈
 */
export async function makeMarked(baseUrl, items, out, { cols = 3, cellW = 600, title = '' } = {}) {
  const browser = await launch();
  try {
    const { page } = await openProject(browser, baseUrl);
    const cells = [];
    const hits = [];
    for (const it of items) {
      await seek(page, it.t);
      hits.push(it.x == null ? [] : await page.evaluate(hitAt, it));
      // 圈画在最上层，截完就拿掉，不影响下一格
      await page.evaluate(({ x, y, n }) => {
        if (x == null) return;
        const m = document.createElement('div');
        m.id = 'cm-review-mark';
        m.style.cssText = `position:fixed;left:${x - 48}px;top:${y - 48}px;width:96px;height:96px;border-radius:50%;border:8px solid #F0453A;box-shadow:0 0 0 4px #fff,0 4px 24px rgba(0,0,0,.45);z-index:2147483647;pointer-events:none;box-sizing:border-box`;
        const b = document.createElement('div');
        b.textContent = n;
        b.style.cssText = 'position:absolute;right:-30px;top:-30px;min-width:44px;height:44px;padding:0 8px;border-radius:22px;background:#F0453A;color:#fff;font:700 28px/44px sans-serif;text-align:center;box-shadow:0 0 0 4px #fff';
        m.appendChild(b);
        document.body.appendChild(m);
      }, it);
      const buf = await page.screenshot({ type: 'jpeg', quality: 85 });
      await page.evaluate(() => document.getElementById('cm-review-mark')?.remove());
      cells.push({ data: Buffer.from(buf).toString('base64'), meta: it.meta });
    }
    await layoutSheet(browser, cells, out, { cols: Math.min(cols, cells.length), cellW, title });
    return hits;
  } finally {
    await browser.close();
  }
}

/**
 * 在页面里跑：(x, y) 这一点上看得见的元素，从上往下最多两个，写成“标签.类名「字」”，
 * agent 拿类名去 scene.js、style.css 里找。铺满画面的容器（舞台、镜头）和透明的跳过；
 * 引擎给一些元素关了鼠标响应，找之前临时全部打开
 */
function hitAt({ x, y }) {
  const st = document.createElement('style');
  st.textContent = '* { pointer-events: auto !important; }';
  document.head.appendChild(st);
  const els = document.elementsFromPoint(x, y);
  st.remove();
  const full = innerWidth * innerHeight;
  // 自己和祖先的透明度乘起来，看不见的不算
  const seen = (e) => {
    let o = 1;
    for (let p = e; p && p.nodeType === 1; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.visibility === 'hidden' || cs.display === 'none') return false;
      o *= +cs.opacity;
    }
    return o > 0.05;
  };
  const out = [];
  for (const e of els) {
    if (e === document.documentElement || e === document.body || e.id === 'cm-review-mark') continue;
    const r = e.getBoundingClientRect();
    if (r.width * r.height > full * 0.5 || !seen(e)) continue;
    const cls = [...e.classList].slice(0, 2);
    const name = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (cls.length ? '.' + cls.join('.') : '');
    const txt = (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ');
    out.push(txt ? `${name}「${txt.length > 30 ? txt.slice(0, 30) + '…' : txt}」` : name);
    if (out.length >= 2) break;
  }
  return out;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}
