/*
 * 标本：多米诺连锁（domino-chain）
 *
 * 亮点：一排立着的块，每块是一环（一步、一个环节）。轻轻碰倒第一块，它倒下去砸中第二块，第二块才开始倒……
 *       一块推一块，最后一块倒平在地上，或者砸中一个结果、把它震一下。
 *       “前面一环错了，后面全跟着错”是倒出来的，不是箭头连出来的。
 *       物理是算出来的：每块绕底部前沿倒下，碰到下一块的那一刻下一块才开始倒；
 *       倒下的块靠在下一块身上，下一块倒得越平，它也跟着躺得越平（按几何算靠的角度，不是写死的）。
 *       像真的多米诺一样越传越快：前几块慢，后面被撞着起步、接近匀速；大块倒得比小块沉、慢。
 *       一长排（几十块）配上镜头跟拍（follow），“做了很多步，第一步一倒全白做”最直观。
 *       每一块都要对上台词里的一环：台词只点名两三样东西时撑不起一排骨牌，换别的标本，不放空块凑数。
 *
 * 两种用法，优先 3D：
 *   3D 骨牌（推荐）：Specimens.dominoChain.row3d 搭一排有厚度的骨牌（低机位透视、正面印字、地面投影、机位），
 *       再交给本函数的 row 推倒。一长排往远处排开、镜头贴着倒下的地方追，是多米诺最好看的样子。用法见文件末尾 row3d 的说明
 *   平面块：自己画的元素交给 pieces，正侧面看。适合块上要放图标、几块一块比一块大、最后砸中一个结果（target）的短链；
 *       平面上画一长排细条容易像柱状图，一长排用 3D
 *
 * 摆法（决定倒完像不像多米诺）：块要薄、排得密。高是厚的 3–4 倍、间隔是高的 0.35–0.5 倍时，
 *       倒完一块斜靠着一块（约 65°），一看就是倒掉的多米诺；间隔接近块高时倒完是平躺着首尾相接，像一排砖。row3d 的默认尺寸已经是这样
 *
 * 角色：
 *   pieces  立着的块（数组，从左到右，至少 3 块），底边对齐在同一条地面上。块要比宽高（站着的）。
 *           每块和下一块的间隔不超过这一块高度的 0.8（离太远倒下去碰不到）。
 *           块可以是任何元素：纯色块、带图标的卡片、写着一环的小牌子。块会倒斜，字多了倒下去读不清：
 *           要让观众读的字放在块下面的地面上（不跟着倒），块上最多一个图标或两三个字
 *   target  最后被砸中的结果（可选，只用于平面块），在最后一块右边，左边是一面竖着的边（卡片、文档、道具都行），
 *           最后一块倒下去要碰得到它的左边。不给时最后一块直接倒平在地上
 *   row     Specimens.dominoChain.row3d(...) 搭的一排 3D 骨牌（和 pieces 只给一个）
 * 选项：
 *   at       碰倒第一块的时间（念到“一倒”“一个小疏忽”这类词）。第一块被轻碰一下（波纹 + 轻响），随即开始倒
 *   hitAt    最后一块砸中结果（没有结果时是倒平在地上）的时间（可选，念到“砸中”“最后”这类词，或台词末尾）。
 *            给了就按它把整串放慢或加快：只能在自然速度的 0.6–1.9 倍之间调，超出会报错并给出能用的范围
 *   nudge    第一块被碰的样子（默认 true：被碰的那一面上方一个小波纹 + 轻响）。自己用光标、飞来的东西碰它时给 false
 *   sfx      声音（默认 true）：第一块被手指轻碰（flick），每块撞上下一块一声木块相撞（clack，前几块轻、后面到顶），
 *            最后一块倒平在地上“啪嗒”（land），砸中结果“咚”（thud）
 *   jolt     砸中时结果被震开的像素（默认 10）；0 不震
 *   follow   镜头跟着倒下的地方往前追（默认 false）。一排长到画面放不下时用。
 *            平面块：true 或给镜头倍数（默认 0.7），倒下的地方停在画面左边 40% 处，块伸出画外由标本自己声明。
 *            3D 骨牌：只写 true，镜头的看向点跟着正在倒的那块走，角度和远近保持 row.look 摆好的样子
 *            （开拍前先 row.look 把机位摆到第一块上，cx 用 row.cx(0)）。两种都是最后一块倒下后镜头减速停住
 * 返回 { end, hitAt, contacts, starts }：
 *   end 是整串停稳的时间；hitAt 是最后一块砸中结果（或倒平在地上）的时间，结果的变化（印章、变色、标注）从这里接；
 *   contacts 是每一块碰到下一个东西的时间（数组）；starts 是每一块开始倒的时间（数组）。
 *   平面块不加任何新元素（第一块的波纹由 S.pulse 画在镜头层，0.8 秒后自己消失），不用另外收；
 *   3D 骨牌倒下时影子跟着拉长，波纹贴在第一块朝镜头的那一面上
 *
 * 例：
 *   // 3D 一长排：每块是一步，镜头跟着倒下的地方追（示范：做了三十步，第一步是猜的，一倒全白做）
 *   const row = Specimens.dominoChain.row3d(S, { count: 30 });
 *   row.look({ cx: row.cx(0), rx: -11, ry: 40, back: 500, sx: 820, sy: 720 }, { at: T('D4@一倒') - 0.7, dur: 0.7 });
 *   const dc = Specimens.dominoChain(S, { row }, { at: T('D4@一倒'), follow: true });
 *   // 砸中结果：几块一块比一块大，最后一块按台词砸中结果，结果的变化从 dc.hitAt 接
 *   const dc2 = Specimens.dominoChain(S, { pieces: links, target: result }, { at: T('D2@一倒'), hitAt: T('D2@砸中') });
 *   S.stamp(result, '作废', { at: dc2.hitAt + 0.2 });
 */
