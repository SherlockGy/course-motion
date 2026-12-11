// 机检层级表：从 engine/runtime/cm.js 里的 CHECK_CODES 读出（唯一来源），给 cm rules 打印用
// 只用 Node 内置模块；不开浏览器。CHECK_CODES 必须保持纯数据（只有字符串、对象），这里按大括号配对截出那一段再求值
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ENGINE_ROOT } from './server.mjs';

export function loadCheckCodes() {
  const logPrefix = '[loadCheckCodes 读机检层级表]';
  const file = path.join(ENGINE_ROOT, 'runtime', 'cm.js');
  const src = fs.readFileSync(file, 'utf8');
  const head = 'const CHECK_CODES = {';
  const at = src.indexOf(head);
  if (at < 0) throw new Error(`${logPrefix} ${file} 里找不到「${head}」`);

  // 从左大括号开始配对；跳过引号里的内容和注释，防止说明文字、注释里的括号和撇号干扰
  const open = at + head.length - 1;
  let depth = 0;
  let quote = null;
  let end = -1;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); if (nl < 0) break; i = nl; continue; }
    if (c === '/' && src[i + 1] === '*') { const close = src.indexOf('*/', i + 2); if (close < 0) break; i = close + 1; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { end = i; break; }
  }
  if (end < 0) throw new Error(`${logPrefix} CHECK_CODES 的大括号没有配对上`);

  let codes;
  try {
    codes = vm.runInNewContext(`(${src.slice(open, end + 1)})`, {}, { timeout: 1000 });
  } catch (e) {
    throw new Error(`${logPrefix} ${file} 的 CHECK_CODES 要保持纯数据：只写字符串和对象，不引用变量、常量或模板字符串里的 \${…}。原始错误：${e.message}`);
  }
  // 每一项要写清楚：是什么（what）；可以拒的还要有合理例子（eg）和放行方式（scope 或 via）
  for (const [k, v] of Object.entries(codes)) {
    if (v.tier !== 'must' && v.tier !== 'may') throw new Error(`${logPrefix} ${k} 的 tier 只能是 must 或 may，现在是 ${v.tier}`);
    if (!v.what) throw new Error(`${logPrefix} ${k} 缺 what（这一项查的是什么）`);
    if (v.tier === 'may' && !v.eg) throw new Error(`${logPrefix} ${k} 是可以拒的，缺 eg（合理拒绝的例子）`);
    if (v.tier === 'may' && !v.via && v.scope !== 'element' && v.scope !== 'time') throw new Error(`${logPrefix} ${k} 是可以拒的，scope 只能是 element 或 time（或者写 via）`);
  }
  return codes;
}

// 打印两层机检：错误必须修，提醒可以写理由放行
export function printRules(codes) {
  const must = Object.entries(codes).filter(([, v]) => v.tier === 'must');
  const may = Object.entries(codes).filter(([, v]) => v.tier === 'may');
  const pad = Math.max(...Object.keys(codes).map((k) => k.length)) + 2;
  const how = (v) => {
    if (v.via === 'hold') return '按时间：S.hold(开始, 时长, 理由)，或 S.allow';
    if (v.via) return `按元素：S.declare(元素, '${v.via}', 理由)，或 S.allow`;
    return v.scope === 'time' ? "按时间：S.allow(代码, { beat: '台词编号' } 或 { at, until }, 理由)" : 'S.allow(代码, { el: 元素 }, 理由)';
  };

  console.log(`必须修（报“错误”，任何剧本都不需要这种画面，不能放行）：${must.length} 项`);
  for (const [k, v] of must) console.log(`  ${k.padEnd(pad)}${v.what}`);
  console.log(`\n可以拒（报“提醒”，剧本确实需要时写理由放行，否则按提示改）：${may.length} 项`);
  for (const [k, v] of may) {
    console.log(`  ${k.padEnd(pad)}${v.what}`);
    console.log(`  ${''.padEnd(pad)}合理拒绝的例子：${v.eg}`);
    console.log(`  ${''.padEnd(pad)}放行：${how(v)}`);
  }
  console.log('\n理由要写明为哪句台词、为什么这样拍（至少 6 个字）；cm check 会把放行的项和理由单独列出，交付时抄进设计说明.md');
  console.log('层级表在 engine/runtime/cm.js 的 CHECK_CODES；新加机检先在那里归层');
}
