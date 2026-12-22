// 跑全部回归测试：node tests/run.mjs [名字片段 ...] [--jobs 4]
// 每套测试是一个独立脚本（tests/*.test.mjs，各自开浏览器、各用各的临时目录和端口），同时跑几套，最后汇总
// --jobs：同时跑几套，默认 4，电脑核数少时自动减少；1 就是一套一套跑
// 给了名字片段时只跑文件名含其中任一片段的，例如 node tests/run.mjs window specimens
// 改了引擎、道具、标本、机检之后都要跑；一套失败时单独跑它看每一项：node tests/<名字>.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { TESTS_ROOT } from './lib.mjs';

const logPrefix = '[run 回归测试]';
const argv = process.argv.slice(2);
const at = argv.indexOf('--jobs');
const asked = at >= 0 ? Number(argv.splice(at, 2)[1]) : null;
if (asked != null && !(Number.isInteger(asked) && asked > 0)) { console.error(`${logPrefix} --jobs 后面写同时跑几套，例如 --jobs 2`); process.exit(1); }
const jobs = asked ?? Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
const filters = argv;
const files = fs.readdirSync(TESTS_ROOT)
  .filter((f) => f.endsWith('.test.mjs'))
  .filter((f) => !filters.length || filters.some((k) => f.includes(k)))
  .sort();
if (!files.length) {
  console.error(`${logPrefix} 没有匹配的测试：${filters.join(' ')}`);
  process.exit(1);
}

const rows = [];
const runOne = (f) => new Promise((resolve) => {
  let out = '';
  const p = spawn(process.execPath, [path.join(TESTS_ROOT, f)]);
  for (const io of [p.stdout, p.stderr]) io.setEncoding('utf8').on('data', (d) => { out += d; });
  p.on('close', (status) => resolve({ status, out }));
});

async function report(f) {
  const t0 = Date.now();
  const r = await runOne(f);
  const { out } = r;
  const lines = out.split('\n');
  const pass = lines.filter((l) => l.startsWith('通过')).length;
  const failed = lines.filter((l) => l.startsWith('失败  '));
  const skip = lines.filter((l) => l.startsWith('跳过')).length;
  // 退出码不是 0，或者打出了失败项，都算这一套没过（防止某个测试忘了按失败数设退出码）
  const okRun = r.status === 0 && failed.length === 0;
  const sec = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`${logPrefix} ${f} ${okRun ? '通过' : '失败'}（${pass} 项通过${failed.length ? `，${failed.length} 项失败` : ''}${skip ? `，跳过 ${skip} 项` : ''}，${sec} 秒）`);

  // 失败时把失败项打出来；脚本自己崩了（没有逐项输出）就打最后几行
  if (!okRun) {
    const show = failed.length ? failed : lines.filter(Boolean).slice(-8);
    for (const l of show) console.log(`    ${l}`);
  }
  rows.push({ f, okRun });
}

// 同时跑 jobs 套：谁跑完谁接着领下一套
const queue = [...files];
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) await report(queue.shift()); }));

const bad = rows.filter((x) => !x.okRun).sort((x, y) => x.f.localeCompare(y.f));
console.log(bad.length ? `\n${bad.length} 套失败：${bad.map((x) => x.f).join('、')}` : `\n${rows.length} 套全部通过`);
process.exit(bad.length ? 1 : 0);
