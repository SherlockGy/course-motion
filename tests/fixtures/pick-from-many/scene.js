// pick-from-many 单元测试：报错写法 + 关键时刻的状态（场景 a 标本管镜头，场景 b 自己管镜头）
window.__errs = {};
window.__r = {};
window.__t = {};
const tryErr = (name, fn) => { try { fn(); window.__errs[name] = null; } catch (e) { window.__errs[name] = e.message; } };

// 建一块一大片区域和几张卡片
function makeField(cam, x, y, w, h) {
  const f = document.createElement('div');
  f.className = 'u-field';
  Object.assign(f.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  cam.appendChild(f);
  return f;
}
function makeCards(cam, n, x0, y) {
  return Array.from({ length: n }, (_, i) => {
    const c = document.createElement('div');
    c.className = 'u-card';
    c.setAttribute('data-cm-ui', '');
    c.innerHTML = `<b>卡${i + 1}</b>`;
    Object.assign(c.style, { left: x0 + i * 176 + 'px', top: y + 'px' });
    cam.appendChild(c);
    return c;
  });
}

CM.scene('a', { from: 'A', to: 'B', pre: 0.5, post: 0.5 }, (tl, S) => {
  const cam = S.camera;
  const field = makeField(cam, 700, 120, 1100, 740);
  const cards = makeCards(cam, 4, -900, 360);
  const spare = makeField(cam, 3000, 3000, 900, 600);

  // ---------- 报错写法（spare 是另一块区域，报错时不该往里放东西） ----------
  const P = (o) => Specimens.pickFromMany(S, { field: spare, cards }, { count: 120, at: 1, pickAt: 5, ...o });
  tryErr('noField', () => Specimens.pickFromMany(S, { cards }, { at: 1, pickAt: 5 }));
  tryErr('noCards', () => Specimens.pickFromMany(S, { field: spare }, { at: 1, pickAt: 5 }));
  tryErr('noPickAt', () => Specimens.pickFromMany(S, { field: spare, cards }, { at: 1 }));
  tryErr('countRange', () => P({ count: 900 }));
  tryErr('tooMany', () => P({ count: 10 }));
  tryErr('badItem', () => P({ item: 'box' }));
  tryErr('pickEarly', () => P({ pickAt: 2 }));
  tryErr('markWindow', () => P({ markAt: 1.2 }));
  tryErr('pickLen', () => P({ pick: [1, 2] }));
  tryErr('pickDup', () => P({ pick: [1, 2, 2, 3] }));
  tryErr('pickRange', () => P({ pick: [1, 2, 3, 500] }));
  tryErr('badTone', () => P({ releaseTone: 'blue' }));
  window.__spareKids = spare.children.length;

  // ---------- 正常调用：不在片头（at=1），120 封信，标本管镜头 ----------
  const r = Specimens.pickFromMany(S, { field, cards }, {
    count: 120, unit: '封', item: 'mail', at: 1,
    markAt: 3.6, pickAt: 5, releaseAt: 7, contrastAt: 10,
  });
  window.__t.a = { field, cards, r, cam };
  window.__r.a = { end: r.end, landed: r.landed, released: r.released, contrasted: r.contrasted };
});

CM.scene('b', { from: 'C', to: 'D', pre: 0.3, post: 0.5 }, (tl, S) => {
  const cam = S.camera;
  const field = makeField(cam, 200, 120, 1000, 700);
  const cards = makeCards(cam, 3, 1300, 360);
  const r = Specimens.pickFromMany(S, { field, cards }, {
    count: 60, item: 'person', at: 0.5, pick: [0, 10, 59], camera: null,
    pickAt: 3.2, releaseAt: 4.6, releaseTone: 'bad',
  });
  window.__t.b = { field, cards, r, cam };
  window.__r.b = { end: r.end, landed: r.landed, released: r.released, contrasted: r.contrasted };
});

CM.init({ beats: 'beats.json' });
