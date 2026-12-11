// 审片台的道具画布：按地址参数画一个道具示例或一张主题色预览，把结果（部位、尺寸、出错）告诉外层页面
//   ?prop=mail      画道具 mail 的示例（示例在 props/samples.js）
//   ?scene=theme    画主题色预览：边界区域里放一个对话窗口、一个提示词框和一条标注
//   ?theme=coral    换主题色（加在 <html data-theme> 上，和视频工程里一样）
//   ?list=1         不画，只报出现有的道具名和有示例的道具名
//   ?id=…           外层页面给这块画布起的名字，回消息时带上，外层据此分辨是哪一块
// 外层页面发 { type: 'highlight', part: '名字' } 过来时框出那个部位；part 为空时取消
(function () {
  const logPrefix = '[desk-stage 道具画布]';
  const q = new URLSearchParams(location.search);
  const host = document.getElementById('stage-host');
  const hl = document.getElementById('stage-hl');
  const post = (msg) => { if (parent !== window) parent.postMessage({ source: 'cm-desk-stage', id: q.get('id'), ...msg }, '*'); };

  // 画布 1920×1080，四周留白后剩下的区域；小道具最多放大 2 倍，免得糊
  const FIT_W = 1680;
  const FIT_H = 840;
  const MAX_SCALE = 2;

  if (q.get('theme')) document.documentElement.setAttribute('data-theme', q.get('theme'));

  // 出错时画布上直接写出来，缩略图里也看得到
  function fail(msg) {
    console.error(`${logPrefix} ${msg}`);
    host.style.transform = '';
    host.innerHTML = `<div style="position:absolute;left:160px;top:420px;width:1600px;font-size:48px;line-height:1.5;color:#F0453A;font-weight:600">画不出来：${String(msg).replace(/</g, '&lt;')}</div>`;
    post({ type: 'error', message: String(msg) });
  }

  // 主题色预览：同一套道具换主题色后的样子
  function themeScene() {
    Props.zone(host, { x: 0, y: 0, w: 1560, h: 800, label: '公司网络' });
    // 区域名在左上角：窗口、提示词框都从它下面开始放，不压它
    const w = Props.win(host, {
      x: 80, y: 120, w: 620, h: 620, title: 'AI 助手', iconName: 'bot', meter: '上下文',
      messages: [{ from: 'user', text: '帮我写周报，只能用内部数据' }, { from: 'ai', text: '好的，先查本周的项目记录' }],
    });
    w.get('meter').style.opacity = '1';
    const g = w.get('gauge');
    (g.querySelector(':scope > i') || g.appendChild(document.createElement('i'))).style.width = '62%';
    Props.prompt(host, { x: 780, y: 160, w: 700, request: '帮我写一份本周周报', lines: [{ key: '要求', text: '只能用内部数据' }] });
    Props.note(host, { x: 780, y: 580, text: '内部部署的模型', tone: 'good', iconName: 'shield-check' });
    return host;
  }

  // 量出画好的东西占多大，缩放、居中到画布里
  function fit() {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const e of host.querySelectorAll('*')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
    }
    if (!isFinite(x0)) throw new Error('道具画出来是空的');
    const w = x1 - x0;
    const h = y1 - y0;
    const s = Math.min(FIT_W / w, FIT_H / h, MAX_SCALE);
    const tx = (1920 - w * s) / 2 - x0 * s;
    const ty = (1080 - h * s) / 2 - y0 * s;
    host.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    return { w: Math.round(w), h: Math.round(h), scale: +s.toFixed(2) };
  }

  // 框出一个部位
  function highlight(name) {
    if (!name) { hl.style.display = 'none'; return; }
    const el = host.querySelector(`[data-part="${CSS.escape(name)}"]`);
    if (!el) { hl.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    const pad = 8;
    Object.assign(hl.style, { display: 'block', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  }
  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'highlight') highlight(e.data.part);
  });

  async function main() {
    if (q.get('list')) {
      post({
        type: 'list',
        props: Object.keys(Props).filter((k) => typeof Props[k] === 'function' && k !== 'part'),
        samples: Object.keys(window.PropSamples || {}),
      });
      return;
    }
    const name = q.get('prop');
    let root;
    try {
      if (q.get('scene') === 'theme') root = themeScene();
      else {
        const sample = (window.PropSamples || {})[name];
        if (!sample) throw new Error(`道具「${name}」在 props/samples.js 里还没有示例`);
        root = sample.make(host);
        if (!root) throw new Error(`props/samples.js 里「${name}」的 make 没有返回道具`);
      }
      // 等字体加载完再量，免得尺寸按备用字体算
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(r));
      const size = fit();
      const own = root.matches && root.matches('[data-part]') ? [root.dataset.part] : [];
      const parts = [...new Set([...own, ...Array.from(root.querySelectorAll('[data-part]')).map((e) => e.dataset.part)])];
      post({ type: 'drawn', prop: name, parts, size });
    } catch (e) {
      fail(e.message || e);
    }
  }
  window.addEventListener('error', (e) => fail(e.message));
  main();
})();
