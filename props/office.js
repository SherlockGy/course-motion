/*
 * 办公道具生成器（只读共享）。每个函数返回一个已插入页面的 DOM 元素。
 * 用法：Props.sheet(父元素, { x, y, title, ... })
 * 坐标都是镜头层里的“全景坐标”（1920×1080），方便镜头推拉时计算位置。
 */
(function () {
  const icon = (n) => window.icon(n);

  function place(el, parent, { x = 0, y = 0, w, h } = {}) {
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    if (w) el.style.width = w + 'px';
    if (h) el.style.height = h + 'px';
    parent.appendChild(el);
    return el;
  }

  function html(s) {
    const t = document.createElement('template');
    t.innerHTML = s.trim();
    return t.content.firstElementChild;
  }

  const Props = {
    /**
     * 表格文件：文件名一行、表头一行、数据若干行。
     * rows：[[列1, 列2, 列3], ...]；cols：表头
     * big：true 时格子里的字放大到 30px、行高 72（要观众读格子里的内容时用；默认是界面小字，只看得出是一张表）
     * 部位：'title' 文件名，'head' 表头行，'head:金额' 某一列的表头，
     *   'row:1' 第 1 行数据（从 1 数），'cell:1:金额' 第 1 行“金额”那一格（改写、圈出、连线都用它）
     */
    sheet(parent, { x, y, w, title = '客户名单', file = 'xlsx', cols = ['姓名', '电话', '公司'], rows = [], iconName = 'file-spreadsheet', big = false } = {}) {
      rows.forEach((r, i) => {
        if (r.length !== cols.length) throw new Error(`[Props.sheet] 第 ${i + 1} 行有 ${r.length} 格，表头有 ${cols.length} 列：每行的格数要和表头一样`);
      });
      // 列宽：3 列沿用原来的比例；其他列数第一列略宽、其余等分
      const tpl = cols.length === 3 ? '' : `--sheet-cols: 1.3fr repeat(${cols.length - 1}, minmax(0, 1fr));`;
      const el = html(`<div class="p-card p-sheet${big ? ' is-big' : ''}" style="${tpl}">
        <div class="p-sheet-head">${icon(iconName)}<span class="p-sheet-title" data-cm-read data-part="title">${title}</span><span class="p-sheet-file" data-cm-ui>${file}</span></div>
        <div class="p-sheet-grid"${big ? '' : ' data-cm-ui'}>
          <div class="p-sheet-row is-head" data-part="head">${cols.map((c) => `<span data-part="head:${c}">${c}</span>`).join('')}</div>
          ${rows.map((r, k) => `<div class="p-sheet-row" data-part="row:${k + 1}"><i class="sel"></i>${r.map((c, i) => `<span class="p-sheet-cell${i > 0 ? ' num' : ''}"><span data-part="cell:${k + 1}:${cols[i]}">${c}</span></span>`).join('')}</div>`).join('')}
        </div></div>`);
      return withParts(place(el, parent, { x, y, w }));
    },

    /** 浏览器 + 对话界面。brand: 应用名；logoColor: 应用标识色；url: 地址栏 */
    chat(parent, { x, y, w, h, url = 'chat.example-ai.com', brand = '外部 AI 网站', logo = 'sparkles', logoColor = '#7C5CFF', placeholder = '输入你的问题…' } = {}) {
      const el = html(`<div class="p-card p-browser">
        <div class="p-browser-bar" data-cm-ui><div class="p-dots"><i></i><i></i><i></i></div>
          <div class="p-url">${icon('globe')}<span class="p-url-text">${url}</span></div></div>
        <div class="p-app-head"><div class="p-app-logo" style="background:${logoColor}">${icon(logo)}</div>
          <span class="p-app-name">${brand}</span><span class="p-app-tool">${icon('trash')}</span></div>
        <div class="p-chat" data-cm-ui></div>
        <div class="p-input" data-cm-ui><span class="p-input-text" data-placeholder="${placeholder}"></span><span class="p-send">${icon('arrow-up')}</span></div>
      </div>`);
      return place(el, parent, { x, y, w, h });
    },

    /** 服务器机柜。light=true 为浅色（己方），默认深色（外部） */
    server(parent, { x, y, w, label = '服务器', labelIcon = 'globe', units = 3, light = false } = {}) {
      const el = html(`<div class="p-server ${light ? 'is-light' : ''}">
        <div class="p-server-label">${icon(labelIcon)}<span data-cm-read>${label}</span></div>
        ${Array.from({ length: units }, () => '<div class="p-server-unit"><i class="led"></i><i class="slot"></i></div>').join('')}
      </div>`);
      return place(el, parent, { x, y, w });
    },

    /** 数据包：被复制、被发送、被存下的那份数据 */
    packet(parent, { x, y, label = '客户名单', iconName = 'file-spreadsheet' } = {}) {
      const el = html(`<div class="p-packet">${icon(iconName)}<span>${label}</span></div>`);
      return place(el, parent, { x, y });
    },

    /** 区域与边界。返回 { el, rect, fill, label }；rect 是边界线（SVG），可做虚线→实线、变色 */
    zone(parent, { x, y, w, h, label = '公司网络', iconName = 'building', radius = 56 } = {}) {
      const el = html(`<div class="p-zone">
        <div class="p-zone-fill"></div>
        <svg viewBox="0 0 ${w + 8} ${h + 8}"><rect class="p-zone-line" x="4" y="4" width="${w}" height="${h}" rx="${radius}" fill="none"
          stroke="var(--accent)" stroke-width="4" stroke-dasharray="16 14" stroke-linecap="round" opacity="0.65"/></svg>
        <div class="p-zone-label">${icon(iconName)}<span data-cm-read>${label}</span></div></div>`);
      place(el, parent, { x, y, w, h });
      return { el, fill: el.querySelector('.p-zone-fill'), line: el.querySelector('.p-zone-line'), label: el.querySelector('.p-zone-label') };
    },

    /** 光标（含点击波纹） */
    cursor(parent, { x = 960, y = 540 } = {}) {
      const el = html(`<div class="p-cursor" data-cm-over="光标停在要操作的东西上"><svg viewBox="0 0 24 24"><path d="M4.04 2.6a1 1 0 0 1 1.3-1.12l15.2 5.7a1 1 0 0 1-.06 1.9l-6.07 1.75a2 2 0 0 0-1.37 1.37L11.3 18.3a1 1 0 0 1-1.9.06z" fill="#0E1726" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></div>`);
      const rip = html('<div class="p-ripple"></div>');
      parent.appendChild(rip);
      place(el, parent, { x, y });
      el._ripple = rip;
      return el;
    },

    /** 现场标注：结论写在物件旁边。tone: bad / good / warn / mute */
    note(parent, { x, y, text, tone = 'bad', iconName = null, size } = {}) {
      const el = html(`<div class="p-note is-${tone}" data-cm-read>${iconName ? icon(iconName) : ''}<span class="cm-mask"><span class="cm-mask-in">${text}</span></span></div>`);
      if (size) el.style.fontSize = size + 'px';
      return place(el, parent, { x, y });
    },

    /**
     * 文档（方案、报告、申请单这类“一页纸”）：标题行 + 字段（键：值）+ 正文占位条。
     * fields：[{ key: '预算', value: 'XX 万元', blank: true, icon: 'ticket' }]
     *   blank=true 表示这一项还是空着的模板内容（虚线框、灰字），之后可用 S.rewrite 原地改写成真值
     * lines：正文占位条的行数（灰条，不是文字，只表示“这里有一段正文”）
     * rowH：每个字段行的高度，和别的道具的行对齐时用
     * 部位（doc.get('名字') 取到元素）：
     *   'head' 标题行，'title' 标题文字，'tag' 标题右侧小标签，'fields' 全部字段，
     *   'field:键' 整行，'key:键' 键，'value:键' 值（改写用它），'blank:键' 还空着的模板内容（标记缺口用它），'lines' 正文占位条
     * 分组：fields 里放 { group: '结论' } 就是一行分组小标题，部位 'group:结论'
     * 没有键的行：{ id: 'c1', value: '……' }，部位用 id（'field:c1'、'value:c1'）；有键时 id 默认就是键
     * valueSize：值的字号（默认 34，行里字多时调小）；keyW：键那一列的宽度（默认 128）
     * 值里可以用 {{名字:文字}} 标出一小段作为部位，例如 value: '6222 {{bad:8}}817'，之后 doc.get('bad') 就是那个 8
     */
    doc(parent, { x, y, w, title = '文档', iconName = 'file-text', tag = null, tagTone = null, fields = [], lines = 0, rowH = 80, valueSize = 34, keyW = 128 } = {}) {
      const widths = [94, 82, 88, 64, 90, 76];
      const row = (f) => {
        if (f.group != null) return `<div class="p-doc-group" data-cm-ui data-part="group:${f.group}">${f.group}</div>`;
        const id = f.id ?? f.key;
        return `<div class="p-doc-field" data-part="field:${id}">
            ${f.icon ? `<span class="p-doc-fic">${icon(f.icon)}</span>` : ''}
            ${f.key != null ? `<span class="p-doc-key" data-cm-ui data-part="key:${id}">${f.key}</span>` : ''}
            <span class="p-doc-val" data-part="value:${id}"><span ${f.blank ? `class="is-blank" data-part="blank:${id}"` : ''}>${CM.inline(f.value)}</span></span>
          </div>`;
      };
      const el = html(`<div class="p-doc" style="--row-h:${rowH}px;--val-fs:${valueSize}px;--key-w:${keyW}px">
        <div class="p-doc-head" data-part="head">
          <span class="p-doc-ic">${icon(iconName)}</span>
          <span class="p-doc-title" data-part="title">${title}</span>
          ${tag ? `<span class="p-doc-tag${tagTone ? ' is-' + tagTone : ''}" data-cm-ui data-part="tag">${tag}</span>` : ''}
        </div>
        <div class="p-doc-fields" data-part="fields">
          ${fields.map(row).join('')}
        </div>
        ${lines ? `<div class="p-doc-lines" data-part="lines">${Array.from({ length: lines }, (_, i) => `<i style="width:${widths[i % widths.length]}%"></i>`).join('')}</div>` : ''}
      </div>`);
      return withParts(place(el, parent, { x, y, w }));
    },

    /**
     * 提示词输入框：一句请求 + 若干补充行（背景、要求）+ 发送键。框随内容自动长高（向下长）。
     * lines：[{ key: '预算', text: '3 万元', icon: 'ticket' }]；key 可省略。
     *   要演“补进来”时对这些行用 S.insert（先撑开空位再落入），不要自己改高度
     * request 要演打字时，用 S.type(prompt.get('request'), '……')
     * 部位：'label' 框名，'request' 请求文字，'line:0'…（按顺序）整行，'text:0'… 行文字，'send' 发送键，'body' 内容区
     */
    prompt(parent, { x, y, w, label = '提示词', request = '', placeholder = '输入你的问题…', lines = [], iconName = 'sparkles', rowH = 80 } = {}) {
      const el = html(`<div class="p-prompt" style="--row-h:${rowH}px">
        <div class="p-prompt-head" data-cm-ui><span class="p-prompt-ic">${icon(iconName)}</span><span data-part="label">${label}</span></div>
        <div class="p-prompt-body" data-part="body">
          <div class="p-prompt-req"><span class="p-prompt-text" data-part="request" data-placeholder="${placeholder}">${request}</span></div>
          ${lines.map((l, i) => `<div class="p-prompt-line" data-part="line:${i}">
            ${l.icon ? `<span class="p-prompt-lic">${icon(l.icon)}</span>` : ''}
            ${l.key ? `<span class="p-prompt-key" data-cm-ui>${l.key}</span>` : ''}
            <span class="p-prompt-ltext" data-part="text:${i}">${l.text}</span>
          </div>`).join('')}
        </div>
        <div class="p-prompt-foot"><span class="p-prompt-send" data-part="send">${icon('arrow-up')}</span></div>
      </div>`);
      return withParts(place(el, parent, { x, y, w }));
    },

    /**
     * 邮件（邮箱里打开的一封信）：工具栏 + 主题 + 发件人 + 正文 + 链接。
     * 文字里可以用 {{名字:文字}} 标出一小段作为部位，例如 addr: 'hr@xingyun-gr{{flaw:0}}up.com'，之后 mail.get('flaw') 就是那个 0
     * buttons：工具栏按钮 [{ name: '回复', icon: 'undo-2' }]；tone: 'warn' / 'bad' 的按钮带颜色（例如“报告钓鱼”）
     * to：收件人，传 null 时只显示时间（界面小字太多时省掉）
     * body：正文段落（数组，界面小字）；sign：落款；link：正文最后一行的链接文字；
     * foot：页脚小字（例如“系统自动发送，请勿回复”），和链接之间留出 footGap 的空白，悬停提示弹在这里正好不压字
     * 部位：'toolbar' 工具栏，'btn:按钮名'，'subject' 主题文字，'sender' 发件人整行，'avatar' 头像，'name' 发件人名，
     *   'addr' 地址（不含尖括号），'meta' 收件人和时间，'body' 正文，'link' 链接，'foot' 页脚，以及文字里 {{名字:…}} 标出的部位
     */
    mail(parent, {
      x, y, w = 1100, subject = '邮件主题', name = '发件人', addr = 'name@example.com', to = '我', time = '今天 09:12',
      buttons = [{ name: '回复', icon: 'undo-2' }, { name: '转发', icon: 'send' }, { name: '删除', icon: 'trash' }],
      body = [], sign = null, link = null, foot = null, footGap = 96, avatarColor = null,
    } = {}) {
      const t = (s) => CM.inline(s);
      const initial = String(name).replace(/\{\{[^:]*:|\}\}/g, '').trim().charAt(0);
      const el = html(`<div class="p-mail">
        <div class="p-mail-bar" data-cm-ui data-part="toolbar">
          <span class="p-mail-folder">${icon('mail')}<span>收件箱</span></span>
          <span class="p-mail-btns">${buttons.map((b) => `<span class="p-mail-btn ${b.tone ? 'is-' + b.tone : ''}" data-part="btn:${b.name}">${b.icon ? icon(b.icon) : ''}<span>${b.name}</span></span>`).join('')}</span>
        </div>
        <div class="p-mail-subject"><span data-part="subject">${t(subject)}</span></div>
        <div class="p-mail-sender" data-cm-ui data-part="sender">
          <span class="p-mail-avatar" data-part="avatar"${avatarColor ? ` style="background:${avatarColor}"` : ''}>${initial}</span>
          <span class="p-mail-who">
            <span class="p-mail-from"><span class="p-mail-name" data-part="name">${t(name)}</span><span class="p-mail-addr">&lt;<span data-part="addr">${t(addr)}</span>&gt;</span></span>
            <span class="p-mail-meta" data-part="meta">${to ? `发给：${to} · ` : ''}${time}</span>
          </span>
        </div>
        <div class="p-mail-body" data-cm-ui data-part="body">
          ${body.map((p) => `<p>${t(p)}</p>`).join('')}
          ${sign ? `<p class="p-mail-sign">${t(sign)}</p>` : ''}
          ${link ? `<p><span class="p-mail-link" data-part="link">${t(link)}</span></p>` : ''}
        </div>
        ${foot ? `<div class="p-mail-foot" data-cm-ui data-part="foot" style="margin-top:${footGap}px">${t(foot)}</div>` : ''}
      </div>`);
      return withParts(place(el, parent, { x, y, w }));
    },

    /**
     * 对话窗口（内部 AI 助手里的一个会话）：标题栏 + 置顶文件 + 对话区 + 输入框，标题栏右侧可放一条量表。
     * 对话区从下往上排，最新的消息在最下面：之后对某条消息 S.insert，旧消息往上让，放不下的从顶上出去，和真实聊天一样。
     * title：会话名；tag：标题旁的小标签（例如“阶段 1”）；iconName：标题前的图标
     * pins：置顶的文件（文件名，或 { name, icon }），放在对话区上方，不随对话滚动
     * messages：[{ from: 'user' | 'ai', text: '……', files: ['交接文件'], id: 'done' }]
     *   text 里可以用 {{名字:…}} 标部位；要在某一刻才出现的消息也写在这里，再对它 S.insert（收起状态在 0 秒生效，构建时量到的是全部加完的布局）
     * meter：量表名（例如 '上下文'），放在标题栏右侧，开始是空的、看不见：用 S.appear 让它出现，用 S.gauge 填
     * placeholder：输入框的占位提示。要演“在输入框里打字”时对 'typed-text' 用 S.type；要划掉时对 'typed' 用 S.strike（划线和打字不在同一个元素上，打字不会清掉划线）
     * 部位：'head'、'title'、'tag'、'meter'、'meter-label'、'gauge'、'pins'、'pin:文件名'、'msgs' 对话区、
     *   'msg:id'（没写 id 时为 'msg:序号'）、'file:文件名'（消息里的文件）、'input' 输入框、'typed'、'typed-text'，以及 {{}} 标出的部位
     */
    win(parent, { x, y, w = 600, h = 680, title = '新对话', tag = null, iconName = 'message-square', pins = [], messages = [], meter = null, placeholder = '输入消息…' } = {}) {
      const t = (s) => CM.inline(s);
      const file = (f, kind) => {
        const o = typeof f === 'string' ? { name: f } : f;
        return `<span class="p-file" data-part="${kind}:${o.name}">${icon(o.icon || 'file-text')}<span>${o.name}</span></span>`;
      };
      const el = html(`<div class="p-win" style="height:${h}px">
        <div class="p-win-head" data-part="head">
          <span class="p-win-ic">${icon(iconName)}</span>
          <span class="p-win-title" data-part="title">${title}</span>
          ${tag ? `<span class="p-win-tag" data-cm-ui data-part="tag">${tag}</span>` : ''}
          ${meter ? `<span class="p-win-meter" data-cm-ui data-part="meter"><span data-part="meter-label">${meter}</span><span class="cm-gauge" data-part="gauge"><i></i></span></span>` : ''}
        </div>
        ${pins.length ? `<div class="p-win-pins" data-cm-ui data-part="pins">${pins.map((f) => file(f, 'pin')).join('')}</div>` : ''}
        <div class="p-win-msgs" data-cm-ui data-part="msgs">
          ${messages.map((m, i) => `<div class="p-wmsg is-${m.from === 'user' ? 'user' : 'ai'}" data-part="msg:${m.id ?? i}">
            ${m.files && m.files.length ? `<div class="p-wmsg-files">${m.files.map((f) => file(f, 'file')).join('')}</div>` : ''}
            ${m.text ? `<div class="p-wmsg-text">${t(m.text)}</div>` : ''}
          </div>`).join('')}
        </div>
        <div class="p-win-input" data-cm-ui data-part="input">
          <span class="p-win-typed" data-part="typed"><span class="p-win-typed-text" data-part="typed-text" data-placeholder="${placeholder}"></span></span>
          <span class="p-win-send">${icon('arrow-up')}</span>
        </div>
      </div>`);
      // 量表开始时看不见（台词说到它才出现）
      if (meter) el.querySelector('.p-win-meter').style.opacity = 0;
      return withParts(place(el, parent, { x, y, w }));
    },

    /**
     * 浏览器窗口：标签栏（红黄绿三个点、一个标签页）、工具栏（后退、前进、刷新、地址栏）、内容区。
     * 网页内容自己搭，放进 browser.get('body')（内容区左上角为原点，放不下的部分被裁掉）。
     * url：地址栏里的网址，用 example.com 这类保留域名，不要用真实网站；tab：标签页标题；tabIcon：标签页图标
     * 部位：'bar' 整个顶栏，'tab' 标签页，'url' 地址栏，'url-text' 网址文字，'body' 内容区
     * “网页变手机”这类变形：整个窗口就是 morph-into 的 from
     */
    browser(parent, { x, y, w = 1120, h = 640, url = 'example.com', tab = '新标签页', tabIcon = 'globe' } = {}) {
      const el = html(`<div class="p-card p-bw">
        <div class="p-bw-bar" data-cm-ui data-part="bar">
          <div class="p-bw-tabs">
            <div class="p-dots"><i></i><i></i><i></i></div>
            <div class="p-bw-tab" data-part="tab"><span class="p-bw-tab-ic">${icon(tabIcon)}</span><span class="p-bw-tab-text">${tab}</span><span class="p-bw-tab-x">${icon('x')}</span></div>
            <span class="p-bw-newtab">${icon('plus')}</span>
          </div>
          <div class="p-bw-tools">
            <span class="p-bw-nav">${icon('arrow-left')}</span><span class="p-bw-nav is-off">${icon('arrow-right')}</span><span class="p-bw-nav">${icon('rotate-cw')}</span>
            <div class="p-bw-url" data-part="url"><span class="p-bw-lock">${icon('lock')}</span><span class="p-bw-url-text" data-part="url-text">${url}</span><span class="p-bw-star">${icon('star')}</span></div>
            <span class="p-bw-me">${icon('user')}</span>
          </div>
        </div>
        <div class="p-bw-body" data-part="body"></div>
      </div>`);
      return withParts(place(el, parent, { x, y, w, h }));
    },

    /**
     * 手机：深色边框机身、灵动岛、状态栏（时间、信号、Wi-Fi、电量）、底部横条。
     * App 界面自己搭，放进 phone.get('screen')（状态栏以下、底部横条以上，放不下的部分被裁掉）。
     * 默认 400×820 竖放；全景里整台手机要留在字幕带以上（画面纵向 54–930px），推镜用 Specimens.util.push 对准它
     * 部位：'status' 状态栏，'time' 时间，'island' 灵动岛，'screen' 内容区，'home' 底部横条
     * “网页变手机”这类变形：整台手机就是 morph-into 的 to；外壳会从网页的样子变成这圈深色边框
     */
    phone(parent, { x, y, w = 400, h = 820, time = '9:41' } = {}) {
      const el = html(`<div class="p-phone">
        <div class="p-ph-status" data-cm-ui data-part="status">
          <span class="p-ph-time" data-part="time">${time}</span>
          <span class="p-ph-island" data-part="island"></span>
          <span class="p-ph-sys">${icon('signal')}${icon('wifi')}${icon('battery-full')}</span>
        </div>
        <div class="p-ph-screen" data-part="screen"></div>
        <div class="p-ph-home" data-part="home"></div>
      </div>`);
      return withParts(place(el, parent, { x, y, w, h }));
    },

    /**
     * 时间条（进度、额度、篇幅也能用）：一根从 0 到 max 的横条，标刻度，填到 value；上面可以排几块内容。
     * 数值都用 CSS 变量存着，动它就行，不用自己算像素：
     *   tl.to(bar, { '--v': 90, duration: 1.2 }, 时间)              填色推到 90
     *   tl.to(bar.get('block:财务'), { '--a': 0, '--b': 10 }, 时间)   这一块移到、缩放到 0–10
     * max、unit：满格是多少、单位（刻度写成“30 分钟”）；ticks：标哪几个刻度，默认只标两头
     * value：填色一开始到哪（0 就是空的）；limit：约定的上限，超过它的那截填色变红，上限处立一根线
     * blocks：[{ id: '财务', from: 0, to: 15, text: '财务汇报', tone: 'accent' }]；tone：accent / good / warn / bad / mute
     * h：条的高度（默认 84）；块里的字要读得清，太窄的块不写字
     * 部位：'track' 底条，'fill' 填色，'over' 超出上限的那截，'limit' 上限线，'tick:30' 刻度，'block:财务' 某一块
     * bar.xOf(30)：刻度 30 在全景里的横坐标，要把别的东西对准某个刻度时用
     */
    timebar(parent, { x, y, w = 1200, h = 84, max = 60, unit = '分钟', ticks = null, value = 0, limit = null, blocks = [] } = {}) {
      const marks = ticks || [0, max];
      const wrong = [...marks, ...(limit != null ? [limit] : [])].find((k) => k < 0 || k > max);
      if (wrong != null) throw new Error(`[Props.timebar] 刻度 ${wrong} 不在 0–${max} 里：调大 max，或改这个刻度`);
      const ids = new Set();
      blocks.forEach((b) => {
        if (b.id == null || ids.has(b.id)) throw new Error(`[Props.timebar] blocks 每一块都要有自己的 id，不能重复：「${b.id}」`);
        ids.add(b.id);
        if (!(b.to > b.from)) throw new Error(`[Props.timebar] 「${b.id}」这一块的 to 要大于 from`);
      });
      const el = html(`<div class="p-timebar" style="--max:${max};--v:${value};--lim:${limit ?? max};--bar-h:${h}px">
        <div class="p-tb-track" data-part="track"><i class="p-tb-fill" data-part="fill"></i>${limit != null ? '<i class="p-tb-over" data-part="over"></i>' : ''}</div>
        ${blocks.map((b) => `<div class="p-tb-block is-${b.tone || 'accent'}" data-part="block:${b.id}" style="--a:${b.from};--b:${b.to}">${b.text ? `<span>${b.text}</span>` : ''}</div>`).join('')}
        ${limit != null ? '<i class="p-tb-limit" data-part="limit"></i>' : ''}
        ${marks.map((k) => `<span class="p-tb-tick" data-part="tick:${k}" style="--k:${k}"><i></i>${k}${unit ? ` ${unit}` : ''}</span>`).join('')}
      </div>`);
      const bar = withParts(place(el, parent, { x, y, w }));
      bar.xOf = (v) => x + (v / max) * w;
      return bar;
    },

    /**
     * 钟：圆表盘，时针分针跟着一个数走。
     * 走时间：tl.to(clock, { '--min': 9 * 60 + 90, duration: 1.2 }, 时间) ——从零点数起的分钟数，时针会自己跟上
     * hour、minute：一开始几点几分；size：直径
     * arc：true 时从开始的那一刻起，分针扫过的地方留下一片颜色（演“过去了多久”，最多一圈）；arcTone：accent / bad / good / warn
     * 部位：'face' 表盘，'hour' 时针，'minute' 分针，'arc' 扫过的那片
     */
    clock(parent, { x, y, size = 280, hour = 9, minute = 0, arc = false, arcTone = 'accent' } = {}) {
      const m = hour * 60 + minute;
      const dots = Array.from({ length: 12 }, (_, i) => `<i class="p-ck-dot${i % 3 ? '' : ' is-main'}" style="--i:${i}"></i>`).join('');
      const el = html(`<div class="p-clock" style="--min:${m};--from:${m};--size:${size}px">
        <div class="p-ck-face" data-part="face">${arc ? `<div class="p-ck-arc is-${arcTone}" data-part="arc"></div>` : ''}${dots}</div>
        <i class="p-ck-hour" data-part="hour"></i><i class="p-ck-minute" data-part="minute"></i><i class="p-ck-pin"></i>
      </div>`);
      return withParts(place(el, parent, { x, y, w: size, h: size }));
    },

    /**
     * 月历：一个月一页，每天一格。
     * year、month：哪年哪月（星期几自动排对，周一在最左）；title：默认“12 月”
     * marks：{ 5: '交稿', 20: '上线' }：这几天格子里写字（最多 4 个字）
     * 部位：'title' 月份，'grid' 日子区，'day:5' 5 号那一格，'mark:5' 5 号里写的字
     * 一天天划过去：对 'day:1'、'day:2'……依次加动作；翻到下个月：旧的一页往上翻走，下面露出另一张 calendar
     */
    calendar(parent, { x, y, w = 760, year = 2026, month = 12, title = null, marks = {} } = {}) {
      const days = new Date(year, month, 0).getDate();
      const lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
      const bad = Object.keys(marks).find((d) => !(d >= 1 && d <= days));
      if (bad != null) throw new Error(`[Props.calendar] ${year} 年 ${month} 月没有 ${bad} 号`);
      const cell = (d) => `<div class="p-cal-day" data-part="day:${d}"><b>${d}</b>${marks[d] ? `<span data-part="mark:${d}">${marks[d]}</span>` : ''}</div>`;
      const el = html(`<div class="p-calendar" style="--cw:${w}px">
        <div class="p-cal-head"><span data-part="title">${title ?? `${month} 月`}</span><i></i><i></i></div>
        <div class="p-cal-week" data-cm-ui>${['一', '二', '三', '四', '五', '六', '日'].map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="p-cal-grid" data-cm-ui data-part="grid">${'<i></i>'.repeat(lead)}${Array.from({ length: days }, (_, i) => cell(i + 1)).join('')}</div>
      </div>`);
      return withParts(place(el, parent, { x, y, w }));
    },

    /**
     * 人（半身，正面）：台词里有人在做事、在听、在累的时候用；几个人并排时换 look 和 shirt 分得开。
     * name：写在下面的名字或身份（用角色名，不用真人姓名）；h：高度（含名字）
     * look：0–3 四种发型；shirt：衣服颜色 accent / good / warn / mute / ink
     * 让人有反应，动它的部位（中心点已经设好，直接转、移就行）：
     *   低下头（累了、看手机）：tl.to(p.get('head'), { y: 14, duration: 0.5 }, 时间)，同时 tl.to(p.get('face'), { y: 10, duration: 0.5 }, 时间)
     *   闭眼、困了：tl.to(p.get('eyes'), { scaleY: 0.12, duration: 0.2 }, 时间)
     *   举手：tl.to(p.get('arm'), { y: -190, duration: 0.45, ease: 'back.out(1.4)' }, 时间)，手一开始藏在下沿以下，看不见；人做得多大都写 -190，不用换算
     *   转头看旁边：tl.to(p.get('face'), { x: 9, duration: 0.3 }, 时间)
     * 部位：'head' 整个头，'face' 五官，'eyes' 眼睛，'body' 身体，'arm' 举起来的手，'name' 名字
     */
    person(parent, { x, y, h = 320, name = '', look = 0, shirt = 'accent' } = {}) {
      const HAIR = [
        '<path d="M56 74c-4-34 16-54 45-54s48 19 44 54c-6-14-14-21-20-26-16 9-42 11-58 6-5 5-9 11-11 20z"/>',
        '<path d="M54 118c-10-60 8-98 46-98s57 38 47 98c-6 4-14 4-18 0 4-22 3-42-4-58-14 6-36 7-50 0-7 16-8 36-3 58-4 4-12 4-18 0z"/>',
        '<path d="M57 70c-6-28 10-50 38-52 30-3 54 16 49 52-3-10-8-16-13-19-14-10-44-16-60-2-7 5-11 12-14 21z"/><circle cx="101" cy="14" r="15"/>',
        '<path d="M57 66c0-28 18-44 44-44s43 16 43 44c-8-12-20-17-43-17s-36 5-44 17z"/>',
      ];
      const SKIN = ['#F2C9A8', '#EFC2A0', '#F5D0B2', '#E3B08A'];
      const k = ((look % 4) + 4) % 4;
      const el = html(`<div class="p-person is-${shirt}" style="--ph:${h}px">
        <svg viewBox="0 0 200 224" aria-hidden="true">
          <g class="p-ps-arm" data-part="arm"><rect x="149" y="262" width="34" height="190" rx="17" class="p-ps-shirt"/><circle cx="166" cy="254" r="19" fill="${SKIN[k]}"/></g>
          <g data-part="body"><path fill="${SKIN[k]}" class="p-ps-neck" d="M84 112h32v40c-6 12-26 12-32 0z"/><path class="p-ps-shirt" d="M14 224c0-46 26-70 62-76l24 14 24-14c36 6 62 30 62 76z"/><path class="p-ps-collar" d="M76 148l24 30 24-30-24 14z"/></g>
          <g class="p-ps-head" data-part="head"><rect x="58" y="34" width="84" height="98" rx="41" fill="${SKIN[k]}"/>
            <g data-part="face"><g class="p-ps-eyes" data-part="eyes"><circle cx="84" cy="86" r="5"/><circle cx="116" cy="86" r="5"/></g><path class="p-ps-mouth" d="M90 108q10 7 20 0"/></g>
            <g class="p-ps-hair is-${k}">${HAIR[k]}</g></g>
        </svg>${name ? `<div class="p-ps-name" data-part="name">${name}</div>` : ''}
      </div>`);
      const p = withParts(place(el, parent, { x, y }));
      // 眼睛绕自己的中线眯，头绕脖子根动（SVG 里的中心点要交给 gsap 记，用 CSS 设会算两遍、东西飞走）
      gsap.set(p.get('eyes'), { svgOrigin: '100 86' });
      gsap.set(p.get('head'), { svgOrigin: '100 138' });
      return p;
    },

    /**
     * 取道具的部位：Props.part(道具, '名字')，或道具自带的 道具.get('名字')。
     * 名字写错时报错并列出这个道具有哪些部位。
     * （方法不叫 part：DOM 元素自带 part 属性，赋值会被浏览器吞掉）
     */
    part(root, name) {
      const hit = root.querySelector(`[data-part="${CSS.escape(name)}"]`);
      if (hit) return hit;
      const all = Array.from(root.querySelectorAll('[data-part]')).map((e) => e.dataset.part);
      throw new Error(`[props] 道具 ${CM.describe(root)} 没有部位「${name}」。可用的部位：${all.join('、')}`);
    },
  };

  // 给道具元素挂上 .get(名字) 方法
  function withParts(el) {
    el.get = (name) => Props.part(el, name);
    return el;
  }

  window.Props = Props;
})();
