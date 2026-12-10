/*
 * 标本：换个形态（morph-into）
 *
 * 亮点：旧的东西里面的内容先淡掉，只剩外壳；外壳的位置、大小、圆角、边框一起变成新东西的样子，
 *       外壳到位的那一刻新东西的内容浮上来，接着轻轻一压。观众的视线一直跟着同一个外壳，
 *       明白“还是那个东西，换了个形态”（网页变成手机、表格变成看板、单据变成归档卡）。
 *       来自 12-08 审选的标杆 U-02（跨形态变形：网页框收成手机）
 *
 * 角色：
 *   from  现在的样子（已经在画面上）
 *   to    变成的样子：先摆在它最终的位置上，不用自己隐藏，标本会在变形前藏好它
 * 选项：
 *   at       开始变（念到“装进手机”“变成”这类词）
 *   dur      外壳变形的时长（默认 0.75 秒；距离远、大小差得多时可以给到 1.1）
 *   camera   变形时镜头跟到新位置：{ scale }（可选；不给就不动镜头）
 *   sfx      变形的音效（默认 'whoosh'）
 * 返回 { end, shell }：end 是新东西落定的时间；shell 是变形用的外壳（落定后已经淡掉）
 *
 * from 和 to 的外框差别越大越好看（横的变竖的、大的变小的）；两者都要是有底色或边框的“一件东西”，
 * 外壳的起止样子就取自它们的底色、边框和圆角
 *
 * 例：
 *   Specimens.morphInto(S, { from: page, to: phone }, { at: T('D2@装进'), camera: { scale: 1.2 } });
 */
Specimens.morphInto = function (S, { from, to } = {}, { at, dur = 0.75, camera = null, sfx = 'whoosh' } = {}) {
  const U = Specimens.util;
  U.need('morphInto', { from, to }, { from: '现在的样子', to: '变成的样子' }, 'element');
  U.need('morphInto', { at }, { at: '开始变的时间' }, 'time');
  if (from === to || from.contains(to) || to.contains(from)) throw new Error('[Specimens.morphInto]「from」和「to」要是两件分开的东西：to 先摆在最终位置，标本会先藏好它');
  const cam = S.camera;
  const tl = S.tl;
  const A = CM.rectOf(from, cam);
  const B = CM.rectOf(to, cam);
  const fa = getComputedStyle(from);
  const fb = getComputedStyle(to);
  const look = (cs) => ({
    borderRadius: (parseFloat(cs.borderTopLeftRadius) || 0) + 'px',
    borderWidth: Math.max(1, parseFloat(cs.borderTopWidth) || 0) + 'px',
    borderColor: parseFloat(cs.borderTopWidth) ? cs.borderTopColor : 'rgba(15, 23, 42, 0.12)',
    backgroundColor: cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? '#FFFFFF' : cs.backgroundColor,
  });
  const la = look(fa);
  const lb = look(fb);

  // 外壳：一开始和 from 一模一样地叠在它上面
  const shell = document.createElement('div');
  shell.className = 'cm-morph-shell';
  Object.assign(shell.style, {
    position: 'absolute', left: A.x + 'px', top: A.y + 'px', width: A.w + 'px', height: A.h + 'px',
    borderStyle: 'solid', boxSizing: 'border-box', boxShadow: fa.boxShadow !== 'none' ? fa.boxShadow : 'var(--shadow-2)',
    pointerEvents: 'none', ...la,
  });
  // 外壳插在 to 前面：to 淡入时浮在外壳上面（同在镜头层时按先后叠放）
  if (to.parentElement === cam) cam.insertBefore(shell, to); else cam.appendChild(shell);

  // 1. 旧内容在旧本体里淡掉；淡完的同一刻旧本体藏起来、一模一样的外壳顶上
  //    （外壳若提前出现，会叠在旧东西上面，白底一下子把内容盖住，看不到“淡掉”）
  const fadeOut = 0.22;
  tl.to(Array.from(from.children), { opacity: 0, duration: fadeOut, ease: 'power1.in' }, at);
  tl.set(from, { opacity: 0 }, at + fadeOut);
  S.enter(shell, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at + fadeOut);

  // 2. 外壳一出现就开始变形：位置、大小、圆角、边框、底色一起过渡（先慢后快再慢；power2 起步比 power3 快，空外壳不会停在原地）
  const m0 = at + fadeOut;
  tl.to(shell, { left: B.x, top: B.y, width: B.w, height: B.h, ...lb, duration: dur, ease: 'power2.inOut' }, m0);
  if (camera) U.push(S, to, { scale: camera.scale ?? 1, at: m0, dur });
  if (sfx) S.cue(m0, sfx);

  // 3. 外壳到位的那一刻新东西浮上来，盖住外壳；完全盖住后外壳退场，再轻压一下
  //    此刻两者的外框、圆角、边框、底色完全一样，观众看到的只是内容浮现。
  //    不能在外壳还在变形时就淡入新东西：缓动收尾前外壳还差一截，会看到大小不同的两层轮廓叠在一起（穿帮）
  const land = m0 + dur;
  const fadeIn = 0.18;
  S.enter(to, { opacity: 0 }, { opacity: 1, duration: fadeIn, ease: 'power1.out' }, land);
  // 新东西完全不透明的同一刻收掉外壳，再轻压：先压的话外壳会从压扁的边上露出来，像两层
  tl.set(shell, { opacity: 0 }, land + fadeIn);
  S.squash(to, { at: land + fadeIn, amount: 0.04 });
  return { end: land + fadeIn + 0.35, shell };
};
