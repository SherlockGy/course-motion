// 审片台页面：从 /api/desk.json 读全部资产，分动效库、道具、音效、主题色四页展示；只读，不存任何东西
// 地址里的 # 决定看哪一页、哪一项：#lib/press-compress、#props/mail、#sound、#theme、#issues
//   把这样的链接发给别人，打开就是同一项
// 道具画在 stage.html 里（加载和视频工程一样的引擎），画好后用 postMessage 把部位、尺寸、出错报回来
(function () {
  const logPrefix = '[desk 审片台页面]';
  const main = document.getElementById('main');
  const overlay = document.getElementById('overlay');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
  const ic = (n) => (window.icon ? window.icon(n) : '');
  const KIND = { specimen: '标本', template: '组合示例' };
  // 样片都按 60 帧/秒渲染，逐帧按这个走
  const FPS = 60;

  let D = null; // 全部资产（/api/desk.json）
  let propList = null; // 道具画布报回的 { props: 现有道具名, samples: 有示例的道具名 }
  const propState = {}; // 每个道具画出来的结果 { parts, size } 或 { error }
  const filters = { q: '', kind: '', shape: '', carrier: '' };
  let shownIds = null; // 当前筛选命中的 id（/api/library 按 cm lib 的规则筛），null 表示没筛
  let tab = null;
  let stopOverlay = null; // 关浮层时要做的清理（停视频、解绑按键）

  // ---------- 小工具 ----------
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.h);
    toast.h = setTimeout(() => (t.hidden = true), 1600);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('已复制：' + (text.length > 48 ? text.slice(0, 48) + '…' : text));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) { e.preventDefault(); e.stopPropagation(); copy(b.dataset.copy); }
  });
  const codeRow = (text) => `<div class="code"><code>${esc(text)}</code><button class="copy" data-copy="${esc(text)}">复制</button></div>`;

  // 道具的中文名（服务端从说明注释第一句取，和 cm lib 显示的载体名是同一份）
  const propTitle = (name) => D.props.titles[name] || name;
  // 载体词写的是道具名：给人看写成“对话窗口（win）”，能链到道具页
  const carrierLabel = (c) => (c === 'any' ? '任意载体' : D.props.titles[c] ? `${D.props.titles[c]}（${c}）` : c);
  const propOfCarrier = (c) => (D.props.titles[c] ? c : null);

  // 道具画布缩放：缩略图按格子宽度把 1920×1080 的画布等比缩小；进入视野才加载，十几个画布不一起抢
  const ro = new ResizeObserver((ents) => {
    for (const en of ents) {
      const f = en.target.querySelector('iframe');
      if (f) f.style.transform = `scale(${en.contentRect.width / 1920})`;
    }
  });
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue;
      const f = en.target.querySelector('iframe[data-src]');
      if (f) { f.src = f.dataset.src; f.removeAttribute('data-src'); }
      io.unobserve(en.target);
    }
  }, { rootMargin: '300px' });
  const mountFrames = (root) => root.querySelectorAll('.thumb[data-frame]').forEach((t) => { ro.observe(t); io.observe(t); });

  // ---------- 维护提示 ----------
  function issues() {
    const out = [];
    for (const it of D.library) for (const p of it.problems) out.push({ area: '动效库', name: it.id, href: '#lib/' + it.id, msg: p });
    if (propList) {
      for (const n of propList.props) {
        if (!propList.samples.includes(n)) out.push({ area: '道具', name: n, href: '#props/' + n, msg: `${D.props.samples} 里还没有它的示例，道具页画不出来` });
        if (!D.props.docs[n]) out.push({ area: '道具', name: n, href: '#props/' + n, msg: `${D.props.source} 里它上面没有说明注释（参数、部位）` });
      }
      for (const n of propList.samples) {
        if (!propList.props.includes(n)) out.push({ area: '道具', name: n, href: '#props', msg: `${D.props.samples} 里有它的示例，但 Props.${n} 不存在（道具改名或删掉了？）` });
      }
    }
    for (const [n, s] of Object.entries(propState)) if (s.error) out.push({ area: '道具', name: n, href: '#props/' + n, msg: '示例画不出来：' + s.error });
    for (const p of D.sound.problems) out.push({ area: '音效', name: 'index.json', href: '#sound', msg: p });
    return out;
  }
  function renderPill() {
    const n = issues().length;
    const pill = document.getElementById('issues-pill');
    pill.querySelector('i').textContent = n;
    pill.classList.toggle('has', n > 0);
  }
  function renderCounts() {
    const set = (k, v) => { const a = document.querySelector(`.tabs a[data-tab="${k}"] i`); if (a) a.textContent = v; };
    set('lib', D.library.length);
    set('props', propList ? propList.props.length : '…');
    set('sound', D.sound.sfx.length + D.sound.bgm.length);
    set('theme', D.theme.themes.length);
  }

  // ---------- 道具画布报回的消息 ----------
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || m.source !== 'cm-desk-stage') return;
    if (m.type === 'list') {
      propList = { props: m.props, samples: m.samples };
      renderCounts();
      renderPill();
      if (tab === 'props') renderProps();
      if (tab === 'issues') renderIssues();
      route();
      return;
    }
    const [where, name] = String(m.id || '').split(':').map(decodeURIComponent);
    if (where !== 'card' && where !== 'detail') return;
    if (m.type === 'drawn') propState[name] = { parts: m.parts, size: m.size };
    if (m.type === 'error') propState[name] = { error: m.message };
    renderPill();
    if (tab === 'issues') renderIssues();
    if (where === 'card') updatePropCard(name);
    fillPropDetail(name);
  });
  function ensurePropList() {
    if (propList || document.getElementById('list-frame')) return;
    const f = document.createElement('iframe');
    f.id = 'list-frame';
    f.src = 'stage.html?list=1&id=list';
    f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
  }

  // ---------- 路由 ----------
  function route() {
    if (!D) return;
    const [t0, item] = location.hash.slice(1).split('/').map(decodeURIComponent);
    const t = ['lib', 'props', 'sound', 'theme', 'issues'].includes(t0) ? t0 : 'lib';
    if (t !== tab) {
      tab = t;
      document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === t));
      closeOverlay(false);
      ({ lib: renderLib, props: renderProps, sound: renderSound, theme: renderTheme, issues: renderIssues })[tab]();
      window.scrollTo(0, 0);
    }
    if (item && t === 'lib') openLib(item);
    else if (item && t === 'props') openProp(item);
    else closeOverlay(false);
  }
  window.addEventListener('hashchange', route);

  // ---------- 浮层 ----------
  function showOverlay(key, html) {
    if (stopOverlay) { stopOverlay(); stopOverlay = null; }
    overlay.dataset.key = key;
    overlay.innerHTML = html;
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    overlay.querySelector('.x').addEventListener('click', () => closeOverlay());
  }
  function closeOverlay(updateHash = true) {
    if (overlay.hidden) return;
    if (stopOverlay) { stopOverlay(); stopOverlay = null; }
    overlay.hidden = true;
    overlay.innerHTML = '';
    delete overlay.dataset.key;
    document.body.style.overflow = '';
    if (updateHash) location.hash = '#' + tab;
  }
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeOverlay(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !overlay.hidden) closeOverlay(); });
  const navButtons = (prev, next, word) => `<div class="nav"><button data-go="${esc(prev || '')}" ${prev ? '' : 'disabled'}>‹ 上一${word}</button><button data-go="${esc(next || '')}" ${next ? '' : 'disabled'}>下一${word} ›</button></div>`;
  const bindNav = (prefix) => overlay.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.go) location.hash = prefix + b.dataset.go; }));

  // ---------- 动效库 ----------
  function renderLib() {
    const { shapes, carriers } = D.vocab;
    const opt = (v, cur, label = v) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(label)}</option>`;
    main.innerHTML = `
      <div class="lead"><h2>动效库</h2><span>标本是一个几秒的动效亮点，组合示例是一整段示范。鼠标停在卡片上预览，点开看详情和用法</span></div>
      <div class="filters">
        <label class="search">${ic('search')}<input id="f-q" placeholder="按台词里的词找，例如：压缩、权限、对比" value="${esc(filters.q)}"></label>
        <div class="seg" id="f-kind">${[['', '全部'], ['specimen', '标本'], ['template', '组合示例']].map(([v, l]) => `<button data-v="${v}" class="${filters.kind === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <select id="f-shape"><option value="">全部形状</option>${shapes.map((s) => opt(s, filters.shape)).join('')}</select>
        <select id="f-carrier"><option value="">全部载体</option>${carriers.map((c) => opt(c.value, filters.carrier, c.label)).join('')}</select>
        <span class="hit" id="f-hit"></span>
        <button class="clear" id="f-clear" hidden>清除筛选</button>
      </div>
      <div class="grid" id="lib-grid"></div>`;
    const q = main.querySelector('#f-q');
    let h;
    q.addEventListener('input', () => { clearTimeout(h); h = setTimeout(() => { filters.q = q.value.trim(); applyFilters(); }, 160); });
    main.querySelector('#f-kind').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      filters.kind = b.dataset.v;
      main.querySelectorAll('#f-kind button').forEach((x) => x.classList.toggle('on', x === b));
      applyFilters();
    });
    main.querySelector('#f-shape').addEventListener('change', (e) => { filters.shape = e.target.value; applyFilters(); });
    main.querySelector('#f-carrier').addEventListener('change', (e) => { filters.carrier = e.target.value; applyFilters(); });
    main.querySelector('#f-clear').addEventListener('click', () => { Object.assign(filters, { q: '', kind: '', shape: '', carrier: '' }); renderLib(); });
    applyFilters();
  }
  // 筛选交给服务端（和 cm lib 同一段代码），这里只按返回的 id 显示
  async function applyFilters() {
    const active = Object.values(filters).some(Boolean);
    if (active) {
      const p = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
      try {
        shownIds = (await (await fetch('/api/library?' + p)).json()).ids;
      } catch (e) {
        console.error(`${logPrefix} 筛选失败：${e.message}`);
        shownIds = null;
      }
    } else shownIds = null;
    drawLibGrid();
  }
  const libShown = () => (shownIds ? D.library.filter((i) => shownIds.includes(i.id)) : D.library);
  function drawLibGrid() {
    const grid = main.querySelector('#lib-grid');
    if (!grid) return;
    const list = libShown();
    const active = Object.values(filters).some(Boolean);
    main.querySelector('#f-hit').textContent = active ? `命中 ${list.length} / ${D.library.length}` : `共 ${D.library.length} 项`;
    main.querySelector('#f-clear').hidden = !active;
    grid.innerHTML = list.length
      ? list.map(libCard).join('')
      : '<div class="empty" style="grid-column:1/-1">没有命中。换个说法，或去掉一个筛选条件；都没有，就用基本动作自己搭（标本只当启发）</div>';
    grid.querySelectorAll('.card').forEach(bindHoverVideo);
  }
  function libCard(it) {
    const v = it.files.video;
    return `<a class="card" href="#lib/${esc(it.id)}" data-id="${esc(it.id)}">
      ${it.problems.length ? `<span class="dot" title="${esc(it.problems.join('\n'))}">${it.problems.length}</span>` : ''}
      <div class="thumb">${v ? `<video muted playsinline preload="metadata" src="${esc(v)}"></video>` : '<div class="ph">还没有样片</div>'}</div>
      <div class="body"><div class="t">${esc(it.title || it.id)}</div>
        <div class="sub"><span class="tag k-${esc(it.kind)}">${KIND[it.kind] || esc(it.kind)}</span><span class="mono">${esc(it.id)}</span></div>
        <div class="sub chips">${arr(it.shapes).slice(0, 3).map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div></div></a>`;
  }
  // 卡片上的样片：平时停在后半段的一帧（多半是动作做完的样子），鼠标停上去从头静音播放
  function bindHoverVideo(card) {
    const v = card.querySelector('video');
    if (!v) return;
    const poster = () => { if (v.duration) v.currentTime = v.duration * 0.62; };
    v.addEventListener('loadedmetadata', poster, { once: true });
    card.addEventListener('mouseenter', () => { v.currentTime = 0; v.play().catch(() => {}); });
    card.addEventListener('mouseleave', () => { v.pause(); poster(); });
  }

  function openLib(id) {
    const it = D.library.find((i) => i.id === id);
    if (!it) { toast('没有这一项：' + id); location.hash = '#lib'; return; }
    if (overlay.dataset.key === 'lib:' + id) return;
    const list = libShown();
    const idx = list.findIndex((i) => i.id === id);
    showOverlay('lib:' + id, `
      <div class="panel">
        <div class="pane-l">
          <div class="stagebox">${it.files.video ? `<video id="pv" src="${esc(it.files.video)}" playsinline loop></video>` : '<div class="ph" style="color:#8592A6">还没有样片</div>'}</div>
          ${it.files.video ? playerControls() : ''}
          ${shotsBlock(it)}
        </div>
        <aside class="pane-r">${libInfo(it)}</aside>
        ${navButtons(idx > 0 ? list[idx - 1].id : '', idx >= 0 && idx < list.length - 1 ? list[idx + 1].id : '', '项')}
        <button class="x" title="关闭（Esc）">${ic('x')}</button>
      </div>`);
    bindNav('#lib/');
    bindShots();
    stopOverlay = it.files.video ? bindPlayer(overlay.querySelector('#pv')) : null;
    // 打开就从头播；浏览器不让带声音自动播时，改成静音播（按“声音”打开）
    const v = overlay.querySelector('#pv');
    if (v) {
      v.play().catch(() => {
        v.muted = true;
        const m = overlay.querySelector('[data-a="mute"]');
        if (m) m.textContent = '声音 关';
        v.play().catch(() => {});
      });
    }
  }

  const playerControls = () => `<div class="ctrl" id="ctrl">
      <button data-a="play" title="播放 / 暂停（空格）">▶</button>
      <button data-a="back" title="后退一帧（←）">‹ 帧</button><button data-a="fwd" title="前进一帧（→）">帧 ›</button>
      <span class="time" id="tm">0.00 / 0.00 s</span>
      <input type="range" id="scrub" min="0" max="1000" value="0">
      <span class="sep"></span>
      ${[0.25, 0.5, 1].map((r) => `<button data-rate="${r}" class="${r === 1 ? 'on' : ''}" title="播放速度">${r}×</button>`).join('')}
      <span class="sep"></span>
      <button data-a="loop" class="on" title="循环播放">循环</button>
      <button data-a="mute" title="声音开关">声音 开</button>
    </div>`;
  function bindPlayer(v) {
    const c = overlay.querySelector('#ctrl');
    const tm = c.querySelector('#tm');
    const sc = c.querySelector('#scrub');
    const playBtn = c.querySelector('[data-a="play"]');
    let raf = 0;
    let dragging = false;
    const sync = () => {
      const d = v.duration || 0;
      tm.textContent = `${v.currentTime.toFixed(2)} / ${d.toFixed(2)} s`;
      if (!dragging && d) sc.value = Math.round((v.currentTime / d) * 1000);
      playBtn.textContent = v.paused ? '▶' : '❚❚';
    };
    const tick = () => { sync(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    const step = (k) => { v.pause(); v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + k / FPS)); };
    const toggle = () => (v.paused ? v.play().catch(() => {}) : v.pause());
    c.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.rate) {
        v.playbackRate = +b.dataset.rate;
        c.querySelectorAll('[data-rate]').forEach((x) => x.classList.toggle('on', x === b));
      }
      const a = b.dataset.a;
      if (a === 'play') toggle();
      if (a === 'back') step(-1);
      if (a === 'fwd') step(1);
      if (a === 'loop') { v.loop = !v.loop; b.classList.toggle('on', v.loop); }
      if (a === 'mute') { v.muted = !v.muted; b.textContent = v.muted ? '声音 关' : '声音 开'; }
    });
    sc.addEventListener('input', () => { dragging = true; if (v.duration) v.currentTime = (sc.value / 1000) * v.duration; });
    sc.addEventListener('change', () => (dragging = false));
    v.addEventListener('click', toggle);
    const key = (e) => {
      if (e.target.closest('input, select, textarea')) return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    };
    document.addEventListener('keydown', key);
    return () => { cancelAnimationFrame(raf); v.pause(); document.removeEventListener('keydown', key); };
  }

  function shotsBlock(it) {
    const tabs = [['关键帧（每句台词取几刻）', it.files.key], ['帧条（每秒一帧）', it.files.sheet]].filter((x) => x[1]);
    if (!tabs.length) return '';
    return `<div class="shots"><div class="seg" id="shot-tabs">${tabs.map(([l, src], i) => `<button data-src="${esc(src)}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div><span class="hint">点图片在新标签页看原图</span>
      <a class="strip" id="shot" href="${esc(tabs[0][1])}" target="_blank"><img src="${esc(tabs[0][1])}" alt=""></a></div>`;
  }
  function bindShots() {
    const t = overlay.querySelector('#shot-tabs');
    if (!t) return;
    t.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      t.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      const a = overlay.querySelector('#shot');
      a.href = b.dataset.src;
      a.querySelector('img').src = b.dataset.src;
    });
  }

  function libInfo(it) {
    const isSp = it.kind === 'specimen';
    const sec = (title, body) => (body ? `<div class="sec"><h4>${title}</h4>${body}</div>` : '');
    const list = (v, cls) => (arr(v).length ? `<ul class="${cls}">${arr(v).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    const chips = (v, link) => (arr(v).length ? `<div class="chips">${arr(v).map((x) => {
      const p = link && propOfCarrier(x);
      const label = link ? carrierLabel(x) : x;
      return p ? `<a class="chip" href="#props/${esc(p)}" title="看道具 Props.${esc(p)}">${esc(label)}</a>` : `<span class="chip">${esc(label)}</span>`;
    }).join('')}</div>` : '');
    const dur = it.duration == null ? '' : typeof it.duration === 'number' ? `${it.duration} 秒` : String(it.duration);
    const durText = [dur, it.beats ? `${it.beats} 句台词` : ''].filter(Boolean).join('，');
    const use = isSp
      ? `${codeRow(it.call || '')}<p class="small" style="margin:8px 0">角色、选项和例子写在 <code>${esc(it.paths.code)}</code> 的开头注释里。可以直接调用，也可以把函数复制进自己的 scene.js 再改，或者只看思路自己搭。</p>${codeRow(`bin/cm new <新工程目录> --from ${it.id}`)}`
      : `${codeRow(`bin/cm new <新工程目录> --from ${it.id}`)}<p class="small" style="margin-top:8px">复制出来以后，按 <code>${esc(it.paths.code)}</code> 开头的“改编方式”改。</p>`;
    return `
      <h3>${esc(it.title || it.id)}</h3>
      <div class="idrow"><span class="tag k-${esc(it.kind)}">${KIND[it.kind] || esc(it.kind)}</span><span class="mono">${esc(it.id)}</span><button class="copy" data-copy="${esc(it.id)}">复制 id</button></div>
      ${it.problems.length ? `<div class="warnbox"><b>维护提示</b><ul>${it.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${sec('亮点', it.idea ? `<p>${esc(it.idea)}</p>` : '')}
      ${sec('语气', it.tone ? `<p>${esc(it.tone)}</p>` : '')}
      ${sec('台词里出现这些说法时可以想到它', chips(it.signals))}
      ${sec('适合', list(it.fits, 'yes'))}
      ${sec('不适合', list(it.not_fits, 'no'))}
      ${sec('形状', chips(it.shapes))}
      ${sec('载体', chips(it.carriers, true))}
      ${sec('载体上要有', it.needs ? `<p>${esc(it.needs)}</p>` : '')}
      ${sec('用到的动作', arr(it.moves).length ? `<div class="chips">${arr(it.moves).map((m) => `<span class="chip mono">S.${esc(m)}</span>`).join('')}</div>` : '')}
      ${sec('用到的道具', chips(it.props, true))}
      ${sec('时长', durText ? `<p>${esc(durText)}</p>` : '')}
      ${sec('外部素材', it.assets_needed ? `<p>${esc(it.assets_needed)}</p>` : '')}
      ${sec('怎么用（给 agent）', use)}
      ${sec('在仓库里', `<dl class="kv"><dt>目录</dt><dd><code>${esc(it.paths.dir)}</code></dd><dt>${isSp ? '代码' : '画面'}</dt><dd><code>${esc(it.paths.code)}</code></dd><dt>示范工程</dt><dd><code>${esc(it.paths.project)}</code></dd></dl>`)}`;
  }

  // ---------- 道具 ----------
  function renderProps() {
    main.innerHTML = `<div class="lead"><h2>道具</h2><span>常见物件做成可改参数的道具，带能被动作指向的部位。下面按 <code>${esc(D.props.samples)}</code> 的示例现场画出来，和成片里一样</span></div>
      <div class="grid" id="prop-grid">${propList ? '' : '<div class="empty" style="grid-column:1/-1">正在读道具……</div>'}</div>`;
    if (!propList) return;
    const grid = main.querySelector('#prop-grid');
    grid.innerHTML = propList.props.map(propCard).join('');
    mountFrames(grid);
    propList.props.forEach(updatePropCard);
  }
  function propCard(n) {
    const has = propList.samples.includes(n);
    const src = `stage.html?prop=${encodeURIComponent(n)}&id=card:${encodeURIComponent(n)}`;
    return `<a class="card" href="#props/${esc(n)}" data-prop="${esc(n)}">
      <div class="thumb" ${has ? 'data-frame' : ''}>${has ? `<iframe data-src="${esc(src)}" tabindex="-1"></iframe>` : '<div class="ph">还没有示例</div>'}</div>
      <div class="body"><div class="t">${esc(propTitle(n))}</div><div class="sub"><span class="mono">Props.${esc(n)}</span><span class="pc"></span></div></div></a>`;
  }
  function updatePropCard(n) {
    const card = main.querySelector(`.card[data-prop="${CSS.escape(n)}"]`);
    if (!card) return;
    const s = propState[n];
    if (s && s.parts) card.querySelector('.pc').textContent = s.parts.length ? `· ${s.parts.length} 个部位` : '· 没有部位';
    const bad = (s && s.error) || !propList.samples.includes(n) || !D.props.docs[n];
    if (bad && !card.querySelector('.dot')) card.insertAdjacentHTML('afterbegin', '<span class="dot">!</span>');
  }

  function openProp(n) {
    if (!propList) return; // 道具列表还没读到，读到以后 route() 会再打开
    if (!propList.props.includes(n)) { toast('没有这个道具：' + n); location.hash = '#props'; return; }
    if (overlay.dataset.key === 'prop:' + n) return;
    const has = propList.samples.includes(n);
    const idx = propList.props.indexOf(n);
    const src = `stage.html?prop=${encodeURIComponent(n)}&id=detail:${encodeURIComponent(n)}`;
    showOverlay('prop:' + n, `<div class="panel">
      <div class="pane-l" style="background:#E9EDF3"><div class="stagebox" id="pbox">${has ? `<div class="fit" id="pfit"><iframe src="${esc(src)}" id="pframe"></iframe></div>` : `<div class="ph">${esc(D.props.samples)} 里还没有它的示例</div>`}</div></div>
      <aside class="pane-r">
        <h3>${esc(propTitle(n))}</h3>
        <div class="idrow"><span class="mono">Props.${esc(n)}(父元素, { … })</span><button class="copy" data-copy="Props.${esc(n)}">复制</button></div>
        <div id="pwarn"></div>
        <div class="sec"><h4>部位（鼠标停在名字上，左边框出那一块）</h4><div class="chips parts" id="pparts"><span class="small">${has ? '正在画……' : '—'}</span></div></div>
        <div class="sec"><h4>参数和说明（${esc(D.props.source)} 里它上面的注释）</h4><div class="doc">${esc(D.props.docs[n] || '（没有说明注释）')}</div></div>
        <div class="sec"><h4>示例</h4><p class="small" id="psize">示例写在 <code>${esc(D.props.samples)}</code>。</p></div>
      </aside>
      ${navButtons(propList.props[idx - 1], propList.props[idx + 1], '个')}
      <button class="x" title="关闭（Esc）">${ic('x')}</button></div>`);
    bindNav('#props/');
    // 画布按左栏大小等比缩放
    const box = overlay.querySelector('#pbox');
    const fitEl = overlay.querySelector('#pfit');
    let ro2 = null;
    if (fitEl) {
      const resize = () => {
        const s = Math.min(box.clientWidth / 1920, box.clientHeight / 1080);
        fitEl.style.width = 1920 * s + 'px';
        fitEl.style.height = 1080 * s + 'px';
        fitEl.querySelector('iframe').style.transform = `scale(${s})`;
      };
      ro2 = new ResizeObserver(resize);
      ro2.observe(box);
      resize();
    }
    stopOverlay = () => { if (ro2) ro2.disconnect(); };
    fillPropDetail(n);
  }
  function fillPropDetail(n) {
    if (overlay.dataset.key !== 'prop:' + n) return;
    const s = propState[n];
    if (!s) return;
    const box = overlay.querySelector('#pparts');
    if (s.error) {
      overlay.querySelector('#pwarn').innerHTML = `<div class="warnbox"><b>示例画不出来</b>${esc(s.error)}</div>`;
      box.innerHTML = '<span class="small">—</span>';
      return;
    }
    box.innerHTML = s.parts.length
      ? s.parts.map((p) => `<span class="chip" data-part="${esc(p)}">${esc(p)}</span>`).join('')
      : '<span class="small">这个道具没有可取的部位：整个道具就是一个元素</span>';
    const frame = overlay.querySelector('#pframe');
    const say = (part) => frame && frame.contentWindow.postMessage({ type: 'highlight', part }, '*');
    box.querySelectorAll('[data-part]').forEach((c) => {
      c.addEventListener('mouseenter', () => say(c.dataset.part));
      c.addEventListener('mouseleave', () => say(''));
    });
    overlay.querySelector('#psize').innerHTML = `示例大小 ${s.size.w}×${s.size.h}（全景坐标，整个画面是 1920×1080），左边按 ${s.size.scale} 倍显示。示例写在 <code>${esc(D.props.samples)}</code>。`;
  }

  // ---------- 音效 ----------
  let audio = null;
  let audioBtn = null;
  function stopAudio() {
    if (audio) { audio.pause(); audio = null; }
    if (audioBtn) { audioBtn.classList.remove('on'); audioBtn = null; }
  }
  function renderSound() {
    const S = D.sound;
    // 试听按成片里的相对响度：最响的那项按原音量放，其余按 dB 差调小
    const gains = [...S.sfx, ...S.bgm].map((x) => x.gain_db).filter((g) => typeof g === 'number');
    const top = gains.length ? Math.max(...gains) : 0;
    const vol = (g) => (typeof g === 'number' ? Math.pow(10, (g - top) / 20).toFixed(3) : 1);
    const btn = (f, g, label) => (f.url ? `<button class="play" data-src="${esc(f.url)}" data-vol="${vol(g)}">▶ ${label}</button>` : `<span class="play miss" title="文件不在">缺 ${esc(f.name)}</span>`);
    const head = '<thead><tr><th style="width:160px">名字</th><th>说明</th><th style="width:96px">响度</th><th style="width:300px">试听</th></tr></thead>';
    main.innerHTML = `<div class="lead"><h2>音效</h2><span>动作音效写 <code>S.cue(时间, '类型')</code>，或动作、标本的 <code>sfx</code> 选项；铺底音乐用 <code>bin/cm render --bgm 名字</code> 换。试听按成片里的相对响度播放</span></div>
      <table class="table">${head}<tbody>
      ${S.sfx.map((x) => `<tr><td><code>${esc(x.type)}</code></td><td>${esc(x.desc)}</td><td class="num">${x.gain_db ?? '—'} dB</td><td>${x.files.map((f, i) => btn(f, x.gain_db, x.files.length > 1 ? '变体 ' + (i + 1) : '试听')).join('')}</td></tr>`).join('')}
      </tbody></table>
      <h3 class="group">铺底音乐</h3>
      <table class="table">${head}<tbody>
      ${S.bgm.map((b) => `<tr><td><code>${esc(b.name)}</code></td><td>${esc(b.desc)}${b.loop ? '（可循环）' : ''}</td><td class="num">${b.gain_db ?? '—'} dB</td><td>${btn(b.file, b.gain_db, '试听 / 停止')}</td></tr>`).join('')}
      </tbody></table>
      <p class="small" style="margin-top:12px">替换音效文件、调默认响度只改 <code>${esc(S.source)}</code>；终端里看同一份清单：<code>bin/cm sfx</code></p>`;
    main.querySelectorAll('.play[data-src]').forEach((b) => b.addEventListener('click', () => {
      const same = audioBtn === b;
      stopAudio();
      if (same) return; // 再点一次正在放的就是停
      audio = new Audio(b.dataset.src);
      audio.volume = +b.dataset.vol;
      audioBtn = b;
      b.classList.add('on');
      audio.addEventListener('ended', () => { if (audioBtn === b) stopAudio(); });
      audio.play().catch((e) => { console.error(`${logPrefix} 播放失败：${e.message}`); stopAudio(); });
    }));
  }

  // ---------- 主题色 ----------
  function renderTheme() {
    const T = D.theme;
    const sw = (vars) => `<div class="sw">${Object.entries(vars).map(([k, v]) => `<div><i style="background:${esc(v)}"></i><span>${esc(k)}<br>${esc(v)}</span></div>`).join('')}</div>`;
    const how = (n) => (n === 'default' ? '<span class="small">什么都不设就是它</span>' : `<code class="small">&lt;html data-theme="${esc(n)}"&gt;</code>`);
    const frame = (n) => `stage.html?scene=theme${n === 'default' ? '' : '&theme=' + encodeURIComponent(n)}&id=theme:${encodeURIComponent(n)}`;
    const meaning = [['--good', '--good-soft', '对、通过、安全'], ['--bad', '--bad-soft', '错、拦住、风险'], ['--warn', '--warn-soft', '提醒、注意']];
    main.innerHTML = `<div class="lead"><h2>主题色</h2><span>每门课可以换一套主题色：画面结构不变，强调色跟着变。也可以在工程的 <code>style.css</code> 里覆盖 <code>--accent</code> 这一组变量自己定</span></div>
      <div class="themes">${T.themes.map((t) => `<div class="theme"><div class="thumb" data-frame><iframe data-src="${esc(frame(t.name))}" tabindex="-1"></iframe></div>
        <div class="body"><div class="head"><b>${t.name === 'default' ? '默认' : esc(t.name)}</b>${how(t.name)}</div>${sw(t.vars)}</div></div>`).join('')}</div>
      <h3 class="group">语义色：全系列含义固定，不随主题变</h3>
      <div class="themes" style="grid-template-columns:repeat(3, minmax(0, 1fr))">${meaning.map(([a, b, m]) => `<div class="theme"><div class="body"><div class="head"><b>${esc(a.slice(2))}</b><span class="small">${m}</span></div>${sw({ [a]: T.semantic[a], [b]: T.semantic[b] })}</div></div>`).join('')}</div>
      <p class="small" style="margin-top:12px">颜色都定义在 <code>${esc(T.source)}</code>。</p>`;
    mountFrames(main);
  }

  // ---------- 维护提示 ----------
  function renderIssues() {
    const list = issues();
    main.innerHTML = `<div class="lead"><h2>维护提示</h2><span>每次打开都重新查：动效库每项该有的字段、样片、示范工程；道具的示例和说明；音效文件。这里只提示，不改文件</span></div>
      ${list.length
        ? `<div class="issue-list">${list.map((x) => `<div class="row"><div><span class="tag">${esc(x.area)}</span> <a href="${esc(x.href)}">${esc(x.name)}</a></div><div>${esc(x.msg)}</div></div>`).join('')}</div>`
        : '<div class="ok">没有维护提示：该有的字段、样片、示范工程、道具示例和音效文件都在</div>'}
      <p class="small" style="margin-top:12px">${propList ? '' : '道具的检查要等道具列表读出来。'}道具示例画不画得出来，打开“道具”页才查；完整的检查跑 <code>node tests/run.mjs</code>。</p>`;
  }

  // ---------- 启动 ----------
  async function init() {
    try {
      const r = await fetch('/api/desk.json');
      D = await r.json();
      if (!r.ok || D.error) throw new Error(D.error || '服务返回 ' + r.status);
    } catch (e) {
      console.error(`${logPrefix} 读资产失败：${e.message}`);
      main.innerHTML = `<div class="err">读不出资产：${esc(e.message)}。看一下运行 cm desk 的终端有没有报错</div>`;
      return;
    }
    renderCounts();
    renderPill();
    // 登记了要审的视频（cm desk <工程目录>）：顶栏给入口，在新标签页打开审片页
    const pill = document.getElementById('issues-pill');
    (D.projects || []).forEach((p) => pill.insertAdjacentHTML('beforebegin', `<a class="issues rv-entry" href="/review.html?p=${encodeURIComponent(p.id)}" target="_blank" title="审这个视频">审片：${esc(p.name)} ↗</a>`));
    ensurePropList();
    route();
  }
  init();
})();
