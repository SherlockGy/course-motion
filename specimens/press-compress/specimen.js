/*
 * 标本：压板压下来，压扁一层、压碎一条（press-compress）
 *
 * 亮点：容器快满了，一块压板顺着两根液压杆从顶上压下来，碰到最上面那条“咚”一声，
 *       接着缓慢、沉重地把整摞东西一起压扁；压到底，镜头推近，关键的那一条裂开、标“已失效”，
 *       旧的几条合成一条摘要。“压缩会丢东西”是压出来的，不是写在字幕里的。
 *       来自 12-08 审选的标杆 M-05（液压压缩：压缩机的想法好、碎裂效果还行，原片演示不完整）
 *
 * 角色：
 *   box    容器（一块有边界的区域）。items 摞在它的底部；上方留 90–150px 给压板：
 *          少于 86px 会报错；留多了，压之前上半截是空的，也不像“快满了”
 *   items  被压的那一摞（数组，从上到下），都在 box 里面。压扁的同时，每条里面的字会淡掉、变糊：
 *          压扁的字没法读，也不该让观众读；要读的只有压碎标签和摘要条
 *   lose   压碎、失效的那一条或几条（数组，可选，必须是 items 里的）
 *   fold   合成摘要的几条（数组，可选，必须是 items 里的，最好连在一起）；要同时给 summary
 * 选项：
 *   at        压板开始落下（念到“压缩”“压一压”这类词）。落下 0.45 秒碰到最上面那条，再压 1.2 秒到底
 *   ratio     压到原来高度的几成（默认 0.55；太小字会压成线，看不出原来是什么）
 *   label     压板上的字（默认“自动压缩”）。要短
 *   loseAt    压碎的时间（念到“丢了”“看不清”“失效”）；默认压到底后 0.3 秒
 *   loseText  压碎那条旁边的字（默认“已失效”）
 *   focus     压碎前镜头推近压扁的那一摞，裂缝和标签才看得清。默认 'auto'（按那一摞的大小算倍数，最多 1.6）；
 *             给数字就用这个倍数；给 null 不动镜头（你自己管镜头时）。没有 lose 时不推
 *   focusAt   开始推近的时间（默认 loseAt 前 0.9 秒；可以给台词里先点到那一条的词）
 *   summary   摘要条上的字（例如“旧文件：只剩一行概要”）
 *   foldAt    合成摘要的时间；默认压碎后 0.5 秒
 *   时间保护：loseAt、foldAt 早于压到底（at + 1.65 秒）时顺延到压到底之后；推近来不及完成时，压碎顺延到推近到位
 * 返回 { end, pressed, crushAt, zone, press, crushed, summaryBar }：
 *   end 是最后一步完成的时间；pressed 是压到底的时间；
 *   crushAt 是第一条压碎的时间（loseAt 给早了、要先推近时会往后顺延，后面的动作接在它后面排）；
 *   zone 是压完后压板到整摞下沿的区域（镜头层坐标 { x, y, w, h, cx, cy }）；
 *   press 是压板层；crushed 是每条压碎的裂缝和标签；summaryBar 是摘要条。
 *   这些都放在 box 里面：box 退场时一起退场，不用另外收
 *
 * 例：
 *   Specimens.pressCompress(S, { box: area, items: rows, lose: [rows[2]], fold: rows.slice(3) }, {
 *     at: T('D2@压缩'), loseAt: T('D3@看不清'), summary: '旧文件：只剩一行概要',
 *   });
 */
