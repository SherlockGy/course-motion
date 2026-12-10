/*
 * 标本示范：摘出要点，装进一份文件（collect-into-file）
 * 来源是一份会议记录（Props.doc），文件是一份待办清单（Props.doc），文件从一张文件卡片里长出来。
 * 换成对话里的结论装进交接文件、邮件里的要求装进清单都一样。
 *   D1 近看会议记录，记录一行行写出来、镜头慢慢推近；念到“三句”时三句依次刷绿
 *   D2 拉开，记录下方出现“待办清单”文件卡片；“整理成”时清单从卡片里长出来，三句依次飞进去
 *   D3 光带扫过清单，弹出“已确认”
 */

const CONFIG = {
  notes: {
    title: '会议记录',
    // 要摘出来的几句用 {{a1:…}} 标出
    rows: [
      '首页改版，三个方案都过了一遍',
      '最后定了：{{a1:采用方案 B}}',
      '设计组 {{a2:周五前出设计稿}}',
      '{{a3:质量组负责测试}}，下周一开始',
    ],
  },
  todo: {
    title: '待办清单',
    groups: [
      { name: '结论', parts: ['a1'] },
      { name: '待办', parts: ['a2', 'a3'] },
    ],
  },
  confirm: '已确认',
};

// 记录在左、清单在右，中间留 250 的空当放文件卡片（卡片不能压到两边任何一份）
const L = {
  notes: { x: 160, y: 200, w: 700 },
  todo: { x: 1110, w: 560 },
  gap: 250,
};

CM.scene('main', { from: 'D1', to: 'D3', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const U = Specimens.util;
  const cam = S.camera;

  const notes = Props.doc(cam, {
    ...L.notes, title: CONFIG.notes.title, rowH: 70, valueSize: 30,
    fields: CONFIG.notes.rows.map((v, i) => ({ id: 'n' + i, value: v })),
  });
  // 清单里的每一行都从记录里标出的那一句取，保证“飞过去的”和“文件里的”一字不差
  const parts = CONFIG.todo.groups.flatMap((g) => g.parts);
  const tFields = [];
  for (const g of CONFIG.todo.groups) {
    tFields.push({ group: g.name });
    for (const p of g.parts) tFields.push({ id: p, value: notes.get(p).textContent });
  }
  const todo = Props.doc(cam, { x: L.todo.x, y: 0, w: L.todo.w, title: CONFIG.todo.title, iconName: 'clipboard-list', rowH: 60, valueSize: 28, fields: tFields });

  // 先量：清单和记录竖直居中对齐；文件卡片放在两者之间的空当正中
  const nr = U.rect(S, notes);
  todo.style.top = nr.cy - todo.offsetHeight / 2 + 'px';
  const chip = Props.packet(cam, { x: 0, y: 0, label: CONFIG.todo.title, iconName: 'clipboard-list' });
  chip.style.left = nr.x + nr.w + (L.gap - chip.offsetWidth) / 2 + 'px';
  chip.style.top = nr.cy - chip.offsetHeight / 2 + 'px';
  const tr = U.rect(S, todo);

  // D1：近看记录，记录一行行写出来，镜头慢慢推近；念到“三句”时三句刷绿（标本第 1 步）
  U.push(S, notes, { scale: 1.2, at: 0, dur: 0 });
  S.appear(notes, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.appear(CONFIG.notes.rows.map((_, i) => notes.get('field:n' + i)), { at: 0.6, dur: 0.45, y: 12, scale: 1, stagger: 0.3 });
  U.push(S, notes, { scale: 1.35, at: 0.6, dur: Math.max(1, T('D1@三句') - 0.6) });

  // D2：拉开看两边，文件卡片出现
  U.push(S, { x: (nr.x + tr.x + tr.w) / 2, y: (Math.min(nr.y, tr.y) + Math.max(nr.y + nr.h, tr.y + tr.h)) / 2 }, { scale: 1.15, at: T('D2') - 0.1, dur: 0.9 });
  S.appear(chip, { at: T('D2@摘出来'), dur: 0.4, y: 12, sfx: 'pop' });

  // 标本本体
  const c = Specimens.collectIntoFile(S, { sources: parts.map((p) => notes.get(p)), file: todo, slots: parts.map((p) => todo.get('value:' + p)), from: chip }, {
    markAt: T('D1@三句'), openAt: T('D2@整理成'), confirm: { text: CONFIG.confirm, at: T('D3@确认') },
  });

  S.hold(c.end + 0.3, S.dur - (c.end + 0.3), '结论停留：三句都进了清单、已确认，留给观众看清');

  // 同屏字数超过 40（机检提醒 text_dense），有意为之，写理由放行：从记录一行行写出到片尾
  S.allow('text_dense', { at: 0.6, until: S.dur }, '会议记录要比要落实的三句多，才看得出“只有三句”；清单里的三条就是记录里刷绿的三句，观众不用重读');
});

CM.init({ beats: 'beats.json' });
