// 无头浏览器：打开视频工程页面，等待运行时就绪
import puppeteer from 'puppeteer-core';

// Chrome 查找在 chrome.mjs（只用 Node 内置模块，cm doctor 在依赖没装好时也能用）
import { findChrome } from './chrome.mjs';
export { findChrome };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 本进程启动的、还没退出的浏览器进程
const live = new Set();

// 登记浏览器进程。浏览器退出后主动断开和它的输出管道：
// Chrome 的崩溃上报进程会继承浏览器的输出管道，偶尔在浏览器关闭后很久不退出，
// 管道不断开，渲染完成后本进程会一直等着不退出
function track(proc) {
  if (!proc) return;
  live.add(proc);
  proc.once('exit', () => {
    live.delete(proc);
    for (const s of [proc.stdin, proc.stdout, proc.stderr]) s?.destroy();
  });
}

// 按 Ctrl+C 或被终止时，关掉本进程启动的全部浏览器再退出（浏览器在独立的进程组里，收不到终端的 Ctrl+C）
let signalsHooked = false;
function hookSignals() {
  if (signalsHooked) return;
  signalsHooked = true;
  const killAll = () => {
    for (const proc of live) {
      try { process.kill(-proc.pid, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch { /* 已经退出 */ } }
    }
    live.clear();
  };
  process.on('exit', killAll);
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(sig, () => { killAll(); process.exit(code); });
  }
}

// 这次运行里浏览器要不要关掉它自己的沙箱：外层已经是沙箱（有的 agent 把命令放在系统沙箱里跑）时，
// 浏览器起得来，页面却打不开（报 Requesting main frame too early），因为沙箱里不能再套沙箱。
// 先按正常方式开，确认页面打不开才关；只打开本机的工程页面，外层沙箱照样管着它
let noSandbox = false;

// 真的开一个空白页，确认页面能用。浏览器能启动不等于页面能打开
async function canOpenPage(browser) {
  let timer = null;
  try {
    const open = browser.newPage().then(async (p) => { await p.goto('about:blank'); await p.close(); });
    open.catch(() => { /* 超时之后才失败的，不再处理 */ });
    await Promise.race([open, new Promise((_, no) => { timer = setTimeout(() => no(new Error('15 秒内没打开空白页')), 15000); })]);
    return null;
  } catch (e) {
    return e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 启动无头浏览器。并行渲染时同时启动多个浏览器，偶尔有一个启动失败，
 * 所以失败后等一会儿自动重试，重试用完才报错
 */
export async function launch({ retries = 3 } = {}) {
  const logPrefix = '[launch 启动无头浏览器]';
  hookSignals();
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const browser = await puppeteer.launch({
        executablePath: findChrome(),
        headless: true,
        // 中断信号由本模块统一处理（见 hookSignals），不用 puppeteer 自带的：
        // 它在同时开多个浏览器时只关得掉一部分，剩下的成了没人管的后台进程
        handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
        args: [
          '--window-size=1920,1080', '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb',
          '--font-render-hinting=none', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
          '--autoplay-policy=no-user-gesture-required',
          ...(noSandbox ? ['--no-sandbox'] : []),
        ],
        defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
      });
      track(browser.process());
      const bad = await canOpenPage(browser);
      if (!bad) return browser;

      // 页面打不开：关掉这个，换成不带自身沙箱的再试一次
      const proc = browser.process();
      await Promise.race([browser.close().catch(() => {}), sleep(3000)]);
      try { proc?.kill('SIGKILL'); } catch { /* 已经退出 */ }
      if (noSandbox) throw bad;
      noSandbox = true;
      attempt--; // 换启动方式不算一次重试
    } catch (e) {
      lastErr = e;
      if (attempt < retries) {
        const wait = 1000 * (attempt + 1);
        console.warn(`${logPrefix} 第 ${attempt + 1} 次启动失败，${wait / 1000} 秒后重试：${String(e.message || e).split('\n')[0]}`);
        await sleep(wait);
      }
    }
  }
  throw new Error(`${logPrefix} 浏览器启动失败，已重试 ${retries} 次：${lastErr && lastErr.message}`);
}

// 打开工程页并等待 window.__cm.ready；页面报错直接抛出，方便 agent 定位
export async function openProject(browser, baseUrl, { scale = 1 } = {}) {
  const page = await browser.newPage();
  if (scale !== 1) await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() === 'warning' && m.text().startsWith('[cm]')) console.warn(m.text());
  });
  await page.goto(baseUrl + '/index.html?render=1', { waitUntil: 'load' });
  try {
    await page.waitForFunction('window.__cm && window.__cm.ready === true', { timeout: 30000 });
  } catch (e) {
    throw new Error('页面没有就绪。页面错误：\n' + (errors.join('\n') || '（无）'));
  }
  if (errors.length) console.warn('页面有报错：\n' + errors.join('\n'));
  const info = await page.evaluate(() => window.__cm.info());
  return { page, info, errors };
}

export async function seek(page, t) {
  await page.evaluate((tt) => window.__cm.seek(tt), t);
}
