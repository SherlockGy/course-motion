/*
 * 动效标本的公共部分（只读共享）。
 *
 * 标本 = 一个亮点的完整演法：几步动作 + 镜头 + 时间关系 + 音效，几秒长，换一个载体也能用。
 * 和“动作”的区别：动作（S.mark、S.carry……）是一个元素上的一个变化；标本把几个动作按好看的顺序和间隔排好，
 * 替你处理“至少停多久”“等上一步做完”这类时间关系。
 *
 * 三种用法：
 *   原样参考：在自己的 scene.js 里直接调用 Specimens.名字(S, 角色, 选项)
 *   参考修改：把 specimens/<id>/specimen.js 里的函数复制进 scene.js，改个名字再改
 *   原创：只看它的样片和思路，自己用动作搭
 * 角色：你自己画面里的元素（道具的部位，例如 doc.get('value:账号')）。
 * 选项里的时间都用 S.t('L02@词') 给，改台词时长动画自动跟着走。
 * 每个标本返回 { end, ... }：end 是它最后一个动作结束的时间，接下一拍时用。
 */
(function () {
  const Specimens = window.Specimens || {};

  // 字幕带以上的画面中心（镜头推近时把目标放在这里，不放在整帧中心，免得压近字幕）
  const MID_Y = 465;

  // 量出元素在镜头层里的外框（构建时量到的是最终布局）
  function rect(S, el) {
    return CM.rectOf(el, S.camera);
  }

  /**
   * 镜头推到某个元素或点，并把它放在字幕带以上的中心。
   * target：元素，或镜头层坐标 { x, y }。返回到位的时间
   */
  function push(S, target, { scale = 1.6, at = 0, dur = 0.9 } = {}) {
    let p = target;
    if (target instanceof Element) {
      const r = rect(S, target);
      p = { x: r.cx, y: r.cy };
    }
    S.focus({ x: p.x, y: p.y }, { scale, at, dur, dy: MID_Y - 540 });
    return at + dur;
  }

  /**
   * 检查角色和必填选项：缺了就报错，写明是哪个标本、缺哪一项、该传什么。
   * spec：{ 名字: '说明' }；kind：'element' 要求是页面元素，'elements' 要求是非空元素数组，'time' 要求是数字
   */
  function need(who, obj, spec, kind) {
    for (const [k, desc] of Object.entries(spec)) {
      const v = obj[k];
      let ok = v != null;
      if (ok && kind === 'element') ok = v instanceof Element;
      if (ok && kind === 'elements') ok = Array.isArray(v) && v.length > 0 && v.every((e) => e instanceof Element);
      if (ok && kind === 'time') ok = typeof v === 'number' && Number.isFinite(v);
      if (!ok) {
        const want = { element: '一个页面元素', elements: '非空的元素数组', time: '一个时间（秒，用 S.t(...) 给）' }[kind] || '一个值';
        throw new Error(`[Specimens.${who}] 缺少「${k}」：${desc}。需要${want}，收到：${v === undefined ? '没传' : String(v)}`);
      }
    }
  }

  // 数组长度要一致（例如来源和接收位置一一对应）
  function sameLength(who, a, an, b, bn) {
    if (a.length !== b.length) throw new Error(`[Specimens.${who}]「${an}」有 ${a.length} 个，「${bn}」有 ${b.length} 个，要一一对应`);
  }

  Specimens.util = { MID_Y, rect, push, need, sameLength };
  window.Specimens = Specimens;
})();
