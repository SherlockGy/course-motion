/*
 * 标本示范：开始费力地做，被划掉（strike-attempt）
 * 载体用的是一个对话窗口（Props.win）的输入框。换成提示词框、表单、文档正文都一样：只要有“打字的元素”和它外面一层。
 *   D1 窗口里已同步了工作记录；念到“手写”时输入框里开始一个字一个字地打周报
 *   D2 念到“不用”时整句划掉、收走；念到“让它”时发出一句“按本周记录整理周报”
 */

const CONFIG = {
  win: {
    title: '周报助手',
    messages: [
      { from: 'ai', text: '本周 12 条工作记录已同步' },
      // 划掉之后发出的那一句：念到时才加进来
      { id: 'ask', from: 'user', text: '按本周记录整理周报' },
    ],
    placeholder: '输入消息…',
  },
  attempt: '本周完成：1. 首页改版评审 2. 接口联调…',
};

const L = { win: { x: 550, y: 220, w: 820, h: 420 } };

CM.scene('main', { from: 'D1', to: 'D2', pre: 0.6, post: 1.2 }, (tl, S) => {
  const T = S.t;
  const win = Props.win(S.camera, { ...L.win, ...CONFIG.win });

  Specimens.util.push(S, win, { scale: 1.3, at: 0, dur: 0 });
  S.appear(win, { at: 0.15, dur: 0.6, y: 40, sfx: 'pop' });

  // 标本本体
  const a = Specimens.strikeAttempt(S, { typed: win.get('typed-text'), line: win.get('typed'), frame: win }, {
    text: CONFIG.attempt, at: T('D1@一条') - 0.1, strikeAt: T('D2@不用'), reason: '不用手写周报：划掉',
    // 推近到整个窗口刚好放得下：输入框里是界面小字，不推近看不清
    zoom: 1.9,
  });

  // 示范的后半句：换一种做法
  const askAt = Math.max(T('D2@让它'), a.end + 0.1);
  S.insert(win.get('msg:ask'), { at: askAt });
  S.hold(askAt + 0.8, S.dur - (askAt + 0.8), '结论停留：手写被划掉、换成一句话交给 AI，留给观众看清');
});

CM.init({ beats: 'beats.json' });
