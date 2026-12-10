/*
 * 标本示范：一大片里挑几个（pick-from-many）
 *
 * 载体：四百份问卷（小单据）铺在右边一块区域里；抽出来的六份放大成问卷卡片，横排在它左边的画外
 * 呈现：
 *   D1 开场贴近，问卷一波波落满，镜头拉到全景，大数字数到 400；念“先别急”时框出要抽的六份，其余变淡
 *   D2 念“抽”时六份飞出来、放大落成卡片，镜头跟过去，上方落一个“6”；念“逐份”时一份份扫一遍、打勾
 *   D3 念“剩下的”时镜头回到一大片，剩下的一波波变绿
 *   D4 念“只用”时两组同框：“6”点亮，一大片和“400”退暗，空位重新框出；最后慢慢推向那六份
 * 换内容：改 CONFIG。count 是一大片的个数，cards 是挑几个；台词里的词改了，下面 T('D1@…') 跟着改
 */

const CONFIG = {
  count: 400, unit: '份', item: 'doc',
  cards: [
    { no: '#0127', ticks: [1, 0, 1] },
    { no: '#0203', ticks: [0, 1, 1] },
    { no: '#0218', ticks: [1, 1, 0] },
    { no: '#0244', ticks: [1, 0, 0] },
    { no: '#0251', ticks: [0, 1, 0] },
    { no: '#0266', ticks: [1, 1, 1] },
  ],
};

// 一大片在右边（开场的画面里）；卡片横排在它左边的画外，镜头跟过去
const FIELD = { x: 700, y: 110, w: 1120, h: 760 };
const CARD = { w: 156, h: 200, gap: 28, x0: -1110, y: 330 };

CM.scene('main', { from: 'D1', to: 'D4', pre: 0.6, post: 1.4 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const field = document.createElement('div');
  field.className = 'demo-field';
  Object.assign(field.style, { left: FIELD.x + 'px', top: FIELD.y + 'px', width: FIELD.w + 'px', height: FIELD.h + 'px' });
  cam.appendChild(field);

  const cards = CONFIG.cards.map((c, i) => {
    const el = document.createElement('div');
    el.className = 'demo-q';
    el.setAttribute('data-cm-ui', '');
    el.innerHTML = `<div class="hd">问卷<span>${c.no}</span></div>`
      + c.ticks.map((on, k) => `<div class="row"><i class="${on ? 'on' : ''}"></i><b style="width:${[70, 54, 62][k]}%"></b></div>`).join('')
      + '<div class="sig"></div>';
    Object.assign(el.style, { left: CARD.x0 + i * (CARD.w + CARD.gap) + 'px', top: CARD.y + 'px' });
    cam.appendChild(el);
    return el;
  });

  // 标本：铺开 → 框出 → 抽出来放大 → 剩下的变绿 → 同框对比
  const r = Specimens.pickFromMany(S, { field, cards }, {
    count: CONFIG.count, unit: CONFIG.unit, item: CONFIG.item,
    at: 0,
    markAt: T('D1@先别急'),
    pickAt: T('D2@抽'),
    releaseAt: T('D3@剩下'),
    contrastAt: T('D4@只用'),
  });

  // D2：卡片落位后，一份份扫一遍、打勾（“逐份看看填得对不对”）
  const scanAt = Math.max(T('D2@逐份'), r.landed + 0.1);
  cards.forEach((c, i) => {
    const t = scanAt + i * 0.3;
    S.scan(c, { at: t, dur: 0.4, band: 36, tone: 'good' });
    S.badge(c, '', { at: t + 0.4, place: 'tr', sfx: i === 0 ? 'success' : null });
  });
});

CM.init({ beats: 'beats.json' });
