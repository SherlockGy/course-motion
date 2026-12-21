// 审片台（cm desk）：本机起一个页面，两个用途互不干扰——
//   浏览 skill 里的全部资产（只读）：动效库（标本、组合示例）、道具、音效和铺底音乐、主题色
//   审片（review.html）：登记进来的视频工程，给用户看本片、按台词标意见；只往那个工程里追加一个 审片意见.md（见 review.mjs）
// 每次请求都现读各处来源，不手抄清单；仓库里的文件一个都不写：
//   动效库 specimens/*/meta.json、templates/*/meta.json（和 cm lib 共用读取和筛选）
//   道具 props/office.js（说明取每个道具上面的注释）、props/samples.js（示例，页面里画）
//   音效 engine/sfx/index.json；主题色 engine/runtime/base.css
import fs from 'node:fs';
import path from 'node:path';
import { startServer, SKILL_ROOT, ENGINE_ROOT } from './server.mjs';
import { loadLibrary, filterLibrary, readPropDocs, carrierNames, carrierLabel } from './library.mjs';
import { makeRegistry, projectData, projectStamp, composeFeedback, parseFeedback, appendFeedback, sameOrigin, MAX_BODY, FEEDBACK_FILE } from './review.mjs';

const logPrefix = '[cm desk 审片台]';

// 审片台页面所在目录（index.html、desk.js、stage.html……）
export const DESK_ROOT = path.join(ENGINE_ROOT, 'desk');

// 每类条目 meta.json 该有的字段：没写的在维护提示里列出来
const REQUIRED = {
  specimen: { title: '标题', idea: '亮点', call: '调用写法', shapes: '形状', carriers: '载体', signals: '台词信号', needs: '载体上要有', duration: '时长', fits: '适合', not_fits: '不适合' },
  template: { title: '标题', shapes: '形状', carriers: '载体', tone: '语气', duration: '时长', fits: '适合', not_fits: '不适合' },
};
// 缺了会直接影响查找的字段，提示里写出后果
const CONSEQUENCE = {
  carriers: '按载体筛选（cm lib --carrier、审片台）时找不到它',
  signals: '按台词里的词搜（cm lib --q）时更难命中',
  shapes: '按形状筛选时找不到它',
};
const PREVIEWS = [['video', 'preview', 'preview.mp4', '样片'], ['sheet', 'sheet', 'preview-sheet.png', '帧条'], ['key', 'key', 'preview-key.png', '关键帧']];

const rel = (p) => path.relative(SKILL_ROOT, p).split(path.sep).join('/');
const url = (p) => '/cm/' + rel(p);
const empty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const camel = (id) => id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

/** 一个动效库条目的维护提示：缺字段、载体不是道具名、缺样片、示范工程不在、标本函数名对不上、id 和目录名不一样 */
export function libraryProblems(it, names = carrierNames()) {
  const out = [];
  const dirName = path.basename(it.dir);
  if (it.id !== dirName) out.push(`meta.json 里的 id「${it.id}」和目录名「${dirName}」不一样：cm lib、cm new --from 认的是 id`);
  for (const [k, label] of Object.entries(REQUIRED[it.kind] || {})) {
    if (empty(it[k])) out.push(`meta.json 没写「${label}」（${k}）${CONSEQUENCE[k] ? '：' + CONSEQUENCE[k] : ''}`);
  }
  // 载体写道具名，制作时直接对应要用的道具；写成别的词，按载体筛选就对不上
  for (const c of arr(it.carriers)) {
    if (c !== 'any' && !names[c]) out.push(`载体「${c}」不是道具名：carriers 写 props/office.js 里的道具名（${Object.keys(names).join('、')}），哪种载体都能用写 any；要的载体还没有道具，先加道具`);
  }
  for (const [, key, def, label] of PREVIEWS) {
    const f = path.join(it.dir, it[key] || def);
    if (!fs.existsSync(f)) out.push(`还没有${label} ${rel(f)}`);
  }
  if (!fs.existsSync(path.join(it.project, 'index.html'))) out.push(`示范工程不在：${rel(it.project)}（cm new --from ${it.id} 会失败）`);
  if (it.kind === 'specimen') {
    const code = path.join(it.dir, 'specimen.js');
    if (!fs.existsSync(code)) out.push(`没有 ${rel(code)}`);
    else if (!fs.readFileSync(code, 'utf8').includes(`Specimens.${camel(dirName)} =`)) out.push(`${rel(code)} 里找不到 Specimens.${camel(dirName)} = ……（函数名要是目录名的驼峰写法）`);
  }
  return out;
}

