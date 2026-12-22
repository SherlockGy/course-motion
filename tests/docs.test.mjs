// 回归测试：透镜里有意重复的内容是否一致，文档里写到的命令、参数、动作、路径、链接是否都存在
// 用法：node tests/docs.test.mjs（全部跑：node tests/run.mjs）
// 透镜各自读完就能做，所以同一段要求会在几个透镜里各写一份；改了一处忘了别处，这里会失败并指出差在哪一行
import fs from 'node:fs';
import path from 'node:path';
import { SKILL_ROOT, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const read = (f) => fs.readFileSync(path.join(SKILL_ROOT, f), 'utf8');
const LENSES = fs.readdirSync(path.join(SKILL_ROOT, 'flows')).filter((f) => f.endsWith('.md'));
const DOCS = Object.fromEntries(['SKILL.md', 'README.md', ...LENSES.map((f) => `flows/${f}`)].map((f) => [f, read(f)]));
const lens = (name) => DOCS[`flows/${name}.md`];

// 截取两个标记之间的内容；标记找不到就当场报错，免得两边都取到空的、比出来“一致”
function between(file, from, to) {
  const text = lens(file);
  const a = text.indexOf(from);
  const b = a < 0 ? -1 : text.indexOf(to, a + from.length);
  if (b < 0) throw new Error(`flows/${file}.md 里找不到「${a < 0 ? from : to}」：标题改了的话，这个测试里的标记一起改`);
  return text.slice(a, b);
}
const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);
// 只比内容，不比缩进；返回只在一边有的行，一致时返回空字符串
function diff(nameA, a, nameB, b) {
  const [A, B] = [lines(a), lines(b)];
  const only = (name, X, Y) => X.filter((x) => !Y.includes(x)).map((x) => `\n      只在 ${name}：${x}`).join('');
  return only(nameA, A, B) + only(nameB, B, A) || (A.join('\n') === B.join('\n') ? '' : '\n      每行都有，先后顺序不同');
}
const same = (name, nameA, a, nameB, b) => { const d = diff(nameA, a, nameB, b); ok(name, !d, d); };

// 1. 有意重复的段落
const review = (f) => between(f, '- **焦点**', f === 'make' ? '## 常见错误' : '## 只有成片');
same('人审清单：制作和完善一致', 'make', review('make'), 'improve', review('improve'));

const think = (f, end) => between(f, '1. 找出这句的动词', end);
same('从台词推出动作：分镜和完善一致', 'storyboard', think('storyboard', '### 一个例子'), 'improve', think('improve', '用户说“太平”'));

const bans = (text) => text.slice(text.indexOf('逐字蹦字') - 2);
same('画面上禁止的几条：分镜和人审清单一致', 'storyboard', bans(lens('storyboard')), 'make', bans(review('make')));

const head = (f, first) => lens(f).split('\n').map((s) => s.trim()).find((s) => s.startsWith(first)) || '';
for (const [name, first] of [['段落表', '| 段落 | 台词 |'], ['分镜表', '| 台词 | 观众要得到什么 |']]) {
  ok(`${name}的表头：分镜和完善一致`, head('storyboard', first) && head('storyboard', first) === head('improve', first));
}

// 环境检查：审片台只要两项通过，有意不同，不比
const env = (f) => between(f, '1. **环境**', '\n2. **');
const WORK = ['storyboard', 'make', 'improve'];
for (const f of WORK.slice(1)) same(`环境检查那一步：分镜和 ${f} 一致`, 'storyboard', env('storyboard'), f, env(f));
for (const start of ['下面的 `bin/cm` 都指', '- 打印“审片台已经开着', '- “端口被别的程序占着”']) {
  const got = WORK.map((f) => head(f, start));
  ok(`三个透镜里「${start}……」那一行一致`, got[0] && got.every((x) => x === got[0]), got.every((x) => x === got[0]) ? '' : got.map((x, i) => `\n      ${WORK[i]}：${x || '没有'}`).join(''));
}

