// 回归测试：审片（cm desk <工程目录>，review.html）
//   读分镜表：分镜状态、每句的列、同一句的几个方案、提到的库条目
//   意见排成 Markdown：按时间、画面方位、对分镜的意见、选的方案、这几句可以、整体意见；不合格的拒掉
//   接口：登记、工程数据、成片过时提醒、写 审片意见.md 只追加；别的网页发来的、不是 JSON 的拒掉；没登记的给出怎么办；路径出不了工程
//   页面：时间轴按台词分段；标位置写意见交上去，文件里写对；刷新后没交的意见还在；分镜待确认时先看分镜，选方案交上去
//   工程页面打不开时说清楚；动效库页顶栏有审片入口；cm desk <工程目录> 遇上开着的审片台时登记进去
//   cm feedback 读回最近一次的意见，导出意见位置图，打印小结和点的位置上是哪个元素
//   下一轮：agent 改过工程后，页面列出上次的意见逐条复查，没改好的重新列进这次；页面开着时工程改了提示刷新
//   防做错：写了没点“记下”的交之前问一句；意见定在开始写的那一刻；有几个方案先选再说可以；分镜已确认还留着几个方案时不让选、提醒 agent
// 测试只读仓库；工程复制到系统临时目录，跑完删掉
// 用法：node tests/review.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { startDesk } from '../engine/cli/lib/desk.mjs';
import { parseDesign, libraryRefs, composeFeedback, parseFeedback, feedbackTodo, reviewMessage, designWarnings, readChanges, appendFeedback, projectId, projectData, sourceFiles, FEEDBACK_FILE } from '../engine/cli/lib/review.mjs';
import { loadLibrary } from '../engine/cli/lib/library.mjs';
import { launch } from '../engine/cli/lib/browser.mjs';
import { projectFingerprint } from '../engine/cli/lib/render.mjs';
import { SKILL_ROOT, makeCounter, specimenDemo } from './lib.mjs';

const { ok, done } = makeCounter();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-review-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const future2 = () => new Date(Date.now() + 60000);

// 一份分镜表：D3 写了两个方案；提到两个库条目
const DESIGN = (state) => `# 设计说明

分镜状态：${state}

| 台词 | 观众要得到什么 | 载体 | 画面变化 | 用了什么（路径） | 看过的样片 | 焦点和镜头 | 屏上的字 | 卡点词 | 为什么 |
|---|---|---|---|---|---|---|---|---|---|
| D1 需求没跟用户对清楚，模型就只能先猜一个。 | 第一步是猜的 | 第一块骨牌 | 第一块落下立好 | 标本 domino-chain（原样参考） | domino-chain 关键帧 | 特写第一块 | 第 1 步 | “猜”出字 | 起点 |
| D2 顺着这个猜测，它一步接一步，做了三十步。 | 做了很多步 | 一排骨牌 | 排开 | 标本 domino-chain | — | 拉远 | 30 步 | “三十步” | 数量 |
| D3 方案A 可第一步就是猜错的。 | 第一步错 | 第一块 | 变红 | 标本 domino-chain | — | 推回 | 变红 | “猜错” | 源头 |
| D3 方案B 可第一步就是猜错的。 | 第一步错 | 第一块 | 抽出盖章 | 标本 pick-from-many（参考修改） | — | 飞出 | 猜的 | “猜错” | 醒目 |
| D4 它一倒，后面全跟着倒，三十步全白做了。 | 全白做 | 一排骨牌 | 连锁倒下 | 标本 domino-chain | — | 跟拍 | 0 | “一倒” | 因果 |
`;

