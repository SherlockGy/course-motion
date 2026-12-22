// 审片页：看一个视频工程，按台词在画面上标意见，交给 agent
//   数据：/api/project?p=<登记号>（分镜表、成片、以前交过的意见），台词时间从工程页面本身的 __cm.info() 读
//   画面两种：成片（out/video.mp4，有声音）；实时画面（工程页面按时间逐帧定位，改完不用渲染就能看，没有声音）
//   意见先存在浏览器里（刷新不丢），点“交给 agent”才写进工程的 审片意见.md
//   上次交过意见、之后 agent 又改过工程：右栏顶上列出上次的每条，用户逐条点“改好了/没改好”
//   页面开着时 agent 改了工程或重新渲染：顶上提示刷新
(function () {
  const logPrefix = '[review 审片页]';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FPS = 60;
  const W = 1920;
  const H = 1080;
  // 分镜表里给用户看的列，按这个顺序；“台词”已经在上面，“看过的样片”用下面的样片代替
  const PLAN_COLS = ['观众要得到什么', '谁做了什么', '什么变了', '画面变化', '用了什么（路径）', '焦点和镜头', '屏上的字', '卡点词', '载体', '为什么'];
  const SKIP_COLS = ['台词', '看过的样片'];
  // 照原样显示的列（是屏幕上真要出现的字）；路径列里的“标本”“原样参考”这些是写给 agent 的说法，换成大白话
  const LITERAL_COLS = ['屏上的字', '卡点词'];
  const PATH_COL = '用了什么（路径）';

  const id = new URLSearchParams(location.search).get('p') || '';
  const KEY = 'cm-review:' + id; // 草稿存在浏览器里的键

  // 只看其中几句（agent 先做了一小块给用户看）：地址里的 only=L03-L04；读到台词时间后算出 part { from, to, ids }
  const only = new URLSearchParams(location.search).get('only') || '';
  let part = null;

  let P = null; // 工程数据
  let info = null; // 工程页面的 __cm.info()：台词、时长
  let mode = 'live';
  let t = 0;
  let playing = false;
  let rate = 1;
  let clock = null; // 实时画面播放用的时钟 { t0, base }
  // 草稿：意见、这句可以、选的方案、整体意见、上次意见的复查（of 是上次那段的标题），
  //   还有没点“记下”的：画面视图那句（note，记在 anchor 那一刻）、分镜卡片里各句写了一半的（boardNotes）
  //   anchor：开始写或在画面上点位置时定下 { t, beat, x?, y? }，之后拖进度、切句都不变，记下时用它
  const emptyDraft = () => ({ items: [], ok: [], overall: '', picks: {}, recheck: { of: null, marks: {}, at: {} }, note: '', anchor: null, boardNotes: {} });
  let draft = emptyDraft();
  let anchor = null; // 正在写的这条意见记在哪一刻（见上面 anchor 的说明）
  let lastBeat = null;

  const vid = $('vid');
  const live = $('live');
  const frame = $('frame');

  // ---------- 小工具 ----------
  function toast(msg, ms = 1800) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.h);
    toast.h = setTimeout(() => (el.hidden = true), ms);
  }
  function banner(html, kind = '') {
    const b = $('banner');
    b.className = 'rv-banner' + (kind ? ' ' + kind : '');
    b.innerHTML = html;
    b.hidden = !html;
  }
  const fmt = (x) => (+x).toFixed(2);
  const pad = (n) => String(n).padStart(2, '0');
  const clockText = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const where = (x, y) => {
    const col = x < 640 ? '左' : x < 1280 ? '中' : '右';
    const row = y < 360 ? '上' : y < 720 ? '中' : '下';
    if (col === '中' && row === '中') return '正中';
    if (col === '中') return row === '上' ? '上方正中' : '下方正中';
    if (row === '中') return col === '左' ? '左边' : '右边';
    return col + row;
  };
  const duration = () => (mode === 'video' && vid.duration ? vid.duration : info ? info.duration : vid.duration || 0);
  const beats = () => (info ? info.beats : []);
  let view = 'stage'; // 'board' 分镜视图，'stage' 画面视图
  // 某个时刻属于哪句台词：从这句开始到下一句开始之前（句间的空隙算上一句）
  function beatAt(x) {
    const bs = beats();
    if (!bs.length) return null;
    let cur = bs[0];
    for (const b of bs) if (x >= b.start - 0.0005) cur = b;
    return cur;
  }
  const startOf = (bid) => { const b = beats().find((x) => x.id === bid); return b ? b.start : 0; };
  const when = (i) => (i.on === 'board' ? startOf(i.beat) : i.t);
  const sorted = () => draft.items.slice().sort((a, b) => when(a) - when(b));
  // 画面上的意见按时间排，编号 1、2、3……（和交上去的文件、cm feedback 的位置图一致；对分镜的意见不编号）
  const frameItems = () => draft.items.filter((i) => i.on !== 'board').sort((a, b) => a.t - b.t);
  let loaded = false; // 草稿读进来之前不往浏览器里写（否则读工程失败时打几个字，会用空草稿盖掉存着的）
  function save() {
    if (!loaded) return;
    try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch (e) { console.error(`${logPrefix}[p=${id}] 草稿存不进浏览器：${e.message}`); }
    updateCount();
  }
  // 右上角的数目和“交给 agent”能不能点：写了没点“记下”的也让点，交的时候会先问一句
  function updateCount() {
    const n = draft.items.length + draft.ok.length + Object.keys(draft.picks).length + (draft.overall.trim() ? 1 : 0) + Object.keys(draft.recheck.marks).length;
    $('count').textContent = n;
    $('submit').disabled = n === 0 && !dangling().length;
  }

  // ---------- 画面大小：按左栏等比缩放 1920×1080 ----------
  const box = $('stagebox');
  function fit() {
    const s = Math.min((box.clientWidth - 24) / W, (box.clientHeight - 24) / H);
    frame.style.width = W * s + 'px';
    frame.style.height = H * s + 'px';
    live.style.transform = `scale(${s})`;
  }
  new ResizeObserver(fit).observe(box);

  // ---------- 播放：成片用 video；实时画面用工程页面的 __cm.seek ----------
  let busy = false;
  let want = null;
  async function seekLive(x) {
    want = x;
    if (busy) return;
    busy = true;
    try {
      while (want != null) {
        const y = want;
        want = null;
        await live.contentWindow.__cm.seek(y);
      }
    } catch (e) {
      console.error(`${logPrefix}[p=${id}] 实时画面定位出错：${e.message}`);
    } finally {
      busy = false;
    }
  }
  function setT(x) {
    t = Math.max(0, Math.min(duration() - 0.001, x));
    if (mode === 'video') vid.currentTime = t;
    else if (info) seekLive(t);
    if (clock) clock = { t0: performance.now(), base: t };
  }
  function play() {
    if (playing) return;
    if (t >= duration() - 0.05) setT(0);
    // 只看一小块：停在这块末尾时再点播放，从这块开头重放
    if (part && Math.abs(t - part.to) < 0.1) setT(part.from);
    stopAt = part && t < part.to ? part.to : null;
    playing = true;
    if (!note.value.trim()) setAnchor(null);
    if (mode === 'video') vid.play().catch((e) => { console.error(`${logPrefix} 成片播放失败：${e.message}`); playing = false; });
    else clock = { t0: performance.now(), base: t };
  }
  function pause() {
    playing = false;
    clock = null;
    if (mode === 'video') vid.pause();
  }
  let stopAt = null; // 这次播放到哪一刻自己停（只看一小块时）
  const toggle = () => (playing ? pause() : play());
  vid.addEventListener('ended', () => { playing = false; });

  function setMode(m) {
    if (m === 'video' && !P.video) return;
    const was = playing;
    pause();
    mode = m;
    frame.dataset.mode = m;
    vid.hidden = m !== 'video';
    $('src').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    vid.playbackRate = rate;
    const mute = $('ctrl').querySelector('[data-a="mute"]');
    mute.disabled = m !== 'video';
    mute.textContent = m !== 'video' ? '没有声音' : vid.muted ? '声音 关' : '声音 开';
    setT(t);
    if (was) play();
  }

  // 每一帧：走时钟、更新时间、时间轴、这句台词、位置标记
  function tick() {
    if (playing && mode === 'live' && clock) {
      t = clock.base + ((performance.now() - clock.t0) / 1000) * rate;
      if (t >= duration()) { t = duration() - 0.001; pause(); }
      seekLive(t);
    }
    if (mode === 'video') t = vid.currentTime;
    if (playing && stopAt != null && t >= stopAt) { pause(); setT(stopAt - 0.02); }
    $('tm').textContent = `${fmt(t)} / ${fmt(duration())} s`;
    $('ctrl').querySelector('[data-a="play"]').textContent = playing ? '❚❚' : '▶';
    frame.classList.toggle('paused', !playing);
    $('hint').hidden = playing || hasPin() || !info;
    // 开头还没到第一句（画面多半是空的）：提示先播放
    const first = beats()[0];
    const hint = first && t < first.start - 0.05 ? '按 ▶ 或空格播放；也可以点下面的句子跳过去' : '点画面上有问题的地方，标出位置';
    if ($('hint').textContent !== hint) $('hint').textContent = hint;
    const d = duration();
    const head = $('tlin').querySelector('.rv-head');
    if (d && head) head.style.left = (t / d) * 100 + '%';
    const b = beatAt(t);
    if ((b && b.id) !== lastBeat) {
      lastBeat = b && b.id;
      drawBeat();
      drawTimeline();
      if (!document.querySelector('.rv-r').contains(document.activeElement)) document.querySelector('.rv-r').scrollTop = 0;
    }
    drawPins();
    drawWhere(b);
    requestAnimationFrame(tick);
  }

  // ---------- 时间轴 ----------
  function drawTimeline() {
    const d = duration();
    const el = $('tlin');
    if (!d) return;
    const has = new Set(draft.items.map((i) => i.beat));
    const segs = beats().map((b) => `<div class="rv-seg${b.id === lastBeat ? ' on' : ''}${draft.ok.includes(b.id) ? ' ok' : ''}${has.has(b.id) ? ' has' : ''}${part && !part.ids.includes(b.id) ? ' off' : ''}" data-t="${b.start}" style="left:${(b.start / d) * 100}%;width:calc(${((b.end - b.start) / d) * 100}% - 2px)" title="${esc(b.id + ' ' + b.text)}"><b>${esc(b.id)}</b>${esc(b.text)}</div>`).join('');
    const dots = sorted().filter((i) => i.on !== 'board').map((i) => `<div class="rv-dot" style="left:${(i.t / d) * 100}%" title="${esc(fmt(i.t) + ' 秒：' + i.text)}"></div>`).join('');
    const olds = lastItems().filter((i) => i.on !== 'board').map((i) => `<div class="rv-dot old" style="left:${(oldT(i) / d) * 100}%" title="${esc('上次 ' + i.n + '：' + i.text)}"></div>`).join('');
    el.innerHTML = segs + olds + dots + '<div class="rv-head"></div>';
  }
  $('tlin').addEventListener('click', (e) => {
    const seg = e.target.closest('.rv-seg');
    const r = $('tlin').getBoundingClientRect();
    // 点台词那一段的名字：跳到这句开头；点别处：跳到点的位置
    const x = seg && e.clientY - r.top < 30 ? +seg.dataset.t : ((e.clientX - r.left) / r.width) * duration();
    pause();
    setT(x);
  });

  // ---------- 右栏：这句台词、分镜要做到的 ----------
  // 分镜表里这句的几行（同一句写了几个方案时有几行）
  const rowsOf = (bid) => (P.design ? P.design.rows.filter((r) => r.beat === bid) : []);
  // 这句写了几个方案（台词格里写着“方案A”“方案B”）
  const multiOf = (bid) => rowsOf(bid).filter((r) => r.option).length > 1;
  const confirmed = () => !!(P.design && /已确认/.test(P.design.state || ''));
  // 分镜表是写给 agent 的说法，给用户看时换成大白话：列名、库条目的英文 id、路径的说法
  const COL_LABEL = { 观众要得到什么: '观众要看懂什么', 谁做了什么: '画面上谁做了什么', 什么变了: '什么变了', 画面变化: '画面怎么变', '用了什么（路径）': '参考的手法', 焦点和镜头: '焦点和镜头', 屏上的字: '屏幕上的字', 卡点词: '动作对准哪个词', 载体: '信息放在什么东西上', 为什么: '为什么这样' };
  function plain(text, col) {
    let x = String(text || '');
    if (LITERAL_COLS.includes(col)) return x;
    for (const l of P.library) if (l.title) x = x.split(l.id).join(`“${l.title.split('：')[0]}”`);
    if (col !== PATH_COL) return x;
    return x.replace(/(标本|组合示例)\s*/g, '样片 ').replace(/（原样参考）/g, '（照它的手法做）').replace(/（参考修改）/g, '（参考它，改一改）').replace(/（原创）/g, '（自己设计）');
  }
  // 这句分镜：每个方案一组“列名—内容”；几个方案时每个一个“选这个”
  function planHtml(bid) {
    const rows = rowsOf(bid);
    if (!rows.length) return `<h4>分镜：这句要做到的</h4><div class="none">${P.design ? '分镜表里没有这句' : '工程里还没有 设计说明.md'}</div>`;
    const dl = (r) => {
      const cols = [...PLAN_COLS.filter((c) => c in r.cols), ...Object.keys(r.cols).filter((c) => !PLAN_COLS.includes(c) && !SKIP_COLS.includes(c))];
      return `<dl>${cols.filter((c) => r.cols[c] && r.cols[c] !== '—').map((c) => `<dt>${esc(COL_LABEL[c] || c.replace(/（.*?）/, ''))}</dt><dd>${esc(plain(r.cols[c], c))}</dd>`).join('')}</dl>`;
    };
    const picked = draft.picks[bid];
    const multi = multiOf(bid);
    // 分镜已确认还留着几个方案：不让再选（agent 该删没删），只说明
    const canPick = multi && !confirmed();
    const optHead = (r) => (rows.length > 1 || r.option
      ? `<div class="opt"><span>${r.option ? '方案 ' + esc(r.option) : esc(r.cols['台词'])}</span>${canPick && r.option ? `<button data-pick="${esc(r.option)}" data-beat="${esc(bid)}" class="${picked === r.option ? 'on' : ''}">${picked === r.option ? '✓ 选了这个' : '选这个'}</button>` : ''}</div>`
      : '');
    const head = canPick ? '（有几个方案，选一个）' : multi ? '（分镜表里还写着几个方案，没标做的是哪个；看画面，有疑问写意见）' : '';
    return `<h4>分镜：这句要做到的${head}</h4>
      ${rows.map((r) => `<div class="optbox${picked && r.option && picked !== r.option ? ' dim' : ''}">${optHead(r)}${dl(r)}</div>`).join('')}`;
  }
  // 这句分镜提到的库里的样片
  //   几个方案时标明是哪个方案参考的；说明是别的视频里的手法，不是这个视频的样子
  function refsHtml(bid) {
    const refs = [];
    for (const r of rowsOf(bid)) for (const x of r.refs || []) if (!refs.some((f) => f.id === x)) refs.push({ id: x, option: r.option });
    const multi = multiOf(bid);
    const list = refs.map((f) => ({ ...f, l: P.library.find((l) => l.id === f.id) })).filter((f) => f.l);
    return list.length ? `<div class="rv-refs"><div class="rv-refnote">参考样片：别的视频里的手法，不是这个视频的样子。鼠标停上去播放，点一下放大看</div>${list.map(({ l, option }) => `<a class="rv-ref" href="/#lib/${esc(l.id)}" target="_blank" title="在动效库里看：${esc(l.title)}">${l.video ? `<video muted playsinline preload="metadata" src="${esc(l.video)}"></video>` : ''}<span>${multi && option ? `方案 ${esc(option)} 参考：` : '参考：'}${esc(l.title || l.id)}</span></a>`).join('')}</div>` : '';
  }
  // 参考样片：平时停在后半段，鼠标停上去从头播
  function bindRefs(root) {
    root.querySelectorAll('.rv-ref').forEach((a) => {
      const v = a.querySelector('video');
      if (!v) return;
      v.addEventListener('loadedmetadata', () => { v.currentTime = v.duration * 0.62; }, { once: true });
      a.addEventListener('mouseenter', () => { v.currentTime = 0; v.play().catch(() => {}); });
      a.addEventListener('mouseleave', () => { v.pause(); if (v.duration) v.currentTime = v.duration * 0.62; });
      // 点一下：在这页放大播放，带进度条能拖（动效库那页是给开发看的）；中键、⌘点照样新开动效库
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        const ov = $('overlay');
        ov.innerHTML = `<div class="rv-done rv-player"><h3>${esc(a.querySelector('span').textContent)}</h3>
          <video controls autoplay muted playsinline src="${esc(v.getAttribute('src'))}"></video>
          <p class="small">别的视频里的手法，不是这个视频的样子</p>
          <div class="rv-row"><button class="rv-btn" id="refclose">关掉</button></div></div>`;
        ov.hidden = false;
        $('refclose').addEventListener('click', () => { ov.hidden = true; ov.innerHTML = ''; });
      });
    });
  }
  // 刚交过、agent 还没改：那一段交的选择和“可以”
  const sent = () => (P && P.feedback && P.feedback.last && !P.feedback.worked ? P.feedback.last : null);
  function sentHtml(bid) {
    const s = sent();
    if (!s) return '';
    const what = [...(s.picks[bid] ? [`选了方案 ${esc(s.picks[bid])}`] : []), ...(s.ok.includes(bid) ? ['这句可以'] : []), ...(s.board.some((b) => b.beat === bid) || s.frame.some((f) => f.beat === bid) ? ['提了意见'] : [])];
    return what.length ? `<div class="rv-sent">已交给 agent：${what.join('、')}</div>` : '';
  }
  const okBtn = (bid) => `<button class="rv-okbtn${draft.ok.includes(bid) ? ' on' : ''}" data-ok="${esc(bid)}" title="这句看过了、没问题">${draft.ok.includes(bid) ? '✓ 这句可以' : '这句可以'}</button>`;

  function drawBeat() {
    const b = beatAt(t);
    if (!b) {
      $('beat').innerHTML = '<div class="rv-empty">读不到台词时间：工程页面没打开（看上面的提示）</div>';
      $('plan').innerHTML = '';
      return;
    }
    $('beat').innerHTML = `<div class="id"><b>${esc(b.id)}</b><span>${fmt(b.start)}–${fmt(b.end)} 秒</span></div>
      <div class="text">${esc(b.text)}</div>${okBtn(b.id)}${sentHtml(b.id)}`;
    $('plan').innerHTML = planHtml(b.id) + refsHtml(b.id);
    bindRefs($('plan'));
  }

  // ---------- 分镜视图：每句一张卡片 ----------
  function drawBoard() {
    const bs = beatList();
    const mine = (bid) => sorted().filter((i) => i.beat === bid);
    $('board').innerHTML = bs.length
      ? bs.map((b) => `<div class="rv-card${draft.ok.includes(b.id) ? ' okd' : ''}" data-card="${esc(b.id)}">
          <div>
            <div class="id"><b>${esc(b.id)}</b>${b.start != null ? `<span>${fmt(b.start)}–${fmt(b.end)} 秒</span>` : ''}</div>
            <div class="text">${esc(b.text)}</div>${sentHtml(b.id)}
            <div class="rv-plan">${planHtml(b.id)}</div>
            <div class="acts">${okBtn(b.id)}<textarea data-for="${esc(b.id)}" rows="2" maxlength="2000" placeholder="对这句的意见，写完点“记下”（或 ⌘/Ctrl+Enter）">${esc(draft.boardNotes[b.id] || '')}</textarea><button class="rv-btn" data-add="${esc(b.id)}">记下</button></div>
            ${mine(b.id).length ? `<div class="mine">${mine(b.id).map((i) => `<div>${esc(i.text)}</div>`).join('')}</div>` : ''}
            ${lastItems().filter((i) => i.on === 'board' && i.beat === b.id).map(rcRow).join('')}
          </div>
          <div>${refsHtml(b.id) || '<div class="rv-empty">这句分镜没提到库里的样片</div>'}</div>
        </div>`).join('')
      : '<div class="rv-empty">读不到台词：beats.json 和分镜表都没有</div>';
    bindRefs($('board'));
  }
  // 台词列表：工程页面打得开就用它算好的时间；打不开时退回分镜表里的台词（没有时间）
  function beatList() {
    if (info) return info.beats;
    const seen = new Map();
    for (const r of P.design ? P.design.rows : []) if (!seen.has(r.beat)) seen.set(r.beat, { id: r.beat, text: (r.cols['台词'] || '').replace(/^[A-Za-z]+\d+\s*(方案\s*\S)?\s*/, ''), start: null, end: null });
    return [...seen.values()];
  }
  function addBoardItem(bid, quiet) {
    const text = String(draft.boardNotes[bid] || '').trim();
    if (!text) return;
    draft.items.push({ on: 'board', beat: bid, text });
    delete draft.boardNotes[bid];
    save();
    redraw();
    if (!quiet) toast('记下了。都看完后点右上角“交给 agent”');
  }
  // 点过的按钮不留焦点：否则之后按空格播放，会把这个按钮再按一次（例如把“这句可以”又取消掉）
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) btn.blur();
  });
  // 两个视图和右栏里的按钮都在这里接：这句可以、选方案、记下
  document.addEventListener('click', (e) => {
    const ok = e.target.closest('[data-ok]');
    if (ok) {
      const bid = ok.dataset.ok;
      if (!draft.ok.includes(bid) && multiOf(bid) && !confirmed() && !draft.picks[bid]) {
        toast('这句有几个方案：先点“选这个”选一个，再点“这句可以”');
        document.querySelectorAll(`[data-pick][data-beat="${CSS.escape(bid)}"]`).forEach((b) => { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); });
        return;
      }
      const adding = !draft.ok.includes(bid);
      draft.ok = adding ? [...draft.ok, bid] : draft.ok.filter((x) => x !== bid);
      save();
      redraw();
      if (adding && draft.items.some((i) => i.beat === bid)) toast('这句也记了意见：agent 只改意见说的那处，这句别的不动');
      return;
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const { beat: bid, pick: o } = pick.dataset;
      if (draft.picks[bid] === o) delete draft.picks[bid];
      else draft.picks[bid] = o;
      save();
      redraw();
      return;
    }
    const add = e.target.closest('[data-add]');
    if (add) { addBoardItem(add.dataset.add); return; }
    const rc = e.target.closest('[data-rc]');
    if (rc) {
      // 再点一次同一个就是取消
      const { rc: key, mark } = rc.dataset;
      const was = draft.recheck.marks[key];
      const it0 = lastItems().find((i) => i.key === key);
      draft.recheck.of = P.feedback.last.title;
      draft.recheck.at = draft.recheck.at || {};
      if (was === mark) { delete draft.recheck.marks[key]; delete draft.recheck.at[key]; }
      else {
        draft.recheck.marks[key] = mark;
        // 画面上的那几条：记下这次去看的那一刻（agent 改了台词时长时是那句的新开头）和看的是成片还是实时画面
        if (it0 && it0.on !== 'board') draft.recheck.at[key] = { t: +fmt(oldT(it0)), src: mode };
      }
      save();
      redraw();
      if (mark === 'no' && was !== 'no') {
        const it = lastItems().find((i) => i.key === key);
        goOld(it);
        if (it && it.on === 'board') {
          const ta = $('board').querySelector(`textarea[data-for="${CSS.escape(it.beat)}"]`);
          if (ta) { ta.placeholder = '上次这条没改好：哪里还不对，写一句点“记下”（可不写）'; ta.focus({ preventScroll: true }); }
        } else if (it && !note.value.trim()) {
          note.placeholder = '上次这条没改好：哪里还不对，写一句点“记下”（可不写，不写也会重新交给 agent）';
          note.focus({ preventScroll: true });
        }
      }
      return;
    }
    const go = e.target.closest('[data-rcgo]');
    if (go) goOld(lastItems().find((i) => i.key === go.dataset.rcgo));
  });
  $('board').addEventListener('input', (e) => {
    const ta = e.target.closest('textarea[data-for]');
    if (!ta) return;
    if (ta.value.trim()) draft.boardNotes[ta.dataset.for] = ta.value;
    else delete draft.boardNotes[ta.dataset.for];
    save();
  });
  $('board').addEventListener('keydown', (e) => {
    const ta = e.target.closest('textarea[data-for]');
    if (ta && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addBoardItem(ta.dataset.for); }
  });
  // 意见、可以、选方案变了：两个视图、右栏、时间轴一起重画（分镜视图保住滚动位置）
  function redraw() {
    const y = $('board').scrollTop;
    drawRecheck();
    drawItems();
    drawTimeline();
    drawBeat();
    if (view === 'board') { drawBoard(); $('board').scrollTop = y; }
  }

  function setView(v) {
    view = v;
    pause();
    document.querySelector('.rv-l').classList.toggle('board', v === 'board');
    document.querySelector('.rv-r').classList.toggle('board', v === 'board');
    $('board').hidden = v !== 'board';
    $('src').hidden = v === 'board';
    $('view').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    if (v === 'board') drawBoard();
    else { fit(); drawBeat(); }
    drawItems();
  }
  $('view').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });

  // ---------- 画面上的位置标记 ----------
  function drawPins() {
    const near = frameItems().map((i, k) => ({ ...i, n: k + 1 })).filter((i) => i.x != null && Math.abs(i.t - t) < 0.6);
    const olds = lastItems().filter((i) => i.on !== 'board' && i.x != null && Math.abs(oldT(i) - t) < 0.6);
    const html = olds.map((i) => `<div class="rv-pin old" data-n="上次 ${i.n}" style="left:${(i.x / W) * 100}%;top:${(i.y / H) * 100}%"></div>`).join('')
      + near.map((i) => `<div class="rv-pin" data-n="${i.n}" style="left:${(i.x / W) * 100}%;top:${(i.y / H) * 100}%"></div>`).join('')
      + (hasPin() && Math.abs(anchor.t - t) < 0.6 ? `<div class="rv-pin pending" data-n="${frameItems().length + 1}" style="left:${(anchor.x / W) * 100}%;top:${(anchor.y / H) * 100}%"></div>` : '');
    const el = $('pins');
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  $('pins').addEventListener('click', (e) => {
    // 播放中点画面：先停下；停着点画面：在点的地方标位置
    if (playing) { pause(); return; }
    const r = frame.getBoundingClientRect();
    const b = beatAt(t);
    // 点位置就把这条意见定在这一刻、这个位置（写了一半的字留着）
    setAnchor({ t: +fmt(t), beat: b ? b.id : null, src: mode, x: Math.round(((e.clientX - r.left) / r.width) * W), y: Math.round(((e.clientY - r.top) / r.height) * H) });
    $('notebox').scrollIntoView({ block: 'nearest' });
    $('note').focus();
  });

  // ---------- 记意见 ----------
  const note = $('note');
  const NOTE_TIP = note.placeholder;
  note.addEventListener('focus', pause);
  note.addEventListener('blur', () => { if (!note.value.trim()) note.placeholder = NOTE_TIP; });
  const hasPin = () => !!(anchor && anchor.x != null);
  // 定下或清掉这条意见的时刻和位置，右栏的说明跟着变
  function setAnchor(a) {
    anchor = a;
    draft.anchor = a;
    $('pinstate').textContent = hasPin() ? `已标位置：画面${where(anchor.x, anchor.y)} · Esc 取消位置` : '还没标位置（可以不标）';
    save();
  }
  note.addEventListener('input', () => {
    $('add').disabled = !note.value.trim();
    draft.note = note.value;
    // 开始写时定下这一刻；字删光了、也没标位置，就不再定着
    if (note.value.trim() && !anchor) { const b = beatAt(t); setAnchor({ t: +fmt(t), beat: b ? b.id : null, src: mode }); }
    else if (!note.value.trim() && anchor && !hasPin()) setAnchor(null);
    save();
  });
  // 这条意见记在哪：写着写着拖了进度或切了句，标出“不是现在这一刻”，点一下回去
  let whereHtml = '';
  function drawWhere(b) {
    const html = anchor
      ? `记在 ${fmt(anchor.t)} 秒${anchor.beat ? ' · ' + esc(anchor.beat) : ''}${Math.abs(anchor.t - t) > 0.05 ? ' <button class="rv-back" id="backto">不是现在这一刻，回去</button>' : ''}`
      : `${fmt(t)} 秒${b ? ' · ' + esc(b.id) : ''}`;
    if (html !== whereHtml) { $('notewhere').innerHTML = html; whereHtml = html; }
  }
  $('notewhere').addEventListener('click', (e) => { if (e.target.closest('#backto') && anchor) { pause(); setT(anchor.t); } });
  function addItem(quiet) {
    const text = note.value.trim();
    if (!text) return;
    const a = anchor || { t: +fmt(t), beat: (beatAt(t) || {}).id || null };
    draft.items.push({ t: a.t, beat: a.beat, text, src: a.src || mode, ...(a.x != null ? { x: a.x, y: a.y } : {}) });
    note.value = '';
    draft.note = '';
    $('add').disabled = true;
    setAnchor(null);
    note.placeholder = NOTE_TIP;
    save();
    redraw();
    if (!quiet) toast('记下了。都看完后点右上角“交给 agent”');
  }
  $('add').addEventListener('click', () => addItem());
  function drawItems() {
    const list = sorted();
    const picks = Object.entries(draft.picks);
    const total = list.length + picks.length + draft.ok.length;
    $('itemcount').textContent = total ? `${total} 项` : '';
    const extra = (picks.length ? `<div class="rv-tag">选了：${picks.map(([b, o]) => `${esc(b)} 方案 ${esc(o)}`).join('、')}</div>` : '')
      + (draft.ok.length ? `<div class="rv-tag ok">这几句可以：${draft.ok.map(esc).join('、')}</div>` : '');
    const empty = view === 'board' ? '还没有。在每句下面写意见，点“记下”' : '还没有。暂停在有问题的地方，点画面标位置，写一句意见，点“记下”';
    const sec = P && P.feedback && P.feedback.sections && P.feedback.sections.at(-1);
    const past = sec ? `<div class="rv-past">${esc(sec.title.replace(/^审片意见 · /, ''))} 交过一次 <button id="seepast">看交过的</button></div>` : '';
    $('items').innerHTML = (list.length
      ? list.map((i) => `<div class="rv-item${i.on !== 'board' && Math.abs(i.t - t) < 0.6 ? ' cur' : ''}" data-k="${draft.items.indexOf(i)}">
          <span class="n${i.on === 'board' ? ' board' : i.x == null ? ' nopos' : ''}"${i.on === 'board' ? ' title="对分镜的意见"' : ''}>${i.on === 'board' ? '镜' : frameItems().indexOf(i) + 1}</span>
          <div><div class="meta">${i.on === 'board' ? esc(i.beat) + ' · 对分镜' : `${fmt(i.t)} 秒${i.beat ? ' · ' + esc(i.beat) : ''}${i.x != null ? ' · 画面' + where(i.x, i.y) : ''}`}</div><div class="txt">${esc(i.text)}</div></div>
          <button class="del" title="删掉这条">删</button></div>`).join('')
      : extra ? '' : `<div class="rv-empty">${empty}</div>`) + extra + (list.length ? '' : past);
  }
  $('items').addEventListener('click', (e) => {
    if (e.target.closest('#seepast')) { $('history').open = true; $('history').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const row = e.target.closest('.rv-item');
    if (!row) return;
    const k = +row.dataset.k;
    if (e.target.closest('.del')) {
      draft.items.splice(k, 1);
      save();
      redraw();
      return;
    }
    // 点一条意见：对分镜的回到分镜视图那句；对画面的回到画面视图那一刻
    const it = draft.items[k];
    if (it.on === 'board') {
      if (view !== 'board') setView('board');
      const card = $('board').querySelector(`[data-card="${CSS.escape(it.beat)}"]`);
      if (card) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (view === 'board') setView('stage');
    pause();
    setT(it.t);
    drawItems();
  });
  $('overall').addEventListener('input', (e) => { draft.overall = e.target.value; save(); });
  $('tooverall').addEventListener('click', () => { $('overallbox').scrollIntoView({ block: 'center', behavior: 'smooth' }); $('overall').focus({ preventScroll: true }); });

  // ---------- 交给 agent ----------
  // 写了字却没点“记下”的：画面视图那句、分镜卡片里的
  function dangling() {
    const out = [];
    if (note.value.trim()) out.push({ where: anchor ? `${fmt(anchor.t)} 秒${anchor.beat ? ' · ' + anchor.beat : ''}` : '画面', text: note.value.trim(), add: (q) => addItem(q) });
    for (const [bid, text] of Object.entries(draft.boardNotes)) if (String(text).trim()) out.push({ where: bid + ' · 对分镜', text: text.trim(), add: (q) => addBoardItem(bid, q) });
    return out;
  }
  $('submit').addEventListener('click', () => {
    const d = dangling();
    const unmarked = lastItems().filter((it) => !draft.recheck.marks[it.key]);
    if (!d.length && !unmarked.length) return submit();
    const ov = $('overlay');
    const parts = [];
    if (d.length) parts.push(`<h3>还有 ${d.length} 条写了没点“记下”</h3>${d.map((x) => `<p><b>${esc(x.where)}</b>：${esc(x.text)}</p>`).join('')}`);
    if (unmarked.length) parts.push(`<h3>上次的意见还有 ${unmarked.length} 条没说改好没有</h3>${unmarked.map((it) => `<p><b>上次${it.on === 'board' ? ' · ' + esc(it.beat) + ' · 对分镜' : ' ' + it.n + ' · ' + fmt(it.t) + ' 秒'}</b>：${esc(it.text)}</p>`).join('')}<p class="small">照样交的话，这几条记成“没表态”，agent 会再问你</p>`);
    ov.innerHTML = `<div class="rv-done">${parts.join('')}
      <div class="rv-row"><button class="rv-btn ghost" id="dback">回去看看</button><button class="rv-btn" id="dall">${d.length ? '一起交上去' : '照样交'}</button></div></div>`;
    ov.hidden = false;
    $('dback').addEventListener('click', () => { ov.hidden = true; ov.innerHTML = ''; });
    $('dall').addEventListener('click', () => { ov.hidden = true; ov.innerHTML = ''; d.forEach((x) => x.add(true)); submit(); });
  });
  async function submit() {
    const body = {
      source: { mode, view, videoMtime: P.video ? P.video.mtime : null },
      items: sorted(),
      ok: draft.ok,
      picks: draft.picks,
      overall: draft.overall,
      beats: Object.fromEntries(beatList().map((b) => [b.id, b.text])),
      // 上次那段的标题：服务端按它从文件里找原话，不用页面传
      // 点过的“改好没有”照原样交（这页读的工程旧了也不丢，服务端按标题核对）；一条没点就只交标题
      recheck: Object.keys(draft.recheck.marks).length && draft.recheck.of ? { of: draft.recheck.of, marks: draft.recheck.marks, at: draft.recheck.at || {} } : lastItems().length ? { of: P.feedback.last.title, marks: {} } : null,
    };
    $('submit').disabled = true;
    try {
      const r = await fetch('/api/feedback?p=' + encodeURIComponent(id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || '服务返回 ' + r.status);
      draft = emptyDraft();
      anchor = null;
      $('overall').value = '';
      note.value = '';
      $('pinstate').textContent = '还没标位置（可以不标）';
      save();
      redraw();
      showDone(d.path);
      await loadProject(false);
      redraw();
    } catch (e) {
      console.error(`${logPrefix}[p=${id}] 交意见失败：${e.message}`);
      toast('没交上：' + e.message, 8000);
      save();
    }
  }
  function showDone(file) {
    const ov = $('overlay');
    ov.innerHTML = `<div class="rv-done"><h3>已交给 agent</h3>
      <p title="${esc(file)}">意见写进了这个视频工程里的 审片意见.md。</p>
      <div class="say">回到和 agent 的对话，说一声：“看完了，意见在审片意见.md”</div>
      <div class="rv-row"><button class="rv-btn" id="doneok">好</button></div></div>`;
    ov.hidden = false;
    $('doneok').addEventListener('click', () => { ov.hidden = true; ov.innerHTML = ''; });
  }

  // ---------- 按键 ----------
  $('ctrl').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rate) {
      rate = +b.dataset.rate;
      vid.playbackRate = rate;
      if (clock) clock = { t0: performance.now(), base: t };
      $('ctrl').querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
    }
    const a = b.dataset.a;
    if (a === 'play') toggle();
    if (a === 'back') { pause(); setT(t - 1 / FPS); }
    if (a === 'fwd') { pause(); setT(t + 1 / FPS); }
    if (a === 'prev' || a === 'next') jumpBeat(a === 'next' ? 1 : -1);
    if (a === 'mute') { vid.muted = !vid.muted; b.textContent = vid.muted ? '声音 关' : '声音 开'; }
  });
  function jumpBeat(k) {
    const bs = beats();
    const cur = beatAt(t);
    const i = Math.max(0, Math.min(bs.length - 1, bs.indexOf(cur) + k));
    if (!bs[i]) return;
    pause();
    setT(bs[i].start);
  }
  document.addEventListener('keydown', (e) => {
    if (e.target === note) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addItem(); }
      if (e.key === 'Escape') { if (hasPin()) setAnchor(note.value.trim() ? { t: anchor.t, beat: anchor.beat, src: anchor.src } : null); note.blur(); }
      return;
    }
    // 分镜视图里没有画面，播放键不接
    if (e.target.closest('input, textarea, select') || !$('overlay').hidden || view === 'board') return;
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); setT(t - (e.shiftKey ? 1 : 1 / FPS)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); pause(); setT(t + (e.shiftKey ? 1 : 1 / FPS)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); jumpBeat(-1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); jumpBeat(1); }
    if (e.key === 'Escape' && hasPin()) setAnchor(note.value.trim() ? { t: anchor.t, beat: anchor.beat, src: anchor.src } : null);
  });

  // ---------- 上次的意见：agent 改过之后，逐条看改好没有 ----------
  // 键和服务端对得上：上次画面上的第 n 条是 f<n>，对分镜的第 k 条（从 0 数）是 b<k>
  function lastItems() {
    const f = P && P.feedback;
    if (!f || !f.worked || !f.last) return [];
    return [...f.last.frame.map((it) => ({ ...it, key: 'f' + it.n })), ...f.last.board.map((it, k) => ({ ...it, on: 'board', key: 'b' + k }))];
  }
  // 上次那一刻对到现在：那句台词还在、时间却已经不在这句里（agent 改了时长），就去这句开头
  function oldT(it) {
    const b = it.beat && beats().find((x) => x.id === it.beat);
    if (b && (it.t < b.start - 0.01 || it.t > b.end + 0.3)) return b.start;
    return it.t;
  }
  function rcRow(it) {
    const acts = ['ok', 'no'].map((m) => `<button data-rc="${it.key}" data-mark="${m}" class="${draft.recheck.marks[it.key] === m ? 'on' : ''}">${m === 'ok' ? '改好了' : '没改好'}</button>`).join('');
    const meta = it.on === 'board' ? `上次 · ${esc(it.beat)} · 对分镜` : `上次 ${it.n} · ${fmt(it.t)} 秒${it.beat ? ' · ' + esc(it.beat) : ''}${it.x != null ? ' · 画面' + where(it.x, it.y) : ''}`;
    return `<div class="rv-rc"><div class="what" data-rcgo="${it.key}" title="去看这一处"><div class="meta">${meta}</div><div class="txt">${esc(it.text)}</div></div><div class="acts">${acts}</div></div>`;
  }
  function drawRecheck() {
    const list = lastItems();
    const el = $('recheck');
    el.hidden = !list.length;
    if (!list.length) { el.innerHTML = ''; return; }
    const done = list.filter((it) => draft.recheck.marks[it.key]).length;
    el.innerHTML = `<h4>上次的意见改好没有 <span class="small">${done}/${list.length}</span></h4>
      <div class="tip">${esc(P.feedback.last.title.replace(/^审片意见 · /, ''))} 交的，agent 之后改过。每条都点开去看（黄色虚线圈是上次点的位置），再点“改好了”或“没改好”；没改好的会重新交给 agent</div>
      ${list.map(rcRow).join('')}`;
  }
  function goOld(it) {
    if (!it) return;
    if (it.on === 'board') {
      if (view !== 'board') setView('board');
      const card = $('board').querySelector(`[data-card="${CSS.escape(it.beat)}"]`);
      if (card) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (view === 'board') setView('stage');
    pause();
    setT(oldT(it));
  }

  // ---------- 工程更新了：页面开着时 agent 改了工程或重新渲染，提示刷新 ----------
  async function checkUpdate() {
    if (document.hidden || !P || !$('update').hidden) return;
    try {
      const r = await fetch('/api/stamp?p=' + encodeURIComponent(id));
      const d = await r.json();
      if (r.ok && d.changed > P.changed + 500) $('update').hidden = false;
    } catch (e) {
      // 审片台停了：不打扰用户，下次再问
      console.warn(`${logPrefix}[p=${id}] 问工程有没有更新失败：${e.message}`);
    }
  }
  // 刷新后回到现在看的这一刻、这个视图；没记下的那句意见已经在草稿里
  $('reload').addEventListener('click', () => {
    save();
    location.hash = `t=${fmt(t)}${view === 'board' ? '&board' : ''}`;
    location.reload();
  });

  // 同一个工程开了两个标签页：另一页改了草稿（记下、交了），这页跟着换成最新的，免得各写各的互相盖掉
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !loaded) return;
    try { draft = { ...emptyDraft(), ...JSON.parse(e.newValue || '{}') }; } catch { draft = emptyDraft(); }
    anchor = draft.anchor;
    $('pinstate').textContent = hasPin() ? `已标位置：画面${where(anchor.x, anchor.y)} · Esc 取消位置` : '还没标位置（可以不标）';
    if (document.activeElement !== $('overall')) $('overall').value = draft.overall || '';
    if (document.activeElement !== note) note.value = draft.note || '';
    $('add').disabled = !note.value.trim();
    updateCount();
    redraw();
    // 另一页点了上次意见的“改好没有”，这页读的工程还是旧的（没列出上次的意见）：重读一次工程
    const last = P.feedback && P.feedback.last;
    if (Object.keys(draft.recheck.marks).length && draft.recheck.of && (!last || last.title !== draft.recheck.of || !P.feedback.worked)) {
      loadProject(false).then(redraw).catch((err) => console.warn(`${logPrefix}[p=${id}] 重读工程失败：${err.message}`));
    }
  });

  // ---------- 读工程 ----------
  async function loadProject(first) {
    const r = await fetch('/api/project?p=' + encodeURIComponent(id));
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || '服务返回 ' + r.status);
    P = d;
    document.title = `审片 · ${P.name}`;
    $('pname').textContent = P.name;
    const st = P.design && P.design.state;
    const chip = $('state');
    chip.hidden = !st;
    if (st) { chip.textContent = '分镜' + st; chip.className = 'chip ' + (/已确认/.test(st) ? 'st-ok' : 'st-wait'); }
    drawHistory();
    if (first) {
      $('src').hidden = false;
      $('src').querySelector('[data-mode="video"]').disabled = !P.video;
      if (!P.video) $('src').querySelector('[data-mode="video"]').title = '还没有成片：agent 渲染之后刷新这页就能看';
    }
  }
  function drawHistory() {
    const secs = (P.feedback && P.feedback.sections) || [];
    $('history').hidden = !secs.length;
    $('histn').textContent = secs.length ? `（${secs.length} 次）` : '';
    $('histtext').innerHTML = secs.slice().reverse().map((s) => {
      const rows = [
        ...s.recheck.map((r) => `<div class="hr">上次的意见：${esc(r.what.replace(/^上次/, ''))} → ${esc(r.status)}</div>`),
        ...s.board.map((b) => `<div class="hr">${esc(b.beat)} · 对分镜：${esc(b.text)}</div>`),
        ...s.frame.map((f) => `<div class="hr go" data-ht="${f.t}">${f.n}. ${fmt(f.t)} 秒${f.beat ? ' · ' + esc(f.beat) : ''}${f.x != null ? ' · 画面' + where(f.x, f.y) : ''}：${esc(f.text)}</div>`),
        ...Object.entries(s.picks).map(([b, o]) => `<div class="hr">${esc(b)} 选了方案 ${esc(o)}</div>`),
        ...(s.ok.length ? [`<div class="hr">这几句可以：${s.ok.map(esc).join('、')}</div>`] : []),
        ...(s.overall ? [`<div class="hr">整体：${esc(s.overall)}</div>`] : []),
      ];
      return `<div class="hs"><b>${esc(s.title.replace(/^审片意见 · /, ''))} 交的</b>${rows.join('') || '<div class="hr">（没读出内容，打开工程里的 审片意见.md 看）</div>'}</div>`;
    }).join('');
  }
  $('histtext').addEventListener('click', (e) => {
    const r = e.target.closest('[data-ht]');
    if (!r) return;
    if (view === 'board') setView('stage');
    pause();
    setT(+r.dataset.ht);
  });
  // 等工程页面准备好（引擎搭完场景），读台词时间；超时多半是 scene.js 报错
  function waitLive() {
    return new Promise((resolve, reject) => {
      let waited = 0;
      let last = Date.now();
      live.addEventListener('load', () => {
        const w = live.contentWindow;
        const errs = [];
        w.addEventListener('error', (e) => errs.push(e.message));
        const poll = () => {
          const now = Date.now();
          if (!document.hidden) waited += now - last;
          last = now;
          if (w.__cm && w.__cm.ready) return resolve(w.__cm.info());
          if (errs.length && !w.__cm) return reject(new Error(errs[0]));
          if (waited > 20000) return reject(new Error(errs[0] || '20 秒内没准备好'));
          setTimeout(poll, 120);
        };
        poll();
      }, { once: true });
      live.src = P.page;
    });
  }
  // 'L03-L04' → 这几句的时间段；台词对不上（改过台词）就当没写，照常看整片
  function partOf(text) {
    const bs = beats();
    const [a, b = a] = String(text).split('-').map((x) => bs.findIndex((k) => k.id === x));
    if (!text || a < 0 || b < a) return null;
    return { from: a === 0 ? 0 : bs[a].start, to: b === bs.length - 1 ? duration() : bs[b + 1].start, ids: bs.slice(a, b + 1).map((k) => k.id) };
  }
  function notices() {
    if (part) return banner(`这次先看 ${esc(only.replace('-', ' 到 '))} 这一小块：看风格、节奏、动作对不对，定下来再做其余的。灰掉的句子还没做，不用看`, 'info');
    const st = P.design && P.design.state;
    const draftBoard = st && /待确认/.test(st);
    if (!P.video) {
      return banner(draftBoard
        ? '分镜还没确认，画面可能还没做：逐句看下面每句要做到什么、参考的样片，有意见写在那句下面，想选的方案点“选这个”'
        : '还没有成片：现在看的是实时画面（工程现在的样子，没有声音）。渲染之后刷新这页就能看成片', 'info');
    }
    if (P.video.newer.length) {
      const what = [...new Set(P.video.newer.map((f) => (f.file === 'beats.json' ? '台词时间' : /\.(wav|mp3|m4a|aac|flac|ogg)$/i.test(f.file) ? '配音' : '画面')))].join('、');
      const lastAt = Math.max(...P.video.newer.map((f) => f.mtime));
      const files = P.video.newer.map((f) => f.file).join('、');
      banner(`<span title="改过的文件：${esc(files)}">成片是 ${clockText(P.video.mtime)} 渲染的，之后 agent 又改过${what}（${clockText(lastAt)}）。${mode === 'live' ? '现在看的是改过之后的样子（实时画面，没有声音）；点“看改之前的成片”能对比' : '现在看的是改之前的成片（有声音）；点“看改过之后的”能对比'}</span><button id="swap">${mode === 'live' ? '看改之前的成片' : '看改过之后的'}</button>`, 'stale');
      $('swap').addEventListener('click', () => { setMode(mode === 'live' ? 'video' : 'live'); notices(); });
      return;
    }
    banner('');
  }

  async function init() {
    if (!id) { banner('地址里缺登记号：请 agent 用 cm desk &lt;工程目录&gt; 给出的审片地址打开', 'err'); return; }
    try {
      await loadProject(true);
    } catch (e) {
      console.error(`${logPrefix}[p=${id}] 读工程失败：${e.message}`);
      banner(esc(e.message), 'err');
      return;
    }
    try { draft = { ...emptyDraft(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 草稿坏了就从空的开始 */ }
    loaded = true;
    const last = P.feedback && P.feedback.last;
    if (!draft.recheck || !last || draft.recheck.of !== last.title) draft.recheck = { of: last ? last.title : null, marks: {}, at: {} };
    $('overall').value = draft.overall || '';
    note.value = draft.note || '';
    $('add').disabled = !note.value.trim();
    if (draft.anchor) setAnchor(draft.anchor);
    // 成片是最新的就先看成片（有声音）；没有成片或成片旧了，先看实时画面
    mode = P.video && !P.video.newer.length ? 'video' : 'live';
    if (P.video) { vid.src = P.video.url; vid.load(); }
    setMode(mode);
    notices();
    save();
    drawItems();
    fit();
    try {
      info = await waitLive();
    } catch (e) {
      console.error(`${logPrefix}[p=${id}] 工程页面没打开：${e.message}`);
      banner(`工程页面打不开，读不到台词时间：${esc(e.message)}。多半是 scene.js 出错了，告诉 agent 先修好再刷新${P.video ? '；成片照样能看' : ''}`, 'err');
    }
    const h = /#t=([\d.]+)/.exec(location.hash);
    part = partOf(only);
    if (part) notices();
    setT(h ? +h[1] : part ? part.from : 0);
    drawTimeline();
    const hasBoard = !!(P.design && P.design.rows.length);
    $('view').hidden = !hasBoard;
    const st = (P.design && P.design.state) || '';
    setView(hasBoard && (/[#&]board/.test(location.hash) || (!P.video && !/已确认/.test(st) && !h && !part)) ? 'board' : 'stage');
    drawRecheck();
    requestAnimationFrame(tick);
    setInterval(checkUpdate, 4000);
  }
  $('src').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled) { setMode(b.dataset.mode); if (P.video && P.video.newer.length) notices(); }
  });
  init();
})();
