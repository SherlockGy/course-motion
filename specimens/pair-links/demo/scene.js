/*
 * 标本示范：两边逐行连上（pair-links）
 * 两件东西都是 Props.doc，行高相同、顶边对齐，所以对应行同高，画直线。
 * 换成提示词的背景行 ↔ 输出的字段、需求 ↔ 测试用例都一样。
 *   D1 念到“客户”时左边要求出现，念到“方案”时右边条款出现
 *   D2 念到“一条对一条”时三对行依次连上，连上的两行同时刷绿；念到“扣题”时右边弹出“逐条对上”
 */

const CONFIG = {
  left: { title: '客户要求', rows: ['预算不超过 20 万', '6 月底前上线', '手机上也能用'] },
  right: { title: '方案条款', rows: ['报价 18.6 万元', '5 月 30 日交付', '响应式页面'] },
  badge: '逐条对上',
};

// 两份并排，中间留 260 给连线
const L = { left: { x: 230, y: 250, w: 600 }, right: { x: 1090, y: 250, w: 600 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const U = Specimens.util;
  const mk = (c, pos, icon) => Props.doc(S.camera, { ...pos, title: c.title, iconName: icon, rowH: 76, fields: c.rows.map((v, i) => ({ id: 'r' + i, value: v })) });
  const left = mk(CONFIG.left, L.left, 'user');
  const right = mk(CONFIG.right, L.right, 'file-text');
  const rows = (d, n) => Array.from({ length: n }, (_, i) => d.get('field:r' + i));

  const lr = U.rect(S, left);
  const rr = U.rect(S, right);
  U.push(S, { x: (lr.x + rr.x + rr.w) / 2, y: (lr.y + lr.y + lr.h) / 2 }, { scale: 1.12, at: 0, dur: 0 });
  S.appear(left, { at: T('D1@客户') - 0.1, dur: 0.6, y: 30, sfx: 'paper' });
  S.appear(right, { at: T('D1@方案') - 0.1, dur: 0.6, y: 30, sfx: 'paper' });

  // 标本本体
  // 三对之间隔 0.35 秒：一条对一条，观众数得清
  const p = Specimens.pairLinks(S, { left, right, leftRows: rows(left, 3), rightRows: rows(right, 3) }, { at: T('D2@一条对一条'), stagger: 0.35 });

  const bAt = Math.max(T('D2@扣题'), p.end + 0.1);
  S.badge(right, CONFIG.badge, { at: bAt, place: 'tr' });
  S.hold(bAt + 0.6, S.dur - (bAt + 0.6), '结论停留：三对都连上，留给观众看清');

  // 同屏字数超过 40（机检提醒 text_dense），有意为之，写理由放行：右边条款出现到片尾
  S.allow('text_dense', { at: T('D1@方案') - 0.1, until: S.dur }, '逐条对照：两边各三条要同时在画面上，才能一条对一条；两边的字是先后出现的，不用一次读完');
});

CM.init({ beats: 'beats.json' });
