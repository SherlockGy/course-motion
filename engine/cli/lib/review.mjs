// 审片台的“审片”：把一个视频工程登记进审片台，给用户看本片、按台词标意见，意见写回工程里的 审片意见.md
//   登记只在内存里（审片台停了就没了，重新跑 cm desk <工程目录> 再登记一次，地址不变）
//   读：每次请求现读工程里的 设计说明.md、out/video.mp4、审片意见.md，不缓存
//   写：只往登记过的工程里写一个文件 审片意见.md，只追加，不改别的
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const logPrefix = '[cm desk 审片]';

// 审片意见文件名：放在工程根目录，用户和 agent 都直接打开看
export const FEEDBACK_FILE = '审片意见.md';
// 成片：cm render 默认输出的位置
const VIDEO = path.join('out', 'video.mp4');
// 不算“工程改过”的：成片和导出图（out/）、用户交的意见、分镜文档（改分镜不改画面）、隐藏文件
const NOT_SOURCE = new Set(['out', 'node_modules', '审片意见.md', '设计说明.md']);
// 一次交来的意见最多多大（防止误传大东西），按字节算
const MAX_BODY = 256 * 1024;
// 一条意见、整体意见最多多少字：超了就拒，让用户删短，不悄悄截掉
const MAX_ITEM = 2000;
const MAX_OVERALL = 4000;
// 判断“改过没有”最多看这么多个文件：素材再多也不拖慢审片台
const MAX_FILES = 50000;

const exists = (p) => fs.existsSync(p);
const mtime = (p) => (exists(p) ? fs.statSync(p).mtimeMs : 0);

/**
 * 工程里影响成片的文件和修改时间：scene.js、beats.json、样式、素材、配音……（和渲染的工程指纹同一个范围，再去掉分镜文档）
 * 返回 [{ file: 相对路径, mtime }]
 */
export function sourceFiles(dir) {
  const out = [];
  // 走过的目录（按真实路径）：符号链接指回上层时不再走一遍，免得转圈卡住整个审片台
  const seen = new Set();
  const walk = (rel) => {
    let real;
    try { real = fs.realpathSync(path.join(dir, rel)); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    let names = [];
    try { names = fs.readdirSync(path.join(dir, rel)); } catch { return; }
    for (const name of names) {
      if (out.length >= MAX_FILES) return;
      if (name.startsWith('.') || (!rel && NOT_SOURCE.has(name)) || name === 'node_modules') continue;
      const r = rel ? path.join(rel, name) : name;
      let st;
      try { st = fs.statSync(path.join(dir, r)); } catch { continue; }
      if (st.isDirectory()) walk(r);
      else out.push({ file: r.split(path.sep).join('/'), mtime: st.mtimeMs });
    }
  };
  walk('');
  return out;
}

// 成片渲染之后又改过的文件（新的在前）
const newerThan = (dir, vm) => sourceFiles(dir).filter((f) => f.mtime > vm + 1000).sort((a, b) => b.mtime - a.mtime);

/**
 * 工程最近一次被改（agent 改源文件、改分镜、重新渲染）是什么时候：页面开着时据此提示“工程更新了”，
 * 也据此判断上次交的意见之后 agent 动没动过工程。审片意见.md 是用户交的，不算
 */
export function projectStamp(dir) {
  return Math.max(sourceStamp(dir), mtime(path.join(dir, VIDEO)));
}

/** 源文件和分镜最近一次被改：上次交的意见之后 agent 动没动过工程看它。成片渲染完不算（渲染中途交的意见，渲染写完不等于按意见改过） */
export function sourceStamp(dir) {
  return Math.max(0, ...sourceFiles(dir).map((f) => f.mtime), mtime(path.join(dir, '设计说明.md')));
}

/** 工程的登记号：按绝对路径算，同一个工程每次登记都一样，审片台重启后旧地址照样能用 */
export function projectId(dir) {
  return crypto.createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 10);
}

/** 是不是一个视频工程：有 index.html 和 beats.json */
export function isProject(dir) {
  return !!dir && exists(path.join(dir, 'index.html')) && exists(path.join(dir, 'beats.json'));
}

/**
 * 登记表：{ id → 工程目录 }。routes 是静态服务的前缀表（/p/<id>/ → 工程目录），登记时一起加上，
 * 工程里的 index.html、scene.js、out/video.mp4 就能从审片台的地址打开
 */
export function makeRegistry(routes) {
  const map = new Map();
  return {
    add(dir) {
      const abs = path.resolve(dir);
      if (!isProject(abs)) throw new Error(`不是视频工程（要有 index.html 和 beats.json）：${abs}`);
      const id = projectId(abs);
      map.set(id, abs);
      routes[`/p/${id}/`] = abs;
      return { id, dir: abs, name: path.basename(abs) };
    },
    get: (id) => map.get(id) || null,
    list: () => [...map].map(([id, dir]) => ({ id, dir, name: path.basename(dir) })),
  };
}

// ---------- 设计说明.md：分镜状态和分镜表 ----------

