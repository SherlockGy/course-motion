/*
 * 标本示范：只留关键几处，下判定（verdict-veil）
 * 载体用的是一张报销单（Props.doc）。换成邮件、合同、对话都一样：前面先逐处指出，最后用这个标本收束。
 *   D1 念到“抬头”“金额”时两处依次刷红（这一步是示范自己做的，不属于标本）
 *   D2 念到“两处”时白纱只留这两行；念到“退回”时盖上“会被退回”
 */

const CONFIG = {
  doc: {
    title: '报销单',
    fields: [
      { key: '抬头', value: '{{p1:星云科技}}' },
      { key: '日期', value: '3 月 12 日' },
      { key: '金额', value: '{{p2:1,280}} 元' },
      { key: '事由', value: '客户拜访' },
    ],
  },
  verdict: '会被退回',
};

const L = { doc: { x: 560, y: 180, w: 800 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const doc = Props.doc(S.camera, { ...L.doc, ...CONFIG.doc, rowH: 76 });

  Specimens.util.push(S, doc, { scale: 1.2, at: 0, dur: 0 });
  S.appear(doc, { at: 0.15, dur: 0.5, y: 40, sfx: 'paper' });

  // 前面逐处指出
  S.mark(doc.get('p1'), { at: T('D1@抬头'), tone: 'bad', sfx: 'deny' });
  S.mark(doc.get('p2'), { at: T('D1@金额'), tone: 'bad' });

  // 标本本体：收束
  const v = Specimens.verdictVeil(S, { keep: [doc.get('field:抬头'), doc.get('field:金额')], owner: doc }, {
    at: T('D2@两处'), stampAt: T('D2@退回'), text: CONFIG.verdict,
  });
  S.hold(v.end + 0.3, S.dur - (v.end + 0.3), '结论停留：两处问题和判定章同时在画面里，留给观众看清');
});

CM.init({ beats: 'beats.json' });
