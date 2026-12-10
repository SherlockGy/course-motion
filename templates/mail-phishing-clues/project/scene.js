/*
 * 模板：钓鱼邮件找破绽（mail-phishing-clues）
 *
 * 载体：一封在邮箱里打开的邮件（Props.mail）。观众在真实工作里就是在这封信上遇到这件事的，整段不换画面。
 * 呈现：
 *   L01 近看整封邮件：邮件滑入，念到主题时主题刷一道底色
 *   L02 推近发件人地址：圈出被换掉的那个字符，再刷红
 *   L03 镜头移到链接：光标停上去，链接变成悬停状态，下方弹出真实网址，真实域名刷红
 *   L04 拉开：白纱让位，只留两处破绽；然后盖上“钓鱼邮件”章
 *   L05 光标离开链接（提示收起），镜头跟着推到工具栏，点“报告钓鱼”，按钮下方弹出“已上报”的确认（视线不用离开点击处）
 *
 * 改编方式：改 CONFIG（地址里用 {{flaw:…}} 标出被换掉的字符，真实网址里用 {{domain:…}} 标出不对的域名）；
 * 台词改在 beats.json。时间都用 S.t('L02@词') 引用，改台词时长动画自动跟着走；改了台词要同步改下面用到的关键词。
 */

const CONFIG = {
  mail: {
    subject: '关于调整本月薪资的通知',
    name: '人力资源部',
    // 被换掉的字符用 {{flaw:…}} 标出：L02 圈的就是它
    addr: 'hr@xingyun-gr{{flaw:0}}up.com',
    to: null,
    time: '今天 09:12',
    buttons: [
      { name: '回复', icon: 'undo-2' },
      { name: '转发', icon: 'send' },
      { name: '删除', icon: 'trash' },
      { name: '报告钓鱼', icon: 'shield-x', tone: 'warn' },
    ],
    // 正文是界面小字，全景时和地址、链接、提示一起不要超过 160 字
    body: [
      '各位同事：',
      '本月起薪资结构调整，请在今天 18:00 前登录核对，逾期将影响发放。',
    ],
    // 链接显示出来的文字（看起来像公司网址）
    link: 'https://hr.xingyun-group.com/pay',
    // 页脚：和链接之间留出空白，悬停提示弹在这里，不压正文
    foot: '系统自动发送，请勿回复。',
  },
  // 光标停在链接上时显示的真实网址：不对的域名用 {{domain:…}} 标出
  realUrl: '<span class="cm-num">https://{{domain:xingyun-pay.top}}/login</span>',
  reportButton: '报告钓鱼',
  stamp: '钓鱼邮件',
  reported: '已上报安全部门',
};

// 全景坐标（1920×1080）下的布局：邮件居中，下沿离字幕带留出放悬停提示的空间
const L = { mail: { x: 410, y: 120, w: 1100 } };
// 镜头倍数：开场近看整封信、推近发件人地址、看链接、拉开判定。
// addr 不能再大：再大，链接那一行就落到字幕条下面（推近时字幕带的内容要么整个出画，要么整个留在上方）
const ZOOM = { open: 1.12, addr: 2.0, link: 1.7, verdict: 1.04, report: 1.45 };
// 字幕带以上的画面中心：镜头推近时把目标放在这里
const MID_Y = 465;

