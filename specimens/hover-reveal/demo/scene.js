/*
 * 标本示范：悬停露出真相（hover-reveal）
 * 载体用的是一份周报（Props.doc），来源写成链接。换成邮件里的链接、对话里的引用、文件名都一样。
 *   D1 周报出现，念到“退货率”时数字刷底色，念到“来源”时来源刷底色
 *   D2 光标移到来源上停住，弹出真实出处，“论坛转帖”刷红
 */

const CONFIG = {
  doc: {
    title: '华东区周报',
    fields: [
      { key: '指标', value: '退货率' },
      { key: '本周', value: '4.2%' },
      // 来源用 {{src:…}} 标出：光标停的就是它
      { key: '来源', value: '{{src:《季度经营分析》}}' },
    ],
  },
  // 悬停后看到的真实出处：不对的那一段用 {{bad:…}} 标出
  real: '实际出处：{{bad:论坛转帖 · 未经核实}}',
};

const L = { doc: { x: 560, y: 200, w: 800 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const doc = Props.doc(S.camera, { ...L.doc, ...CONFIG.doc, rowH: 76 });

  // D1：近看周报，指出数字和来源
  Specimens.util.push(S, { x: 960, y: 380 }, { scale: 1.25, at: 0, dur: 0 });
  S.appear(doc, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.mark(doc.get('value:本周'), { at: T('D1@退货率'), tone: 'accent', until: T('D2') });
  S.mark(doc.get('src'), { at: T('D1@来源'), tone: 'accent', until: T('D2') - 0.1 });

  // D2：标本本体
  const h = Specimens.hoverReveal(S, { trigger: doc.get('src'), frame: doc }, {
    html: CONFIG.real, bad: 'bad',
    at: T('D2@鼠标') - 0.1, revealAt: T('D2@看到'), badAt: T('D2@论坛'),
    // 揭示时推近：提示里是界面小字，全景下看不清
    zoom: 1.6,
  });

  S.hold(h.end + 0.3, S.dur - (h.end + 0.3), '结论停留：真实出处弹出、刷红，留给观众看清');
});

CM.init({ beats: 'beats.json' });
