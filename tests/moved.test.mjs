// 回归测试：东西移动过之后，指着它的动作还对得上；机检分得清“被画框切”和“被外层裁”
//   S.circle 圈飞过来的东西：圈在新位置；圈画好后目标移走、消失：报 link_detached；用 until 收掉就不报
//   S.cursorTo 指飞过来的东西：到新位置；S.gauge 换颜色：到时间才变
//   作者用 tl.to 挪走整张卡片后：光标、S.carry 按卡片里那一格的新位置算；S.noteIn 整条被藏过也显得出来
//   S.fly：元素先被作者用 tl.to 移动过，从停下的地方起飞，落点仍然对准
//   S.closeup 特写：目标占到画面大半、在字幕带以上；会露半截的邻居收走，拉远后放回来；整个在画外的不动
//   字幕条压住卡片：报；大窗口底边出画、滚动区裁掉、写了理由的不报
//   滚动列表里被外层裁掉的格子：不报 element_cut；真的伸出画框的照报
// 测试工程临时生成在系统临时目录，跑完删掉
// 用法：node tests/moved.test.mjs（全部跑：node tests/run.mjs）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { startServer } from '../engine/cli/lib/server.mjs';
import { launch, openProject, seek } from '../engine/cli/lib/browser.mjs';
import { checkProject } from '../engine/cli/lib/check.mjs';
import { SKILL_ROOT, makeCounter } from './lib.mjs';

