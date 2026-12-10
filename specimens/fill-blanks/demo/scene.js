/*
 * 标本示范：空位点名，再原地填满（fill-blanks）
 * 载体用的是一份会议通知（Props.doc）。换成方案、申请单、提示词的输出都一样：只要空位是同一份东西上的几个值。
 *   D1 通知出现，主题已有、其余三项空着；念到哪一项哪个空位亮橙；“空的”时盖上“缺信息”
 *   D2 “补上”时三个空位原地改写成真值，章撤掉，“可以发出”徽章弹出
 */

const CONFIG = {
  doc: { title: '会议通知', topic: '首页改版评审' },
  // 空着的几项：word 是 D1 里点到它的词，value 是 D2 补上的真值
  slots: [
    { key: '时间', word: '时间', value: '周四 14:00', icon: null },
    { key: '地点', word: '地点', value: '3 楼大会议室', icon: null },
    { key: '主持人', word: '主持人', value: '行政部', icon: null },
  ],
  stamp: '缺信息',
  badge: '可以发出',
};

const L = { doc: { x: 560, y: 170, w: 800 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const doc = Props.doc(S.camera, {
    ...L.doc, title: CONFIG.doc.title, rowH: 76, lines: 2,
    fields: [{ key: '主题', value: CONFIG.doc.topic }, ...CONFIG.slots.map((s) => ({ key: s.key, value: '待定', blank: true }))],
  });

  Specimens.util.push(S, doc, { scale: 1.2, at: 0, dur: 0 });
  S.appear(doc, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });

  // 标本本体：D1 点名，D2 填满
  const f = Specimens.fillBlanks(S, { slots: CONFIG.slots.map((s) => doc.get('value:' + s.key)), owner: doc }, {
    pointAt: CONFIG.slots.map((s) => T('D1@' + s.word)),
    values: CONFIG.slots.map((s) => s.value),
    fillAt: T('D2@补上'),
    stamp: { text: CONFIG.stamp, at: T('D1@空的') },
    badge: { text: CONFIG.badge, at: T('D2@发出去') },
  });

  S.hold(f.end + 0.3, S.dur - (f.end + 0.3), '结论停留：三项填满、徽章弹出，留给观众看清');
});

CM.init({ beats: 'beats.json' });
