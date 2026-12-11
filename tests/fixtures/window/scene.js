// 第 3 轮单元测试场景：对话窗口道具（部位、底部对齐、插入消息）、文档的新选项（分组、无键行、字号行高）、
// 搬运、展开、收回、扫读、量表（时间点、终态、报错）
CM.scene('main', { from: 'L01', to: 'L02', pre: 0.5, post: 1.0 }, (tl, S) => {
  const cam = S.camera;
  window.__t = {};
  window.__r = {};
  window.__errs = {};
  const tryIt = (k, fn) => { try { fn(); window.__errs[k] = null; } catch (e) { window.__errs[k] = e.message; } };

  // 1. 窗口 A：消息多到放不下（旧消息从顶上出去），1.0 秒插入一条新消息
  const msgs = [];
  for (let i = 0; i < 7; i++) msgs.push({ from: i % 2 ? 'ai' : 'user', text: `第 ${i} 条消息` });
  msgs.push({ id: 'files', from: 'ai', files: ['文件甲'], text: '{{k:关键}} 文字' });
  msgs.push({ id: 'late', from: 'user', text: '后来加的消息' });
  const winA = Props.win(cam, { x: 40, y: 40, w: 600, h: 520, title: '测试窗口', tag: 'T', pins: ['置顶A'], meter: '上下文', messages: msgs });
  window.__t.winA = winA;
  S.insert(winA.get('msg:late'), { at: 1.0 });
  tryIt('winNoPart', () => winA.get('不存在'));

  // 窗口 B：没有置顶、没有标签
  const winB = Props.win(cam, { x: 1250, y: 40, w: 600, h: 420, title: '窗口乙', meter: '上下文', messages: [{ id: 'imp', from: 'user', files: ['文件乙'], text: '导入' }] });
  window.__t.winB = winB;

  // 2. 文档：有键行、分组、无键行；字号、行高、键宽
  const docB = Props.doc(cam, { x: 700, y: 40, w: 420, tag: '标签', tagTone: 'warn', rowH: 60, valueSize: 26, keyW: 90, fields: [{ key: '甲', value: '一' }, { group: '分组' }, { id: 'c', value: '无键' }] });
  window.__t.docB = docB;
  const docC = Props.doc(cam, { x: 700, y: 520, w: 400, title: '收回用', tag: '无语气', fields: [{ key: '乙', value: '二' }] });
  window.__t.docC = docC;

  // 3. 量表：1.0 秒填到 0.75（warn）；窗口 B 填 1.4（应夹到 100%）
  S.appear([winA.get('meter'), winB.get('meter')], { at: 0.9, dur: 0.1, y: 0, scale: 1, stagger: 0 });
  window.__r.gauge = S.gauge(winA.get('meter'), 0.75, { at: 1.0, dur: 0.5, tone: 'warn' });
  S.gauge(winB.get('meter'), 1.4, { at: 1.0, dur: 0.5, tone: 'good' });
  tryIt('gaugeNone', () => S.gauge(docB, 0.5));

  // 4. 展开：文档 B 从窗口 A 的文件甲里长出来
  window.__r.open = S.open(docB, winA.get('file:文件甲'), { at: 2.0, dur: 0.5 });
  tryIt('openNone', () => S.open('#没有这个元素', docB));

  // 5. 搬运：窗口 A 的“关键”搬到文档 B 的无键行（目标不是界面）；文档 B 搬到窗口 B 的文件乙（目标在界面里）
  window.__r.carry1 = S.carry(winA.get('k'), docB.get('value:c'), { at: 2.6, dur: 0.6 });
  window.__r.carry2 = S.carry(docB, winB.get('file:文件乙'), { at: 5.0, dur: 0.5, icon: 'file-text', label: '文件乙' });
  tryIt('carryNone', () => S.carry('#没有这个元素', docB));

  // 6. 扫读文档 B；收回文档 C 到窗口 A 的文件甲
  window.__r.scan = S.scan(docB, { at: 4.0, dur: 0.6, band: 40 });
  tryIt('scanNone', () => S.scan('#没有这个元素'));
  window.__r.close = S.close(docC, winA.get('file:文件甲'), { at: 4.0, dur: 0.4 });
  tryIt('closeNone', () => S.close(docC, '#没有这个元素'));

  S.hold(1, S.dur - 1, '测试场景');
});
CM.init({ beats: 'beats.json' });