// 2. “用到的命令”表：同一条命令，产出和报问题时的处理要一致
//    有意不同的写在这里，并写明为什么
const DIFFER = {
  'bin/cm doctor': '审片台只看 Node.js 和引擎依赖两项',
  'bin/cm check <工程目录>': '停在“小样还没做”时，制作去做小样，完善先找回成片',
  'bin/cm render <工程目录>': '只有制作会渲小样',
};
const table = (f) => lens(f).split('## 用到的命令')[1]?.split('\n## ')[0] || '';
const rows = {};
for (const f of LENSES.map((x) => x.replace('.md', '')).filter((x) => x !== 'maintain')) {
  for (const l of table(f).split('\n').filter((x) => x.startsWith('| `bin/cm'))) {
    const [, cmd, , ...rest] = l.split('|').map((x) => x.trim());
    (rows[cmd] ??= []).push({ f, rest: rest.join(' | ') });
  }
  const used = (text) => new Set([...text.matchAll(/bin\/cm ([a-z]+)/g)].map((m) => m[1]));
  const missing = [...used(lens(f))].filter((c) => !used(table(f)).has(c));
  ok(`flows/${f}.md：正文用到的命令，命令表里都有`, !missing.length, missing.join('、'));
}
const drift = Object.entries(rows).filter(([cmd, r]) => !DIFFER[cmd.replace(/`/g, '')] && new Set(r.map((x) => x.rest)).size > 1);
ok('命令表里同一条命令的写法一致', !drift.length, drift.map(([cmd, r]) => `\n      ${cmd}${r.map((x) => `\n        ${x.f}：${x.rest}`).join('')}`).join(''));

// 3. 文档里写到的东西都存在
const code = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'out'].includes(e.name)) walk(p); } else if (/\.js$/.test(e.name)) code.push(fs.readFileSync(p, 'utf8'));
  }
})(path.join(SKILL_ROOT, 'engine', 'runtime'));
const runtime = code.join('\n');
const cli = read('engine/cli/cm.mjs');
const all = (text, re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))];

for (const [f, text] of Object.entries(DOCS)) {
  const bad = [
    ...all(text, /\]\(([^)#]+)\)/g).filter((x) => !/^https?:/.test(x) && !fs.existsSync(path.join(SKILL_ROOT, path.dirname(f), x))).map((x) => `链接 ${x}`),
    ...all(text, /`((?:engine|props|tests|specimens|templates|bin)\/[^`<>*\s]+)`/g).filter((x) => !fs.existsSync(path.join(SKILL_ROOT, x))).map((x) => `路径 ${x}`),
    ...all(text, /bin\/cm ([a-z]+)/g).filter((x) => !new RegExp(`^  cm ${x}\\b`, 'm').test(cli)).map((x) => `命令 cm ${x}`),
    ...all(text, /bin\/cm [^`\n]*?(--[a-z][a-z-]*)/g).filter((x) => !cli.includes(x)).map((x) => `参数 ${x}`),
    ...all(text, /\bS\.([a-zA-Z]+)/g).filter((x) => !new RegExp(`\\b${x}\\s*[(:=]`).test(runtime)).map((x) => `动作 S.${x}`),
  ];
  ok(`${f}：链接、路径、命令、参数、动作都存在`, !bad.length, bad.join('；'));
}

// 4. 跳到别的透镜的地方，都要求先打印选择和依据
for (const f of LENSES.filter((x) => x !== 'maintain.md')) {
  const bad = DOCS[`flows/${f}`].split('\n').filter((l) => /\]\((\.\.\/SKILL|[a-z]+)\.md\)/.test(l) && !/打印“走 .*依据：.*下一步读取 /.test(l));
  ok(`flows/${f}：换透镜时都要求打印“走 X，依据……”`, !bad.length, bad.map((l) => l.trim().slice(0, 60)).join('；'));
}

done();
