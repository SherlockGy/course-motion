#!/usr/bin/env node
// 课程动效命令行 cm
// 用法见 printHelp()；所有命令的第一个参数都是视频工程目录（含 index.html 和 beats.json），cm sheet 也可以给视频文件
import fs from 'node:fs';
import path from 'node:path';
import { startServer, SKILL_ROOT, ENGINE_ROOT } from './lib/server.mjs';
import { mixAudio, voiceReport, MIX, DEFAULT_BGM, VOICE_TOLERANCE } from './lib/audio.mjs';
import { loadLibrary, printList, printDetail, projectSource, readPropDocs } from './lib/library.mjs';
import { loadCheckCodes, printRules } from './lib/codes.mjs';
import { runDoctor, printDoctor } from './lib/doctor.mjs';
import { startDesk } from './lib/desk.mjs';
import { beatRange } from './lib/part.mjs';
import { isProject, parseFeedback, feedbackTodo, reviewMessage, designWarnings, sampleHint, sampleGate, FEEDBACK_FILE } from './lib/review.mjs';

// 要开浏览器的模块（依赖 puppeteer-core）用到时才引入：依赖还没装好时，doctor、rules、lib、new、sfx 仍能用
let launch, openProject, renderVideo, projectFingerprint, run, makeSheet, makeStill, makeMarked, defaultTimes, checkProject;
async function loadBrowserModules() {
  try {
    ({ launch, openProject } = await import('./lib/browser.mjs'));
    ({ renderVideo, projectFingerprint, run } = await import('./lib/render.mjs'));
    ({ makeSheet, makeStill, makeMarked, defaultTimes } = await import('./lib/sheet.mjs'));
    ({ checkProject } = await import('./lib/check.mjs'));
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND') {
      console.error('引擎依赖还没装好（' + String(e.message).split('\n')[0] + '）。先运行 cm doctor，按提示装好再试');
      process.exit(1);
    }
    throw e;
  }
}

function printHelp() {
  console.log(`课程动效命令行

  cm doctor                                检查环境（Node、引擎依赖、浏览器、ffmpeg、磁盘），缺什么、怎么装
  cm rules                                 列出机检两层：哪些必须修，哪些可以写理由放行、怎么放行
  cm lib [--shape 形状] [--carrier 载体] [--q 关键词] [--kind specimen|template]
                                           查动效库：列出标本和组合示例，可按形状、载体、关键词筛
  cm lib <id>                              看一项的详情：亮点、角色、调用写法、适用与不适用、样片位置
  cm desk [--port 5174]                    审片台：浏览器里看库里全部资产（动效样片、道具、音效、主题色）和维护提示，只读
  cm desk <工程目录> [--only L03-L04] [--port 5174]
                                           审片：给用户看这个视频（成片或实时画面），按台词在画面上标意见；
                                           用户点“交给 agent”后意见追加到 <工程目录>/审片意见.md；
                                           --only 只请用户看这几句（先做一小块时用）
  cm feedback <工程目录> [--all]            读用户最近交的审片意见（--all 读全部），画面上的每条意见导出一张位置图：
                                           那一刻的画面，红圈是用户点的位置
  cm new <工程目录> --from <id>            从标本示范或组合示例复制出一个新工程（只复制，不改库里的东西）
                                           空白起步用 --from _blank；旧写法 --template <模板名> 仍可用
  cm preview <工程目录> [--port 5173]       本地预览，浏览器打开后可拖动时间轴
  cm props [名字]                          列出全部道具（表格、对话窗口、手机、时间条、人……）；带名字看它的参数、部位和怎么让它变
  cm sfx                                   列出音效类型、铺底音乐和 bgm-dip 让位规则
  cm info <工程目录> [--word "L02@关键词"]  打印节拍（含配音实际时长）、场景、卡点词落在第几秒、音效标记、有意静止和版式声明
  cm still <工程目录> --at <秒> [-o 文件]   导出单帧
  cm sheet <工程目录> [--only L03-L04] [--every 秒] [--from 秒 --to 秒] [--cols 4] [-o 文件]
                                           导出帧条（默认每句台词取三个时刻；文件名自动加序号，不覆盖上一轮）
  cm sheet <视频文件> [--every 秒] [--from 秒 --to 秒] [--cols 4] [-o 文件]
                                           看没有工程的成片：按时间均匀抽帧（默认不超过 30 帧，最多 60 帧），
                                           列出画面长时间不动的段落；帧条默认放在视频旁边
  cm check <工程目录> [--only L03-L04] [--step 0.25]
                                           机检：（--only 只查这几句，先做一小块时用）
                                           字号（含被动作指着的界面字）、密度、出画、停留时长、压字、骑线、倾斜、构图偏移、
                                           长时间静止、音效密度、配音文件。错误必须修；提醒要么改掉，要么剧本确实需要时
                                           用 S.allow(代码, 范围, '为哪句台词、为什么') 放行，放行的项和理由单独列出
  cm render <工程目录> [--only L03-L04] [--from 秒 --to 秒] [--fps 60] [--draft] [--no-audio] [--bgm 名称|文件|none]
            [--workers 数量] [-o 成片路径] [--work-dir 目录] [--fresh] [--min-free MB]
                                           渲染视频（含音效与铺底音乐），输出到 <工程目录>/out/
                                           中断后重跑同样的命令会接着渲（工程改过则从头渲；--fresh 强制从头）
                                           -o / --work-dir 可把成片、分段放到空间更大的磁盘
                                           磁盘剩余低于 --min-free（默认 150）MB 时暂停，腾出空间后自动继续

输出文件默认放在 <工程目录>/out/ 下。`);
}