CM.scene('mail', { from: 'L01', to: 'L05', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const mail = Props.mail(cam, { ...L.mail, ...CONFIG.mail });
  const subject = mail.get('subject');
  const addr = mail.get('addr');
  const flaw = mail.get('flaw');
  const link = mail.get('link');
  const report = mail.get('btn:' + CONFIG.reportButton);

  // ---------- 先量（镜头还没动时量，都是全景坐标） ----------
  const mr = CM.rectOf(mail, cam);
  const ar = CM.rectOf(addr, cam);
  const lr = CM.rectOf(link, cam);
  const fr = CM.rectOf(mail.get('foot'), cam);

  // 镜头推到某点，并把它放在字幕带以上的中心
  const push = (p, scale, at, dur = 1.0) => S.focus({ x: p.x, y: p.y }, { scale, at, dur, dy: MID_Y - 540 });

  // ---------- L01：收到一封邮件 ----------
  push({ x: mr.cx, y: mr.cy }, ZOOM.open, 0, 0);
  S.appear(mail, { at: 0.15, dur: 0.6, y: 40, sfx: 'paper' });
  S.mark(subject, { at: T('L01@关于'), tone: 'accent', until: T('L02') });

  // ---------- L02：看起来很正常，但发件人地址里 o 换成了 0 ----------
  // “看起来很正常”时镜头就开始慢慢凑近发件人地址，念到“发件人”时到位
  push({ x: ar.cx, y: ar.cy }, ZOOM.addr, T('L02'), T('L02@发件人') - T('L02'));
  S.circle(flaw, { at: T('L02@字母'), pad: 6, width: 2.2, tone: 'bad' });
  S.mark(flaw, { at: T('L02@数字'), tone: 'bad', sfx: 'deny' });

  // ---------- L03：光标停在链接上，露出真实网址 ----------
  // 近景框住“正文末尾 + 链接 + 悬停提示 + 页脚”：以链接顶和页脚底的中点为中心
  push({ x: lr.cx + 120, y: (lr.y + fr.y + fr.h) / 2 }, ZOOM.link, T('L03') - 0.3, 0.9);
  const cur = Props.cursor(cam, { x: lr.x + lr.w - 40, y: lr.y + 150 });
  S.enter(cur, { opacity: 0 }, { opacity: 1, duration: 0.2 }, T('L03@鼠标') - 0.2);
  S.cursorTo(cur, link, { at: T('L03@鼠标') - 0.1, dur: 0.7, anchor: [0.66, 0.75] });
  // 悬停状态：链接刷一道浅底，光标离开时撤掉
  const leave = T('L05@别点');
  S.mark(link, { at: T('L03@停在'), tone: 'accent', until: leave });
  const tip = S.tip(link, CONFIG.realUrl, { at: T('L03@显示'), ui: true, until: leave + 0.15 });
  S.mark(tip.get('domain'), { at: T('L03@另一个'), tone: 'bad', sfx: 'deny' });

  // ---------- L04：两处对不上，判定 ----------
  push({ x: mr.cx, y: mr.cy }, ZOOM.verdict, T('L04') - 0.3, 0.9);
  // 白纱让位：只留发件人地址和“链接 + 真实网址”两处
  S.spotlight([addr, link, tip], { at: T('L04@两处'), dur: 0.45, until: T('L04@钓鱼') - 0.15 });
  // 印章盖在正文右下的空白处：右上角留给 L05 点“报告钓鱼”后弹出的确认气泡
  S.stamp(mail, CONFIG.stamp, { at: T('L04@钓鱼'), tone: 'bad', prefer: [0.78, 0.66] });

  // ---------- L05：不点链接，点“报告钓鱼” ----------
  // 台词点名“报告钓鱼”：镜头跟着光标推近，按钮的字要读得清（全景下只有 20px，推近后约 29px）。
  // 横向仍以邮件为中心（主题和印章都留在画里）；纵向让邮件顶边贴近画面顶部（离顶 40），工具栏在上部、正文往下
  const topY = mr.y + (MID_Y - 40) / ZOOM.report;
  push({ x: mr.cx, y: topY }, ZOOM.report, leave, Math.max(0.6, T('L05@报告') - leave));
  S.cursorTo(cur, report, { at: leave, dur: 0.9, anchor: [0.4, 0.62] });
  const clickAt = T('L05@报告') + 0.05;
  S.click(cur, { at: clickAt });
  S.squash(report, { at: clickAt, amount: 0.12 });
  S.tip(report, CONFIG.reported, { at: clickAt + 0.3, tone: 'good', iconName: 'shield-check', ui: true, sfx: 'success' });
  S.hold(clickAt + 0.9, S.dur - (clickAt + 0.9), '结论停留：判定和上报都完成，留给观众看清');
});

CM.init({ beats: 'beats.json' });
