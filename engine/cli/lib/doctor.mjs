// 环境检查 cm doctor：缺什么、怎么装，用大白话说。使用者多半不懂代码，agent 照着装
// 只静态引入 Node 内置模块（依赖没装好时也要能跑）；引擎依赖那一项真的引入一次 puppeteer-core，
// 最后一项真的启动一次浏览器，只在引擎依赖和浏览器两项都通过时才做
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ENGINE_ROOT } from './server.mjs';
import { locateChrome } from './chrome.mjs';

// puppeteer-core 25 要求的最低版本（engine/node_modules/puppeteer-core/package.json 的 engines）
const NODE_MIN = [22, 12];
// 磁盘剩余低于这个数就提醒：一段半分钟的成片，分段和成片同时在盘上时要几百 MB
const DISK_WARN_MB = 2048;

const OS = process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'win' : 'linux';

// 各平台的装法：只写最常见、复制就能跑的一种
const FIX = {
  node: {
    mac: '到 https://nodejs.org 下载 LTS 版安装包，或在终端运行 brew install node',
    win: '在终端运行 winget install OpenJS.NodeJS.LTS（装完关掉终端重新打开）',
    linux: '用 nvm 装：nvm install --lts',
  },
  ffmpeg: {
    mac: '在终端运行 brew install ffmpeg（没有 brew 先到 https://brew.sh 装）',
    win: '在终端运行 winget install Gyan.FFmpeg（装完关掉终端重新打开）',
    linux: 'sudo apt install ffmpeg',
  },
  chrome: {
    mac: '装 Google Chrome 或 Microsoft Edge。装在别处时，在终端运行 export CM_CHROME="浏览器程序的完整路径"（只对这个终端有效；要一直有效，把这一行加进 ~/.zshrc）',
    win: '装 Google Chrome 或 Microsoft Edge。装在别处时，在终端运行 setx CM_CHROME "chrome.exe 或 msedge.exe 的完整路径"，然后关掉终端重新打开',
    linux: '运行 sudo apt install chromium。装在别处时，运行 export CM_CHROME="浏览器程序的完整路径"',
  },
};

function versionOk(v, min) {
  const [a, b] = v.replace(/^v/, '').split('.').map(Number);
  return a > min[0] || (a === min[0] && b >= min[1]);
}

function hasProgram(name) {
  const r = spawnSync(name, ['-version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  return (r.stdout.split('\n')[0] || '').replace(/ Copyright.*$/, '').trim();
}

// 逐项检查，返回 [{ name, ok, level: 'must' | 'warn' | 'skip', detail, fix }]；skip 是前面的项没装好、这一项还没法查
export async function runDoctor({ dir = process.cwd() } = {}) {
  const items = [];
  const add = (name, ok, detail, fix, level = 'must') => items.push({ name, ok, level, detail, fix });

  // 1. Node 版本
  add('Node.js', versionOk(process.version, NODE_MIN), `当前 ${process.version}，至少要 ${NODE_MIN.join('.')}`, FIX.node[OS]);

  // 2. 引擎依赖（npm install）：真的引入一次 puppeteer-core。只看目录在不在，装了一半（缺它依赖的包）时会误判为已装；
  //    gsap 在页面里按文件引用，看文件在不在
  const depFix = `在终端运行：npm install --prefix "${ENGINE_ROOT}"`;
  const depErrs = [];
  try { await import('puppeteer-core'); } catch (e) { depErrs.push(`puppeteer-core 引不进来（${String(e.message || e).split('\n')[0]}）`); }
  if (!fs.existsSync(path.join(ENGINE_ROOT, 'node_modules/gsap/dist/gsap.min.js'))) depErrs.push('缺 gsap');
  add('引擎依赖', depErrs.length === 0, depErrs.length ? depErrs.join('；') : 'puppeteer-core、gsap 已装', depFix);

  // 3. 浏览器：写明路径来自环境变量 CM_CHROME 还是自动找到的
  let chrome = null;
  try {
    const c = locateChrome();
    chrome = `${c.path}（${c.from === 'env' ? '来自环境变量 CM_CHROME' : '自动找到'}）`;
  } catch (e) {
    add('浏览器', false, e.message, FIX.chrome[OS]);
  }
  if (chrome) add('浏览器', true, chrome, FIX.chrome[OS]);

  // 4. ffmpeg、ffprobe（渲染视频、读配音时长）
  for (const p of ['ffmpeg', 'ffprobe']) {
    const v = hasProgram(p);
    add(p, !!v, v || '没找到（终端里运行不了）', FIX.ffmpeg[OS]);
  }

  // 5. 字体（仓库自带，缺了说明仓库不完整）
  const fonts = ['NotoSansSC-VF.ttf', 'Inter-VF.ttf'].filter((f) => !fs.existsSync(path.join(ENGINE_ROOT, 'fonts', f)));
  add('字体', fonts.length === 0, fonts.length ? `缺 ${fonts.join('、')}` : '思源黑体、Inter 都在', '仓库不完整：重新下载或 git pull 这个 skill');

  // 6. 磁盘剩余（当前目录所在的盘；Node 18.15 以下没有 statfs，跳过）
  if (fs.statfsSync) {
    const st = fs.statfsSync(dir);
    const mb = Math.floor((st.bavail * st.bsize) / 1048576);
    add('磁盘空间', mb >= DISK_WARN_MB, `${dir} 所在的盘剩 ${mb} MB`, `渲染前腾出空间，或用 cm render 的 -o、--work-dir 把成片和分段放到空间更大的盘`, 'warn');
  }

  // 7. 真的启动一次浏览器：只要引擎依赖和浏览器两项通过就做（和 ffmpeg 无关）；没做时说出来，免得装好前面几项后又冒出一项
  const need = items.filter((x) => (x.name === '引擎依赖' || x.name === '浏览器') && !x.ok).map((x) => x.name);
  if (need.length) {
    add('浏览器能启动', false, `先装好${need.join("、")}`, '装好前面几项后再运行一次 cm doctor', 'skip');
  } else {
    try {
      const { launch } = await import('./browser.mjs');
      // 不重试：重试日志是给渲染看的英文原文，在这里只会打乱清单
      const b = await launch({ retries: 0 });
      const ver = await b.version();
      await b.close();
      add('浏览器能启动', true, ver, '');
    } catch (e) {
      add('浏览器能启动', false, String(e.message || e).split('\n')[0], `把这段报错发给维护 skill 的人；也可以试试换一个浏览器（${FIX.chrome[OS]}）`);
    }
  }
  return items;
}

export function printDoctor(items) {
  for (const x of items) {
    const tag = x.ok ? '通过' : x.level === 'warn' ? '提醒' : x.level === 'skip' ? '没查' : '缺少';
    console.log(`[${tag}] ${x.name}：${x.detail}`);
    if (!x.ok) console.log(`       怎么装：${x.fix}`);
  }
  const bad = items.filter((x) => !x.ok && x.level === 'must');
  console.log(bad.length ? `\n还有 ${bad.length} 项没装好，装好后再运行一次 cm doctor` : '\n环境齐全，可以开始做了');
  return bad.length === 0;
}