const { ok, done } = makeCounter();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-moved-'));
const dir = path.join(tmp, 'video');
let srv = null;
let browser = null;
try {
  spawnSync(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), 'new', dir, '--from', '_blank']);
  fs.writeFileSync(path.join(dir, 'beats.json'), JSON.stringify({ lead: 0.5, beats: [{ id: 'A', text: '东西移动之后再指着它', dur: 6 }] }));
  fs.writeFileSync(path.join(dir, 'scene.js'), `CM.scene('main', { from: 'A', to: 'A', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const box = (id, x, y, text) => {
    const el = document.createElement('div');
    el.id = id;
    el.textContent = text;
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: '180px', height: '70px', lineHeight: '70px', textAlign: 'center', fontSize: '32px', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.2)' });
    cam.appendChild(el);
    return el;
  };
  // 甲：先飞再圈，再让光标指它
  const a = box('a', 200, 100, '甲');
  S.fly(a, { x: 900, y: 200 }, { at: 0.5, dur: 0.6, arc: -20, land: false, sfx: null });
  window.__circleA = S.circle(a, { at: 1.4, dur: 0.3, sfx: null });
  const cur = Props.cursor(cam, { x: 100, y: 800 });
  S.cursorTo(cur, a, { at: 1.8, dur: 0.4 });
  // 乙：圈好以后自己又挪走；丙：圈好以后消失；丁：挪走之前先把圈收掉
  const b = box('b', 200, 300, '乙');
  S.circle(b, { at: 1, dur: 0.3, sfx: null });
  tl.to(b, { x: 300, duration: 0.4 }, 3);
  const c = box('c', 200, 450, '丙');
  S.circle(c, { at: 1, dur: 0.3, sfx: null });
  S.vanish(c, { at: 3 });
  const d = box('d', 200, 600, '丁');
  S.circle(d, { at: 1, dur: 0.3, sfx: null, until: 2.4 });
  tl.to(d, { x: 300, duration: 0.4 }, 3);
  // 量表：3 秒时换成红的
  const g = document.createElement('div');
  g.className = 'cm-gauge';
  g.id = 'g';
  Object.assign(g.style, { position: 'absolute', left: '900px', top: '500px', width: '400px', height: '30px' });
  cam.appendChild(g);
  S.gauge(g, 0.9, { at: 0.5, dur: 0.4, tone: 'good' });
  S.gauge(g, 0.1, { at: 3, dur: 0.4, tone: 'bad' });
  // 滚动列表：外层裁到 700–900，里面的高格子伸到画框外；另有一块真的伸出右边画框
  const list = document.createElement('div');
  Object.assign(list.style, { position: 'absolute', left: '900px', top: '640px', width: '300px', height: '220px', overflow: 'hidden', background: '#eef' });
  list.innerHTML = '<div id="cell" style="position:absolute;left:20px;top:60px;width:200px;height:600px;background:#9bf"></div>';
  cam.appendChild(list);
  const out = document.createElement('div');
  out.id = 'out';
  Object.assign(out.style, { position: 'absolute', left: '1800px', top: '100px', width: '300px', height: '200px', background: '#fb9' });
  cam.appendChild(out);
});
CM.init({ beats: 'beats.json' });
`);
  srv = await startServer(dir);
  browser = await launch();
  const { page, errors } = await openProject(browser, srv.url);
  ok('页面没有报错', errors.length === 0, errors.join('；'));
  await seek(page, 2.6);
  const r = await page.evaluate(() => {
    const mid = (e) => { const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; };
    const a = document.getElementById('a');
    const c = mid(window.__circleA.querySelector('path'));
    const m = mid(a);
    const cur = document.querySelector('.p-cursor').getBoundingClientRect();
    const q = a.getBoundingClientRect();
    return { circle: Math.hypot(c.x - m.x, c.y - m.y), at: m, cursorIn: cur.left > q.left && cur.left < q.right && cur.top > q.top - 5 && cur.top < q.bottom, green: getComputedStyle(document.querySelector('#g > i')).backgroundColor };
  });
  ok('先飞再圈：圈套在飞到的位置上', r.circle < 16, JSON.stringify(r));
  ok('光标指飞过来的东西：到的是新位置', r.cursorIn, JSON.stringify(r));
  await seek(page, 3.6);
  const red = await page.evaluate(() => getComputedStyle(document.querySelector('#g > i')).backgroundColor);
  ok('量表换颜色：到时间才变（之前绿、之后红）', r.green === 'rgb(16, 181, 122)' && red === 'rgb(240, 69, 58)', `${r.green} → ${red}`);

  const { issues } = await checkProject(srv.url);
  const det = issues.filter((i) => i.code === 'link_detached');
  const of = (t) => det.filter((i) => i.msg.includes(`「${t}」`));
  ok('先飞再圈、收掉圈再移：不报', !of('甲').length && !of('丁').length, det.map((i) => i.msg.slice(0, 60)).join(' | '));
  ok('圈好以后目标挪走：报没套住目标', of('乙').some((i) => i.t >= 3 && /没套住目标/.test(i.msg)), of('乙').map((i) => i.msg.slice(0, 80)).join(' | '));
  ok('圈好以后目标消失：报圈还留着', of('丙').some((i) => i.t >= 3 && /已经看不见了/.test(i.msg)), of('丙').map((i) => i.msg.slice(0, 80)).join(' | '));
  const cut = issues.filter((i) => i.code === 'element_cut').map((i) => i.msg);
  ok('被外层裁掉的格子不报半截出画，真的伸出画框的照报', !cut.some((m) => /#cell/.test(m)) && cut.length === 1, cut.map((m) => m.slice(0, 60)).join(' | '));

  // 作者自己用 tl.to 挪走整张卡片，再指卡片里的一格、从这一格搬字出去
  fs.writeFileSync(path.join(dir, 'scene.js'), `CM.scene('main', { from: 'A', to: 'A', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const box = (parent, id, x, y, w, h, text) => {
    const el = document.createElement('div');
    el.id = id;
    el.textContent = text;
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', fontSize: '40px', background: '#fff' });
    parent.appendChild(el);
    return el;
  };
  const card = box(cam, 'card', 200, 200, 400, 240, '');
  const cell = box(card, 'cell', 40, 120, 120, 60, '甲');
  const goal = box(cam, 'goal', 1400, 700, 420, 60, '填好以后 发给项目群');
  const cur = Props.cursor(cam, { x: 100, y: 900 });
  // 整行宽的块里只有几个字：划线只到字的两头；元素列表（NodeList）直接交给动作
  const wide = box(cam, 'wide', 100, 620, 800, 60, '四个字啊');
  S.strike(cam.querySelectorAll('#wide'), { at: 0.6 });
  // 从挪走之后的格子里展开
  const pop = box(cam, 'pop', 1300, 100, 300, 200, '开');
  tl.to(card, { x: 600, y: 100, duration: 0.5 }, 0.6);
  S.open(pop, cell, { at: 1.5, dur: 0.6, sfx: null });
  S.cursorTo(cur, cell, { at: 1.4, dur: 0.4 });
  S.carry(cell, goal, { at: 2.4, dur: 0.8, label: '填好以后发给项目群', sfx: null, landSfx: null });
  tl.to(card, { x: 0, y: 0, duration: 0.5 }, 4);
  const note = Props.note(cam, { x: 900, y: 860, text: '看得见', iconName: 'check' });
  note.style.opacity = '0';
  S.noteIn(note, { at: 2 });
});
CM.init({ beats: 'beats.json' });
`);
  const { page: pw, errors: ew } = await openProject(browser, srv.url);
  const midOf = (q) => pw.evaluate((x) => { const b = document.querySelector(x).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, l: b.left, t: b.top }; }, q);
  await seek(pw, 2);
  const st = await pw.evaluate(() => { const w = document.querySelector('.cm-strike').getBoundingClientRect(); return { w: w.width, l: w.left }; });
  ok('整行宽的块：划线只盖住字，不横跨整行', st.w > 150 && st.w < 190 && st.l < 100 && st.l > 80, JSON.stringify(st));
  await seek(pw, 1.52);
  const [cellP, popP] = [await midOf('#cell'), await midOf('#pop')];
  ok('S.open 从挪走之后的格子里长出来', Math.hypot(cellP.x - popP.x, cellP.y - popP.y) < 90, JSON.stringify([cellP, popP]));
  await seek(pw, 2);
  const [cellA, curA] = [await midOf('#cell'), await midOf('.p-cursor')];
  ok('卡片被作者挪走后，光标指到格子的新位置', ew.length === 0 && Math.hypot(cellA.x - curA.l, cellA.y - curA.t) < 12, `${ew.join('；')} ${JSON.stringify([cellA, curA])}`);
  await seek(pw, 2.5);
  const [cellB, carryB] = [await midOf('#cell'), await midOf('.cm-carry')];
  ok('S.carry 从格子的新位置起飞', Math.hypot(cellB.x - carryB.x, cellB.y - carryB.y) < 12, JSON.stringify([cellB, carryB]));
  await seek(pw, 3.2);
  ok('S.noteIn：整条被藏过，到时间也看得见', await pw.evaluate(() => getComputedStyle(document.querySelector('.p-note')).opacity === '1'));

  const brief = (await checkProject(srv.url)).issues.filter((i) => i.code === 'text_too_brief').map((i) => i.msg);
  ok('飞过去的小卡片和落点只差一个空格：不报停太短', !brief.some((m) => /填好以后/.test(m)), brief.join(' | '));

  // 内容只占一条：一排小卡片停几秒要提示，铺开的不提示
  const row = (h) => `CM.scene('main', { from: 'A', to: 'A', pre: 0.5, post: 1 }, (tl, S) => {
  for (let i = 0; i < 5; i++) {
    const el = document.createElement('div');
    el.textContent = '第' + (i + 1) + '份';
    Object.assign(el.style, { position: 'absolute', left: 200 + i * 310 + 'px', top: 465 - ${h} / 2 + 'px', width: '260px', height: '${h}px', fontSize: '40px', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.2)' });
    S.camera.appendChild(el);
  }
});
CM.init({ beats: 'beats.json' });
`;
  const sizeHint = (h) => {
    fs.writeFileSync(path.join(dir, 'scene.js'), row(h));
    return /看一眼大小：[\s\S]*（A）高只占/.test(spawnSync(process.execPath, [path.join(SKILL_ROOT, 'engine', 'cli', 'cm.mjs'), 'check', dir], { encoding: 'utf8' }).stdout);
  };
  ok('一排小东西只占一条：提示看一眼大小；占满的不提示', sizeHint(200) && !sizeHint(600));

  // 特写：另写一个场景
  fs.writeFileSync(path.join(dir, 'scene.js'), `CM.scene('main', { from: 'A', to: 'A', pre: 0.5, post: 1 }, (tl, S) => {
  const cam = S.camera;
  const box = (parent, id, x, y, w, h, text) => {
    const el = document.createElement('div');
    el.id = id;
    el.textContent = text;
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', fontSize: '40px', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.2)' });
    parent.appendChild(el);
    return el;
  };
  const stage = document.createElement('div'); // 只分组、自己不画东西
  cam.appendChild(stage);
  const card = box(stage, 'card', 760, 380, 400, 200, '主角');
  const cell = box(card, 'cell', 240, 120, 100, 50, '这');
  box(stage, 'half', 380, 380, 220, 200, '半截');
  box(stage, 'near', 860, 620, 200, 60, '挨着');
  box(stage, 'far', 60, 60, 160, 80, '远处');
  const label = document.createElement('div');
  label.id = 'label';
  label.textContent = '压在边上的字';
  Object.assign(label.style, { position: 'absolute', left: '1220px', top: '460px', fontSize: '40px', whiteSpace: 'nowrap' });
  stage.appendChild(label);
  const own = box(cam, 'own', 100, 700, 80, 50, '自');
  tl.to(own, { x: 300, y: -100, duration: 0.5 }, 0.6);
  S.fly(own, { x: 1500, y: 700 }, { at: 1.6, dur: 0.8, land: false, sfx: null });
  window.__bar = Props.timebar(cam, { x: 200, y: 760, w: 1500, blocks: [{ id: 'z', from: 50, to: 60, text: '尾' }] });
  window.__who = Props.person(stage, { x: 1180, y: 560, h: 260 });
  window.__end = S.closeup(cell, { frame: card, at: 1, dur: 0.6, until: 3 });
  S.closeup(cell, { at: 4.4, dur: 0.6, fill: 0.6, max: 5 });
  S.closeup(window.__bar.get('block:z'), { at: 6, dur: 0.4 });
});
CM.init({ beats: 'beats.json' });
`);
  const p2 = await openProject(browser, srv.url);
  ok('特写：页面没有报错', p2.errors.length === 0, p2.errors.join('；'));
  const look = async (t) => {
    await seek(p2.page, t);
    return p2.page.evaluate(() => {
      const o = {};
      for (const id of ['card', 'cell', 'half', 'near', 'far', 'label']) {
        const e = document.getElementById(id);
        const q = e.getBoundingClientRect();
        o[id] = { l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width, f: getComputedStyle(e).filter };
      }
      return o;
    });
  };
  // 自己移动过再飞：用布局坐标量，不受镜头影响
  const own = async (t) => { await seek(p2.page, t); return p2.page.evaluate(() => { const e = document.getElementById('own'); return { x: 100 + gsap.getProperty(e, 'x'), y: 700 + gsap.getProperty(e, 'y') }; }); };
  const [o1, o2, o3] = [await own(1.5), await own(1.62), await own(2.6)];
  ok('自己移动过再飞：起飞那一刻不跳', Math.abs(o1.x - 400) < 1 && Math.abs(o2.x - o1.x) < 12 && Math.abs(o2.y - o1.y) < 12, JSON.stringify([o1, o2]));
  ok('自己移动过再飞：中心落在目标点上', Math.abs(o3.x + 40 - 1500) < 1 && Math.abs(o3.y + 25 - 700) < 1, JSON.stringify(o3));
  const s0 = await look(0.5);
  const s1 = await look(2.4);
  ok('特写：整张卡片约占画面一半宽，完整落在字幕带以上', Math.abs(s1.card.w - 960) < 20 && s1.card.t >= 54 && s1.card.b <= 930 && Math.abs((s1.card.l + s1.card.r) / 2 - 960) < 3, JSON.stringify(s1.card));
  ok('特写：露半截的卡片和字收走，挨着的留着，画外的不动', s1.half.f === 'opacity(0)' && s1.label.f === 'opacity(0)' && !/opacity\(0\)/.test(s1.near.f + s1.far.f), JSON.stringify([s1.half.f, s1.label.f, s1.near.f, s1.far.f]));
  const who = await p2.page.evaluate(() => ({ self: getComputedStyle(window.__who).filter, parts: [...window.__who.querySelectorAll('*')].filter((e) => getComputedStyle(e).filter.includes('opacity')).length }));
  ok('特写：露半截的人物整个收走，不拆开收', who.self === 'opacity(0)' && who.parts === 0, JSON.stringify(who));
  const s2 = await look(4.2);
  ok('拉回全景：大小复原，收走的放回来', Math.abs(s2.card.w - s0.card.w) < 1 && s2.half.f !== 'opacity(0)' && s2.label.f !== 'opacity(0)', JSON.stringify([s2.card.w, s2.half.f]));
  const s3 = await look(5.6);
  ok('拍卡片里的一小处：放大到 max 为止，卡片伸出画框', Math.abs(s3.cell.w - 500) < 5 && s3.card.l < 0, JSON.stringify([s3.cell.w, s3.card.l]));
  await seek(p2.page, 6.8);
  const track = await p2.page.evaluate(() => [...window.__bar.children].map((e) => getComputedStyle(e).filter).join());
  ok('拍道具里的一块：这件道具的其他部分留着', !/opacity\(0\)/.test(track), track);
  const c2 = (await checkProject(srv.url)).issues.filter((i) => /element_cut|out_of_frame/.test(i.code));
  ok('特写里被拍的卡片伸出画框、邻居收走：机检不报被切掉', c2.length === 0, c2.map((i) => `${i.t}s ${i.msg.slice(0, 60)}`).join(' | '));

  // 字幕条压住卡片：底边看得见的报；底边出画的大窗口、滚动区裁掉的、写了理由的不报
  fs.writeFileSync(path.join(dir, 'beats.json'), JSON.stringify({ beats: [{ id: 'A', text: '第一句把卡片放低一点', dur: 3 }, { id: 'B', text: '第二句换成一个大窗口', dur: 3 }] }));
  fs.writeFileSync(path.join(dir, 'scene.js'), `CM.scene('main', { from: 'A', to: 'B', pre: 0.5, post: 1 }, (tl, S) => {
  const box = (parent, id, x, y, w, h) => {
    const el = document.createElement('div');
    el.id = id;
    Object.assign(el.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', background: '#fff', border: '2px solid #888' });
    parent.appendChild(el);
    return el;
  };
  const show = (el, a, b) => { gsap.set(el, { autoAlpha: 0 }); tl.set(el, { autoAlpha: 1 }, a); tl.set(el, { autoAlpha: 0 }, b); };
  const A = [S.t('A'), S.t('A.end')];
  const B = [S.t('B'), S.t('B.end')];
  show(box(S.camera, 'low', 700, 800, 500, 220), ...A);
  const told = box(S.camera, 'told', 760, 780, 380, 250);
  show(told, ...A);
  S.allow('box_under_subtitle', { el: told }, 'A 句有意让字幕浮在上面');
  const win = box(S.camera, 'win', 300, 100, 1300, 1000);
  box(win, 'inner', 300, 760, 700, 120);
  show(win, ...B);
  const list = box(S.camera, 'list', 400, 200, 1100, 500);
  list.style.overflow = 'hidden';
  box(list, 'row', 300, 700, 500, 120);
  show(list, ...B);
  // 脸：甲被卡片挡住要报；乙的卡片在胸口不报；丙写了理由
  const [p1, p2, p3] = [0, 1, 2].map((k) => Props.person(S.camera, { x: 60 + k * 1500 / 2, y: 90, h: 300 }));
  [p1, p2, p3].forEach((p, k) => { p.id = 'p' + (k + 1); show(p, ...A); });
  show(box(S.camera, 'c1', 120, 180, 180, 80), ...A);
  show(box(S.camera, 'c2', 860, 310, 180, 60), ...A);
  show(box(S.camera, 'c3', 1620, 180, 180, 80), ...A);
  S.allow('face_covered', { el: p3 }, 'A 句文件把人埋住，表达忙');
  // 小卡片上盖章：自动缩小或骑在边上，不压字
  const rw = box(S.camera, 'rw', 760, 620, 300, 60);
  rw.textContent = '活动当天';
  show(rw, ...A);
  S.rewrite(rw, '周五十八点', { at: S.t('A') + 1 });
  // 同一处改两次；底色从透明变浅蓝
  const twice = box(S.camera, 'twice', 300, 620, 300, 60);
  twice.textContent = '未写';
  show(twice, ...A);
  S.rewrite(twice, '活动当天', { at: S.t('A') + 0.2, strike: false });
  S.rewrite(twice, '周五', { at: S.t('A') + 1.4 });
  const hl = document.createElement('div');
  hl.id = 'hl';
  hl.style.cssText = 'position:absolute;left:300px;top:560px;width:300px;height:40px';
  S.camera.appendChild(hl);
  tl.to(hl, { backgroundColor: 'rgba(227,238,255,0.8)', duration: 0.4, ease: 'none' }, S.t('A') + 0.5);
  tl.to(hl, { backgroundColor: 'transparent', duration: 0.4, ease: 'none' }, S.t('A') + 1.5);
  const small = box(S.camera, 'small', 800, 480, 240, 90);
  small.textContent = '周五上线';
  small.style.fontSize = '40px';
  show(small, ...A);
  S.stamp(small, '已拍板', { at: S.t('A') + 0.4, tone: 'good' });
});
CM.init({ beats: 'beats.json' });
`);
  const c3 = await checkProject(srv.url);
  const low = c3.issues.filter((i) => i.code === 'box_under_subtitle');
  ok('字幕条压住卡片：只报底边看得见的那张，一条', low.length === 1 && /#low/.test(low[0].msg), low.map((i) => i.msg.slice(0, 60)).join(' | '));
  // 改写：新旧字不同时看得见
  const p3 = await openProject(browser, srv.url);
  const both = [];
  for (let t = 1.5; t < 2.6; t += 1 / 60) {
    await seek(p3.page, t);
    const [o, n] = await p3.page.evaluate(() => ['old', 'new'].map((k) => parseFloat(getComputedStyle(document.querySelector('#rw .cm-rw-' + k)).opacity)));
    if (o > 0.15 && n > 0.15) both.push(t.toFixed(2));
  }
  ok('改写：新旧字不会同时看得见', both.length === 0, both.join('、'));
  const probe2 = (t) => seek(p3.page, t).then(() => p3.page.evaluate(() => {
    const kids = [...document.querySelectorAll('#twice > *')].map((e) => ({ x: Math.round(e.getBoundingClientRect().left), o: +getComputedStyle(e).opacity, s: e.textContent }));
    return { kids, bg: getComputedStyle(document.getElementById('hl')).backgroundColor };
  }));
  const t0 = p3.info.beats.find((b) => b.id === 'A').start; // A 句开始的全片时间
  const q1 = await probe2(t0 + 1.35);
  const q2 = await probe2(t0 + 2.6);
  ok('同一处改两次：三层左边对齐', new Set(q1.kids.map((k) => k.x)).size === 1 && q1.kids.length === 3, JSON.stringify(q1.kids));
  ok('同一处改两次：先后只露出当时那一个', q1.kids.filter((k) => k.o > 0.5).map((k) => k.s).join() === '活动当天' && q2.kids.filter((k) => k.o > 0.5).map((k) => k.s).join() === '周五', JSON.stringify([q1.kids, q2.kids]));
  const b1 = (await probe2(t0 + 0.7)).bg;
  const b2 = (await probe2(t0 + 1.7)).bg;
  const b3 = (await probe2(t0 + 2.2)).bg;
  ok('底色从透明变浅、再变透明：中途不发灰', /^rgba\(227, 238, 255, 0\.4/.test(b1) && /^rgba\(227, 238, 255, 0\.[34]/.test(b2) && /, 0\)$/.test(b3), [b1, b2, b3].join(' | '));
  const face = c3.issues.filter((i) => i.code === 'face_covered');
  ok('脸被挡住：只报挡住五官的那个人', face.length === 1 && /#p1/.test(face[0].msg), face.map((i) => i.msg.slice(0, 80)).join(' | '));
  ok('脸被挡住：写了理由的列进放行', JSON.stringify(c3.allowed).includes('文件把人埋住'));
  const pressed = c3.issues.filter((i) => /label_overlap|text_covered|text_on_text/.test(i.code) && /已拍板|周五上线/.test(i.msg));
  ok('小卡片盖章：不压字', pressed.length === 0, pressed.map((i) => i.msg.slice(0, 90)).join(' | '));
  ok('字幕条压住卡片：写了理由的列进放行', JSON.stringify(c3.allowed ?? []).includes('有意让字幕浮在上面'), JSON.stringify(c3.allowed ?? null).slice(0, 200));
} finally {
  if (browser) await browser.close();
  if (srv) await srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
done();
