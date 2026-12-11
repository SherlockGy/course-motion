// 回归测试：B9 被动作指着的界面小字要读得清（pointed_too_small），以及界面里 S.read 声明的必读字照查字号
// 用法：node tests/pointed.test.mjs（全部跑：node tests/run.mjs）
import { startServer } from '../engine/cli/lib/server.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { fixture } from './lib.mjs';

let fail = 0;
const ok = (name, cond, detail) => { if (!cond) fail++; console.log(`${cond ? '通过' : '失败'}  ${name}${detail ? '  ' + detail : ''}`); };

const srv = await startServer(fixture('pointed'));
try {
  const { issues } = await checkProject(srv.url);
  const pointed = issues.filter((i) => i.code === 'pointed_too_small');
  const small = issues.filter((i) => i.code === 'text_too_small');
  const show = (arr) => arr.map((i) => `${i.t}s ${i.msg.slice(0, 40)}`).join(' | ');
  const page = issues.filter((i) => i.code === 'page_error');
  ok('页面没有报错', page.length === 0, show(page));

  ok('p1 被刷底色的界面小字：报 pointed_too_small', pointed.some((i) => i.msg.includes('小字一') && i.msg.includes('S.mark')), show(pointed));
  // 场景从 0 秒开始（pre 0.5、lead 0.5）：刷底色 1.0 秒 + 0.42 + 读 1.0 → 2.42 秒以后不再算被指着
  ok('p1 只在被指着的那段时间报（不超过 2.5 秒）', pointed.filter((i) => i.msg.includes('小字一')).every((i) => i.t <= 2.5), show(pointed));
  ok('p2 行里已有给人读的值：键名不报', !pointed.some((i) => i.msg.includes('键名')), show(pointed));
  ok('p3 没被指着的界面小字：不报', !issues.some((i) => i.msg.includes('小字三')), show(issues));
  ok('p4 推近到够大后再圈：不报', !pointed.some((i) => i.msg.includes('小字四')), show(pointed));
  ok('p5 界面里用 S.read 声明的必读字：报 text_too_small', small.some((i) => i.msg.includes('小字五')), show(small));
} finally {
  await srv.close();
}
console.log(fail ? `\n失败 ${fail} 项` : '\n全部通过');
process.exit(fail ? 1 : 0);
