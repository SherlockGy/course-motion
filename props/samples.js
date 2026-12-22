/*
 * 道具示例：审片台（cm desk）的“道具”页按这里把每个道具画出来，给同事和维护者看长什么样、有哪些部位。
 * 只给审片台用，视频工程不引入这个文件。
 * 加了新道具，在这里补一个示例：tests/desk.test.mjs 会查每个道具都有示例、都画得出来。
 * 每项 make(host) 在 host 里画出道具，返回道具本身（zone 这种返回对象的，返回它的 el）。
 * 示例内容用课程里常见的办公和 AI 场景，人名、公司、网址都是编的，不用真实业务数据。
 */
(function () {
  window.PropSamples = {
    sheet: {
      make: (host) => Props.sheet(host, {
        x: 0, y: 0, w: 720, title: '报销明细',
        cols: ['日期', '项目', '金额'],
        rows: [['12-02', '高铁票', '553'], ['12-03', '酒店', '880'], ['12-03', '打车', '46'], ['12-04', '餐费', '128']],
      }),
    },

    chat: {
      make: (host) => Props.chat(host, { x: 0, y: 0, w: 1000, h: 620 }),
    },

    server: {
      make: (host) => Props.server(host, { x: 0, y: 0, w: 320, label: '外部服务器' }),
    },

    packet: {
      make: (host) => Props.packet(host, { x: 0, y: 0, label: '客户名单' }),
    },

    zone: {
      make: (host) => Props.zone(host, { x: 0, y: 0, w: 900, h: 520, label: '公司网络' }).el,
    },

    cursor: {
      make: (host) => Props.cursor(host, { x: 0, y: 0 }),
    },

    note: {
      make: (host) => Props.note(host, { x: 0, y: 0, text: '只能用内部数据', tone: 'bad', iconName: 'circle-x' }),
    },

    doc: {
      make: (host) => Props.doc(host, {
        x: 0, y: 0, w: 760, title: '出差申请', tag: '待提交',
        fields: [
          { key: '出差人', value: '王小明', icon: 'user' },
          { key: '目的地', value: '上海', icon: 'building' },
          { key: '预算', value: 'XX 万元', blank: true, icon: 'ticket' },
        ],
        lines: 3,
      }),
    },

    prompt: {
      make: (host) => Props.prompt(host, {
        x: 0, y: 0, w: 900, request: '帮我写一份本周周报',
        lines: [
          { key: '背景', text: '本周上线了报销助手' },
          { key: '要求', text: '只能用内部数据' },
        ],
      }),
    },

    mail: {
      make: (host) => Props.mail(host, {
        x: 0, y: 0, w: 1100, subject: '【通知】请在今天内确认工资卡信息',
        name: '人力资源部', addr: 'hr@xingyun-gr{{flaw:0}}up.com', time: '今天 09:12',
        body: ['各位同事：', '因系统升级，请点击下方链接重新填写工资卡信息，逾期将影响本月工资发放。'],
        link: '立即确认工资卡信息',
      }),
    },

    win: {
      make: (host) => {
        const w = Props.win(host, {
          x: 0, y: 0, w: 640, h: 700, title: 'AI 助手', iconName: 'bot', meter: '上下文',
          messages: [
            { from: 'user', text: '帮我写周报，只能用内部数据' },
            { from: 'ai', text: '好的，先查本周的项目记录' },
            { from: 'user', text: '再加一页竞品对比' },
          ],
        });
        // 量表默认是空的、看不见（要用 S.appear 和 S.gauge 演出来）：示例里直接显示成大半满
        w.get('meter').style.opacity = '1';
        const g = w.get('gauge');
        const fill = g.querySelector(':scope > i') || g.appendChild(document.createElement('i'));
        fill.style.width = '62%';
        return w;
      },
    },

    browser: {
      make: (host) => Props.browser(host, { x: 0, y: 0, w: 1120, h: 640, url: 'kb.example.com', tab: '内部知识库', tabIcon: 'file-text' }),
    },

    phone: {
      make: (host) => Props.phone(host, { x: 0, y: 0 }),
    },

    timebar: {
      make: (host) => Props.timebar(host, {
        x: 0, y: 24, w: 1200, max: 60, ticks: [0, 30, 45, 60], limit: 45, value: 54,
        blocks: [{ id: '导入', from: 0, to: 9, text: '导入' }, { id: '演示', from: 9, to: 30, text: '演示' }, { id: '练习', from: 30, to: 45, text: '练习', tone: 'good' }],
      }),
    },

    clock: {
      make: (host) => {
        const c = Props.clock(host, { x: 0, y: 0, size: 360, hour: 9, minute: 0, arc: true });
        c.style.setProperty('--min', 9 * 60 + 25);
        return c;
      },
    },

    calendar: {
      make: (host) => Props.calendar(host, { x: 0, y: 30, w: 760, year: 2026, month: 12, marks: { 4: '初稿', 18: '上线' } }),
    },

    person: {
      make: (host) => {
        const p = Props.person(host, { x: 60, y: 60, h: 420, name: '新同事', look: 1 });
        gsap.set(p.get('arm'), { y: -170 }); // 示例里把手露出来，看得到这个部位
        return p;
      },
    },
  };
})();
