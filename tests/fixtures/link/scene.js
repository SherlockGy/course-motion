// 连线单元测试场景：各种走线、端点、箭头，以及应当报错的写法
CM.scene('main', { from: 'L01', to: 'L02', pre: 0.5, post: 1.0 }, (tl, S) => {
  const cam = S.camera;
  const box = (id, x, y, w = 220, h = 110, text = id) => {
    const d = document.createElement('div');
    d.className = 'box';
    d.id = id;
    Object.assign(d.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    d.textContent = text;
    cam.appendChild(d);
    return d;
  };
  // 1. 直线 + 两端圆点 + align：左框的第 2 行 ↔ 右框的第 2 行
  const L = box('L', 80, 60, 300, 200, '');
  const R = box('R', 700, 70, 300, 200, '');
  const lr = [0, 1].map((i) => { const r = document.createElement('div'); r.className = 'row'; r.style.top = 40 + i * 70 + 'px'; L.appendChild(r); return r; });
  const rr = [0, 1].map((i) => { const r = document.createElement('div'); r.className = 'row'; r.style.top = 32 + i * 70 + 'px'; R.appendChild(r); return r; });
  window.__links = {};
  window.__links.straight = S.connect({ el: L, side: 'right', align: lr[1] }, { el: R, side: 'left', align: rr[1] }, { at: 0.5, ends: ['dot', 'dot'], tone: 'good' });

  // 2. 直角折线 + 箭头：左上 → 右下（自动选边：左右分开）
  const C = box('C', 80, 380);
  const D = box('D', 620, 560);
  window.__links.elbow = S.connect(C, D, { at: 0.8, route: 'elbow' });

  // 3. 曲线 + 箭头：上 → 下（自动选边：上下分开）
  const E = box('E', 1150, 60);
  const F = box('F', 1500, 330);
  window.__links.curve = S.connect(E, F, { at: 1.0, route: 'curve' });

  // 4. 一左右一上下：G 右边 → H 上边，拐一次
  const G = box('G', 1100, 520);
  const H = box('H', 1560, 700);
  window.__links.mixed = S.connect({ el: G, side: 'right' }, { el: H, side: 'top' }, { at: 1.2, route: 'elbow', ends: ['dot', 'arrow'] });

  // 5. 两头箭头、经过中间点的直线
  const I = box('I', 80, 760);
  const J = box('J', 700, 900);
  window.__links.via = S.connect({ el: I, side: 'right' }, { el: J, side: 'top' }, { at: 1.4, via: [{ x: 520, y: 815 }, { x: 810, y: 850 }], ends: ['arrow', 'arrow'] });

  // 6. 引擎修复：SVG 圆点用缩放 + 中心原点入场，结束后不能残留位移
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'cm-svg');
  svg.innerHTML = '<circle id="pt" cx="1000" cy="980" r="10" fill="red"/>';
  cam.appendChild(svg);
  S.enter('#pt', { opacity: 0, scale: 0, transformOrigin: '50% 50%' }, { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(2)' }, 1.5);

  // 7. 应当报错的写法
  window.__errs = {};
  const tryIt = (k, fn) => { try { fn(); window.__errs[k] = null; } catch (e) { window.__errs[k] = e.message; } };
  tryIt('hairpinSides', () => S.connect({ el: C, side: 'left' }, { el: D, side: 'left' }, { route: 'elbow' }));
  tryIt('acuteVia', () => S.connect({ el: I, side: 'right' }, { el: J, side: 'left' }, { via: [{ x: 600, y: 700 }] }));
  tryIt('overlap', () => S.connect(L, L));
  tryIt('alignOutside', () => S.connect({ el: L, side: 'right', align: 900 }, R));
  tryIt('curveBack', () => S.connect({ el: E, side: 'left' }, { el: F, side: 'top' }, { route: 'curve' }));
  tryIt('badRoute', () => S.connect(C, D, { route: 'zigzag' }));
  S.hold(2, S.dur - 2, '测试场景');
});
CM.init({ beats: 'beats.json' });
