// 回归测试共用：计数、测试工程和组合示例的位置
// 测试只读仓库里的东西，不往 templates/、specimens/、fixtures/ 写文件
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTS_ROOT = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = path.dirname(TESTS_ROOT);

// 单元测试工程：tests/fixtures/<名字>
export function fixture(name) {
  const dir = path.join(TESTS_ROOT, 'fixtures', name);
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(`测试工程不存在：${dir}`);
  return dir;
}

// 组合示例的工程目录；不在仓库里（例如不公开的那个）时返回 null，调用方跳过并说明
export function template(name) {
  const dir = path.join(SKILL_ROOT, 'templates', name, 'project');
  return fs.existsSync(path.join(dir, 'index.html')) ? dir : null;
}

// 标本示范工程：specimens/<id>/demo
export function specimenDemo(id) {
  return path.join(SKILL_ROOT, 'specimens', id, 'demo');
}

// 断言计数：通过、失败逐行打印，最后 done() 给出退出码
export function makeCounter() {
  let fail = 0;
  let skip = 0;
  const ok = (name, cond, detail) => {
    if (!cond) fail++;
    console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`);
  };
  const skipped = (name, why) => {
    skip++;
    console.log(`跳过  ${name}  ${why}`);
  };
  const done = () => {
    console.log(fail ? `\n失败 ${fail} 项` : `\n全部通过${skip ? `（跳过 ${skip} 项）` : ''}`);
    process.exit(fail ? 1 : 0);
  };
  return { ok, skipped, done, get fail() { return fail; } };
}