// 打印给 agent 照抄的命令里的路径：带空格、引号这类字符时加上引号（Windows 用双引号）
function shellArg(p) {
  if (/^[\w\/.:\-\u4e00-\u9fff]+$/.test(p)) return p;
  return process.platform === 'win32' ? `"${p}"` : `'${p.replace(/'/g, `'\\''`)}'`;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) args[k] = true;
      else { args[k] = next; i++; }
    } else if (a === '-o') { args.o = argv[++i]; } else args._.push(a);
  }
  return args;
}

function projectDir(p) {
  if (!p) { printHelp(); process.exit(1); }
  const dir = path.resolve(p);
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    console.error(`工程目录里没有 index.html：${dir}`);
    process.exit(1);
  }
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  return dir;
}

async function withServer(dir, fn) {
  const srv = await startServer(dir);
  try { return await fn(srv.url); } finally { await srv.close(); }
}

// 输出文件的上级目录不存在时先建好：-o 指到还没建的目录（如 作品/帧条/x.png）也能直接写
function withParent(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

// 帧条默认文件名自动加序号，多轮修改的帧条不会互相覆盖：sheet-01.png、sheet-02.png……
function numbered(file) {
  const dir = path.dirname(file);
  const ext = path.extname(file);
  const stem = path.basename(file, ext);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${esc(stem)}-(\\d+)${esc(ext)}$`);
  let max = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = re.exec(f);
    if (m) max = Math.max(max, +m[1]);
  }
  return path.join(dir, `${stem}-${String(max + 1).padStart(2, '0')}${ext}`);
}

// 路径是不是一个文件（cm sheet 据此区分视频文件和工程目录）
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

// cm sheet <视频文件>：外部做的成片没有台词表，格子下面只标时间；画面长时间不动的段落在终端列出，格子上也标出来
async function sheetOfVideo(args) {
  await loadBrowserModules();
  const { probeVideo, autoEvery, videoTimes, grabFrames, findStill, MAX_VIDEO_FRAMES } = await import('./lib/video.mjs');
  const { layoutSheet } = await import('./lib/sheet.mjs');
  const file = path.resolve(args._[0]);
  const meta = await probeVideo(file);

  // 时间范围和间隔：不给 --every 时按片长挑一个整齐的间隔
  const from = args.from != null ? parseFloat(args.from) : 0;
  const to = args.to != null ? Math.min(parseFloat(args.to), meta.duration) : meta.duration;
  if (!(from >= 0) || !(to > from)) {
    console.error(`--from、--to 不对：视频总长 ${meta.duration.toFixed(2)} 秒，要 0 ≤ --from < --to`);
    process.exit(1);
  }
  const every = args.every ? parseFloat(args.every) : autoEvery(to - from);
  if (!(every > 0)) { console.error('--every 要写大于 0 的秒数，例如 --every 0.5'); process.exit(1); }
  const times = videoTimes(meta, { from, to, every });
  if (times.length > MAX_VIDEO_FRAMES) {
    console.error(`这样要抽 ${times.length} 帧，一张帧条最多 ${MAX_VIDEO_FRAMES} 帧：加大 --every，或用 --from、--to 只看一段`);
    process.exit(1);
  }

  // 找静止段（整条视频都看，和 --from、--to 无关），再抽帧
  const still = await findStill(file, { duration: meta.duration });
  const shots = await grabFrames(file, times);
  // 段落的结束时刻是“画面又变了”的那一刻，那一帧不算在段落里；数字和终端里打印的一致
  const span = ([a, b]) => `${a.toFixed(2)}–${b.toFixed(2)}s`;
  const within = (t) => ([a, b]) => t >= a - 1e-6 && t < b - 1e-6;
  const cells = shots.map((x) => {
    const d = still.dead.find(within(x.t));
    const n = still.near.find(within(x.t));
    const tag = d ? `<em>完全不动 ${span(d)}</em>` : n ? `<em>几乎不变 ${span(n)}</em>` : '';
    return { data: x.data, meta: `<b>${x.t.toFixed(2)}s</b>${tag}` };
  });

  // 帧条默认放在视频旁边，文件名带视频名、自动加序号，不覆盖上一张
  const stem = path.basename(file, path.extname(file));
  const name = args.every ? `${stem}-sheet-${args.from ?? 0}-${args.to ?? 'end'}-every${args.every}.png` : `${stem}-sheet.png`;
  const outFile = args.o ? withParent(path.resolve(args.o)) : numbered(path.join(path.dirname(file), name));
  const browser = await launch();
  try {
    await layoutSheet(browser, cells, outFile, { cols: +(args.cols || 4), title: `${path.basename(file)} · ${times.length} 帧 · 每 ${every} 秒一帧 · 总长 ${meta.duration.toFixed(1)}s` });
  } finally {
    await browser.close();
  }

  console.log(`视频：${file}`);
  console.log(`  总长 ${meta.duration.toFixed(2)} 秒，${meta.width}×${meta.height}${meta.fps ? `，${Math.round(meta.fps)} 帧/秒` : ''}`);
  console.log('画面长时间不动的段落（只看字幕带以上，和 cm check 同一标准）：');
  const rows = [
    ...still.dead.map(([a, b]) => ({ a, line: `  [完全不动] ${a.toFixed(2)}s → ${b.toFixed(2)}s（${(b - a).toFixed(1)} 秒，交付前体检会报死帧）` })),
    ...still.near.map(([a, b]) => ({ a, line: `  [几乎不变] ${a.toFixed(2)}s → ${b.toFixed(2)}s（${(b - a).toFixed(1)} 秒）` })),
  ].sort((x, y) => x.a - y.a);
  console.log(rows.length ? rows.map((r) => r.line).join('\n') : '  没有');
  console.log(`已导出帧条（${times.length} 帧，每 ${every} 秒一帧）：${outFile}`);

  // 视频在某个工程的 out/ 下：那个工程就是原工程，看工程的帧条带台词标注
  const proj = path.dirname(path.dirname(file));
  if (path.basename(path.dirname(file)) === 'out' && fs.existsSync(path.join(proj, 'index.html')) && fs.existsSync(path.join(proj, 'beats.json'))) {
    console.log(`提示：这个视频在工程 ${proj} 的 out/ 下。要改动效就改这个工程；看它的帧条（带台词标注）用 cm sheet ${proj}`);
  }
}

