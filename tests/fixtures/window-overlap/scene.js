// 第 3 轮机检测试：对话区顶上被裁掉的旧消息不算“被置顶文件压字”；真的压字照样报
CM.scene('main', { from: 'L01', to: 'L02', pre: 0.5, post: 1.0 }, (tl, S) => {
  const cam = S.camera;
  const msgs = [];
  for (let i = 0; i < 12; i++) msgs.push({ from: i % 2 ? 'ai' : 'user', text: `很早以前的第 ${i} 条消息` });
  Props.win(cam, { x: 120, y: 80, w: 760, h: 640, title: '裁切测试', tag: '阶段 1', pins: ['开工确认单'], messages: msgs });

  // 真的压字：小盒子盖在标签的字上
  const lbl = document.createElement('div');
  lbl.className = 'ovl-lbl';
  lbl.textContent = '被压住的标签文字';
  cam.appendChild(lbl);
  const up = document.createElement('div');
  up.className = 'ovl-up';
  up.textContent = '压字盒';
  cam.appendChild(up);
  S.hold(0, S.dur, '测试场景');
});
CM.init({ beats: 'beats.json' });
