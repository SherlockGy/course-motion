/*
 * 标本：推近圈出一个细节（zoom-detail）
 *
 * 亮点：台词还在铺垫（“看起来都对”）时，镜头就开始慢慢凑过去，念到指向词时正好到位；
 *       先圈出来（“就是这里”），再刷底色（“它不对”）。观众的视线被镜头一路带到那一个字上。
 *
 * 角色：
 *   target  要看清的那一小段：一个字符、一个数字、一个域名。最好在道具文字里用 {{名字:文字}} 标出来再取
 *   frame   镜头对准的东西（可选，默认 target 的父元素）。小细节要带着它所在的那一行一起看，观众才知道它在哪
 * 选项：
 *   at        镜头开始凑近（通常是这句台词开头）
 *   arriveAt  镜头到位（念到“账号”“发件人”这类指向词时）。和 at 不足 0.6 秒时按 0.6 秒走
 *   circleAt  圈出来（默认 = arriveAt）
 *   markAt    刷底色（默认圈完后 0.15 秒；念到“换成了”“不一样”这类判断词时更好）。至少等圈画完
 *   scale     推近倍数（默认 2）。推近后 frame 要整个留在字幕条以上，放不下就调小
 *   tone      'bad'（默认，错的）/ 'warn'（可疑）/ 'good'（对的）
 *   sfx       刷底色时的音效（默认 'deny'；cm sfx 查有哪些）
 *   ink       刷底色时字本身也变成 tone 的颜色（默认 true）。只有一两个字时底色太小，字变色才看得出来
 *   until     到这个时间收起：圈淡掉、底色退掉、字变回原来的颜色（默认不收，一直留着）。
 *             之后要把这一段原地改写（S.rewrite）时，until 给改写开始的时间，否则新字也是红的、旧圈还套在上面
 * 返回 { end, circle }：end 是底色刷完的时间，circle 是圈的元素（不用 until 时也可以自己 S.vanish）
 *
 * 例：
 *   Specimens.zoomDetail(S, { target: doc.get('bad'), frame: doc.get('field:账号') },
 *     { at: T('L02'), arriveAt: T('L02@账号'), circleAt: T('L02@一位'), markAt: T('L02@不一样') });
 */
Specimens.zoomDetail = function (S, { target, frame } = {}, { at, arriveAt, circleAt, markAt, scale = 2, tone = 'bad', sfx = 'deny', ink = true, until = null } = {}) {
  const U = Specimens.util;
  U.need('zoomDetail', { target }, { target: '要圈出的那一小段' }, 'element');
  U.need('zoomDetail', { at, arriveAt }, { at: '镜头开始凑近的时间', arriveAt: '镜头到位的时间' }, 'time');

  // 镜头：慢慢凑近，念到指向词时到位
  const dur = Math.max(0.6, arriveAt - at);
  U.push(S, frame || target.parentElement, { scale, at, dur });

  // 圈：线宽按推近倍数缩小，推近后看起来是正常粗细
  const cAt = circleAt ?? at + dur;
  const circleDur = 0.55;
  const circle = S.circle(target, { at: cAt, dur: circleDur, pad: 6, width: 4.4 / scale, tone, until });

  // 刷底色：至少等圈画完
  const mAt = Math.max(markAt ?? cAt + circleDur + 0.15, cAt + circleDur);
  const end = S.mark(target, { at: mAt, tone, sfx, until });
  if (ink) {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--' + tone).trim();
    // 收起时变回原来的颜色：原色在构建时量（这时还没变色）
    const orig = getComputedStyle(target).color;
    S.tl.to(target, { color: c, duration: 0.3, ease: 'power1.out' }, mAt);
    if (until != null) S.tl.to(target, { color: orig, duration: 0.35, ease: 'power1.inOut' }, until);
  }
  return { end, circle };
};
