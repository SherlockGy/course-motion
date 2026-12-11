/*
 * 标本示范：锁在框里，外面的够不到（lock-frame）
 *
 * 载体：一个 AI 助手的对话窗口（Props.win），置顶着它能读的唯一一个文件夹；框外是四份别的资料（Props.packet）
 * 呈现：
 *   D1 近看助手窗口；念“只能”时镜头已经拉远，一圈橙框收紧咬死，顶上亮出“只能读项目资料”
 *   D2 念到哪份资料，哪份就往里冲、撞在框上弹回、变灰，下方出现“读不到”
 * 换内容：改 CONFIG。word 是 D2 里点到它的词。outside 按左右各两份摆（位置在 L 里），只放得下 4 份；
 *         要增减，先改 L 的 rowY 和下面摆放 outside 的写法，不然多出来的会叠在一起
 * 框里框外要是同一类东西（这里都是 AI 可能读的资料），观众才看得出框在拦什么
 */

const CONFIG = {
  win: {
    title: 'AI 助手', iconName: 'bot',
    pins: [{ name: '项目资料', icon: 'folder' }],
    messages: [
      { from: 'user', text: '帮我整理本周的项目进展' },
      { from: 'ai', text: '好的，我先看看项目资料' },
    ],
  },
  label: '只能读项目资料',
  reason: '读不到',
  // 框外的资料：左边上下两份、右边上下两份
  outside: [
    { label: '财务报表', icon: 'file-spreadsheet', word: '财务' },
    { label: '人事档案', icon: 'users', word: '人事' },
    { label: '客户名单', icon: 'table-2', word: '客户' },
    { label: '薪资表', icon: 'file-lock', word: '薪资' },
  ],
};

// 全景坐标布局：助手窗口居中；框外的资料左右各两份，和框之间留出约 170 的冲刺距离，每份下方留 60 放红字
const L = { win: { x: 640, y: 250, w: 640, h: 420 }, leftX: 250, rightX: 1470, rowY: [270, 520] };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const win = Props.win(cam, { ...L.win, ...CONFIG.win });
  const outside = CONFIG.outside.map((o, i) => Props.packet(cam, {
    x: i < 2 ? L.leftX : L.rightX, y: L.rowY[i % 2], label: o.label, iconName: o.icon,
  }));

  // D1：先近看助手窗口
  Specimens.util.push(S, win, { scale: 1.35, at: 0, dur: 0 });
  S.appear(win, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });

  // 标本：拉远、锁框；框外的资料在锁上之后出现，D2 念到哪份撞哪份
  Specimens.lockFrame(S, { target: win, outside }, {
    at: T('D1@助手'), lockAt: T('D1@只能'), label: CONFIG.label,
    tryAt: CONFIG.outside.map((o) => T('D2@' + o.word)),
    reasons: CONFIG.outside.map(() => CONFIG.reason),
  });
});

CM.init({ beats: 'beats.json' });
