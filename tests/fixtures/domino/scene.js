// 多米诺连锁的单元测试场景：报错写法 + 一样大、没有结果的一串（最后一块倒平）+ 一块比一块大、砸中结果的一串（按 hitAt）
window.__errs = {};
window.__r = {};
window.__t = {};
const tryErr = (name, fn) => { try { fn(); window.__errs[name] = null; } catch (e) { window.__errs[name] = e.message; } };

CM.scene('main', { from: 'A', to: 'A', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  // 一块立着的块：左、下沿、宽、高
  const tile = (x, bottom, w, h) => {
    const el = document.createElement('div');
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: bottom - h + 'px', width: w + 'px', height: h + 'px', background: '#1E7BFF', borderRadius: '8px' });
    cam.appendChild(el);
    return el;
  };
  const row = (x0, bottom, w, h, gap, n) => Array.from({ length: n }, (_, i) => tile(x0 + i * (w + gap), bottom, w, h));

  // ---------- 报错写法（各用一串单独的块，都在画面上方，不参与下面那串） ----------
  const ok3 = row(100, 300, 40, 120, 60, 3);
  tryErr('few', () => Specimens.dominoChain(S, { pieces: ok3.slice(0, 2) }, { at: 1 }));
  tryErr('noAt', () => Specimens.dominoChain(S, { pieces: ok3 }, {}));
  tryErr('hitStr', () => Specimens.dominoChain(S, { pieces: ok3 }, { at: 1, hitAt: 'A@砸中' }));
  tryErr('hitFast', () => Specimens.dominoChain(S, { pieces: ok3 }, { at: 1, hitAt: 1.2 }));
  tryErr('hitSlow', () => Specimens.dominoChain(S, { pieces: ok3 }, { at: 1, hitAt: 9 }));
  tryErr('notTarget', () => Specimens.dominoChain(S, { pieces: ok3, target: 'x' }, { at: 1 }));
  const flat = [tile(500, 300, 120, 100), tile(700, 300, 120, 100), tile(900, 300, 120, 100)];
  tryErr('flat', () => Specimens.dominoChain(S, { pieces: flat }, { at: 1 }));
  const uneven = [tile(1100, 300, 40, 120), tile(1200, 320, 40, 120), tile(1300, 300, 40, 120)];
  tryErr('baseline', () => Specimens.dominoChain(S, { pieces: uneven }, { at: 1 }));
  const touching = [tile(1400, 300, 40, 120), tile(1442, 300, 40, 120), tile(1540, 300, 40, 120)];
  tryErr('overlap', () => Specimens.dominoChain(S, { pieces: touching }, { at: 1 }));
  const far = [tile(100, 500, 40, 120), tile(250, 500, 40, 120), tile(400, 500, 40, 120)];
  tryErr('far', () => Specimens.dominoChain(S, { pieces: far }, { at: 1 }));
  const wall = tile(600, 500, 80, 160);
  const leftTarget = row(700, 500, 40, 120, 60, 3);
  tryErr('targetLeft', () => Specimens.dominoChain(S, { pieces: leftTarget, target: wall }, { at: 1 }));
  tryErr('followBad', () => Specimens.dominoChain(S, { pieces: ok3 }, { at: 1, follow: 5 }));

  // ---------- 3D 骨牌的报错写法（报错都在搭舞台、排动画之前） ----------
  tryErr('rowCount', () => Specimens.dominoChain.row3d(S, { count: 2 }));
  tryErr('rowFace', () => Specimens.dominoChain.row3d(S, { count: 5, face: '1' }));
  tryErr('rowGap', () => Specimens.dominoChain.row3d(S, { count: 5, size: { gap: 300 } }));
  tryErr('rowThin', () => Specimens.dominoChain.row3d(S, { count: 5, size: { h: 40, t: 40 } }));
  tryErr('rowNotRow', () => Specimens.dominoChain(S, { row: { pieces: ok3 } }, { at: 1 }));
  const r3 = Specimens.dominoChain.row3d(S, { count: 4, size: { h: 120, t: 18, d: 60, gap: 50 } });
  window.__t.r3 = r3;
  tryErr('rowBoth', () => Specimens.dominoChain(S, { row: r3, pieces: ok3 }, { at: 1 }));
  tryErr('rowTarget', () => Specimens.dominoChain(S, { row: r3, target: wall }, { at: 1 }));
  tryErr('rowFollowNum', () => Specimens.dominoChain(S, { row: r3 }, { at: 1, follow: 0.8 }));
  tryErr('lookKey', () => r3.look({ zoom: 2 }));
  tryErr('markTone', () => r3.mark(0, { at: 1, tone: 'blue' }));
  tryErr('markIndex', () => r3.mark(9, { at: 1 }));
  tryErr('placeRange', () => r3.place(2, 7, { at: 1, until: 2 }));
  tryErr('placeTime', () => r3.place(0, 2, { at: 2, until: 1 }));

  // ---------- 正常的一串：一样大，没有结果，最后一块倒平在地上 ----------
  const chain = row(300, 900, 50, 160, 90, 5);
  window.__t.chain = chain;
  window.__r.chain = Specimens.dominoChain(S, { pieces: chain }, { at: 1 });

  // ---------- 砸中结果的一串：一块比一块大，最后一块按 hitAt 砸中右边的结果，结果被震一下 ----------
  const grow = [tile(1000, 700, 40, 100), tile(1090, 700, 50, 130), tile(1205, 700, 60, 160), tile(1345, 700, 76, 200)];
  const wall2 = document.createElement('div');
  Object.assign(wall2.style, { position: 'absolute', left: '1511px', top: '480px', width: '140px', height: '220px', background: '#FFFFFF', borderRadius: '12px' });
  cam.appendChild(wall2);
  window.__t.grow = grow;
  window.__t.wall = wall2;
  window.__r.grow = Specimens.dominoChain(S, { pieces: grow, target: wall2 }, { at: 1, hitAt: 2.5 });
});

CM.init({ beats: 'beats.json' });