Specimens.dominoChain = function (S, { pieces = null, target = null, row = null } = {}, { at, hitAt = null, nudge = true, sfx = true, jolt = 10, follow = false } = {}) {
  const U = Specimens.util;
  const who = '[Specimens.dominoChain]';
  // 3D 骨牌（Specimens.dominoChain.row3d 搭的一排）：块就是 row.pieces，几何按块自己在 3D 舞台里的位置算
  if (row !== null) {
    if (!row || !row.__dm3d) throw new Error(`${who}「row」要是 Specimens.dominoChain.row3d(...) 返回的一排 3D 骨牌，收到：${String(row)}`);
    if (pieces !== null) throw new Error(`${who}「pieces」和「row」只给一个：3D 骨牌用 row，自己画的平面块用 pieces`);
    if (target !== null) throw new Error(`${who} 3D 骨牌（row）还不支持砸中结果（target）：最后一块倒平在地上，结果的变化从返回的 hitAt 接`);
    if (typeof follow === 'number') throw new Error(`${who} 3D 骨牌的远近和角度由 row.look 定，「follow」只写 true 或 false，收到：${follow}`);
    pieces = row.pieces;
  }
  U.need('dominoChain', { pieces }, { pieces: '立着的块（从左到右）' }, 'elements');
  U.need('dominoChain', { at }, { at: '碰倒第一块的时间' }, 'time');
  if (hitAt !== null) U.need('dominoChain', { hitAt }, { hitAt: '最后一块砸中结果的时间' }, 'time');
  if (target !== null && !(target instanceof Element)) throw new Error(`${who}「target」要是一个页面元素（最后被砸中的结果），收到：${String(target)}`);
  if (pieces.length < 3) throw new Error(`${who}「pieces」只有 ${pieces.length} 块：至少 3 块才看得出“一块推一块”`);
  if (!(follow === false || follow === true || (typeof follow === 'number' && follow > 0.2 && follow <= 2))) throw new Error(`${who}「follow」只能是 false、true 或镜头倍数（0.2–2 之间的数字），收到：${String(follow)}`);
  const tl = S.tl;
  const DEG = Math.PI / 180;

  // ---------- 几何：每块的外框，倒下时绕右下角转。平面块用镜头层坐标；3D 骨牌用块在舞台平面里的排版位置（不受透视影响） ----------
  const R = row ? pieces.map((p) => ({ x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight })) : pieces.map((p) => U.rect(S, p));
  const floor = R[0].y + R[0].h;
  R.forEach((r, i) => {
    if (r.h < r.w * 1.2) throw new Error(`${who} 第 ${i + 1} 块 ${Math.round(r.w)}×${Math.round(r.h)} 不是立着的：块的高度至少是宽度的 1.2 倍才倒得像`);
    if (Math.abs(r.y + r.h - floor) > 6) throw new Error(`${who} 第 ${i + 1} 块的底边（${Math.round(r.y + r.h)}）和第 1 块（${Math.round(floor)}）不在同一条地面上：底边要对齐`);
    if (i > 0) {
      const gap = r.x - (R[i - 1].x + R[i - 1].w);
      if (gap < 4) throw new Error(`${who} 第 ${i} 块和第 ${i + 1} 块挨在一起或重叠了（间隔 ${Math.round(gap)}px）：从左到右排开，中间留出倒下的空隙`);
    }
  });
  let T = null;
  if (target) {
    T = U.rect(S, target);
    const last = R[R.length - 1];
    if (T.x < last.x + last.w + 4) throw new Error(`${who}「target」要在最后一块右边，中间留出空隙（现在左边在 ${Math.round(T.x)}，最后一块右边在 ${Math.round(last.x + last.w)}）`);
  }

  // 块在角度 a（弧度，顺时针为正）时几个角的位置：P 是转轴（右下角）
  const rot = (dx, dy, a) => ({ x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) });
  const corners = (i, a) => {
    const r = R[i];
    const P = { x: r.x + r.w, y: r.y + r.h };
    const add = (v) => ({ x: P.x + v.x, y: P.y + v.y });
    return { P, BL: add(rot(-r.w, 0, a)), TL: add(rot(-r.w, -r.h, a)), TR: add(rot(0, -r.h, a)) };
  };
  // 下一个东西被碰的那一面（左边那条边）：块按它此刻的角度，结果是竖直的
  const faceOf = (j, a) => {
    if (j < R.length) { const c = corners(j, a); return { B: c.BL, T: c.TL }; }
    return { B: { x: T.x, y: T.y + T.h }, T: { x: T.x, y: T.y } };
  };
  // 第 i 块倒到多少度碰到 face：右上角碰到那一面，或者那一面的上角碰到第 i 块的右边，取先碰到的
  const contactAngle = (i, face) => {
    const r = R[i];
    const u = { x: face.T.x - face.B.x, y: face.T.y - face.B.y };
    const uu = u.x * u.x + u.y * u.y;
    const side = (a) => { const C = corners(i, a).TR; return u.x * (C.y - face.B.y) - u.y * (C.x - face.B.x); };
    const onFace = (a) => { const C = corners(i, a).TR; const t = ((C.x - face.B.x) * u.x + (C.y - face.B.y) * u.y) / uu; return t >= -0.02 && t <= 1.02; };
    let best = null;
    // 右上角扫过那一面：先粗找变号，再二分
    const s0 = side(0);
    for (let d = 0.5; d <= 90; d += 0.5) {
      const a1 = d * DEG;
      if (Math.sign(side(a1)) !== Math.sign(s0)) {
        let lo = a1 - 0.5 * DEG; let hi = a1;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (Math.sign(side(m)) === Math.sign(s0)) lo = m; else hi = m; }
        if (onFace(hi)) best = hi;
        break;
      }
    }
    // 那一面的上角落在第 i 块够得着的范围里：第 i 块的右边靠上去
    const P = corners(i, 0).P;
    const v = { x: face.T.x - P.x, y: face.T.y - P.y };
    if (Math.hypot(v.x, v.y) <= r.h) {
      const a = Math.atan2(v.x, -v.y);
      if (a > 0 && (best === null || a < best)) best = a;
    }
    return best;
  };

  // ---------- 每块倒到碰上下一个东西的角度（下一个还立着时） ----------
  const n = R.length;
  const FLAT = 90 * DEG;
  const firstContact = [];
  for (let i = 0; i < n; i++) {
    if (i === n - 1 && !T) { firstContact.push(FLAT); break; }
    const a = contactAngle(i, faceOf(i + 1, 0));
    const name = i === n - 1 ? '「target」' : `第 ${i + 2} 块`;
    if (a === null || a > 65 * DEG) {
      throw new Error(`${who} 第 ${i + 1} 块离${name}太远：倒下去${a === null ? '碰不到' : `要倒到 ${Math.round(a / DEG)}° 才碰到`}。间隔不超过这一块高度的 0.8，或者把${name}挪近一点`);
    }
    firstContact.push(a);
  }

  // 后一块倒得太平、够不着它的左边时：靠在它左下角上；左下角也够不着，就倒平在地上
  const restAngle = (j, face) => {
    const a = contactAngle(j, face);
    if (a !== null) return a;
    const P = corners(j, 0).P;
    const v = { x: face.B.x - P.x, y: face.B.y - P.y };
    if (v.y < 0 && Math.hypot(v.x, v.y) <= R[j].h) return Math.min(FLAT, Math.atan2(v.x, -v.y));
    return FLAT;
  };
  // 前面的块靠在后一块身上：从倒在最前面的那块往回推，每块的角度由它和后一块的接触算出。
  // prev 是上一刻的角度：倒下去的块不会自己立回来；
  // 后一块突然让开（例如它倒得太平、够不着了）时，前一块不是瞬移过去，而是像重力一样加速倒过去：每一步最多多转 cap
  const chainAngles = (k, ak, prev = null, cap = Infinity) => {
    const angs = new Array(n).fill(0);
    angs[k] = ak;
    for (let j = k - 1; j >= 0; j--) {
      const a = restAngle(j, faceOf(j + 1, angs[j + 1]));
      angs[j] = prev ? Math.max(prev[j], Math.min(a, prev[j] + cap)) : a;
    }
    return angs;
  };
  // 后面的块此刻的位置下，每块“该在”的角度（不限速），用来判断有没有块还在往下倒
  const settledAngles = (k, ak) => chainAngles(k, ak);
  const SPIN = 400 * DEG; // 失去依靠的块，每秒最多多转这么多

  // ---------- 时间：大块倒得慢（按高度的平方根）；第一块从静止起步最慢，
  // 后面的块被撞着起步，一块比一块快，几块之后接近匀速（只剩单独倒下时间的约四分之一）；
  // 没有结果时最后一块要转到平躺（90°），多给一点时间 ----------
  const NUDGE = nudge ? 0.08 : 0;
  const speedUp = (i) => (i === 0 ? 1.35 : 0.25 + 0.75 * Math.exp(-i / 2.2));
  const base = R.map((r, i) => Math.max(0.06, 0.42 * Math.sqrt(r.h / 200) * speedUp(i)) * (i === n - 1 && !T ? 1.8 : 1));
  const natural = NUDGE + base.reduce((s, d) => s + d, 0);
  let k = 1;
  if (hitAt !== null) {
    k = (hitAt - at - NUDGE) / (natural - NUDGE);
    const lo = (at + NUDGE + 0.6 * (natural - NUDGE)).toFixed(2);
    const hi = (at + NUDGE + 1.9 * (natural - NUDGE)).toFixed(2);
    if (k < 0.6 || k > 1.9) {
      throw new Error(`${who}「hitAt」${hitAt.toFixed(2)} 让整串倒得${k < 0.6 ? '太快' : '太慢'}：这串块自然倒完约 ${(natural).toFixed(2)} 秒，hitAt 要在 ${lo}–${hi} 之间。台词长了就把 at 往后挪，或者多加几块`);
    }
  }
  const dur = base.map((d) => d * k);

  // ---------- 排动画：每块一串关键帧（角度随时间），整串一起算，保证一直贴着 ----------
  const STEPS = 10;
  const track = pieces.map(() => []); // 每块 [{ t, a }]
  // 同一时刻只记一次（上一段的末尾就是下一段的开头）
  const push = (t, angs, upTo) => {
    for (let j = 0; j <= upTo; j++) {
      const last = track[j][track[j].length - 1];
      if (last && Math.abs(last.t - t) < 1e-6) last.a = angs[j];
      else track[j].push({ t, a: angs[j] });
    }
  };
  const starts = [];
  const contacts = [];
  let now = new Array(n).fill(0); // 每块此刻的角度
  let t = at + NUDGE;
  let lastT = t;
  for (let i = 0; i < n; i++) {
    starts.push(t);
    // 第一块从静止起步，像重力一样越倒越快；后面的块被撞着起步，起手就有速度
    const ease = i === 0 ? (x) => x * x : (x) => 0.35 * x + 0.65 * x * x;
    for (let s = 0; s <= STEPS; s++) {
      const x = s / STEPS;
      const tt = t + dur[i] * x;
      now = chainAngles(i, firstContact[i] * ease(x), now, SPIN * Math.max(0.001, tt - lastT));
      lastT = tt;
      push(tt, now, i);
    }
    t += dur[i];
    contacts.push(t);
  }
  const hit = t;

  // 砸中后整串轻轻回弹一下再落定（被挡住的那一下）；还在往下倒的块接着倒完
  let end = hit;
  const lastA = firstContact[n - 1];
  const bounce = (dt) => (T ? (dt < 0.12 ? -2.2 * (dt / 0.12) : dt < 0.3 ? -2.2 * (1 - (dt - 0.12) / 0.18) : 0) * DEG : 0);
  for (let dt = 0.05; dt <= 1.2 + 1e-9; dt += 0.05) {
    const goal = settledAngles(n - 1, lastA + bounce(dt));
    const prev = now;
    now = chainAngles(n - 1, lastA + bounce(dt), now, SPIN * 0.05);
    // 回弹那一下前面的块跟着一起动（不受“不立回来”限制）
    if (dt <= 0.3) for (let j = 0; j < n - 1; j++) if (Math.abs(prev[j] - goal[j]) < 3 * DEG) now[j] = goal[j];
    push(hit + dt, now, n - 1);
    end = hit + dt;
    if (dt >= 0.3 && now.every((a, j) => Math.abs(a - goal[j]) < 0.2 * DEG)) break;
  }

  pieces.forEach((p, j) => {
    const kf = track[j];
    tl.set(p, { transformOrigin: '100% 100%', rotation: 0 }, Math.max(0, kf[0].t - 0.001));
    let prev = kf[0].t;
    tl.to(p, {
      keyframes: kf.slice(1).map((f) => { const d = f.t - prev; prev = f.t; return { rotation: f.a / DEG, duration: Math.max(0.001, d), ease: 'none' }; }),
    }, kf[0].t);
    // 倒下的块本来就是斜的：声明有意倾斜，机检不报
    S.declare(p, 'tilt', '多米诺连锁：倒下的块现实里就是斜的');
    // 3D 骨牌的影子：和块同一串时间，倒得越平影子拖得越长
    if (row) row._shadowTrack(j, kf.map((f) => ({ t: f.t, a: f.a })));
  });

  // 第一块被轻碰：被碰的那一面上方一个小波纹 + 轻响（3D 骨牌的波纹贴在第一块朝镜头的那一面上）
  if (nudge) {
    const r0 = R[0];
    if (row) row._nudge(at);
    else S.pulse({ x: r0.x - 6, y: r0.y + r0.h * 0.22 }, { at, size: Math.max(50, r0.w * 1.1), width: 3 });
    if (sfx) S.cue(at, 'flick');
  }
  // 每块撞上下一块都有一声木块相撞的“嗒”（clack，8 个变体轮换）：
  // 前几块倒得慢、撞得轻，后面被撞着起步、力道到顶；每声再有一点轻重起伏，连起来是一串“哗啦”，不是同一个声音反复播
  const JITTER = [1, 0.9, 1.08, 0.94, 1.04, 0.88, 1.1, 0.96];
  if (sfx) {
    const hits = contacts.slice(0, -1);
    hits.forEach((c, i) => S.cue(c, 'clack', (0.6 + 0.4 * (1 - Math.exp(-i / 2.5))) * JITTER[i % JITTER.length]));
    // 一秒里超过 5 声就是连成一片的那种：这是多米诺本来的声音，标本自己写明理由
    const dense = hits.some((c) => hits.filter((d) => d >= c && d <= c + 1).length > 5);
    if (dense) S.allow('sfx_dense', { at: starts[0], until: hit + 0.1 }, '多米诺连锁：一块接一块撞上，连成一片的哗啦声就是它本来的声音');
    // 收尾：砸中结果是一声“咚”（thud）；没有结果时最后一块平拍在地上“啪嗒”（land，带两三下回弹）
    S.cue(hit, T ? 'thud' : 'land');
  }

  // 结果被砸得往右震一下，再回原位（不回弹过头，免得和靠着它的那块叠上）
  if (T && jolt) {
    tl.to(target, { x: `+=${jolt}`, duration: 0.07, ease: 'power2.out' }, hit);
    tl.to(target, { x: `-=${jolt}`, duration: 0.45, ease: 'sine.inOut' }, hit + 0.07);
    end = Math.max(end, hit + 0.52);
  }

  // 3D 骨牌的跟拍：镜头的看向点（row.look 的 cx）跟着正在倒的那块走，角度和远近保持 row.look 摆好的样子；
  // 开拍前先用 row.look 把机位摆到第一块上（cx 用 row.cx(0)）。每块之间匀速追，最后减速停在最后一块倒下的位置
  if (follow && row) {
    for (let i = 1; i < n; i++) row.look({ cx: row.cx(i) }, { at: starts[i - 1], dur: starts[i] - starts[i - 1], ease: 'none' });
    row.look({ cx: row.cx(n - 1) + R[n - 1].h / 2 }, { at: starts[n - 1], dur: hit + 0.45 - starts[n - 1], ease: 'power2.out' });
    end = Math.max(end, hit + 0.45);
  }

  // 镜头跟拍：倒下的地方（正在倒的那块的转轴）停在画面左边 40% 处；每块之间匀速追，最后减速停在最后一块上
  if (follow && !row) {
    const sc = follow === true ? 0.7 : follow;
    const lead = (0.5 - 0.4) * 1920 / sc;
    const cy = floor - Math.max(...R.map((r) => r.h)) / 2;
    const fx = (i) => R[i].x + R[i].w + lead;
    const dy = U.MID_Y - 540;
    // 起步：碰倒前 0.5 秒开始，从当前镜头过渡到跟拍倍数，第一块开始倒时到位
    S.focus({ x: fx(0), y: cy }, { scale: sc, at: Math.max(0, at - 0.5), dur: starts[0] - Math.max(0, at - 0.5), ease: 'power2.inOut', dy });
    // 每段从第 i-1 块开始倒，到第 i 块开始倒：首尾相接，不重叠
    for (let i = 1; i < n; i++) S.focus({ x: fx(i), y: cy }, { scale: sc, at: starts[i - 1], dur: starts[i] - starts[i - 1], ease: 'none', dy });
    // 收尾：最后一块倒下时减速，停在它倒下后的位置上
    const lastX = R[n - 1].x + R[n - 1].w / 2 + (T ? (T.x - R[n - 1].x) / 2 : R[n - 1].h / 2);
    S.focus({ x: lastX, y: cy }, { scale: sc, at: starts[n - 1], dur: hit + 0.45 - starts[n - 1], ease: 'power2.out', dy });
    end = Math.max(end, hit + 0.45);
    S.declare(pieces, 'bleed', '多米诺跟拍：一长排块伸出画外，镜头追着倒下的地方走');
  }

  return { end, hitAt: hit, contacts, starts };
};

