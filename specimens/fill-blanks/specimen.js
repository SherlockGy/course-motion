/*
 * 标本：空位点名，再原地填满（fill-blanks）
 *
 * 亮点：先让观众看到“缺的就是这几样”：念到哪一样，哪个空位亮橙、虚线框变橙；
 *       补上之后，同一个位置原地改写成真值（旧的划掉淡出、新的升起刷绿），“还不能用”的章撤掉、完成徽章弹出。
 *       前后对比发生在同一个地方，观众不用左右来回对照。
 *
 * 角色：
 *   slots  空位数组：每个是要改写的值元素（Props.doc 的 'value:键'）。
 *          里面有 .is-blank 的模板文字（Props.doc 字段写 blank: true）时，点名刷在它上面，虚线框一起变橙
 *   owner  空位所在的整件东西（可选；章和徽章贴在它上面，没有 owner 就不演章和徽章）
 * 选项：
 *   pointAt  点名时间数组，和 slots 一一对应（可选；不给就不演点名，直接填）
 *   values   真值数组，和 slots 一一对应（文字或一小段 HTML）
 *   fillAt   开始改写；各空位依次间隔 stagger（默认 0.22 秒）。至少等最后一个点名刷完
 *   stamp    { text, at, tone }：开场时盖的“还不能用”章（可选，tone 默认 'warn'）。留到填完、和徽章交接时撤掉（至少停 1.2 秒）
 *   badge    { text, at }：改写完成后弹出的徽章（可选；at 不给就在最后一个改写完成时）
 * 返回 { end, badge }：end 是最后一个改写（或徽章）完成的时间
 *
 * 例：
 *   Specimens.fillBlanks(S, { slots: keys.map((k) => doc.get('value:' + k)), owner: doc }, {
 *     pointAt: [T('L01@时间'), T('L01@地点'), T('L01@主持人')], values: ['周四 14:00', '3 楼大会议室', '行政部'],
 *     fillAt: T('L02@补上'), stamp: { text: '缺信息', at: T('L01@空的') }, badge: { text: '可以发出', at: T('L02@发出去') } });
 */
Specimens.fillBlanks = function (S, { slots, owner } = {}, { pointAt = null, values, fillAt, stagger = 0.22, stamp = null, badge = null } = {}) {
  const U = Specimens.util;
  U.need('fillBlanks', { slots }, { slots: '要改写的值元素数组' }, 'elements');
  U.need('fillBlanks', { fillAt }, { fillAt: '开始改写的时间' }, 'time');
  if (!Array.isArray(values)) throw new Error('[Specimens.fillBlanks] 缺少「values」：真值数组，和 slots 一一对应');
  U.sameLength('fillBlanks', slots, 'slots', values, 'values');
  if (pointAt) U.sameLength('fillBlanks', slots, 'slots', pointAt, 'pointAt');
  if ((stamp || badge) && !owner) throw new Error('[Specimens.fillBlanks] 要演章或徽章时需要「owner」：空位所在的整件东西');

  // 开场的章：“还不能用”
  let stampEl = null;
  if (stamp) stampEl = S.stamp(owner, stamp.text, { at: stamp.at, tone: stamp.tone || 'warn', prefer: [0.78, 0.32] });

  // 点名：念到哪一样，哪个空位亮橙，虚线框也变橙
  let pointEnd = -Infinity;
  if (pointAt) {
    const warn = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim();
    slots.forEach((el, i) => {
      const blank = el.querySelector('.is-blank') || el;
      const at = pointAt[i] - 0.05;
      pointEnd = Math.max(pointEnd, S.mark(blank, { at, tone: 'warn', sfx: 'tick' }));
      if (blank !== el) S.tl.to(blank, { borderColor: warn, duration: 0.3, ease: 'power1.out' }, at);
    });
  }

  // 原地改写：至少等点名刷完
  const t0 = Math.max(fillAt, pointEnd + 0.1);
  let end = t0;
  slots.forEach((el, i) => {
    end = S.rewrite(el, values[i], { at: t0 + i * stagger });
  });

  // 完成徽章：不早于最后一个改写完成前 0.1 秒
  let badgeEl = null;
  let swapAt = end;
  if (badge) {
    const bAt = Math.max(end - 0.1, badge.at ?? end - 0.1);
    badgeEl = S.badge(owner, badge.text, { at: bAt, place: 'tr' });
    swapAt = bAt;
    end = Math.max(end, bAt + 0.5);
  }

  // 章留到填完、和徽章交接时撤掉：至少停 1.2 秒（三个字读完约 1.1 秒）
  if (stampEl) S.vanish(stampEl, { at: Math.max(swapAt - 0.3, stamp.at + 1.2), dur: 0.3 });
  return { end, badge: badgeEl };
};
