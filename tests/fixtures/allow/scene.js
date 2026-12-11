// 机检分层与 S.allow 单元测试：每种放行各有“放行了”和“照报”两个对照
window.__errs = {};
const tryErr = (name, fn) => { try { fn(); window.__errs[name] = null; } catch (e) { window.__errs[name] = e.message; } };

CM.scene('main', { from: 'L1', to: 'L4', pre: 0.5, post: 0.5 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;
  const text = (cls, txt, css) => {
    const d = document.createElement('div');
    d.className = cls;
    d.textContent = txt;
    Object.assign(d.style, css);
    cam.appendChild(d);
    return d;
  };

  // ---------- 字被压扁：A 放行，B 不放行，C 只放行了一部分时间 ----------
  const dA = text('u-t', '压扁甲', { left: '200px', top: '80px', transform: 'scaleY(0.6)' });
  const dB = text('u-t', '压扁乙', { left: '600px', top: '80px', transform: 'scaleY(0.6)' });
  const dC = text('u-t', '压扁丙', { left: '1000px', top: '80px', transform: 'scaleY(0.6)' });
  S.allow('text_distorted', { el: dA }, '测试：字被挤扁本身就是比喻');
  S.allow('text_distorted', { el: dC, beat: 'L1' }, '测试：只放行第一句的时间');

  // ---------- 同屏字太多：L2 放行，L3 不放行（拆成小段，免得报停留太短） ----------
  const dense = (beat, y) => Array.from({ length: 10 }, (_, i) => {
    const e = text('u-s', '六个字的一段', { left: 120 + (i % 5) * 330 + 'px', top: y + Math.floor(i / 5) * 60 + 'px', opacity: 0 });
    tl.set(e, { opacity: 1 }, T(beat) + 0.2);
    tl.set(e, { opacity: 0 }, T(beat + '.end') - 0.2);
    return e;
  });
  dense('L2', 260);
  dense('L3', 420);
  // L4 起字太多，一直留到片尾：检查循环结束时也要收尾报出
  Array.from({ length: 10 }, (_, i) => {
    const e = text('u-s', '六个字的一段', { left: 120 + (i % 5) * 330 + 'px', top: 760 + Math.floor(i / 5) * 60 + 'px', opacity: 0 });
    tl.set(e, { opacity: 1 }, T('L4') + 0.2);
  });
  S.allow('text_dense', { beat: 'L2' }, '测试：L2 满屏的字要表达多到看不完');

  // ---------- 手画的线急转：折线图放行，指向线不放行 ----------
  const svgNS = 'http://www.w3.org/2000/svg';
  const zig = (x, y) => {
    const svg = document.createElementNS(svgNS, 'svg');
    Object.assign(svg.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: '300px', height: '160px', overflow: 'visible' });
    const p = document.createElementNS(svgNS, 'polyline');
    p.setAttribute('points', '0,150 60,10 120,150 180,10 240,150');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', '#1E7BFF');
    p.setAttribute('stroke-width', '4');
    svg.appendChild(p);
    cam.appendChild(svg);
    return p;
  };
  const chart = zig(200, 600);
  zig(700, 600);
  S.allow('line_sharp_turn', { el: chart }, '测试：数据折线图，尖峰是数据本身');

  // ---------- 画框：被切掉的字（提醒）、声明出画的不报、压到字幕带的（错误） ----------
  text('u-t', '被切掉的大字', { left: '-120px', top: '420px' });
  const bleedBox = document.createElement('div');
  Object.assign(bleedBox.style, { position: 'absolute', left: '1780px', top: '600px' });
  bleedBox.appendChild(text('u-t', '冲出画面的字', {}));
  cam.appendChild(bleedBox);
  S.declare(bleedBox, 'bleed', '测试：巨大的字冲出画面');
  text('u-s', '压到字幕带', { left: '80px', top: '960px' });
  // 画框边上只露出一小截（大半截在画外）：要报；整段在画外：不报；被容器裁掉大半：不算出画
  text('u-t', '露一小截的字', { left: '-225px', top: '520px' });
  text('u-t', '整段在画外', { left: '-900px', top: '620px' });
  // 排版框比字形高：框的上沿进画几像素，字形还在画外，看不见，不该报
  text('u-t', '下沿外的字', { left: '700px', top: '1082px', fontSize: '48px', lineHeight: '1' });
  // 对照：字顶真的露进画框 20 多像素，要报
  text('u-t', '露出字顶的字', { left: '1200px', top: '1066px', fontSize: '48px', lineHeight: '1' });
  const clipBox = document.createElement('div');
  Object.assign(clipBox.style, { position: 'absolute', left: '300px', top: '700px', width: '60px', height: '60px', overflow: 'hidden' });
  clipBox.appendChild(text('u-t', '容器裁掉的字', { left: '0px', top: '0px' }));
  cam.appendChild(clipBox);

  // ---------- 经由旧声明放行：倾斜 ----------
  const tilt = text('u-t', '斜着的', { left: '1400px', top: '80px', transform: 'rotate(-8deg)' });
  S.allow('text_tilted', { el: tilt }, '测试：吊牌本来就是斜的');

  // ---------- 写错的放行 ----------
  tryErr('unknown', () => S.allow('nope', { beat: 'L1' }, '测试理由写够六个字'));
  tryErr('must', () => S.allow('text_too_small', { el: dA }, '测试理由写够六个字'));
  tryErr('short', () => S.allow('text_dense', { beat: 'L1' }, '有意'));
  tryErr('noEl', () => S.allow('text_distorted', { beat: 'L1' }, '测试理由写够六个字'));
  tryErr('timeEl', () => S.allow('text_dense', { el: dA }, '测试理由写够六个字'));
  tryErr('noWin', () => S.allow('sfx_dense', {}, '测试理由写够六个字'));
  tryErr('viaWin', () => S.allow('element_cut', { el: dA, beat: 'L1' }, '测试理由写够六个字'));
  tryErr('noUntil', () => S.allow('text_dense', { at: 1 }, '测试理由写够六个字'));
});

CM.init({ beats: 'beats.json' });
