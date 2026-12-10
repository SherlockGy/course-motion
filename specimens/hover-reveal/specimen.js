/*
 * 标本：悬停露出真相（hover-reveal）
 *
 * 亮点：表面显示的和实际的不一样。光标移过去停住，目标变成悬停状态，旁边弹出平时看不到的真实内容，
 *       不对的那一段刷红；光标离开，提示收起。“表里不一”是观众亲眼看到的，不是旁白告诉他的。
 *
 * 角色：
 *   trigger  光标要停的东西：链接、引用来源、按钮、文件名
 *   cursor   已有的光标（可选；不给就在 trigger 右下方新建一个，移动前淡入）
 *   frame    推近时要一起框进画面的东西（可选，默认只有 trigger）：通常是 trigger 所在的整件东西，免得推近后它被画框切掉
 * 选项：
 *   html      弹出的真实内容，可用 {{名字:文字}} 标出不对的那一段
 *   at        光标开始移过去（念到“鼠标”“停在”时）
 *   revealAt  弹出提示（默认光标到位后 0.25 秒；念到“显示”“看到”时更好）。至少等光标到位
 *   bad       html 里不对的那一段的名字（可选）
 *   badAt     刷红（默认弹出后 0.5 秒；念到“另一个”“其实是”这类词时更好）
 *   leaveAt   光标离开、提示收起（可选；不给就一直留着）
 *   place     提示在 'below'（默认）/ 'above' / 'auto'（下方放不下就放上方）
 *   ui        提示里是不是界面小字（默认 true：网址、路径、来源这类不要求逐字读的）
 *   zoom      镜头推近倍数（可选）：光标出发前 0.3 秒开始，把“frame + 弹提示的地方”框在画面中间。
 *             提示是界面小字，全景下看不清；整件东西已经很大时可以不推。frame 推近后要整个留在字幕条以上，放不下就调小
 * 返回 { cursor, tip, end }：end 是最后一个动作（刷红或弹出）结束的时间
 *
 * 例：
 *   Specimens.hoverReveal(S, { trigger: mail.get('link') }, {
 *     html: 'https://{{bad:xingyun-pay.top}}/login', bad: 'bad',
 *     at: T('L03@鼠标'), revealAt: T('L03@显示'), badAt: T('L03@另一个'), leaveAt: T('L05@别点') });
 */
Specimens.hoverReveal = function (S, { trigger, cursor, frame } = {}, { html, at, revealAt, bad, badAt, leaveAt = null, place = 'below', ui = true, zoom = null } = {}) {
  const U = Specimens.util;
  U.need('hoverReveal', { trigger }, { trigger: '光标要停的东西' }, 'element');
  U.need('hoverReveal', { at }, { at: '光标开始移动的时间' }, 'time');
  if (!html) throw new Error('[Specimens.hoverReveal] 缺少「html」：弹出的真实内容');

  const r = U.rect(S, trigger);

  // 镜头：把 frame 和弹提示的地方（目标下方或上方约 90 高）一起框进来
  if (zoom) {
    const f = frame ? U.rect(S, frame) : r;
    const tipY0 = place === 'above' ? r.y - 90 : r.y + r.h;
    const top = Math.min(f.y, tipY0);
    const bottom = Math.max(f.y + f.h, tipY0 + 90);
    U.push(S, { x: f.cx, y: (top + bottom) / 2 }, { scale: zoom, at: Math.max(0, at - 0.3), dur: 0.9 });
  }

  // 光标：没给就在目标右下方新建，移动前淡入
  const cur = cursor || Props.cursor(S.camera, { x: r.x + r.w - 40, y: r.y + r.h + 120 });
  if (!cursor) S.enter(cur, { opacity: 0 }, { opacity: 1, duration: 0.2 }, Math.max(0, at - 0.2));

  // 光标停在目标偏右下的位置：不挡住目标的字
  const moveDur = 0.7;
  S.cursorTo(cur, trigger, { at, dur: moveDur, anchor: [0.66, 0.75] });
  const onAt = at + moveDur;

  // 悬停状态：目标刷一道浅底，光标离开时撤掉
  S.mark(trigger, { at: onAt - 0.1, tone: 'accent', until: leaveAt });

  // 弹出真实内容
  const rv = Math.max(revealAt ?? onAt + 0.25, onAt - 0.05);
  const tip = S.tip(trigger, html, { at: rv, ui, place, until: leaveAt != null ? leaveAt + 0.15 : null });
  let end = rv + 0.4;

  // 不对的那一段刷红：至少等提示弹稳
  if (bad) {
    const bAt = Math.max(badAt ?? rv + 0.5, rv + 0.35);
    const badEl = tip.get(bad);
    end = S.mark(badEl, { at: bAt, tone: 'bad', sfx: 'deny' });
    // 字本身也变红：提示里是小字，只靠浅底色看不出来
    S.tl.to(badEl, { color: getComputedStyle(document.documentElement).getPropertyValue('--bad').trim(), duration: 0.3, ease: 'power1.out' }, bAt);
  }

  // 光标离开：往右下挪开一点
  if (leaveAt != null) S.cursorTo(cur, { x: r.x + r.w + 60, y: r.y + r.h + 140 }, { at: leaveAt, dur: 0.6 });
  return { cursor: cur, tip, end };
};