/*
 * 3D 骨牌：搭一排有厚度的骨牌（低机位透视、正面印字、地面投影），交给 Specimens.dominoChain(S, { row }, ...) 推倒
 *
 * 为什么有这个：多米诺最好看的样子是低机位往远处排开、近大远小，每块是有厚度的实物；
 *   平面上画一排竖条看着像柱状图。骨牌的搭法、光影、机位都在这里，用的人只管块数和每块正面写什么
 *
 * Specimens.dominoChain.row3d(S, { count, face, size, shot }) 返回 row：
 *   count  几块（3–80）。每块是台词里的一环（一步），台词说几步就几块
 *   face   每块正面写什么：(i) => 'HTML'，默认是步数 i+1（大号数字）。正面会跟着透视变小、跟着倒下转，
 *          只放一个数字或一两个字；要观众读的字放在 3D 舞台外面（大计数、说明）
 *   size   { h: 240, t: 36, d: 130, gap: 104 }：高、厚（沿排列方向）、宽、间隔。高是厚的 3 倍以上、
 *          间隔是高的 0.35–0.5 倍时倒完一块斜靠一块
 *   shot   开场机位（见 row.look）
 * row 的用法：
 *   row.look({ cx, rx, ry, back, sx, sy }, { at, dur, ease })  机位：看向排列方向上 cx 处的地面点，
 *          它落在画面 (sx, sy)；rx 俯仰（负数是从上往下看）、ry 转向（正数时从队首一侧斜看，看得到每块正面）、
 *          back 往后退（负数是推近）。只写要变的项，dur 为 0 时直接切
 *   row.cx(i)  第 i 块（从 0 数）转轴的位置，给 look 的 cx 用
 *   row.place(from, to, { at, until })  第 from 到 to 块（从 0 数）从上方一块接一块落下立好，时间均分在 at–until；
 *          在这之前它们不出现。“一步接一步做了很多步”用它。返回每块落地的时间（数组），计数、音效从这里接；
 *          块排得密（一块接一块很快）时落得矮、落得快，免得半空里同时挂着好几块
 *   row.mark(i, { at, tone })  第 i 块整块染成提醒色（tone：bad 红、warn 橙、good 绿），数字变白。“第一步就错了”用它
 *   row.pieces / row.faces  每块的盒子和正面元素（要再加东西时用）
 * 机检：舞台本身伸出画外，row3d 自己声明；正面的字算道具上的标记（data-cm-ui），不要求逐个读得清
 */
