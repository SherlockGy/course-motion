/*
 * 第 2 步单元测试：每个场景只测一类，期望结果写在注释里
 */
const mk = (S, html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); const el = d.firstChild; S.camera.appendChild(el); return el; };

// 场景 1（0–3 秒）构图：内容全挤在上方。期望报 composition_offset（重心偏上）
CM.scene('comp', { start: 0, end: 3 }, (tl, S) => {
  mk(S, '<div class="card" style="left:160px;top:40px;width:1600px;height:260px"></div>');
  mk(S, '<div class="u" style="left:240px;top:140px">内容全挤在画面上方</div>');
});

// 场景 2（3–6 秒）压盖与倾斜
CM.scene('overlap', { start: 3, end: 6 }, (tl, S) => {
  // 2a. 印章（带字的小盒子）压在标签上。期望报 label_overlap
  mk(S, '<div class="chip blue" id="tagA" style="left:200px;top:200px">AI 整理</div>');
  mk(S, '<div class="chip green" id="stampA" style="left:300px;top:150px">已确认</div>');
  // 2b. 徽章压在大卡片的角上、不压字。期望不报
  mk(S, '<div class="card" style="left:800px;top:120px;width:700px;height:320px"></div>');
  mk(S, '<div class="u" style="left:860px;top:180px">交接文件</div>');
  mk(S, '<div class="badge" style="left:1470px;top:95px"></div>');
  // 2c. 声明过有意压盖的印章压在作废标签上。期望不报
  mk(S, '<div class="chip blue" id="tagC" style="left:200px;top:520px">旧版方案</div>');
  const stampC = mk(S, '<div class="chip red" id="stampC" style="left:330px;top:480px">作废</div>');
  S.declare(stampC, 'over', '印章盖在作废的单据上');
  // 2d. 没有理由的倾斜文字。期望报 text_tilted
  mk(S, '<div class="u" id="tilted" style="left:860px;top:600px;transform:rotate(-8deg)">歪着的标题</div>');
  // 2e. 声明过有意倾斜的吊牌。期望不报
  const hang = mk(S, '<div class="chip blue" id="hang" style="left:1300px;top:620px;transform:rotate(10deg)">新品</div>');
  S.declare(hang, 'tilt', '吊牌挂在绳上本来是斜的');
});

// 场景 3（6–9 秒）骑线
CM.scene('edge', { start: 6, end: 9 }, (tl, S) => {
  // 3a. 卡片底边从文字上沿穿过（结论字骑在窗口底边上）。期望报 text_on_edge
  mk(S, '<div class="card" style="left:160px;top:120px;width:720px;height:420px"></div>');
  mk(S, '<div class="u" id="rider" style="left:240px;top:528px">上下文始终清爽</div>');
  // 3b. 标签压在虚线框边上，标签自带底色盖住边线（图例式写法）。期望不报
  mk(S, '<div class="zone" style="left:1000px;top:160px;width:760px;height:420px"></div>');
  mk(S, '<div class="chip blue" style="left:1060px;top:138px">公司网络</div>');
  // 3c. 荧光笔式的高亮条衬在字的下半截。期望不报
  mk(S, '<div class="mark" style="left:1000px;top:722px;width:330px;height:26px"></div>');
  mk(S, '<div class="u" style="left:1010px;top:700px">重点在这里</div>');
});

// 场景 4（9–12 秒）元素被画框切掉
CM.scene('cut', { start: 9, end: 12 }, (tl, S) => {
  // 4a. 卡片一半在画外。期望报 element_cut
  mk(S, '<div class="card" id="halfCard" style="left:-200px;top:200px;width:400px;height:240px"></div>');
  // 4b. 淡到 0.28、一半在画外的卡片。期望报 element_cut，并注明透明度
  mk(S, '<div class="card" id="faintCard" style="left:1720px;top:200px;width:400px;height:240px;opacity:0.28"></div>');
  // 4c. 声明过有意出血的长文档。期望不报
  const doc = mk(S, '<div class="card" id="longDoc" style="left:700px;top:560px;width:520px;height:600px"></div>');
  S.declare(doc, 'bleed', '文档很长，故意伸出画框');
  // 4d. 完整在画内的卡片。期望不报
  mk(S, '<div class="card" style="left:700px;top:160px;width:520px;height:300px"></div>');
});

// 场景 5（12–16 秒）运行时新接口
CM.scene('rt', { start: 12, end: 16 }, (tl, S) => {
  // 5a. 逐帧计算：0.5–2.5 秒进度从 0 到 100%，进度条同步变长。期望 1.5 秒时显示 50%、条宽 300
  const pct = mk(S, '<div class="u" id="pct" style="left:160px;top:120px"></div>');
  const bar = mk(S, '<div id="bar" style="position:absolute;left:160px;top:200px;height:20px;background:#4A8CF7;border-radius:10px"></div>');
  S.drive((t, p) => { pct.textContent = Math.round(p * 100) + '%'; bar.style.width = (p * 600).toFixed(1) + 'px'; }, { from: 0.5, to: 2.5 });

  // 5b. 可复现随机数：同一个种子在任何浏览器里排出同样的点
  const r = CM.random('unit2');
  for (let i = 0; i < 6; i++) mk(S, `<div class="dot" style="position:absolute;left:${r.range(900, 1700).toFixed(2)}px;top:${r.range(120, 360).toFixed(2)}px;width:24px;height:24px;border-radius:50%;background:#F79009"></div>`);

  // 5c. 弹簧：0.5 秒起用回弹弹簧右移 400。期望中途超过 400 再回到 400
  mk(S, '<div class="chip blue" id="sp" style="left:160px;top:420px">弹簧</div>');
  S.spring('#sp', { x: 400 }, { at: 0.5, spring: 'bouncy' });

  // 5d. 飞行落地压扁回弹：0.5 秒起飞 1 秒，落地中心在 (1300, 700)。期望落地瞬间被压扁，停稳后缩放回 1、中心正好在目标点
  const fl = mk(S, '<div class="chip green" id="flyer" style="left:160px;top:640px">飞过去</div>');
  S.fly(fl, { x: 1300, y: 700 }, { at: 0.5, dur: 1, sfx: null });

  // 5e. 飞行中缩小到 0.5 再落地：期望停稳后缩放是 0.5，不会跳回 1
  const fl2 = mk(S, '<div class="chip blue" id="flyer2" style="left:160px;top:820px">缩小落地</div>');
  S.fly(fl2, { x: 1600, y: 860 }, { at: 0.5, dur: 1, scale: 0.5, sfx: null });
});

CM.init({ beats: 'beats.json' });
