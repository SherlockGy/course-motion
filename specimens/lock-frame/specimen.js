/*
 * 标本：锁在框里，外面的够不到（lock-frame）
 *
 * 亮点：镜头拉远，一圈框从外面收紧，“咔”一声咬死在目标外沿，顶上亮出锁的标签；
 *       框外的东西一个个往里冲，撞在框上被弹回去，变灰、打叉。
 *       “被限制在这里、外面的都够不到”是撞出来的，不是写在卡片上的。
 *       来自 12-08 审选的标杆 A-01（锁框）和 S-01（锁框咬合音，声画严卡）
 *
 * 角色：
 *   target   被锁住的东西（一个窗口、一个页面、一个工具）
 *   outside  框外够不到的东西（数组）。要在 target 的左右或上下摆开，不要压在框上
 * 选项：
 *   at        镜头开始拉远（把 target 和 outside 一起框进画面）。给 null 时不动镜头
 *   lockAt    框收紧、咬死的时间（念到“只能”“始终”“关在”这类词）。咬死那一帧响锁定音
 *   label     锁标签上的字（例如“只能在这个页面里”）。要短，8 个字以内
 *   revealAt  框外的东西出现（默认咬死后 0.25 秒）；reveal: false 时不管出现（你自己已经让它们出现了）
 *   tryAt     往里冲的时间：一个数（之后每个间隔 stagger）或数组（逐个对台词里的词）。默认出现后 0.5 秒
 *   stagger   默认 0.45 秒
 *   reasons   每个东西被弹回后，它正下方那行红字（数组，可选；默认“进不去”）。要短，6 个字以内
 *   tone      框的颜色（默认 'warn' 橙色；'bad' 红色）
 *   pad       框离 target 外沿多远（默认 14）
 * 返回 { end, frame, tag, notes }：end 是最后一个打叉完成的时间；frame、tag 是框和锁标签，notes 是各自下方的红字，之后都可以 S.vanish
 *
 * 框外的东西下方要留出约 60px 放红字
 *
 * 例：
 *   Specimens.lockFrame(S, { target: page, outside: [fin, hr, disk, admin] }, {
 *     at: T('D1'), lockAt: T('D1@只能'), label: '只能在这一页',
 *     tryAt: [T('D2@财务'), T('D2@人事'), T('D2@共享盘'), T('D2@后台')],
 *   });
 */
