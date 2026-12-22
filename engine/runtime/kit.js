/*
 * 动效原语扩展 kit.js：光标操作、物件飞行、落点波纹、拦截回弹、边界变化
 * 依赖：cm.js、GSAP MotionPathPlugin
 * 所有方法的时间参数 at 都是场景本地时间（可用 S.t('L02@发送') 求得）
 */
(function () {
  gsap.registerPlugin(MotionPathPlugin);

  // 底色动画：gsap 从“透明”变到浅色时按透明的黑起步，中间会发灰。
  // 哪一头是全透明的，就借另一头的颜色、只变透明度，过程中一直是那个颜色
  const rgba = (c) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c);
    if (!m) return null;
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return v.length >= 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2], v[3] ?? 1] : null;
  };
  gsap.registerPlugin({
    name: 'backgroundColor',
    init(target, value) {
      if (!(target instanceof Element)) return false;
      const a = rgba(getComputedStyle(target).backgroundColor);
      // 终点可能写成变量、色名、十六进制：借元素自己量一下，马上还原
      const saved = target.style.backgroundColor;
      const trans = target.style.transition;
      target.style.transition = 'none';
      target.style.backgroundColor = '';
      target.style.backgroundColor = value;
      const ok = target.style.backgroundColor !== '';
      const b = ok ? rgba(getComputedStyle(target).backgroundColor) : null;
      target.style.backgroundColor = saved;
      target.style.transition = trans;
      if (!a || !b) return false; // 认不出的写法交回 gsap 自己处理
      this.a = a[3] === 0 ? [b[0], b[1], b[2], 0] : a;
      this.b = b[3] === 0 ? [a[0], a[1], a[2], 0] : b;
      this.el = target;
      this._props.push('backgroundColor');
      return true;
    },
    render(r, d) {
      const v = d.a.map((x, i) => x + (d.b[i] - x) * r);
      d.el.style.backgroundColor = `rgba(${v.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(255, x)))).join(',')},${Math.max(0, Math.min(1, v[3])).toFixed(4)})`;
    },
  });

  // 记录物件“当前位置”（构建期按时间顺序推进），用来计算下一段运动的起点。
  // x / y 是元素不带自身变换时左上角在镜头层里的位置，按实际外接框量出来，不依赖 style.left/top，
  // 所以非绝对定位的元素也能算对。
  // dx / dy 是 kit 累计的位移，s 是 kit 设置过的缩放，都从初始状态开始：构建时读到的 GSAP 值是“代码执行到这一行”的状态，
  // 不是时间线播到这一刻的状态，不能用。作者另外用 GSAP 动过 x / y / scale 的，由 settle 从时间线上读回来
  const posOf = (el, S) => {
    if (!el._p) {
      // 暂时去掉元素自身的变换来量布局位置；GSAP 的变换值缓存在 el._gsap 里，不受影响
      const saved = el.style.transform;
      el.style.transform = 'none';
      const r = CM.rectOf(el, S.camera);
      el.style.transform = saved;
      el._p = { x: r.x, y: r.y, dx: 0, dy: 0, s: 1 };
    }
    return el._p;
  };

  // 从时间线上读：到 at 这一刻，元素被移到了哪、缩放到多少，返回 { x, y, s }，每项 { end, v }，读不出的不给。
  // 每个方向只认最后结束的那一段；值写成 '+=50'、'105%'、函数的，或 from、关键帧、来回重复的，读不出终点。
  // arriving：正在路上的也算，按它要到的地方（指着一样东西时用）；不给就只认已经停下的（自己起飞时用）
  function lastMoves(el, tl, at, arriving = false) {
    const last = {};
    for (const tw of tl.getTweensOf(el)) {
      const v = tw.vars;
      if (v.runBackwards || v.keyframes || v.repeat) continue;
      let begin = tw.startTime();
      for (let p = tw.parent; p && p !== tl; p = p.parent) begin += p.startTime();
      const end = begin + tw.duration();
      if ((arriving ? begin : end) > at + 1e-3) continue;
      const tail = Array.isArray(v.motionPath?.path) ? v.motionPath.path[v.motionPath.path.length - 1] : null;
      const to = { x: tail ? tail.x : v.x, y: tail ? tail.y : v.y, s: v.scale };
      for (const k of ['x', 'y', 's']) {
        if (typeof to[k] === 'number' && (!last[k] || end >= last[k].end)) last[k] = { end, v: to[k] };
      }
    }
    return last;
  }

  // 作者自己写的 tl.to / fromTo 把元素移到了哪：读出来记进 _p，读不出的保持 kit 记的
  function settle(el, S, tl, at) {
    const st = posOf(el, S);
    const last = lastMoves(el, tl, at);
    if (last.x) st.dx = last.x.v;
    if (last.y) st.dy = last.y.v;
    if (last.s) st.s = last.s.v;
    return st;
  }

  // 飞行物如果是没定位的块元素，宽度会撑满整行，按中心算出的落点明显偏掉：直接报错说明原因
  function assertMovable(el, w, name) {
    const pos = getComputedStyle(el).position;
    if ((pos === 'static' || pos === 'relative') && w > CM.W * 0.9) {
      throw new Error(`[cm] S.${name}：物件 ${CM.describe(el)} 宽 ${Math.round(w)}px，接近整个画面，而且没有绝对定位。它会按整行的中心计算落点，看起来会飞偏。请给它 position:absolute 并设置 left / top，或改成 display:inline-block`);
    }
  }

  // 动作指着一段字之后，这段字还要读得清的时长（秒）：给观众读的时间
  const READ_HOLD = 1.0;

  // 到 at 这一刻元素在哪：构建时页面上量到的是它还没动的位置，要加上到这时为止的位移。
  // 元素自己、它外面的容器都算；S.fly 这类动作移的、作者用 tl.to 移的都从时间线上读，所以先写移动，再写指着它的动作。
  // 读不出的（写成 '+=50' 这类）用 kit 记下的位移；都没有就按还没动算，由机检报 link_detached
  function rectNow(el, S, tl, at) {
    const r = CM.rectOf(el, S.camera);
    let dx = 0;
    let dy = 0;
    for (let e = el; e && e !== S.camera; e = e.parentElement) {
      const last = lastMoves(e, tl, at, true);
      const [x, y] = [last.x ? last.x.v : e._p?.dx, last.y ? last.y.v : e._p?.dy];
      if (x != null) dx += x - (parseFloat(gsap.getProperty(e, 'x')) || 0);
      if (y != null) dy += y - (parseFloat(gsap.getProperty(e, 'y')) || 0);
    }
    return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h, cx: r.cx + dx, cy: r.cy + dy };
  }

  // 目标可以是元素（取中心或指定锚点）或 {x, y}
  function pointOf(S, tl, at, target, anchor = [0.5, 0.5]) {
    if (target && typeof target === 'object' && !(target instanceof Element) && 'x' in target) return target;
    const el = typeof target === 'string' ? S.$(target) : target;
    const r = rectNow(el, S, tl, at);
    return { x: r.x + r.w * anchor[0], y: r.y + r.h * anchor[1] };
  }

  // ================= 特写 =================
  // 自己画出一块的东西：有底色、边框、阴影，或是图
  const paints = (e) => {
    if (/^(img|video|canvas|svg)$/i.test(e.tagName)) return true;
    const cs = getComputedStyle(e);
    const solid = (c) => c && c !== 'transparent' && !/,\s*0\)$/.test(c);
    return solid(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none');
  };
  // 算一整件东西：自己画出一块的，或一个道具（有 .get 取部位，例如时间条由底条、刻度、几块内容拼成）
  const isThing = (e) => paints(e) || typeof e.get === 'function';
  // 推近后会露出半截的邻居：不含被拍的东西和它所在的那一件；整个在画外的不管（它可能正要进来）
  function neighbours(root, subject, keep, onFrame) {
    const out = [];
    for (const e of root.children) {
      if (keep.some((k) => k === e || k.contains(e))) continue;
      if (e.matches('.cm-svg, .p-cursor, .p-ripple, .cm-spot, script, style')) continue;
      if (e.contains(subject)) {
        // 只是分组用的外层：继续往里找；自己就是一张卡片、一个道具：它是被拍的那件东西，里面不收
        if (!isThing(e)) out.push(...neighbours(e, subject, keep, onFrame));
        continue;
      }
      if (keep.some((k) => e.contains(k))) continue;
      // 道具（人物、时间条）算一整件，一起收；拆开收会剩半张脸
      const alone = isThing(e) || !e.children.length || Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.nodeValue.trim());
      if (alone ? onFrame(e) : false) out.push(e);
      else if (!alone) out.push(...neighbours(e, subject, keep, onFrame));
    }
    return out;
  }

  CM.extend((S, tl, sc) => {
    const core = { focus: S.focus, wide: S.wide };
    let shot = null; // 正在拍的特写 { hidden, rec }
    // 镜头离开特写：收走的邻居趁镜头动得最快时放回来（放慢了会看到半透明的人）；still 里的下一个特写还要收，接着藏
    const leave = (at, dur, still = []) => {
      if (!shot) return;
      const back = shot.hidden.filter((e) => !still.includes(e));
      if (back.length) tl.to(back, { filter: 'opacity(1)', duration: Math.max(0.01, dur * 0.25), ease: 'power1.inOut' }, at + dur * 0.35);
      shot.rec.to = sc.start + at + dur;
      shot = null;
    };
    return {
      focus(target, o = {}) { leave(o.at ?? 0, o.dur ?? 1.1); return core.focus(target, o); },
      wide(o = {}) { leave(o.at ?? 0, o.dur ?? 1.0); return core.wide(o); },

      /**
       * 特写：把镜头推到一件东西跟前，让它占满画面的大半。倍数、镜头中心自动算，字幕带留出来；
       * 旁边会被画框切成半截的东西自动收走，镜头离开时放回来。讲细节、讲“就是这一处”时用它，不用自己算倍数。
       * target：要看清的那一处；frame：连着它一起框进来的东西（例如整张卡片），不给就只框 target
       * fill：占画面多宽（0.3–0.9，默认 0.5）；max：最多放大几倍（默认 2.8）
       * until：到这个时间拉回全景；不给就一直停在特写，直到下一次 S.closeup、S.focus 或 S.wide
       * keep：旁边哪几件不要收走（例如马上要从边上飞进来的）
       * 目标在一张卡片里时，卡片里别的内容照常留着，被画框切到是正常的特写；不要自己藏掉，藏了会剩一大块空白
       * 目标要先停稳再拍。返回推到位的时间
       */
      closeup(target, { frame = null, fill = 0.5, max = 2.8, at = 0, dur = 0.9, until = null, keep = [], ease = 'power3.inOut', sfx = null } = {}) {
        const el = typeof target === 'string' ? S.$(target) : target;
        const box = typeof frame === 'string' ? S.$(frame) : frame || el;
        if (!(el instanceof Element)) throw new Error('[cm] S.closeup 找不到目标：' + target);

        // 字幕带以上能用的一块：上边 54，下边 930
        const [top, bottom] = [54, 930];
        const mid = (top + bottom) / 2;
        const r = rectNow(box, S, tl, at);
        const f = Math.max(0.3, Math.min(0.9, fill));
        const scale = Math.max(1, Math.min(max, (f * CM.W) / r.w, (Math.min(0.92, f + 0.25) * (bottom - top)) / r.h));
        core.focus({ x: r.cx, y: r.cy }, { scale, at, dur, ease, dy: mid - CM.H / 2, sfx });

        const onFrame = (e) => {
          const q = rectNow(e, S, tl, at);
          if (q.w < 2 || q.h < 2) return false;
          const L = CM.W / 2 + (q.x - r.cx) * scale;
          const T = mid + (q.y - r.cy) * scale;
          const R = L + q.w * scale;
          const B = T + q.h * scale;
          const seen = R > 0 && L < CM.W && B > 0 && T < CM.H;
          return seen && (L < 0 || R > CM.W || T < 0 || B > CM.H);
        };
        const keeps = (Array.isArray(keep) ? keep : [keep]).map((k) => (typeof k === 'string' ? S.$(k) : k)).filter(Boolean);
        const hidden = neighbours(S.camera, box, keeps, onFrame);
        const already = shot ? shot.hidden : [];
        leave(at, dur, hidden);
        // 用滤镜收，不动透明度：不和这些东西自己的出场、退场打架
        const fresh = hidden.filter((e) => !already.includes(e));
        if (fresh.length) tl.fromTo(fresh, { filter: 'opacity(1)' }, { filter: 'opacity(0)', duration: dur * 0.6, ease: 'power1.inOut', immediateRender: false }, at);
        // 被拍的那一整件：目标外面最外一层算一整件的东西（例如整张卡片、整个道具）
        let body = box;
        for (let p = box.parentElement; p && p !== S.camera; p = p.parentElement) if (isThing(p)) body = p;
        const rec = { els: [body], from: sc.start + at, to: Infinity };
        CM.state.closeups.push(rec);
        shot = { hidden, rec };
        if (until != null) S.wide({ at: until });
        return at + dur;
      },
    };
  });

  CM.extend((S, tl) => ({
    /** 光标移动到目标。光标尖端对准目标点 */
    cursorTo(cur, target, { at = 0, dur = 0.7, ease = 'power3.inOut', anchor } = {}) {
      const p = pointOf(S, tl, at, target, anchor);
      const st = posOf(cur, S);
      const nx = p.x - st.x;
      const ny = p.y - st.y;
      // 光标走一条轻微弧线，比直线更像人手
      const mx = (st.dx + nx) / 2 + (ny - st.dy) * 0.12;
      const my = (st.dy + ny) / 2 - (nx - st.dx) * 0.12;
      tl.to(cur, { motionPath: { path: [{ x: st.dx, y: st.dy }, { x: mx, y: my }, { x: nx, y: ny }], curviness: 1.1 }, duration: dur, ease }, at);
      st.dx = nx;
      st.dy = ny;
      st.wx = p.x;
      st.wy = p.y;
    },

    /** 点击：光标下压 + 波纹 + 音效 */
    click(cur, { at = 0, sfx = 'click' } = {}) {
      const st = posOf(cur, S);
      tl.to(cur, { scale: 0.82, duration: 0.08, ease: 'power2.in', transformOrigin: '0 0' }, at);
      tl.to(cur, { scale: 1, duration: 0.22, ease: 'back.out(3)' }, at + 0.08);
      const rip = cur._ripple;
      if (rip) {
        tl.fromTo(rip, { left: st.wx, top: st.wy, scale: 0.3, opacity: 0.9 }, { scale: 1.4, opacity: 0, duration: 0.5, ease: 'power2.out', immediateRender: false }, at + 0.04);
      }
      if (sfx) S.cue(at, sfx);
    },

    /**
     * 物件沿弧线飞到目标：物件中心对准目标点。arc：弧高（负值向上拱）。
     * land：落地时顺着落地方向压扁再弹回（不倾斜）。scale：飞行中同时缩放，缩放中心固定为物件中心。
     * 物件之前自己用 tl.to 改过 x / y 的，从它停下的地方起飞；所以先写前面的移动，再写 S.fly
     */
    fly(el, target, { at = 0, dur = 1.0, arc = -160, ease = 'power2.inOut', anchor = [0.5, 0.5], land = true, sfx = 'whoosh', landSfx = null, scale = null } = {}) {
      const p = pointOf(S, tl, at, target, anchor);
      const st = settle(el, S, tl, at);
      const w = el.offsetWidth ?? el.getBoundingClientRect().width;
      const h = el.offsetHeight ?? el.getBoundingClientRect().height;
      assertMovable(el, w, 'fly');
      const nx = p.x - st.x - w / 2;
      const ny = p.y - st.y - h / 2;
      const mx = (st.dx + nx) / 2;
      const my = (st.dy + ny) / 2 + arc;
      const vars = { motionPath: { path: [{ x: st.dx, y: st.dy }, { x: mx, y: my }, { x: nx, y: ny }], curviness: 1.25 }, duration: dur, ease };

      // 缩放以中心为准：transform-origin 不在中心时会一边飞一边漂
      if (scale != null) {
        vars.scale = scale;
        vars.transformOrigin = '50% 50%';
      }
      tl.to(el, vars, at);
      if (scale != null) st.s = scale;

      // 落地：按最后一段的运动方向决定压扁方向，横着撞进去就左右压扁，落下来就上下压扁
      if (land) S.squash(el, { at: at + dur - 0.02, amount: 0.07, dir: Math.abs(nx - mx) > Math.abs(ny - my) ? 'x' : 'y' });
      if (sfx) S.cue(at, sfx);
      if (landSfx) S.cue(at + dur - 0.02, landSfx);
      st.dx = nx;
      st.dy = ny;
      return at + dur;
    },

    /**
     * 受力压扁再弹回：落地、撞上、被按下时用，只改缩放、不动位置。
     * dir：'y' 上下压扁（落下、被按下），'x' 左右压扁（横着撞上）。amount：压扁幅度，0.07 约等于压扁 7%。
     * base：元素此刻的缩放。kit 设置过的缩放会自动记住；作者另外用 GSAP 缩放过元素时要传入，否则会跳回 1
     */
    squash(el, { at = 0, amount = 0.08, dir = 'y', base = null, sfx = null } = {}) {
      const st = posOf(el, S);
      const b = base ?? st.s ?? 1;
      const thin = 1 - amount;
      const wide = 1 + amount * 0.6;
      const press = dir === 'x' ? { scaleX: b * thin, scaleY: b * wide } : { scaleX: b * wide, scaleY: b * thin };
      // 没缩放过的元素以接触面为支点压扁，更像真的压在东西上；缩放过的元素保持中心，避免换支点时跳位
      if (b === 1 && dir === 'y') press.transformOrigin = '50% 100%';
      else press.transformOrigin = '50% 50%';
      const back = CM.spring({ stiffness: 420, damping: 16 });
      tl.to(el, { ...press, duration: 0.07, ease: 'power2.out' }, at);
      tl.to(el, { scaleX: b, scaleY: b, duration: back.duration, ease: back.ease }, at + 0.07);
      if (sfx) S.cue(at, sfx);
      return at + 0.07 + back.duration;
    },

    /** 物件到目标位置的时间：用于在飞行途中某一刻触发别的事（例如越过边界的瞬间） */
    flyProgressTime(at, dur, fraction) {
      return at + dur * fraction;
    },

    /** 在某点放一个扩散波纹（强调落点、越界点） */
    pulse(point, { at = 0, color = 'var(--accent)', size = 120, width = 4, times = 1 } = {}) {
      const p = pointOf(S, tl, at, point);
      for (let i = 0; i < times; i++) {
        const r = document.createElement('div');
        Object.assign(r.style, {
          position: 'absolute', left: p.x - size / 2 + 'px', top: p.y - size / 2 + 'px', width: size + 'px', height: size + 'px',
          borderRadius: '50%', border: `${width}px solid ${color}`, opacity: 0, pointerEvents: 'none', zIndex: 40,
        });
        S.camera.appendChild(r);
        tl.fromTo(r, { scale: 0.2, opacity: 1 }, { scale: 1.6, opacity: 0, duration: 0.8, ease: 'power2.out', immediateRender: false }, at + i * 0.18);
      }
    },

    /** 拦截：物件冲向边界点，撞上后回弹并停住，同时打“拦住”音效 */
    hitAndBounce(el, wallPoint, { at = 0, dur = 0.55, back = 60, sfx = 'block' } = {}) {
      const st = posOf(el, S);
      const w = el.offsetWidth ?? el.getBoundingClientRect().width;
      const h = el.offsetHeight ?? el.getBoundingClientRect().height;
      assertMovable(el, w, 'hitAndBounce');
      const nx = wallPoint.x - st.x - w;
      const ny = wallPoint.y - st.y - h / 2;
      tl.to(el, { x: nx, y: ny, duration: dur, ease: 'power2.in' }, at);
      tl.to(el, { x: nx - back, duration: 0.5, ease: 'back.out(2)' }, at + dur);
      if (sfx) S.cue(at + dur, sfx);
      st.dx = nx - back;
      st.dy = ny;
      return at + dur;
    },

    /** 现场标注入场（Props.note 生成的元素）：图标弹入，文字整行从遮罩里升起。入场前本来就看不见，不用自己先藏 */
    noteIn(note, { at = 0, sfx = null } = {}) {
      // 整条被作者设成透明、又没写让它显出来的动作：到时间显出来，否则里面的图标和文字动了也看不见
      if (parseFloat(getComputedStyle(note).opacity) < 0.01 && !tl.getTweensOf(note).length) tl.set(note, { opacity: 1 }, at);
      const ic = note.querySelector('.p-icon');
      const tx = note.querySelector('.cm-mask-in');
      if (ic) S.enter(ic, { opacity: 0, scale: 0.4, rotation: -20 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.5, ease: 'back.out(2.2)' }, at);
      if (tx) S.enter(tx, { y: '110%' }, { y: '0%', duration: 0.7, ease: 'power4.out' }, at + (ic ? 0.08 : 0));
      if (sfx) S.cue(at, sfx);
    },

    /** 渐显（只用于道具、标注入场；文字优先用 S.rise） */
    appear(sel, { at = 0, dur = 0.6, y = 24, scale = 0.96, ease = 'power3.out', stagger = 0.08, sfx = null } = {}) {
      const els = typeof sel === 'string' ? S.$$(sel) : [].concat(sel);
      S.enter(els, { opacity: 0, y, scale }, { opacity: 1, y: 0, scale: 1, duration: dur, ease, stagger }, at);
      if (sfx) S.cue(at, sfx);
    },

    /** 退场 */
    vanish(sel, { at = 0, dur = 0.45, y = -12, ease = 'power2.in' } = {}) {
      const els = typeof sel === 'string' ? S.$$(sel) : [].concat(sel);
      tl.to(els, { opacity: 0, y, duration: dur, ease }, at);
    },

    // ================= 文档类载体上的呈现动作 =================

    /**
     * 先撑开再落入：给自动长高的容器（提示词框、清单、对话区）加一行。
     * 先把这一行的空位从 0 撑到原高，周围的内容跟着让开；空位快撑好时内容从上方落进去。
     * 元素要事先放在容器里的最终位置（道具生成时就带上），不要自己改高度。
     * 收起状态在场景 0 秒才生效，所以构建时量到的位置都是“全部加完”的最终布局。
     * 多个元素按 stagger 依次加入。返回最后一行落定的时间
     */
    insert(sel, { at = 0, dur = 0.34, stagger = 0.28, drop = 18, ease = 'power2.inOut', sfx = 'tap' } = {}) {
      const els = S.$$(sel);
      if (!els.length) throw new Error('[cm] S.insert 找不到元素：' + sel);
      let end = at;
      els.forEach((el, i) => {
        const t = at + i * stagger;
        const cs = getComputedStyle(el);
        const px = (k) => parseFloat(cs[k]) || 0;
        const full = {
          height: el.offsetHeight,
          paddingTop: px('paddingTop'), paddingBottom: px('paddingBottom'),
          marginTop: px('marginTop'), marginBottom: px('marginBottom'),
          borderTopWidth: px('borderTopWidth'), borderBottomWidth: px('borderBottomWidth'),
        };
        const shut = { height: 0, paddingTop: 0, paddingBottom: 0, marginTop: full.marginTop, marginBottom: full.marginBottom, borderTopWidth: 0, borderBottomWidth: 0 };

        // 父容器用 gap 排列时，0 高的空位仍占着一个 gap，加入时会先跳一下：用负外边距抵掉
        const pcs = getComputedStyle(el.parentElement);
        const column = pcs.display.includes('grid') || (pcs.display.includes('flex') && pcs.flexDirection.startsWith('column'));
        const gap = column ? parseFloat(pcs.rowGap) || 0 : 0;
        if (gap) {
          if (el.previousElementSibling) shut.marginTop -= gap;
          else shut.marginBottom -= gap;
        }

        // 撑开空位
        el.style.overflow = 'hidden';
        S.enter(el, shut, { ...full, duration: dur, ease }, t);

        // 内容落入：空位撑开六成时开始
        const kids = Array.from(el.children);
        const land = t + dur * 0.6;
        S.enter(kids.length ? kids : el, { opacity: 0, y: -drop }, { opacity: 1, y: 0, duration: 0.42, ease: 'back.out(1.6)', stagger: 0.04 }, land);
        if (sfx) S.cue(land, sfx);
        end = land + 0.42;
      });
      return end;
    },

    /**
     * 荧光笔标记：在文字底下从左往右刷一道底色，用来指出“就是这里”。
     * tone：warn（有问题、缺东西）、good（改对了）、bad（错误）、accent（提请注意）。
     * 画在元素自己的背景上，不插子元素；元素原本的背景图会被替换。
     * until：到这个时间淡掉（不给则一直留着）。返回刷完的时间
     */
    mark(sel, { at = 0, dur = 0.42, tone = 'warn', until = null, sfx = null } = {}) {
      const els = S.$$(sel);
      if (!els.length) throw new Error('[cm] S.mark 找不到元素：' + sel);
      els.forEach((el) => {
        if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
        el.classList.add('cm-fx');
        tl.set(el, { '--mk-c': `var(--${tone}-soft)`, '--mk-o': 1 }, at);
        S.enter(el, { '--mk': 0 }, { '--mk': 1, duration: dur, ease: 'power2.out' }, at);
        if (until != null) tl.to(el, { '--mk-o': 0, duration: 0.35, ease: 'power1.inOut' }, until);
        // 刷底色就是在指这段字：从刷开始到刷完后一会儿，这段字要读得清（界面小字也查字号）
        S.read(el, { at, until: at + dur + READ_HOLD, by: 'S.mark' });
      });
      if (sfx) S.cue(at, sfx);
      return at + dur;
    },

    /**
     * 划掉：一道线从左往右划过文字。划线是有意压在字上的，会自动声明（cm info 里能看到）。
     * 不要在划掉之后再对同一个元素用 S.type（打字会清空元素内容，连划线一起清掉）
     */
    strike(sel, { at = 0, dur = 0.25, tone = 'bad', reason = '划掉作废的内容' } = {}) {
      const els = S.$$(sel);
      if (!els.length) throw new Error('[cm] S.strike 找不到元素：' + sel);
      els.forEach((el) => {
        const cs = getComputedStyle(el);
        if (cs.display === 'inline') el.style.display = 'inline-block';
        if (cs.position === 'static') el.style.position = 'relative';
        const ln = document.createElement('i');
        ln.className = `cm-strike is-${tone}`;
        // 块元素比里面的字宽（撑满整行）：线只画到字的两头，不横跨整行。按比例算，不受缩放影响
        const range = document.createRange();
        range.selectNodeContents(el);
        const [b, w] = [el.getBoundingClientRect(), range.getBoundingClientRect()];
        if (b.width > 0 && w.width > 0 && w.width < b.width * 0.95) {
          const pad = w.width * 0.04;
          ln.style.left = ((w.left - pad - b.left) / b.width) * 100 + '%';
          ln.style.right = ((b.right - w.right - pad) / b.width) * 100 + '%';
        }
        el.appendChild(ln);
        S.declare(ln, 'over', reason);
        S.enter(ln, { scaleX: 0 }, { scaleX: 1, duration: dur, ease: 'power2.inOut' }, at);
        S.read(el, { at, until: at + dur + READ_HOLD, by: 'S.strike' });
      });
      return at + dur;
    },

    /**
     * 原地改写：同一个位置上，旧内容被划掉、淡出，新内容升起并刷上底色。
     * 旧内容和新内容叠在同一格里，格子宽度取两者较大的，所以改写时同一行的其他东西不会跳。
     * 元素上原有的荧光笔标记会在改写开始时淡掉。
     * 同一处可以改好几次，按时间先后写。text 可以是文字或一小段 HTML。返回改写完成的时间
     */
    rewrite(sel, text, { at = 0, strike = true, tone = 'good', mark = true, sfx = 'tap' } = {}) {
      const el = typeof sel === 'string' ? S.$(sel) : sel;
      if (!el) throw new Error('[cm] S.rewrite 找不到元素：' + sel);
      // 同一处改过一次的，上次的新字就是这次的旧字，直接接着用；再包一层会散架
      let old = el.classList.contains('cm-rw') ? [...el.children].filter((c) => c.matches('.cm-rw-new')).pop() : null;
      if (old) old.style.position = 'relative';
      else {
        old = document.createElement('span');
        old.className = 'cm-rw-old';
        while (el.firstChild) old.appendChild(el.firstChild);
        el.appendChild(old);
      }
      const nu = document.createElement('span');
      nu.className = 'cm-rw-new';
      nu.innerHTML = text;
      el.classList.add('cm-rw');
      // 叠放靠 inline-grid：直接写在元素上，道具自己的 display 样式（例如 inline-block）不会把它盖掉
      el.style.display = 'inline-grid';
      el.appendChild(nu);

      const t1 = at + (strike ? 0.2 : 0);
      if (strike) S.strike(old, { at, dur: 0.22, reason: '改写：划掉旧内容' });
      if (el.classList.contains('cm-fx')) tl.to(el, { '--mk-o': 0, duration: 0.3, ease: 'power1.inOut' }, t1);
      // 旧字先走干净，新字再来：两层字叠着，哪一层都读不清
      tl.to(old, { opacity: 0, y: -10, duration: 0.18, ease: 'power1.in' }, t1);
      S.enter(nu, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out' }, t1 + 0.18);
      if (mark) S.mark(nu, { at: t1 + 0.3, tone });
      if (sfx) S.cue(t1 + 0.18, sfx);
      return t1 + 0.67;
    },

    /**
     * 印章：盖在目标（文档、卡片）上。从放大、透明的状态压下来，落定时目标轻轻一震。
     * 印章本来就是斜着盖的，倾斜会自动声明；默认自动找一块不压字、不压图标的地方（从 prefer 附近找起）。
     * prefer：在目标里的相对位置 [横, 竖]，0–1。目标小、章显得太大时，在 style.css 里改 .cm-stamp 的 font-size，大小按字号走。
     * 目标小的，章会自动缩小，或骑在边角上让开字。
     * over：只给“作废、驳回”这类要盖住内容的章用；“通过、已定”的章不要传，观众还要读下面的字。确实要盖在字上时写理由，这时不避让，盖在 prefer 处并声明有意压盖。
     * 返回印章元素
     */
    stamp(target, text, { at = 0, tone = 'bad', tilt = -8, prefer = [0.78, 0.3], iconName = null, over = null, sfx = 'thud', impact = true } = {}) {
      const ref = typeof target === 'string' ? S.$(target) : target;
      if (!ref) throw new Error('[cm] S.stamp 找不到目标：' + target);
      ensurePositioned(ref);
      const st = document.createElement('div');
      st.className = `cm-stamp is-${tone}`;
      st.innerHTML = (iconName ? window.icon(iconName) : '') + `<span>${text}</span>`;
      ref.appendChild(st);

      // 印章转过之后的外接框，用来判断压不压字
      const a = Math.abs(tilt) * Math.PI / 180;
      let w, h, bw, bh;
      const measure = () => {
        w = st.offsetWidth;
        h = st.offsetHeight;
        bw = w * Math.cos(a) + h * Math.sin(a);
        bh = w * Math.sin(a) + h * Math.cos(a);
      };
      measure();
      const W = ref.clientWidth;
      const H = ref.clientHeight;
      const want = { x: W * prefer[0], y: H * prefer[1] };

      let c = want;
      if (over) {
        S.declare(st, 'over', over);
      } else {
        // 字和图标（对勾、叉）都让开
        const texts = textBoxesIn(ref, st);
        const rb = ref.getBoundingClientRect();
        const rk = rb.width / (ref.offsetWidth || rb.width) || 1;
        ref.querySelectorAll('svg.p-icon, .p-icon').forEach((g) => {
          const q = g.getBoundingClientRect();
          if (st.contains(g) || q.width < 1) return;
          texts.push({ x: (q.left - rb.left) / rk - ref.clientLeft, y: (q.top - rb.top) / rk - ref.clientTop, w: q.width / rk, h: q.height / rk });
        });
        const free = (cx, cy) => !texts.some((r) => overlap(r, { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh }, 12));
        const near = (list) => list.sort((p, q) => dist(p, want) - dist(q, want)).find((p) => free(p.x, p.y));
        c = near(gridSpots(W, H, bw, bh, 20));
        // 目标小、放不下：先把章缩到 28px 字号再找；还不行就骑在目标的边角上，探出去不到一半
        if (!c) {
          const base = parseFloat(getComputedStyle(st).fontSize);
          if (base > 28) {
            st.style.fontSize = '28px';
            st.style.padding = '3px 12px';
            st.style.borderWidth = '4px';
            measure();
            c = near(gridSpots(W, H, bw, bh, 8));
          }
          if (!c && getComputedStyle(ref).overflow === 'visible') c = near(gridSpots(W, H, bw, bh, -Math.min(bw, bh) * 0.45));
        }
        if (!c) {
          console.warn(`[cm] S.stamp「${text}」：目标里找不到不压字的地方，盖在 prefer 处。确实要压字请传 over: '理由'`);
          c = want;
        }
      }
      st.style.left = c.x - w / 2 + 'px';
      st.style.top = c.y - h / 2 + 'px';
      gsap.set(st, { rotation: tilt });
      S.declare(st, 'tilt', '印章盖下本来就是斜的');

      // 压下：最后一下加速，落定后微微回弹
      S.enter(st, { opacity: 0, scale: 1.7 }, { opacity: 1, scale: 1, duration: 0.2, ease: 'power3.in' }, at);
      tl.to(st, { scale: 1.035, duration: 0.06, ease: 'power1.out' }, at + 0.2);
      tl.to(st, { scale: 1, duration: 0.2, ease: 'power2.out' }, at + 0.26);
      if (impact) S.squash(ref, { at: at + 0.2, amount: 0.012 });
      if (sfx) S.cue(at + 0.2, sfx);
      return st;
    },

    /**
     * 徽章：实心胶囊，压在目标的角上弹出，不旋转。
     * place：先试哪个角，'tr' 右上、'tl' 左上、'br' 右下、'bl' 左下；这个角会碰到字就换下一个角。
     * 返回徽章元素
     */
    badge(target, text, { at = 0, tone = 'good', iconName = 'check', place = 'tr', sfx = 'success' } = {}) {
      const ref = typeof target === 'string' ? S.$(target) : target;
      if (!ref) throw new Error('[cm] S.badge 找不到目标：' + target);
      ensurePositioned(ref);
      const b = document.createElement('div');
      b.className = `cm-badge is-${tone}`;
      b.innerHTML = (iconName ? window.icon(iconName) : '') + `<span>${text}</span>`;
      ref.appendChild(b);

      const w = b.offsetWidth;
      const h = b.offsetHeight;
      const W = ref.clientWidth;
      const H = ref.clientHeight;
      // 骑在角上：大部分在目标里，露出一点
      const corners = {
        tr: { x: W - w * 0.82, y: -h * 0.5 },
        tl: { x: -w * 0.18, y: -h * 0.5 },
        br: { x: W - w * 0.82, y: H - h * 0.5 },
        bl: { x: -w * 0.18, y: H - h * 0.5 },
      };
      const order = [place, ...Object.keys(corners).filter((k) => k !== place)];
      const texts = textBoxesIn(ref, b);
      let pick = order.find((k) => !texts.some((r) => overlap(r, { ...corners[k], w, h }, 10)));
      if (!pick) {
        console.warn(`[cm] S.badge「${text}」：四个角都会碰到字，放在 ${place}`);
        pick = place;
      }
      b.style.left = corners[pick].x + 'px';
      b.style.top = corners[pick].y + 'px';

      // 缩放走弹簧（有回弹），不透明度单独快速淡入：弹簧曲线会在 1 上下来回，套在不透明度上会闪
      const sp = CM.spring('bouncy');
      S.enter(b, { scale: 0.4 }, { scale: 1, duration: sp.duration, ease: sp.ease }, at);
      S.enter(b, { opacity: 0 }, { opacity: 1, duration: 0.16, ease: 'power1.out' }, at);
      if (sfx) S.cue(at, sfx);
      return b;
    },

    // ================= 连线 =================

    /**
     * 连线：从一个元素（或点）连到另一个元素（或点），可带端点圆点、箭头。
     * 从哪一侧出、从哪一侧进、端点位置、箭头朝向、拐角，都由引擎按两端元素的实际位置算出来。
     * 不要自己画 <line> / <path> 再摆圆点和箭头：端点对不齐、箭头歪、拐出锐角发卡弯，都是手画时的常见毛病。
     * from / to：元素、{x, y}，或 { el, side, along, align }
     *   side：不写时自动选：两端左右分开就连相对的左右两侧，上下分开就连相对的上下两侧；也可指定 'left' / 'right' / 'top' / 'bottom'
     *   along：点在这条边上的位置，0–1，默认 0.5（边的中点）
     *   align：取这条边上和某个元素中心对齐的点（也可以给坐标数值），例如“提示词框右边、和第 2 行同高”
     * route：'straight' 直线（默认）、'elbow' 直角折线（拐角倒圆）、'curve' 平滑曲线。via：直线经过的中间点
     * ends：[起点, 终点]，每端 'none' / 'dot' / 'arrow'，默认 ['none', 'arrow']
     * gap：端点离元素边的距离。tone：颜色，同 S.mark。
     * 拐弯超过 90°（锐角、发卡弯）、指定的出入方向要走回头路时直接报错，说明怎么改。
     * 返回连线的 svg 元素（可用 S.vanish 收掉），它的 doneAt 是画完的时间
     */
    connect(from, to, { at = 0, dur = 0.5, route = 'straight', via = null, ends = ['none', 'arrow'], tone = 'accent', width = 4, gap = 14, radius = 22, ease = 'power2.inOut', sfx = null } = {}) {
      if (!LINK_ROUTES.includes(route)) throw new Error(`[cm] S.connect 的 route 只能是 ${LINK_ROUTES.join(' / ')}，收到：${route}`);
      ends.forEach((k) => { if (!LINK_ENDS.includes(k)) throw new Error(`[cm] S.connect 的 ends 每端只能是 ${LINK_ENDS.join(' / ')}，收到：${k}`); });
      const rect = (el) => CM.rectOf(el, S.camera);
      const fa = linkEnd(S, from);
      const ta = linkEnd(S, to);
      // 连线对齐的行（align 给的是元素时）就是这条线在指的内容
      for (const e of [fa, ta]) if (e.align instanceof Element) S.read(e.align, { at, until: at + dur + READ_HOLD, by: 'S.connect 对齐的行' });
      const name = `S.connect(${fa.el ? CM.describe(fa.el) : '点'} → ${ta.el ? CM.describe(ta.el) : '点'})`;
      pickSides(fa, ta, gap, rect, name);
      const A = linkAnchor(fa, gap, rect);
      const B = linkAnchor(ta, gap, rect);
      if (A.outside || B.outside) throw new Error(`[cm] ${name}：align 指的位置不在${A.outside ? '起点' : '终点'}那条边的范围里，线会悬在元素外面。换一条边，或换一个对齐的元素`);
      const head = { len: 4 * width + 2, half: 2.25 * width };
      const trim = head.len * 0.55;
      const trimA = ends[0] === 'arrow' ? trim : 0;
      const trimB = ends[1] === 'arrow' ? trim : 0;

      // ---------- 走线：直线、直角折线算出拐点，曲线算出控制点 ----------
      let d;
      let uA; // 起点处的行进方向
      let uB; // 终点处的行进方向
      if (route === 'curve') {
        if (via) throw new Error(`[cm] ${name}：via 只能和 route: 'straight' 一起用`);
        const nA = A.n || unit(sub(B, A));
        const nB = B.n || unit(sub(A, B));
        assertFacing(A, B, nA, nB, name);
        uA = nA;
        uB = scale(nB, -1);
        const a = add(A, scale(uA, trimA));
        const b = add(B, scale(nB, trimB));
        // 两端各留一小段直线：箭头落在直的那段上，进箭头的线和箭头朝向一致（曲线末端还在拐时，箭头看起来是歪的）
        const dn = Math.abs(dot(sub(b, a), nA));
        const stem = Math.min(16, dn * 0.2);
        const a1 = add(a, scale(nA, stem));
        const b1 = add(b, scale(nB, stem));
        // 控制臂沿出入方向伸出：横向跨得越远臂越长，末端才不会急拐成钩；但不超过两端在出入方向上的距离，曲线不往回绕
        const arm = (p, q, n) => {
          const along = Math.abs(dot(sub(q, p), n));
          const across = Math.abs(dot(sub(q, p), { x: -n.y, y: n.x }));
          return Math.max(24, Math.min(along, 0.5 * along + 0.3 * across));
        };
        const c1 = add(a1, scale(nA, arm(a1, b1, nA)));
        const c2 = add(b1, scale(nB, arm(b1, a1, nB)));
        d = `M${fx(a.x)} ${fx(a.y)} L${fx(a1.x)} ${fx(a1.y)} C${fx(c1.x)} ${fx(c1.y)} ${fx(c2.x)} ${fx(c2.y)} ${fx(b1.x)} ${fx(b1.y)} L${fx(b.x)} ${fx(b.y)}`;
      } else {
        const pts = route === 'elbow' ? elbowPoints(A, B, head.len + 20, name) : [A, ...(via || []).map((p) => ({ x: p.x, y: p.y })), B];
        if (route === 'straight' && !via) snapStraight(pts, A, B);
        assertTurns(pts, name);
        assertLeaves(pts, A, B, name);
        uA = unit(sub(pts[1], pts[0]));
        uB = unit(sub(pts[pts.length - 1], pts[pts.length - 2]));
        d = roundedPath(pts, radius, trimA, trimB, name);
      }

      // ---------- 画出来：线、端点圆、箭头都在同一个 svg 里，坐标就是镜头层坐标 ----------
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'cm-svg cm-link');
      svg.style.color = `var(--${tone})`;
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('class', 'cm-link-line');
      path.setAttribute('d', d);
      path.setAttribute('stroke-width', width);
      svg.appendChild(path);
      S.camera.appendChild(svg);

      // 生成的线再按观众看到的样子量一遍：曲线也不允许拐出锐角
      const turn = sharpestTurn(sampleLine(path));
      if (turn.deg > 100) throw new Error(`[cm] ${name}：线在 (${Math.round(turn.x)}, ${Math.round(turn.y)}) 附近急转 ${Math.round(turn.deg)}°，会拐出锐角或发卡弯。换一组出入的边，或改用 route: 'elbow'`);

      const R = 1.75 * width;
      const parts = { path, dots: [], heads: [] };
      const mkDot = (p) => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('class', 'cm-link-dot');
        c.setAttribute('cx', fx(p.x));
        c.setAttribute('cy', fx(p.y));
        c.setAttribute('r', R);
        c.setAttribute('stroke-width', width);
        svg.appendChild(c);
        parts.dots.push(c);
        return c;
      };
      // 箭头：尖端在原点、朝 +x 的三角形，平移到端点、按行进方向转好。只改 transform 属性，不经过 GSAP 的变换原点
      const mkHead = (p, u) => {
        const h = document.createElementNS(NS, 'path');
        h.setAttribute('class', 'cm-link-head');
        h.setAttribute('d', `M0 0 L${-head.len} ${-head.half} L${-head.len} ${head.half} Z`);
        h.setAttribute('stroke-width', Math.max(1.5, width * 0.5));
        const deg = fx((Math.atan2(u.y, u.x) * 180) / Math.PI);
        h.dataset.deg = deg;
        svg.appendChild(h);
        parts.heads.push(h);
        return { h, tf: (s) => `translate(${fx(p.x)} ${fx(p.y)}) rotate(${deg}) scale(${s})` };
      };

      // 出场顺序：起点圆点 → 描线 → 终点圆点或箭头
      const t0 = at + (ends[0] === 'dot' ? 0.05 : 0);
      const done = t0 + dur;
      const pop = (el, t) => S.enter(el, { attr: { r: 0 }, opacity: 0 }, { attr: { r: R }, opacity: 1, duration: 0.25, ease: 'back.out(2)' }, t);
      const grow = (hd, t) => {
        hd.h.setAttribute('transform', hd.tf(1));
        S.enter(hd.h, { opacity: 0, attr: { transform: hd.tf(0.3) } }, { opacity: 1, attr: { transform: hd.tf(1) }, duration: 0.2, ease: 'back.out(2)' }, t);
      };
      if (ends[0] === 'dot') pop(mkDot(A), at);
      if (ends[0] === 'arrow') grow(mkHead(A, scale(uA, -1)), at);
      S.draw(path, { at: t0, dur, ease });
      if (ends[1] === 'dot') pop(mkDot(B), done - 0.05);
      if (ends[1] === 'arrow') grow(mkHead(B, uB), done - 0.12);
      if (sfx) S.cue(at, sfx);

      // 登记给机检：两端挂在哪个元素的哪条边上、画出来的端点在哪，用来核对“线有没有脱开元素”
      svg.__cmLink = { name, from: fa, to: ta, gap, A: { x: A.x, y: A.y }, B: { x: B.x, y: B.y }, ends: ends.slice(), parts };
      svg.doneAt = done + 0.2;
      return svg;
    },

    // ================= 指出细节 =================

    /**
     * 圈出：像拿笔在纸上圈一下，围着目标画一个椭圆（收笔处略微交叠，像手画的）。
     * 用在“注意这里”的那一个字、一个数字、一个按钮上。pad：圈和目标之间的空隙。
     * width 是镜头层里的线宽，镜头推近时会跟着变粗，推近着用时适当减小。
     * 目标要先停稳再圈：圈按那时的位置画，不跟着目标走；目标之后要移走或消失，先用 until 把圈收掉。
     * until：到这个时间淡掉。返回圈的 svg 元素
     */
    circle(target, { at = 0, dur = 0.55, tone = 'bad', pad = 10, width = 4, until = null, sfx = 'tick' } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      if (!el) throw new Error('[cm] S.circle 找不到目标：' + target);
      S.read(el, { at, until: at + dur + READ_HOLD, by: 'S.circle' });
      const r = rectNow(el, S, tl, at);
      const rx = Math.max(r.w / 2 + pad, 16);
      const ry = Math.max(r.h / 2 + pad * 0.7, 14);
      // 从左上起笔，顺时针多绕 25°；半径从 1.0 渐变到 1.07，收笔压在起笔外侧，不和起笔重合成一个尖角
      const turn = (385 * Math.PI) / 180;
      const start = (-160 * Math.PI) / 180;
      const n = Math.max(48, Math.round((Math.PI * (rx + ry)) / 3));
      let d = '';
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const a = start + turn * k;
        const g = 1 + 0.07 * k;
        d += `${i ? ' L' : 'M'}${fx(r.cx + Math.cos(a) * rx * g)} ${fx(r.cy + Math.sin(a) * ry * g)}`;
      }
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'cm-svg cm-circle');
      svg.style.color = `var(--${tone})`;
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('stroke-width', width);
      svg.appendChild(p);
      S.camera.appendChild(svg);
      svg.__cmCircle = { target: el, path: p, cx: r.cx, cy: r.cy }; // 机检核对圈还套在目标上
      S.draw(p, { at, dur, ease: 'power2.inOut' });
      if (until != null) tl.to(svg, { opacity: 0, duration: 0.35, ease: 'power1.inOut' }, until);
      if (sfx) S.cue(at, sfx);
      return svg;
    },

    /**
     * 提示气泡：贴着目标弹出一个小气泡，尖角指着目标。用于“悬停后显示的真实网址”“这一格的来源”这类揭示。
     * html 里可以用 {{名字:文字}} 标出部位，之后用 tip.get('名字') 取到（例如对其中的域名 S.mark）。
     * place：'below'（默认）/ 'above' / 'auto'（下方放不下就放上方）。气泡不出画框，尖角始终落在目标上。
     * ui：true 时气泡里的字算界面小字（不要求逐字读、字号下限不管）。iconName：文字前的图标。until：到这个时间收起。返回气泡元素
     */
    tip(target, html, { at = 0, place = 'below', tone = 'plain', gap = 10, ui = false, iconName = null, until = null, sfx = 'pop' } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      if (!el) throw new Error('[cm] S.tip 找不到目标：' + target);
      S.read(el, { at, until: at + 0.3 + READ_HOLD, by: 'S.tip 指着的目标' });
      if (!['below', 'above', 'auto'].includes(place)) throw new Error(`[cm] S.tip 的 place 只能是 below / above / auto，收到：${place}`);
      const r = rectNow(el, S, tl, at);
      const b = document.createElement('div');
      b.className = `cm-tip is-${tone}`;
      if (ui) b.setAttribute('data-cm-ui', '');
      b.innerHTML = (iconName ? `<span class="cm-tip-ico">${window.icon(iconName)}</span>` : '') + `<span class="cm-tip-text">${CM.inline(html)}</span>`;
      S.camera.appendChild(b);
      const w = b.offsetWidth;
      const h = b.offsetHeight;
      const ah = 12; // 尖角高度
      const side = place === 'auto' ? (r.y + r.h + gap + ah + h <= CM.H - 160 ? 'below' : 'above') : place;

      // 气泡水平居中对着目标，碰到画框就往里收；尖角跟着目标中心，但不进气泡的圆角
      const margin = 24;
      const left = Math.min(Math.max(r.cx - w / 2, margin), CM.W - margin - w);
      const top = side === 'below' ? r.y + r.h + gap + ah : r.y - gap - ah - h;
      const tipX = Math.min(Math.max(r.cx, left + 26), left + w - 26);
      if (tipX < r.x || tipX > r.x + r.w) throw new Error(`[cm] S.tip：目标太靠画框边，气泡的尖角对不到目标上。把目标往里挪，或换 place`);
      b.style.left = left + 'px';
      b.style.top = top + 'px';

      // 尖角：白底三角，两条斜边描边，底边压住气泡的边框。
      // 绝对定位从边框内侧算起，所以要把边框宽度 bw 算进去，尖端才正好落在 (tipX, 目标边 ± gap)
      const bw = parseFloat(getComputedStyle(b).borderTopWidth) || 0;
      const NS = 'http://www.w3.org/2000/svg';
      const ptr = document.createElementNS(NS, 'svg');
      ptr.setAttribute('class', 'cm-tip-ptr');
      ptr.setAttribute('width', 28);
      ptr.setAttribute('height', ah + 3);
      ptr.setAttribute('viewBox', `0 0 28 ${ah + 3}`);
      ptr.innerHTML = side === 'below'
        ? `<path d="M0 ${ah + 3} L14 1 L28 ${ah + 3}"/>`
        : `<path d="M0 0 L14 ${ah + 2} L28 0"/>`;
      ptr.style.left = tipX - left - 14 - bw + 'px';
      ptr.style[side === 'below' ? 'top' : 'bottom'] = -(ah + bw + 1) + 'px';
      b.appendChild(ptr);

      // 尖端在镜头层里的位置（贴着目标的边，离开 gap）：登记给机检核对“尖角有没有脱开目标”
      const tipPt = { x: tipX, y: side === 'below' ? r.y + r.h + gap : r.y - gap };
      b.__cmTip = { name: `S.tip(${CM.describe(el)})`, target: el, side, gap, pt: tipPt, ptr, apex: side === 'below' ? { x: 14, y: 1 } : { x: 14, y: ah + 2 } };
      withGet(b);

      const oy = side === 'below' ? -8 : 8;
      S.enter(b, { opacity: 0, y: oy, scale: 0.96, transformOrigin: `${tipX - left}px ${side === 'below' ? 0 : h}px` }, { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'back.out(1.6)' }, at);
      if (until != null) tl.to(b, { opacity: 0, y: oy / 2, duration: 0.25, ease: 'power1.in' }, until);
      if (sfx) S.cue(at, sfx);
      return b;
    },

    // ================= 搬运、展开、扫读、量表 =================

    /**
     * 从来源处展开：元素从来源（例如消息里的文件、一个按钮）的位置和大小长出来，到自己的位置停下。
     * 用于“点开文件看到内容”“窗口从按钮里打开”，让观众知道新出现的东西是从哪来的。返回展开完成的时间
     */
    open(target, from, { at = 0, dur = 0.55, ease = 'power3.out', sfx = 'pop' } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      const src = typeof from === 'string' ? S.$(from) : from;
      if (!el || !src) throw new Error('[cm] S.open 找不到元素：' + (el ? from : target));
      const r = CM.rectOf(el, S.camera);
      const f = rectNow(src, S, tl, at);
      // 等比缩放（不把文字压扁），起始大小取来源的宽、高里较紧的那个比例
      const s0 = Math.max(0.06, Math.min(f.w / r.w, f.h / r.h));
      S.enter(el, { opacity: 0, x: f.cx - r.cx, y: f.cy - r.cy, scale: s0, transformOrigin: '50% 50%' }, { opacity: 1, x: 0, y: 0, scale: 1, duration: dur, ease }, at);
      if (sfx) S.cue(at, sfx);
      return at + dur;
    },

    /**
     * 收回：元素缩回到另一个元素（例如看完的文件收回消息里的文件图标）的位置和大小，同时淡出。和 S.open 相反。
     * 返回收回完成的时间
     */
    close(target, into, { at = 0, dur = 0.45, ease = 'power2.inOut', sfx = null } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      const dst = typeof into === 'string' ? S.$(into) : into;
      if (!el || !dst) throw new Error('[cm] S.close 找不到元素：' + (el ? into : target));
      const r = CM.rectOf(el, S.camera);
      const f = rectNow(dst, S, tl, at + dur);
      const s1 = Math.max(0.06, Math.min(f.w / r.w, f.h / r.h));
      tl.to(el, { x: f.cx - r.cx, y: f.cy - r.cy, scale: s1, transformOrigin: '50% 50%', duration: dur, ease }, at);
      // 淡出比缩小早结束：走到一半时已淡过一半，快到收回处（八成时间）已看不见，
      // 观众看得到它往回缩，又不会半透明地在下面的内容上停留太久
      tl.to(el, { opacity: 0, duration: dur * 0.7, ease: 'none' }, at + dur * 0.1);
      if (sfx) S.cue(at, sfx);
      return at + dur;
    },

    /**
     * 搬运：从来源复制出一张小卡片，沿弧线飞到目标处，落下时目标显出来；来源留在原处（是“复制过去”，不是“挪走”）。
     * 用于：对话里的结论收进文件、文件导入新窗口、一张表的值搬到另一张表。
     * from：来源（一段文字、一个文件、一整张文档）。to：目标（落下后显出来的那个元素，落地前看不见）
     * label：卡片上的字，默认取来源的文字；icon：卡片前的图标（搬文件时用 'file-text'）
     * 卡片起飞时和来源文字一样大（来源是整张文档时从文档中心弹出），落地时和目标文字一样大。
     * reveal：false 时不控制目标的显隐。返回落地时间
     */
    carry(from, to, { at = 0, dur = 0.8, arc = -120, label = null, icon = null, tone = 'accent', reveal = true, ease = 'power2.inOut', sfx = 'whoosh', landSfx = 'tap' } = {}) {
      const src = typeof from === 'string' ? S.$(from) : from;
      const dst = typeof to === 'string' ? S.$(to) : to;
      if (!src) throw new Error('[cm] S.carry 找不到来源：' + from);
      if (!dst) throw new Error('[cm] S.carry 找不到目标：' + to);
      const fr = rectNow(src, S, tl, at);
      const tr = rectNow(dst, S, tl, at + dur);
      const dfs = parseFloat(getComputedStyle(dst).fontSize) || 22;
      const sfs = parseFloat(getComputedStyle(src).fontSize) || dfs;
      // 来源是一段文字（高度不超过两行字）时，卡片从文字原来的大小起飞
      const textLike = fr.h <= sfs * 2.2;

      const g = document.createElement('div');
      g.className = `cm-carry is-${tone}`;
      g.innerHTML = (icon ? window.icon(icon) : '') + `<span>${label ?? src.textContent.trim()}</span>`;
      g.style.fontSize = dfs + 'px';
      // 目标是界面里的内容（对话里的文件、表格里的格子）：卡片是它的复制品，字号跟界面走，按界面内部的字算
      if (dst.closest('[data-cm-ui]')) g.setAttribute('data-cm-ui', '');
      S.camera.appendChild(g);
      const gw = g.offsetWidth;
      const gh = g.offsetHeight;
      g.style.left = fr.cx - gw / 2 + 'px';
      g.style.top = fr.cy - gh / 2 + 'px';

      const s0 = textLike ? sfs / dfs : 1;
      S.enter(g, { opacity: 0, scale: s0, transformOrigin: '50% 50%' }, { opacity: 1, duration: 0.14, ease: 'power1.out' }, at);
      const t0 = at + 0.1;
      S.fly(g, { x: tr.cx, y: tr.cy }, { at: t0, dur, arc, ease, land: false, sfx, scale: 1 });
      const landT = t0 + dur;
      tl.to(g, { opacity: 0, duration: 0.16, ease: 'power1.in' }, landT - 0.04);
      if (reveal) S.enter(dst, { opacity: 0 }, { opacity: 1, duration: 0.18, ease: 'power1.out' }, landT - 0.08);
      if (landSfx) S.cue(landT, landSfx);
      return landT;
    },

    /**
     * 扫读：一道光带从目标顶部扫到底部，表示“扫一眼、过一遍”。光带有意压在字上，自动声明。返回扫完的时间
     */
    scan(target, { at = 0, dur = 0.9, band = 64, tone = 'accent' } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      if (!el) throw new Error('[cm] S.scan 找不到目标：' + target);
      const r = rectNow(el, S, tl, at);
      const b = document.createElement('div');
      b.className = `cm-scan is-${tone}`;
      Object.assign(b.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: band + 'px' });
      S.camera.appendChild(b);
      S.declare(b, 'over', '扫读：光带从上往下扫过');
      S.enter(b, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: 'power1.out' }, at);
      tl.to(b, { y: Math.max(0, r.h - band), duration: dur, ease: 'power1.inOut' }, at);
      tl.to(b, { opacity: 0, duration: 0.2, ease: 'power1.in' }, at + dur);
      return at + dur + 0.2;
    },

    /**
     * 量表填充：把量表（.cm-gauge，或含有它的元素，例如对话窗口的 'meter'）填到 value（0–1）。
     * tone：填充颜色，good / warn / bad / accent；同一条量表后面换颜色，从那一次的 at 开始变。返回填完的时间
     */
    gauge(target, value, { at = 0, dur = 0.8, tone = null, ease = 'power2.out' } = {}) {
      const el = typeof target === 'string' ? S.$(target) : target;
      const g = el && (el.classList.contains('cm-gauge') ? el : el.querySelector('.cm-gauge'));
      if (!g) throw new Error('[cm] S.gauge 找不到量表（.cm-gauge）：' + target);
      let fill = g.querySelector(':scope > i');
      if (!fill) {
        fill = document.createElement('i');
        g.appendChild(fill);
      }
      // 第一次给的颜色就是量表本来的颜色；之后换颜色按时间变，不影响前面
      if (!g._tone) { if (tone) g.classList.add('is-' + tone); }
      else if (tone && tone !== g._tone) tl.to(fill, { backgroundColor: getComputedStyle(document.documentElement).getPropertyValue(`--${tone}`).trim(), duration: Math.min(0.4, dur), ease: 'none' }, at);
      g._tone = tone || g._tone || 'accent';
      const v = Math.max(0, Math.min(1, value));
      tl.to(fill, { width: v * 100 + '%', duration: dur, ease }, at);
      return at + dur;
    },
  }));

  // ---------- 文字里的部位标记 ----------
  // {{名字:文字}} → <span data-part="名字">文字</span>，其余原样保留（文案由作者给出，可以带少量 HTML）。
  // 道具和提示气泡都用它，让动作能指向一段文字里的一个字、一个域名
  CM.inline = (s) => String(s ?? '').replace(/\{\{([^:{}]+):([^{}]*)\}\}/g, (_, n, t) => `<span class="cm-inl" data-part="${n.trim()}">${t}</span>`);

  // 给元素挂上 .get(名字)：找不到时报错并列出有哪些部位
  function withGet(root) {
    root.get = (name) => {
      const hit = root.querySelector(`[data-part="${CSS.escape(name)}"]`);
      if (hit) return hit;
      const all = Array.from(root.querySelectorAll('[data-part]')).map((e) => e.dataset.part);
      throw new Error(`[cm] ${CM.describe(root)} 没有部位「${name}」。可用的部位：${all.join('、') || '（无）'}`);
    };
    return root;
  }

  // ---------- 连线用的小工具（坐标都是镜头层坐标） ----------
  const LINK_ROUTES = ['straight', 'elbow', 'curve'];
  const LINK_ENDS = ['none', 'dot', 'arrow'];
  const LINK_SIDES = ['auto', 'left', 'right', 'top', 'bottom'];
  const NORMALS = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };
  const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
  const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y });
  const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
  const scale = (p, k) => ({ x: p.x * k, y: p.y * k });
  const dot = (p, q) => p.x * q.x + p.y * q.y;
  const unit = (p) => { const l = Math.hypot(p.x, p.y) || 1; return { x: p.x / l, y: p.y / l }; };
  const fx = (v) => Math.round(v * 100) / 100;

  // 统一连线一端的写法：元素 / 选择器 → { el, side: 'auto' }；{x, y} → { pt }
  function linkEnd(S, spec) {
    if (spec && typeof spec === 'object' && !(spec instanceof Element) && 'x' in spec && !spec.el) return { pt: { x: spec.x, y: spec.y } };
    const o = spec && typeof spec === 'object' && !(spec instanceof Element) && spec.el ? { ...spec } : { el: spec };
    if (typeof o.el === 'string') o.el = S.$(o.el);
    if (!(o.el instanceof Element)) throw new Error('[cm] S.connect 找不到连线一端的元素：' + spec);
    if (typeof o.align === 'string') o.align = S.$(o.align);
    o.side = o.side || 'auto';
    if (!LINK_SIDES.includes(o.side)) throw new Error(`[cm] S.connect 的 side 只能是 ${LINK_SIDES.join(' / ')}，收到：${o.side}`);
    o.along = o.along ?? 0.5;
    return o;
  }

  // 连线一端落在哪：元素某条边外 gap 处的点（带朝外的法向 n），或给定的点（没有法向）。
  // rect 负责量元素外框：构建时量布局，机检时量当前画面，两边共用这一套算法
  function linkAnchor(e, gap, rect) {
    if (e.pt) return { x: e.pt.x, y: e.pt.y, n: null };
    const b = rect(e.el);
    const n = NORMALS[e.side];
    const horiz = e.side === 'left' || e.side === 'right';
    let along;
    if (e.align != null) {
      const ar = typeof e.align === 'number' ? null : rect(e.align);
      along = ar ? (horiz ? ar.y + ar.h / 2 : ar.x + ar.w / 2) : e.align;
    } else along = horiz ? b.y + b.h * e.along : b.x + b.w * e.along;
    const lo = horiz ? b.y : b.x;
    const hi = horiz ? b.y + b.h : b.x + b.w;
    const p = horiz
      ? { x: e.side === 'right' ? b.x + b.w + gap : b.x - gap, y: along }
      : { x: along, y: e.side === 'bottom' ? b.y + b.h + gap : b.y - gap };
    return { ...p, n, outside: along < lo - 0.5 || along > hi + 0.5 };
  }
  // 机检用同一套算法核对“线有没有脱开元素”
  CM.linkAnchor = linkAnchor;

  // 自动选边：两端都没指定时按两个外框的相对位置，选相对的两条边；只有一端没指定时，选正对另一端落点的那条边
  function pickSides(fa, ta, gap, rect, name) {
    const autoF = fa.el && fa.side === 'auto';
    const autoT = ta.el && ta.side === 'auto';
    if (autoF && autoT) {
      const a = rect(fa.el);
      const b = rect(ta.el);
      const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
      if (gx < 0 && gy < 0) throw new Error(`[cm] ${name}：两个元素外框重叠，连不出线。先把它们分开，或用 {x, y} 给出端点`);
      if (gx >= gy) fa.side = b.x + b.w / 2 > a.x + a.w / 2 ? 'right' : 'left';
      else fa.side = b.y + b.h / 2 > a.y + a.h / 2 ? 'bottom' : 'top';
      ta.side = OPPOSITE[fa.side];
      return;
    }
    if (autoF) fa.side = facingSide(rect(fa.el), linkAnchor(ta, gap, rect), name);
    if (autoT) ta.side = facingSide(rect(ta.el), linkAnchor(fa, gap, rect), name);
  }

  // 外框正对某点的那条边：点离哪条边外侧最远就选哪条
  function facingSide(b, p, name) {
    const cand = [
      ['right', p.x - (b.x + b.w)], ['left', b.x - p.x],
      ['bottom', p.y - (b.y + b.h)], ['top', b.y - p.y],
    ].sort((m, n) => n[1] - m[1]);
    if (cand[0][1] <= 0) throw new Error(`[cm] ${name}：另一端落在这个元素的外框里面，连不出线`);
    return cand[0][0];
  }

  // 出入方向必须“面对面”：从 A 出发的方向要朝着 B，进 B 的方向要从 B 的外面进来。否则线要绕回头，拐出发卡弯
  function assertFacing(A, B, nA, nB, name) {
    const ok = dot(sub(B, A), nA) > 1 && dot(sub(A, B), nB) > 1;
    if (!ok) throw new Error(`[cm] ${name}：指定的出入边要让线绕回头，会拐出发卡弯。去掉 side 让引擎自动选，或换成彼此相对的两条边`);
  }

  // 直角折线的拐点。两端都是左右边：在中间竖着走一段；都是上下边：在中间横着走一段；一左右一上下：拐一次。
  // 终点前的直段至少留 tail（放得下箭头和圆角）
  function elbowPoints(A, B, tail, name) {
    const nA = A.n || (Math.abs(B.x - A.x) >= Math.abs(B.y - A.y) ? { x: Math.sign(B.x - A.x) || 1, y: 0 } : { x: 0, y: Math.sign(B.y - A.y) || 1 });
    const nB = B.n || (nA.x ? { x: -nA.x, y: 0 } : { x: 0, y: -nA.y });
    assertFacing(A, B, nA, nB, name);
    const hA = nA.x !== 0;
    const hB = nB.x !== 0;
    if (hA && hB) {
      // 高度只差几像素：拉成一条水平线（几像素的斜度看起来像没对齐），两端的点一起挪，圆点、箭头跟着走
      if (Math.abs(A.y - B.y) <= 6) { A.y = B.y = (A.y + B.y) / 2; return [A, B]; }
      // 中间那段竖线默认在正中；终点前的直段不够放箭头时往起点那边挪
      let mx = (A.x + B.x) / 2;
      if (Math.abs(B.x - mx) < tail) mx = B.x - Math.sign(B.x - A.x) * tail;
      if (Math.sign(mx - A.x) !== Math.sign(B.x - A.x)) throw new Error(`[cm] ${name}：两端横向离得太近，放不下折线和箭头。拉开两个元素，或改用 route: 'straight'`);
      return [A, { x: mx, y: A.y }, { x: mx, y: B.y }, B];
    }
    if (!hA && !hB) {
      if (Math.abs(A.x - B.x) <= 6) { A.x = B.x = (A.x + B.x) / 2; return [A, B]; }
      let my = (A.y + B.y) / 2;
      if (Math.abs(B.y - my) < tail) my = B.y - Math.sign(B.y - A.y) * tail;
      if (Math.sign(my - A.y) !== Math.sign(B.y - A.y)) throw new Error(`[cm] ${name}：两端纵向离得太近，放不下折线和箭头。拉开两个元素，或改用 route: 'straight'`);
      return [A, { x: A.x, y: my }, { x: B.x, y: my }, B];
    }
    return hA ? [A, { x: B.x, y: A.y }, B] : [A, { x: A.x, y: B.y }, B];
  }

  // 两端都挂在左右边、高度只差几像素的直线：拉成水平（几像素的斜度看起来像没对齐）。上下边同理
  function snapStraight(pts, A, B) {
    const n = A.n || B.n;
    if (!n) return;
    const last = pts.length - 1;
    if (n.x !== 0 && Math.abs(A.y - B.y) <= 6) { const y = (A.y + B.y) / 2; pts[0] = { ...pts[0], y }; pts[last] = { ...pts[last], y }; A.y = y; B.y = y; }
    if (n.y !== 0 && Math.abs(A.x - B.x) <= 6) { const x = (A.x + B.x) / 2; pts[0] = { ...pts[0], x }; pts[last] = { ...pts[last], x }; A.x = x; B.x = x; }
  }

  // 每个拐点的转向不超过 90°：超过就是锐角，线会折回来像发卡
  function assertTurns(pts, name) {
    for (let i = 1; i < pts.length - 1; i++) {
      const u = unit(sub(pts[i], pts[i - 1]));
      const v = unit(sub(pts[i + 1], pts[i]));
      const deg = (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI;
      if (deg > 90.5) throw new Error(`[cm] ${name}：在第 ${i} 个拐点 (${Math.round(pts[i].x)}, ${Math.round(pts[i].y)}) 转了 ${Math.round(deg)}°，是锐角，会拐出发卡弯。调整 via 的点，或改用 route: 'elbow' / 'curve'`);
    }
  }

  // 第一段要从起点那条边往外走、最后一段要从终点那条边的外面进来，不能穿过两端的元素
  function assertLeaves(pts, A, B, name) {
    const first = sub(pts[1], pts[0]);
    const last = sub(pts[pts.length - 2], pts[pts.length - 1]);
    if ((A.n && dot(first, A.n) <= 0) || (B.n && dot(last, B.n) <= 0)) {
      throw new Error(`[cm] ${name}：线要穿过端点所在的元素才能连上。去掉 side 让引擎自动选边，或调整 via`);
    }
  }

  // 折线 → path：拐角用圆弧倒圆（半径受两侧线段长度限制），两端按箭头需要缩回一点，让线头藏在箭头里
  function roundedPath(pts, radius, trimA, trimB, name) {
    const p = pts.map((q) => ({ ...q }));
    const n = p.length - 1;
    const segLen = (i) => Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y);
    if (segLen(0) <= trimA + 2 || segLen(n - 1) <= trimB + 2) throw new Error(`[cm] ${name}：两端离得太近，放不下箭头。拉开两个元素，或去掉箭头`);
    p[0] = add(p[0], scale(unit(sub(pts[1], pts[0])), trimA));
    p[n] = add(p[n], scale(unit(sub(pts[n - 1], pts[n])), trimB));
    let d = `M${fx(p[0].x)} ${fx(p[0].y)}`;
    for (let i = 1; i < n; i++) {
      const u = unit(sub(p[i], p[i - 1]));
      const v = unit(sub(p[i + 1], p[i]));
      const th = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
      if (th < 1e-3) { d += ` L${fx(p[i].x)} ${fx(p[i].y)}`; continue; }
      // 拐角两侧各让出 t 的长度画圆弧；中间的线段两个拐角平分，首尾线段只给一个拐角用。
      // 带箭头的一头在箭头前至少留 8 的直线：圆弧一直拐到箭头根部，箭头看起来是歪的
      const keepA = trimA ? 8 : 0;
      const keepB = trimB ? 8 : 0;
      const availIn = i - 1 === 0 ? segLen(0) - keepA : segLen(i - 1) / 2;
      const availOut = i === n - 1 ? segLen(n - 1) - keepB : segLen(i) / 2;
      const tanH = Math.tan(th / 2);
      const r = Math.max(0, Math.min(radius, (Math.min(availIn, availOut) - 1) / tanH));
      const t = r * tanH;
      const s = sub(p[i], scale(u, t));
      const e = add(p[i], scale(v, t));
      const sweep = u.x * v.y - u.y * v.x > 0 ? 1 : 0;
      d += ` L${fx(s.x)} ${fx(s.y)} A${fx(r)} ${fx(r)} 0 0 ${sweep} ${fx(e.x)} ${fx(e.y)}`;
    }
    return d + ` L${fx(p[n].x)} ${fx(p[n].y)}`;
  }

  // 沿线取点（svg 自身坐标），每段子路径之间的跳跃单独断开
  function sampleLine(el) {
    const L = el.getTotalLength();
    const step = Math.max(1.5, L / 600);
    const pts = [];
    for (let s = 0; s <= L; s += step) { const q = el.getPointAtLength(s); pts.push({ x: q.x, y: q.y }); }
    return { pts, step };
  }

  // 线上最急的转弯：在每个点前后各取 12 个单位，比较进出方向的夹角
  function sharpestTurn({ pts, step }) {
    const k = Math.max(1, Math.round(12 / step));
    let best = { deg: 0, x: 0, y: 0 };
    for (let i = k; i < pts.length - k; i++) {
      const a = sub(pts[i], pts[i - k]);
      const b = sub(pts[i + k], pts[i]);
      if (Math.hypot(a.x, a.y) < k * step * 0.5 || Math.hypot(b.x, b.y) < k * step * 0.5) continue;
      const deg = (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;
      if (deg > best.deg) best = { deg, x: pts[i].x, y: pts[i].y };
    }
    return best;
  }

  // ---------- 印章、徽章定位用的小工具（坐标都是目标元素自己的内容坐标，不受镜头缩放影响） ----------

  // 目标没有定位时，印章、徽章的绝对定位会跑到别处去：给它补上 relative
  function ensurePositioned(el) {
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  }

  // 目标里所有文字的外框（不含 skip 自己）
  function textBoxesIn(ref, skip) {
    const b = ref.getBoundingClientRect();
    const k = b.width / (ref.offsetWidth || b.width) || 1;
    const out = [];
    const walker = document.createTreeWalker(ref, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue.trim() || (skip && skip.contains(n))) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) {
        if (r.width < 1) continue;
        out.push({ x: (r.left - b.left) / k - ref.clientLeft, y: (r.top - b.top) / k - ref.clientTop, w: r.width / k, h: r.height / k });
      }
    }
    return out;
  }

  const overlap = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  // 目标里可放下 bw×bh 的中心点网格
  function gridSpots(W, H, bw, bh, margin) {
    const out = [];
    const x0 = margin + bw / 2;
    const x1 = W - margin - bw / 2;
    const y0 = margin + bh / 2;
    const y1 = H - margin - bh / 2;
    for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) {
      out.push({ x: x1 > x0 ? x0 + ((x1 - x0) * i) / 12 : W / 2, y: y1 > y0 ? y0 + ((y1 - y0) * j) / 8 : H / 2 });
    }
    return out;
  }
})();
