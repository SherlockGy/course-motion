// 本地静态服务：/cm/* 映射到 skill 根目录（引擎、道具、模板只读），其余路径映射到视频工程目录
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const ENGINE_ROOT = path.join(SKILL_ROOT, 'engine');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.md': 'text/markdown; charset=utf-8',
};

// 别名：给常用第三方文件一个稳定路径
const ALIAS = {
  '/cm/vendor/gsap.js': path.join(ENGINE_ROOT, 'node_modules/gsap/dist/gsap.min.js'),
};

function resolvePath(urlPath, projectDir, extraRoutes) {
  if (ALIAS[urlPath]) return ALIAS[urlPath];
  // /cm/vendor/MotionPathPlugin.js → GSAP 官方插件（2025 年起全部免费）
  const vm = /^\/cm\/vendor\/([A-Za-z0-9]+)\.js$/.exec(urlPath);
  if (vm) return path.join(ENGINE_ROOT, 'node_modules/gsap/dist', vm[1] + '.min.js');
  for (const [prefix, dir] of Object.entries(extraRoutes || {})) {
    if (urlPath.startsWith(prefix)) return safeJoin(dir, urlPath.slice(prefix.length));
  }
  if (urlPath.startsWith('/cm/')) return safeJoin(SKILL_ROOT, urlPath.slice(4));
  return safeJoin(projectDir, urlPath.slice(1));
}

/**
 * 动效标本合集：把 specimens/_shared.js 和每个 specimens/<id>/specimen.js 按名字顺序拼成一个脚本。
 * 工程里只要引一次 /cm/specimens/all.js，新加的标本不用改工程就能用。
 */
export function specimensBundle() {
  const dir = path.join(SKILL_ROOT, 'specimens');
  if (!fs.existsSync(dir)) return '';
  const parts = [];
  const shared = path.join(dir, '_shared.js');
  if (fs.existsSync(shared)) parts.push(['_shared.js', shared]);
  for (const id of fs.readdirSync(dir).sort()) {
    const f = path.join(dir, id, 'specimen.js');
    if (fs.existsSync(f)) parts.push([`${id}/specimen.js`, f]);
  }
  return parts.map(([name, f]) => `// ===== specimens/${name} =====\n${fs.readFileSync(f, 'utf8')}`).join('\n\n');
}

// Host 头是不是本机地址加这个端口（127.0.0.1、localhost、[::1]）
function localHost(h, port) {
  const m = /^(\[::1\]|127\.0\.0\.1|localhost)(?::(\d+))?$/i.exec(h);
  return !!m && (m[2] ? +m[2] === port : port === 80);
}

// 拼出的路径必须在 root 里面：只比前缀不够（/a/proj 会放过 /a/proj2/x），要带上分隔符比
function safeJoin(root, rel) {
  const base = path.resolve(root);
  let p;
  try { p = path.resolve(base, decodeURIComponent(rel || '')); } catch { return null; }
  if (p !== base && !p.startsWith(base + path.sep)) return null;
  return p;
}

/**
 * 启动服务。handlers 可注入自定义接口（审片台用）：{ 'GET /api/x': (req, res, body, url) => {} }
 * cacheable：地址匹配这个正则的文件允许浏览器缓存一天（审片台缓存字体、GSAP：十几个道具画布共用，不缓存会重复读十几遍）；
 * 其余一律不缓存，改了工程刷新就能看到
 */
export function startServer(projectDir, { port = 0, host = '127.0.0.1', handlers = {}, extraRoutes = {}, cacheable = null } = {}) {
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const server = http.createServer(async (req, res) => {
    // 只在本机监听时：Host 头必须是本机地址加这个端口。挡住“换了域名指向本机”的网页（DNS rebinding）
    // 借用户的浏览器读工程文件；没带 Host 头的（不是浏览器发的）放过
    if (loopback && req.headers.host && !localHost(req.headers.host, server.address().port)) {
      res.writeHead(403).end('forbidden host');
      return;
    }
    const url = new URL(req.url, 'http://x');
    const cache = cacheable && cacheable.test(url.pathname) ? 'max-age=86400' : 'no-store';
    const key = `${req.method} ${url.pathname}`;
    if (handlers[key]) {
      // 按字节收齐再解码：一个汉字可能被切在两块数据的边界上，分块解码会变乱码
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => handlers[key](req, res, Buffer.concat(chunks).toString('utf8'), url));
      return;
    }
    // 标本合集是拼出来的，不是磁盘上的文件
    if (url.pathname === '/cm/specimens/all.js') {
      const body = Buffer.from(specimensBundle(), 'utf8');
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    let file = resolvePath(url.pathname === '/' ? '/index.html' : url.pathname, projectDir, extraRoutes);
    if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    const stat = fs.statSync(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    // 视频需要分段读取，才能在浏览器里拖动和逐帧定位
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? parseInt(m[2], 10) : stat.size - 1;
      res.writeHead(206, {
        'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Cache-Control': cache,
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
  // 端口被占等监听错误交给调用方处理（不处理时 Node 会直接打出报错栈退出）
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ server, url: `http://${host}:${addr.port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}