Specimens.lockFrame = function (S, { target, outside = [] } = {}, {
  at = null, lockAt, label, revealAt = null, reveal = true, tryAt = null, stagger = 0.45,
  reasons = [], tone = 'warn', pad = 14,
} = {}) {
  const U = Specimens.util;
  U.need('lockFrame', { target }, { target: '被锁住的东西' }, 'element');
  U.need('lockFrame', { lockAt }, { lockAt: '框收紧咬死的时间' }, 'time');
  if (!label) throw new Error('[Specimens.lockFrame] 缺少「label」：锁标签上的字，例如“只能在这个页面里”');
  if (outside.length) U.need('lockFrame', { outside }, { outside: '框外够不到的东西' }, 'elements');
  if (Array.isArray(tryAt)) U.sameLength('lockFrame', outside, 'outside', tryAt, 'tryAt');
  const cam = S.camera;
  const tl = S.tl;
  const rc = (el) => CM.rectOf(el, cam);
  const tr = rc(target);

  // 先算好每个框外的东西从哪一侧撞过来（离框最远的方向），位置不对就在创建任何元素之前报错
  const fr = { x: tr.x - pad, y: tr.y - pad, w: tr.w + pad * 2, h: tr.h + pad * 2 };
  const plans = outside.map((el, i) => {
    const r = rc(el);
    const gaps = { left: fr.x - (r.x + r.w), right: r.x - (fr.x + fr.w), top: fr.y - (r.y + r.h), bottom: r.y - (fr.y + fr.h) };
    const side = Object.keys(gaps).reduce((a, b) => (gaps[b] > gaps[a] ? b : a));
    if (gaps[side] < 12) throw new Error(`[Specimens.lockFrame] outside 第 ${i + 1} 个（${CM.describe(el)}）离框太近或压在框上：要摆在 target 的外面，留出冲的距离`);
    return { r, side, gap: gaps[side] };
  });

  // 镜头：拉远，把 target 和框外的东西一起放进画面（字幕带以上）
  if (at != null) {
    const all = [tr, ...outside.map(rc)];
    const x0 = Math.min(...all.map((r) => r.x)) - 60;
    const y0 = Math.min(...all.map((r) => r.y)) - 70; // 上方多留一点给锁标签
    const x1 = Math.max(...all.map((r) => r.x + r.w)) + 60;
    const y1 = Math.max(...all.map((r) => r.y + r.h)) + 40;
    const scale = Math.min(1.6, 1760 / (x1 - x0), 860 / (y1 - y0));
    U.push(S, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, { scale, at, dur: Math.max(0.6, lockAt - at - 0.1) });
  }

  // 框：从外面 90px 处收紧到 pad，越收越快（power3.in），贴合那一帧就是咬死的时刻
  const color = `var(--${tone})`;
  const radius = parseFloat(getComputedStyle(target).borderRadius) || 16;
  const frame = document.createElement('div');
  frame.className = 'cm-lock-frame';
  Object.assign(frame.style, {
    position: 'absolute', left: tr.x - pad + 'px', top: tr.y - pad + 'px', width: tr.w + pad * 2 + 'px', height: tr.h + pad * 2 + 'px',
    border: `4px solid ${color}`, borderRadius: radius + pad + 'px', boxShadow: `0 0 0 8px var(--${tone}-soft)`,
    pointerEvents: 'none', zIndex: 30, transformOrigin: '50% 50%',
  });
  cam.appendChild(frame);
  const closeDur = 0.45;
  const t0 = lockAt - closeDur; // 从这时开始收，lockAt 正好咬死
  const grow = 1 + 180 / Math.max(tr.w, tr.h);
  S.enter(frame, { opacity: 0, scale: grow }, { opacity: 1, scale: 1, duration: closeDur, ease: 'power3.in' }, t0);
  // 咬合：框和目标一起轻轻一震（框往里多咬一点再回来），同一帧响锁定音（S-01：声画严卡）
  tl.to(frame, { scale: 0.985, duration: 0.05, ease: 'power1.out' }, lockAt);
  tl.to(frame, { scale: 1, duration: 0.35, ease: 'elastic.out(1.2, 0.5)' }, lockAt + 0.05);
  S.squash(target, { at: lockAt, amount: 0.02, dir: 'x' });
  S.cue(lockAt, 'block');

  // 锁标签：骑在框的上沿正中，自带底色盖住边线
  const tag = document.createElement('div');
  tag.className = 'cm-lock-tag';
  tag.innerHTML = `${window.icon('lock')}<span>${label}</span>`;
  Object.assign(tag.style, {
    position: 'absolute', zIndex: 31, display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 16px',
    borderRadius: '999px', background: color, color: '#fff', fontSize: '28px', fontWeight: 700, whiteSpace: 'nowrap',
  });
  cam.appendChild(tag);
  tag.style.left = tr.x + tr.w / 2 - tag.offsetWidth / 2 + 'px';
  tag.style.top = tr.y - pad - tag.offsetHeight / 2 + 'px';
  S.enter(tag, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(2.2)' }, lockAt + 0.05);

  if (!outside.length) return { end: lockAt + 0.45, frame, tag, notes: [] };

  // 框外的东西出现
  const rvAt = revealAt ?? lockAt + 0.25;
  if (reveal) S.appear(outside, { at: rvAt, dur: 0.45, y: 16, stagger: 0.1, sfx: 'paper' });

  // 往里冲、撞框、弹回、变灰、打叉
  const firstTry = Array.isArray(tryAt) ? null : tryAt ?? rvAt + 0.45 + 0.1 * outside.length + 0.5;
  const notes = [];
  let end = lockAt + 0.45;
  outside.forEach((el, i) => {
    const t = Array.isArray(tryAt) ? tryAt[i] : firstTry + i * stagger;
    const { r, side, gap } = plans[i];
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    // 撞点是框的外沿再往外 6px（不压进框线）
    const d = gap - 6;
    const v = { left: [d, 0], right: [-d, 0], top: [0, d], bottom: [0, -d] }[side];
    const hit = t + 0.32;
    // 冲过去（越来越快），撞上的点在框沿上
    tl.to(el, { x: v[0], y: v[1], duration: 0.32, ease: 'power2.in' }, t);
    tl.to(el, { x: 0, y: 0, duration: 0.5, ease: 'back.out(1.8)' }, hit);
    S.squash(el, { at: hit, amount: 0.08, dir: v[0] ? 'x' : 'y' });
    const px = side === 'left' ? fr.x : side === 'right' ? fr.x + fr.w : Math.min(Math.max(cx, fr.x + 30), fr.x + fr.w - 30);
    const py = side === 'top' ? fr.y : side === 'bottom' ? fr.y + fr.h : Math.min(Math.max(cy, fr.y + 30), fr.y + fr.h - 30);
    S.pulse({ x: px, y: py }, { at: hit, color: 'var(--bad)', size: 90, width: 3 });
    S.cue(hit, 'thud');
    // 变灰：只灰掉里面的内容，卡片底色不变
    const inner = Array.from(el.children);
    tl.to(inner.length ? inner : el, { filter: 'grayscale(1)', opacity: 0.45, duration: 0.35, ease: 'power1.inOut' }, hit + 0.2);
    // 正下方一行红字：✕ 原因（小卡片上放徽章会压字，所以放在下面）
    const note = document.createElement('div');
    note.className = 'cm-lock-note';
    note.innerHTML = `${window.icon('x')}<span>${reasons[i] || '进不去'}</span>`;
    Object.assign(note.style, {
      position: 'absolute', zIndex: 31, display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 14px',
      borderRadius: '999px', background: 'var(--bad-soft)', color: 'var(--bad)', fontSize: '28px', fontWeight: 650, whiteSpace: 'nowrap',
    });
    cam.appendChild(note);
    note.style.left = cx - note.offsetWidth / 2 + 'px';
    note.style.top = r.y + r.h + 12 + 'px';
    S.enter(note, { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, hit + 0.3);
    notes.push(note);
    end = Math.max(end, hit + 0.7);
  });
  return { end, frame, tag, notes };
};