// 一句配音的情况，给 cm info 用
function voiceNote(v) {
  if (!v.exists) return `配音缺失：${v.audio}（应在 ${v.abs}）`;
  if (v.voice == null) return `配音读不出时长：${v.audio}`;
  const d = v.voice - v.beat;
  const tag = d > VOICE_TOLERANCE ? `，比节拍长 ${d.toFixed(2)} 秒` : d < -0.5 ? `，比节拍短 ${(-d).toFixed(2)} 秒` : '';
  return `配音 ${v.voice.toFixed(2)} 秒${tag}`;
}

// 配音文件的机检项：文件不存在、配音比节拍长，级别查层级表（engine/runtime/cm.js 的 CHECK_CODES，两项都是必须修）
function voiceIssues(info, vr) {
  const out = [];
  const level = (code) => (info.checkCodes?.[code]?.tier === 'may' ? 'warn' : 'error');
  for (const v of vr) {
    const t = +(info.beats.find((b) => b.id === v.id)?.start ?? 0).toFixed(2);
    if (!v.exists) {
      out.push({ level: level('voice_missing'), code: 'voice_missing', t, msg: `台词 ${v.id} 的配音文件不存在：节拍表写的是 ${v.audio}，按工程目录解析为 ${v.abs}。把文件放到这里，或改 beats.json 的 audio 字段` });
    } else if (v.voice != null && v.voice > v.beat + VOICE_TOLERANCE) {
      const est = v.durGiven ? '' : '（这句没写 dur，现在的时长是按字数估的）';
      out.push({ level: level('voice_longer'), code: 'voice_longer', t, msg: `台词 ${v.id} 的配音 ${v.voice.toFixed(2)} 秒，比节拍时长 ${v.beat.toFixed(2)} 秒长 ${(v.voice - v.beat).toFixed(2)} 秒${est}：会和下一句叠在一起，画面也会比声音先走。把 beats.json 里这句的 dur 改成 ${v.voice.toFixed(2)}` });
    }
  }
  return out;
}

// refs：要换算成秒的卡点词（'L02@关键词'），用引擎自己的换算，结果放在 info.wordTimes
async function getInfo(url, refs = []) {
  const browser = await launch();
  try {
    const { page, info } = await openProject(browser, url);
    if (refs.length) info.wordTimes = await page.evaluate((list) => list.map((ref) => { try { return { ref, t: window.CM.absTime(ref) }; } catch { return { ref, t: null }; } }), refs);
    return info;
  } finally { await browser.close(); }
}

