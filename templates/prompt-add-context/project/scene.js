/*
 * 模板：提示词补上背景，输出原地改写（prompt-add-context）
 *
 * 载体：提示词框（Props.prompt）+ AI 交回来的文档（Props.doc）。观众在真实工作里就是在这两样东西上看到这件事的。
 * 呈现：
 *   L01 近景：在提示词框里打一句请求，发送；拉到全景，文档生成出来，全是模板空位，盖上“通用模板”印章
 *   L02 推近文档：念到哪一样，哪一个空位刷上橙色（缺的就是这四样）
 *   L03 推近提示词框：框先撑开空位，四行背景依次落进去
 *   L04 标出“同一个请求”，再发送；推近文档：空位逐个原地改写成真值，换下印章、弹出“可直接使用”
 *   L05 拉到全景：请求和标题退暗，四行背景和四个字段一一连线
 *
 * 改编方式：先改 CONFIG（背景行和文档字段按顺序一一对应，条数可以不是 4）；台词改在 beats.json，
 * 并把 CONFIG.context[i].word 改成台词里点到这一项的词。时间都用 S.t('L02@词') 引用，改台词时长动画自动跟着走。
 */

const CONFIG = {
  prompt: { label: '提示词', request: '帮我写个活动方案', placeholder: '输入你的问题…' },
  // 补进提示词的背景：key 是框里的小标签，text 是补进去的内容；word 是 L02 里点到这一项的词
  context: [
    { key: '我是', text: '市场部', icon: 'user', word: '你是谁' },
    { key: '写给', text: '全国经销商', icon: 'users', word: '写给谁看' },
    { key: '预算', text: '3 万元', icon: 'ticket', word: '预算多少' },
    { key: '避开', text: '竞品对比', icon: 'ban', word: '要避开什么' },
  ],
  // AI 交回的文档：blank 是没有背景时的模板空位，value 是补上背景后的真值（顺序和 context 一一对应）
  doc: {
    title: '活动方案',
    fields: [
      { key: '主办方', blank: 'XX 部门', value: '市场部', icon: 'user' },
      { key: '参会对象', blank: '目标人群', value: '全国经销商', icon: 'users' },
      { key: '预算', blank: 'XX 万元', value: '3 万元', icon: 'ticket' },
      { key: '注意事项', blank: '（待补充）', value: '不做竞品对比', icon: 'ban' },
    ],
    lines: 3,
  },
  stamp: '通用模板',
  badge: '可直接使用',
};

// 全景坐标（1920×1080）下的布局。提示词框的 y 由代码算出：让每行背景和对应的文档字段在同一高度。
// 两件道具之间留 380 的空当：推近其中一件时，另一件要完全出画（不能半进半出），全景时两边仍各留约 100 的边
const L = {
  doc: { x: 1060, y: 212, w: 760 },
  prompt: { x: 100, w: 580 },
  rowH: 76,
};
// 镜头倍数：开场近看提示词框、推近文档、推近提示词框（加满四行后的框高 × 倍数要放得进字幕带以上）
const ZOOM = { open: 1.6, doc: 1.4, prompt: 1.5 };

// 字幕带以上的画面中心：镜头推近时把目标放在这里，而不是整帧的中心（整帧中心会让画面偏下、压近字幕）
const MID_Y = 465;