/** 动效库：每项带上样片地址、在仓库里的位置和维护提示 */
function libraryData() {
  const names = carrierNames();
  return loadLibrary().map((it) => {
    const files = {};
    for (const [name, key, def] of PREVIEWS) {
      const f = path.join(it.dir, it[key] || def);
      files[name] = fs.existsSync(f) ? url(f) : null;
    }
    const { dir, project, ...meta } = it;
    return {
      ...meta,
      files,
      paths: {
        dir: rel(dir),
        project: rel(project),
        code: it.kind === 'specimen' ? rel(path.join(dir, 'specimen.js')) : rel(path.join(project, 'scene.js')),
      },
      problems: libraryProblems(it, names),
    };
  });
}

/** 道具：每个道具上面的说明注释、中文名（和载体词的中文名是同一份） */
export function propDocs() {
  const { file, docs } = readPropDocs();
  return { source: rel(file), samples: 'props/samples.js', docs, titles: carrierNames() };
}

/** 音效和铺底音乐：engine/sfx/index.json，文件不在的列进维护提示 */
function soundData() {
  const dir = path.join(ENGINE_ROOT, 'sfx');
  const lib = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const problems = [];
  const at = (f) => {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) return url(p);
    problems.push(`engine/sfx/index.json 写了 ${f}，但文件不在 ${rel(p)}`);
    return null;
  };
  const sfx = Object.entries(lib.sfx || {}).map(([type, v]) => ({ type, desc: v.desc || '', gain_db: v.gain_db, files: (v.files || []).map((f) => ({ name: f, url: at(f) })) }));
  const bgm = Object.entries(lib.bgm || {}).map(([name, v]) => ({ name, desc: v.desc || '', gain_db: v.gain_db, loop: !!v.loop, file: { name: v.file, url: at(v.file) } }));
  return { source: 'engine/sfx/index.json', sfx, bgm, problems };
}

/** 主题色：engine/runtime/base.css 里 :root 的默认色、语义色，和每个 [data-theme='名字'] 预设 */
export function themeData() {
  const file = path.join(ENGINE_ROOT, 'runtime', 'base.css');
  const css = fs.readFileSync(file, 'utf8');
  const vars = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const root = vars((/:root\s*\{([\s\S]*?)\}/.exec(css) || [])[1] || '');
  const pick = (v, keys) => Object.fromEntries(keys.filter((k) => v[k]).map((k) => [k, v[k]]));
  const ACCENT = ['--accent', '--accent-2', '--accent-soft', '--accent-ink'];
  const presets = [...css.matchAll(/\[data-theme='([\w-]+)'\]\s*\{([\s\S]*?)\}/g)].map((m) => ({ name: m[1], vars: pick(vars(m[2]), ACCENT) }));
  return {
    source: rel(file),
    themes: [{ name: 'default', vars: pick(root, ACCENT) }, ...presets],
    semantic: pick(root, ['--good', '--good-soft', '--bad', '--bad-soft', '--warn', '--warn-soft']),
    neutral: pick(root, ['--bg', '--surface', '--ink', '--ink-3', '--line']),
  };
}

/** 审片台要的全部数据；每次请求现算。projects：登记进来审片的工程（页面顶上给入口） */
export function deskData(projects = []) {
  const library = libraryData();
  const sound = soundData();
  const uniq = (k) => [...new Set(library.flatMap((i) => arr(i[k])))].filter((v) => v !== 'any');
  const names = carrierNames();
  return {
    root: path.basename(SKILL_ROOT),
    library,
    // 载体筛选框：值是道具名，显示“对话窗口（win）”
    vocab: { shapes: uniq('shapes'), carriers: uniq('carriers').map((c) => ({ value: c, label: carrierLabel(c, names) })) },
    props: propDocs(),
    sound,
    theme: themeData(),
    projects,
  };
}

// 接口返回 JSON
function sendJson(res, obj, code = 200) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

/**
 * 起审片台服务：页面在 engine/desk/，/cm/* 照旧映射到 skill 根目录（样片、引擎、道具、音效）
 *   GET /api/desk.json             全部资产和维护提示
 *   GET /api/library?q=&shape=&carrier=&kind=   按 cm lib 的规则筛选，返回命中的 id
 *   POST /api/projects {dir}       登记一个视频工程来审片（cm desk <工程目录> 发的），返回登记号和审片地址
 *   GET /api/project?p=<登记号>    审片页要的工程数据：分镜表、成片、以前交过的意见
 *   GET /api/stamp?p=<登记号>      工程最近一次被改的时间：页面开着时隔几秒问一次，变了就提示用户刷新
 *   POST /api/feedback?p=<登记号>  用户交的意见，追加到那个工程的 审片意见.md
 *   /p/<登记号>/…                  登记过的工程里的文件（index.html、out/video.mp4……）
 * project：启动时就登记的工程目录（可选）
 */