const fmt = (t) => t.toFixed(2).padStart(6);

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  // 任何命令后面带 --help / -h 都只打印帮助，不真的执行（否则 cm desk --help 会去起审片台、cm render --help 会开始渲染）
  if (!cmd || ['help', '--help', '-h'].includes(cmd) || args.help || args._.includes('-h')) return printHelp();

  if (cmd === 'lib') {
    const items = loadLibrary();
    if (args._[0]) return printDetail(items, args._[0]);
    return printList(items, { kind: args.kind, shape: args.shape, carrier: args.carrier, q: args.q });
  }

  if (cmd === 'new') {
    const dir = path.resolve(args._[0] || '');
    // --from 可以是标本 id（复制它的示范工程）或模板名；--template 是旧写法
    const tpl = args.from || args.template;
    const fromLib = typeof tpl === 'string' ? projectSource(loadLibrary(), tpl) : null;
    const src = fromLib || path.join(SKILL_ROOT, 'templates', typeof tpl === 'string' ? tpl : '', 'project');
    if (!tpl || tpl === true || !fs.existsSync(src)) {
      const ids = loadLibrary().map((i) => i.id);
      console.error('请用 --from 指定要复制的标本或组合示例（cm lib 查有哪些）。可用：\n  _blank（空白起步）\n  ' + ids.join('\n  '));
      process.exit(1);
    }
    if (fs.existsSync(dir) && fs.readdirSync(dir).length) { console.error('目标目录已存在且不为空，为避免覆盖已停止：' + dir); process.exit(1); }
    // 只复制工程本身：库里示范工程跑过 check、render 留下的 out/、分段工作目录不带过去
    const skip = (p) => { const rel = path.relative(src, p).split(path.sep)[0]; return rel === 'out' || rel.startsWith('.render-'); };
    fs.cpSync(src, dir, { recursive: true, filter: (p) => !skip(p) });
    console.log(`已从「${tpl}」创建工程：${dir}\n下一步按 course-motion 透镜里的步骤做（做视频时：分镜确认前只写 beats.json 和 设计说明.md，确认后再改 scene.js）`);
    return;
  }

  if (cmd === 'doctor') {
    const ok = printDoctor(await runDoctor());
    process.exit(ok ? 0 : 1);
  }

  if (cmd === 'rules') return printRules(loadCheckCodes());

  // 审片台：不带工程目录是浏览库里的资产；带工程目录是审这个视频。一直运行到 Ctrl+C
  if (cmd === 'desk') {
    const port = +(args.port || 5174);
    const proj = args._[0] ? path.resolve(args._[0]) : null;
    if (proj && !isProject(proj)) {
      console.error(`不是视频工程（要有 index.html 和 beats.json）：${proj}`);
      process.exit(1);
    }
    // 只请用户看其中几句：先按 beats.json 核对编号，写错了当场说，不等用户打开页面才发现
    let part = null;
    if (proj && args.only) {
      const raw = JSON.parse(fs.readFileSync(path.join(proj, 'beats.json'), 'utf8'));
      const beats = Array.isArray(raw) ? raw : raw.beats || [];
      part = beatRange({ beats }, args.only).label;
    }
    // 审片地址，和照抄给用户的那段话；用户交了意见后怎么读
    const reviewLine = (base, id) => {
      const u = `${base}/review.html?p=${id}${part ? `&only=${part}` : ''}`;
      const msg = reviewMessage(proj, u, part).split('\n').map((l) => '  ' + l).join('\n');
      // 分镜里没想完、或会让用户看糊涂的地方，先告诉 agent
      const warn = designWarnings(proj).map((w) => `先改：${w}\n`).join('');
      return `${warn}审片地址：${u}\n发给用户（照抄，口气可以改）：\n${msg}\n用户说看完了：bin/cm feedback ${shellArg(proj)}（意见在 ${path.join(proj, FEEDBACK_FILE)}）`;
    };
    let srv;
    try {
      srv = await startDesk({ port, project: proj });
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
      // 占着端口的就是审片台：直接给地址（页面每次打开都现读库里的文件，开着的那个看到的也是最新的）
      const opened = `http://127.0.0.1:${port}`;
      const isDesk = await fetch(`${opened}/api/desk.json`, { signal: AbortSignal.timeout(5000) })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => Array.isArray(d?.library))
        .catch(() => false);
      if (isDesk) {
        if (proj) {
          // 开着的审片台登记这个工程，就能审了
          const r = await fetch(`${opened}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir: proj }), signal: AbortSignal.timeout(5000) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) { console.error(`审片台已经开着，但登记这个工程失败：${d.error || r.status}`); process.exit(1); }
          console.log(`审片台已经开着，已登记这个工程（这次没有再起一个：之前是你起的，收尾时照样停掉它；不是你起的不用管）。\n${reviewLine(opened, d.id)}`);
          return;
        }
        console.log(`审片台已经开着，地址：${opened}/  （这次没有再起一个：之前是你起的，收尾时照样停掉它；不是你起的不用管）`);
        return;
      }
      console.error(`端口 ${port} 被别的程序占着：加 --port ${port + 1} 换一个端口再跑`);
      process.exit(1);
    }
    if (srv.project) console.log(reviewLine(srv.url, srv.project.id));
    console.log(`审片台地址：${srv.url}/  （库里的资产，只读；每次打开都是最新的；Ctrl+C 结束）`);
    // 道具和主题色页要用引擎依赖里的 gsap 画；没装时动效库、音效照常能看，只是那两页画不出来
    if (!fs.existsSync(path.join(ENGINE_ROOT, 'node_modules/gsap/dist/gsap.min.js'))) {
      console.error('提醒：引擎依赖还没装，“道具”“主题色”两页会画不出来。先跑 bin/cm doctor，按它说的装好再刷新页面');
    }
    return;
  }

  // 道具：说明取自 props/office.js 每个道具上面的注释，不另写一份
  if (cmd === 'props') {
    const { docs } = readPropDocs();
    const name = args._[0];
    if (name) {
      if (!docs[name] || name === 'part') { console.error(`没有道具「${name}」。现有：${Object.keys(docs).filter((k) => k !== 'part').join('、')}`); process.exit(1); }
      // 参数和默认值直接从函数头上取，等号后面就是默认值
      const src = fs.readFileSync(path.join(SKILL_ROOT, 'props/office.js'), 'utf8');
      const head = new RegExp(`^    ${name}\\(parent(?:, \\{([\\s\\S]*?)\\} = \\{\\})?\\) \\{$`, 'm').exec(src);
      const sig = (head?.[1] || '').replace(/\s+/g, ' ').trim();
      console.log(`Props.${name}\n${docs[name]}\n\n${sig ? `参数（等号后面是默认值）：{ ${sig} }` : `参数看 props/office.js 里的 ${name}(…)`}`);
      return;
    }
    console.log('道具（现成的物件，在 scene.js 里用 Props.名字(S.camera, { … }) 建）：');
    for (const [k, d] of Object.entries(docs)) if (k !== 'part') console.log(`  ${k.padEnd(10)} ${d.split('\n')[0]}`);
    console.log('\n看一个道具的参数、部位和怎么让它变：cm props <名字>\n没有合适的：在自己的 scene.js 里写 DOM 搭一个');
    return;
  }

  if (cmd === 'sfx') {
    const lib = JSON.parse(fs.readFileSync(path.join(ENGINE_ROOT, 'sfx/index.json'), 'utf8'));
    console.log("音效类型（S.cue(时间, '类型')，或各工具的 sfx 参数）：");
    for (const [k, v] of Object.entries(lib.sfx)) console.log(`  ${k.padEnd(14)} ${String(v.files.length).padStart(2)} 个变体  ${String(v.gain_db).padStart(4)} dB  ${v.desc || ''}`);
    console.log(`\n铺底音乐（cm render --bgm 名称 | 文件路径 | none，默认 ${DEFAULT_BGM}）：`);
    for (const [k, v] of Object.entries(lib.bgm)) console.log(`  ${k.padEnd(14)} ${String(v.gain_db).padStart(4)} dB  ${v.desc || ''}`);
    console.log(`  首 ${MIX.bgmFadeIn} 秒淡入、尾 ${MIX.bgmFadeOut} 秒淡出；工程里有配音时整体再降 ${MIX.voiceDuckDb} dB`);
    console.log(`\n特殊标记：\n  bgm-dip        S.cue(时间, 'bgm-dip')：铺底音乐让位。标记前 ${MIX.dipPre} 秒开始压低（压低 ${Math.round(MIX.dipDepth * 100)}%），保持到标记后 ${MIX.dipHold} 秒，再用 ${MIX.dipRecover} 秒恢复`);
    console.log('\n替换音效文件、调整默认响度只改 engine/sfx/index.json，不用改代码');
    return;
  }

  // cm sheet 给的是视频文件（外部做的成片，没有工程目录）：按时间均匀抽帧，并列出画面长时间不动的段落
  if (cmd === 'sheet' && args._[0] && isFile(args._[0])) return sheetOfVideo(args);
  if (cmd === 'sheet' && /\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(args._[0] || '') && !fs.existsSync(args._[0])) {
    console.error(`找不到这个视频文件：${path.resolve(args._[0])}`);
    process.exit(1);
  }

  const dir = projectDir(args._[0]);
  if (cmd !== 'preview') await loadBrowserModules();
  const out = (name) => withParent(path.resolve(args.o || path.join(dir, 'out', name)));

  if (cmd === 'preview') {
    const port = +(args.port || 5173);
    let srv;
    try {
      srv = await startServer(dir, { port });
    } catch (e) {
      if (e.code === 'EADDRINUSE') { console.error(`端口 ${port} 已被占用（可能已经开着一个预览）：加 --port ${port + 1} 换一个端口再试`); process.exit(1); }
      throw e;
    }
    console.log(`预览地址：${srv.url}/index.html  （Ctrl+C 结束）`);
    return;
  }

  if (cmd === 'info') {
    return withServer(dir, async (url) => {
      // 卡点词：--word 问的，加上 scene.js 里 S.t('L02@关键词') 用到的
      const asked = args.word ? String(args.word).split(/[,，]/).map((x) => x.trim()).filter(Boolean) : [];
      const code = fs.existsSync(path.join(dir, 'scene.js')) ? fs.readFileSync(path.join(dir, 'scene.js'), 'utf8') : '';
      const used = [...code.matchAll(/\(\s*['"`]([A-Za-z0-9_-]+@[^'"`${}\n]+)['"`]/g)].map((m) => m[1].trim());
      const info = await getInfo(url, [...new Set([...asked, ...used])]);
      const vr = await voiceReport(info.beats, dir);
      const d = info.beatDefaults;
      console.log(`总时长 ${info.duration.toFixed(2)} 秒`);
      // 打印这部片子实际用的值；beats.json 没写的那几项用默认值，标出来
      const own = JSON.parse(fs.readFileSync(path.join(dir, 'beats.json'), 'utf8'));
      const val = (k) => `${k} ${own[k] ?? d[k]} 秒${own[k] == null ? '（默认）' : ''}`;
      console.log(`开头留白 ${val('lead')}、句间隔 ${val('gap')}、结尾留白 ${val('tail')}，在 beats.json 里改；没写 dur 的句子按每秒 ${d.cps} 字估算，最短 ${d.minDur} 秒`);
      console.log('\n台词：');
      info.beats.forEach((b) => {
        const v = vr.find((x) => x.id === b.id);
        const est = b.durGiven ? '' : '  （dur 按字数估算）';
        console.log(`  ${b.id} ${fmt(b.start)} → ${fmt(b.end)}  ${b.text}${est}${v ? `  [${voiceNote(v)}]` : ''}`);
      });
      console.log('\n场景：');
      info.scenes.forEach((s) => console.log(`  ${s.id.padEnd(16)} ${fmt(s.start)} → ${fmt(s.end)}`));
      const words = (info.wordTimes || []).filter((x) => x.t != null || asked.includes(x.ref));
      if (words.length) {
        console.log('\n卡点词（全片时间；问别的词：--word "L02@关键词"）：');
        words.sort((a, b) => (a.t ?? 1e9) - (b.t ?? 1e9)).forEach((x) => console.log(`  ${x.t != null ? fmt(x.t) : '找不到'}  ${x.ref}${x.t == null ? '（没有这句台词，或台词里没有这个词）' : ''}`));
      }
      console.log(`\n音效标记（${info.cues.length} 个）：`);
      info.cues.forEach((c) => console.log(`  ${fmt(c.t)}  ${c.type}${c.gain !== 1 ? ' ×' + c.gain : ''}`));
      if (info.holds.length) {
        console.log('\n有意静止：');
        info.holds.forEach((h) => console.log(`  ${fmt(h.start)} → ${fmt(h.end)}  ${h.reason}`));
      }
      if (info.declares.length) {
        const kind = { tilt: '有意倾斜', over: '有意压字', bleed: '有意出画' };
        console.log('\n版式声明：');
        info.declares.forEach((x) => console.log(`  ${kind[x.kind]}  ${x.scene} / ${x.target}  ${x.reason}`));
      }
      if ((info.allows || []).length) {
        console.log('\n写了理由放行的提醒（S.allow）：');
        info.allows.forEach((a) => console.log(`  ${a.code}  ${a.scene}${a.target ? ' / ' + a.target : ''}${a.from != null ? `  ${fmt(a.from)} → ${fmt(a.to)}` : ''}  ${a.reason}`));
      }
    });
  }

  // 读审片意见：打印最近一次交的（--all 全部），画面上的意见导出位置图
  if (cmd === 'feedback') {
    const logPrefix = `[cm feedback 读审片意见][dir=${dir}]`;
    const file = path.join(dir, FEEDBACK_FILE);
    const secs = fs.existsSync(file) ? parseFeedback(fs.readFileSync(file, 'utf8')) : [];
    if (!secs.length) {
      console.log(`还没有审片意见：用户还没在审片页点“交给 agent”（应在 ${file}）`);
      return;
    }
    const pick = args.all ? secs : secs.slice(-1);
    console.log(pick.map((x) => x.raw).join('\n\n'));
    if (!args.all && secs.length > 1) console.log(`\n（这是第 ${secs.length} 次交的意见；以前的 ${secs.length - 1} 次加 --all 看）`);
    // 小结：最近一次要做的事逐条列出；没表态的句子按 beats.json 里的全部台词算
    let beatIds = [];
    try { beatIds = (JSON.parse(fs.readFileSync(path.join(dir, 'beats.json'), 'utf8')).beats || []).map((b) => b.id).filter(Boolean); } catch (e) { console.error(`${logPrefix} 读不了 beats.json，小结里不列没表态的句子：${e.message}`); }
    console.log('\n' + feedbackTodo(secs.at(-1), beatIds, secs.slice(0, -1)));
    const items = pick.flatMap((x) => x.frame);
    if (!items.length) return;
    return withServer(dir, async (url) => {
      const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const cells = items.map((it) => ({ ...it, meta: `<b>${it.n}. ${it.t.toFixed(2)}s</b>${it.beat ? `<i>${it.beat}</i>` : ''}<span>${esc(it.text.split('\n')[0].slice(0, 30))}</span>${it.x == null ? '<em>没标位置</em>' : ''}` }));
      const target = args.o ? withParent(path.resolve(args.o)) : numbered(path.join(dir, 'out', 'feedback.png'));
      const hits = await makeMarked(url, cells, target, { title: `${path.basename(dir)} · 审片意见位置 · 画面是工程现在的样子` });
      console.log(`\n已导出意见位置图（${items.length} 格，红圈是用户点的位置；画面是工程现在的样子，改过的地方会和用户看到的不同）：${target}`);
      // 点的位置上是哪个元素：类名拿去 scene.js、style.css 里找
      const lines = items.map((it, i) => (it.x == null ? null : `  第 ${it.n} 条（${it.t.toFixed(2)} 秒）：${hits[i].length ? hits[i].join(' ← ') : '没点在元素上（空白处或背景）'}`)).filter(Boolean);
      if (lines.length) console.log(`用户点的位置上现在是（从上往下，← 后面是它下面那层）：\n${lines.join('\n')}`);
    });
  }

  if (cmd === 'still') {
    const t = parseFloat(args.at ?? '0');
    return withServer(dir, async (url) => {
      const file = out(`still-${t.toFixed(2)}.png`);
      await makeStill(url, t, file);
      console.log('已导出：' + file);
      // 要提醒时才去读时长（多开一次浏览器）
      const hint = sampleHint(dir, Infinity) && sampleHint(dir, (await getInfo(url)).duration);
      if (hint) console.log('下一步：' + hint);
    });
  }

  if (cmd === 'sheet') {
    return withServer(dir, async (url) => {
      const info = await getInfo(url);
      const part = args.only ? beatRange(info, args.only) : null;
      const from = part ? part.from : args.from != null ? parseFloat(args.from) : undefined;
      const to = part ? part.to : args.to != null ? parseFloat(args.to) : undefined;
      let times = defaultTimes({ ...info, from, to }, args.every ? parseFloat(args.every) : null);
      if (from != null || to != null) times = times.filter((t) => t >= (from ?? 0) && t <= (to ?? info.duration));
      const name = part ? `sheet-${part.label}${args.every ? `-every${args.every}` : ''}.png` : args.every ? `sheet-${from ?? 0}-${to ?? 'end'}-every${args.every}.png` : 'sheet.png';
      const file = args.o ? withParent(path.resolve(args.o)) : numbered(path.join(dir, 'out', name));
      await makeSheet(url, times, file, { cols: +(args.cols || 4), title: `${path.basename(dir)} · ${times.length} 帧 · 总长 ${info.duration.toFixed(1)}s` });
      console.log(`已导出帧条（${times.length} 帧）：${file}`);
    });
  }

  if (cmd === 'check') {
    return withServer(dir, async (url) => {
      // 小样还没做：整片先不查（先不读时长判断一次，免得多开浏览器）
      const gate = !args.only && sampleGate(dir, Infinity) && sampleGate(dir, (await getInfo(url)).duration);
      if (gate) { console.error(gate); process.exitCode = 1; return; }
      const { issues, allowed, samples, info, part, thin, zoomMax } = await checkProject(url, { step: parseFloat(args.step || '0.25'), only: args.only });
      const beats = part.ids ? info.beats.filter((b) => part.ids.includes(b.id)) : info.beats;
      issues.push(...voiceIssues(info, await voiceReport(beats, dir)));
      const errs = issues.filter((i) => i.level === 'error');
      const warns = issues.filter((i) => i.level === 'warn');
      console.log(`机检完成${part.label ? `（只查了 ${part.label}，其余句子没查）` : ''}：采样 ${samples} 次，错误 ${errs.length} 个，提醒 ${warns.length} 个，写了理由放行 ${allowed.length} 个`);
      for (const i of [...errs, ...warns]) console.log(`  [${i.level === 'error' ? '错误' : '提醒'}] ${i.t == null ? '' : i.t.toFixed(2) + 's '}${i.code}：${i.msg}`);

      // 放行的提醒和有意版式声明单独列出，交付时给人看理由
      if (allowed.length) {
        console.log('\n写了理由放行的提醒（S.allow）：');
        for (const a of allowed) console.log(`  [放行] ${a.t.toFixed(2)}s ${a.code}：${a.reason}`);
      }
      const decl = [
        ...info.declares.map((x) => `  [声明] ${{ tilt: '有意倾斜', over: '有意压字', bleed: '有意出画' }[x.kind]} ${x.target}：${x.reason}`),
        ...info.holds.map((h) => `  [声明] 有意静止 ${h.start.toFixed(2)}–${h.end.toFixed(2)}s：${h.reason}`),
      ];
      if (decl.length) {
        // 同样的声明（例如引擎动作自动声明的扫读光带）合成一行，后面写次数
        const n = new Map();
        decl.forEach((x) => n.set(x, (n.get(x) || 0) + 1));
        console.log(`\n有意版式和静止声明（${decl.length} 条，涉及的提醒不再报）：`);
        n.forEach((k, x) => console.log(k > 1 ? `${x} ×${k}` : x));
      }
      const hint = part.label ? null : sampleHint(dir, info.duration);
      if (hint) console.log('\n先改：' + hint);
      // 整片一个景别：只提示，不算提醒。有的片子确实不用推近
      if (!part.label && info.duration > 15 && zoomMax < 1.3) {
        console.log(`\n看一眼镜头：整片都是全景，最多只放大到 ${zoomMax.toFixed(2)} 倍。对照分镜，哪几句讲的是某一处（一个数、一行字、一个人的反应），用 S.closeup 推到跟前，讲完拉回来；一句都没有就不用管`);
      }
      // 内容只占横着的一条、上下大片空着：同样只提示
      if (thin.length) {
        const where = thin.map((x) => {
          const ids = info.beats.filter((b) => b.start < x.to && b.end > x.from).map((b) => b.id).join('、');
          return `${x.from.toFixed(1)}–${x.to.toFixed(1)} 秒${ids ? `（${ids}）` : ''}高只占 ${Math.round(x.share * 100)}%`;
        }).join('；');
        console.log(`\n看一眼大小：${where}，内容缩成横着的一条，上下空着，在手机上看不清。一排同样的东西不用一样大：台词说到哪一个，就把哪一个放大、拿到前面来，或用 S.closeup 推过去；要看全部时排成两行。有意留白就不用管`);
      }
      fs.writeFileSync(path.join(dir, 'out', 'check.json'), JSON.stringify(issues, null, 2));
      fs.writeFileSync(path.join(dir, 'out', 'check-allowed.json'), JSON.stringify(allowed, null, 2));
      if (errs.length) process.exitCode = 2;
    });
  }

  if (cmd === 'render') {
    return withServer(dir, async (url) => {
      const info = await getInfo(url);
      const draft = !!args.draft;
      const fps = +(args.fps || (draft ? 30 : 60));
      const part = args.only ? beatRange(info, args.only) : null;
      const from = part ? part.from : args.from != null ? parseFloat(args.from) : 0;
      const to = part ? part.to : args.to != null ? parseFloat(args.to) : info.duration;
      const tag = part ? `-${part.label}` : from > 0 || to < info.duration ? `-${from}-${to}` : '';
      const noAudio = !!args['no-audio'];
      const final = out(noAudio ? `video${tag}.silent.mp4` : `video${tag}.mp4`);
      const quality = draft ? 24 : 16;
      const hint = tag ? null : sampleHint(dir, info.duration);
      if (hint) console.warn('提醒：' + hint);

      // 0. 配音文件预检：缺文件在渲染前就停下，写明缺哪个、应该放在哪
      if (!noAudio) {
        const vr = await voiceReport(info.beats.filter((b) => b.start >= from && b.start < to), dir);
        const missing = vr.filter((v) => !v.exists);
        if (missing.length) {
          throw new Error('配音文件缺失，渲染前已停止：\n' + missing.map((v) => `  台词 ${v.id}：节拍表写的是 ${v.audio}，按工程目录解析为 ${v.abs}`).join('\n')
            + '\n把文件放到对应位置，或改 beats.json 的 audio 字段；只想先看画面可以加 --no-audio');
        }
        for (const v of vr) {
          if (v.voice != null && v.voice > v.beat + VOICE_TOLERANCE) console.warn(`提醒：台词 ${v.id} 的配音比节拍长 ${(v.voice - v.beat).toFixed(2)} 秒，会和下一句叠在一起（cm check 里有改法）`);
        }
      }

      // 工作目录：默认放在成片旁边（-o 指到别的盘时一起过去）；--work-dir 可单独指定
      const workName = `.render-${path.basename(final, '.mp4')}`;
      const workDir = args['work-dir'] ? path.resolve(args['work-dir'], workName) : path.join(path.dirname(final), workName);
      fs.mkdirSync(workDir, { recursive: true });

      // 1. 先混音轨：几秒钟就完成，缺配音文件之类的问题在渲画面之前就能暴露
      let audio = null;
      let a = null;
      const bgm = args.bgm === 'none' ? null : (args.bgm || DEFAULT_BGM);
      if (!noAudio) {
        // 截取片段时，音效时间同步平移
        const clipInfo = {
          duration: to - from,
          cues: info.cues.filter((c) => c.t >= from && c.t < to).map((c) => ({ ...c, t: c.t - from })),
          beats: info.beats.filter((b) => b.start >= from && b.start < to).map((b) => ({ ...b, start: b.start - from })),
        };
        const wav = path.join(workDir, 'audio.wav');
        a = await mixAudio(clipInfo, { projectDir: dir, bgm, out: wav });
        if (a.missing.length) console.warn('音效库里没有这些类型，已跳过：' + a.missing.join('、'));
        // 编成 AAC 再参与封装：比 wav 小得多，低磁盘时少占空间
        audio = path.join(workDir, 'audio.m4a');
        await run('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-c:a', 'aac', '-b:a', '192k', audio]);
        fs.unlinkSync(wav);
      }

      // 2. 画面分段渲染（可续渲），3. 封装成片
      const fingerprint = projectFingerprint(dir, { fps, from, to, quality });
      const r = await renderVideo(url, info, {
        fps, from, to, out: final, quality, audio, workDir, fingerprint,
        workers: args.workers ? +args.workers : undefined,
        fresh: !!args.fresh,
        minFreeMB: args['min-free'] != null ? +args['min-free'] : undefined,
      });
      if (audio) fs.unlinkSync(audio);
      try { fs.rmdirSync(workDir); } catch { /* 目录不空就留着 */ }

      const resumed = r.resumed ? `（续渲，沿用了 ${r.resumed}/${r.segments} 段）` : '';
      console.log(`画面渲染完成：${r.frames} 帧，用时 ${r.seconds.toFixed(0)} 秒${resumed}`);
      if (noAudio) { console.log('已输出（无声）：' + final); return; }
      console.log(`已输出：${final}\n  音效 ${a.placed} 个，铺底音乐：${bgm || '无'}${a.limited ? '（触发限幅，音效偏响）' : ''}`);
    });
  }

  console.error('未知命令：' + cmd);
  printHelp();
  process.exit(1);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
