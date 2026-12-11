// B9 单元场景：每组用例放在不同时间段，测试脚本按 issue 的时间和文字核对
//   p1 界面小字被 S.mark 指着（1.0 秒）            → 该报 pointed_too_small
//   p2 文档行：值够大、键名是界面小字，连线指着整行（2.0 秒）→ 不该报（行里已有给人读的值）
//   p3 界面小字没被指着                              → 不该报
//   p4 界面小字被 S.circle 指着，但镜头推近到 2 倍    → 不该报（推近后够大）
//   p5 界面里用 S.read 永久声明必读的小字              → 该报 text_too_small
//   p6 界面小字 1.0 秒被刷底色，窗口过后（6 秒以后）不再报
CM.scene('main', { from: 'A', to: 'B', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const box = (x, y, txt, id) => {
    const el = document.createElement('div');
    el.setAttribute('data-cm-ui', '');
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', fontSize: '20px', background: '#fff', padding: '8px 12px' });
    el.innerHTML = `<span id="${id}">${txt}</span>`;
    cam.appendChild(el);
    return el.firstChild;
  };
  const p1 = box(120, 120, '甲乙丙丁小字一', 'p1');
  const p3 = box(120, 220, '甲乙丙丁小字三', 'p3');
  const p5 = box(120, 320, '甲乙丙丁小字五', 'p5');
  S.read(p5);
  const doc = Props.doc(cam, { x: 1100, y: 120, w: 600, title: '单据', fields: [{ key: '键名', value: '大字的值' }] });
  const doc2 = Props.doc(cam, { x: 1100, y: 420, w: 600, title: '单据二', fields: [{ key: '键名', value: '另一个值' }] });
  S.appear([p1.parentElement, p3.parentElement, p5.parentElement, doc, doc2], { at: 0, dur: 0.3 });

  S.mark(p1, { at: 1.0, tone: 'warn' });
  S.connect({ el: doc, side: 'bottom' }, { el: doc2, side: 'top' }, { at: 2.0, dur: 0.4 });
  S.connect({ el: doc, side: 'right', align: doc.get('field:键名') }, { x: 1850, y: 600 }, { at: 2.0, dur: 0.4, route: 'curve' });

  // p4：推近到 2 倍后再圈（20px × 2 = 40px）
  const p4 = box(700, 700, '甲乙丙丁小字四', 'p4');
  S.appear(p4.parentElement, { at: 0, dur: 0.3 });
  S.focus(p4, { scale: 2, at: 3.0, dur: 0.6 });
  S.circle(p4, { at: 3.8, dur: 0.4 });
  S.wide({ at: 5.6, dur: 0.4 });
});

CM.init({ beats: 'beats.json' });
