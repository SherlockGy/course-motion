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
    /** 表格文件。rows: [[列1, 列2, 列3], ...]；cols: 表头 */
    sheet(parent, { x, y, w, title = '客户名单', file = 'xlsx', cols = ['姓名', '电话', '公司'], rows = [], iconName = 'file-spreadsheet' } = {}) {
      rows.forEach((r, i) => {
        if (r.length !== cols.length) throw new Error(`[Props.sheet] 第 ${i + 1} 行有 ${r.length} 格，表头有 ${cols.length} 列：每行的格数要和表头一样`);
      });
      // 列宽：3 列沿用原来的比例；其他列数第一列略宽、其余等分
      const tpl = cols.length === 3 ? '' : `--sheet-cols: 1.3fr repeat(${cols.length - 1}, minmax(0, 1fr));`;
      const el = html(`<div class="p-card p-sheet" style="${tpl}">
        <div class="p-sheet-head">${icon(iconName)}<span class="p-sheet-title" data-cm-read>${title}</span><span class="p-sheet-file" data-cm-ui>${file}</span></div>
        <div class="p-sheet-grid" data-cm-ui>
          <div class="p-sheet-row is-head">${cols.map((c) => `<span>${c}</span>`).join('')}</div>
          ${rows.map((r) => `<div class="p-sheet-row"><i class="sel"></i>${r.map((c, i) => `<span class="${i > 0 ? 'num' : ''}">${c}</span>`).join('')}</div>`).join('')}
        </div></div>`);
      return place(el, parent, { x, y, w });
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

    /** 现场标注：结论写在物件旁边。tone: bad / good / mute */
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
