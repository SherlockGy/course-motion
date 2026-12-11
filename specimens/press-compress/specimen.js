/*
 * 标本：压板压下来，整摞压成一行摘要（press-compress）
 *
 * 亮点：容器快满了，一块压板顺着两根液压杆从顶上压下来，碰到最上面那条“咚”一声，
 *       接着缓慢、沉重地把整摞一路压到只剩一行摘要那么高：里面的字被压没，压扁的几层合成一条摘要；
 *       压板收回去，上面空出一大片（腾出来的空间）。摘要里被压坏的那一段糊成一团，旁边标“看不清了”。
 *       “压缩只剩一行摘要、要紧的东西跟着丢了”是压出来的，不是写在字幕里的。
 *       来自 12-08 审选的标杆 M-05（液压压缩：压缩机的想法好，原片演示不完整）
 *
 * 角色：
 *   box    容器（一块有边界的区域）。items 摞在它的底部；上方留 90–150px 给压板：
 *          少于 86px 会报错；留多了，压之前上半截是空的，也不像“快满了”
 *   items  被压的那一摞（数组，从上到下），都在 box 里面；从第一条上沿到最后一条下沿至少 150px（太矮了看不出在压）。
 *          整摞都压进摘要：压的过程中字被压没，压到底这几层淡掉，原地出现摘要条
 * 选项：
 *   at        压板开始落下（念到“压缩”“压一压”这类词）。落下 0.45 秒碰到最上面那条，顿 0.2 秒，再压 1.4 秒到底
 *             （at 之后 2.05 秒压到底、摘要出现，就是返回的 pressed）
 *   summary   必填。压到底剩下的那一行摘要上的字。摘要条和被压的那一摞一样宽，一行放不下会报错。
 *             可以用 {{名字:文字}} 标出一段，配合 lost
 *   lost      摘要里被压坏的那一段：summary 里 {{名字:…}} 的名字（可选）。这一段从摘要出现起就是压扁、糊掉的，
 *             到 loseAt 再圈出来、标上 loseText
 *   loseAt    圈出看不清那一段的时间（念到“看不清”“丢了”）；默认摘要出现后 1.2 秒
 *   loseText  标签上的字（默认“看不清了”）
 *   label     压板上的字（默认“自动压缩”）。要短
 *   lift      压到底后压板收回去（默认 true）：上面空出来的一大片就是腾出来的空间。
 *             给 false 时压板停在摘要条上面，“看不清了”标签改放到摘要条下面（下面放不下会报错）
 *   focus     圈出看不清那一段之前，镜头推近摘要条，字才看得清。默认 'auto'（按摘要条的大小算倍数，最多 1.6）；
 *             给数字就用这个倍数；给 null 不动镜头（你自己管镜头时）。没有 lost 时不推
 *   focusAt   开始推近的时间（默认 loseAt 前 0.9 秒；可以给台词里先点到那件事的词）
 *   时间保护：loseAt 早于压板收回时顺延到压板收回之后（lift 为 false 时顺延到摘要出现之后）；
 *             推近来不及完成时，圈出顺延到推近到位
 * 返回 { end, pressed, crushAt, zone, press, summaryBar, lostPart, tag }：
 *   end 是最后一步完成的时间；pressed 是压到底、摘要出现的时间；
 *   crushAt 是圈出看不清那一段的时间（没有 lost 时为 null）；
 *   zone 是摘要条的区域（镜头层坐标 { x, y, w, h, cx, cy }）；
 *   press 是压板层；summaryBar 是摘要条；lostPart 是摘要里看不清的那一段；tag 是“看不清了”标签。
 *   这些都放在 box 里面：box 退场时一起退场，不用另外收
 *
 * 例：
 *   Specimens.pressCompress(S, { box: area, items: rows }, {
 *     at: T('D2@压缩'), summary: '摘要：写周报，{{req:只能用内部数据}}，加了竞品对比', lost: 'req', loseAt: T('D3@看不清'),
 *   });
 */
