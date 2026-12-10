/*
 * 标本示范：换个形态（morph-into）
 *
 * 载体：浏览器里的待办网页（Props.browser）→ 手机里的同一个待办应用（Props.phone）
 * 呈现：
 *   D1 近看网页，三条待办依次写出
 *   D2 念“装进手机”时，网页只剩外壳，横着的窗口收成竖着的手机，手机里的三条待办依次浮上来
 * 换内容：改 CONFIG；to 可以换成任何先摆好在最终位置的东西（看板、归档卡、小程序页面……）
 * 应用名、网址、事项都是虚构的；网址用 example.com 保留域名
 */

const CONFIG = {
  app: '待办',
  url: 'todo.example.com/today',
  date: '12 月 11 日 · 周四',
  items: [
    { title: '周四交周报', tag: '工作', tone: 'blue', due: '周四 18:00' },
    { title: '订 3 楼会议室', tag: '会议', tone: 'violet', due: '今天 15:00' },
    { title: '回复客户邮件', tag: '客户', tone: 'orange', due: '今天' },
  ],
};

// 全景坐标：浏览器窗口横放在中间；手机竖着放在同一个中心
const L = { web: { x: 400, y: 220, w: 1120, h: 600 }, phone: { w: 400, h: 820 } };

const ic = (n) => window.icon(n);

// 网页版：左侧导航、标题和进度、三条待办（界面辅助文字标 data-cm-ui，观众要读的只有事项）
function webApp() {
  const nav = [['sun', '今天', 3, true], ['calendar-days', '本周', 8], ['inbox', '收件箱', 12], ['circle-check', '已完成']];
  return `<div class="tw">
    <aside class="tw-side" data-cm-ui>
      <div class="tw-brand"><span class="tw-logo">${ic('list-checks')}</span>${CONFIG.app}</div>
      ${nav.map(([i, t, n, on]) => `<div class="tw-nav${on ? ' is-on' : ''}">${ic(i)}<span>${t}</span>${n ? `<b>${n}</b>` : ''}</div>`).join('')}
      <div class="tw-sep"></div>
      <div class="tw-label">标签</div>
      ${CONFIG.items.map((x) => `<div class="tw-nav"><i class="tw-dot is-${x.tone}"></i><span>${x.tag}</span></div>`).join('')}
    </aside>
    <main class="tw-main">
      <div class="tw-head">
        <div><h1>今天</h1><div class="tw-date" data-cm-ui>${CONFIG.date}</div></div>
        <div class="tw-new" data-cm-ui>${ic('plus')}新建</div>
      </div>
      <div class="tw-prog" data-cm-ui><span>已完成 0 / ${CONFIG.items.length}</span><i></i></div>
      ${CONFIG.items.map((x) => `<div class="tw-row">
        <span class="tw-check"></span><span class="tw-title">${x.title}</span>
        <span class="chip is-${x.tone}" data-cm-ui>${x.tag}</span>
        <span class="tw-due" data-cm-ui>${ic('calendar')}${x.due}</span>
      </div>`).join('')}
    </main>
  </div>`;
}

// 手机版：同一个应用的手机界面，事项一字不差
function phoneApp() {
  const tabs = [['list-checks', '今天', true], ['calendar', '日历'], null, ['bell', '提醒'], ['user', '我的']];
  return `<div class="ta">
    <div class="ta-top" data-cm-ui><span class="ta-brand">${ic('list-checks')}${CONFIG.app}</span><span class="ta-me">${ic('user')}</span></div>
    <h1>今天</h1>
    <div class="ta-date" data-cm-ui>${CONFIG.date} · ${CONFIG.items.length} 项</div>
    <div class="ta-seg" data-cm-ui><span class="is-on">今天</span><span>本周</span><span>已完成</span></div>
    ${CONFIG.items.map((x) => `<div class="ta-card">
      <span class="ta-check"></span>
      <div><div class="ta-title">${x.title}</div>
        <div class="ta-meta" data-cm-ui><span class="chip is-${x.tone}">${x.tag}</span>${x.due}</div></div>
    </div>`).join('')}
    <div class="ta-tabbar" data-cm-ui>
      ${tabs.map((t) => (t ? `<span class="ta-tab${t[2] ? ' is-on' : ''}">${ic(t[0])}${t[1]}</span>` : `<span class="ta-fab">${ic('plus')}</span>`)).join('')}
    </div>
  </div>`;
}

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;
  const U = Specimens.util;

  const web = Props.browser(cam, { ...L.web, url: CONFIG.url, tab: CONFIG.app + ' · 今天', tabIcon: 'list-checks' });
  web.get('body').innerHTML = webApp();

  // 手机摆在它最终的位置：和网页窗口同一个中心
  const wr = CM.rectOf(web, cam);
  const phone = Props.phone(cam, { x: wr.cx - L.phone.w / 2, y: wr.cy - L.phone.h / 2, w: L.phone.w, h: L.phone.h });
  phone.get('screen').innerHTML = phoneApp();

  // D1：近看网页，三条待办依次写出，镜头慢慢推近
  U.push(S, web, { scale: 1.24, at: 0, dur: 0 });
  S.appear(web, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.appear(Array.from(web.querySelectorAll('.tw-row')), { at: 0.6, dur: 0.45, y: 12, stagger: 0.35 });
  U.push(S, web, { scale: 1.32, at: 0.6, dur: Math.max(1, T('D1.end') - 0.6) });

  // 标本：念“装进手机”时变形，镜头跟到手机（整台手机留在字幕带以上）
  const { end } = Specimens.morphInto(S, { from: web, to: phone }, { at: T('D2@装进'), camera: { scale: 1.0 } });

  // 落定后三条待办依次浮上来：还是同一份清单
  S.appear(Array.from(phone.querySelectorAll('.ta-card')), { at: end - 0.1, dur: 0.4, y: 14, stagger: 0.15 });
});

CM.init({ beats: 'beats.json' });