Specimens.dominoChain.row3d = function (S, { count, face = null, size = {}, shot = {} } = {}) {
  const who = '[Specimens.dominoChain.row3d]';
  if (!Number.isInteger(count) || count < 3 || count > 80) throw new Error(`${who}「count」要是 3–80 之间的整数（几块骨牌），收到：${String(count)}`);
  if (face !== null && typeof face !== 'function') throw new Error(`${who}「face」要是一个函数 (i) => '正面的 HTML'，收到：${String(face)}`);
  const Z = { h: 240, t: 36, d: 130, gap: 104, ...size };
  for (const k of ['h', 't', 'd', 'gap']) if (!(typeof Z[k] === 'number' && Z[k] > 0)) throw new Error(`${who}「size.${k}」要是正数，收到：${String(Z[k])}`);
  if (Z.h < Z.t * 1.2) throw new Error(`${who} 骨牌高 ${Z.h} 不到厚 ${Z.t} 的 1.2 倍：立不住，也倒得不像`);
  if (Z.gap > Z.h * 0.8) throw new Error(`${who} 间隔 ${Z.gap} 超过高 ${Z.h} 的 0.8 倍：倒下去碰不到下一块`);
  const tl = S.tl;
  const pitch = Z.t + Z.gap;
  const len = (count - 1) * pitch + Z.t;
  injectStyle();

  const div = (cls, parent, style = {}) => {
    const e = document.createElement('div');
    e.className = cls;
    Object.assign(e.style, style);
    parent.appendChild(e);
    return e;
  };
  // 舞台：透视视口 → 机位三层（俯仰和平移、转向、沿排列方向滑动）→ 世界平面（排列方向是 x，向上是 -y，地面 y=0）
  const view = div('cm-dm3-view', S.camera);
  const rig = div('cm-dm3-3d', view);
  const yaw = div('cm-dm3-3d', rig);
  const world = div('cm-dm3-3d', yaw);
  div('cm-dm3-floor', world, { left: -3200 + 'px', width: len + 6400 + 'px', height: '6000px' });

  const pieces = [];
  const faces = [];
  const shadows = [];
  for (let i = 0; i < count; i++) {
    const x = i * pitch;
    // 地面投影：往右后方拖的软影 + 贴底的一圈暗（接触阴影）；外层平放在地上，内层跟着块倒下拉长
    const plane = div('cm-dm3-plane', world, { left: x - 10 + 'px', top: '0px', width: Z.t + 120 + 'px', height: Z.d + 30 + 'px', transform: `rotateX(90deg) translateY(${-Z.d / 2 - 15}px)` });
    const soft = div('cm-dm3-soft', plane);
    const ao = div('cm-dm3-ao', plane, { left: '7px', top: '12px', width: Z.t + 6 + 'px', height: Z.d + 6 + 'px' });
    shadows.push({ soft, ao });
    // 骨牌：盒子绕右下棱（沿宽度方向）倒向排列方向
    const box = div('cm-dm3-box', world, { left: x + 'px', top: -Z.h + 'px', width: Z.t + 'px', height: Z.h + 'px' });
    const side = (cls, w, h, left, top, tf) => div('cm-dm3-f ' + cls, box, { width: w + 'px', height: h + 'px', left: left + 'px', top: top + 'px', transform: tf });
    const front = side('cm-dm3-front', Z.d, Z.h, (Z.t - Z.d) / 2, 0, `rotateY(-90deg) translateZ(${Z.t / 2}px)`);
    front.innerHTML = `<b>${face ? face(i) : i + 1}</b>`;
    front.setAttribute('data-cm-ui', '');
    side('cm-dm3-back', Z.d, Z.h, (Z.t - Z.d) / 2, 0, `rotateY(90deg) translateZ(${Z.t / 2}px)`);
    side('cm-dm3-edge', Z.t, Z.h, 0, 0, `translateZ(${Z.d / 2}px)`);
    side('cm-dm3-edge2', Z.t, Z.h, 0, 0, `rotateY(180deg) translateZ(${Z.d / 2}px)`);
    side('cm-dm3-top', Z.t, Z.d, 0, (Z.h - Z.d) / 2, `rotateX(90deg) translateZ(${Z.h / 2}px)`);
    pieces.push(box);
    faces.push(front);
  }

  // 机位：三层分别动，GSAP 可以直接逐帧定位
  const cam = { cx: 0, rx: -12, ry: 38, back: 0, sx: 960, sy: 700 };
  const look = (sh = {}, { at = 0, dur = 0, ease = 'power2.inOut' } = {}) => {
    for (const k of Object.keys(sh)) if (!(k in cam) || typeof sh[k] !== 'number') throw new Error(`${who} row.look 只认 cx、rx、ry、back、sx、sy（数字），收到：${k}=${String(sh[k])}`);
    Object.assign(cam, sh);
    const go = (el, v) => (dur > 0 ? tl.to(el, { ...v, duration: dur, ease }, at) : tl.set(el, v, at));
    const r = {};
    if ('sx' in sh) r.x = sh.sx;
    if ('sy' in sh) r.y = sh.sy;
    if ('back' in sh) r.z = -sh.back;
    if ('rx' in sh) r.rotationX = sh.rx;
    if (Object.keys(r).length) go(rig, r);
    if ('ry' in sh) go(yaw, { rotationY: sh.ry });
    if ('cx' in sh) go(world, { x: -sh.cx });
  };
  look({ ...cam, cx: Z.t / 2, ...shot }, { at: 0, dur: 0 });

  const cx = (i) => i * pitch + Z.t;

  // 一块接一块落下立好
  const place = (from, to, { at, until, sfx = true } = {}) => {
    if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to < count && from <= to)) throw new Error(`${who} row.place 的块号要在 0–${count - 1} 之间、from 不大于 to，收到：${from}–${to}`);
    if (typeof at !== 'number' || typeof until !== 'number' || until < at) throw new Error(`${who} row.place 要给 at 和 until（秒，until 不早于 at），收到：${String(at)}、${String(until)}`);
    const k = to - from;
    const step = k > 0 ? (until - at) / k : 0;
    // 落下用时：单独一块 0.3 秒；一块接一块很快时缩到约两块的间隔（最少 0.14 秒），高度跟着按自由落体缩
    const fallDur = k > 0 ? Math.min(0.3, Math.max(0.14, step * 2)) : 0.3;
    const drop = 200 * (fallDur / 0.3) ** 2;
    const lands = [];
    for (let i = from; i <= to; i++) {
      const t = at + (i - from) * step;
      tl.set(pieces[i], { visibility: 'hidden' }, 0);
      tl.set(shadows[i].soft.parentNode, { opacity: 0 }, 0);
      tl.set(pieces[i], { visibility: 'visible' }, t);
      tl.fromTo(pieces[i], { y: -drop }, { y: 0, duration: fallDur, ease: 'power2.in', immediateRender: false }, t);
      tl.to(shadows[i].soft.parentNode, { opacity: 1, duration: fallDur, ease: 'power2.in' }, t);
      lands.push(t + fallDur);
      // 落地轻响：每四块响一次，压低（每块都响就太密了）
      if (sfx && (i - from) % 4 === 0) S.cue(t + fallDur, 'tick', 0.35);
    }
    return lands;
  };

  // 整块染色（数字变白）
  const TONES = { bad: ['#FF7A6E', '#F0453A', '#C92F26'], warn: ['#FFB065', '#FF8A1F', '#D96A0A'], good: ['#4FD3A0', '#10B57A', '#0B8C5E'] };
  const mark = (i, { at, dur = 0.35, tone = 'bad' } = {}) => {
    if (!(Number.isInteger(i) && i >= 0 && i < count)) throw new Error(`${who} row.mark 的块号要在 0–${count - 1} 之间，收到：${String(i)}`);
    if (typeof at !== 'number') throw new Error(`${who} row.mark 要给 at（秒），收到：${String(at)}`);
    const c = TONES[tone];
    if (!c) throw new Error(`${who} row.mark 的 tone 只能是 ${Object.keys(TONES).join(' / ')}，收到：${String(tone)}`);
    const box = pieces[i];
    const tints = [];
    box.querySelectorAll('.cm-dm3-front, .cm-dm3-edge, .cm-dm3-top').forEach((fc) => {
      const front = fc.classList.contains('cm-dm3-front');
      const bg = front ? `linear-gradient(170deg, ${c[0]} 0%, ${c[1]} 70%, ${c[2]} 100%)` : fc.classList.contains('cm-dm3-top') ? c[0] : `linear-gradient(180deg, ${c[2]}, ${c[2]})`;
      tints.push(div('cm-dm3-tint', fc, { background: bg }));
    });
    tl.to(tints, { opacity: 1, duration: dur, ease: 'power2.out' }, at);
    tl.to(faces[i].querySelector('b'), { color: '#FFFFFF', duration: dur, ease: 'power2.out' }, at);
  };

  // 第一块被碰：贴在它朝镜头那一面上方的小波纹
  const nudgeAt = (at) => {
    const ring = div('cm-dm3-plane', world, { left: -2 + 'px', top: -Z.h * 0.78 + 'px', width: '0px', height: '0px', transform: 'rotateY(-90deg)' });
    const r = div('cm-dm3-ring', ring, { width: Z.d * 0.7 + 'px', height: Z.d * 0.7 + 'px', left: -Z.d * 0.35 + 'px', top: -Z.d * 0.35 + 'px' });
    tl.set(r, { opacity: 0, scale: 0.3 }, 0);
    tl.fromTo(r, { opacity: 0.95, scale: 0.3 }, { opacity: 0, scale: 1.25, duration: 0.6, ease: 'power2.out', immediateRender: false }, at);
  };

  // 影子跟着块的角度：倒得越平，软影沿排列方向拖得越长；贴底的暗变淡
  const shadowTrack = (j, kf) => {
    const { soft, ao } = shadows[j];
    const scale = (a) => 1 + (Z.h * Math.sin(a) * 0.9) / (Z.t + 120);
    tl.set([soft, ao], { transformOrigin: '0% 50%' }, 0);
    tl.set(soft, { scaleX: scale(kf[0].a) }, Math.max(0, kf[0].t - 0.001));
    let prev = kf[0].t;
    tl.to(soft, { keyframes: kf.slice(1).map((f) => { const d = f.t - prev; prev = f.t; return { scaleX: scale(f.a), duration: Math.max(0.001, d), ease: 'none' }; }) }, kf[0].t);
    const last = kf[kf.length - 1];
    tl.to(ao, { opacity: 0.45, duration: Math.max(0.05, last.t - kf[0].t), ease: 'power1.out' }, kf[0].t);
  };

  S.declare(view, 'bleed', '多米诺 3D 舞台：地面和一长排骨牌本来就伸出画外，镜头在里面移动');
  // 机检按平面拆缩放，3D 里转了 90° 的正面会被算成“横向 0px、被压扁”；画面上是正常的透视，不是拉伸
  S.allow('text_distorted', { el: view }, '多米诺 3D 舞台：骨牌正面的字是透视下的样子，机检按平面算会误判成被压扁');
  return { __dm3d: true, view, world, pieces, faces, shadows, size: Z, pitch, look, cx, place, mark, _nudge: nudgeAt, _shadowTrack: shadowTrack };

  // 样式只注入一次
  function injectStyle() {
    if (document.getElementById('cm-dm3-style')) return;
    const st = document.createElement('style');
    st.id = 'cm-dm3-style';
    st.textContent = `
.cm-dm3-view { position: absolute; inset: 0; perspective: 1500px; perspective-origin: 50% 36%; overflow: hidden; }
.cm-dm3-3d { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-style: preserve-3d; }
.cm-dm3-floor { position: absolute; top: 0; transform-origin: 50% 0; transform: rotateX(90deg) translateY(-50%);
  background: radial-gradient(ellipse 30% 40% at 30% 50%, rgba(255,255,255,0.85), rgba(255,255,255,0) 100%); }
.cm-dm3-plane { position: absolute; transform-style: flat; transform-origin: 0 0; }
.cm-dm3-soft { position: absolute; inset: 0; background: rgba(28, 46, 84, 0.13); filter: blur(14px); border-radius: 30px; }
.cm-dm3-ao { position: absolute; background: rgba(28, 46, 84, 0.28); filter: blur(4px); border-radius: 6px; }
.cm-dm3-ring { position: absolute; border-radius: 50%; border: 4px solid var(--accent); box-sizing: border-box; }
.cm-dm3-box { position: absolute; transform-style: preserve-3d; transform-origin: 100% 100%; }
.cm-dm3-f { position: absolute; display: block; backface-visibility: hidden; overflow: hidden; }
.cm-dm3-front { background: linear-gradient(170deg, #FFFFFF 0%, #F6F8FB 60%, #E9EEF5 100%); border-radius: 10px;
  box-shadow: inset 0 2px 0 rgba(255,255,255,1), inset 0 0 0 1px rgba(14,23,38,0.05); display: flex; align-items: center; justify-content: center; }
.cm-dm3-front b { position: relative; z-index: 1; font: 700 78px/1 var(--font-num); color: var(--accent); letter-spacing: -3px; white-space: nowrap; }
.cm-dm3-back { background: #E3E9F1; border-radius: 10px; }
.cm-dm3-edge { background: linear-gradient(180deg, #D3DCE8, #BCC8D8); border-radius: 5px; }
.cm-dm3-edge2 { background: #CBD4E0; }
.cm-dm3-top { background: linear-gradient(90deg, #FFFFFF, #F1F5FA); border-radius: 5px; }
.cm-dm3-tint { position: absolute; inset: 0; opacity: 0; border-radius: inherit; }
`;
    document.head.appendChild(st);
  }
};
