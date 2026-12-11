// 标本单元测试场景：各标本的报错写法（捕获报错文字）和时间保护（记下返回值，测试脚本再定位检查）
window.__errs = {};
window.__r = {};
window.__t = {};
const tryErr = (name, fn) => { try { fn(); window.__errs[name] = null; } catch (e) { window.__errs[name] = e.message; } };

CM.scene('main', { from: 'A', to: 'B', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const doc = Props.doc(cam, { x: 100, y: 120, w: 700, title: '单据', fields: [
    { key: '甲', value: '值 {{bad:8}} 尾' }, { key: '乙', value: '待定', blank: true }, { key: '丙', value: '待定', blank: true },
  ] });
  const doc2 = Props.doc(cam, { x: 1100, y: 120, w: 600, title: '清单', fields: [{ id: 'x', value: '值' }, { id: 'y', value: '待定' }] });
  const win = Props.win(cam, { x: 100, y: 560, w: 760, h: 380, messages: [{ from: 'ai', text: '已同步 {{k2:3}} 条' }] });
  window.__t = { doc, doc2, win };

  // ---------- 报错写法 ----------
  tryErr('zdNoTarget', () => Specimens.zoomDetail(S, {}, { at: 1, arriveAt: 2 }));
  tryErr('zdNoTime', () => Specimens.zoomDetail(S, { target: doc.get('bad') }, { at: 1 }));
  tryErr('fbLen', () => Specimens.fillBlanks(S, { slots: [doc.get('value:乙')] }, { values: ['a', 'b'], fillAt: 1 }));
  tryErr('fbOwner', () => Specimens.fillBlanks(S, { slots: [doc.get('value:乙')] }, { values: ['a'], fillAt: 1, stamp: { text: '章', at: 1 } }));
  tryErr('ciCloseNoFrom', () => Specimens.collectIntoFile(S, { sources: [doc.get('bad')], file: doc2, slots: [doc2.get('value:x')] }, { markAt: 1, openAt: 2, closeAt: 4 }));
  tryErr('saSame', () => Specimens.strikeAttempt(S, { typed: win.get('typed-text'), line: win.get('typed-text') }, { text: '字', at: 1 }));
  tryErr('plLen', () => Specimens.pairLinks(S, { left: doc, right: doc2, leftRows: [doc.get('field:甲')], rightRows: [doc2.get('field:x'), doc2.get('field:y')] }, { at: 1 }));
  tryErr('hrNoHtml', () => Specimens.hoverReveal(S, { trigger: doc.get('bad') }, { at: 1 }));
  tryErr('vvNoText', () => Specimens.verdictVeil(S, { keep: [doc.get('field:甲')], owner: doc }, { at: 1, stampAt: 2 }));

  tryErr('plToneLen', () => Specimens.pairLinks(S, { left: doc, right: doc2, leftRows: [doc.get('field:甲')], rightRows: [doc2.get('field:x')] }, { at: 1, tone: ['bad', 'good'] }));

  // ---------- 收起与按行语气 ----------
  // zoomDetail 的 until：圈、底色、字色都收回
  const zd2 = Specimens.zoomDetail(S, { target: win.get('k2'), frame: win }, { at: 6, arriveAt: 6.6, scale: 1.1, until: 8 });
  window.__r.zd2HasCircle = zd2.circle instanceof Element;
  window.__t.zd2Circle = zd2.circle;
  // pairLinks 的 tone 按行给
  const pl = Specimens.pairLinks(S, { left: doc, right: doc2, leftRows: [doc.get('field:乙'), doc.get('field:丙')], rightRows: [doc2.get('field:x'), doc2.get('field:y')] }, { at: 9, tone: ['bad', 'good'], markRows: false });
  window.__t.plLinks = pl.links;

  // ---------- 时间保护 ----------
  // 圈要 0.55 秒画完：markAt 给得比圈早，刷底色要推到圈画完
  window.__r.zd = Specimens.zoomDetail(S, { target: doc.get('bad'), frame: doc.get('field:甲') }, { at: 0.5, arriveAt: 0.7, circleAt: 1.0, markAt: 1.1, scale: 1.2 });
  // 章至少停 1.2 秒：徽章来得很早也不提前撤章
  window.__r.fb = Specimens.fillBlanks(S, { slots: [doc.get('value:乙'), doc.get('value:丙')], owner: doc }, {
    pointAt: [2.0, 2.2], values: ['一', '二'], fillAt: 2.3, stamp: { text: '缺信息', at: 2.4 }, badge: { text: '好了', at: 2.5 },
  });
  window.__r.fbStampAt = 2.4;
  // 打字没打完就给了 strikeAt：划线要等打完
  window.__r.sa = Specimens.strikeAttempt(S, { typed: win.get('typed-text'), line: win.get('typed') }, { text: '一二三四五六七八九十一二', at: 3.0, strikeAt: 3.2, cps: 12, away: null });
  window.__r.saTypeEnd = 3.0 + 12 / 12;
});

CM.init({ beats: 'beats.json' });
