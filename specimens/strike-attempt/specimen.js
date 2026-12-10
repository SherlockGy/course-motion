/*
 * 标本：开始费力地做，被划掉（strike-attempt）
 *
 * 亮点：否定一种做法时不用打叉图标、不用写“不要”：先让观众看到有人开始这么做（输入框里一个字一个字地打），
 *       念到否定词时整句被划掉、收走。“不用这样”是演出来的。
 *
 * 角色：
 *   typed  打字的元素，字写进它里面（例如 Props.win 的 'typed-text'、Props.prompt 的 'request'）
 *   line   划线画在哪个元素上（可选，默认 typed 的父元素）。划线和打字不能在同一个元素上：打字会把划线一起清掉
 *   frame  推近时框进画面的东西（可选，默认 line）。通常传整个输入框所在的窗口，免得推近后窗口被画框切掉一半
 * 选项：
 *   text      打的字（十个字左右；打字时长按 cps 自动算）
 *   at        开始打字
 *   strikeAt  划掉（念到“不用”“别”这类否定词时）。至少等打完
 *   cps       每秒打几个字（默认 12）
 *   reason    为什么划掉（写进版式声明，cm info 里能看到）
 *   away      划掉后多久收走（默认 0.35 秒；传 null 不收走，划线一直留着）
 *   zoom      镜头推近倍数（可选）：开始打字前 0.4 秒推到 frame 上。输入框里是界面小字，不推近看不清在打什么。frame 要整个留在字幕条以上
 * 返回 { end }：收走（或划完）的时间
 *
 * 例：
 *   Specimens.strikeAttempt(S, { typed: win.get('typed-text'), line: win.get('typed') },
 *     { text: '本周完成：1. 首页改版…', at: T('L01@手写'), strikeAt: T('L02@不用'), reason: '不用手写：划掉' });
 */
Specimens.strikeAttempt = function (S, { typed, line, frame } = {}, { text, at, strikeAt, cps = 12, reason = '否定这种做法：划掉', away = 0.35, zoom = null } = {}) {
  const U = Specimens.util;
  U.need('strikeAttempt', { typed }, { typed: '打字的元素' }, 'element');
  U.need('strikeAttempt', { at }, { at: '开始打字的时间' }, 'time');
  if (!text) throw new Error('[Specimens.strikeAttempt] 缺少「text」：打的字');
  const ln = line || typed.parentElement;
  if (ln === typed) throw new Error('[Specimens.strikeAttempt]「line」不能和「typed」是同一个元素：打字会把划线一起清掉。传 typed 外面包着的那一层');

  // 镜头：推到打字的地方
  if (zoom) U.push(S, frame || ln, { scale: zoom, at: Math.max(0, at - 0.4), dur: 0.8 });

  // 打字：返回的是打字时长
  const typeEnd = at + S.type(typed, text, { at, cps });

  // 划掉：至少等打完
  const sAt = Math.max(strikeAt ?? typeEnd + 0.3, typeEnd + 0.05);
  let end = S.strike(ln, { at: sAt, reason });

  // 收走
  if (away != null) {
    S.vanish(ln, { at: sAt + away, y: 0 });
    end = sAt + away + 0.45;
  }
  return { end };
};
