/*
 * 课程动效运行时 cm.js
 *
 * 一个视频工程 = 一个 index.html + beats.json（节拍表：每句台词的文字和时长）+ 场景代码。
 * 所有动画都挂在一条暂停的 GSAP 主时间线上，渲染时按帧 seek，保证同样输入得到同样画面。
 *
 * 作者只需要：
 *   CM.scene('场景名', { from: 'L01', to: 'L04' }, (tl, S) => { ... })
 * 在回调里用 tl 写 GSAP 动画（时间 0 = 场景开始），用 S 上的工具对齐台词、打音效标记、做注意力引导。
 */
(function () {
  'use strict';

  const W = 1920;
  const H = 1080;

  // 运行时状态
  const state = {
    beats: [],          // [{id, text, start, end, dur}]
    beatMap: {},
    scenes: [],         // [{id, start, end, el, tl}]
    cues: [],           // 音效语义标记：[{t, type, gain, scene}]
    holds: [],          // 作者声明的“有意静止”区间：[{start, end, reason}]
    reads: [],          // 必读文字：[{el, scene}]；带 from / to（全片时间）的只在这段时间内必读，by 是谁声明的
    declares: [],       // 作者声明的有意版式：[{scene, kind, reason, target}]
    closeups: [],       // 特写：[{els, from, to}]，这段时间里被拍的东西伸出画框是正常的（全片时间）
    allows: [],         // 作者写了理由放行的机检提醒：[{code, el, target, from, to, reason, scene}]，from / to 是全片时间（null 表示整段）
    videos: [],         // 场景内嵌视频（录屏素材）：[{el, start, offset}]
    duration: 0,
    subtitles: true,
    master: null,
    built: false,
  };

  // ---------- 工具函数 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // 聚光遮罩的编号：同一页面里每个聚光层的遮罩 id 不重复
  let spotSeq = 0;

  function q(sel, root) {
    if (!sel) return null;
    if (typeof sel !== 'string') return sel;
    return (root || document).querySelector(sel);
  }

  // 计算元素在“镜头层未变换”坐标系中的矩形（构建阶段调用，此时镜头未变换）
  function rectOf(el, root) {
    const r = el.getBoundingClientRect();
    const base = root ? root.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, cx: r.left - base.left + r.width / 2, cy: r.top - base.top + r.height / 2 };
  }

  // ---------- 节拍表 ----------
  // beats.json 格式：{ "gap": 0.25, "lead": 0.6, "beats": [{ "id": "L01", "text": "……", "dur": 3.2 }, ...] }
  // dur 来自配音时长；没有配音时按字数估算。默认值只在这里定义，cm info 从这里读出来打印
  const BEAT_DEFAULTS = {
    lead: 0.6,    // 第一句之前留白（秒）
    gap: 0.25,    // 句与句之间的间隔（秒），单句可用 pause 覆盖
    tail: 1.2,    // 最后一句之后留白（秒）
    cps: 4.2,     // 没写 dur 时按每秒多少字估算时长
    minDur: 1.2,  // 估算时长的下限（秒）
  };
  function layoutBeats(data) {
    const gap = data.gap ?? BEAT_DEFAULTS.gap;
    let t = data.lead ?? BEAT_DEFAULTS.lead;
    state.beats = data.beats.map((b) => {
      const chars = (b.text || '').replace(/[\s，。、！？：；“”"',.!?]/g, '').length;
      const dur = b.dur ?? Math.max(BEAT_DEFAULTS.minDur, chars / BEAT_DEFAULTS.cps);
      const beat = { id: b.id, text: b.text || '', start: b.start ?? t, dur, durGiven: b.dur != null, words: b.words || null, audio: b.audio || null };
      beat.end = beat.start + beat.dur;
      t = beat.end + (b.pause ?? gap);
      return beat;
    });
    state.beats.forEach((b) => (state.beatMap[b.id] = b));
    state.tail = data.tail ?? BEAT_DEFAULTS.tail;
  }

  // ---------- 可复现的随机数 ----------
  // 同一个种子永远得到同一串数（mulberry32）。抖动、散点位置一律用它，不要用 Math.random：
  // 并行渲染时每个浏览器各自构建一次场景，Math.random 会让不同分段的画面对不上
  function random(seed = 1) {
    let a = 0;
    if (typeof seed === 'string') {
      // 字符串种子先散列成整数（FNV-1a）
      a = 2166136261;
      for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
    } else a = Math.floor(seed);
    a >>>= 0;
    const r = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    r.range = (lo, hi) => lo + (hi - lo) * r();
    r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * r());
    r.pick = (arr) => arr[Math.floor(r() * arr.length)];
    return r;
  }

  // ---------- 弹簧缓动 ----------
  // 按劲度 stiffness、阻尼 damping、质量 mass 模拟一次从 0 到 1 的运动，得到可以直接交给 GSAP 的缓动曲线，
  // 以及运动停稳所需的时长。参数一样曲线就一样（纯计算，和播放时间无关）。
  // 阻尼越小晃得越多：damping 约等于 2×√(stiffness×mass) 时刚好不回弹
  const SPRING_PRESETS = {
    gentle: { stiffness: 120, damping: 20 },  // 柔和，几乎不回弹
    bouncy: { stiffness: 220, damping: 12 },  // 明显回弹一两下
    firm: { stiffness: 400, damping: 30 },    // 干脆，轻微回弹
  };
  const springCache = new Map();
  function makeSpring(opts = {}) {
    const base = typeof opts === 'string' ? SPRING_PRESETS[opts] : (opts.preset ? SPRING_PRESETS[opts.preset] : {});
    if (!base) throw new Error(`[cm] 没有弹簧预设「${typeof opts === 'string' ? opts : opts.preset}」，可用：${Object.keys(SPRING_PRESETS).join('、')}`);
    const o = typeof opts === 'string' ? base : { ...base, ...opts };
    const k = o.stiffness ?? 170;
    const c = o.damping ?? 26;
    const m = o.mass ?? 1;
    const v0 = o.velocity ?? 0;
    const key = [k, c, m, v0].join(',');
    if (springCache.has(key)) return springCache.get(key);

    // 半隐式欧拉积分，步长 1/1200 秒；偏离终点小于 0.1% 且速度很小、并保持 0.2 秒，算停稳
    const steps = 1200;
    const dt = 1 / steps;
    const xs = [0];
    let x = 0;
    let v = v0;
    let lastMoving = 0;
    for (let i = 1; i <= steps * 10; i++) {
      v += ((-k * (x - 1) - c * v) / m) * dt;
      x += v * dt;
      xs.push(x);
      if (Math.abs(x - 1) > 0.001 || Math.abs(v) > 0.01) lastMoving = i;
      else if (i - lastMoving > steps * 0.2) break;
    }
    const n = Math.max(1, lastMoving);
    const ease = (p) => {
      if (p <= 0) return 0;
      if (p >= 1) return 1;
      const f = p * n;
      const i = Math.floor(f);
      return xs[i] + (xs[i + 1] - xs[i]) * (f - i);
    };
    const res = { ease, duration: n * dt };
    springCache.set(key, res);
    return res;
  }

  // ---------- 机检项分两层 ----------
  // must：客观毛病，任何剧本都不需要这种画面。报“错误”，必须修，不能放行
  // may ：默认做法的建议。报“提醒”；剧本确实需要（镜头语言）时可以拒绝，用 S.allow 写明为哪句台词、为什么
  // scope（may 才有）：'element' 按元素放行（给 el）；'time' 按时间放行（给 beat，或 at / until）
  // via：已有的专门声明，S.allow 转给它（over 一次管压字、叠字、标签压字三项）
  // 新增机检必须先在这里归层：判断标准是“有没有哪句台词会需要这种画面”，想得出合理例子的归 may。
  // check.mjs 遇到表里没有的代码会直接报错
  const CHECK_CODES = {
    page_error: { tier: 'must', what: '页面脚本报错' },
    beat_uncovered: { tier: 'must', what: '台词念着却没有场景' },
    voice_missing: { tier: 'must', what: '配音文件缺失' },
    voice_longer: { tier: 'must', what: '配音比这句的时长长，会和下一句叠在一起' },
    text_too_small: { tier: 'must', what: '要读的字小于 28px' },
    pointed_too_small: { tier: 'must', what: '被动作指着的字小于 28px' },
    text_under_subtitle: { tier: 'must', what: '界面字被字幕条压住' },
    text_in_subtitle_band: { tier: 'must', what: '字压到底部字幕带' },
    link_detached: { tier: 'must', what: '连线、提示气泡的线头脱开，圈没套住目标' },
    line_end_offset: { tier: 'must', what: '线头的圆点没对准线头' },
    text_dense: { tier: 'may', scope: 'time', what: '同屏字太多：要读的字超过 40 个，或界面小字超过 160 个', eg: '满屏条款，要表达“多到看不完”' },
    opening_empty: { tier: 'may', scope: 'time', what: '开头 1.5 秒画面空', eg: '先空着，从一片空白里浮现' },
    composition_offset: { tier: 'may', scope: 'time', what: '内容挤在上部或沉在下部', eg: '有意留大片空白' },
    sfx_dense: { tier: 'may', scope: 'time', what: '1 秒内音效超过 5 个', eg: '消息轰炸，提示音一个接一个' },
    static_span: { tier: 'may', scope: 'time', via: 'hold', what: '画面长时间不动：完全不动超过 2.5 秒，或几乎不变超过 5 秒', eg: '结果刚出来，停一下让观众看清（理由写停在哪个结果上）' },
    text_too_brief: { tier: 'may', scope: 'element', what: '字停留太短，读不完：按每秒 5 个字再加 0.5 秒算', eg: '消息一闪而过，表达“来不及看”' },
    text_distorted: { tier: 'may', scope: 'element', what: '字被压扁或拉长', eg: '字被挤扁，本身就是比喻' },
    text_on_edge: { tier: 'may', scope: 'element', what: '字骑在边线上', eg: '字压在边界线上，表达“越界”' },
    line_sharp_turn: { tier: 'may', scope: 'element', what: '手画的线拐出锐角', eg: '数据折线图的尖峰' },
    text_out_of_frame: { tier: 'may', scope: 'element', via: 'bleed', what: '字被画框切掉', eg: '巨大的字冲出画面' },
    element_cut: { tier: 'may', scope: 'element', via: 'bleed', what: '卡片半截出画', eg: '文档伸出画框，暗示很长' },
    box_under_subtitle: { tier: 'may', scope: 'element', what: '卡片、面板的下半截被字幕条压住', eg: '整面墙铺到画面底，字幕本来就在它上面' },
    face_covered: { tier: 'may', scope: 'element', what: '人物的脸被卡片、标签挡住', eg: '文件堆到把人埋住，表达“忙不过来”' },
    text_covered: { tier: 'may', scope: 'element', via: 'over', what: '字被别的东西压住', eg: '印章盖在作废内容上' },
    text_on_text: { tier: 'may', scope: 'element', via: 'over', what: '字叠在字上', eg: '有意叠成一团，表达混乱' },
    label_overlap: { tier: 'may', scope: 'element', via: 'over', what: '徽章、印章压到标签的字', eg: '印章盖在作废的单据上' },
    text_tilted: { tier: 'may', scope: 'element', via: 'tilt', what: '静止的字是斜的', eg: '印章、吊牌' },
  };

  // ---------- 有意为之的版式声明 ----------
  // 机检默认会报的几种版式，确有理由时声明，机检不再报，cm info 里列出理由
  const DECLARE_KINDS = {
    tilt: '有意倾斜（印章、吊牌这类现实中本来斜或会晃的物件）',
    over: '有意压住文字（印章盖在作废内容上、光标停在按钮上）',
    bleed: '有意伸出画框（例如暗示内容很长的文档）',
  };

  // 元素的简短描述，用在报错和声明列表里
  function describe(el) {
    let name = el.tagName.toLowerCase();
    if (el.id) name = '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) name = '.' + el.className.trim().split(/\s+/).join('.');
    const text = (el.textContent || '').replace(/\s+/g, '').slice(0, 12);
    return text ? `${name}「${text}」` : name;
  }

  // 解析时间引用：数字 / 'L03' / 'L03.end' / 'L03+0.4' / 'L03.end-0.2' / 'L03@关键词'
  function absTime(ref) {
    if (typeof ref === 'number') return ref;
    const m = /^([A-Za-z0-9_-]+)(?:\.(start|end))?(?:@([^+-]+))?([+-][0-9.]+)?$/.exec(String(ref).trim());
    if (!m) throw new Error('[cm] 无法解析时间引用：' + ref);
    const b = state.beatMap[m[1]];
    if (!b) throw new Error('[cm] 节拍表里没有：' + m[1]);
    let t = m[2] === 'end' ? b.end : b.start;
    if (m[3]) t = wordTime(b, m[3]);
    if (m[4]) t += parseFloat(m[4]);
    return t;
  }

  // 关键词时间：有逐字时间戳就用；没有就按字数比例估算（配音语速基本均匀）
  function wordTime(b, word) {
    if (b.words) {
      const hit = b.words.find((w) => w.text.includes(word) || word.includes(w.text));
      if (hit) return hit.start;
    }
    const idx = b.text.indexOf(word);
    if (idx < 0) throw new Error(`[cm] 台词 ${b.id} 里没有关键词「${word}」`);
    const clean = (s) => s.replace(/[\s，。、！？：；“”"',.!?]/g, '').length;
    const before = clean(b.text.slice(0, idx));
    const total = Math.max(1, clean(b.text));
    return b.start + (before / total) * b.dur;
  }

  // ---------- 场景 ----------
  const pendingScenes = [];
  // 工具扩展：kit.js 等文件通过 CM.extend 给每个场景的 S 增加方法
  const extensions = [];
  function extend(fn) { extensions.push(fn); }

  /**
   * 定义场景。
   * opts: { from: 'L01', to: 'L04', pre: 0.4, post: 0.6 } 或 { start: 秒, end: 秒 }
   *   pre/post：场景比首句提前多久出现、比末句晚多久消失（留给转场与收束）
   * build(tl, S)：tl 是场景本地时间线（0 = 场景开始）
   */
  function scene(id, opts, build) {
    pendingScenes.push({ id, opts, build });
  }

  // ---------- 逐帧驱动 ----------
  // 在场景时间线上挂一个覆盖整个场景的空补间，每次定位都按“场景本地时间”调用 fn。
  // 用于“值由时间算出来”的效果（数字滚动等），不依赖构建时写入的状态，前后跳着定位也一致
  function driveScene(sc, fn) {
    sc.tl.to({}, {
      duration: Math.max(0.001, sc.end - sc.start),
      ease: 'none',
      onUpdate() { fn(this.time()); },
    }, 0);
  }

  // 数字滚动的计算：同一元素的多段滚动按开始时间排好，取当前时间所在段的值
  // 返回 { v: 当前值, fmt: 当前段的格式化函数, rolling: 是否正在滚动 }
  function countAt(segs, lt) {
    let cur = { v: segs[0].from, fmt: segs[0].fmt, rolling: false };
    for (const s of segs) {
      if (lt < s.at) break;
      const p = s.dur > 0 ? Math.min(1, (lt - s.at) / s.dur) : 1;
      cur = { v: s.from + (s.to - s.from) * s.ease(p), fmt: s.fmt, rolling: p < 1 };
    }
    return cur;
  }

  // ---------- 延迟出场的初始隐藏 ----------
  // 入场动画（fromTo 且起点不可见）如果是这个元素在本场景里最早动到这些属性的动画，
  // 就在场景 0 秒补一个 set，把元素放到入场起点状态。
  // 这样入场工具和作者手写的 fromTo(..., {immediateRender:false}) 都能保证“出场前看不见”，
  // 也不会因为构建时提前渲染而把同一元素上别的动画的初始状态冲掉
  const SPECIAL_KEYS = new Set([
    'duration', 'delay', 'ease', 'stagger', 'repeat', 'repeatDelay', 'yoyo', 'yoyoEase', 'immediateRender', 'startAt',
    'onStart', 'onUpdate', 'onComplete', 'onRepeat', 'onReverseComplete', 'onInterrupt', 'callbackScope', 'overwrite',
    'lazy', 'id', 'paused', 'reversed', 'data', 'inherit', 'runBackwards', 'keyframes', 'transformOrigin', 'parent',
  ]);

  // 动画动到的属性名：autoAlpha 归到 opacity，motionPath 归到 x / y
  function propsOf(vars) {
    const out = new Set();
    for (const k of Object.keys(vars || {})) {
      if (SPECIAL_KEYS.has(k) || k.startsWith('on')) continue;
      if (k === 'autoAlpha') { out.add('opacity'); out.add('visibility'); } else if (k === 'motionPath') { out.add('x'); out.add('y'); } else out.add(k);
    }
    return out;
  }

  // 补间在场景时间线里的开始时间（可能嵌套在子时间线里）
  function startInScene(tw, sceneTl) {
    let t = tw.startTime();
    for (let p = tw.parent; p && p !== sceneTl; p = p.parent) t += p.startTime();
    return t;
  }

  const isHiddenStart = (v) => v && (v.opacity === 0 || v.autoAlpha === 0 || v.visibility === 'hidden');

  function applyEntryInitials(sc, toolEntries) {
    const tweens = sc.tl.getChildren(true, true, false);

    // 作者手写的入场：fromTo 起点不可见、关掉了提前渲染（入场工具自己登记过的跳过）
    const entries = toolEntries.slice();
    const toolTweens = new Set(toolEntries.map((e) => e.tween));
    for (const tw of tweens) {
      if (toolTweens.has(tw)) continue;
      const v = tw.vars || {};
      if (v.immediateRender === false && isHiddenStart(v.startAt)) {
        for (const el of tw.targets()) entries.push({ el, from: v.startAt, at: startInScene(tw, sc.tl), tween: tw });
      }
    }

    for (const e of entries) {
      if (!(e.el instanceof Element)) continue;
      const keys = propsOf(e.from);

      // 本场景里有更早的动画动过这些属性：出场前的状态由作者决定，不插手
      const earlier = tweens.some((tw) => {
        if (tw === e.tween || !tw.targets().includes(e.el)) return false;
        if (startInScene(tw, sc.tl) >= e.at - 1e-6) return false;
        const touched = propsOf(tw.vars);
        propsOf(tw.vars.startAt).forEach((k) => touched.add(k));
        for (const k of keys) if (touched.has(k)) return true;
        return false;
      });
      if (earlier) continue;

      // 变换原点也要带进 0 秒的初始状态：SVG 元素如果先按默认原点缩到 0、入场时才换成中心，
      // GSAP 会为“换原点不跳位”补一段位移，而且这段位移在动画结束后一直留着（连线端点圆就因此偏了半个直径）
      const init = {};
      for (const [k, val] of Object.entries(e.from)) if (k === 'transformOrigin' || (!SPECIAL_KEYS.has(k) && !k.startsWith('on'))) init[k] = val;
      sc.tl.set(e.el, init, 0);
    }
  }

  function makeSceneTools(sc) {
    const root = sc.el;
    const cam = root.querySelector('.cm-camera') || root;
    const tl = sc.tl;

    // 本场景入场工具登记的入场动画，构建完成后统一补初始隐藏
    sc.entries = [];

    // 本场景各元素的数字滚动分段
    const countRegs = new Map();

    // 场景本地时间
    const t = (ref, off = 0) => absTime(ref) - sc.start + off;

    const S = {
      el: root,
      camera: cam,
      tl,
      start: sc.start,
      end: sc.end,
      dur: sc.end - sc.start,
      t,
      $: (sel) => q(sel, root),
      // 选择器、元素、元素数组都可以
      $$: (sel) => (typeof sel === 'string' ? Array.from(root.querySelectorAll(sel)) : (sel instanceof NodeList || sel instanceof HTMLCollection ? Array.from(sel) : [].concat(sel)).filter(Boolean)),
      rect: (sel) => rectOf(q(sel, root), cam),

      // 音效语义标记：type 见 engine/sfx/index.json
      cue(at, type, gain = 1) {
        state.cues.push({ t: sc.start + at, type, gain, scene: sc.id });
      },

      // 声明“有意静止”：这段时间画面不动是设计，不是遗漏（机检不再报静止）
      hold(at, dur, reason) {
        state.holds.push({ start: sc.start + at, end: sc.start + at + dur, reason, scene: sc.id });
      },

      // 声明必读文字：机检会核对它的字号、停留时长和是否被遮挡。界面道具里的字声明后也查字号
      // 给 { at, until } 时只在这段时间内必读（只查字号）：刷底色、圈出、划掉、连线、提示气泡指着一段字时，引擎自动这样声明，
      // 因为台词点到、动作指着的字，观众那一刻要读得清
      read(sel, { at = null, until = null, by = 'S.read' } = {}) {
        S.$$(sel).forEach((el) => {
          if (at == null) {
            el.setAttribute('data-cm-read', '');
            state.reads.push({ el, scene: sc.id });
            return;
          }
          state.reads.push({ el, scene: sc.id, from: sc.start + at, to: sc.start + (until ?? at + 1.5), by });
        });
      },

      /**
       * 声明有意为之的版式，机检不再报这一项，cm info 里列出理由。kind：
       *   'tilt'  有意倾斜：印章、吊牌这类现实中本来斜或会晃的物件
       *   'over'  有意压住文字：印章盖在作废内容上、光标停在按钮上
       *   'bleed' 有意伸出画框：例如暗示内容很长的文档
       * 声明后整部片子都算数，不能只管一句。推近时切到的，改用 S.closeup，不用声明
       */
      declare(sel, kind, reason) {
        if (!DECLARE_KINDS[kind]) throw new Error(`[cm] S.declare 的类型只能是 ${Object.keys(DECLARE_KINDS).join(' / ')}，收到：${kind}`);
        if (!reason || !String(reason).trim()) throw new Error(`[cm] S.declare 需要写明理由（${DECLARE_KINDS[kind]}）`);
        const els = S.$$(sel);
        if (!els.length) throw new Error('[cm] S.declare 找不到元素：' + sel);
        els.forEach((el) => {
          el.setAttribute('data-cm-' + kind, String(reason));
          state.declares.push({ scene: sc.id, kind, reason: String(reason), target: describe(el) });
        });
      },

      /**
       * 放行一条机检提醒：剧本确实需要这种画面（镜头语言）时，写明为哪句台词、为什么。机检不再报，cm check 单独列出放行的项和理由
       *   code   cm check 报的代码，例如 'text_dense'。客观毛病（报“错误”的）不能放行
       *   scope  按元素放行的项给 { el }（可再给 at / until 或 beat 限定时间）；按时间放行的项给 { beat: 'L03' } 或 { at, until }
       *   reason 至少 6 个字
       * 例：S.allow('text_dense', { beat: 'L03' }, 'L03 满屏条款，要表达“多到看不完”')
       *     S.allow('line_sharp_turn', { el: chartLine }, 'L02 数据折线图，尖峰是数据本身')
       */
      allow(code, scope = {}, reason) {
        const c = CHECK_CODES[code];
        const who = `[cm] S.allow('${code}')`;
        if (!c) throw new Error(`[cm] S.allow 不认识「${code}」。能放行的提醒有：${Object.keys(CHECK_CODES).filter((k) => CHECK_CODES[k].tier === 'may').join(' / ')}`);
        if (c.tier === 'must') throw new Error(`${who}：这一项是客观毛病（${c.what}），任何剧本都不需要，不能放行，要改掉`);
        const why = String(reason ?? '').trim();
        if (why.replace(/\s/g, '').length < 6) throw new Error(`${who} 要写明理由：为哪句台词、为什么这样拍（至少 6 个字）。例：'${c.eg}'`);
        const { el = null, beat = null, at = null, until = null } = scope || {};

        // 时间段（全片时间）：beat 取整句；at / until 是场景内时间
        let win = null;
        if (beat != null) win = [absTime(beat), absTime(beat + '.end')];
        else if (at != null) {
          if (until == null) throw new Error(`${who}：给了 at 也要给 until（放行到什么时候）`);
          win = [sc.start + at, sc.start + until];
        }

        if (c.scope === 'time') {
          if (el != null) throw new Error(`${who}：这一项按时间放行，给 { beat: '台词编号' } 或 { at, until }，不给元素`);
          if (!win && code === 'opening_empty') win = [0, 1.5];
          if (!win) throw new Error(`${who}：这一项按时间放行，给 { beat: '台词编号' } 或 { at, until }`);
          if (c.via === 'hold') { S.hold(win[0] - sc.start, win[1] - win[0], why); return; }
          state.allows.push({ code, el: null, target: null, from: win[0], to: win[1], reason: why, scene: sc.id });
          return;
        }

        if (el == null) throw new Error(`${who}：这一项按元素放行，给 { el: 元素或选择器 }`);
        if (c.via) {
          if (win) throw new Error(`${who}：这一项放行后整段有效，不分时间段，去掉 beat / at / until`);
          S.declare(el, c.via, why);
          return;
        }
        const els = S.$$(el);
        if (!els.length) throw new Error(`${who} 找不到元素：${el}`);
        els.forEach((e) => state.allows.push({ code, el: e, target: describe(e), from: win ? win[0] : null, to: win ? win[1] : null, reason: why, scene: sc.id }));
      },

      /**
       * 逐帧计算：每次定位都按场景本地时间调用 fn(t, p)。t 限制在 [from, to] 内，p 是 0–1 的进度。
       * fn 只能用传进来的 t 算出画面并写 DOM，不能累加状态：前后跳着定位、分段并行渲染都要得到同样的画面
       */
      drive(fn, { from = 0, to = sc.end - sc.start } = {}) {
        let last = null;
        driveScene(sc, (lt) => {
          const tt = clamp(lt, from, to);
          if (tt === last) return;
          last = tt;
          fn(tt, to > from ? (tt - from) / (to - from) : 1);
        });
      },

      /**
       * 弹簧运动：用弹簧曲线把元素动到 toVars，时长由弹簧参数算出（停稳为止）。返回结束时间。
       * spring 可以是预设名（gentle / bouncy / firm）或 { stiffness, damping, mass, velocity }
       */
      spring(sel, toVars, { at = 0, spring: sp = 'gentle' } = {}) {
        const s = makeSpring(sp);
        tl.to(S.$$(sel), { ...toVars, duration: s.duration, ease: s.ease }, at);
        return at + s.duration;
      },

      // 镜头：推到某元素/某点。scale 为放大倍数，at 为本地时间。
      // 目标落在整个画面的正中（纵向 540）；dx / dy 是再挪多少像素，dy 给负数往上让开字幕带。只想看清一处，用 S.closeup
      focus(target, { scale = 1.6, at = 0, dur = 1.1, ease = 'power3.inOut', dx = 0, dy = 0, sfx = null } = {}) {
        let cx, cy;
        if (target && typeof target === 'object' && 'x' in target && !(target instanceof Element)) {
          cx = target.x; cy = target.y;
        } else {
          const r = rectOf(q(target, root), cam);
          cx = r.cx; cy = r.cy;
        }
        const x = W / 2 - cx * scale + dx;
        const y = H / 2 - cy * scale + dy;
        if (dur <= 0) tl.set(cam, { x, y, scale }, at);
        else tl.to(cam, { x, y, scale, duration: dur, ease }, at);
        if (sfx) S.cue(at, sfx);
      },

      // 镜头复位到全景
      wide({ at = 0, dur = 1.0, ease = 'power3.inOut', sfx = null } = {}) {
        tl.to(cam, { x: 0, y: 0, scale: 1, duration: dur, ease }, at);
        if (sfx) S.cue(at, sfx);
      },

      /**
       * 聚光：其余区域蒙上一层纱让位，只留目标清楚。目标可以是多个（一次留出几处）。
       * veil：'light' 白纱（默认；浅底画面上压暗会把整个画面压灰）/ 'dark' 压暗。strength：纱的浓度 0–1。feather：挖空处边缘的羽化宽度。
       * dim：旧写法，给了就按压暗处理，浓度取 dim。until：到这个时间撤掉。返回聚光层元素
       */
      spotlight(targets, { at = 0, dur = 0.6, pad = 18, radius = 18, veil = 'light', strength = null, dim = null, feather = 8, until = null } = {}) {
        const els = S.$$(targets);
        if (!els.length) throw new Error('[cm] S.spotlight 找不到目标：' + targets);
        const dark = dim != null || veil === 'dark';
        const k = strength ?? dim ?? (dark ? 0.5 : 0.65);
        const color = dark ? `rgba(14,23,38,${k})` : `rgba(255,255,255,${k})`;

        // 纱比画面大很多，镜头推近、平移都盖得住；目标处用遮罩挖空
        const B = 4000;
        const SW = W + B * 2;
        const SH = H + B * 2;
        const id = 'cm-spot-' + ++spotSeq;
        const rects = els.map((el) => rectOf(el, cam));
        const holes = rects.map((r) => `<rect x="${r.x - pad + B}" y="${r.y - pad + B}" width="${r.w + pad * 2}" height="${r.h + pad * 2}" rx="${radius}" fill="#000"/>`).join('');
        // 挖空处边缘羽化：挖空范围伸出卡片时，露出的背景和纱之间不会有一圈硬边。模糊区域只覆盖挖空处附近
        const m = pad + feather * 3;
        const fx0 = Math.min(...rects.map((r) => r.x)) - m + B;
        const fy0 = Math.min(...rects.map((r) => r.y)) - m + B;
        const fx1 = Math.max(...rects.map((r) => r.x + r.w)) + m + B;
        const fy1 = Math.max(...rects.map((r) => r.y + r.h)) + m + B;
        const blur = feather > 0
          ? `<filter id="${id}-f" filterUnits="userSpaceOnUse" x="${fx0}" y="${fy0}" width="${fx1 - fx0}" height="${fy1 - fy0}"><feGaussianBlur stdDeviation="${feather}"/></filter>`
          : '';
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'cm-spot');
        // 纱是有意盖在其余内容上的，机检不当成“文字被挡住”
        svg.setAttribute('data-cm-over', '聚光：其余区域有意蒙上一层纱让位');
        Object.assign(svg.style, { position: 'absolute', left: -B + 'px', top: -B + 'px', width: SW + 'px', height: SH + 'px', overflow: 'visible', pointerEvents: 'none', zIndex: 50, opacity: 0 });
        svg.innerHTML = `<defs>${blur}<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${SW}" height="${SH}">`
          + `<rect width="${SW}" height="${SH}" fill="#fff"/><g${feather > 0 ? ` filter="url(#${id}-f)"` : ''}>${holes}</g></mask></defs>`
          + `<rect width="${SW}" height="${SH}" fill="${color}" mask="url(#${id})"/>`;
        cam.appendChild(svg);
        tl.to(svg, { opacity: 1, duration: dur, ease: 'power2.out' }, at);
        if (until != null) tl.to(svg, { opacity: 0, duration: 0.5, ease: 'power2.inOut' }, until);
        return svg;
      },

      /**
       * 入场：fromTo 的安全写法。出场前元素保持在 fromVars 状态（场景 0 秒自动补上），
       * 不会因为构建时提前渲染而影响同一元素上的其他动画。手写延迟出场时优先用它。
       * 出场前藏东西用 opacity: 0；样式里写了 visibility: hidden 的，只改 opacity 显示不出来
       */
      enter(sel, fromVars, toVars, at = 0) {
        const els = S.$$(sel);
        const tw = gsap.fromTo(els, fromVars, { ...toVars, immediateRender: false });
        tl.add(tw, at);
        els.forEach((el) => sc.entries.push({ el, from: fromVars, at, tween: tw }));
        return tw;
      },

      // 遮罩显字：整行从下方升起（不做逐字蹦），文本需包在 .cm-mask > .cm-mask-in 里，或直接给元素
      rise(sel, { at = 0, dur = 0.7, stagger = 0.08, y = '105%', ease = 'power4.out' } = {}) {
        const els = S.$$(sel).map((e) => e.querySelector('.cm-mask-in') || e);
        S.enter(els, { yPercent: 0, y }, { y: 0, duration: dur, stagger, ease }, at);
      },

      /**
       * 数字滚动。同一元素可以连续调用：from 传 null 表示接着上一段的终值继续滚。
       * 值按时间算出来，不在构建时写入，所以多段滚动不会互相覆盖。
       * 滚动途中元素带 data-cm-rolling 属性，机检不会把中间值当成“停留太短”的文字
       */
      count(sel, from, to, { at = 0, dur = 1.2, ease = 'power2.out', fmt = (v) => Math.round(v).toLocaleString('zh-CN') } = {}) {
        const el = q(sel, root);
        if (!el) throw new Error('[cm] S.count 找不到元素：' + sel);

        let reg = countRegs.get(el);
        if (!reg) {
          reg = { segs: [], last: null };
          countRegs.set(el, reg);
          driveScene(sc, (lt) => {
            const cur = countAt(reg.segs, lt);
            const text = cur.fmt(cur.v);
            if (el.textContent !== text) el.textContent = text;
            if (cur.rolling) el.setAttribute('data-cm-rolling', '');
            else el.removeAttribute('data-cm-rolling');
          });
        }

        // 起始值：显式给出 > 接着上一段 > 元素现有文字里的数字 > 0
        const parsed = parseFloat(String(el.textContent).replace(/[^0-9.\-]/g, ''));
        const start = from ?? reg.segs.slice().sort((a, b) => a.at - b.at).filter((s) => s.at <= at).pop()?.to ?? (Number.isFinite(parsed) ? parsed : 0);
        reg.segs.push({ at, dur, from: start, to, ease: gsap.parseEase(ease) || ((p) => p), fmt });
        reg.segs.sort((a, b) => a.at - b.at);
      },

      // 打字：在输入框里逐字出现，并按节奏打键盘音效标记
      type(sel, text, { at = 0, cps = 14, caret = true, sfx = 'type' } = {}) {
        const el = q(sel, root);
        const chars = Array.from(text);
        const dur = chars.length / cps;
        const o = { n: 0 };
        el.textContent = '';
        tl.to(o, {
          n: chars.length, duration: dur, ease: 'none',
          onUpdate: () => { el.textContent = chars.slice(0, Math.round(o.n)).join(''); },
        }, at);
        if (sfx) for (let i = 0; i < chars.length; i += 3) S.cue(at + i / cps, sfx, 0.6);
        return dur;
      },

      // 描线：SVG path / line 的绘制
      draw(sel, { at = 0, dur = 0.9, ease = 'power2.inOut', from = 0 } = {}) {
        S.$$(sel).forEach((p) => {
          const len = p.getTotalLength ? p.getTotalLength() : 1000;
          // 间隙比线长多 40，起始偏移再多 20：避免圆角端帽在未开始绘制时露出一个点
          p.style.strokeDasharray = `${len} ${len + 40}`;
          tl.fromTo(p, { strokeDashoffset: (len + 20) * (1 - from) }, { strokeDashoffset: 0, duration: dur, ease }, at);
        });
      },
    };
    for (const ext of extensions) Object.assign(S, ext(S, tl, sc));
    return S;
  }

  // ---------- 字幕 ----------
  // 长句按标点切成不超过 maxLen 字的小段，按字数分配时长
  function splitSub(b, maxLen = 20) {
    const parts = b.text.split(/(?<=[，。！？；：])/).filter((s) => s.trim());
    const chunks = [];
    let cur = '';
    for (const p of parts) {
      if ((cur + p).length > maxLen && cur) { chunks.push(cur); cur = p; } else cur += p;
    }
    if (cur) chunks.push(cur);
    const total = chunks.reduce((a, c) => a + c.length, 0) || 1;
    let t = b.start;
    return chunks.map((c) => {
      const d = (c.length / total) * b.dur;
      const o = { text: c.replace(/[，。；：]$/, ''), start: t, end: t + d };
      t += d;
      return o;
    });
  }

  // ---------- 字体 ----------
  // 引擎字体用 font-display:block，没加载完时文字不可见。
  // document.fonts.ready 只等“已经开始加载”的字体：场景文字还没排版时它会立刻返回，
  // 并行渲染时每个浏览器的第一帧就会缺中文。所以逐个主动加载页面声明的全部字体
  async function loadFonts() {
    const faces = Array.from(document.fonts);
    await Promise.all(faces.map((f) => f.load().catch(() => console.warn(`[cm] 字体加载失败：${f.family}`))));
    await document.fonts.ready;
  }

  // 等浏览器完成一次排版和绘制
  const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  // ---------- 组装 ----------
  async function init(opts = {}) {
    const beatsUrl = opts.beats || 'beats.json';
    const data = opts.beatsData || (await (await fetch(beatsUrl)).json());
    layoutBeats(data);
    state.subtitles = opts.subtitles ?? data.subtitles ?? true;

    await loadFonts();
    // 预加载图片，避免首帧空白
    await Promise.all(Array.from(document.images).map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));

    const master = gsap.timeline({ paused: true });
    state.master = master;

    for (const p of pendingScenes) {
      const el = document.getElementById(p.id);
      if (!el) throw new Error('[cm] 页面里没有场景元素 #' + p.id);
      const o = p.opts;
      const start = o.start ?? absTime(o.from) - (o.pre ?? 0.4);
      const end = o.end ?? absTime((o.to || o.from) + '.end') + (o.post ?? 0.6);
      const sc = { id: p.id, el, start: Math.max(0, start), end, tl: gsap.timeline() };
      // 构建时临时显示，保证布局测量准确
      el.style.visibility = 'visible';
      const S = makeSceneTools(sc);
      p.build(sc.tl, S);
      applyEntryInitials(sc, sc.entries);
      el.style.visibility = 'hidden';
      master.add(sc.tl, sc.start);
      state.scenes.push(sc);
    }

    const lastBeat = state.beats[state.beats.length - 1];
    const sceneEnd = Math.max(0, ...state.scenes.map((s) => s.end));
    state.duration = opts.duration ?? Math.max(sceneEnd, lastBeat ? lastBeat.end + state.tail : 0);

    // 字幕
    state.subs = state.subtitles ? state.beats.flatMap((b) => splitSub(b)) : [];
    let subBox = document.getElementById('cm-subs');
    if (!subBox) {
      subBox = document.createElement('div');
      subBox.id = 'cm-subs';
      document.getElementById('cm-frame').appendChild(subBox);
    }
    state.subBox = subBox;

    // 场景内视频（录屏）：data-cm-video-start="场景本地秒"
    document.querySelectorAll('video[data-cm-video]').forEach((v) => {
      const sc = state.scenes.find((s) => s.el.contains(v));
      v.muted = true;
      v.pause();
      state.videos.push({ el: v, start: (sc ? sc.start : 0) + parseFloat(v.dataset.cmVideoStart || '0'), rate: parseFloat(v.dataset.cmRate || '1') });
    });

    state.built = true;
    await seek(0);

    // 场景代码可能新建了用别的字体的文字：再等一次字体，并等第一帧画完再报告就绪
    await document.fonts.ready;
    await nextPaint();
    if (!/[?&]render/.test(location.search)) devControls();
    window.__cm.ready = true;
  }

  // ---------- 逐帧定位 ----------
  let lastSub = null;
  async function seek(t) {
    t = clamp(t, 0, state.duration - 0.001);
    for (const sc of state.scenes) {
      const on = t >= sc.start && t < sc.end;
      sc.el.style.visibility = on ? 'visible' : 'hidden';
    }
    // 多走 0.1 毫秒，保证放在 0 秒的 set 一定生效
    state.master.seek(t + 0.0001, false);

    // 字幕
    const sub = state.subs.find((s) => t >= s.start && t < s.end);
    const text = sub ? sub.text : '';
    if (text !== lastSub) {
      state.subBox.innerHTML = text ? `<div class="cm-sub">${text}</div>` : '';
      lastSub = text;
    }

    // 视频素材：逐帧对齐
    const waits = [];
    for (const v of state.videos) {
      const local = clamp((t - v.start) * v.rate, 0, (v.el.duration || 1e9) - 0.001);
      if (Math.abs(v.el.currentTime - local) > 0.001) {
        waits.push(new Promise((r) => { v.el.addEventListener('seeked', r, { once: true }); v.el.currentTime = local; }));
      }
    }
    if (waits.length) await Promise.all(waits);
  }

  // ---------- 预览控件（浏览器直接打开时出现，渲染时不出现） ----------
  function devControls() {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:44px;background:rgba(14,23,38,.86);display:flex;align-items:center;gap:12px;padding:0 16px;z-index:9999;font:14px/1 system-ui;color:#fff';
    bar.innerHTML = '<button id="cmp" style="all:unset;cursor:pointer;width:56px">▶ 播放</button><input id="cmr" type="range" min="0" step="0.01" style="flex:1"><span id="cmt" style="width:150px;text-align:right"></span>';
    document.body.appendChild(bar);
    const r = bar.querySelector('#cmr');
    const tt = bar.querySelector('#cmt');
    const btn = bar.querySelector('#cmp');
    r.max = state.duration;
    let playing = false;
    let t0 = 0;
    let base = 0;
    const show = (t) => {
      const b = state.beats.find((x) => t >= x.start && t < x.end + 0.25);
      tt.textContent = t.toFixed(2) + 's ' + (b ? b.id : '');
      r.value = t;
    };
    r.oninput = () => { playing = false; btn.textContent = '▶ 播放'; seek(+r.value); show(+r.value); };
    btn.onclick = () => {
      playing = !playing;
      btn.textContent = playing ? '❚❚ 暂停' : '▶ 播放';
      t0 = performance.now(); base = +r.value;
      const loop = () => {
        if (!playing) return;
        const t = base + (performance.now() - t0) / 1000;
        if (t >= state.duration) { playing = false; btn.textContent = '▶ 播放'; return; }
        seek(t); show(t);
        requestAnimationFrame(loop);
      };
      loop();
    };
    show(0);
  }

  // ---------- 对外接口 ----------
  const CM = { scene, init, extend, absTime, rectOf, describe, random, spring: makeSpring, W, H, state, BEAT_DEFAULTS, SPRING_PRESETS };
  window.CM = CM;
  window.__cm = {
    ready: false,
    seek,
    info: () => ({
      duration: state.duration,
      beats: state.beats.map(({ id, text, start, end, audio, durGiven }) => ({ id, text, start, end, audio, durGiven })),
      scenes: state.scenes.map(({ id, start, end }) => ({ id, start, end })),
      cues: state.cues.slice().sort((a, b) => a.t - b.t),
      holds: state.holds,
      declares: state.declares,
      allows: state.allows.map(({ code, target, from, to, reason, scene }) => ({ code, target, from, to, reason, scene })),
      checkCodes: CHECK_CODES,
      subs: state.subs,
      beatDefaults: BEAT_DEFAULTS,
    }),
  };
})();