export async function startDesk({ port = 0, project = null } = {}) {
  // 工程文件的路由表：登记时往里加 /p/<id>/ → 工程目录；静态服务每次请求都现查这张表
  const routes = {};
  const registry = makeRegistry(routes);
  const guard = (fn) => (req, res, body, u) => {
    try {
      fn(req, res, body, u);
    } catch (e) {
      console.error(`${logPrefix} 读资产出错：${e.message}`);
      sendJson(res, { error: e.message }, 500);
    }
  };
  // 读请求体：超过上限就拒
  const readJson = (body) => {
    if (Buffer.byteLength(body) > MAX_BODY) throw Object.assign(new Error('内容太大'), { code: 413 });
    try { return JSON.parse(body || '{}'); } catch { throw Object.assign(new Error('不是 JSON'), { code: 400 }); }
  };
  const write = (fn) => guard((req, res, body, u) => {
    if (!sameOrigin(req)) return sendJson(res, { error: '只接审片台自己页面发来的请求' }, 403);
    try {
      fn(req, res, readJson(body), u);
    } catch (e) {
      sendJson(res, { error: e.message }, [400, 404, 413].includes(e.code) ? e.code : 400);
    }
  });
  const proj = (u) => {
    const id = u.searchParams.get('p') || '';
    const dir = registry.get(id);
    if (!dir) throw Object.assign(new Error('这个视频没在审片台登记：请 agent 重新跑一次 cm desk <工程目录>，再刷新页面'), { code: 404 });
    return { id, dir };
  };
  const srv = await startServer(DESK_ROOT, {
    port,
    extraRoutes: routes,
    // 字体和 GSAP 不会在看的过程中变，允许缓存；样片、meta.json 不缓存，维护者改了刷新就能看到
    cacheable: /^\/cm\/(engine\/fonts\/|vendor\/)/,
    handlers: {
      'GET /api/desk.json': guard((req, res) => sendJson(res, deskData(registry.list().map(({ id, name }) => ({ id, name }))))),
      'POST /api/projects': write((req, res, b) => {
        // 不给目录时不能按当前目录算
        if (!b.dir || typeof b.dir !== 'string') throw new Error('要给工程目录：{ "dir": "/绝对路径" }');
        const r = registry.add(b.dir);
        sendJson(res, { ...r, review: '/review.html?p=' + r.id });
      }),
      'GET /api/projects': guard((req, res) => sendJson(res, { projects: registry.list() })),
      'GET /api/project': guard((req, res, body, u) => {
        let p;
        try { p = proj(u); } catch (e) { return sendJson(res, { error: e.message }, 404); }
        sendJson(res, projectData(p.id, p.dir, libraryData()));
      }),
      'GET /api/stamp': guard((req, res, body, u) => {
        let p;
        try { p = proj(u); } catch (e) { return sendJson(res, { error: e.message }, 404); }
        sendJson(res, { changed: projectStamp(p.dir) });
      }),
      'POST /api/feedback': write((req, res, b, u) => {
        const p = proj(u);
        // 用户对上次意见说了“改好了/没改好”：上次那段从文件里按标题找（同一分钟交了两次取后一次）
        const file = path.join(p.dir, FEEDBACK_FILE);
        const of = b && b.recheck && b.recheck.of;
        const prev = of && fs.existsSync(file) ? parseFeedback(fs.readFileSync(file, 'utf8')).filter((x) => x.title === of).at(-1) || null : null;
        const md = composeFeedback(b, new Date(), prev);
        appendFeedback(p.dir, md);
        sendJson(res, { file: FEEDBACK_FILE, path: path.join(p.dir, FEEDBACK_FILE), markdown: md });
      }),
      'GET /api/library': guard((req, res, body, u) => {
        const f = Object.fromEntries(['q', 'shape', 'carrier', 'kind'].map((k) => [k, u.searchParams.get(k) || undefined]));
        sendJson(res, { ids: filterLibrary(loadLibrary(), f).map((i) => i.id) });
      }),
    },
  });
  if (project) srv.project = registry.add(project);
  srv.registry = registry;
  return srv;
}
