// 查找本机浏览器。只用 Node 内置模块：cm doctor 在依赖还没装好时也要能调用它
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 是不是一个程序文件（mac 上指到 .app 目录、Windows 上指到文件夹都不算）
const isFile = (p) => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};

// 环境变量 CM_CHROME：去掉首尾空白和引号（Windows 里 set CM_CHROME="C:\…" 会把引号带进值里）
function envChrome() {
  const v = (process.env.CM_CHROME || '').trim().replace(/^["']+|["']+$/g, '').trim();
  return v || null;
}

// 各平台常见的安装位置：Chrome 优先，其次 Edge、Chromium
function candidates() {
  if (process.platform === 'win32') {
    // 系统级安装在 Program Files；没有管理员权限时 Chrome 装在用户目录 LOCALAPPDATA 下
    const roots = [process.env.PROGRAMFILES, process.env.ProgramW6432, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA,
      'C:/Program Files', 'C:/Program Files (x86)'].filter(Boolean);
    const list = [
      ...roots.map((r) => path.join(r, 'Google/Chrome/Application/chrome.exe')),
      ...roots.map((r) => path.join(r, 'Microsoft/Edge/Application/msedge.exe')),
    ];
    return [...new Set(list)];
  }
  if (process.platform === 'darwin') {
    const apps = ['/Applications', path.join(os.homedir(), 'Applications')];
    return [
      ...apps.map((a) => path.join(a, 'Google Chrome.app/Contents/MacOS/Google Chrome')),
      ...apps.map((a) => path.join(a, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge')),
      ...apps.map((a) => path.join(a, 'Chromium.app/Contents/MacOS/Chromium')),
    ];
  }
  return [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome',
    '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ];
}

// 找浏览器：返回 { path, from: 'env' | 'auto' }；找不到时抛错，说清楚怎么办。
// 设了 CM_CHROME 就只认它：写错了直接报，不悄悄换用别的浏览器
export function locateChrome() {
  const env = envChrome();
  if (env) {
    if (isFile(env)) return { path: env, from: 'env' };
    throw new Error(`环境变量 CM_CHROME 设成了「${env}」，但这个位置没有浏览器程序。改成浏览器程序文件的完整路径（mac 要写到 .app/Contents/MacOS/ 里面那个文件），或者删掉这个环境变量，让 cm 自己找`);
  }
  const hit = candidates().find(isFile);
  if (!hit) throw new Error('找不到 Chrome 或 Edge：装一个，或用环境变量 CM_CHROME 写上浏览器程序的完整路径（运行 cm doctor 看怎么设）');
  return { path: hit, from: 'auto' };
}

// 启动浏览器用：只要路径
export function findChrome() {
  return locateChrome().path;
}