// 复制示范工程；video 为真时放一份成片在 out/video.mp4
function makeProject(name, { state = '已确认', video = true, scene = null } = {}) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  const demo = specimenDemo('domino-chain');
  for (const f of ['beats.json', 'index.html', 'scene.js', 'style.css']) fs.copyFileSync(path.join(demo, f), path.join(dir, f));
  if (scene != null) fs.writeFileSync(path.join(dir, 'scene.js'), scene);
  fs.writeFileSync(path.join(dir, '设计说明.md'), DESIGN(state));
  if (video) fs.copyFileSync(path.join(SKILL_ROOT, 'specimens', 'domino-chain', 'preview.mp4'), path.join(dir, 'out', 'video.mp4'));
  return dir;
}
// 直接发原始请求（fetch 会把路径里的 .. 先规整掉，测不到服务端）
const rawGet = (url, p, headers = {}) => new Promise((resolve) => {
  const u = new URL(url);
  http.get({ host: u.hostname, port: u.port, path: p, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
});
// 把请求体切成两块发：第一块在一个汉字中间断开
const rawPostSplit = (url, p, text, origin) => new Promise((resolve) => {
  const u = new URL(url);
  const buf = Buffer.from(text, 'utf8');
  const cut = buf.indexOf(Buffer.from('骨', 'utf8')) + 1;
  const req = http.request({ host: u.hostname, port: u.port, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': buf.length, Origin: origin } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.write(buf.subarray(0, cut));
  setTimeout(() => req.end(buf.subarray(cut)), 50);
});
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

try {
  // 1. 读分镜表
  const lib = loadLibrary();
  const d = parseDesign(DESIGN('待确认（第 1 版）'));
  ok('分镜状态读出来', d.state === '待确认（第 1 版）', d.state);
  ok('每行一句：五行，台词编号对', d.rows.map((r) => r.beat).join(',') === 'D1,D2,D3,D3,D4', d.rows.map((r) => r.beat).join(','));
  ok('同一句的两个方案标出 A、B', d.rows.filter((r) => r.beat === 'D3').map((r) => r.option).join('') === 'AB');
  ok('按表头取列', d.rows[1].cols['画面变化'] === '排开' && d.rows[0].cols['焦点和镜头'] === '特写第一块');
  const refs = libraryRefs(Object.values(d.rows[3].cols).join(' '), lib);
  ok('提到的库条目按 id 找出来（pick-from-many）', refs.includes('pick-from-many') && !refs.includes('domino-chain'), refs.join('、'));
  ok('没有分镜表时 rows 为空、状态为空', parseDesign('# 设计说明\n\n随便写写').rows.length === 0 && parseDesign('').state === null);

  // 2. 意见排成 Markdown
  const now = new Date(2026, 11, 21, 9, 5);
  const md = composeFeedback({
    source: { mode: 'video', view: 'stage', videoMtime: new Date(2026, 11, 20, 18, 30).getTime() },
    items: [
      { t: 12.5, beat: 'D4', text: '倒得太快\n看不清' },
      { t: 2.25, beat: 'D1', text: '字压到骨牌了', x: 1700, y: 100 },
      { on: 'board', beat: 'D2', text: '三十块太多' },
    ],
    ok: ['D3', 'bad id'],
    picks: { D3: 'B', 'x y': 'Z' },
    overall: '整体不错\n\n节奏再慢一点',
    beats: { D1: '需求没跟用户对清楚，模型就只能先猜一个。', D2: '顺着这个猜测……', D3: '可第一步就是猜错的。', D4: '它一倒……' },
  }, now);
  ok('标题带交的时间', md.startsWith('## 审片意见 · 2026-12-21 09:05'));
  ok('看的是：成片和渲染时间；有对分镜的意见时也写上分镜表', /看的是：成片 out\/video\.mp4（2026-12-20 18:30 渲染）；分镜表（设计说明\.md）/.test(md), md.split('\n')[2]);
  ok('画面上的意见按时间排，带台词原文和大白话方位', /1\. 2\.25 秒 · D1「需求没跟用户对清楚，模型就只能先猜一个。」 · 画面右上（x 1700，y 100）\n {3}字压到骨牌了/.test(md));
  ok('多行意见缩进成同一条', /2\. 12\.50 秒 · D4「它一倒……」\n {3}倒得太快\n {3}看不清/.test(md));
  ok('对分镜的意见单列一节，按句', /### 对分镜的意见（按句）\n\n- D2「顺着这个猜测……」\n {2}三十块太多/.test(md));
  ok('选的方案、这几句可以（不认的编号丢掉）', /### 选的方案\n\n- D3「可第一步就是猜错的。」：方案 B\n/.test(md) && /### 这几句可以\n\n- D3\n/.test(md) && !/bad id|x y/.test(md));
  ok('整体意见保留分段', /### 整体意见\n\n整体不错\n\n节奏再慢一点/.test(md));
  ok('有位置时说明坐标是 1920×1080', /坐标是 1920×1080 画面里的位置/.test(md));
  const live = composeFeedback({ source: { mode: 'live', view: 'stage' }, items: [{ t: 1, beat: 'D1', text: 'a' }] }, now);
  ok('实时画面：写明没有声音；没有位置时不写坐标说明', /看的是：实时画面（工程当时的样子，没有声音）\n/.test(live) && !/坐标/.test(live));
  const bad = (body, re) => { try { composeFeedback(body, now); return false; } catch (e) { return re.test(e.message); } };
  ok('什么都没写：拒掉', bad({ items: [] }, /没有意见可交/));
  ok('时间不对、意见是空的、对分镜的没说哪句：拒掉', bad({ items: [{ t: -1, text: 'a' }] }, /时间不对/) && bad({ items: [{ t: 1, text: '  ' }] }, /是空的/) && bad({ items: [{ on: 'board', text: 'a' }] }, /哪句/));
  ok('一次超过 200 条：拒掉', bad({ items: Array.from({ length: 201 }, () => ({ t: 1, text: 'a' })) }, /200/));
  const back = parseFeedback('# 审片意见\n\n' + md + '\n' + live);
  ok('读回：按次切开，画面上的意见读出时间、台词、位置、多行正文', back.length === 2 && back[0].frame.length === 2
    && JSON.stringify(back[0].frame[0]) === JSON.stringify({ n: 1, t: 2.25, beat: 'D1', x: 1700, y: 100, text: '字压到骨牌了' })
    && back[0].frame[1].text === '倒得太快\n看不清' && back[0].frame[1].x === null && back[1].frame.length === 1, JSON.stringify(back.map((b) => b.frame)));
  ok('读回：对分镜的意见、选的方案、这几句可以、整体意见（不带坐标说明）', JSON.stringify(back[0].board) === JSON.stringify([{ beat: 'D2', text: '三十块太多' }])
    && back[0].picks.D3 === 'B' && back[0].ok.join() === 'D3' && back[0].overall === '整体不错\n\n节奏再慢一点', JSON.stringify(back[0]));

  // 下一轮：对上次的意见逐条说改好没有；没改好的带着原来的时间、位置重新列进这次
  const prev = back[0];
  const md2 = composeFeedback({ source: { mode: 'live', view: 'stage' }, items: [], recheck: { of: prev.title, marks: { f1: 'no', f2: 'ok', b0: 'ok', zz: 'ok', f9: 'bad' } }, beats: { D1: '需求没跟用户对清楚，模型就只能先猜一个。' } }, now, prev);
  ok('复查：每条上次的意见写明是哪条、在哪、原话开头和结果；没点的写“没表态”', /### 上次的意见改好没有（2026-12-21 09:05 交的那次）/.test(md2)
    && /- 上次第 1 条 · 2\.25 秒 · D1 · 画面右上（x 1700，y 100）「字压到骨牌了」：没改好/.test(md2) && /- 上次第 2 条 · 12\.50 秒 · D4「倒得太快 看不清」：改好了/.test(md2)
    && /- 上次对 D2 分镜的意见「三十块太多」：改好了/.test(md2), md2);
  ok('复查：没改好的重新列进“要改的地方”，时间位置照旧', /1\. 2\.25 秒 · D1「[^」]+」 · 画面右上（x 1700，y 100）\n {3}（上次的意见，没改好）字压到骨牌了/.test(md2), md2);
  ok('复查：只点了复查也能交；上次那段对不上（文件被改过）就不写复查', !!md2 && (() => { try { composeFeedback({ items: [], recheck: { of: '别的标题', marks: { f1: 'ok' } } }, now, prev); return false; } catch (e) { return /没有意见可交/.test(e.message); } })());
  // 台词原文带「」：引的台词里换成“”，读回不串条
  const qmd = composeFeedback({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '甲', x: 10, y: 10 }, { t: 2, beat: 'D3', text: '乙', x: 1900, y: 20 }, { t: 3, beat: 'D4', text: '丙' }], beats: { D3: '可第一步就是「猜错」的。' } }, now);
  const qb = parseFeedback(qmd)[0];
  ok('台词里带「」：读回三条都在、各是各的', qb.frame.length === 3 && qb.frame[1].x === 1900 && qb.frame[0].text === '甲' && /“猜错”/.test(qmd), JSON.stringify(qb.frame));
  ok('意见太长：拒掉并说明，不悄悄截断', bad({ items: [{ t: 1, text: 'x'.repeat(2001) }] }, /太长.*删短/) && bad({ overall: 'x'.repeat(4001) }, /整体意见太长/));
  const mixed = composeFeedback({ source: { mode: 'live', videoMtime: now.getTime() }, items: [{ t: 1, beat: 'D1', text: '旧版', src: 'video' }, { t: 2, beat: 'D1', text: '新版', src: 'live' }] }, now);
  const mb = parseFeedback(mixed)[0];
  ok('成片、实时画面都标过：看的是两样都写，每条写明在哪个上面标的', /看的是：成片 out\/video\.mp4（[^）]+）；实时画面/.test(mixed) && /1\. 1\.00 秒 · D1 · 在成片上标的/.test(mixed) && mb.frame[0].src === 'video' && mb.frame[1].src === 'live', mixed);
  const handDir = path.join(tmp, 'hand');
  fs.mkdirSync(handDir);
  fs.writeFileSync(path.join(handDir, FEEDBACK_FILE), '# 审片意见\n\n' + live + '\n手改过，末尾没换行');
  appendFeedback(handDir, mixed);
  ok('文件被手改过、末尾没换行：新的一段照样另起，读回两段', parseFeedback(fs.readFileSync(path.join(handDir, FEEDBACK_FILE), 'utf8')).length === 2);
  const back2 = parseFeedback(md2)[0];
  ok('读回复查：结果、时间、位置', back2.recheck.length === 3 && back2.recheck[0].status === '没改好' && back2.recheck[0].x === 1700 && back2.recheck[2].beat === 'D2' && back2.frame.length === 1, JSON.stringify(back2.recheck));
  const todo = feedbackTodo(back[0], ['D1', 'D2', 'D3', 'D4', 'D5']);
  ok('小结：画面上几处、分镜改哪句、选的方案怎么改表、别动的句子、没表态的句子', /画面上要改 2 处：第 1、2 条/.test(todo) && /分镜要改：D2/.test(todo) && /D3 选了方案 B：分镜表里 D3 只留方案 B 那一行/.test(todo) && /用户说可以的：D3/.test(todo) && /没表态的句子：D5（/.test(todo), todo);
  ok('小结：没标位置的意见给出看那一秒前后的命令', /第 3 条没标位置.*bin\/cm sheet <工程目录> --from 2\.0 --to 4\.0 --every 0\.25/.test(feedbackTodo(qb)) && !/第 1 条没标位置/.test(feedbackTodo(qb)), feedbackTodo(qb));
  const mixOk = parseFeedback(composeFeedback({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '骨牌再大一点' }], ok: ['D1', 'D3'] }, now))[0];
  const mixTodo = feedbackTodo(mixOk, ['D1', 'D2', 'D3', 'D4'], [{ ok: ['D2'] }]);
  ok('小结：同一句既说可以又提了意见，只改意见那处；以前说过可以的不算没表态', /D1 说可以，也提了意见：只改意见说的那处/.test(mixTodo) && /用户说可以的：D3（/.test(mixTodo) && /以前说过可以、这次没再提的：D2/.test(mixTodo) && /没表态的句子：D4（/.test(mixTodo), mixTodo);
  // 没改好的重新列入：用页面去看的那一刻（agent 改了台词时长）和看的画面；连着几轮没改好，开头不叠
  const prev3 = parseFeedback(composeFeedback({ source: { mode: 'video' }, items: [{ t: 11, beat: 'D3', text: '（上次的意见，没改好）这里太快', x: 900, y: 500 }] }, new Date(2026, 11, 21, 9, 0)))[0];
  const md3 = composeFeedback({ source: { mode: 'live' }, items: [], recheck: { of: prev3.title, marks: { f1: 'no' }, at: { f1: { t: 14.39, src: 'video' } } } }, now, prev3);
  ok('没改好重新列入：时间用页面去看的那一刻，开头的“没改好”不叠', /1\. 14\.39 秒 · D3 · 画面[^\n]*\n {3}（上次的意见，没改好）这里太快\n/.test(md3) && !/没改好）（上次/.test(md3) && /「这里太快」：没改好/.test(md3), md3);
  ok('没改好重新列入：页面交来的时间不合理就用原来的', /1\. 11\.00 秒/.test(composeFeedback({ items: [], recheck: { of: prev3.title, marks: { f1: 'no' }, at: { f1: { t: 'abc' } } } }, now, prev3)));
  // 整体意见里有 # 开头的行：不会被读成新的一节、新的一段
  const hashMd = composeFeedback({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '字被压住', x: 10, y: 10 }], overall: '节奏偏慢\n## 审片意见 · 旧笔记\n### 补充\n配色再暖' }, now);
  const hashBack = parseFeedback(hashMd);
  ok('整体意见里有 #、## 审片意见 开头的行：读回还是一段，整体意见原样', hashBack.length === 1 && hashBack[0].frame.length === 1 && hashBack[0].overall === '节奏偏慢\n## 审片意见 · 旧笔记\n### 补充\n配色再暖', JSON.stringify(hashBack.map((x) => x.overall)));
  ok('小结：整体意见说像 PPT 的，提醒换演法；说别的不提醒', /只加镜头推拉.*不算改了/.test(feedbackTodo({ ...qb, overall: '有点像 PPT' })) && !/只加镜头推拉/.test(feedbackTodo({ ...qb, overall: '配色再暖一点' })));
  ok('小结：复查里没改好的提醒换个改法', /上次的意见没改好.*换个改法/.test(feedbackTodo(back2, ['D1', 'D2', 'D4'])));

  // 2b. 改过没有：成片渲染完不算 agent 按意见改过；遍历工程不会被符号链接带着转圈
  const race = makeProject('race');
  fs.writeFileSync(path.join(race, FEEDBACK_FILE), composeFeedback({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '渲染中途交的', x: 10, y: 10 }] }, now));
  const past = new Date(Date.now() - 60000);
  for (const f of ['beats.json', 'index.html', 'scene.js', 'style.css', '设计说明.md', FEEDBACK_FILE]) fs.utimesSync(path.join(race, f), past, past);
  const pastFb = new Date(Date.now() - 30000);
  fs.utimesSync(path.join(race, FEEDBACK_FILE), pastFb, pastFb);
  fs.utimesSync(path.join(race, 'out', 'video.mp4'), new Date(), new Date());
  ok('意见交了之后只是渲染写完：不当成 agent 改过，不让用户复查', projectData('x', race, []).feedback.worked === false && !/上次的意见改好没有/.test(reviewMessage(race, 'u')));
  fs.utimesSync(path.join(race, 'scene.js'), new Date(), new Date());
  ok('之后改了 scene.js：算改过，让用户复查', projectData('x', race, []).feedback.worked === true && /上次的意见改好没有/.test(reviewMessage(race, 'u')));
  fs.writeFileSync(path.join(race, FEEDBACK_FILE), composeFeedback({ source: { mode: 'live', view: 'board' }, items: [], ok: ['D1'], picks: { D3: 'A' } }, now));
  fs.utimesSync(path.join(race, FEEDBACK_FILE), pastFb, pastFb);
  ok('上次只选了方案、点了可以：页面不列复查，发给用户的话也不提', !/上次的意见改好没有/.test(reviewMessage(race, 'u')));
  fs.mkdirSync(path.join(race, 'assets'));
  fs.writeFileSync(path.join(race, 'assets', 'a.txt'), 'x');
  fs.symlinkSync('..', path.join(race, 'assets', 'up'));
  fs.symlinkSync('.', path.join(race, 'assets', 'self'));
  const t0 = Date.now();
  const walked = sourceFiles(race);
  ok('工程里有指回上层的符号链接：遍历很快结束，不重复走', Date.now() - t0 < 2000 && walked.filter((f) => f.file.endsWith('a.txt')).length === 1, `${Date.now() - t0}ms ${walked.length} 个`);

  // 3. 接口
  const proj = makeProject('proj', { state: '待确认（第 2 版）' });
  const sibling = path.join(tmp, 'proj2');
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(sibling, 'secret.txt'), 'x');
  const srv = await startDesk({ port: 0, project: proj });
  const browser = await launch();
  try {
    const id = srv.project.id;
    ok('登记号按路径算，重启后不变', id === projectId(proj) && /^[0-9a-f]{10}$/.test(id));
    let pd = await (await fetch(`${srv.url}/api/project?p=${id}`)).json();
    ok('工程数据：分镜表、成片、提到的库条目带样片', pd.design.rows.length === 5 && pd.video && pd.video.newer.length === 0 && pd.library.some((l) => l.id === 'pick-from-many' && l.video), JSON.stringify(pd.video));
    const future = new Date(Date.now() + 60000);
    fs.utimesSync(path.join(proj, 'scene.js'), future, future);
    pd = await (await fetch(`${srv.url}/api/project?p=${id}`)).json();
    ok('成片之后改过 scene.js：列为“比成片新”', pd.video.newer.map((f) => f.file).join() === 'scene.js', JSON.stringify(pd.video.newer));
    const st = await (await fetch(`${srv.url}/api/stamp?p=${id}`)).json();
    ok('工程更新时间：改过的源文件算进去（页面靠它提示刷新）', Math.abs(st.changed - future.getTime()) < 1000, JSON.stringify(st));
    const past = new Date(Date.now() - 3600000);
    fs.utimesSync(path.join(proj, 'scene.js'), past, past);
    const miss = await fetch(`${srv.url}/api/project?p=0000000000`);
    ok('没登记的登记号：404，告诉用户请 agent 重新跑 cm desk', miss.status === 404 && /cm desk <工程目录>/.test((await miss.json()).error));
    const v = await fetch(`${srv.url}/p/${id}/out/video.mp4`, { headers: { Range: 'bytes=0-99' } });
    await v.arrayBuffer();
    ok('成片能按段读（拖进度条要用）', v.status === 206);
    const trav = await Promise.all([`/p/${id}/..%2fproj2%2fsecret.txt`, `/p/${id}/..%2f..%2f..%2fetc%2fpasswd`, `/p/${id}/%E0%A4%A`].map((p) => rawGet(srv.url, p)));
    ok('路径出不了工程目录（隔壁同名前缀的目录也读不到）', trav.every((c) => c === 404), trav.join(','));
    const hosts = await Promise.all([['attacker.example:' + new URL(srv.url).port], ['127.0.0.1:1'], ['localhost:' + new URL(srv.url).port]].map(([h]) => rawGet(srv.url, '/api/projects', { Host: h })));
    ok('Host 头不是本机地址加这个端口：403（挡住换域名指向本机的网页读工程）；localhost 照常', hosts[0] === 403 && hosts[1] === 403 && hosts[2] === 200, hosts.join(','));
    const split = await rawPostSplit(srv.url, `/api/feedback?p=${id}`, JSON.stringify({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '分块测试：骨牌倒得太快' }] }), srv.url);
    ok('请求体在一个汉字中间断开：照样解对，不出乱码', split === 200 && /分块测试：骨牌倒得太快/.test(fs.readFileSync(path.join(proj, FEEDBACK_FILE), 'utf8')));
    const fp1 = projectFingerprint(proj, { fps: 60 });
    ok('审片意见.md 不算进渲染指纹（渲染中途交了意见也能接着渲）', fp1 === projectFingerprint(proj, { fps: 60 }) && (() => { fs.rmSync(path.join(proj, FEEDBACK_FILE)); return projectFingerprint(proj, { fps: 60 }) === fp1; })());
    // 素材、配音改了也算成片过时
    fs.mkdirSync(path.join(proj, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'assets', 'ui.png'), 'x');
    fs.utimesSync(path.join(proj, 'assets', 'ui.png'), future, future);
    pd = await (await fetch(`${srv.url}/api/project?p=${id}`)).json();
    ok('成片之后改过素材：也列为“比成片新”', pd.video.newer.some((f) => f.file === 'assets/ui.png'), JSON.stringify(pd.video.newer));
    fs.rmSync(path.join(proj, 'assets'), { recursive: true });

    const body = { source: { mode: 'video', view: 'stage' }, items: [{ t: 1, beat: 'D1', text: '接口测试' }] };
    const r403 = await post(`${srv.url}/api/feedback?p=${id}`, body, { Origin: 'https://evil.example' });
    const r403b = await post(`${srv.url}/api/feedback?p=${id}`, body, { Origin: 'http://127.0.0.1:1' });
    const rPlain = await fetch(`${srv.url}/api/feedback?p=${id}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });
    ok('别的网页发来的、端口不对的、不是 JSON 的：403，不写文件', r403.status === 403 && r403b.status === 403 && rPlain.status === 403 && !fs.existsSync(path.join(proj, FEEDBACK_FILE)));
    const rBad = await post(`${srv.url}/api/feedback?p=${id}`, '{坏的');
    ok('JSON 坏了：400', rBad.status === 400);
    const r1 = await post(`${srv.url}/api/feedback?p=${id}`, body, { Origin: srv.url });
    const r2 = await post(`${srv.url}/api/feedback?p=${id}`, body);
    const fb = fs.readFileSync(path.join(proj, FEEDBACK_FILE), 'utf8');
    ok('交两次：追加两段，文件头只有一个', r1.ok && r2.ok && (fb.match(/^## 审片意见 · /gm) || []).length === 2 && (fb.match(/^# 审片意见$/gm) || []).length === 1);
    ok('返回写到哪个文件', (await r1.json()).path === path.join(proj, FEEDBACK_FILE));
    fs.rmSync(path.join(proj, FEEDBACK_FILE));
    const rReg = await post(`${srv.url}/api/projects`, { dir: sibling });
    ok('登记不是视频工程的目录：400，说清要有 index.html 和 beats.json', rReg.status === 400 && /index\.html 和 beats\.json/.test((await rReg.json()).error));

    // 4. 页面：画面视图
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 960 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    const url = `${srv.url}/review.html?p=${id}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    const beatsJson = JSON.parse(fs.readFileSync(path.join(proj, 'beats.json'), 'utf8'));
    const nBeats = (Array.isArray(beatsJson) ? beatsJson : beatsJson.beats).length;
    const segs = await page.$$eval('.rv-seg b', (b) => b.map((x) => x.textContent));
    ok('时间轴按台词分段', segs.length === nBeats && segs[0] === 'D1', segs.join(','));
    ok('成片是最新的：先看成片，没有过时提醒', await page.evaluate(() => document.getElementById('frame').dataset.mode === 'video' && document.getElementById('banner').hidden));
    await page.evaluate(() => document.querySelectorAll('.rv-seg')[2].click());
    await sleep(400);
    ok('点第三段：跳到 D3，右栏显示这句和两个方案', await page.evaluate(() => /D3/.test(document.getElementById('beat').textContent) && document.querySelectorAll('#plan [data-pick]').length === 2));
    ok('右栏配上分镜提到的库样片', await page.$$eval('#plan .rv-ref', (a) => a.map((x) => x.getAttribute('href')).join()) === '/#lib/domino-chain,/#lib/pick-from-many');
    const fr = await page.$eval('#frame', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await page.mouse.click(fr.x + fr.w * 0.9, fr.y + fr.h * 0.1);
    await page.type('#note', '这里太空了');
    await page.keyboard.down('Meta');
    await page.keyboard.press('Enter');
    await page.keyboard.up('Meta');
    await sleep(200);
    ok('标位置写意见：列表里一条，带画面方位', await page.evaluate(() => document.querySelectorAll('#items .rv-item').length === 1 && /画面右上/.test(document.querySelector('#items .meta').textContent)));
    await page.click('#plan [data-pick="B"]');
    // 点过“这句可以”再按空格：只播放，不把“这句可以”又取消
    await page.click('#beat [data-ok]');
    await page.keyboard.press('Space');
    await sleep(300);
    await page.keyboard.press('Space');
    ok('点过按钮再按空格：只管播放，不重按那个按钮', await page.evaluate(() => document.querySelector('#beat [data-ok]').classList.contains('on')));
    await page.click('#beat [data-ok]');
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    ok('刷新后没交的意见和选的方案还在；交的数算上选的方案', await page.evaluate(() => document.querySelectorAll('#items .rv-item').length === 1 && document.getElementById('count').textContent === '2' && /选了：D3 方案 B/.test(document.getElementById('items').textContent)));
    await page.click('#submit');
    await page.waitForSelector('#doneok', { timeout: 10000 });
    const written = fs.readFileSync(path.join(proj, FEEDBACK_FILE), 'utf8');
    ok('交上去：文件里有这条，时间在 D3、画面右上、选了方案 B', /\d+\.\d\d 秒 · D3「[^」]+」 · 画面右上（x 17\d\d，y 10\d）\n {3}这里太空了/.test(written) && /D3「[^」]+」：方案 B/.test(written), written);
    ok('交完：提示回去跟 agent 说，草稿清空', await page.evaluate(() => /审片意见\.md/.test(document.querySelector('.rv-done').textContent) && document.querySelectorAll('#items .rv-item').length === 0 && !localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('cm-review:')) || 'x')?.includes('这里太空了')));
    await page.click('#doneok');
    ok('以前交过的意见能展开看', await page.evaluate(() => !document.getElementById('history').hidden && /这里太空了/.test(document.getElementById('histtext').textContent)));

    // 成片过时：改了 scene.js 后打开，先看实时画面，提醒哪个文件改过
    fs.utimesSync(path.join(proj, 'scene.js'), future, future);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    ok('成片过时：先看实时画面，用大白话说 agent 又改过画面（文件名放在悬停说明里），可切回改之前的成片', await page.evaluate(() => document.getElementById('frame').dataset.mode === 'live' && /agent 又改过画面/.test(document.getElementById('banner').textContent) && /scene\.js/.test(document.querySelector('#banner [title]').title) && !!document.getElementById('swap')));
    ok('实时画面：声音按钮灰掉', await page.evaluate(() => document.querySelector('[data-a="mute"]').disabled));

    // 下一轮：交过意见之后 agent 改了工程，右栏顶上列出上次的意见
    ok('agent 改过之后：列出上次的意见逐条复查', await page.evaluate(() => !document.getElementById('recheck').hidden && document.querySelectorAll('#recheck .rv-rc').length === 1 && /这里太空了/.test(document.getElementById('recheck').textContent)));
    await page.click('#recheck [data-rcgo]');
    await sleep(500);
    const oldT = +(/(\d+\.\d\d) 秒 · D3/.exec(written) || [])[1];
    ok('点上次的一条：跳到那一刻，画面上有上次的位置（黄圈）', await page.evaluate((x) => Math.abs(parseFloat(document.getElementById('tm').textContent) - x) < 0.05 && !!document.querySelector('.rv-pin.old'), oldT));
    await page.type('#note', '还没记下的半句');
    // 页面开着时工程又改了：提示刷新；刷新后回到这一刻，没记下的话还在
    const later = new Date(Date.now() + 120000);
    fs.utimesSync(path.join(proj, 'style.css'), later, later);
    await page.waitForFunction(() => !document.getElementById('update').hidden, { timeout: 10000 }).catch(() => {});
    ok('页面开着时工程改了：提示刷新', await page.evaluate(() => !document.getElementById('update').hidden));
    await page.click('#reload');
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0 && document.getElementById('recheck').querySelector('.rv-rc'), { timeout: 30000 });
    await sleep(300);
    ok('刷新后：回到刚才那一刻，没记下的话还在', await page.evaluate((x) => document.getElementById('note').value === '还没记下的半句' && Math.abs(parseFloat(document.getElementById('tm').textContent) - x) < 0.05, oldT));
    await page.evaluate(() => { const n = document.getElementById('note'); n.value = ''; n.dispatchEvent(new Event('input')); });
    await page.click('#recheck [data-mark="no"]');
    ok('点“没改好”：可以交了', await page.evaluate(() => !document.getElementById('submit').disabled && /1\/1/.test(document.querySelector('#recheck h4').textContent)));
    await page.click('#submit');
    await page.waitForSelector('#doneok', { timeout: 10000 });
    await page.click('#doneok');
    const w2 = fs.readFileSync(path.join(proj, FEEDBACK_FILE), 'utf8').split(/^(?=## 审片意见)/m).at(-1);
    ok('交上去：复查一节写“没改好”，这条带原来的位置重新列进要改的地方', /### 上次的意见改好没有/.test(w2) && /「这里太空了」：没改好/.test(w2) && /画面右上（x 17\d\d，y 10\d）\n {3}（上次的意见，没改好）这里太空了/.test(w2), w2);

    // 5. 分镜视图：没有成片、分镜待确认
    const board = makeProject('board', { state: '待确认', video: false });
    const reg = await (await post(`${srv.url}/api/projects`, { dir: board })).json();
    ok('登记接口返回审片地址', reg.review === `/review.html?p=${projectId(board)}`, reg.review);
    await page.goto(srv.url + reg.review, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.rv-card', { timeout: 30000 });
    ok('分镜待确认、没有成片：先看分镜，每句一张卡片，成片按钮灰掉', await page.evaluate((n) => !document.getElementById('board').hidden && document.querySelectorAll('.rv-card').length === n && document.querySelector('[data-mode="video"]').disabled, nBeats));
    await page.click('.rv-card[data-card="D3"] [data-ok]');
    ok('有几个方案还没选：点“这句可以”不算，提示先选', await page.evaluate(() => !document.querySelector('.rv-card[data-card="D3"] [data-ok]').classList.contains('on') && /先点“选这个”/.test(document.getElementById('toast').textContent)));
    await page.click('.rv-card[data-card="D3"] [data-pick="A"]');
    await page.type('.rv-card[data-card="D2"] textarea', '三十块太多');
    await page.click('.rv-card[data-card="D2"] [data-add]');
    await page.type('.rv-card[data-card="D4"] textarea', 'D4 写了没记下');
    await page.click('.rv-card[data-card="D1"] [data-ok]');
    ok('点别的按钮重画卡片：写了一半的意见还在', await page.evaluate(() => document.querySelector('.rv-card[data-card="D4"] textarea').value === 'D4 写了没记下'));
    await page.click('#submit');
    await page.waitForSelector('#dall', { timeout: 5000 });
    ok('交的时候还有没记下的：先问一句，列出来', await page.evaluate(() => /还有 1 条写了没点“记下”/.test(document.getElementById('overlay').textContent) && /D4 写了没记下/.test(document.getElementById('overlay').textContent)));
    await page.click('#dall');
    await page.waitForSelector('#doneok', { timeout: 10000 });
    const bw = fs.readFileSync(path.join(board, FEEDBACK_FILE), 'utf8');
    ok('分镜视图交上去：看的是分镜表，对分镜的意见、选的方案、这句可以都在', /看的是：分镜表（设计说明\.md）\n/.test(bw) && /- D2「[^」]+」\n {2}三十块太多/.test(bw) && /D3「[^」]+」：方案 A/.test(bw) && /### 这几句可以\n\n- D1/.test(bw), bw);
    ok('选“一起交上去”：没记下的那条也交了', /- D4「[^」]+」\n {2}D4 写了没记下/.test(bw), bw);
    await page.click('#doneok');
    await sleep(300);
    ok('交完、agent 还没改：卡片上标出交过的选择，不像是丢了', await page.evaluate(() => /已交给 agent：选了方案 A/.test(document.querySelector('.rv-card[data-card="D3"] .rv-sent')?.textContent || '') && /这句可以/.test(document.querySelector('.rv-card[data-card="D1"] .rv-sent')?.textContent || '')));

    // 5a. 分镜没确认时，起审片页前查有没有想完：段落表、每句的画面变化
    const pb = (x) => readChanges(x).problem;
    ok('什么变了：写清哪样东西从什么样变成什么样的，不提醒', ['退款率：3% → 划掉，改成 8%', '门: 关着 -> 开了一条缝；钥匙：在手里 → 插在锁里'].every((x) => pb(x) === null) && readChanges('门：关着 → 开了').changes[0].what === '门');
    ok('什么变了：没写哪样东西、没写原来的样子、写成一串步骤的，算没写成', ['整块变红', '门立起 → 钥匙滑过来 → 复制四把', '门：→ 开了', '门：开了', '', undefined].every((x) => pb(x) === 'shape'));
    ok('什么变了：前后一样、只写亮起出现、超过两处', pb('门：关着 → 关着') === 'same' && ['卡片：没有 → 出现', '平均格：20,000 → 轻轻放大一下', '密码框：灰的 → 亮起'].every((x) => pb(x) === 'shows') && pb('甲：1 → 2；乙：1 → 2；丙：1 → 2') === 'many');
    ok('什么变了：去了又回来的认；只是原样加了颜色的不认；有一处实在的变化，另一处可以只是变色', pb('平均：20,000 → 8,000 → 20,000') === null && pb('平均格：20,000 → 20,000 轻刷绿') === 'shows' && ['空位：三个 → 被圈出，标题变红', '完成标准：三个虚线空位 → 三个空位亮橙', '镜头：全页 → 待办框特写', '待办格：虚线空框 → 橙色点亮', '吃饭行右侧：无 → 绿色标签“合理”', '存钱格：2,000 → 2,000（带勾）', '报告：没章 → 盖上绿章'].every((x) => pb(x) === 'shows') && ['门：灰的 → 打开，变绿', '报销单：待提交 → 退回来，盖上红章', '标签：在卡里 → 掉在台面上'].every((x) => pb(x) === null) && pb('中位数格：空着 → 8,000；九行：普通 → 刷绿') === null);
    const think = makeProject('think');
    const thinkFile = path.join(think, '设计说明.md');
    const SILENT = '- D1 看到：一只手把一块骨牌立在桌上；会以为：要开始摆了\n- D2 看到：手接着往后放，排到第三十块；会以为：越排越长';
    const setThink = (acts, rows, { state = '待确认', silent = SILENT, cols = '| 台词 | 谁做了什么 | 什么变了 |' } = {}) => fs.writeFileSync(thinkFile, `# 设计说明\n\n分镜状态：${state}\n\n${acts ? `| 段落 | 台词 | 主角物件 | 开头的状态 | 结尾的状态 | 最关键的一下 | 怎么接到下一段 |\n|---|---|---|---|---|---|---|\n${acts}\n\n` : ''}${cols}\n${cols.replace(/[^|]+/g, '---')}\n${rows}\n\n## 关掉声音看一遍\n\n${silent}\n\n## 声音\n`);
    const warn = () => designWarnings(think);
    const act1 = '| 1 | D1–D2 | 一排骨牌 | 只有一块 | 三十块 | D2：排到三十块 | 镜头移到旁边 |';
    const good = '| D1 一 | 你：放下第一块 | 一排骨牌：桌上空着 → 立着一块 |\n| D2 二 | 你：接着往后放 | 一排骨牌：立着一块 → 排到三十块 |';
    setThink(act1, good);
    ok('每段的戏、每句的变化都想清了：不提醒', warn().length === 0, warn().join('\n'));
    const parsed = parseDesign(fs.readFileSync(thinkFile, 'utf8'));
    ok('段落表、关掉声音看一遍各读各的，不混进每句的分镜', parsed.rows.length === 2 && parsed.acts.length === 1 && parsed.silent === SILENT);
    fs.appendFileSync(thinkFile, '\n## 台词修改建议\n\n| 台词 | 问题 | 建议 |\n|---|---|---|\n| D1 一 | 太短 | 加长 |\n');
    ok('台词修改建议、声音里第一格也叫“台词”的表不当成分镜', warn().length === 0 && parseDesign(fs.readFileSync(thinkFile, 'utf8')).rows.length === 2, warn().join('\n'));
    setThink('', good);
    ok('没有段落表：提醒先想每一段', warn().length === 1 && /没有段落表/.test(warn()[0]), warn().join('\n'));
    setThink('| 1 | D1 | 骨牌 | 立着 | 立着 | D1 | — |\n| 2 | D3 | — | 空 |  | — | — |', good);
    ok('段落没变化、没填、漏了句子：逐条指出来', (() => { const w = warn().join('\n'); return /段落“1”开头和结尾是同一个状态/.test(w) && /段落“2”没写主角物件、结尾的状态、最关键的一下/.test(w) && /D2 不在段落表的任何一段里/.test(w); })(), warn().join('\n'));
    setThink('| 1 | D01 到 D02 | 骨牌 | 一块 | 三十块 | D2 | — |', good.replace('立着一块 → 排到三十块', '倒了一地 → 排到三十块'));
    ok('同一件东西前后接不上：说清在哪句停在什么样', warn().length === 1 && /D2：“一排骨牌”在 D1 停在“立着一块”，这里却从“倒了一地”开始/.test(warn()[0]), warn().join('\n'));
    setThink(act1, '| D1 一 | 镜头推近 | 骨牌：灰的 → 亮起 |\n| D2 二 |  | 第一块落下 |');
    ok('没写做事的人、只写亮起、没写成变化：分别指出是哪几句', (() => { const w = warn().join('\n'); return /D1、D2 的“谁做了什么”没写成“谁：做了什么”/.test(w) && /D1 的“什么变了”只写了出现、亮起/.test(w) && /D2 的“什么变了”没写成/.test(w); })(), warn().join('\n'));
    setThink(act1, good.replace('你：放下第一块', '你：拿起骨牌，走到桌边，放下，扶正，后退，拍手，坐下，再起来，又放一块，点头，挥手，离开'));
    ok('一句塞的动作按台词时长演不完：指出几秒、几个动作', warn().length === 1 && /^D1 约 [\d.]+ 秒，写了 12 个动作（按标点断开数），最多演 \d 个/.test(warn()[0]), warn().join('\n'));
    setThink(act1, good.replace('你：接着往后放', '一排骨牌：往后排开').replace('你：放下第一块', '你：光标停在桌上，不动'));
    ok('东西自己在动、停着不动：指出是哪句', (() => { const w = warn().join('\n'); return warn().length === 2 && /D2 是东西自己在动/.test(w) && /D1 写了停着不动/.test(w); })(), warn().join('\n'));
    setThink(act1, good.replace('立着一块 → 排到三十块', '一块 → 排到三十块'));
    ok('同一个样子说法略有出入：不算接不上', warn().length === 0, warn().join('\n'));
    setThink(act1, good.replace('桌上空着 → 立着一块', '空 → 128 块').replace('立着一块 → 排到', '28 块 → 排到'));
    ok('数字只对上一截：算接不上', warn().length === 1 && /接不上/.test(warn()[0]), warn().join('\n'));
    setThink(act1, good, { silent: '' });
    ok('没写关掉声音看一遍：提醒', warn().length === 1 && /D1、D2 没写进“关掉声音看一遍”/.test(warn()[0]), warn().join('\n'));
    setThink(act1, '| D1 一 | 第一块落下 |', { cols: '| 台词 | 画面变化 |' });
    ok('还是旧列名：只提醒缺哪两列，不逐句刷屏', warn().length === 1 && /缺“谁做了什么”、“什么变了”列/.test(warn()[0]), warn().join('\n'));
    setThink('', '| D1 一 | 第一块落下 |', { state: '已确认（2026-01-01）', cols: '| 台词 | 画面变化 |' });
    ok('分镜已确认的不再查写法（不翻旧账）', warn().length === 0, warn().join('\n'));

    // 5b. 分镜已确认、成片做好了：还留着几个方案时不让选；意见定在开始写的那一刻
    const conf = makeProject('conf');
    ok('分镜已确认还留着几个方案、没记用户选哪个：提醒 agent 先问用户', designWarnings(conf).length === 1 && /D3 还写着 方案A、方案B.*没有用户选的哪个：先问用户/.test(designWarnings(conf)[0]), designWarnings(conf).join());
    fs.writeFileSync(path.join(conf, FEEDBACK_FILE), composeFeedback({ source: { mode: 'live', view: 'board' }, items: [], picks: { D3: 'B' }, beats: { D3: '第三句' } }, new Date(2026, 0, 1)));
    ok('审片意见里记着用户选的方案：提醒里直接说留哪个', /用户在审片页选了方案 B.*只留方案 B 那一行/.test(designWarnings(conf)[0]), designWarnings(conf).join());
    fs.unlinkSync(path.join(conf, FEEDBACK_FILE));
    const cr = await (await post(`${srv.url}/api/projects`, { dir: conf })).json();
    await page.goto(srv.url + cr.review, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    await page.evaluate(() => document.querySelectorAll('.rv-seg')[2].click());
    await sleep(400);
    ok('分镜已确认：几个方案只列出来，不让再选', await page.evaluate(() => document.querySelectorAll('#plan [data-pick]').length === 0 && /没标做的是哪个/.test(document.getElementById('plan').textContent)));
    await page.evaluate(() => document.querySelectorAll('.rv-seg')[0].click());
    await sleep(400);
    await page.type('#note', '定在 D1 的意见');
    ok('只写了、没点“记下”：“交给 agent”也能点（交的时候会先问一句）', await page.evaluate(() => !document.getElementById('submit').disabled && document.getElementById('count').textContent === '0'));
    await page.click('[data-a="next"]');
    await sleep(400);
    ok('写着写着切到下一句：说明意见记在原来那一刻，能点回去', await page.evaluate(() => !!document.getElementById('backto') && /记在 [\d.]+ 秒 · D1/.test(document.getElementById('notewhere').textContent)));
    await page.click('#add');
    ok('记下：算在开始写的那一刻（D1），不是切过去的那句', await page.evaluate(() => /· D1/.test(document.querySelector('#items .meta').textContent)));
    await page.type('#note', '这句没点记下');
    await page.click('#submit');
    await page.waitForSelector('#dall', { timeout: 5000 });
    await page.click('#dall');
    await page.waitForSelector('#doneok', { timeout: 10000 });
    const cw = fs.readFileSync(path.join(conf, FEEDBACK_FILE), 'utf8');
    ok('画面视图交上去：两条都在，第一条在 D1', /1\. [\d.]+ 秒 · D1「[^」]+」\n {3}定在 D1 的意见/.test(cw) && /这句没点记下/.test(cw), cw);
    await page.click('#doneok');
    const later2 = new Date(Date.now() + 180000);
    fs.utimesSync(path.join(conf, 'style.css'), later2, later2);
    await page.goto(srv.url + cr.review, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('#recheck .rv-rc').length === 2, { timeout: 30000 });
    await page.click('#recheck [data-rc="f1"][data-mark="ok"]');
    await page.click('#recheck [data-rc="f2"][data-mark="no"]');
    ok('点“没改好”：跳到那一处，意见框提示可以补一句哪里还不对', await page.evaluate(() => /上次这条没改好/.test(document.getElementById('note').placeholder) && document.activeElement === document.getElementById('note')));
    await page.click('#recheck [data-rc="f2"][data-mark="no"]');
    await page.click('#submit');
    await page.waitForSelector('#dall', { timeout: 5000 });
    ok('上次的意见漏点了一条就交：先问一句，列出没点的那条', await page.evaluate(() => /上次的意见还有 1 条没说改好没有/.test(document.getElementById('overlay').textContent) && /这句没点记下/.test(document.getElementById('overlay').textContent) && document.getElementById('dall').textContent === '照样交'));
    await page.click('#dall');
    await page.waitForSelector('#doneok', { timeout: 10000 });
    await page.click('#doneok');
    const cw2 = parseFeedback(fs.readFileSync(path.join(conf, FEEDBACK_FILE), 'utf8')).at(-1);
    ok('照样交：漏点的记成没表态，小结提醒别当改好了', cw2.recheck.length === 2 && cw2.recheck[1].status === '没表态' && /1 条用户没说改好没有/.test(feedbackTodo(cw2)), JSON.stringify(cw2.recheck));

    // 6. 工程页面打不开：说清楚
    const broken = makeProject('broken', { scene: 'CM.scene(;' });
    const br = await (await post(`${srv.url}/api/projects`, { dir: broken })).json();
    await page.goto(srv.url + br.review, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /工程页面打不开/.test(document.getElementById('banner').textContent), { timeout: 30000 });
    ok('scene.js 出错：提示工程页面打不开、告诉 agent 先修，成片照样能看', await page.evaluate(() => /告诉 agent 先修好/.test(document.getElementById('banner').textContent) && /成片照样能看/.test(document.getElementById('banner').textContent)));

    // 6b. 没登记的地址：打几个字也不会用空草稿盖掉浏览器里存着的
    await page.goto(srv.url + '/review.html?p=0000000000', { waitUntil: 'networkidle0' });
    await page.evaluate(() => localStorage.setItem('cm-review:0000000000', JSON.stringify({ items: [{ t: 1, text: '存着的' }] })));
    await page.type('#overall', 'abc');
    ok('读工程失败时不写草稿：存着的还在', await page.evaluate(() => /存着的/.test(localStorage.getItem('cm-review:0000000000'))));

    // 6c. 同一个工程开两个标签页：一页记下，另一页跟着有
    const pageB = await browser.newPage();
    await pageB.setViewport({ width: 1600, height: 960 });
    await pageB.goto(srv.url + cr.review, { waitUntil: 'domcontentloaded' });
    await pageB.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    // 切回第一页（看不见的标签页里工程页面不走帧，等不到就绪）
    await page.bringToFront();
    await page.goto(srv.url + cr.review, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.rv-seg').length > 0, { timeout: 30000 });
    await page.type('#note', '另一页记的');
    await page.click('#add');
    await sleep(300);
    ok('两个标签页：一页记下的，另一页马上也有（不会各写各的互相盖掉）', await pageB.evaluate(() => /另一页记的/.test(document.getElementById('items').textContent)));
    await pageB.close();

    // 7. 动效库页顶栏有审片入口
    await page.goto(srv.url + '/#lib', { waitUntil: 'networkidle0' });
    const entries = await page.$$eval('.rv-entry', (a) => a.map((x) => x.getAttribute('href')));
    ok('动效库页顶栏：每个登记的工程一个审片入口', entries.includes(`/review.html?p=${id}`) && entries.length === 4, entries.join(' '));
    // 工程页面出错时的报错是预期的，其余页面不能有脚本报错
    // 故意打开没登记的地址时“读工程失败”也是预期的
    const others = errors.filter((e) => !/Unexpected token|scene\.js|工程页面没打开|读工程失败/.test(e));
    ok('页面没有别的脚本报错', others.length === 0, others.join(' | '));
  } finally {
    await browser.close();
    await srv.close();
  }

  // 8. cm feedback：读回最近一次，导出位置图
  const cmRun = (args) => new Promise((resolve) => {
    execFile(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), ...args], { encoding: 'utf8', timeout: 60000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
  const fbRun = await cmRun(['feedback', proj]);
  const img = (/已导出意见位置图[^：]*：(.+\.png)/.exec(fbRun.stdout) || [])[1];
  ok('cm feedback：打印最近一次的意见，导出位置图', fbRun.code === 0 && /这里太空了/.test(fbRun.stdout) && !!img && fs.statSync(img).size > 10000, fbRun.stdout.slice(-300) + fbRun.stderr);
  ok('cm feedback：打印小结，说出用户点的位置上现在是哪个元素', /小结（逐条做完，再给用户看）/.test(fbRun.stdout) && /上次的意见没改好/.test(fbRun.stdout) && /用户点的位置上现在是/.test(fbRun.stdout), fbRun.stdout.slice(-600));
  ok('cm feedback：交过不止一次时提示用 --all 看以前的', /加 --all 看/.test(fbRun.stdout) || (fs.readFileSync(path.join(proj, FEEDBACK_FILE), 'utf8').match(/^## 审片意见/gm) || []).length === 1);
  const none = await cmRun(['feedback', sibling.replace(/proj2$/, 'board')]);
  ok('cm feedback：只有对分镜的意见时不导图', none.code === 0 && /三十块太多/.test(none.stdout) && !/已导出/.test(none.stdout), none.stdout + none.stderr);

  // 发给用户的那段话：按工程现在的样子说
  const msgOf = (dir) => reviewMessage(dir, 'http://x/review.html?p=1');
  const fresh = makeProject('msg-video');
  const boardOnly = makeProject('msg-board', { state: '待确认', video: false });
  const liveOnly = makeProject('msg-live', { video: false });
  ok('发给用户的话：成片最新时说有声音，教怎么在画面上标', /成片，有声音/.test(msgOf(fresh)) && /在画面上点一下/.test(msgOf(fresh)) && /交给 agent/.test(msgOf(fresh)));
  ok('发给用户的话：分镜待确认时先看分镜，不说“在画面上点”', /先显示分镜/.test(msgOf(boardOnly)) && /选这个/.test(msgOf(boardOnly)) && !/在画面上点/.test(msgOf(boardOnly)));
  ok('发给用户的话：没渲染过时说实时画面没有声音', /还没渲染.*没有声音/.test(msgOf(liveOnly)));
  fs.utimesSync(path.join(fresh, 'scene.js'), future2(), future2());
  ok('发给用户的话：成片过时说能切回旧成片对比', /改过之后.*来回对比/.test(msgOf(fresh)));
  ok('发给用户的话：还没交过意见时不提上次', !/上次的意见/.test(msgOf(fresh)));
  fs.writeFileSync(path.join(fresh, FEEDBACK_FILE), '# 审片意见\n\n' + composeFeedback({ source: { mode: 'video' }, items: [{ t: 1, beat: 'D1', text: '字太小' }] }, new Date()));
  const before = new Date(Date.now() - 600000);
  fs.utimesSync(path.join(fresh, FEEDBACK_FILE), before, before);
  ok('发给用户的话：交过意见、agent 又改过时，先看上次的意见改好没有', /^在浏览器里打开.*\n先看右边“上次的意见改好没有”/.test(msgOf(fresh)), msgOf(fresh));
  const help = await cmRun(['desk', '--help']);
  ok('cm desk --help：只打印帮助，不起审片台', help.code === 0 && /课程动效命令行/.test(help.stdout) && !/审片台地址|已经开着/.test(help.stdout), help.stdout.slice(0, 200));

  // 9. cm desk <工程目录>
  const runDesk = (args) => new Promise((resolve) => {
    execFile(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), 'desk', ...args], { encoding: 'utf8', timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
  const notProj = await runDesk([sibling, '--port', '1']);
  ok('cm desk 给的目录不是视频工程：退出码 1，说清缺什么', notProj.code === 1 && /不是视频工程/.test(notProj.stderr), notProj.stderr);
  const opened = await startDesk({ port: 0 });
  try {
    const port = +new URL(opened.url).port;
    const spaced = makeProject('带 空格');
    const rs = await runDesk([spaced, '--port', String(port)]);
    ok('工程路径带空格：打印给 agent 照抄的命令加了引号', rs.stdout.includes(`bin/cm feedback '${spaced}'`), rs.stdout);
    const r = await runDesk([proj, '--port', String(port)]);
    ok('审片台已经开着：登记这个工程，给出审片地址', r.code === 0 && r.stdout.includes(`审片地址：http://127.0.0.1:${port}/review.html?p=${projectId(proj)}`) && /已登记这个工程/.test(r.stdout), r.stdout + r.stderr);
    const list = await (await fetch(opened.url + '/api/projects')).json();
    ok('开着的审片台里能查到这个工程', list.projects.some((p) => p.id === projectId(proj)), JSON.stringify(list));
  } finally {
    await opened.close();
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
done();
