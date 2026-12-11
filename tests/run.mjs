// 跑全部回归测试：node tests/run.mjs [名字片段 ...]
// 每套测试是一个独立脚本（tests/*.test.mjs，各自开浏览器），这里按名字顺序逐个跑，最后汇总
// 给了名字片段时只跑文件名含其中任一片段的，例如 node tests/run.mjs window specimens
// 改了引擎、道具、标本、机检之后都要跑；一套失败时单独跑它看每一项：node tests/<名字>.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TESTS_ROOT } from './lib.mjs';

const logPrefix = '[run 回归测试]';
const filters = process.argv.slice(2);
const files = fs.readdirSync(TESTS_ROOT)
  .filter((f) => f.endsWith('.test.mjs'))
  .filter((f) => !filters.length || filters.some((k) => f.includes(k)))
  .sort();
if (!files.length) {
  console.error(`${logPrefix} 没有匹配的测试：${filters.join(' ')}`);
  process.exit(1);
}

const rows = [];
for (const f of files) {
  const t0 = Date.now();
  process.stdout.write(`${logPrefix} ${f} …`);
  const r = spawnSync(process.execPath, [path.join(TESTS_ROOT, f)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const lines = out.split('\n');
  const pass = lines.filter((l) => l.startsWith('通过')).length;
  const failed = lines.filter((l) => l.startsWith('失败  '));
  const skip = lines.filter((l) => l.startsWith('跳过')).length;
  // 退出码不是 0，或者打出了失败项，都算这一套没过（防止某个测试忘了按失败数设退出码）
  const okRun = r.status === 0 && failed.length === 0;
  const sec = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(` ${okRun ? '通过' : '失败'}（${pass} 项通过${failed.length ? `，${failed.length} 项失败` : ''}${skip ? `，跳过 ${skip} 项` : ''}，${sec} 秒）`);

  // 失败时把失败项打出来；脚本自己崩了（没有逐项输出）就打最后几行
  if (!okRun) {
    const show = failed.length ? failed : lines.filter(Boolean).slice(-8);
    for (const l of show) console.log(`    ${l}`);
  }
  rows.push({ f, okRun });
}

const bad = rows.filter((x) => !x.okRun);
console.log(bad.length ? `\n${bad.length} 套失败：${bad.map((x) => x.f).join('、')}` : `\n${rows.length} 套全部通过`);
process.exit(bad.length ? 1 : 0);
