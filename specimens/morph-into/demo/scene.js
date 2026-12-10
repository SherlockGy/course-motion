/*
 * 标本示范：换个形态（morph-into）
 *
 * 载体：网页上的待办清单（Props.doc）→ 手机里的同一份清单（几行样式搭的手机，见 style.css）
 * 呈现：
 *   D1 近看网页上的清单，三条待办依次写出
 *   D2 念“装进手机”时，网页只剩外壳，横着的外壳收成竖着的手机，手机里的三条待办依次浮上来
 * 换内容：改 CONFIG；to 可以换成任何先摆好在最终位置的东西（看板、归档卡、小程序页面……）
 */

const CONFIG = {
  title: '待办清单',
  items: ['周四交周报', '订 3 楼会议室', '回复客户邮件'],
};

// 全景坐标：网页横着放在中间偏上；手机竖着放在同一个中心
const L = { page: { x: 410, y: 250, w: 1100 }, phone: { w: 400, h: 780 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;
  const U = Specimens.util;

  const page = Props.doc(cam, {
    ...L.page, title: CONFIG.title, iconName: 'globe', tag: '网页',
    fields: CONFIG.items.map((v, i) => ({ id: 'i' + i, value: v })),
  });

  // 手机摆在它最终的位置：和网页同一个中心
  const pr = CM.rectOf(page, cam);
  const phone = document.createElement('div');
  phone.className = 'demo-phone';
  phone.innerHTML = `<div class="notch"></div><div class="head">${window.icon('clipboard-list')}<span>${CONFIG.title}</span></div>`
    + CONFIG.items.map((v) => `<div class="row"><i></i><span>${v}</span></div>`).join('');
  Object.assign(phone.style, { left: pr.cx - L.phone.w / 2 + 'px', top: pr.cy - L.phone.h / 2 + 'px', width: L.phone.w + 'px', height: L.phone.h + 'px' });
  cam.appendChild(phone);

  // D1：近看网页清单，三条依次写出
  U.push(S, page, { scale: 1.3, at: 0, dur: 0 });
  S.appear(page, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.appear(CONFIG.items.map((_, i) => page.get('field:i' + i)), { at: 0.6, dur: 0.45, y: 12, stagger: 0.35 });
  U.push(S, page, { scale: 1.4, at: 0.6, dur: Math.max(1, T('D1.end') - 0.6) });

  // 标本：念“装进手机”时变形，镜头跟到手机（整台手机留在字幕带以上）
  const { end } = Specimens.morphInto(S, { from: page, to: phone }, { at: T('D2@装进'), camera: { scale: 1.0 } });

  // 落定后三条待办依次浮上来：还是同一份清单
  S.appear(Array.from(phone.querySelectorAll('.row')), { at: end - 0.1, dur: 0.4, y: 14, stagger: 0.15 });
});

CM.init({ beats: 'beats.json' });
