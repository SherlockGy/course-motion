/*
 * 标本：一大片里挑几个（pick-from-many）
 *
 * 亮点：大数不写成一个数字，而是真的铺成一大片：几百个小物件一波波落满，大数字跟着数到头，镜头从贴近拉到全景。
 *       接着框出其中几个，它们从一大片里飞出来，在一旁放大成看得清的卡片，上方落一个小数字。
 *       之后（可选）剩下的一大片一波波变色，表示“放手处理完了”；最后两组同框：小数字点亮，一大片和大数字退暗。
 *       “只是 5 个，不是 300 个”是看出来的，不是写在字幕里的。
 *       来自 2026-12-10 A/B 对照试跑 B 组（deepseek-flash 自由发挥）“三百张报销单先试跑五张”，J 认定是好的导演案例
 *
 * 导演思路（台词里有“大数和小数”的都能用，不限于抽样）：
 *   - 大数要变成看得见的量：按真实个数铺开（几百个以内照实画），不要只放一个“300”
 *   - 小数从大数里面挑出来，挑的过程要演（框出 → 飞出 → 放大），观众才知道“这几个是那一大片里的”
 *   - 结尾两组同框比，两个大号细体数字点题；亮的是要观众记住的那一边
 *
 * 角色：
 *   field  一大片铺在哪里：一个空的容器（绝对定位，给好位置和宽高）。标本往里铺 count 个小物件，顶上留一条放大数字。
 *          宽高比接近画面（例如 1120×760）最好看
 *   cards  挑出来的那几个放大后的样子：你自己做好、摆在要落下的位置（例如 field 左边画外横排一行），里面写什么都行。
 *          标本会把它们藏到 pickAt，再从 field 里对应的小物件处飞出来、放大落位；落位后里面的内容才显出来
 * 选项：
 *   count       一大片有多少个（默认 300，10–600；再多画面放不下，就画一部分并在台词或画面上说明是按比例）
 *   at          开始铺开（念到大数之前一点，例如 T('L01@三百') - 0.3；放在片头时给 0）。画面中间的从 at 前 0.25 秒开始落，
 *               片头第一帧就有东西；铺满用 spreadDur（默认 2.2 秒），大数字同时从 0 数到 count
 *   item        小物件的样子：'doc' 单据（默认）/ 'mail' 信封 / 'msg' 消息 / 'person' 人
 *   unit        数字后的单位（例如 '张'），可以不给
 *   pick        挑哪几个：小物件的序号数组（从 0 起，按行数），个数要和 cards 一样。默认取中间那一行偏右、连在一起的几个
 *   markAt      （可选）先在一大片里框出要挑的那几个，其余变淡（念到“先别急”“先挑”这类词）
 *   pickAt      飞出来、放大落位（念到“挑”“抽”这类词）。每张隔 0.13 秒出发，飞 0.8 秒
 *   fewNumAt    cards 上方的小数字出现（默认最后一张落位后 0.15 秒）
 *   releaseAt   （可选）剩下的一大片一波波变色（念到“放手”“剩下的”）。镜头先回到一大片，0.5 秒后开始变色，波浪走 releaseDur（默认 1.6 秒）
 *   releaseTone 'good' 变绿：处理完了（默认）/ 'bad' 变红：全出错了
 *   contrastAt  （可选）两组同框：镜头拉到能同时看见两组，小数字变强调色，一大片和大数字退暗，空位重新框出（念到“只是”“不是”这类词）。
 *               卡片在一大片左右两边、隔得太远时，卡片连同小数字整排平移到离一大片 120px 处再比（你挂在卡片里面的东西跟着走，
 *               放在镜头层的不跟）
 *   camera      'auto'（默认）：标本管镜头。铺开时从贴近（大数字和中间几排都在画里）拉到全景；markAt 后慢慢推向选框；
 *               pickAt 跟到卡片；releaseAt 回到一大片；contrastAt 拉到两组同框，再用 3.5 秒慢慢推向少的那一组。
 *               at 不在场景开头时，镜头在 at 那一刻直接切到近景（像剪辑切镜头），所以一大片最好单独一个场景、或在 at 前画面是空的。
 *               null：不动镜头，你自己管（卡片一般放在一大片旁边的画外，要自己跟过去）
 *   closeScale  铺开时镜头从多近开始拉远（默认 2.4）
 *   时间保护：releaseAt、contrastAt 早于卡片全部落位时，顺延到落位之后
 *
 * 返回 { end, items, picked, bigNum, smallNum, frame, landed, released, contrasted }：
 *   items 是全部小物件；picked 是被挑走的那几个（飞走后留下虚线空位）；
 *   bigNum 在 field 里面，跟着 field 退场；smallNum、frame 在镜头层，后面不需要时用 S.vanish 收；
 *   landed 是最后一张卡片落位的时间；released 是一大片变完色的时间；contrasted 是同框对比到位的时间
 *
 * 例：
 *   const r = Specimens.pickFromMany(S, { field, cards }, {
 *     count: 300, unit: '张', at: T('L01@三百') - 0.3, markAt: T('L01@先别急'),
 *     pickAt: T('L02@挑'), releaseAt: T('L04@放手'), contrastAt: T('L05@只是'),
 *   });
 */
