#!/usr/bin/env node
// 课程动效命令行 cm
// 用法见 printHelp()；所有命令的第一个参数都是视频工程目录（含 index.html 和 beats.json）
import fs from 'node:fs';
import path from 'node:path';
import { startServer, SKILL_ROOT, ENGINE_ROOT } from './lib/server.mjs';
import { mixAudio, voiceReport, MIX, DEFAULT_BGM, VOICE_TOLERANCE } from './lib/audio.mjs';
import { loadLibrary, printList, printDetail, projectSource } from './lib/library.mjs';
import { loadCheckCodes, printRules } from './lib/codes.mjs';
import { runDoctor, printDoctor } from './lib/doctor.mjs';

// 要开浏览器的模块（依赖 puppeteer-core）用到时才引入：依赖还没装好时，doctor、rules、lib、new、sfx 仍能用
let launch, openProject, renderVideo, projectFingerprint, run, makeSheet, makeStill, defaultTimes, checkProject;
async function loadBrowserModules() {
  try {
    ({ launch, openProject } = await import('./lib/browser.mjs'));
    ({ renderVideo, projectFingerprint, run } = await import('./lib/render.mjs'));
    ({ makeSheet, makeStill, defaultTimes } = await import('./lib/sheet.mjs'));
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
  cm new <工程目录> --from <id>            从标本示范或组合示例复制出一个新工程（只复制，不改库里的东西）
                                           空白起步用 --from _blank；旧写法 --template <模板名> 仍可用
  cm preview <工程目录> [--port 5173]       本地预览，浏览器打开后可拖动时间轴
  cm sfx                                   列出音效类型、铺底音乐和 bgm-dip 让位规则
  cm info <工程目录>                        打印节拍（含配音实际时长）、场景、音效标记、有意静止和版式声明
  cm still <工程目录> --at <秒> [-o 文件]   导出单帧
  cm sheet <工程目录> [--every 秒] [--from 秒 --to 秒] [--cols 4] [-o 文件]
                                           导出帧条（默认每句台词取三个时刻；文件名自动加序号，不覆盖上一轮）
  cm check <工程目录> [--step 0.25]         机检：字号（含被动作指着的界面字）、密度、出画、停留时长、压字、骑线、倾斜、构图偏移、
                                           长时间静止、音效密度、配音文件。错误必须修；提醒要么改掉，要么剧本确实需要时
                                           用 S.allow(代码, 范围, '为哪句台词、为什么') 放行，放行的项和理由单独列出
  cm render <工程目录> [--from 秒 --to 秒] [--fps 60] [--draft] [--no-audio] [--bgm 名称|文件|none]
            [--workers 数量] [-o 成片路径] [--work-dir 目录] [--fresh] [--min-free MB]
                                           渲染视频（含音效与铺底音乐），输出到 <工程目录>/out/
                                           中断后重跑同样的命令会接着渲（工程改过则从头渲；--fresh 强制从头）
                                           -o / --work-dir 可把成片、分段放到空间更大的磁盘
                                           磁盘剩余低于 --min-free（默认 150）MB 时暂停，腾出空间后自动继续

输出文件默认放在 <工程目录>/out/ 下。`);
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

async function getInfo(url) {
  const browser = await launch();
  try { return (await openProject(browser, url)).info; } finally { await browser.close(); }
}

const fmt = (t) => t.toFixed(2).padStart(6);

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (!cmd || cmd === 'help' || cmd === '--help') return printHelp();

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
      const info = await getInfo(url);
      const vr = await voiceReport(info.beats, dir);
      const d = info.beatDefaults;
      console.log(`总时长 ${info.duration.toFixed(2)} 秒`);
      console.log(`节拍默认值（beats.json 没写时）：开头留白 lead ${d.lead} 秒、句间隔 gap ${d.gap} 秒、结尾留白 tail ${d.tail} 秒；没写 dur 时按每秒 ${d.cps} 字估算，最短 ${d.minDur} 秒`);
      console.log('\n台词：');
      info.beats.forEach((b) => {
        const v = vr.find((x) => x.id === b.id);
        const est = b.durGiven ? '' : '  （dur 按字数估算）';
        console.log(`  ${b.id} ${fmt(b.start)} → ${fmt(b.end)}  ${b.text}${est}${v ? `  [${voiceNote(v)}]` : ''}`);
      });
      console.log('\n场景：');
      info.scenes.forEach((s) => console.log(`  ${s.id.padEnd(16)} ${fmt(s.start)} → ${fmt(s.end)}`));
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

  if (cmd === 'still') {
    const t = parseFloat(args.at ?? '0');
    return withServer(dir, async (url) => {
      const file = out(`still-${t.toFixed(2)}.png`);
      await makeStill(url, t, file);
      console.log('已导出：' + file);
    });
  }

  if (cmd === 'sheet') {
    return withServer(dir, async (url) => {
      const info = await getInfo(url);
      const from = args.from != null ? parseFloat(args.from) : undefined;
      const to = args.to != null ? parseFloat(args.to) : undefined;
      let times = defaultTimes({ ...info, from, to }, args.every ? parseFloat(args.every) : null);
      if (from != null || to != null) times = times.filter((t) => t >= (from ?? 0) && t <= (to ?? info.duration));
      const name = args.every ? `sheet-${from ?? 0}-${to ?? 'end'}-every${args.every}.png` : 'sheet.png';
      const file = args.o ? withParent(path.resolve(args.o)) : numbered(path.join(dir, 'out', name));
      await makeSheet(url, times, file, { cols: +(args.cols || 4), title: `${path.basename(dir)} · ${times.length} 帧 · 总长 ${info.duration.toFixed(1)}s` });
      console.log(`已导出帧条（${times.length} 帧）：${file}`);
    });
  }

  if (cmd === 'check') {
    return withServer(dir, async (url) => {
      const { issues, allowed, samples, info } = await checkProject(url, { step: parseFloat(args.step || '0.25') });
      issues.push(...voiceIssues(info, await voiceReport(info.beats, dir)));
      const errs = issues.filter((i) => i.level === 'error');
      const warns = issues.filter((i) => i.level === 'warn');
      console.log(`机检完成：采样 ${samples} 次，错误 ${errs.length} 个，提醒 ${warns.length} 个，写了理由放行 ${allowed.length} 个`);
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
      const from = args.from != null ? parseFloat(args.from) : 0;
      const to = args.to != null ? parseFloat(args.to) : info.duration;
      const tag = from > 0 || to < info.duration ? `-${from}-${to}` : '';
      const noAudio = !!args['no-audio'];
      const final = out(noAudio ? `video${tag}.silent.mp4` : `video${tag}.mp4`);
      const quality = draft ? 24 : 16;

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
