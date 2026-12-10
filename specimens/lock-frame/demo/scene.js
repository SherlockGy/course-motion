/*
 * 标本示范：锁在框里，外面的够不到（lock-frame）
 *
 * 载体：一个页面（Props.doc 当作“会议室预订”页）+ 四个框外的系统（Props.server，浅色）
 * 呈现：
 *   D1 近看预订页；念“只能”时镜头已经拉远，一圈橙框收紧咬死，顶上亮出“只能在这一页”
 *   D2 念到哪个系统，哪个就往里冲、撞在框上弹回、变灰、打叉
 * 换内容：改 CONFIG。outside 的条数随意（2–6 个比较合适），word 是 D2 里点到它的词
 */

const CONFIG = {
  page: {
    title: '会议室预订', iconName: 'building',
    fields: [{ key: '日期', value: '周四下午' }, { key: '会议室', value: '3 楼 · 小会议室' }, { key: '人数', value: '6 人' }],
  },
  label: '只能在这一页',
  // 框外的系统：左右各两个
  outside: [
    { label: '财务系统', icon: 'database', word: '财务' },
    { label: '人事档案', icon: 'folder', word: '人事' },
    { label: '共享盘', icon: 'hard-drive', word: '共享盘' },
    { label: '管理后台', icon: 'settings', word: '管理后台' },
  ],
};

// 全景坐标布局：页面居中，框外的系统左右各两台，和框之间留出约 160 的冲刺距离；每台下方留 60 放红字
// 两排之间要拉开：上排的红字在它正下方，离下排的标签太近会被看成下排的
const L = { page: { x: 580, y: 250, w: 760, rowH: 92 }, leftX: 150, rightX: 1520, rowY: [180, 520] };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const page = Props.doc(cam, { ...L.page, ...CONFIG.page });
  const outside = CONFIG.outside.map((o, i) => Props.server(cam, {
    x: i < 2 ? L.leftX : L.rightX, y: L.rowY[i % 2], label: o.label, labelIcon: o.icon, units: 2, light: true,
  }));

  // D1：先近看预订页
  Specimens.util.push(S, page, { scale: 1.4, at: 0, dur: 0 });
  S.appear(page, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });

  // 标本：拉远、锁框；框外的系统在锁上之后出现，D2 念到哪个撞哪个
  Specimens.lockFrame(S, { target: page, outside }, {
    at: T('D1@登录'), lockAt: T('D1@只能'), label: CONFIG.label,
    tryAt: CONFIG.outside.map((o) => T('D2@' + o.word)),
  });

  // 同屏字数超过 40（机检提醒 text_dense），有意为之，写理由放行：D2 到片尾
  S.allow('text_dense', { at: T('D2'), until: S.dur }, 'D2 框外四个系统都要在场，才看得出只有中间这一页进得去；系统名和“进不去”都是几个字的短标签');
});

CM.init({ beats: 'beats.json' });
