// 标本单元测试场景（第二批：lockFrame、morphInto）：报错写法 + 关键时刻的状态
window.__errs = {};
window.__r = {};
window.__t = {};
const tryErr = (name, fn) => { try { fn(); window.__errs[name] = null; } catch (e) { window.__errs[name] = e.message; } };

CM.scene('main', { from: 'A', to: 'B', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const page = Props.doc(cam, { x: 660, y: 300, w: 600, title: '页面', fields: [{ id: 'a', value: '一' }] });
  const left = Props.server(cam, { x: 150, y: 300, label: '左边', units: 2, light: true });
  const right = Props.server(cam, { x: 1500, y: 300, label: '右边', units: 2, light: true });
  const close = Props.server(cam, { x: 1250, y: 300, label: '太近', units: 2, light: true });
  const card = Props.doc(cam, { x: 200, y: 700, w: 900, title: '横卡', fields: [{ id: 'b', value: '二' }] });
  const tall = document.createElement('div');
  Object.assign(tall.style, { position: 'absolute', left: '1400px', top: '600px', width: '300px', height: '400px', borderRadius: '40px', border: '10px solid #1F2937', background: '#fff', boxSizing: 'border-box' });
  cam.appendChild(tall);
  window.__t = { page, left, right, card, tall };

  // ---------- 报错写法 ----------
  tryErr('lfNoTarget', () => Specimens.lockFrame(S, {}, { lockAt: 1, label: '锁' }));
  tryErr('lfNoLock', () => Specimens.lockFrame(S, { target: page }, { label: '锁' }));
  tryErr('lfNoLabel', () => Specimens.lockFrame(S, { target: page }, { lockAt: 1 }));
  tryErr('lfLen', () => Specimens.lockFrame(S, { target: page, outside: [left, right] }, { lockAt: 1, label: '锁', tryAt: [2] }));
  tryErr('lfClose', () => Specimens.lockFrame(S, { target: page, outside: [close] }, { lockAt: 1, label: '锁', reveal: false }));
  tryErr('miNoTo', () => Specimens.morphInto(S, { from: card }, { at: 1 }));
  tryErr('miNoAt', () => Specimens.morphInto(S, { from: card, to: tall }, {}));
  tryErr('miSame', () => Specimens.morphInto(S, { from: card, to: card }, { at: 1 }));
  // 压缩：一个容器，三条摞在底部
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'absolute', left: '200px', top: '80px', width: '500px', height: '560px', background: '#F1F5F9', borderRadius: '16px' });
  const rowsP = [0, 1, 2].map((i) => {
    const r = document.createElement('div');
    r.textContent = '第' + (i + 1) + '条';
    Object.assign(r.style, { position: 'absolute', left: '16px', right: '16px', top: 560 - 16 - (3 - i) * 88 + 'px', height: '76px', background: '#fff', borderRadius: '12px', fontSize: '30px' });
    box.appendChild(r);
    return r;
  });
  cam.appendChild(box);
  window.__t.box = box;
  window.__t.rowsP = rowsP;
  tryErr('pcNoItems', () => Specimens.pressCompress(S, { box }, { at: 1, summary: '摘要' }));
  tryErr('pcNoAt', () => Specimens.pressCompress(S, { box, items: rowsP }, { summary: '摘要' }));
  tryErr('pcOldApi', () => Specimens.pressCompress(S, { box, items: rowsP, lose: [rowsP[2]] }, { at: 1, summary: '摘要' }));
  tryErr('pcNoSummary', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1 }));
  tryErr('pcLostMissing', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1, summary: '摘要：{{a:一段}}', lost: 'b' }));
  tryErr('pcOutside', () => Specimens.pressCompress(S, { box, items: [rowsP[0], card] }, { at: 1, summary: '摘要' }));
  tryErr('pcTooShort', () => Specimens.pressCompress(S, { box, items: [rowsP[2]] }, { at: 1, summary: '摘要' }));
  const topRow = document.createElement('div');
  Object.assign(topRow.style, { position: 'absolute', left: '16px', right: '16px', top: '30px', height: '60px', background: '#fff' });
  box.appendChild(topRow);
  tryErr('pcNoRoom', () => Specimens.pressCompress(S, { box, items: [topRow, ...rowsP] }, { at: 1, summary: '摘要' }));
  topRow.remove();
  // 时间写成台词引用字符串（忘了包 T()）、摘要太长、lift: false 但下面放不下标签：都要报错；
  // 报错后 box 里不留东西，各条也不被排上动画
  tryErr('pcLoseAtStr', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1, summary: '摘要：{{a:一段}}', lost: 'a', loseAt: 'D3@看不清' }));
  tryErr('pcFocusAtStr', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1, summary: '摘要：{{a:一段}}', lost: 'a', focusAt: 'D3@开头' }));
  tryErr('pcTooLong', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1, summary: '这一行摘要写得太长太长太长太长太长太长太长太长太长太长太长了' }));
  tryErr('pcLiftNoRoom', () => Specimens.pressCompress(S, { box, items: rowsP }, { at: 1, summary: '摘要：{{a:一段}}', lost: 'a', lift: false }));
  window.__r.pcLeftover = box.querySelectorAll('.cm-press-layer').length;
  close.remove();

  // ---------- 正常调用 ----------
  // 锁框：lockAt 2，左边 3.0 冲、右边 3.5 冲（撞框在 +0.32）
  const lf = Specimens.lockFrame(S, { target: page, outside: [left, right] }, { lockAt: 2, label: '只能这里', tryAt: [3.0, 3.5], reasons: ['不行'] });
  window.__t.lf = lf;
  window.__r.lfEnd = lf.end;
  // 变形：8 秒开始
  const mi = Specimens.morphInto(S, { from: card, to: tall }, { at: 8 });
  window.__t.mi = mi;
  window.__r.miEnd = mi.end;
  // 压缩：12 秒落下，三条（共 252px 高）压成 60px 高的摘要；loseAt 故意给早（12.5，没压完），要顺延到摘要出现、推近到位之后
  const pc = Specimens.pressCompress(S, { box, items: rowsP }, { at: 12, loseAt: 12.5, summary: '摘要：{{gone:这一段}}，还在', lost: 'gone' });
  window.__t.pc = pc;
  window.__r.pcPressed = pc.pressed;
  window.__r.pcEnd = pc.end;
  window.__r.pcZone = pc.zone;
  window.__r.pcCrushAt = pc.crushAt;
  // 压缩 lift: false：压板停在摘要条上面，“看不清了”放到摘要条下面（box 下方留了 100px）；自己管镜头
  const box2 = document.createElement('div');
  Object.assign(box2.style, { position: 'absolute', left: '1300px', top: '80px', width: '500px', height: '560px', background: '#F1F5F9', borderRadius: '16px' });
  const rows2 = [0, 1, 2].map((i) => {
    const r = document.createElement('div');
    r.textContent = '第' + (i + 1) + '条';
    Object.assign(r.style, { position: 'absolute', left: '16px', right: '16px', top: 560 - 100 - (3 - i) * 88 + 'px', height: '76px', background: '#fff', borderRadius: '12px', fontSize: '30px' });
    box2.appendChild(r);
    return r;
  });
  cam.appendChild(box2);
  const pc2 = Specimens.pressCompress(S, { box: box2, items: rows2 }, { at: 4.5, summary: '摘要：{{gone:这一段}}，还在', lost: 'gone', lift: false, focus: null });
  window.__t.pc2 = pc2;
  window.__r.pc2Pressed = pc2.pressed;
  window.__r.pc2CrushAt = pc2.crushAt;
  window.__r.pc2End = pc2.end;
  window.__t.cam = cam;
  // 表格：每行格数要和表头一样
  try { Props.sheet(cam, { x: 0, y: 0, cols: ['甲', '乙', '丙'], rows: [['1', '2']] }); } catch (e) { window.__errs.sheetRow = e.message; }
});

CM.init({ beats: 'beats.json' });