// 表格一行拆成格子：两头的 | 去掉，\| 是格子里的竖线
function cells(line) {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/**
 * 读分镜表：标题下“分镜状态：……”那一行，和表头第一格是“台词”的那张表（声音、素材、台词修改建议这几节里的表不是分镜，跳过）。
 * 每行按表头的列名取格子；台词格开头的 L01 这类编号是这句台词的 id。
 * 同一句写了几行（台词格里写“方案A”“方案B”）时，每行都留着，标上 option
 * acts：段落表（表头第一格是“段落”）的各行，按列名取格子；silent：标题写着“关掉声音”的那一节的正文
 */
export function parseDesign(text) {
  const lines = String(text || '').split(/\r?\n/);
  const stateLine = lines.find((l) => /^\s*分镜状态[：:]/.test(l));
  const state = stateLine ? stateLine.replace(/^\s*分镜状态[：:]\s*/, '').trim() : null;
  const rows = [];
  const acts = [];
  const sAt = lines.findIndex((l) => /^#+\s.*关掉声音/.test(l));
  const sEnd = sAt < 0 ? -1 : lines.findIndex((l, i) => i > sAt && /^#+\s/.test(l));
  const silent = sAt < 0 ? '' : lines.slice(sAt + 1, sEnd < 0 ? undefined : sEnd).join('\n').trim();
  let header = null;
  let aside = false; // 正在读的这一节不是分镜
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^#+\s/.test(l)) aside = /声音|音效|素材|建议/.test(l);
    if (aside) { header = null; continue; }
    if (!/^\s*\|/.test(l)) { header = null; continue; }
    const c = cells(l);
    if (!header) {
      // 表头：第一格是“台词”（分镜表）或“段落”（段落表），下一行是 |---|---|
      if ((c[0] === '台词' || c[0] === '段落') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) { header = c; i++; }
      continue;
    }
    const row = Object.fromEntries(header.map((h, k) => [h, c[k] ?? '']));
    if (header[0] === '段落') { acts.push(row); continue; }
    // 台词编号：L01 这类（字母加数字），和 beats.json 里的 id 一样
    const m = /^([A-Za-z]+\d+)\b\s*(.*)$/.exec(row['台词'] || '');
    if (!m) continue;
    const opt = /方案\s*([A-Za-z0-9一二三四])/.exec(m[2]);
    rows.push({ beat: m[1], option: opt ? opt[1] : null, cols: row });
  }
  return { state, rows, acts, silent };
}

/** 一段文字里提到了库里哪些条目（按 id 整词找），给页面配样片 */
export function libraryRefs(text, library) {
  const s = String(text || '');
  return library.filter((it) => new RegExp(`(^|[^\\w-])${it.id.replace(/[-]/g, '\\-')}($|[^\\w-])`).test(s)).map((it) => it.id);
}

/** 审片页要的工程数据：每次现读 */
export function projectData(id, dir, library) {
  const designFile = path.join(dir, '设计说明.md');
  const design = exists(designFile) ? parseDesign(fs.readFileSync(designFile, 'utf8')) : null;
  if (design) for (const r of design.rows) r.refs = libraryRefs(Object.values(r.cols).join(' '), library);

  const videoFile = path.join(dir, VIDEO);
  let video = null;
  if (exists(videoFile)) {
    const vm = mtime(videoFile);
    // 成片之后又改过的源文件：列出来，页面上提醒“成片不是最新的”
    const newer = newerThan(dir, vm).slice(0, 8);
    video = { url: `/p/${id}/out/video.mp4?v=${Math.round(vm)}`, mtime: vm, newer };
  }
  const fbFile = path.join(dir, FEEDBACK_FILE);
  const refIds = new Set(design ? design.rows.flatMap((r) => r.refs) : []);
  const changed = projectStamp(dir);
  const edited = sourceStamp(dir);
  let feedback = null;
  if (exists(fbFile)) {
    const text = fs.readFileSync(fbFile, 'utf8');
    const fm = mtime(fbFile);
    // 每次交的意见（页面上按条列出）；最近一次交了之后 agent 又改过工程，页面上就让用户逐条看“改好没有”
    const sections = parseFeedback(text).map(({ raw, ...rest }) => rest);
    feedback = { file: FEEDBACK_FILE, text, mtime: fm, sections, last: sections.at(-1) || null, worked: edited > fm + 1000 };
  }
  return {
    id,
    dir,
    name: path.basename(dir),
    page: `/p/${id}/index.html?render`,
    design,
    video,
    changed,
    feedback,
    // 分镜表里提到的库条目：标题和样片，页面上直接放
    library: library.filter((it) => refIds.has(it.id)).map((it) => ({ id: it.id, title: it.title, kind: it.kind, video: it.files.video, key: it.files.key })),
  };
}

/**
 * 起审片页后 agent 发给用户的那段话：按工程现在的样子说页面上先看到什么。
 *   分镜待确认、还没有成片：先看分镜；成片是最新的：看成片；成片过时：实时画面，能切回旧成片对比；没渲染过：实时画面
 *   only（例如 L03-L04）：先做了一小块，只请用户看这几句的风格和节奏
 */
export function reviewMessage(dir, url, only = null) {
  const designFile = path.join(dir, '设计说明.md');
  const state = exists(designFile) ? parseDesign(fs.readFileSync(designFile, 'utf8')).state : null;
  const vm = mtime(path.join(dir, VIDEO));
  const stale = vm && newerThan(dir, vm).length > 0;
  // 画面上标意见的说法；分镜阶段没有画面，换成在那句下面写
  const onFrame = '看到有问题的地方：暂停，在画面上点一下标出位置，写一句意见，点“记下”；没问题的句子点“这句可以”。对整段的感觉（节奏、配色）写在右边最下面的“整体意见”。';
  let lines;
  if (!vm && state && /待确认/.test(state)) {
    lines = ['页面先显示分镜：每句要做到什么、参考的样片。', '有意见写在那句下面，点“记下”；同一句有几个方案的，点“选这个”选一个；没问题的句子点“这句可以”。'];
  } else if (only) {
    lines = [`先做了 ${only.replace('-', ' 到 ')} 这一小块，请先看风格、节奏、动作对不对，定下来我再照着做其余的。页面只放这几句（实时画面，没有声音），灰掉的还没做。`, onFrame];
  } else if (vm && !stale) lines = ['页面放的是成片，有声音。', onFrame];
  else if (vm) lines = ['页面放的是改过之后的样子（实时画面，没有声音）；点上面的“成片”能看改之前那版，来回对比。', onFrame];
  else lines = ['还没渲染，页面放的是现在的样子（实时画面，没有声音）。', onFrame];
  // 上次交过意见、之后又改过：先逐条看上次的意见改好没有
  // 页面上同样的条件才列出上次的意见：上次那段有画面上或对分镜的意见
  const fb = path.join(dir, FEEDBACK_FILE);
  const last = exists(fb) ? parseFeedback(fs.readFileSync(fb, 'utf8')).at(-1) : null;
  if (last && (last.frame.length || last.board.length) && sourceStamp(dir) > mtime(fb) + 1000) lines.unshift('先看右边“上次的意见改好没有”：每一条都点开去看那一处，改好了点“改好了”，没改好点“没改好”。');
  return [`在浏览器里打开 ${url}`, ...lines, '都看完了，点右上角“交给 agent”，再回来跟我说一声。'].join('\n');
}

// 变化的结果只写了“出现”“亮起”“刷绿”“不变”这类，没说清变成了什么样
const ONLY_SHOWS = /^(画面|内容|文字|卡片|镜头|标题|整块|整行|外框|边框)?(还是|被|都|全部)?(慢慢|逐渐|依次|逐个|直接|同时|继续|轻轻|轻)?(出现|浮现|显示|淡入|弹出|展示|呈现|保持|停留|静止|不动|不变|没变化|无变化|推近|放大|变大|圈出|圈红|压暗|变暗|变淡|[亮刷变标]?[红绿橙黄蓝灰]色?|亮|被点名|([红绿橙黄蓝灰]色)?(亮起|高亮|点亮)|变亮|变色|闪|闪烁|晃动|抖动|跳动|慢慢跳|呼吸|无)(出来|不动|不变|原样|内容|文字|一下|了|底)?$/;
const bare = (x) => String(x || '').replace(/[\s“”"'「」。，,、（）()]/g, '');

// 句尾的亮、变色、放大这类
const SHOWS_TAIL = /(轻轻|轻)?(圈出|圈红|压暗|变暗|变淡|推近|放大|变大|[亮刷变标][红绿橙黄蓝灰]色?|([红绿橙黄蓝灰]色)?(亮起|高亮|点亮)|变亮|变色|闪烁|晃动|抖动|慢慢跳)(一下|了)?$/;

// 只是贴了标签、打了勾、盖了章
const TAGGED = /^(旁边|右侧|上面|下面|顶上)?(带|贴|贴上|盖|盖上|打|打上|标|标上|出现|多了|落下)?(一个|一枚)?([红绿橙黄蓝灰]色?)?(的)?(对?勾|√|✓|标签|角标|印章|章|贴纸)([：:]?.{0,8})?$/;

// 后来的样子按顿号逗号拆开，去掉原来就有的几截，剩下的每一截都只是亮、变色、放大、贴标签，就等于没变；镜头怎么动也不算
function onlyShows({ what, from, to }) {
  if (/^(镜头|画面)/.test(bare(what))) return true;
  const split = (x) => x.replace(/(\d),(?=\d)/g, '$1').split(/[，,、（）()]|并(?=[刷变标圈])/).map(bare).filter(Boolean);
  const before = split(from);
  const had = new Set(bare(what + from)); // 原来就有的字
  const tail = (x) => SHOWS_TAIL.test(x) && [...x.replace(SHOWS_TAIL, '')].every((ch) => had.has(ch));
  return split(to).filter((x) => !before.includes(x)).every((x) => ONLY_SHOWS.test(x) || TAGGED.test(x) || tail(x));
}

// 两种说法是不是同一个样子：一样，或一个包着另一个（“露在台面上”和“台面上”）；数字被截断的不算（128,000 里的 8,000）
function sameState(a, b) {
  const [x, y] = [bare(a), bare(b)].sort((p, q) => p.length - q.length);
  const at = y.indexOf(x);
  if (x === y) return true;
  return x.length > 1 && at >= 0 && !(/^\d/.test(x) && /\d$/.test(y.slice(0, at))) && !(/\d$/.test(x) && /^\d/.test(y.slice(at + x.length)));
}

/**
 * “什么变了”一格：“哪样东西：原来的样子 → 后来的样子”，两处用分号隔开；去了又回来的写“甲 → 乙 → 甲”。
 * 返回 { changes: [{ what, from, to }], problem }；problem：'shape' 没写成这样，'same' 前后一样，'shows' 只写了出现、亮起，'many' 超过两处，null 没毛病
 */
export function readChanges(text) {
  const changes = [];
  let problem = null;
  for (const part of String(text || '').split(/[；;]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(.+?)[：:](.+)$/.exec(part);
    const ends = m ? m[2].split(/→|->|⟶|➜/).map((x) => x.trim()) : [];
    // 三段只认去了又回来（甲 → 乙 → 甲），别的三段以上是把步骤串成了一串
    const back = ends.length === 3 && bare(ends[0]) === bare(ends[2]) && bare(ends[0]) !== bare(ends[1]);
    if ((ends.length !== 2 && !back) || ends.some((x) => !x)) { problem ??= 'shape'; continue; }
    const c = { what: m[1].trim(), from: ends[0], to: ends.at(-1) };
    changes.push(c);
    if (!back && bare(c.from) === bare(c.to)) problem ??= 'same';
    c.weak = !back && onlyShows(c);
  }
  if (!changes.length) problem ??= 'shape';
  // 一句里有一处实在的变化就行，亮一下可以跟在它后面
  else if (changes.every((c) => c.weak)) problem ??= 'shows';
  if (changes.length > 2) problem ??= 'many';
  return { changes, problem };
}

// 一句能演几个动作：每个动作至少 1.2 秒。没写 dur 时按每秒 4.2 字估，和引擎一致
const stepsFit = (sec) => Math.max(2, Math.floor(sec / 1.2));
const steps = (text) => String(text || '').replace(/(\d),(?=\d)/g, '$1').split(/[，,；;。→]|->/).map((x) => x.trim()).filter(Boolean).length;

/** 每句台词的时长（秒）：读 beats.json，读不出就返回空表 */
function beatSeconds(dir) {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(dir, 'beats.json'), 'utf8'));
    return Object.fromEntries((b.beats || []).map((x) => [x.id, x.dur ?? Math.max(1.2, String(x.text || '').replace(/[\s，。、！？：；“”"',.!?]/g, '').length / 4.2)]));
  } catch { return {}; }
}

/**
 * 该先做小样却没做：给 agent 一句提醒（cm still、整片的 cm check 和 cm render 打印），不用做时返回 null
 *   只管照制作透镜做的工程（设计说明里写着分镜已确认，或用户让先定的）；短片（15 秒以内）、已经出过成片的不提醒
 */
export function sampleHint(dir, duration) {
  const file = path.join(dir, '设计说明.md');
  // 出过成片就不再要小样；改之前把旧成片改名留着对比的（完善透镜第 9 步）也算出过
  const released = exists(path.join(dir, VIDEO)) || exists(path.join(dir, 'out', 'video-改前.mp4'));
  if (!exists(file) || duration <= 15 || released) return null;
  const text = fs.readFileSync(file, 'utf8');
  if (!/^分镜状态[：:]\s*(已确认|自己先定)/m.test(text)) return null;
  const rendered = exists(path.join(dir, 'out')) && fs.readdirSync(path.join(dir, 'out')).some((f) => /^video-.+\.mp4$/.test(f));
  if (!rendered) return `还没做小样：先只把最关键的两三句做到成片的样子（cm render <工程目录> --only ${sampleRange(text)} --draft），定下样子和节奏再写其余句子。全写完再回头改，要多改几倍（制作透镜第 5 步）`;
  if (!/^小样状态[：:]\s*(已确认|自己先定)/m.test(text)) return '小样渲出来了，还没定：请用户看过点头（或用户说过你先定，就自己看过、改过一轮），再把“小样状态”写进设计说明（制作透镜第 5 步）';
  return null;
}

// 小样做哪几句：段落表里“最关键的一下”写到的那句，加上它前一句；读不出时用 L02-L03 举例
function sampleRange(text) {
  const d = parseDesign(text);
  const ids = [...new Set(d.rows.map((r) => r.beat))];
  for (const a of d.acts) {
    const i = ids.indexOf(/[A-Za-z]+\d+/.exec(a['最关键的一下'] || '')?.[0]);
    if (i >= 0 && ids.length > 1) return i > 0 ? `${ids[i - 1]}-${ids[i]}` : `${ids[0]}-${ids[1]}`;
  }
  return 'L02-L03';
}

/**
 * 整片机检要不要先停下：小样还没渲出来，也没有用户点过头的，返回该怎么做；不用停时返回 null。
 * 整片都查完改完再补小样，小样就失去了意义：先在两三句上把样子、节奏定下来，其余句子照它做
 */
export function sampleGate(dir, duration) {
  const hint = sampleHint(dir, duration);
  if (!hint || !hint.startsWith('还没做小样')) return null;
  const text = fs.readFileSync(path.join(dir, '设计说明.md'), 'utf8');
  if (/^小样状态[：:]\s*已确认/m.test(text)) return null;
  const only = sampleRange(text);
  return `先停：小样还没做，整片先不查。其余句子已经写了也先放着，只做这几句：
  1. cm check <工程目录> --only ${only}，改到没有错误
  2. cm sheet <工程目录> --only ${only} --every 0.4，打开图看样子、节奏、看不看得懂，改到自己挑不出毛病
  3. cm render <工程目录> --only ${only} --draft，渲出小样，请用户点头（用户说过你先定的，自己看过、改过一轮）
  4. 把“小样状态”写进设计说明，其余句子照小样的样子改好，再回来查整片
（${only} 是${only === 'L02-L03' ? '举例，换成分镜里最关键的那句和它前一句' : '按段落表“最关键的一下”挑的，可以换'}）`;
}

/** 段落表“台词”格里写到的编号：L01、L03，或 L01–L03 这样的一段 */
function actBeats(text) {
  const out = new Set();
  const s = String(text || '');
  for (const m of s.matchAll(/([A-Za-z]+)(\d+)(?:\s*(?:[–—~～-]|到|至)\s*(?:[A-Za-z]+)?(\d+))?/g)) {
    const to = m[3] ? Math.min(Number(m[3]), Number(m[2]) + 500) : Number(m[2]);
    for (let n = Number(m[2]); n <= to; n++) out.add(m[1].toUpperCase() + n);
  }
  return out;
}

/** 还没确认的分镜：每段的戏、每句谁做了什么、什么变了，写清没有。只查写法，查不出想得好不好 */
function thinkingWarnings(d, secs = {}) {
  if (!d.rows.length) return [];
  const out = [];
  const name = (r) => r.beat + (r.option ? ` 方案${r.option}` : '');
  const list = (rows) => [...new Set(rows.map(name))].join('、');

  if (!d.acts.length) out.push('分镜里没有段落表（表头第一格是“段落”）：先想清每一段的主角物件是什么、开头和结尾各是什么状态、最关键的一下在哪句，再回头看每句');
  else {
    for (const a of d.acts) {
      const miss = ['主角物件', '开头的状态', '结尾的状态', '最关键的一下'].filter((k) => !a[k] || /^[-—无]+$/.test(a[k]));
      if (miss.length) out.push(`段落“${a['段落']}”没写${miss.join('、')}：想清楚再填`);
      if (a['开头的状态'] && a['开头的状态'] === a['结尾的状态']) out.push(`段落“${a['段落']}”开头和结尾是同一个状态，这一段什么都没发生：换一个主角物件，或重新分段`);
    }
    const covered = new Set(d.acts.flatMap((a) => [...actBeats(a['台词'])]));
    const lost = d.rows.filter((r) => { const [, p, n] = /^([A-Za-z]+)(\d+)$/.exec(r.beat); return !covered.has(p.toUpperCase() + Number(n)); });
    if (lost.length) out.push(`${list(lost)} 不在段落表的任何一段里：写进它所在的那一段`);
  }

  const noCol = ['谁做了什么', '什么变了'].filter((k) => !d.rows.some((r) => k in r.cols));
  if (noCol.length) return [...out, `分镜表缺${noCol.map((k) => `“${k}”`).join('、')}列：每句写清谁做了什么、哪样东西从什么样变成什么样`];

  // 谁做了什么：“谁：做了什么”。没写谁、写成镜头在动、东西自己在动、停着没做事、动作多得演不完
  const act = (r) => { const m = /^([^：:]{1,12})[：:](.+)$/s.exec(r.cols['谁做了什么'] || ''); return m ? { who: bare(m[1]), did: m[2].trim() } : { who: '', did: r.cols['谁做了什么'] || '' }; };
  const nobody = d.rows.filter((r) => !act(r).who || /^(镜头|画面|无|—|-)/.test(act(r).who));
  if (nobody.length) out.push(`${list(nobody)} 的“谁做了什么”没写成“谁：做了什么”：“谁”写现实里真会做这件事的那个（你、AI、同事、系统……），镜头怎么动写在“焦点和镜头”`);
  const selfMove = d.rows.filter((r) => !nobody.includes(r) && readChanges(r.cols['什么变了']).changes.some((c) => bare(c.what) === act(r).who));
  if (selfMove.length) out.push(`${list(selfMove)} 是东西自己在动（做事的和变的是同一样）：写出是谁让它变的`);
  const still = d.rows.filter((r) => /不动|不加动作|不做动作|只停/.test(act(r).did.replace(/[（(].*?[）)]/g, '')) && steps(act(r).did) <= 2);
  if (still.length) out.push(`${list(still)} 写了停着不动，这句没有推进：让人做一件事，把这句的意思演出来`);
  for (const r of d.rows) {
    const sec = secs[r.beat];
    const n = steps(act(r).did);
    if (sec && n > stepsFit(sec)) out.push(`${name(r)} 约 ${sec.toFixed(1)} 秒，写了 ${n} 个动作（按标点断开数），最多演 ${stepsFit(sec)} 个：留最主要的，其余挪到前后句或去掉`);
  }

  // 什么变了：写法，和同一件东西前后接不接得上
  const bad = { shape: [], same: [], shows: [], many: [] };
  const last = new Map();
  for (const r of d.rows) {
    const { changes, problem } = readChanges(r.cols['什么变了']);
    if (problem) bad[problem].push(r);
    for (const c of changes) {
      const key = bare(c.what);
      const prev = last.get(key);
      if (prev && prev.beat !== r.beat && !sameState(prev.to, c.from)) out.push(`${name(r)}：“${c.what}”在 ${prev.beat} 停在“${prev.to}”，这里却从“${c.from}”开始。前后接不上：漏了一步或重复演了，就改这句；其实是同一个样子，就照抄“${prev.to}”`);
      // 有几个方案的句子，后面接哪个还没定，不拿来比
      if (r.option) last.delete(key); else last.set(key, { beat: r.beat, to: c.to });
    }
  }
  if (bad.shape.length) out.push(`${list(bad.shape)} 的“什么变了”没写成“哪样东西：原来的样子 → 后来的样子”（两处用分号隔开，去了又回来的写“甲 → 乙 → 甲”）：想清这句让场上的什么东西变了，再写`);
  if (bad.same.length) out.push(`${list(bad.same)} 的“什么变了”前后是同一个样子，这句什么都没发生：重新想这句`);
  if (bad.shows.length) out.push(`${list(bad.shows)} 的“什么变了”只写了出现、亮起、变色、贴标签、打勾或不变，这句等于没有推进，对照“怎么想”里的表重新想这句`);
  if (bad.many.length) out.push(`${list(bad.many)} 一句里变了两处以上，观众看不过来：留最主要的两处`);

  // 关掉声音看一遍：每句一行“L03 看到：……；会以为：……”
  const seen = new Set([...d.silent.matchAll(/^[\s\-*|]*([A-Za-z]+\d+).*看到.+会以为[：:|\s]*\S/gm)].map((m) => m[1].toUpperCase()));
  const unseen = d.rows.filter((r) => !seen.has(r.beat.toUpperCase()));
  if (unseen.length) out.push(`${[...new Set(unseen.map((r) => r.beat))].join('、')} 没写进“关掉声音看一遍”：每句一行“${unseen[0].beat} 看到：……；会以为：……”，和“观众要得到什么”对不上的，回去改这句`);
  return out;
}

/**
 * 起审片页时给 agent 的提醒：
 *   分镜还没确认：没想完的地方（段落表、每句谁做了什么和什么变了、关掉声音看一遍）
 *   分镜已确认，某句还写着几个方案：用户分不清做的是哪个，页面上也不再让选
 */
export function designWarnings(dir) {
  const designFile = path.join(dir, '设计说明.md');
  if (!exists(designFile)) return [];
  const d = parseDesign(fs.readFileSync(designFile, 'utf8'));
  if (!d.state || !/已确认/.test(d.state)) return thinkingWarnings(d, beatSeconds(dir));
  const multi = [...new Set(d.rows.filter((r) => r.option).map((r) => r.beat))].filter((b) => d.rows.filter((r) => r.beat === b && r.option).length > 1);
  if (!multi.length) return [];

  // 用户在审片页选过的方案记在 审片意见.md 的“选的方案”里，后交的算数
  const picked = {};
  const fbFile = path.join(dir, FEEDBACK_FILE);
  if (exists(fbFile)) for (const s of parseFeedback(fs.readFileSync(fbFile, 'utf8'))) Object.assign(picked, s.picks);

  return multi.map((b) => {
    const opts = d.rows.filter((r) => r.beat === b && r.option).map((r) => r.option);
    const head = `分镜已确认，但 ${b} 还写着 ${opts.map((o) => '方案' + o).join('、')}`;
    if (picked[b] && opts.includes(picked[b])) return `${head}：用户在审片页选了方案 ${picked[b]}（${FEEDBACK_FILE}）。只留方案 ${picked[b]} 那一行，台词格里的“方案${picked[b]}”也去掉`;
    return `${head}，${FEEDBACK_FILE} 里没有用户选的哪个：先问用户（每个方案用一句话讲清画面怎么动），按回答只留那一行，台词格里的“方案X”也去掉`;
  });
}

// ---------- 意见写回 审片意见.md ----------

// 台词编号的样子：字母加数字（L01、D3）
const BEAT_ID = /^[A-Za-z]+\d+$/;
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** 画面坐标（1920×1080）说成大白话的方位：左上、正中、右下…… */
export function where(x, y) {
  const col = x < 640 ? '左' : x < 1280 ? '中' : '右';
  const row = y < 360 ? '上' : y < 720 ? '中' : '下';
  if (col === '中' && row === '中') return '正中';
  if (col === '中') return row === '上' ? '上方正中' : '下方正中';
  if (row === '中') return col === '左' ? '左边' : '右边';
  return col + row;
}

// 复查上次意见的三种结果
const RECHECK = { ok: '改好了', no: '没改好' };
const RECHECK_NONE = '没表态';
// 引用一条意见时只取开头一段，去掉会打断格式的书名号
const brief = (s) => { const x = oneLine(s).replace(/^(（上次的意见，没改好）)+/, '').replace(/[「」]/g, ''); return x.length > 40 ? x.slice(0, 40) + '…' : x; };

/**
 * 复查上次意见的几行：每条上次的意见写清是哪条、在哪、原话开头，和用户这次说的“改好了/没改好”。
 *   prev 是 parseFeedback 读出的上次那段；marks 的键：画面上的第 n 条是 f<n>，对分镜的第 k 条（从 0 数）是 b<k>
 *   原话从文件里读，不用页面传来的，免得两边对不上
 */
function recheckLines(prev, marks) {
  const st = (k) => RECHECK[marks[k]] || RECHECK_NONE;
  const lines = prev.frame.map((it) => {
    const head = [`上次第 ${it.n} 条`, `${it.t.toFixed(2)} 秒`];
    if (it.beat) head.push(it.beat);
    if (it.x != null) head.push(`画面${where(it.x, it.y)}（x ${it.x}，y ${it.y}）`);
    return `- ${head.join(' · ')}「${brief(it.text)}」：${st('f' + it.n)}`;
  });
  prev.board.forEach((it, k) => lines.push(`- 上次对 ${it.beat} 分镜的意见「${brief(it.text)}」：${st('b' + k)}`));
  return lines;
}

/**
 * 校验页面交来的意见，排成一段 Markdown。
 * body：{ source: { mode: 'video' | 'live', view: 'stage' | 'board', videoMtime }, items: [{ t, beat, text, x?, y? } | { on: 'board', beat, text }], ok: [beat], picks: { beat: 方案 }, overall, beats: { id: 台词 },
 *         recheck?: { of: 上次那段的标题, marks: { f1: 'ok' | 'no', b0: … }, at?: { f1: { t: 页面去看的那一刻, src: 'video' | 'live' } } } }
 *   on: 'board' 的是在分镜视图里对某句分镜写的意见，没有时间和位置
 *   recheck 是用户对上次意见逐条说的“改好了/没改好”；prev 是文件里标题等于 recheck.of 的那段（调用方按文件读出），找不到就不写这一节
 */
export function composeFeedback(body, now = new Date(), prev = null) {
  if (!body || typeof body !== 'object') throw new Error('意见格式不对：要一个对象');
  const items = Array.isArray(body.items) ? body.items : [];
  const okList = Array.isArray(body.ok) ? body.ok.map(String).filter((s) => BEAT_ID.test(s)) : [];
  // 整体意见可以分段，保留换行
  const overall = String(body.overall ?? '').replace(/\r\n?/g, '\n').trim();
  if (overall.length > MAX_OVERALL) throw new Error(`整体意见太长（${overall.length} 字，最多 ${MAX_OVERALL} 字）：删短一点再交`);
  // 选的方案：同一句分镜写了几个方案时，用户选的那个
  const picks = Object.entries(body.picks && typeof body.picks === 'object' ? body.picks : {})
    .filter(([k, v]) => BEAT_ID.test(k) && /^[A-Za-z0-9一二三四]$/.test(String(v)))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
  const beats = body.beats && typeof body.beats === 'object' ? body.beats : {};
  if (items.length > 200) throw new Error('一次最多交 200 条意见');
  const clean = items.map((it, i) => {
    const text = String(it.text ?? '').trim();
    if (!text) throw new Error(`第 ${i + 1} 条意见是空的`);
    const which = `${it.on === 'board' ? '对分镜' : Number.isFinite(Number(it.t)) ? Number(it.t).toFixed(2) + ' 秒' : ''}${BEAT_ID.test(String(it.beat || '')) ? ' · ' + it.beat : ''}`;
    if (text.length > MAX_ITEM) throw new Error(`${which} 那条意见太长（${text.length} 字，最多 ${MAX_ITEM} 字，开头是“${oneLine(text).slice(0, 12)}…”）：删短一点再交`);
    const beat = BEAT_ID.test(String(it.beat || '')) ? String(it.beat) : null;
    // 对分镜的意见：只认是哪句
    if (it.on === 'board') {
      if (!beat) throw new Error(`第 ${i + 1} 条意见没说是哪句台词`);
      return { on: 'board', beat, text };
    }
    const t = Number(it.t);
    if (!Number.isFinite(t) || t < 0) throw new Error(`第 ${i + 1} 条意见的时间不对：${it.t}`);
    const hasPos = Number.isFinite(Number(it.x)) && Number.isFinite(Number(it.y));
    const x = hasPos ? Math.round(Math.min(1920, Math.max(0, Number(it.x)))) : null;
    const y = hasPos ? Math.round(Math.min(1080, Math.max(0, Number(it.y)))) : null;
    const src = it.src === 'video' || it.src === 'live' ? it.src : null;
    return { t, beat, text, x, y, src };
  });
  // 复查上次的意见：只认文件里确实有的那段；用户一条都没点就不写这一节
  const rc = body.recheck && typeof body.recheck === 'object' ? body.recheck : null;
  const marks = rc && rc.marks && typeof rc.marks === 'object'
    ? Object.fromEntries(Object.entries(rc.marks).filter(([k, v]) => /^[fb]\d+$/.test(k) && v in RECHECK))
    : {};
  const recheck = prev && rc && rc.of === prev.title && Object.keys(marks).length ? recheckLines(prev, marks) : [];
  // 没改好的：带着原来的时间、位置重新列进这次的意见，agent 照常处理，下一轮还能接着看
  //   agent 改了台词时长时，页面去看的是那句的新开头：时间用页面交来的 at（只认合理的数），在哪个画面上看的也用页面的
  if (recheck.length) {
    const again = '（上次的意见，没改好）';
    const strip = (x) => x.replace(/^(（上次的意见，没改好）)+/, '');
    const at = rc.at && typeof rc.at === 'object' ? rc.at : {};
    prev.frame.filter((it) => marks['f' + it.n] === 'no').forEach((it) => {
      const a = at['f' + it.n] || {};
      const t = Number.isFinite(Number(a.t)) && Number(a.t) >= 0 ? Number(a.t) : it.t;
      const src = a.src === 'video' || a.src === 'live' ? a.src : it.src || null;
      clean.push({ t, beat: it.beat, text: again + strip(it.text), x: it.x, y: it.y, src });
    });
    prev.board.forEach((it, k) => { if (marks['b' + k] === 'no') clean.push({ on: 'board', beat: it.beat, text: again + strip(it.text) }); });
  }
  const onFrame = clean.filter((it) => it.on !== 'board').sort((a, b) => a.t - b.t);
  const byId = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const onBoard = clean.filter((it) => it.on === 'board').sort((a, b) => byId(a.beat, b.beat));
  if (!clean.length && !okList.length && !picks.length && !overall && !recheck.length) throw new Error('没有意见可交：至少写一条意见、勾一句“可以”、选一个方案或写整体意见');

  const src = body.source || {};
  // 看的是什么：画面（成片、实时画面，来回切着看时两样都有）、分镜表
  const videoText = `成片 out/video.mp4（${Number.isFinite(Number(src.videoMtime)) ? stamp(new Date(Number(src.videoMtime))) + ' 渲染' : '渲染时间不明'}）`;
  const liveText = '实时画面（工程当时的样子，没有声音）';
  const modes = new Set(onFrame.map((it) => it.src || src.mode));
  if (!modes.size && src.view !== 'board') modes.add(src.mode);
  // 两样都标过：每条写明是在哪个上面标的（改前改后对比时，对旧成片的意见不能当成对新样子的）
  const mixed = modes.size > 1;
  const seen = [];
  if (modes.has('video')) seen.push(videoText);
  if (modes.has('live')) seen.push(liveText);
  if (onBoard.length || picks.length || src.view === 'board') seen.push('分镜表（设计说明.md）');
  // 台词原文里的「」换掉：读回时靠「」认出引的台词
  const quote = (id) => (id && beats[id] ? `「${oneLine(beats[id]).replace(/「/g, '“').replace(/」/g, '”').slice(0, 60)}」` : '');
  const out = [`## 审片意见 · ${stamp(now)}`, '', `看的是：${seen.join('；')}`, ''];
  if (recheck.length) {
    out.push(`### 上次的意见改好没有（${prev.title.replace(/^审片意见 · /, '')} 交的那次）`, '', ...recheck, '');
    if (Object.values(marks).includes('no')) out.push('没改好的已经重新列进下面的意见里（开头写着“上次的意见，没改好”）。', '');
  }
  if (onBoard.length) {
    out.push('### 对分镜的意见（按句）', '');
    onBoard.forEach((it) => {
      out.push(`- ${it.beat}${quote(it.beat)}`);
      it.text.split(/\r?\n/).forEach((l) => out.push(`  ${l}`));
    });
    out.push('');
  }
  if (onFrame.length) {
    out.push('### 要改的地方（按时间）', '');
    onFrame.forEach((it, i) => {
      const head = [`${it.t.toFixed(2)} 秒`];
      if (it.beat) head.push(`${it.beat}${quote(it.beat)}`);
      if (it.x != null) head.push(`画面${where(it.x, it.y)}（x ${it.x}，y ${it.y}）`);
      if (mixed) head.push((it.src || src.mode) === 'video' ? '在成片上标的' : '在实时画面上标的');
      out.push(`${i + 1}. ${head.join(' · ')}`);
      // 多行意见缩进成同一条
      it.text.split(/\r?\n/).forEach((l) => out.push(`   ${l}`));
    });
    out.push('');
  }
  if (picks.length) out.push('### 选的方案', '', ...picks.map(([k, v]) => `- ${k}${quote(k)}：方案 ${v}`), '');
  if (okList.length) out.push('### 这几句可以', '', `- ${okList.join('、')}`, '');
  if (overall) out.push('### 整体意见', '', overall.replace(/^#/gm, '\\#'), '');
  if (onFrame.some((it) => it.x != null) || recheck.some((l) => /（x \d+，y \d+）/.test(l))) out.push('坐标是 1920×1080 画面里的位置。', '');
  return out.join('\n');
}

/**
 * 读回 审片意见.md：按“## 审片意见 · 时间”切成几段，新的在最后。每段：
 *   frame   “要改的地方”每一条：{ n, t, beat, x, y, text }（没标位置的 x、y 是 null）
 *   board   “对分镜的意见”每一条：{ beat, text }
 *   picks   选的方案 { 台词编号: 方案 }；ok 说可以的台词编号；overall 整体意见
 *   recheck “上次的意见改好没有”每一条：{ what, status, t, beat, x, y }（对分镜的那几条没有 t、x、y）
 * 格式就是 composeFeedback 写出的那样；用户手改过、对不上格式的行跳过
 */
export function parseFeedback(text) {
  const parts = String(text || '').split(/^(?=## 审片意见 · )/m).filter((p) => p.startsWith('## 审片意见 · '));
  return parts.map((raw) => {
    const lines = raw.replace(/\s+$/, '').split(/\r?\n/);
    const s = { title: lines[0].replace(/^## /, ''), raw: raw.replace(/\s+$/, ''), frame: [], board: [], picks: {}, ok: [], overall: '', recheck: [] };
    let sec = '';
    const overall = [];
    for (const l of lines.slice(1)) {
      if (/^### /.test(l)) { sec = l.slice(4); continue; }
      if (/^要改的地方/.test(sec)) {
        const m = /^(\d+)\. ([\d.]+) 秒(?: · ([A-Za-z]+\d+)(?:「[^」]*」)?)?(?: · 画面[^（]*（x (\d+)，y (\d+)）)?(?: · 在(成片|实时画面)上标的)?\s*$/.exec(l);
        if (m) { s.frame.push({ n: +m[1], t: +m[2], beat: m[3] || null, x: m[4] != null ? +m[4] : null, y: m[5] != null ? +m[5] : null, text: '', ...(m[6] ? { src: m[6] === '成片' ? 'video' : 'live' } : {}) }); continue; }
        // 条目下面缩进的几行是意见正文
        const last = s.frame.at(-1);
        if (last && /^ {3}/.test(l)) last.text += (last.text ? '\n' : '') + l.slice(3);
      } else if (/^对分镜的意见/.test(sec)) {
        const m = /^- ([A-Za-z]+\d+)(?:「[^」]*」)?\s*$/.exec(l);
        if (m) { s.board.push({ beat: m[1], text: '' }); continue; }
        const last = s.board.at(-1);
        if (last && /^ {2}/.test(l)) last.text += (last.text ? '\n' : '') + l.slice(2);
      } else if (/^选的方案/.test(sec)) {
        const m = /^- ([A-Za-z]+\d+)(?:「[^」]*」)?：方案 (\S+)\s*$/.exec(l);
        if (m) s.picks[m[1]] = m[2];
      } else if (/^这几句可以/.test(sec)) {
        const m = /^- (.+)$/.exec(l);
        if (m) s.ok.push(...m[1].split('、').map((x) => x.trim()).filter((x) => BEAT_ID.test(x)));
      } else if (/^整体意见/.test(sec)) {
        overall.push(l);
      } else if (/^上次的意见改好没有/.test(sec)) {
        const m = /^- (.+)：(改好了|没改好|没表态)\s*$/.exec(l);
        if (!m) continue;
        const f = /^上次第 \d+ 条 · ([\d.]+) 秒(?: · ([A-Za-z]+\d+))?(?: · 画面[^（]*（x (\d+)，y (\d+)）)?/.exec(m[1]);
        const b = /^上次对 ([A-Za-z]+\d+) 分镜的意见/.exec(m[1]);
        s.recheck.push({ what: m[1], status: m[2], t: f ? +f[1] : null, beat: f ? f[2] || null : b ? b[1] : null, x: f && f[3] != null ? +f[3] : null, y: f && f[4] != null ? +f[4] : null });
      }
    }
    // 整体意见是最后一节，去掉末尾的坐标说明
    s.overall = overall.join('\n').replace(/\n*坐标是 1920×1080 画面里的位置。\s*$/, '').replace(/^\\#/gm, '#').trim();
    return s;
  });
}

/**
 * 给 agent 的小结：这次意见里要做的事逐条列出，弱一点的 agent 照着做不漏项。
 *   s 是 parseFeedback 读出的一段；beatIds 是工程里全部台词编号（beats.json），用来列出用户没表态的句子；
 *   earlier 是更早交的几段：以前说过可以、这次没再提的句子不算没表态
 */
export function feedbackTodo(s, beatIds = [], earlier = []) {
  const join = (a) => a.join('、');
  const todo = [];
  if (s.frame.length) todo.push(`画面上要改 ${s.frame.length} 处：第 ${join(s.frame.map((f) => f.n))} 条${s.frame.some((f) => f.x != null) ? '（位置看下面的位置图）' : ''}`);
  // 没标位置的多半说的是节奏、或那一整句的画面：给出看那一秒前后的命令
  for (const f of s.frame.filter((f) => f.x == null)) {
    const from = Math.max(0, f.t - 1).toFixed(1);
    todo.push(`第 ${f.n} 条没标位置，说的多半是节奏或那一整句的画面：先看那一秒前后，bin/cm sheet <工程目录> --from ${from} --to ${(f.t + 1).toFixed(1)} --every 0.25`);
  }
  if (s.board.length) todo.push(`分镜要改：${join([...new Set(s.board.map((b) => b.beat))])}（按“对分镜的意见”改 设计说明.md 里这几句）`);
  for (const [k, v] of Object.entries(s.picks)) todo.push(`${k} 选了方案 ${v}：分镜表里 ${k} 只留方案 ${v} 那一行，删掉其他方案，台词格里的“方案${v}”也去掉`);
  const bad = s.recheck.filter((r) => r.status === '没改好');
  if (bad.length) todo.push(`其中 ${bad.length} 条是上次的意见没改好（开头写着“上次的意见，没改好”）：上次的改法没解决，换个改法`);
  // 上次的意见用户没点改好没有：不能当改好了
  const unsure = s.recheck.filter((r) => r.status === RECHECK_NONE);
  if (unsure.length) todo.push(`上次的意见有 ${unsure.length} 条用户没说改好没有（“上次的意见改好没有”一节里写着“没表态”）：别当改好了；自己对着那一处再看一遍，下次给用户看时请用户点一下`);
  if (s.overall) {
    todo.push('整体意见：看上面“整体意见”一节。先落到具体句子：是哪几句让用户这么觉得，再改那几句');
    // 说画面平、像幻灯片：最省事的改法是加推拉、抖动，演法没变，用户看完还是这句话
    if (/PPT|幻灯|太平|平淡|单调|呆板|无聊|没意思|死板|不够活|活一点|生动|没有?动/i.test(s.overall)) {
      todo.push('整体意见说的是画面平：逐句数一遍，哪几句只是换字、打勾、变色、冒出一样东西；挑最关键的一两句换演法，让里面的东西真的发生一件事。只加镜头推拉、抖动、放大弹一下，不算改了');
    }
  }
  const keep = [];
  // 同一句既说可以又提了意见：只改意见说的那处，别的别动
  const commented = new Set([...s.frame.map((f) => f.beat), ...s.board.map((b) => b.beat)]);
  const okClean = s.ok.filter((b) => !commented.has(b));
  const okWithNote = s.ok.filter((b) => commented.has(b));
  if (okClean.length) keep.push(`用户说可以的：${join(okClean)}（这几句别动）`);
  if (okWithNote.length) keep.push(`${join(okWithNote)} 说可以，也提了意见：只改意见说的那处，这几句别的别动`);
  const good = s.recheck.filter((r) => r.status === '改好了');
  if (good.length) keep.push(`上次的意见改好了 ${good.length} 条`);
  // 以前几次说过可以、这次没再提的：照旧别动
  const before = new Set(earlier.flatMap((e) => e.ok));
  const touched = new Set([...s.ok, ...commented, ...Object.keys(s.picks), ...s.recheck.map((r) => r.beat)]);
  const okBefore = beatIds.filter((b) => before.has(b) && !touched.has(b));
  if (okBefore.length) keep.push(`以前说过可以、这次没再提的：${join(okBefore)}（照旧别动）`);
  // 没表态：既没说可以、也没提意见、也没选方案的句子
  const silent = beatIds.filter((b) => !touched.has(b) && !before.has(b));
  const lines = ['小结（逐条做完，再给用户看）：'];
  lines.push(...(todo.length ? todo.map((x) => `  - ${x}`) : ['  - 没有要改的']));
  if (keep.length) lines.push(...keep.map((x) => `  - ${x}`));
  if (silent.length) lines.push(`  - 没表态的句子：${join(silent)}（用户没提意见，也没点“这句可以”；下次给用户看时提一句）`);
  return lines.join('\n');
}

/** 追加到工程的 审片意见.md：第一次写时加个文件头，之后每次交的意见接在后面 */
export function appendFeedback(dir, markdown) {
  const file = path.join(dir, FEEDBACK_FILE);
  let head = '# 审片意见\n\n在审片台里交的意见，一次一段，新的在最后。\n\n';
  if (exists(file)) {
    const old = fs.readFileSync(file, 'utf8');
    head = !old || /\n\n$/.test(old) ? '' : /\n$/.test(old) ? '\n' : '\n\n';
  }
  fs.appendFileSync(file, head + markdown + '\n');
  console.log(`${logPrefix}[dir=${dir}] 写入 ${FEEDBACK_FILE}，${markdown.length} 字`);
  return file;
}

/**
 * 写文件的接口只接本页面发来的请求：
 *   带了 Origin 头（浏览器发的）就必须是审片台自己的地址，别的网页借用户浏览器发来的拒掉；
 *   必须是 JSON（别的网站用表单提交发不出这种类型）
 */
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (origin) {
    let u;
    try { u = new URL(origin); } catch { return false; }
    // 用 127.0.0.1 或 localhost 打开都算，端口要是审片台自己这个
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) || +u.port !== req.socket.localPort) return false;
  }
  return /application\/json/.test(req.headers['content-type'] || '');
}

export { MAX_BODY };
