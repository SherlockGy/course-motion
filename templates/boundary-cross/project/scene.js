/*
 * 模板：边界 · 越界与守住（boundary-cross）
 *
 * 信息形状：边界（拦住 / 打通）+ 流动传递 + 改造前后
 * 演法：同一个“画面世界”里连续演完 5 句：
 *   L01 近景：表格被选中复制，数据变成一个“数据包”，被带进外部网站的输入框
 *   L02 拉远：按下发送，数据包飞出公司边界，越界点亮红，落进对方服务器
 *   L03 推近：删掉对话；拉远：试图撤回，撞在边界上被弹回 → “收不回”
 *   L04 外部世界退场；边界内升起“内部模型”，同一个窗口原地换成公司 AI 助手，并接到内部模型上
 *   L05 同样的数据经助手交给内部模型，全程不出边界，边界由虚线合拢为实线 → “数据不出边界”
 *
 * 内容要点（J 2026-12-10 指正）：决定数据去向的是“模型部署在哪”，不是“用的是哪个应用”。
 * 企业智能体也可能调用外部模型，所以结局必须落在“内部部署的模型”上，不能只说“用内部助手”。
 *
 * 改编方式：先改 CONFIG 里的文案和数据；台词改在 beats.json；
 * 时间点都用 S.t('L02@发送') 这类“台词 + 关键词”引用，改了台词时长动画会自动跟着走。
 */

const CONFIG = {
  zone: { label: '公司网络', icon: 'building' },
  sheet: {
    title: '客户名单', file: 'xlsx', cols: ['姓名', '电话', '城市'],
    rows: [['张 *', '138 **** 2201', '上海'], ['李 *', '139 **** 5872', '杭州'], ['王 *', '186 **** 0938', '苏州'], ['赵 *', '137 **** 6610', '南京']],
  },
  packet: { label: '客户名单', icon: 'file-spreadsheet' },
  pasted: '张 * 138****2201，李 * 139****5872 …（共 326 条）',
  external: { url: 'chat.example-ai.com', brand: '外部 AI 网站', logo: 'sparkles', color: '#8B5CF6', server: '外部服务器' },
  internal: { url: 'ai.intranet.corp', brand: '公司 AI 助手', logo: 'shield-check', model: '内部模型', reply: '已按城市整理 326 位客户，可直接导出。' },
  notes: { leave: '已离开公司网络', deleted: '对话已删除', cannot: '收不回', keep: '数据不出边界' },
};

// 全景坐标（1920×1080）下的布局
const L = {
  zone: { x: 70, y: 96, w: 1300, h: 812 },
  sheet: { x: 150, y: 318, w: 500 },
  chat: { x: 730, y: 214, w: 590, h: 610 },
  server: { x: 1545, y: 372, w: 260 },
  model: { x: 270, y: 676, w: 260 },
};
const EDGE_X = L.zone.x + L.zone.w; // 公司边界的右边线

