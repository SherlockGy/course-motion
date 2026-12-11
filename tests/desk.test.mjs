// 回归测试：审片台（cm desk）
//   维护提示查得准（缺字段、缺样片、示范工程不在、函数名对不上、id 和目录名不一样）
//   道具说明、主题色从源文件读得出来；筛选和 cm lib 结果一样
//   每个道具都有示例、都画得出来；页面各页能打开，没有脚本报错
//   载体写道具名、中文名也搜得到；库里每一项都没有维护提示
//   cm desk 端口被占时说清楚怎么办，占着的就是审片台时直接给地址
// 测试只读仓库；临时条目建在系统临时目录，跑完删掉
// 用法：node tests/desk.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { startDesk, deskData, libraryProblems, propDocs, themeData } from '../engine/cli/lib/desk.mjs';
import { loadLibrary, filterLibrary } from '../engine/cli/lib/library.mjs';
import { launch } from '../engine/cli/lib/browser.mjs';
import { SKILL_ROOT, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-desk-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  // 1. 维护提示：在临时目录造一个什么都缺的标本
  const dir = path.join(tmp, 'specimens', 'demo-item');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'specimen.js'), 'Specimens.wrongName = function () {};');
  const bad = libraryProblems({ id: 'demo-itm', kind: 'specimen', title: '示例', dir, project: path.join(dir, 'demo') });
  const has = (re) => bad.some((p) => re.test(p));
  ok('维护提示：id 和目录名不一样', has(/id「demo-itm」和目录名「demo-item」不一样/), bad.join(' | '));
  ok('维护提示：缺字段时写出字段名和后果（载体缺了按载体筛不到）', has(/没写「载体」（carriers）：按载体筛选/) && has(/没写「调用写法」（call）/));
  ok('维护提示：缺样片、帧条、关键帧', has(/还没有样片/) && has(/还没有帧条/) && has(/还没有关键帧/));
  ok('维护提示：示范工程不在', has(/示范工程不在/));
  ok('维护提示：函数名不是目录名的驼峰写法', has(/找不到 Specimens\.demoItem =/));
  const press = loadLibrary().find((i) => i.id === 'press-compress');
  ok('维护提示：齐全的标本（press-compress）一条都没有', libraryProblems(press).length === 0, libraryProblems(press).join(' | '));
  const wrongCarrier = libraryProblems({ ...press, carriers: ['对话窗口', 'win', 'any'] });
  ok('维护提示：载体写成中文名（不是道具名）时指出来，道具名和 any 不报', wrongCarrier.length === 1 && /载体「对话窗口」不是道具名/.test(wrongCarrier[0]), wrongCarrier.join(' | '));

  // 维护者多半也是 agent，看不了网页：库里任何一项有维护提示，这里就失败
  const all = loadLibrary().flatMap((it) => libraryProblems(it).map((p) => `${it.id}：${p}`));
  ok('库里每一项都没有维护提示（审片台右上角是 0）', all.length === 0, all.join(' | '));

  // 载体写道具名，按中文名、道具名、半个词筛都能找到写了这个道具的条目
  for (const c of ['对话窗口', 'win', '窗口']) {
    const ids = filterLibrary(loadLibrary(), { carrier: c }).map((i) => i.id);
    ok(`按载体「${c}」筛：写 win 的条目都在（strike-attempt、lock-frame）`, ids.includes('strike-attempt') && ids.includes('lock-frame'), ids.join('、'));
  }

  // 2. 数据来源
  const d = deskData();
  const metaCount = ['specimens', 'templates'].reduce((n, k) => n + fs.readdirSync(path.join(SKILL_ROOT, k)).filter((x) => fs.existsSync(path.join(SKILL_ROOT, k, x, 'meta.json'))).length, 0);
  ok('动效库条数和 meta.json 个数一样', d.library.length === metaCount, `${d.library.length} / ${metaCount}`);
  ok('每项都带样片地址（存在的给 /cm/ 地址）', d.library.every((i) => 'video' in i.files && (!i.files.video || i.files.video.startsWith('/cm/'))));
  const docs = propDocs().docs;
  const officeNames = [...fs.readFileSync(path.join(SKILL_ROOT, 'props', 'office.js'), 'utf8').matchAll(/^ {4}([a-z]\w*)\(parent/gm)].map((m) => m[1]);
  ok('道具说明：props/office.js 里每个道具都读到了说明注释', officeNames.length >= 10 && officeNames.every((n) => docs[n]), officeNames.filter((n) => !docs[n]).join('、'));
  const th = themeData();
  ok('主题色：默认加至少一个预设，每套都有 --accent', th.themes.length >= 2 && th.themes[0].name === 'default' && th.themes.every((t) => /^#[0-9A-Fa-f]{6}$/.test(t.vars['--accent'] || '')));
  ok('主题色：语义色 good / bad / warn 都读到了', ['--good', '--bad', '--warn'].every((k) => th.semantic[k]));
  ok('音效：每种都有文件，铺底音乐至少一首', d.sound.sfx.length > 0 && d.sound.sfx.every((s) => s.files.length > 0) && d.sound.bgm.length > 0 && d.sound.problems.length === 0, d.sound.problems.join(' | '));

  // 3. 服务：接口和筛选
  const srv = await startDesk({ port: 0 });
  try {
    const api = await (await fetch(srv.url + '/api/desk.json')).json();
    ok('接口 /api/desk.json 返回全部资产', api.library.length === d.library.length && api.theme && api.sound);
    for (const f of [{ q: '压缩' }, { shape: '边界' }, { carrier: '对话窗口' }, { kind: 'template' }]) {
      const got = (await (await fetch(srv.url + '/api/library?' + new URLSearchParams(f))).json()).ids;
      const want = filterLibrary(loadLibrary(), f).map((i) => i.id);
      ok(`筛选和 cm lib 一样：${JSON.stringify(f)}`, JSON.stringify(got) === JSON.stringify(want) && want.length > 0, `${got} / ${want}`);
    }
    const font = await fetch(srv.url + '/cm/engine/fonts/Inter-VF.ttf');
    const meta = await fetch(srv.url + '/cm/specimens/press-compress/meta.json');
    // 响应体要读完，否则连接一直开着，最后关服务时会一直等
    await font.arrayBuffer();
    await meta.text();
    ok('字体允许缓存，meta.json 不缓存（改了刷新就能看到）', /max-age/.test(font.headers.get('cache-control')) && meta.headers.get('cache-control') === 'no-store');

    // 4. 浏览器里：道具画布、页面各页
    const browser = await launch();
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1920, height: 1080 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

      // 4a. 每个道具都有示例、都画得出来
      await page.goto(srv.url + '/stage.html?list=1', { waitUntil: 'networkidle0' });
      const names = await page.evaluate(() => ({ props: Object.keys(Props).filter((k) => typeof Props[k] === 'function' && k !== 'part'), samples: Object.keys(PropSamples) }));
      ok('每个道具都有示例（props/samples.js）', names.props.length >= 10 && names.props.every((n) => names.samples.includes(n)), names.props.filter((n) => !names.samples.includes(n)).join('、'));
      ok('示例没有多出来的（对应的道具都存在）', names.samples.every((n) => names.props.includes(n)), names.samples.filter((n) => !names.props.includes(n)).join('、'));
      const broken = [];
      for (const n of names.props) {
        await page.goto(`${srv.url}/stage.html?prop=${n}`, { waitUntil: 'networkidle0' });
        await sleep(150);
        const r = await page.evaluate(() => {
          const host = document.getElementById('stage-host');
          const b = host.getBoundingClientRect();
          let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
          for (const e of host.querySelectorAll('*')) { const q = e.getBoundingClientRect(); if (!q.width) continue; x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); }
          return { failed: /画不出来/.test(host.textContent), moved: !!host.style.transform, inFrame: x0 >= 0 && y0 >= 0 && x1 <= 1920 && y1 <= 1080, b: !!b };
        });
        if (r.failed || !r.moved || !r.inFrame) broken.push(`${n}${r.failed ? ' 画不出来' : ''}${r.inFrame ? '' : ' 出了画布'}`);
      }
      ok('每个道具示例都画得出来、缩放后整个在画布里', broken.length === 0, broken.join('、'));
      await page.goto(`${srv.url}/stage.html?prop=mail`, { waitUntil: 'networkidle0' });
      ok('邮件示例里 {{flaw:0}} 标出的部位取得到', await page.evaluate(() => !!document.querySelector('#stage-host [data-part="flaw"]')));
      await page.goto(`${srv.url}/stage.html?scene=theme&theme=coral`, { waitUntil: 'networkidle0' });
      ok('主题色预览：换成 coral 后强调色跟着变', await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toUpperCase() === '#FF5B3A'));

      // 4b. 审片台页面
      await page.goto(srv.url + '/#lib', { waitUntil: 'networkidle0' });
      await sleep(400);
      ok('动效库页：卡片数等于条目数', await page.$$eval('#lib-grid .card', (c) => c.length) === d.library.length);
      await page.type('#f-q', '压缩');
      await sleep(600);
      const hit = await page.$$eval('#lib-grid .card', (c) => c.map((x) => x.dataset.id));
      ok('动效库页：按“压缩”筛出来的和 cm lib 一样', JSON.stringify(hit) === JSON.stringify(filterLibrary(loadLibrary(), { q: '压缩' }).map((i) => i.id)), hit.join('、'));
      await page.goto(srv.url + '/#lib/press-compress', { waitUntil: 'networkidle0' });
      await sleep(400);
      const panel = await page.evaluate(() => ({ title: document.querySelector('.pane-r h3')?.textContent, video: !!document.querySelector('#pv'), call: document.querySelector('.pane-r .code code')?.textContent }));
      ok('详情：标题、样片、调用写法都在', panel.video && /压板/.test(panel.title || '') && /Specimens\.pressCompress/.test(panel.call || ''), JSON.stringify(panel));
      await page.keyboard.press('Escape');
      await sleep(200);
      ok('详情：按 Esc 关掉，地址回到 #lib', await page.evaluate(() => document.getElementById('overlay').hidden && location.hash === '#lib'));
      await page.goto(srv.url + '/#props/mail', { waitUntil: 'networkidle0' });
      await sleep(1500);
      ok('道具详情：列出部位（含 flaw）', await page.evaluate(() => [...document.querySelectorAll('#pparts [data-part]')].some((e) => e.dataset.part === 'flaw')));
      ok('道具页签上的数量等于道具个数', await page.evaluate(() => document.querySelector('.tabs a[data-tab="props"] i').textContent) === String(names.props.length));
      await page.goto(srv.url + '/#sound', { waitUntil: 'networkidle0' });
      ok('音效页：每种音效一行', await page.$$eval('.table tbody tr', (r) => r.length) === d.sound.sfx.length + d.sound.bgm.length);
      await page.goto(srv.url + '/#theme', { waitUntil: 'networkidle0' });
      ok('主题色页：每套一张卡片', await page.$$eval('.themes .thumb', (t) => t.length) === th.themes.length);
      await page.goto(srv.url + '/#issues', { waitUntil: 'networkidle0' });
      await sleep(400);
      const pill = await page.evaluate(() => +document.querySelector('#issues-pill i').textContent);
      const rows = await page.$$eval('.issue-list .row', (r) => r.length);
      ok('维护提示页：条数和顶上的数字一样', pill === rows, `${pill} / ${rows}`);
      ok('各页都没有脚本报错', errors.length === 0, errors.join(' | '));
    } finally {
      await browser.close();
    }
  } finally {
    await srv.close();
  }

  // 5. cm desk 端口被占时说清楚（用异步子进程：同一进程里开着的审片台要能应答它的探测）
  const runDesk = (port) => new Promise((resolve) => {
    execFile(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), 'desk', '--port', String(port)], { encoding: 'utf8', timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
  const blocker = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  const port = blocker.address().port;
  const r = await runDesk(port);
  blocker.close();
  ok('cm desk 端口被别的程序占着：退出码 1，提示换端口', r.code === 1 && /被别的程序占着/.test(r.stderr) && new RegExp(`--port ${port + 1}`).test(r.stderr), r.stderr);
  const opened = await startDesk({ port: 0 });
  try {
    const p2 = +new URL(opened.url).port;
    const r2 = await runDesk(p2);
    ok('cm desk 端口上已经开着审片台：退出码 0，直接给地址', r2.code === 0 && r2.stdout.includes(`审片台已经开着，地址：http://127.0.0.1:${p2}/`), r2.stdout + r2.stderr);
  } finally {
    await opened.close();
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
done();
