/*
 * 场景脚本。坐标一律用“全景坐标”：镜头在 scale=1 时画面就是 1920×1080。
 * 时间一律用台词引用：S.t('L02')、S.t('L02.end')、S.t('L02@关键词')，改了台词时长动画自动跟着走。
 * 动效库：cm lib 查现成的标本（Specimens.*）和组合示例，做法见 course-motion 的 flows/make.md
 */

CM.scene('main', { from: 'L01', to: 'L02', pre: 0.6, post: 1.4 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  // 1. 搭建画面世界：放道具（Props.*）或自己写 DOM，全部挂在 cam 下
  // const sheet = Props.sheet(cam, { x: 200, y: 300, w: 480, title: '订单表', cols: [...], rows: [...] });

  // 2. 按台词写动作
  // S.focus(sheet, { scale: 1.6, at: 0, dur: 0 });
  // S.appear(sheet, { at: T('L01'), sfx: 'pop' });

  // 3. 结论停留：画面有意静止时声明理由
  // S.hold(T('L02.end'), 1.4, '结论停留：写停在哪个结果上，例如“错的那一位已圈出”');
});

CM.init({ beats: 'beats.json' });