Specimens.pressCompress = function (S, { box, items, lose = [], fold = [] } = {}, {
  at, ratio = 0.55, label = '自动压缩', loseAt = null, loseText = '已失效', summary = null, foldAt = null,
  focus = 'auto', focusAt = null,
} = {}) {
  const U = Specimens.util;
  U.need('pressCompress', { box }, { box: '容器' }, 'element');
  U.need('pressCompress', { items }, { items: '被压的那一摞' }, 'elements');
  U.need('pressCompress', { at }, { at: '压板开始落下的时间' }, 'time');
  for (const [name, list] of [['lose', lose], ['fold', fold]]) {
    list.forEach((el) => {
      if (!items.includes(el)) throw new Error(`[Specimens.pressCompress]「${name}」里的 ${CM.describe(el)} 不在「items」里：只能压碎、合并被压的那几条`);
    });
  }
  if (fold.length && !summary) throw new Error('[Specimens.pressCompress] 给了「fold」就要给「summary」：摘要条上的字');
  if (!(ratio > 0.2 && ratio < 0.95)) throw new Error('[Specimens.pressCompress]「ratio」要在 0.2 到 0.95 之间：压到原来高度的几成');
  if (!(focus === 'auto' || focus === null || typeof focus === 'number')) throw new Error("[Specimens.pressCompress]「focus」只能是 'auto'、数字（推近倍数）或 null（不动镜头）");
  const cam = S.camera;
  const tl = S.tl;
  const rc = (el) => CM.rectOf(el, cam);

  // 几何（镜头层坐标）：整摞的上沿、下沿；压完后每条的位置（以整摞下沿为基准等比压扁）
  const B = rc(box);
  const rs = items.map(rc);
  rs.forEach((r, i) => {
    if (r.x < B.x - 2 || r.y < B.y - 2 || r.x + r.w > B.x + B.w + 2 || r.y + r.h > B.y + B.h + 2) {
      throw new Error(`[Specimens.pressCompress]「items」第 ${i + 1} 个（${CM.describe(items[i])}）不在「box」里面：压板只在 box 里落下，被压的东西要摞在 box 底部`);
    }
  });
  const top = Math.min(...rs.map((r) => r.y));
  const bot = Math.max(...rs.map((r) => r.y + r.h));
  const PH = 46; // 压板厚度
  if (top - B.y < PH + 40) throw new Error(`[Specimens.pressCompress]「box」里，items 上方只留了 ${Math.round(top - B.y)}px：要至少 ${PH + 40}px 给压板落下`);
  const after = (r) => ({ x: r.x, w: r.w, y: bot - (bot - r.y) * ratio, h: r.h * ratio });
  const newTop = bot - (bot - top) * ratio;

  // 附加的东西（压板、裂缝、标签、摘要条）都放进 box 里面这一层：box 退场时一起退场；裁掉 box 外面的部分
  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
  const layer = document.createElement('div');
  layer.className = 'cm-press-layer';
  Object.assign(layer.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none', zIndex: 25 });
  box.appendChild(layer);
  // 镜头层坐标 → 这一层自己的坐标（box 被缩放过时 k 不是 1）
  const LR = rc(layer);
  const k = LR.w / layer.offsetWidth;
  const lx = (x) => (x - LR.x) / k;
  const ly = (y) => (y - LR.y) / k;
  const W = layer.offsetWidth;

  // 压板 + 两根液压杆：杆子从 box 顶上伸下来（超出的部分被裁掉）
  const inset = 14;
  const press = document.createElement('div');
  press.className = 'cm-press';
  Object.assign(press.style, {
    position: 'absolute', left: inset + 'px', width: W - inset * 2 + 'px', height: PH + 'px', top: '0px',
    borderRadius: '10px', background: 'linear-gradient(180deg, #F0525A 0%, var(--bad) 55%, #B91C1C 100%)',
    boxShadow: '0 6px 14px rgba(127, 29, 29, 0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: '#fff', fontSize: '28px', fontWeight: 700, letterSpacing: '0.04em',
  });
  press.innerHTML = `<span>▼ ${label} ▼</span>`;
  const rodH = ly(bot) + 40; // 足够长，压到底也还连着顶
  [0.22, 0.78].forEach((p) => {
    const rod = document.createElement('i');
    Object.assign(rod.style, {
      position: 'absolute', bottom: '100%', left: `calc(${p * 100}% - 8px)`, width: '16px', height: rodH + 'px',
      background: 'linear-gradient(90deg, #64748B 0%, #E2E8F0 45%, #94A3B8 100%)', borderRadius: '3px',
    });
    press.appendChild(rod);
  });
  layer.appendChild(press);

  // 1. 压板从顶上落下，碰到最上面那条（越落越快）。落下前整层看不见，压板连投影一起藏在上沿外面
  const y0 = -PH - 24;
  const y1 = ly(top) - PH - 2;
  const y2 = ly(newTop) - PH - 2;
  const hit = at + 0.45;
  S.enter(layer, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at);
  S.enter(press, { y: y0 }, { y: y1, duration: 0.45, ease: 'power2.in' }, at);
  S.cue(hit, 'thud');
  // 碰上那一下：最上面那条先被顶一下
  S.squash(items[0], { at: hit, amount: 0.06 });

  // 2. 缓慢、沉重地压到底：每条等比压扁，往下沉；里面的字淡掉、变糊（压扁的字不给人读）
  const pressDur = 1.0;
  const p0 = hit + 0.2;
  tl.to(press, { y: y2, duration: pressDur, ease: 'power2.inOut' }, p0);
  items.forEach((el, i) => {
    const r = rs[i];
    const a = after(r);
    tl.to(el, { scaleY: ratio, y: (a.y + a.h / 2 - (r.y + r.h / 2)) / k, transformOrigin: '50% 50%', duration: pressDur, ease: 'power2.inOut' }, p0);
    const inner = el.children.length ? Array.from(el.children) : [el];
    tl.to(inner, { opacity: 0.28, filter: 'blur(1.5px)', duration: pressDur * 0.6, ease: 'power1.in' }, p0);
  });
  const down = p0 + pressDur;
  // 到底一顿：压板微微回弹
  tl.to(press, { y: y2 - 6, duration: 0.12, ease: 'power1.out' }, down);
  tl.to(press, { y: y2, duration: 0.25, ease: 'power2.in' }, down + 0.12);
  let end = down + 0.4;

  // 压完后的区域：压板到整摞下沿（镜头层坐标）
  const zy = newTop - PH - 2;
  const zone = { x: B.x + inset, y: zy, w: B.w - inset * 2, h: bot - zy };
  zone.cx = zone.x + zone.w / 2;
  zone.cy = zone.y + zone.h / 2;

  // 3. 压碎前推近（默认开）；推近来不及到位时，压碎顺延到推近到位
  let lAt = Math.max(loseAt ?? down + 0.3, down + 0.1);
  if (lose.length && focus !== null) {
    const scale = typeof focus === 'number' ? focus : Math.max(1, Math.min(1.6, 1500 / zone.w, 560 / zone.h));
    const f0 = Math.max(focusAt ?? lAt - 0.9, down + 0.05);
    const fDur = Math.max(0.5, Math.min(0.9, lAt - f0));
    U.push(S, { x: zone.cx, y: zone.cy }, { scale, at: f0, dur: fDur });
    lAt = Math.max(lAt, f0 + fDur);
  }

  // 4. 压碎：裂缝从上往下裂开、那条左右一抖、变灰，旁边亮出“已失效”
  const crushed = [];
  lose.forEach((el, n) => {
    const a = after(rs[items.indexOf(el)]);
    const t = lAt + n * 0.25;
    // 裂缝：中间宽、两头尖的锯齿形填色缝（是一道缝，不是连线），上下各伸出条目 6px
    const cx = lx(a.x + a.w * 0.62);
    const cy0 = ly(a.y) - 6;
    const ch = a.h / k + 12;
    const spine = [[0, 0], [9, 0.22], [-7, 0.45], [10, 0.7], [-3, 1]];
    const half = (f) => 4.5 * Math.sin(Math.PI * f) + 0.6;
    const left = spine.map(([dx, f]) => `${cx + dx - half(f)},${cy0 + f * ch}`);
    const right = spine.slice().reverse().map(([dx, f]) => `${cx + dx + half(f)},${cy0 + f * ch}`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'cm-crack');
    Object.assign(svg.style, { position: 'absolute', left: 0, top: 0, width: '1px', height: '1px', overflow: 'visible', pointerEvents: 'none' });
    svg.innerHTML = `<polygon points="${[...left, ...right].join(' ')}" fill="var(--bad)" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round" paint-order="stroke"/>`;
    layer.appendChild(svg);
    const crack = svg.querySelector('polygon');
    S.enter(svg, { opacity: 0 }, { opacity: 1, duration: 0.01 }, t);
    tl.fromTo(crack, { scaleY: 0, transformOrigin: '50% 0%' }, { scaleY: 1, duration: 0.18, ease: 'power2.in', immediateRender: false }, t);
    // 抖一下（左右，不转）
    tl.to(el, { x: 6, duration: 0.04, ease: 'none' }, t + 0.18);
    tl.to(el, { x: -5, duration: 0.05, ease: 'none' }, t + 0.22);
    tl.to(el, { x: 3, duration: 0.05, ease: 'none' }, t + 0.27);
    tl.to(el, { x: 0, duration: 0.08, ease: 'power1.out' }, t + 0.32);
    // 起点要写全：从 none 插值时 brightness 会从 0 开始，整条先黑一下
    tl.fromTo(el, { filter: 'grayscale(0) brightness(1)' }, { filter: 'grayscale(0.8) brightness(0.92)', duration: 0.3, immediateRender: false }, t + 0.18);
    S.cue(t + 0.18, 'block');
    // 标签：在这条右边，不跟着压扁
    const tag = document.createElement('div');
    tag.className = 'cm-crush-tag';
    tag.innerHTML = `${window.icon('x')}<span>${loseText}</span>`;
    Object.assign(tag.style, {
      position: 'absolute', zIndex: 2, display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 14px',
      borderRadius: '999px', background: 'var(--bad)', color: '#fff', fontSize: '28px', fontWeight: 700, whiteSpace: 'nowrap',
    });
    layer.appendChild(tag);
    tag.style.left = lx(a.x + a.w) - tag.offsetWidth - 16 + 'px';
    tag.style.top = ly(a.y + a.h / 2) - tag.offsetHeight / 2 + 'px';
    S.enter(tag, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.35, ease: 'back.out(2.2)' }, t + 0.25);
    crushed.push({ crack: svg, tag });
    end = Math.max(end, t + 0.6);
  });

  // 5. 合成摘要：这几条淡掉，原地出现一条深色摘要
  let summaryBar = null;
  if (fold.length) {
    const fAt = Math.max(foldAt ?? (lose.length ? lAt + 0.25 * (lose.length - 1) + 0.5 : down + 0.3), down + 0.1);
    const fa = fold.map((el) => after(rs[items.indexOf(el)]));
    const y = Math.min(...fa.map((r) => r.y));
    const h = Math.max(...fa.map((r) => r.y + r.h)) - y;
    const x = Math.min(...fa.map((r) => r.x));
    const w = Math.max(...fa.map((r) => r.x + r.w)) - x;
    summaryBar = document.createElement('div');
    summaryBar.className = 'cm-press-summary';
    summaryBar.innerHTML = `<span>${summary}</span>`;
    Object.assign(summaryBar.style, {
      position: 'absolute', left: lx(x) + 'px', top: ly(y) + 'px', width: w / k + 'px', height: Math.max(h / k, 52) + 'px', boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', padding: '0 22px', borderRadius: '12px', background: '#334155', color: '#E2E8F0',
      fontSize: '28px', fontWeight: 600,
    });
    layer.appendChild(summaryBar);
    tl.to(fold, { opacity: 0, duration: 0.3, ease: 'power1.in' }, fAt);
    S.enter(summaryBar, { opacity: 0, scaleY: 0.6 }, { opacity: 1, scaleY: 1, duration: 0.4, ease: 'power2.out' }, fAt + 0.15);
    S.cue(fAt + 0.15, 'paper');
    end = Math.max(end, fAt + 0.6);
  }
  return { end, pressed: down, crushAt: lose.length ? lAt : null, zone, press: layer, crushed, summaryBar };
};
