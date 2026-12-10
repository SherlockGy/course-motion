/*
 * 标本：只留关键几处，下判定（verdict-veil）
 *
 * 亮点：前面逐处指出的问题，收束时一次摆在一起：其余蒙上一层白纱，只留这几处清楚；然后在空白处盖上判定章。
 *       观众最后一眼看到的是“证据 + 结论”，不是一行总结字幕。
 *
 * 角色：
 *   keep   要留出来的几处（通常是前面已经指出、刷过底色的）
 *   owner  判定章盖在哪件东西上
 * 选项：
 *   at        白纱出现（念到“这几处”“两处”时）
 *   stampAt   盖章（念到结论词时）。至少等白纱出现后 0.6 秒
 *   text      章上的字（例如“钓鱼邮件”“会被退回”）
 *   tone      'bad'（默认）/ 'warn' / 'good'
 *   prefer    章的位置偏好 [横, 竖]，0–1（默认右下 [0.78, 0.66]）；会自动避开文字
 *   veilUntil 白纱撤掉的时间（默认盖章前 0.15 秒撤掉：章盖下来时画面恢复正常，章和证据同时看得清）
 *   zoom      先把镜头拉到能同时看到 owner 整件（可选：给倍数，在 at 前 0.3 秒开始）
 * 返回 { end, stamp }
 *
 * 例：
 *   Specimens.verdictVeil(S, { keep: [addr, link, tip], owner: mail },
 *     { at: T('L04@两处'), stampAt: T('L04@钓鱼'), text: '钓鱼邮件' });
 */
Specimens.verdictVeil = function (S, { keep, owner } = {}, { at, stampAt, text, tone = 'bad', prefer = [0.78, 0.66], veilUntil = null, zoom = null } = {}) {
  const U = Specimens.util;
  U.need('verdictVeil', { keep }, { keep: '要留出来的几处' }, 'elements');
  U.need('verdictVeil', { owner }, { owner: '判定章盖在哪件东西上' }, 'element');
  U.need('verdictVeil', { at, stampAt }, { at: '白纱出现的时间', stampAt: '盖章的时间' }, 'time');
  if (!text) throw new Error('[Specimens.verdictVeil] 缺少「text」：章上的字');

  // 镜头拉到能看到整件
  if (zoom) U.push(S, owner, { scale: zoom, at: Math.max(0, at - 0.3), dur: 0.9 });

  // 白纱：只留这几处
  const sAt = Math.max(stampAt, at + 0.6);
  S.spotlight(keep, { at, dur: 0.45, until: veilUntil ?? sAt - 0.15 });

  // 判定章：自动避开文字
  const stamp = S.stamp(owner, text, { at: sAt, tone, prefer });
  return { end: sAt + 0.6, stamp };
};
