/*
 * 标本示范：多米诺连锁（domino-chain），3D 骨牌
 *
 * 故事：需求没对清楚，模型先猜了一个，顺着猜测做了三十步；第一步是猜错的，它一倒，三十步全白做
 * 每块骨牌是一步：正面印步数，第一块是“猜的需求”，块数就是台词里的“三十步”
 * 呈现：
 *   D1 第一块落下立好，镜头贴近，旁边写“第 1 步：猜的需求”（这时还看不出它是错的）
 *   D2 念“一步接一步”起，后面二十九块一块接一块落下排到远处，镜头往后拉到从队首斜看整排；左上角计数涨到“30 步”
 *   D3 镜头推回第一块，念“猜错”时整块变红，说明也变红
 *   D4 念“一倒”时第一块被碰倒，镜头贴着倒下的地方追，计数一块一块往下掉；最后一块倒平，升高拉远看整排躺倒，计数停在红色的“0 步”
 * 换内容：改 CONFIG。steps 是块数（台词里说几步就放几块）；机位在 SHOT 里
 */

const CONFIG = {
  steps: 30,
  first: '第 1 步：猜的需求',
};

// 机位（row.look）：看向排列方向上 cx 处的地面点，落在画面 (sx, sy)；rx 俯仰、ry 转向、back 后退（负数推近）
const SHOT = {
  near: { cx: 18, rx: -7, ry: 36, back: -700, sx: 880, sy: 500 },    // D1：第一块特写
  wide: { cx: 1450, rx: -19, ry: 46, back: 1350, sx: 1000, sy: 650 }, // D2 末：从队首斜看整排
  reveal: { cx: 60, rx: -9, ry: 34, back: -250, sx: 760, sy: 760 },   // D3：推回第一块
  chase: { rx: -11, ry: 40, back: 500, sx: 820, sy: 720 },            // D4：贴着倒下的地方追（cx 由标本跟着走）
  end: { cx: 1800, rx: -26, ry: 40, back: 2100, sx: 1120, sy: 640 },  // 收尾：升高拉远看整排躺倒
};

CM.scene('main', { from: 'D1', to: 'D4', pre: 0.6, post: 3.9 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;
  const div = (cls, html) => {
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = html;
    cam.appendChild(el);
    return el;
  };

  // 一排 3D 骨牌（标本搭的）：每块正面印步数
  const row = Specimens.dominoChain.row3d(S, { count: CONFIG.steps, shot: SHOT.near });

  // 舞台外面的字：左上角大计数、第一块旁边的说明
  const count = div('dm-count', '<b>1</b><span>步</span>');
  const num = count.querySelector('b');
  const tag = div('dm-tag', CONFIG.first);
  tl.set([count, tag], { opacity: 0 }, 0);

  // D1：第一块落下立好，镜头慢慢推近；说明出现
  row.place(0, 0, { at: 0.2, until: 0.2 });
  tl.set(tag, { left: 1010, top: 330 }, 0);
  S.appear(tag, { at: 0.6, dur: 0.5, y: 10 });
  row.look({ back: -790 }, { at: 0.8, dur: Math.max(1, T('D2') - 0.8), ease: 'sine.inOut' });

  // D2：念“一步接一步”起，后面的块一块接一块落下，镜头往后拉到整排；计数随落地往上涨
  const buildFrom = T('D2@一步');
  const buildTo = T('D2@三十步');
  const lands = row.place(1, CONFIG.steps - 1, { at: buildFrom, until: buildTo });
  S.vanish(tag, { at: T('D2@顺着'), dur: 0.3, y: 0 });
  row.look(SHOT.wide, { at: T('D2@顺着'), dur: buildTo + 0.6 - T('D2@顺着'), ease: 'power2.inOut' });
  S.appear(count, { at: buildFrom - 0.3, dur: 0.4, y: 12 });
  lands.forEach((t, k) => tl.set(num, { innerHTML: String(k + 2) }, t));

  // D3：推回第一块；念“猜错”时整块变红，说明重新出现并变红
  row.look(SHOT.reveal, { at: T('D3') - 0.2, dur: 1.1, ease: 'power3.inOut' });
  const reveal = T('D3@猜错');
  tl.set(tag, { left: 120, top: 560 }, reveal - 0.4);
  S.appear(tag, { at: reveal - 0.3, dur: 0.4, y: 0 });
  row.mark(0, { at: reveal, tone: 'bad' });
  tl.to(tag, { color: '#E5373A', duration: 0.35 }, reveal);
  S.cue(reveal, 'deny');

  // D4：念“一倒”前摆好跟拍机位；标本碰倒第一块、整排倒下，镜头跟着倒下的地方走
  const fall = T('D4@一倒');
  S.vanish(tag, { at: fall - 0.7, dur: 0.3, y: 0 });
  row.look({ ...SHOT.chase, cx: row.cx(0) }, { at: fall - 0.7, dur: 0.7, ease: 'power2.inOut' });
  // 最后一块倒平卡在“全白做了”刚念完：hitAt 把整串调快一点（自然速度的 0.6–1.9 倍之间）
  const dc = Specimens.dominoChain(S, { row }, { at: fall, hitAt: T('D4@做了') + 0.6, follow: true });

  // 计数跟着往下掉：每块开始倒，有效的步数少一步；全倒完停在红色的 0
  dc.starts.forEach((t, i) => tl.set(num, { innerHTML: String(CONFIG.steps - 1 - i) }, t));
  tl.to(count, { color: '#E5373A', duration: 0.35 }, dc.hitAt);

  // 收尾：最后一块倒平后升高拉远，看整排躺倒（后面几块还在落定，拉远途中接着落定）
  row.look(SHOT.end, { at: dc.hitAt + 0.35, dur: 1.8, ease: 'power2.inOut' });
});

CM.init({ beats: 'beats.json' });