CM.scene('boundary', { from: 'L01', to: 'L05', pre: 0.6, post: 1.4 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  // ---------- 搭建画面世界 ----------
  const zone = Props.zone(cam, { ...L.zone, label: CONFIG.zone.label, iconName: CONFIG.zone.icon });
  const sheet = Props.sheet(cam, { ...L.sheet, ...CONFIG.sheet });
  const chat = Props.chat(cam, { ...L.chat, url: CONFIG.external.url, brand: CONFIG.external.brand, logo: CONFIG.external.logo, logoColor: CONFIG.external.color });
  const server = Props.server(cam, { ...L.server, label: CONFIG.external.server, labelIcon: 'globe' });
  const packet = Props.packet(cam, { x: 0, y: 0, label: CONFIG.packet.label, iconName: CONFIG.packet.icon });
  const cursor = Props.cursor(cam, { x: 0, y: 0 });

  const input = chat.querySelector('.p-input-text');
  const sendBtn = chat.querySelector('.p-send');
  const trash = chat.querySelector('.p-app-tool');
  const chatBody = chat.querySelector('.p-chat');
  const rows = Array.from(sheet.querySelectorAll('.p-sheet-row:not(.is-head)'));

  // 用户消息气泡（发送后出现）
  const bubble = document.createElement('div');
  bubble.className = 'p-bubble';
  bubble.textContent = CONFIG.pasted;
  chatBody.appendChild(bubble);
  gsap.set(bubble, { opacity: 0, scale: 0.6 });

  // 数据包：先放在表格中部，等复制时出现
  const sr = CM.rectOf(sheet, cam);
  gsap.set(packet, { left: sr.x + sr.w / 2 - 120, top: sr.y + sr.h / 2 - 20, opacity: 0 });
  packet._p = null; // 让 kit 按新位置重新记录起点

  // 光标从画面右下角外进入
  gsap.set(cursor, { left: 1500, top: 980 });
  cursor._p = null;

  // ---------- L01 近景：选中、复制、带进外部网站 ----------
  const a = T('L01');
  // 开场构图：表格居左，右侧露出外部网站的名字，交代“从哪到哪”
  S.focus(sheet, { scale: 1.7, at: 0, dur: 0, dx: -150, dy: -40 });
  S.focus(sheet, { scale: 1.76, at: 0, dur: a + 1.4, ease: 'sine.inOut', dx: -150, dy: -40 }); // 开场微推，画面不死
  S.cursorTo(cursor, rows[0], { at: 0.25, dur: 0.75, anchor: [0.12, 0.5] });
  S.cue(a + 0.15, 'tap', 0.8);
  S.cursorTo(cursor, rows[rows.length - 1], { at: a + 0.2, dur: 0.7, anchor: [0.86, 0.5] });
  tl.to(rows.map((r) => r.querySelector('.sel')), { scaleX: 1, duration: 0.32, stagger: 0.12, ease: 'power2.out' }, a + 0.2);

  // 复制：数据包从选区上浮出现
  const copyAt = a + 1.15;
  tl.fromTo(packet, { opacity: 0, scale: 0.85, y: 20 }, { opacity: 1, scale: 1, y: -30, duration: 0.45, ease: 'back.out(2)' }, copyAt);
  S.cue(copyAt, 'pop');
  packet._p = null;
  gsap.set(packet, { y: 0 });
  // 镜头摇到外部网站输入框，光标带着数据包过去
  S.focus(chat.querySelector('.p-input'), { scale: 2.0, at: copyAt + 0.45, dur: 1.3, dy: -40 });
  S.fly(packet, chat.querySelector('.p-input'), { at: copyAt + 0.5, dur: 1.25, arc: -140, anchor: [0.45, 0.5], sfx: 'whoosh' });
  S.cursorTo(cursor, chat.querySelector('.p-input'), { at: copyAt + 0.55, dur: 1.25, anchor: [0.62, 0.62] });
  tl.to(rows.map((r) => r.querySelector('.sel')), { scaleX: 0, duration: 0.3 }, copyAt + 0.6);
  // 输入框近景里表格只剩左上角一块：数据包离开后表格退场，拉回全景时再回来
  tl.to(sheet, { opacity: 0, duration: 0.4, ease: 'power1.in' }, copyAt + 0.8);
  // 粘贴：数据包被输入框“吸收”，输入框出现内容
  const pasteAt = copyAt + 1.75;
  tl.to(packet, { scale: 0.5, opacity: 0, duration: 0.25, ease: 'power2.in' }, pasteAt);
  tl.set(input, { textContent: CONFIG.pasted }, pasteAt + 0.12);
  S.cue(pasteAt + 0.1, 'snap');

  // ---------- L02 拉远：发送，数据越过边界 ----------
  const sendAt = Math.max(T('L02@发送'), T('L02') + 0.6);
  S.cursorTo(cursor, sendBtn, { at: T('L02') - 0.2, dur: 0.55, anchor: [0.4, 0.45] });
  S.click(cursor, { at: sendAt });
  tl.set(input, { textContent: '' }, sendAt + 0.1);
  tl.to(bubble, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(1.8)' }, sendAt + 0.1);
  S.wide({ at: sendAt + 0.25, dur: 1.35 });
  tl.to(sheet, { opacity: 1, duration: 0.45, ease: 'power1.out' }, sendAt + 0.45);
  tl.to(cursor, { opacity: 0, duration: 0.3 }, sendAt + 0.6);

  // 数据包从气泡中浮起，越过边界（越界时刻对准“离开”），落进对方服务器
  const crossAt = T('L02@离开');
  const flyDur = 1.5;
  const flyStart = crossAt - flyDur * 0.42;
  tl.set(packet, { scale: 1, x: 0, y: 0 }, sendAt + 0.2);
  packet._p = null;
  const br = CM.rectOf(chat, cam);
  gsap.set(packet, { left: br.x + br.w - 300, top: br.y + 210 });
  tl.fromTo(packet, { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(2)' }, sendAt + 0.35);
  tl.to(packet, { y: -150, duration: flyStart - sendAt - 0.35, ease: 'power2.out' }, sendAt + 0.35);
  packet._p = { x: br.x + br.w - 300, y: br.y + 210, dx: 0, dy: -150 };
  const unit = server.querySelector('.p-server-unit');
  S.fly(packet, unit, { at: flyStart, dur: flyDur, arc: -120, ease: 'power1.inOut', anchor: [0.5, 0.5], scale: 1, sfx: 'whoosh', landSfx: 'thud' });

  // 越界点：边界线局部变红 + 波纹 + 标注
  const crossY = 300;
  const breach = document.createElement('div');
  breach.className = 'tpl-breach';
  Object.assign(breach.style, { left: EDGE_X - 4 + 'px', top: crossY - 90 + 'px' });
  cam.appendChild(breach);
  tl.fromTo(breach, { opacity: 0, scaleY: 0.2 }, { opacity: 1, scaleY: 1, duration: 0.25, ease: 'power2.out' }, crossAt - 0.05);
  S.pulse({ x: EDGE_X, y: crossY }, { at: crossAt, color: 'var(--bad)', size: 150, times: 2 });
  S.cue(crossAt, 'deny', 0.7);
  const leave = Props.note(cam, { x: EDGE_X + 44, y: 190, text: CONFIG.notes.leave, tone: 'bad', size: 42 });
  S.noteIn(leave, { at: crossAt + 0.1 });
  tl.set(unit.querySelector('.led'), { background: '#FF8A1F', boxShadow: '0 0 10px #FF8A1F' }, flyStart + flyDur);

  // ---------- L03：删掉对话 → 试图撤回 → 撞上边界 ----------
  const c = T('L03');
  tl.to(leave, { opacity: 0, duration: 0.4 }, c + 0.6);
  tl.to(breach, { opacity: 0, duration: 0.5 }, c);
  S.focus(chat, { scale: 1.7, at: c, dur: 0.9, dx: 80, dy: 20 });
  // 窗口近景里表格只会露出半边：先让它退场，拉回全景时再回来（让位的元素要么完整在画内，要么完全出画）
  tl.to(sheet, { opacity: 0, duration: 0.35, ease: 'power1.in' }, c);
  tl.set(cursor, { opacity: 1 }, c + 0.15);
  S.cursorTo(cursor, trash, { at: c + 0.1, dur: 0.6 });
  const delAt = Math.max(T('L03@删掉'), c + 0.8);
  S.click(cursor, { at: delAt });
  tl.to(bubble, { opacity: 0, scale: 0.4, duration: 0.35, ease: 'power2.in' }, delAt + 0.12);
  S.cue(delAt + 0.12, 'paper');
  const deleted = document.createElement('div');
  deleted.className = 'p-chat-state';
  deleted.setAttribute('data-cm-read', '');
  deleted.textContent = CONFIG.notes.deleted;
  chatBody.appendChild(deleted);
  tl.fromTo(deleted, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4 }, delAt + 0.35);
  tl.to(cursor, { opacity: 0, duration: 0.3 }, delAt + 0.6);

  S.wide({ at: delAt + 0.75, dur: 1.0 });
  tl.to(sheet, { opacity: 1, duration: 0.45, ease: 'power1.out' }, delAt + 0.9);
  // 撤回尝试：一个“撤回”箭头冲向服务器，在边界上被弹回
  const probe = document.createElement('div');
  probe.className = 'tpl-probe';
  probe.innerHTML = window.icon('undo-2') + '<span>撤回</span>';
  cam.appendChild(probe);
  gsap.set(probe, { left: br.x + br.w - 210, top: 420, opacity: 0 });
  probe._p = null;
  const probeAt = delAt + 1.35;
  tl.to(probe, { opacity: 1, duration: 0.2 }, probeAt);
  const hitAt = S.hitAndBounce(probe, { x: EDGE_X - 6, y: 452 }, { at: probeAt, dur: 0.5, back: 70 });
  S.pulse({ x: EDGE_X, y: 452 }, { at: hitAt, color: 'var(--bad)', size: 130 });
  tl.to(probe, { opacity: 0, x: '-=30', duration: 0.5, ease: 'power2.in' }, hitAt + 0.9); // 撤回失败，箭头退场
  S.cue(hitAt, 'bgm-dip');
  const wall = document.createElement('div');
  wall.className = 'tpl-breach is-wall';
  Object.assign(wall.style, { left: EDGE_X - 4 + 'px', top: 452 - 90 + 'px' });
  cam.appendChild(wall);
  tl.fromTo(wall, { opacity: 0, scaleY: 0.3 }, { opacity: 1, scaleY: 1, duration: 0.2 }, hitAt);
  const cannot = Props.note(cam, { x: EDGE_X + 44, y: 176, text: CONFIG.notes.cannot, tone: 'bad', iconName: 'ban', size: 60 });
  S.noteIn(cannot, { at: hitAt + 0.15 });
  // 对方服务器上的那份数据仍在：发一次警示光
  S.pulse(unit, { at: hitAt + 0.7, color: 'var(--warn)', size: 200 });

  // ---------- L04：外部世界退场；边界内出现内部模型，窗口换成公司助手并接上它 ----------
  const d = T('L04');
  tl.to([cannot, probe, wall, deleted], { opacity: 0, duration: 0.45 }, d - 0.1);
  // 外部世界退场：镜头推近公司网络后，服务器在画框右边只剩一角，只退暗会半进半出，所以完全淡出
  tl.to([server, packet], { opacity: 0, filter: 'grayscale(1)', duration: 0.9 }, d);
  S.focus({ x: L.zone.x + L.zone.w / 2, y: L.zone.y + L.zone.h / 2 + 10 }, { scale: 1.08, at: d + 0.1, dur: 1.4 });
  // “这类材料”：表格标题被点亮
  const thisAt = T('L04@这类材料');
  S.pulse(sheet.querySelector('.p-sheet-title'), { at: thisAt, size: 220, color: 'var(--accent)' });
  S.cue(thisAt, 'tap', 0.8);

  // 内部模型：在边界内（表格下方）升起，对准“内部部署的模型”
  const modelAt = T('L04@内部部署的模型') - 0.1;
  const model = Props.server(cam, { ...L.model, label: CONFIG.internal.model, labelIcon: 'server', units: 2, light: true });
  S.appear(model, { at: modelAt, dur: 0.6, y: 40, sfx: 'pop' });

  // 原地换装：地址栏、名称、标识一起被一道扫光换掉
  const swapAt = modelAt + 0.25;
  const head = chat.querySelector('.p-app-head');
  const sweep = document.createElement('div');
  sweep.className = 'tpl-sweep';
  head.appendChild(sweep);
  gsap.set(sweep, { xPercent: -110 });
  tl.to(sweep, { xPercent: 110, duration: 0.7, ease: 'power2.inOut' }, swapAt);
  tl.set(chat.querySelector('.p-app-name'), { textContent: CONFIG.internal.brand }, swapAt + 0.35);
  tl.set(chat.querySelector('.p-url-text'), { textContent: CONFIG.internal.url }, swapAt + 0.35);
  tl.set(chat.querySelector('.p-app-logo'), { background: 'var(--accent)', innerHTML: window.CM_ICONS[CONFIG.internal.logo] }, swapAt + 0.35);
  tl.set(trash, { opacity: 0 }, swapAt + 0.35);
  S.cue(swapAt + 0.2, 'shimmer');

  // 助手接到内部模型：一条线从窗口左下画到模型，线始终在边界内
  const mr = CM.rectOf(model.querySelector('.p-server-unit'), cam);
  const cr = CM.rectOf(chat, cam);
  const link = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  link.setAttribute('class', 'cm-svg');
  link.innerHTML = `<path class="tpl-link" d="M ${cr.x} ${cr.y + cr.h - 120} C ${cr.x - 120} ${cr.y + cr.h - 120}, ${mr.x + mr.w + 140} ${mr.cy}, ${mr.x + mr.w + 8} ${mr.cy}" />`;
  cam.insertBefore(link, model);
  S.draw(link.querySelector('path'), { at: swapAt + 0.5, dur: 0.8 });
  S.cue(swapAt + 0.55, 'connect');

  // ---------- L05：同样的数据经助手交给内部模型，全程不出边界 ----------
  const e = T('L05');
  const packet2 = Props.packet(cam, { x: sr.x + sr.w / 2 - 120, y: sr.y + sr.h / 2 - 20, label: CONFIG.packet.label, iconName: CONFIG.packet.icon });
  gsap.set(packet2, { opacity: 0 });
  tl.fromTo(packet2, { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.35, ease: 'back.out(2)' }, e - 0.25);
  S.fly(packet2, chat.querySelector('.p-input'), { at: e + 0.05, dur: 0.85, arc: -120, sfx: 'whoosh-short' });
  // 进入助手后沿连线交给内部模型
  const toModelAt = e + 1.05;
  S.fly(packet2, model.querySelector('.p-server-unit'), { at: toModelAt, dur: 0.9, arc: 60, sfx: 'whoosh-short', landSfx: 'snap' });
  const reply = document.createElement('div');
  reply.className = 'p-bubble is-bot';
  reply.textContent = CONFIG.internal.reply;
  chatBody.appendChild(reply);
  gsap.set(reply, { opacity: 0, scale: 0.6 });
  tl.to(reply, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(1.8)' }, toModelAt + 1.0);
  S.cue(toModelAt + 1.0, 'pop', 0.8);

  // 边界合拢：虚线 → 实线，颜色转为“安全”绿，对准“边界”一词
  const sealAt = T('L05@边界') - 0.3;
  tl.to(zone.line, { attr: { 'stroke-dasharray': '1 0', stroke: 'var(--good)' }, opacity: 1, strokeWidth: 6, duration: 0.6, ease: 'power2.inOut' }, sealAt);
  const safeFill = document.createElement('div');
  safeFill.className = 'p-zone-fill tpl-safe-fill';
  zone.fill.after(safeFill);
  tl.fromTo(safeFill, { opacity: 0 }, { opacity: 1, duration: 0.8 }, sealAt);
  tl.to(zone.label, { color: 'var(--good)', duration: 0.6 }, sealAt);
  S.cue(sealAt + 0.1, 'success');
  const keep = Props.note(cam, { x: 800, y: 124, text: CONFIG.notes.keep, tone: 'good', iconName: 'shield-check', size: 52 });
  S.noteIn(keep, { at: sealAt + 0.35 });
  S.hold(sealAt + 1.2, S.dur - sealAt - 1.2, '结论停留，给观众读完和消化的时间');
});

CM.init({ beats: 'beats.json' });