// 整个标本包在自己的作用域里：all.js 会把所有标本拼成一个脚本，小工具不能变成全局名字
(function () {
  // 小物件的样子：ratio 是宽高比
  const ITEM_LOOK = { doc: { ratio: 0.82 }, mail: { ratio: 1.45 }, msg: { ratio: 1.6 }, person: { ratio: 0.78 } };

  // 字幕带以上的可用画面：中心在 MID_Y，上下各有多少（像素，镜头缩放前）
  const VIEW_W = 1720;
  const VIEW_H = 780;
  // 要读的字最小字号（和机检下限 28px 留一点余量）
  const MIN_TEXT = 32;

  Specimens.pickFromMany = function (S, { field, cards } = {}, {
    count = 300, at, spreadDur = 2.2, item = 'doc', unit = '', pick = null,
    markAt = null, pickAt, fewNumAt = null, releaseAt = null, releaseDur = 1.6, releaseTone = 'good',
    contrastAt = null, camera = 'auto', closeScale = 2.4,
  } = {}) {
    const U = Specimens.util;
    const who = 'pickFromMany';
    U.need(who, { field }, { field: '一大片铺在哪里（一个空容器）' }, 'element');
    U.need(who, { cards }, { cards: '挑出来放大后的那几张卡片' }, 'elements');
    U.need(who, { at }, { at: '开始铺开的时间' }, 'time');
    U.need(who, { pickAt }, { pickAt: '挑出来、飞走的时间' }, 'time');
    if (!(count >= 10 && count <= 600)) throw new Error(`[Specimens.${who}]「count」要在 10 到 600 之间，收到 ${count}：再多画面放不下，就画一部分并说明是按比例`);
    const M = cards.length;
    if (M > 12) throw new Error(`[Specimens.${who}]「cards」有 ${M} 张：挑出来的超过 12 个就不是“几个”了，卡片也排不下`);
    if (M * 3 > count) throw new Error(`[Specimens.${who}]挑 ${M} 个、一大片只有 ${count} 个：挑出来的要比一大片少得多（最多三分之一），否则看不出“一大片里挑几个”`);
    if (!ITEM_LOOK[item]) throw new Error(`[Specimens.${who}]「item」只能是 ${Object.keys(ITEM_LOOK).join(' / ')}，收到：${item}`);
    if (!['good', 'bad'].includes(releaseTone)) throw new Error(`[Specimens.${who}]「releaseTone」只能是 'good' 或 'bad'`);
    if (!(camera === 'auto' || camera === null)) throw new Error(`[Specimens.${who}]「camera」只能是 'auto' 或 null`);
    if (pickAt < at + spreadDur) throw new Error(`[Specimens.${who}]「pickAt」（${pickAt.toFixed(2)}）要在铺满之后（at + spreadDur = ${(at + spreadDur).toFixed(2)}）：还没铺满就挑，看不出是从一大片里挑的`);
    if (markAt != null && (markAt < at + spreadDur * 0.6 || markAt > pickAt)) throw new Error(`[Specimens.${who}]「markAt」要在铺得差不多（at + ${(spreadDur * 0.6).toFixed(1)} 秒）之后、pickAt 之前`);
    // 自己指定挑哪几个：在动页面之前查，出错不留下半截铺好的小物件
    if (pick != null) {
      if (!Array.isArray(pick) || pick.length !== M) throw new Error(`[Specimens.${who}]「pick」要和「cards」一样多（${M} 个），收到 ${Array.isArray(pick) ? pick.length + ' 个' : String(pick)}`);
      pick.forEach((n) => {
        if (!(Number.isInteger(n) && n >= 0 && n < count)) throw new Error(`[Specimens.${who}]「pick」里的 ${n} 不是 0 到 ${count - 1} 之间的序号`);
      });
      if (new Set(pick).size !== M) throw new Error(`[Specimens.${who}]「pick」里有重复的序号`);
    }
    injectStyle();

    const cam = S.camera;
    const tl = S.tl;
    const rc = (el) => CM.rectOf(el, cam);
    const css = getComputedStyle(document.documentElement);
    const col = (v) => css.getPropertyValue(v).trim();
    const fit = (r, maxW = VIEW_W, maxH = VIEW_H) => Math.max(0.4, Math.min(2.4, maxW / r.w, maxH / r.h));

    // ---------- 布局：顶上一条放大数字，下面按格子铺 count 个，格子比例跟着物件样子走 ----------
    if (getComputedStyle(field).position === 'static') field.style.position = 'relative';
    const FW = field.offsetWidth;
    const FH = field.offsetHeight;
    if (FW < 300 || FH < 300) throw new Error(`[Specimens.${who}]「field」只有 ${FW}×${FH}：给它绝对定位和宽高（例如 1120×760）`);
    const fr = rc(field);
    const numSize = Math.round(Math.max(72, Math.min(132, FH * 0.17)));
    const band = Math.round(numSize * 1.25);
    const grid = layoutGrid(count, FW, FH - band, ITEM_LOOK[item].ratio);
    if (grid.iw < 10) throw new Error(`[Specimens.${who}]「field」里铺 ${count} 个，每个只有 ${grid.iw.toFixed(0)}px 宽：把 field 放大或减少 count`);

    // 卡片落位的外框（构建时量到的就是落位后的样子）；小数字放在它上方
    const F = cards.map((c) => rc(c));
    const C = { x: Math.min(...F.map((r) => r.x)), y: Math.min(...F.map((r) => r.y)), x1: Math.max(...F.map((r) => r.x + r.w)), y1: Math.max(...F.map((r) => r.y + r.h)) };
    const smallSize = Math.round(numSize * 0.9);
    const smallBand = Math.round(smallSize * 1.25) + 16;
    const cardsBox = { x: C.x, y: C.y - smallBand, w: C.x1 - C.x, h: C.y1 - C.y + smallBand };

    // ---------- 镜头的几个机位（camera: 'auto' 时用；单位字号也按最远的机位算） ----------
    const fieldFit = fit(fr);
    // 同框对比时卡片靠拢：卡片在一大片左边或右边、中间空出 200px 以上时，整排平移到离一大片 GAP_NEAR 的地方，两组才大
    const GAP_NEAR = 120;
    let glide = 0;
    if (cardsBox.x + cardsBox.w < fr.x - 200) glide = fr.x - GAP_NEAR - (cardsBox.x + cardsBox.w);
    else if (cardsBox.x > fr.x + fr.w + 200) glide = fr.x + fr.w + GAP_NEAR - cardsBox.x;
    const nearBox = { ...cardsBox, x: cardsBox.x + glide };
    const ux = Math.min(fr.x, nearBox.x);
    const uy = Math.min(fr.y, nearBox.y);
    const union = { x: ux, y: uy, w: Math.max(fr.x + fr.w, nearBox.x + nearBox.w) - ux, h: Math.max(fr.y + fr.h, nearBox.y + nearBox.h) - uy };
    const farScale = camera === 'auto' ? Math.min(fieldFit, contrastAt != null ? fit(union) : fieldFit) : 1;
    // 开场近景：贴得很近，大数字那一条贴着画面上沿、下面只露出几排；落纸从这个画面的中心往外扩，镜头拉远时一大片才露出来
    const s0 = Math.max(fieldFit, closeScale);
    const close = { x: fr.cx, y: Math.min(fr.cy, fr.y + (U.MID_Y - 40) / s0) };

    // 大数字（在 field 里，跟着 field 退场）。单位按最远的机位算字号，拉远了也读得清
    const unitPx = (size) => Math.round(Math.max(size * 0.36, MIN_TEXT / farScale));
    const bigNum = document.createElement('div');
    bigNum.className = 'cm-pfm-num';
    bigNum.innerHTML = `<b>0</b>${unit ? `<span class="u" style="font-size:${unitPx(numSize)}px">${unit}</span>` : ''}`;
    Object.assign(bigNum.style, { left: '0', right: '0', top: '0', height: band + 'px', fontSize: numSize + 'px' });
    field.appendChild(bigNum);

    // 小物件：位置在构建时排好，状态（落下、变淡、空位、变色、退暗）由逐帧计算给出
    const ox = (close.x - fr.x - grid.x0) / grid.cw - 0.5;
    const oy = Math.max(0, Math.min(grid.rows - 1, (close.y - fr.y - band - grid.y0) / grid.ch - 0.5));
    const maxD = Math.max(...[[0, 0], [grid.cols - 1, 0], [0, grid.rows - 1], [grid.cols - 1, grid.rows - 1]].map(([c, r]) => Math.hypot(c - ox, r - oy))) || 1;
    const items = [];
    for (let i = 0; i < count; i++) {
      const r = Math.floor(i / grid.cols);
      const c = i % grid.cols;
      const el = document.createElement('div');
      el.className = `cm-pfm-item is-${item}`;
      el.innerHTML = '<i></i><i></i><i></i>';
      Object.assign(el.style, {
        left: grid.x0 + c * grid.cw + (grid.cw - grid.iw) / 2 + 'px',
        top: band + grid.y0 + r * grid.ch + (grid.ch - grid.ih) / 2 + 'px',
        width: grid.iw + 'px', height: grid.ih + 'px',
      });
      field.appendChild(el);
      // 从开场画面的中心往外一波波落下；每个错开一点点，不整齐划一
      const drop = at - 0.25 + spreadDur * 0.8 * (Math.hypot(c - ox, r - oy) / maxD) + jitter(i) * 0.06;
      items.push({ el, r, c, drop, hole: null, done: null, last: '' });
    }

    // 挑哪几个：默认中间那一行偏右、连在一起
    let idx = pick;
    if (idx == null) {
      const r0 = Math.min(grid.rows - 1, Math.floor(grid.rows / 2));
      const c0 = Math.max(0, Math.min(grid.cols - M, Math.round(grid.cols * 0.62) - Math.floor(M / 2)));
      idx = Array.from({ length: M }, (_, k) => Math.min(count - 1, r0 * grid.cols + c0 + k));
    }
    const picked = idx.map((n) => items[n]);
    // 一大片铺满、推近时边上的被画框切掉是有意的
    S.declare(field, 'bleed', '一大片铺满：推近时边上的小物件被画框切掉是有意的');

    // ---------- 1. 铺开：小物件一波波落下，大数字从 0 数到 count ----------
    S.enter(bigNum, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' }, Math.max(0, at - 0.2));
    S.count(bigNum.querySelector('b'), 0, count, { at: Math.max(0, at - 0.2), dur: spreadDur, ease: 'power1.inOut' });
    S.cue(Math.max(0, at - 0.1), 'paper');
    S.cue(at + 0.6, 'paper', 0.8);
    S.cue(at + 1.2, 'paper', 0.6);
    S.cue(at + spreadDur, 'thud', 0.7);

    // ---------- 2. 框出要挑的那几个（可选），其余变淡 ----------
    const P = picked.map((it) => rc(it.el));
    const pad = Math.max(6, grid.iw * 0.18);
    const fbox = { x: Math.min(...P.map((r) => r.x)) - pad, y: Math.min(...P.map((r) => r.y)) - pad };
    fbox.w = Math.max(...P.map((r) => r.x + r.w)) + pad - fbox.x;
    fbox.h = Math.max(...P.map((r) => r.y + r.h)) + pad - fbox.y;
    const frame = document.createElement('div');
    frame.className = 'cm-pfm-frame';
    Object.assign(frame.style, { left: fbox.x + 'px', top: fbox.y + 'px', width: fbox.w + 'px', height: fbox.h + 'px' });
    cam.appendChild(frame);
    S.enter(frame, { opacity: 0, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.35, ease: 'power2.out' }, markAt ?? pickAt - 0.35);
    if (markAt != null) S.cue(markAt, 'tick');

    // ---------- 3. 飞出来、放大落位 ----------
    let landed = pickAt;
    cards.forEach((card, n) => {
      const t0 = pickAt + 0.13 * n;
      const from = P[n];
      const to = F[n];
      const k0 = Math.min(from.w / to.w, from.h / to.h);
      const dx = from.cx - to.cx;
      const dy = from.cy - to.cy;
      tl.set(card, { x: dx, y: dy, scale: k0, transformOrigin: '50% 50%' }, 0);
      S.enter(card, { opacity: 0 }, { opacity: 1, duration: 0.05 }, t0);
      tl.to(card, {
        motionPath: { path: [{ x: dx, y: dy }, { x: dx / 2, y: Math.min(dy, 0) / 2 - 140 }, { x: 0, y: 0 }], curviness: 1.25 },
        scale: 1, duration: 0.8, ease: 'power2.inOut',
      }, t0);
      if (card.children.length) S.enter(Array.from(card.children), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.out' }, t0 + 0.62);
      picked[n].hole = t0;
      landed = t0 + 0.8;
    });
    // 音效：出发一声，第一张和最后一张落位各一声（每张都响会太吵）
    S.cue(pickAt, 'whoosh-short');
    S.cue(pickAt + 0.8, 'tap', 0.5);
    if (M > 1) S.cue(landed, 'tap', 0.5);
    tl.to(frame, { opacity: 0, duration: 0.25, ease: 'power1.in' }, pickAt + 0.1);

    // 小数字：在卡片上方居中，落位后升上来
    const smallNum = document.createElement('div');
    smallNum.className = 'cm-pfm-num is-small';
    smallNum.innerHTML = `<b>${M}</b>${unit ? `<span class="u" style="font-size:${unitPx(smallSize)}px">${unit}</span>` : ''}`;
    Object.assign(smallNum.style, { left: C.x + 'px', width: C.x1 - C.x + 'px', top: C.y - smallBand + 'px', height: smallBand - 16 + 'px', fontSize: smallSize + 'px' });
    cam.appendChild(smallNum);
    const nAt = fewNumAt ?? landed + 0.15;
    S.enter(smallNum, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out' }, nAt);
    S.cue(nAt, 'pop', 0.7);
    let end = Math.max(landed, nAt + 0.45);

    // ---------- 4. 放手：剩下的一大片一波波变色（可选） ----------
    let released = null;
    let relAt = null;
    if (releaseAt != null) {
      relAt = Math.max(releaseAt, landed + 0.3);
      const w0 = relAt + 0.5;
      items.forEach((it) => {
        if (picked.includes(it)) return;
        const k = 0.58 * (it.c / Math.max(1, grid.cols - 1)) + 0.42 * (it.r / Math.max(1, grid.rows - 1));
        it.done = w0 + releaseDur * k + jitter(it.r * 131 + it.c) * 0.08;
      });
      released = w0 + releaseDur + 0.1;
      S.cue(w0, releaseTone === 'good' ? 'shimmer' : 'deny');
      end = Math.max(end, released);
    }

    // ---------- 5. 同框对比（可选）：小数字点亮，一大片和大数字退暗，空位重新框出 ----------
    let contrasted = null;
    let conAt = null;
    if (contrastAt != null) {
      conAt = Math.max(contrastAt, landed + 0.3, released ?? 0);
      tl.to(bigNum, { color: col('--ink-4'), duration: 0.8, ease: 'power2.inOut' }, conAt);
      // 卡片连同小数字整排靠拢（和镜头拉远同时进行）
      if (glide) tl.to([...cards, smallNum], { x: glide, duration: 1.1, ease: 'power2.inOut' }, conAt);
      tl.to(smallNum, { color: col('--accent'), scale: 1.08, transformOrigin: '50% 100%', duration: 0.6, ease: 'back.out(2)' }, conAt + 0.3);
      tl.to(frame, { opacity: 1, duration: 0.4, ease: 'power2.out' }, conAt + 0.3);
      S.cue(conAt + 0.3, 'drop');
      contrasted = conAt + 1.2;
      end = Math.max(end, contrasted);
    }

    // ---------- 小物件的逐帧状态：只按时间算，前后跳着定位也是同样的画面 ----------
    const veilTo = relAt ?? conAt ?? Infinity;
    S.drive((t) => {
      const veil = markAt == null ? 0 : sstep(t, markAt, markAt + 0.4) * (1 - sstep(t, veilTo, veilTo + 0.4));
      const dim = conAt == null ? 0 : sstep(t, conAt, conAt + 0.8);
      for (const it of items) {
        const p = clamp((t - it.drop) / 0.42);
        const e = 1 - Math.pow(1 - p, 3);
        let state = '';
        if (it.hole != null && t >= it.hole) state = 'hole';
        else if (it.done != null && t >= it.done) state = releaseTone === 'good' ? 'done' : 'bad';
        const fade = it.hole != null ? 0 : veil * 0.45;
        const op = state === 'hole' ? 1 : Math.min(1, p * 3.2) * (1 - fade) * (1 - dim * 0.5);
        const key = `${state}|${op.toFixed(3)}|${p < 1 ? e.toFixed(3) : 1}`;
        if (key === it.last) continue;
        it.last = key;
        it.el.style.opacity = op.toFixed(3);
        it.el.style.transform = p < 1 ? `translateY(${((1 - e) * -0.7 * grid.ih).toFixed(2)}px) scale(${(0.84 + 0.16 * e).toFixed(4)})` : '';
        it.el.classList.toggle('is-hole', state === 'hole');
        it.el.classList.toggle('is-done', state === 'done');
        it.el.classList.toggle('is-bad', state === 'bad');
      }
    });

    // ---------- 镜头（camera: 'auto'） ----------
    if (camera === 'auto') {
      const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
      // 铺开：从近景拉到全景
      const view = (p, k) => ({ x: CM.W / 2 - p.x * k, y: CM.H / 2 - p.y * k + (U.MID_Y - CM.H / 2), scale: k });
      // 拉远要在挑走（镜头跟去卡片）之前走完：同一时间两段镜头会抢，画面会跳
      const pullEnd = at + 0.25 + Math.min(spreadDur + 0.6, Math.max(0.6, pickAt + 0.05 - (at + 0.25)));
      const pull = { ...view({ x: fr.cx, y: fr.cy }, fieldFit), duration: pullEnd - (at + 0.25), ease: 'power3.inOut' };
      if (at < 0.05) {
        S.enter(cam, view(close, s0), pull, at + 0.25);
      } else {
        U.push(S, close, { scale: s0, at, dur: 0 });
        tl.to(cam, pull, at + 0.25);
      }
      // 框出之后到挑走之前：慢慢推向选框，画面不停住；大数字那一条仍留在画里
      const pushAt = markAt == null ? null : Math.max(markAt + 0.1, pullEnd);
      if (pushAt != null && pickAt - pushAt > 0.4) {
        const s1 = fieldFit * 1.15;
        const fc = mid(fbox);
        const y = Math.min((fr.cy + fc.y) / 2, fr.y + (VIEW_H / 2) / s1 - 20);
        U.push(S, { x: (fr.cx + fc.x) / 2, y }, { scale: s1, at: pushAt, dur: pickAt - pushAt });
      }
      // 挑出来：镜头跟到卡片（连同上方的小数字）
      U.push(S, mid(cardsBox), { scale: Math.min(1.6, fit(cardsBox, 1600, 700)), at: pickAt + 0.1, dur: 0.8 + 0.13 * (M - 1) + 0.2 });
      // 放手：回到一大片
      if (relAt != null) U.push(S, { x: fr.cx, y: fr.cy }, { scale: fieldFit, at: relAt, dur: 0.9 });
      // 同框：两组都在画里；到位后慢慢推向少的那一组，收在“只是这几个”上，结尾不停住
      if (conAt != null) {
        const a = mid(union);
        const b = mid(nearBox);
        U.push(S, a, { scale: fit(union), at: conAt, dur: 1.2 });
        U.push(S, { x: a.x + (b.x - a.x) * 0.3, y: a.y + (b.y - a.y) * 0.3 }, { scale: fit(union) * 1.1, at: conAt + 1.2, dur: 3.5 });
      }
    }

    return { end, items: items.map((it) => it.el), picked: picked.map((it) => it.el), bigNum, smallNum, frame, landed, released, contrasted };
  };

  // ---------- 小工具 ----------
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sstep(t, a, b) { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); }

  // 固定的伪随机：同一个序号永远得到同一个值（渲染分段、前后定位都一致）
  function jitter(i) {
    const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return s - Math.floor(s);
  }

  /**
   * 在 w×h 里排 n 个宽高比为 ratio 的物件：找让物件最大的列数，能整除的列数稍微优先（最后一行不缺）。
   * 返回列数、行数、格子大小、物件大小和整块的起点（居中）
   */
  function layoutGrid(n, w, h, ratio) {
    const GAP = 0.16; // 格子里物件四周留的空，占格子的比例
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const cw = Math.min(w / cols, (h / rows) * ratio);
      const score = cw * (n % cols === 0 ? 1 : 0.95);
      if (!best || score > best.score) best = { cols, rows, cw, score };
    }
    const cw = best.cw;
    const ch = cw / ratio;
    return {
      cols: best.cols, rows: best.rows, cw, ch,
      iw: cw * (1 - GAP), ih: ch * (1 - GAP),
      x0: (w - cw * best.cols) / 2, y0: (h - ch * best.rows) / 2,
    };
  }

  // 样式只注入一次：小物件四种样子、空位、变色、大小数字、选框
  function injectStyle() {
    if (document.getElementById('cm-pfm-style')) return;
    const st = document.createElement('style');
    st.id = 'cm-pfm-style';
    st.textContent = `
.cm-pfm-item { position: absolute; box-sizing: border-box; border-radius: 7%; background: #FFFFFF; border: 1px solid rgba(14,23,38,0.16); box-shadow: 0 1px 3px rgba(14,23,38,0.10); }
.cm-pfm-item i { position: absolute; display: block; border-radius: 2px; }
.cm-pfm-item.is-doc i:nth-child(1) { left: 14%; top: 12%; width: 40%; height: 6%; background: var(--accent); }
.cm-pfm-item.is-doc i:nth-child(2) { left: 14%; top: 30%; width: 72%; height: 3.5%; background: rgba(14,23,38,0.14); }
.cm-pfm-item.is-doc i:nth-child(3) { left: 14%; top: 42%; width: 50%; height: 3.5%; background: rgba(14,23,38,0.10); }
.cm-pfm-item.is-mail i:nth-child(1) { left: 0; top: 0; width: 100%; height: 62%; background: var(--accent-soft); clip-path: polygon(0 0, 100% 0, 50% 100%); }
.cm-pfm-item.is-mail i:nth-child(2), .cm-pfm-item.is-mail i:nth-child(3) { display: none; }
.cm-pfm-item.is-msg { border-radius: 30% / 50%; background: var(--accent-soft); border-color: transparent; }
.cm-pfm-item.is-msg i:nth-child(1) { left: 16%; top: 34%; width: 62%; height: 10%; background: rgba(14,23,38,0.18); }
.cm-pfm-item.is-msg i:nth-child(2) { left: 16%; top: 56%; width: 40%; height: 10%; background: rgba(14,23,38,0.12); }
.cm-pfm-item.is-msg i:nth-child(3) { display: none; }
.cm-pfm-item.is-person { background: transparent; border-color: transparent; box-shadow: none; }
.cm-pfm-item.is-person i:nth-child(1) { left: 30%; top: 4%; width: 40%; height: 31%; border-radius: 50%; background: var(--ink-4); }
.cm-pfm-item.is-person i:nth-child(2) { left: 12%; top: 40%; width: 76%; height: 56%; border-radius: 45% 45% 12% 12%; background: var(--ink-4); }
.cm-pfm-item.is-person i:nth-child(3) { display: none; }
.cm-pfm-item.is-done { background: var(--good-soft); border-color: var(--good); }
.cm-pfm-item.is-done i:nth-child(1) { background: var(--good); }
.cm-pfm-item.is-bad { background: var(--bad-soft); border-color: var(--bad); }
.cm-pfm-item.is-bad i:nth-child(1) { background: var(--bad); }
.cm-pfm-item.is-person.is-done, .cm-pfm-item.is-person.is-bad { background: transparent; border-color: transparent; }
.cm-pfm-item.is-person.is-done i { background: var(--good); }
.cm-pfm-item.is-person.is-bad i { background: var(--bad); }
.cm-pfm-item.is-hole { background: transparent; border: 1.5px dashed var(--ink-4); box-shadow: none; }
.cm-pfm-item.is-hole i { display: none; }
.cm-pfm-num { position: absolute; display: flex; align-items: flex-end; justify-content: center; gap: 0.1em; font-family: var(--font-num); font-weight: 250; line-height: 1; letter-spacing: -0.02em; color: var(--ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cm-pfm-num .u { font-family: var(--font); font-weight: 500; color: var(--ink-3); margin-bottom: 0.14em; letter-spacing: 0; }
.cm-pfm-frame { position: absolute; box-sizing: border-box; border: 3px dashed var(--accent); border-radius: 10px; pointer-events: none; }
`;
    document.head.appendChild(st);
  }
})();