Specimens.pressCompress = function (S, { box, items, lose, fold } = {}, {
  at, summary, lost = null, loseAt = null, loseText = '看不清了', label = '自动压缩', lift = true,
  focus = 'auto', focusAt = null, ratio, foldAt,
} = {}) {
  const U = Specimens.util;
  // 以前的写法（压扁一半、压碎一条、几条合成摘要）已经改掉：报错并给出新写法
  if (lose !== undefined || fold !== undefined || ratio !== undefined || foldAt !== undefined) {
    throw new Error("[Specimens.pressCompress]「lose」「fold」「ratio」「foldAt」已经不用了：现在整摞会一路压成一行摘要。要标出摘要里看不清的那一段，在 summary 里用 {{名字:文字}} 标出来，再传 lost: '名字'");
  }
  U.need('pressCompress', { box }, { box: '容器' }, 'element');
  U.need('pressCompress', { items }, { items: '被压的那一摞' }, 'elements');
  U.need('pressCompress', { at }, { at: '压板开始落下的时间' }, 'time');
  U.need('pressCompress', { summary }, { summary: '压到底剩下的那一行摘要上的字' });
  const parts = [...String(summary).matchAll(/\{\{([^:{}]+):/g)].map((m) => m[1].trim());
  if (lost !== null && !parts.includes(lost)) {
    throw new Error(`[Specimens.pressCompress]「lost」是「${lost}」，但 summary 里没有 {{${lost}:…}} 这一段。summary 里标出的段：${parts.join('、') || '（没有）'}`);
  }
  if (loseAt !== null) U.need('pressCompress', { loseAt }, { loseAt: '圈出看不清那一段的时间' }, 'time');
  if (focusAt !== null) U.need('pressCompress', { focusAt }, { focusAt: '开始推近的时间' }, 'time');
  if (!(focus === 'auto' || focus === null || typeof focus === 'number')) throw new Error("[Specimens.pressCompress]「focus」只能是 'auto'、数字（推近倍数）或 null（不动镜头）");
  const cam = S.camera;
  const tl = S.tl;
  const rc = (el) => CM.rectOf(el, cam);

  // 几何（镜头层坐标）：整摞的上沿、下沿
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
  // 压到底的高度 = 摘要条的高度：整摞按比例压扁到这么高（以整摞下沿为基准）
  const SH = 60;
  const stackH = (bot - top) / (B.w / box.offsetWidth);
  if (stackH < 150) throw new Error(`[Specimens.pressCompress]「items」从第一条上沿到最后一条下沿只有 ${Math.round(stackH)}px：压成 ${SH}px 的一行摘要看不出在压，要至少 150px`);

  // 附加的东西（压板、摘要条、圈、标签）都放进 box 里面这一层：box 退场时一起退场；裁掉 box 外面的部分
  const wasStatic = getComputedStyle(box).position === 'static';
  if (wasStatic) box.style.position = 'relative';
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
  // 要量排好版的尺寸才知道放不放得下：放不下时先撤掉加进 box 的东西再报错，box 保持原样
  const fail = (msg) => {
    layer.remove();
    if (wasStatic) box.style.position = '';
    throw new Error(`[Specimens.pressCompress]${msg}`);
  };
  const ratio2 = SH / stackH;
  const after = (r) => ({ x: r.x, w: r.w, y: bot - (bot - r.y) * ratio2, h: r.h * ratio2 });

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

  // 摘要条：压到底时出现在压扁的那一摞原地，和整摞一样宽、一行高
  const sx = Math.min(...rs.map((r) => r.x));
  const sw = Math.max(...rs.map((r) => r.x + r.w)) - sx;
  const summaryBar = document.createElement('div');
  summaryBar.className = 'cm-press-summary';
  summaryBar.innerHTML = `<span>${CM.inline(summary)}</span>`;
  Object.assign(summaryBar.style, {
    position: 'absolute', left: lx(sx) + 'px', top: ly(bot) - SH + 'px', width: sw / k + 'px', height: SH + 'px', boxSizing: 'border-box',
    display: 'flex', alignItems: 'center', padding: '0 22px', borderRadius: '12px', background: '#334155', color: '#E2E8F0',
    fontSize: '28px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden',
  });
  layer.appendChild(summaryBar);
  // 被压坏的那一段：压扁、糊掉（字形还在，读不出来）。左右留出空，后面圈它时红框不压到旁边的字
  const lostPart = lost === null ? null : summaryBar.querySelector(`[data-part="${CSS.escape(lost)}"]`);
  if (lostPart) {
    Object.assign(lostPart.style, { display: 'inline-block', margin: '0 12px', transform: 'scaleY(0.42)', filter: 'blur(1.8px)', opacity: 0.8 });
    // 这一段本来就不让人读：标成界面字，机检不按“要读的字”查字号（压扁到 12px 是有意的）
    lostPart.setAttribute('data-cm-ui', '');
  }
  if (summaryBar.scrollWidth > summaryBar.clientWidth + 1) {
    fail(`「summary」太长：摘要条和被压的那一摞一样宽，只有 ${summaryBar.clientWidth}px，这行字要 ${summaryBar.scrollWidth}px。把摘要写短，或者让被压的东西更宽`);
  }

  // 看不清那一段的标签和红圈先摆好：放不下要在排任何动画之前报错。到圈出的时间才出来
  let tag = null;
  let ring = null;
  const sTop = ly(bot) - SH;
  if (lostPart) {
    // 标签：在那一段正上方（摘要条上面压完是空的），带一个朝下的小尖指着它；上面放不下才放到下面。
    // lift 为 false 时压板停在摘要条上面，标签只能放下面
    const P = rc(lostPart);
    const px = lx(P.x + P.w / 2);
    tag = document.createElement('div');
    tag.className = 'cm-crush-tag';
    tag.innerHTML = `${window.icon('x')}<span>${loseText}</span><i></i>`;
    Object.assign(tag.style, {
      position: 'absolute', zIndex: 2, display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 14px',
      borderRadius: '999px', background: 'var(--bad)', color: '#fff', fontSize: '28px', lineHeight: 1.25, fontWeight: 700, whiteSpace: 'nowrap',
    });
    layer.appendChild(tag);
    const tw = tag.offsetWidth;
    const th = tag.offsetHeight;
    const roomBelow = layer.offsetHeight - (sTop + SH + 14 + th);
    const above = lift && sTop - th - 14 >= 8;
    if (!above && roomBelow < 8) {
      fail(lift
        ? `摘要条上下都放不下“${loseText}”标签（要 ${Math.round(th + 22)}px）：box 上方留多一点，或下方留出空`
        : `lift 为 false 时压板停在摘要条上面，“${loseText}”标签要放在摘要条下面，但下面只剩 ${Math.round(roomBelow + 14 + th)}px（要 ${Math.round(th + 22)}px）：box 下方留出空，或者让压板收回（lift: true）`);
    }
    const tx = Math.max(12, Math.min(W - 12 - tw, px - tw / 2));
    tag.style.left = tx + 'px';
    tag.style.top = (above ? sTop - th - 14 : sTop + SH + 14) + 'px';
    // 小尖：用边框画的三角，对准那一段的中间
    Object.assign(tag.lastElementChild.style, {
      position: 'absolute', left: Math.max(16, Math.min(tw - 32, px - tx - 8)) + 'px', width: 0, height: 0,
      borderLeft: '8px solid transparent', borderRight: '8px solid transparent',
      ...(above ? { top: '100%', borderTop: '9px solid var(--bad)' } : { bottom: '100%', borderBottom: '9px solid var(--bad)' }),
    });

    // 圈：那一段外面一圈红框，和摘要条的字一样高
    ring = document.createElement('div');
    ring.className = 'cm-lost-ring';
    Object.assign(ring.style, {
      position: 'absolute', left: lx(P.x) - 8 + 'px', width: P.w / k + 16 + 'px', top: sTop + 9 + 'px', height: SH - 18 + 'px',
      boxSizing: 'border-box', border: '2.5px solid #F87171', borderRadius: '8px',
    });
    layer.appendChild(ring);

    // 字被压扁就是这个标本要演的“看不清了”，不是排版失误（放在所有检查之后：报错时不留下放行记录）
    S.allow('text_distorted', { el: lostPart }, '摘要里被压坏的那一段：字压扁、糊掉就是“看不清了”本身（pressCompress 的 lost）');
  }

  // 1. 压板从顶上落下，碰到最上面那条（越落越快）。落下前整层看不见，压板连投影一起藏在上沿外面
  const y0 = -PH - 24;
  const y1 = ly(top) - PH - 2;
  const y2 = ly(bot) - SH - PH - 2;
  const hit = at + 0.45;
  S.enter(layer, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at);
  S.enter(press, { y: y0 }, { y: y1, duration: 0.45, ease: 'power2.in' }, at);
  S.cue(hit, 'thud');
  // 碰上那一下：最上面那条先被顶一下
  S.squash(items[0], { at: hit, amount: 0.06 });

  // 2. 缓慢、沉重地一路压到摘要那么高：每条等比压扁、往下沉；字在前一半就被压没
  const pressDur = 1.4;
  const p0 = hit + 0.2;
  tl.to(press, { y: y2, duration: pressDur, ease: 'power2.inOut' }, p0);
  items.forEach((el, i) => {
    const r = rs[i];
    const a = after(r);
    tl.to(el, { scaleY: ratio2, y: (a.y + a.h / 2 - (r.y + r.h / 2)) / k, transformOrigin: '50% 50%', duration: pressDur, ease: 'power2.inOut' }, p0);
    const inner = el.children.length ? Array.from(el.children) : [el];
    tl.to(inner, { opacity: 0, filter: 'blur(2px)', duration: pressDur * 0.5, ease: 'power1.in' }, p0);
  });
  const down = p0 + pressDur;

  // 3. 压到底：压扁的几层淡掉，原地出现摘要条；压板到底微微一顿
  tl.to(items, { opacity: 0, duration: 0.25, ease: 'power1.in' }, down);
  S.enter(summaryBar, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.out' }, down + 0.05);
  S.cue(down + 0.05, 'paper');
  tl.to(press, { y: y2 - 6, duration: 0.12, ease: 'power1.out' }, down);
  tl.to(press, { y: y2, duration: 0.25, ease: 'power2.in' }, down + 0.12);
  let end = down + 0.4;
  // 压板收回去：上面空出来的一大片就是腾出来的空间
  if (lift) {
    tl.to(press, { y: y0, duration: 0.7, ease: 'power2.inOut' }, down + 0.45);
    end = down + 1.15;
  }

  // 摘要条的区域（镜头层坐标）
  const zone = { x: sx, y: bot - SH * k, w: sw, h: SH * k };
  zone.cx = zone.x + zone.w / 2;
  zone.cy = zone.y + zone.h / 2;


  // 4. 圈出摘要里看不清的那一段：先推近（默认开），再圈、标“看不清了”
  let lAt = null;
  if (lostPart) {
    // 压板收回时会扫过摘要条上方：标签在上方，圈出要等压板收完（lift 为 false 时标签在下方，摘要出现后就行）
    lAt = Math.max(loseAt ?? down + 1.2, lift ? down + 1.15 : down + 0.4);

    if (focus !== null) {
      const T = rc(tag);
      const fz = { x: zone.x, y: Math.min(zone.y, T.y), w: zone.w };
      fz.h = Math.max(zone.y + zone.h, T.y + T.h) - fz.y;
      const scale = typeof focus === 'number' ? focus : Math.max(1, Math.min(1.6, 1500 / fz.w, 560 / fz.h));
      const f0 = Math.max(focusAt ?? lAt - 0.9, down + 0.3);
      const fDur = Math.max(0.5, Math.min(0.9, lAt - f0));
      U.push(S, { x: fz.x + fz.w / 2, y: fz.y + fz.h / 2 }, { scale, at: f0, dur: fDur });
      lAt = Math.max(lAt, f0 + fDur);
    }

    S.enter(ring, { opacity: 0, scale: 1.15 }, { opacity: 1, scale: 1, duration: 0.25, ease: 'power2.out' }, lAt);
    S.enter(tag, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.35, ease: 'back.out(2.2)' }, lAt + 0.1);
    S.cue(lAt, 'block');
    end = Math.max(end, lAt + 0.45);
  }

  return { end, pressed: down, crushAt: lAt, zone, press: layer, summaryBar, lostPart, tag };
};
