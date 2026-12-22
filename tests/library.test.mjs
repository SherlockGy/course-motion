// 回归测试：库里每个示范工程、组合示例都是好榜样——机检没有错误，提醒要么改掉、要么写了理由放行；
// 另查 cm rules 读到的层级表和页面里的一致（cm rules 不开浏览器，是从 cm.js 源码里截出来求值的）
// 用法：node tests/library.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../engine/cli/lib/server.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { loadCheckCodes } from '../engine/cli/lib/codes.mjs';
import { SKILL_ROOT, template, specimenDemo, makeCounter } from './lib.mjs';

const { ok, skipped, done } = makeCounter();

// 要查的工程：每个标本的示范工程 + 每个组合示例（_blank 是空白起步，不算）
const specimens = fs.readdirSync(path.join(SKILL_ROOT, 'specimens')).filter((d) => fs.existsSync(path.join(SKILL_ROOT, 'specimens', d, 'demo', 'index.html'))).sort();
const templates = fs.readdirSync(path.join(SKILL_ROOT, 'templates')).filter((d) => d !== '_blank' && fs.statSync(path.join(SKILL_ROOT, 'templates', d)).isDirectory()).sort();
const projects = [
  ...specimens.map((id) => ({ name: `标本 ${id} 的示范工程`, dir: specimenDemo(id) })),
  ...templates.map((id) => ({ name: `组合示例 ${id}`, dir: template(id) })),
];

let codesChecked = false;
for (const { name, dir } of projects) {
  if (!dir) { skipped(name, '工程目录不在（不公开的组合示例只在维护者本机有）'); continue; }
  const srv = await startServer(dir);
  try {
    const { info, issues, allowed } = await checkProject(srv.url);
    const errors = issues.filter((i) => i.level === 'error');
    const warns = issues.filter((i) => i.level === 'warn');
    const brief = (list) => list.slice(0, 3).map((i) => `${i.t}s ${i.code}`).join('；');
    ok(`${name}：没有错误`, errors.length === 0, brief(errors));
    ok(`${name}：提醒都改掉或放行了`, warns.length === 0, brief(warns));
    ok(`${name}：放行的都写了理由`, allowed.every((a) => (a.reason || '').replace(/\s/g, '').length >= 6), `放行 ${allowed.length} 个`);

    // 层级表只比一次：所有工程用的是同一个 cm.js
    if (!codesChecked) {
      codesChecked = true;
      const fromSource = loadCheckCodes();
      ok('cm rules 读到的层级表和页面里的一致', JSON.stringify(fromSource) === JSON.stringify(info.checkCodes), `源码 ${Object.keys(fromSource).length} 项，页面 ${Object.keys(info.checkCodes || {}).length} 项`);
    }
  } catch (e) {
    ok(`${name}：机检跑完`, false, String(e.message || e).split('\n')[0]);
  } finally {
    await srv.close();
  }
}

// cm props：列全部道具；带名字打印说明；写错名字时列出有哪些
{
  const { spawnSync } = await import('node:child_process');
  const { readPropDocs } = await import('../engine/cli/lib/library.mjs');
  const cli = (...a) => spawnSync(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), ...a], { encoding: 'utf8' });
  const names = Object.keys(readPropDocs().docs).filter((k) => k !== 'part');
  const list = cli('props');
  ok('cm props：每个道具都列出来，不列取部位的 part', list.status === 0 && names.every((n) => new RegExp(`^  ${n} `, 'm').test(list.stdout)) && !/^  part /m.test(list.stdout), `${names.length} 个`);
  const one = cli('props', 'timebar');
  ok('cm props timebar：有参数、部位、怎么让它变', one.status === 0 && /limit/.test(one.stdout) && /部位：/.test(one.stdout) && /tl\.to\(bar/.test(one.stdout));
  const none = cli('lib', '--q', '没有这种说法');
  ok('cm lib --q 没命中：把库里条目都列出来', /没有命中/.test(none.stdout) && /pick-from-many/.test(none.stdout) && /fill-blanks/.test(none.stdout));
  const two = cli('lib', '--q', '没有这种说法 改写');
  ok('cm lib --q 写几个词：命中一个就算', /fill-blanks/.test(two.stdout) && !/没有命中/.test(two.stdout));
  const bad = cli('props', 'nope');
  const sigs = names.filter((n) => !/参数（等号后面是默认值）：\{ (.*, )?[xyw]( = \d+)?[, ]/.test(cli('props', n).stdout));
  ok('cm props <名字>：每个道具都打印参数和默认值', sigs.length === 0, sigs.join('、'));
  ok('cm props 写错名字：退出码 1，列出有哪些', bad.status === 1 && /没有道具「nope」/.test(bad.stderr) && /timebar/.test(bad.stderr));
}
done();
