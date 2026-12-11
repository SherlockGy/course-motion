/*
 * 标本示范：压板压下来，整摞压成一行摘要（press-compress）
 *
 * 载体：和 AI 的一段对话（Props.win），标题栏右边挂着“上下文”量表；对话区就是被压的容器
 * 呈现：
 *   D1 新消息一条条加进来，旧的往上让，上下文量表涨到快满
 *   D2 念“自动压缩”时压板从对话区顶上落下，把整段聊天一路压到一行那么高、字压没，原地只剩一行摘要；
 *      压板收回去，上面空出一大片，量表降下来
 *   D3 念到“开头”时镜头推近摘要（标本默认推近），念“看不清”时圈出摘要里糊掉的那条要求、标“看不清了”；
 *      摘要里最近的“加竞品，改结论”还看得清
 * 换内容：改 CONFIG。messages 按时间先后写，kind: 'new' 是 D1 里才加进来的；
 *   summary 是压完剩下的那一行：整段聊天都要概括到（最新那件事也在），{{req:…}} 标出的那段会被压得糊掉
 *   （要和开头那条要求对得上）。最近的事还看得清、开头那条要紧的糊了，“丢的正好是要紧的”才突出。
 *   摘要条和对话区里的消息一样宽，一行放不下会报错：写得像真的摘要那样短
 * 对话区上方要留出压板的位置（标本要求至少 86px）：消息条数、窗口高度一起调
 */

const CONFIG = {
  title: 'AI 助手', meter: '上下文',
  full: 0.96, after: 0.58,
  messages: [
    { from: 'ai', text: '你好，要我帮什么忙？' },
    { from: 'user', text: '写周报，只能用内部数据' },
    { from: 'ai', text: '好的，先查上季度的报表' },
    { from: 'user', text: '再加一页竞品对比' },
    { from: 'ai', text: '第 3 版初稿好了', kind: 'new' },
    { from: 'user', text: '结论部分再改改', kind: 'new' },
  ],
  label: '自动压缩',
  summary: '摘要：写周报，{{req:只能用内部数据}}，加竞品，改结论',
  loseText: '看不清了',
};

// 全景坐标：窗口居中，下沿在字幕带以上
const L = { x: 580, y: 100, w: 760, h: 790 };

CM.scene('main', { from: 'D1', to: 'D3', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const win = Props.win(cam, {
    ...L, title: CONFIG.title, iconName: 'bot', meter: CONFIG.meter,
    messages: CONFIG.messages.map((m, i) => ({ from: m.from, text: m.text, id: 'm' + i })),
  });
  const msgs = CONFIG.messages.map((m, i) => win.get('msg:m' + i));
  const of = (kind) => msgs.filter((_, i) => CONFIG.messages[i].kind === kind);

  // D1：窗口和前三条先在；念“聊得”时新消息一条条加进来，上下文量表跟着涨
  S.appear(win, { at: 0.1, dur: 0.6, y: 30, sfx: 'paper' });
  S.appear(win.get('meter'), { at: 0.5, dur: 0.4, y: 0 });
  const fill = win.get('gauge').querySelector('i');
  S.gauge(win, 0.7, { at: 0.6, dur: 0.6, tone: 'warn' });
  const added = S.insert(of('new'), { at: T('D1@聊得'), stagger: 0.6 });
  S.gauge(win, CONFIG.full, { at: T('D1@越满'), dur: 0.8 });
  tl.to(fill, { backgroundColor: '#F0453A', duration: 0.4, ease: 'power1.inOut' }, T('D1@越满'));
  // 镜头先近一点（消息 26px，1.1 倍下约 29px），放消息到压板落下之间再缓慢推近，画面不停住
  Specimens.util.push(S, win, { scale: 1.1, at: 0, dur: 0 });
  Specimens.util.push(S, win, { scale: 1.14, at: 0.6, dur: Math.max(1, T('D2@自动') - 0.6) });

  // 标本：压板落下，把整段聊天压成一行摘要；摘要里开头那条要求糊掉
  const pc = Specimens.pressCompress(S, { box: win.get('msgs'), items: msgs }, {
    at: Math.max(T('D2@自动'), added + 0.2), label: CONFIG.label,
    summary: CONFIG.summary, lost: 'req',
    loseAt: T('D3@看不清'), loseText: CONFIG.loseText,
    focusAt: T('D3@开头'), // 念到“开头交代的那条要求”时开始推近，念到“看不清”时圈出来
  });

  // 压成摘要，上下文量表降下来、变绿（压缩的目的）
  S.gauge(win, CONFIG.after, { at: pc.pressed + 0.15, dur: 0.6 });
  tl.to(fill, { backgroundColor: '#10B57A', duration: 0.4, ease: 'power1.inOut' }, pc.pressed + 0.15);
});

CM.init({ beats: 'beats.json' });
