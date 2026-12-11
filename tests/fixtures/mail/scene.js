// 第 2 轮单元测试场景：邮件道具的可选项和部位、提示气泡的翻转/收边/报错、三种纱、手绘圈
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
  window.__t = {};
  window.__errs = {};
  const tryIt = (k, fn) => { try { fn(); window.__errs[k] = null; } catch (e) { window.__errs[k] = e.message; } };

  // 1. 邮件：不传收件人、链接、页脚，正文里用 {{}} 标出部位
  const mail = Props.mail(cam, {
    x: 60, y: 40, w: 760, subject: '测试主题', name: '测试发件人', addr: 'a@b{{bad:1}}.com', to: null,
    body: ['第一段 {{word:关键词}} 结尾'],
  });
  window.__t.mail = mail;
  tryIt('mailNoPart', () => mail.get('不存在的部位'));
  tryIt('mailNoLink', () => mail.get('link'));

  // 2. 提示气泡：靠底部的目标用 auto 要翻到上方；靠左边的目标气泡要往里收、尖角仍对准目标
  const low = box('low', 900, 860, 220, 80);
  window.__t.tipAuto = S.tip(low, '翻到上方', { at: 0.5, place: 'auto' });
  const edge = box('edge', 10, 700, 120, 60);
  window.__t.tipEdge = S.tip(edge, '靠左边的长长长长长长提示', { at: 0.5 });
  window.__t.tipIcon = S.tip(box('ic', 1300, 60), '带图标 {{part:部位}}', { at: 0.5, tone: 'good', iconName: 'shield-check', until: 2.0 });
  tryIt('tipBadPlace', () => S.tip(low, 'x', { place: 'left' }));
  // 目标贴着画框左边、又很窄：气泡收边后尖角对不到它，要报错
  const thin = box('thin', -2, 560, 6, 60, '');
  tryIt('tipCantReach', () => S.tip(thin, '尖角对不到目标的提示', {}));

  // 3. 三种纱：默认白纱、旧写法 dim（压暗）、不羽化
  const t1 = box('s1', 1250, 400, 180, 80);
  const t2 = box('s2', 1500, 400, 180, 80);
  window.__t.spotLight = S.spotlight(t1, { at: 0.5, dur: 0.2, until: 1.5 });
  window.__t.spotDim = S.spotlight([t1, t2], { at: 1.6, dur: 0.2, dim: 0.5, feather: 0, until: 2.4 });
  tryIt('spotNone', () => S.spotlight('#没有这个元素'));

  // 4. 手绘圈：很小的目标也要圈得住（最小半径），圈的外接框包住目标
  const dot = box('dot', 1600, 700, 10, 10, '');
  window.__t.circleSmall = S.circle(dot, { at: 0.5 });
  window.__t.circleWord = S.circle(mail.get('word'), { at: 0.6, pad: 6 });

  S.hold(1, S.dur - 1, '测试场景');
});
CM.init({ beats: 'beats.json' });