CM.scene('prompt', { from: 'L01', to: 'L05', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  // ---------- 搭建画面世界 ----------
  const doc = Props.doc(cam, {
    ...L.doc, title: CONFIG.doc.title, lines: CONFIG.doc.lines, rowH: L.rowH,
    fields: CONFIG.doc.fields.map((f) => ({ key: f.key, value: f.blank, blank: true, icon: f.icon })),
  });
  const prompt = Props.prompt(cam, {
    ...L.prompt, y: 0, label: CONFIG.prompt.label, request: '', placeholder: CONFIG.prompt.placeholder, rowH: L.rowH,
    lines: CONFIG.context.map((c) => ({ key: c.key, text: c.text, icon: c.icon })),
  });

  const keys = CONFIG.doc.fields.map((f) => f.key);
  const fieldRows = keys.map((k) => doc.get('field:' + k));
  const lineRows = CONFIG.context.map((_, i) => prompt.get('line:' + i));

  // ---------- 先量（镜头还没动、所有行都在最终位置时量；收起状态到场景 0 秒才生效） ----------
  // 提示词框的高度：让第一行背景和第一个字段对齐
  const r0 = CM.rectOf(fieldRows[0], cam);
  const l0 = CM.rectOf(lineRows[0], cam);
  prompt.style.top = r0.cy - l0.cy + 'px';

  const pr = CM.rectOf(prompt, cam);
  const dr = CM.rectOf(doc, cam);
  const linesH = lineRows.reduce((a, e) => a + e.offsetHeight, 0);
  // 开场时框里还没有背景行，框只有“头 + 请求 + 发送键”那么高
  const promptShort = { x: pr.cx, y: pr.y + (pr.h - linesH) / 2 };
  const fieldsBox = CM.rectOf(doc.get('fields'), cam);

  // 镜头推到某点，并把它放在字幕带以上的中心
  const push = (p, scale, at, dur = 1.0) => S.focus({ x: p.x, y: p.y }, { scale, at, dur, dy: (MID_Y - 540) });

  // ---------- L01：只说一句，得到一份通用模板 ----------
  push(promptShort, ZOOM.open, 0, 0);
  S.appear(prompt, { at: 0.1, dur: 0.5 });

  const request = prompt.get('request');
  const typeEnd = T('L01@帮我') - 0.15 + S.type(request, CONFIG.prompt.request, { at: T('L01@帮我') - 0.15, cps: 10 });
  const send = prompt.get('send');
  const sendAt = Math.max(typeEnd + 0.15, T('L01@AI') - 0.35);
  S.squash(send, { at: sendAt, amount: 0.14, sfx: 'click' });
  S.pulse(send, { at: sendAt, size: 110 });

  // 拉到全景，文档生成：卡片出现，字段一行行出来，正文占位条从左往右铺开
  S.wide({ at: T('L01@AI') - 0.2, dur: 1.0 });
  const docAt = T('L01@AI') + 0.05;
  S.appear(doc, { at: docAt, dur: 0.55, sfx: 'paper' });
  S.appear(fieldRows, { at: docAt + 0.25, dur: 0.45, y: 14, scale: 1, stagger: 0.1 });
  const bars = Array.from(doc.get('lines').children);
  S.enter(bars, { scaleX: 0, transformOrigin: '0 50%' }, { scaleX: 1, duration: 0.5, ease: 'power2.out', stagger: 0.08 }, docAt + 0.55);

  const stamp = S.stamp(doc, CONFIG.stamp, { at: T('L01@通用模板') - 0.1, tone: 'warn', prefer: [0.78, 0.32] });

  // ---------- L02：它不知道的四样，就是文档里的四个空位 ----------
  push({ x: fieldsBox.cx, y: fieldsBox.cy }, ZOOM.doc, T('L02') - 0.2, 1.0);
  // 念到哪一样，哪个空位刷上橙色，虚线框也变橙
  const warn = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim();
  CONFIG.context.forEach((c, i) => {
    const blank = doc.get('blank:' + keys[i]);
    const at = T(`L02@${c.word}`) - 0.05;
    S.mark(blank, { at, tone: 'warn', sfx: 'tick' });
    tl.to(blank, { borderColor: warn, duration: 0.3, ease: 'power1.out' }, at);
  });

  // ---------- L03：把四样背景补进提示词：先撑开空位，再一行行落进去 ----------
  push({ x: pr.cx, y: pr.cy }, ZOOM.prompt, T('L03') - 0.35, 0.9);
  S.insert(lineRows, { at: T('L03@四样'), stagger: 0.26 });

  // ---------- L04：同一个请求，输出原地改写 ----------
  S.mark(request, { at: T('L04'), tone: 'accent', until: T('L05') });
  const send2 = T('L04@输出') - 0.45;
  S.squash(send, { at: send2, amount: 0.14, sfx: 'click' });
  S.pulse(send, { at: send2, size: 110 });
  push({ x: dr.cx, y: dr.cy }, ZOOM.doc, send2 + 0.1, 0.8);

  S.vanish(stamp, { at: send2 + 0.35, dur: 0.35 });
  const rwAt = T('L04@马上');
  let rwEnd = rwAt;
  CONFIG.doc.fields.forEach((f, i) => {
    rwEnd = S.rewrite(doc.get('value:' + f.key), f.value, { at: rwAt + i * 0.22 });
  });
  const badge = S.badge(doc, CONFIG.badge, { at: Math.max(rwEnd - 0.1, T('L04@直接')), place: 'tr' });

  // ---------- L05：背景越具体，回答越贴近 ----------
  S.wide({ at: T('L05') - 0.15, dur: 1.0 });
  // 请求和标题退暗：这一句只看“背景 ↔ 字段”的对应
  tl.to([request, doc.get('title')], { opacity: 0.25, duration: 0.5, ease: 'power1.inOut' }, T('L05'));

  // 背景行 ↔ 字段的对应线：从提示词框右边（和第 i 行同高）连到文档左边（和第 i 个字段同高），两端圆点
  const linkAt = T('L05@越具体') - 0.1;
  lineRows.forEach((row, i) => {
    S.connect({ el: prompt, side: 'right', align: row }, { el: doc, side: 'left', align: fieldRows[i] }, {
      at: linkAt + i * 0.15, dur: 0.45, ends: ['dot', 'dot'], tone: 'good', gap: 16,
    });
  });
  S.cue(linkAt, 'connect');

  S.squash(badge, { at: T('L05@真正'), amount: 0.1 });
  S.hold(T('L05@真正') + 0.5, S.dur - (T('L05@真正') + 0.5), '结论停留：对应关系画完，留给观众看清');
});

CM.init({ beats: 'beats.json' });
