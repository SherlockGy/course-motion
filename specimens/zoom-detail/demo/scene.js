/*
 * 标本示范：推近圈出一个细节（zoom-detail）
 * 载体用的是一张单据（Props.doc）。换成邮件、对话、表格都一样：只要那一小段用 {{名字:文字}} 标出来。
 *   D1 单据出现，光带扫过字段（“对一遍”）
 *   D2 “看起来都对”时镜头开始凑近账号那一行，念到“账号”时到位；“一位”时圈出，“不一样”时刷红
 */

const CONFIG = {
  doc: {
    title: '付款确认单',
    fields: [
      { key: '收款方', value: '星云科技有限公司' },
      { key: '开户行', value: '城东支行' },
      // 错的那一位用 {{bad:…}} 标出：标本圈的就是它
      { key: '账号', value: '6222 0210 {{bad:8}}817 3301' },
      { key: '金额', value: '48,000 元' },
    ],
  },
};

// 全景坐标（1920×1080）下的布局
const L = { doc: { x: 560, y: 190, w: 800 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const doc = Props.doc(S.camera, { ...L.doc, ...CONFIG.doc, rowH: 76 });

  // D1：近看整张单子，过一遍
  Specimens.util.push(S, doc, { scale: 1.15, at: 0, dur: 0 });
  S.appear(doc, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.scan(doc.get('fields'), { at: T('D1@对一遍'), dur: 0.9 });

  // D2：标本本体
  const z = Specimens.zoomDetail(S, { target: doc.get('bad'), frame: doc.get('field:账号') }, {
    at: T('D2'), arriveAt: T('D2@账号'), circleAt: T('D2@一位'), markAt: T('D2@不一样'),
    // 单据整张留在画内：标题行在上面，再推近就会被画框切掉
    scale: 1.6,
  });

  S.hold(z.end + 0.3, S.dur - (z.end + 0.3), '结论停留：错的那一位数字圈出、刷红，留给观众看清');
});

CM.init({ beats: 'beats.json' });
