// 动效库索引：从 specimens/*/meta.json（标本）和 templates/*/meta.json（组合示例）读出条目，供 cm lib 列出、筛选、看详情。
// 索引只有一处来源：各目录里的 meta.json。这里不手抄任何条目。
import fs from 'node:fs';
import path from 'node:path';
import { SKILL_ROOT } from './server.mjs';

const logPrefix = '[cm lib 动效库索引]';

// 读一个目录下所有条目的 meta.json；读不出的条目报出来，不悄悄跳过
function readKind(dirName, kind, sourceSub) {
  const root = path.join(SKILL_ROOT, dirName);
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const id of fs.readdirSync(root).sort()) {
    if (id.startsWith('_') || id.startsWith('.')) continue;
    const metaFile = path.join(root, id, 'meta.json');
    if (!fs.existsSync(metaFile)) continue;
    let m;
    try {
      m = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    } catch (e) {
      console.error(`${logPrefix} 读不出 ${path.relative(SKILL_ROOT, metaFile)}：${e.message}`);
      continue;
    }
    out.push({
      ...m,
      id: m.id || id,
      kind: m.kind || kind,
      dir: path.join(root, id),
      project: path.join(root, id, sourceSub),
    });
  }
  return out;
}

export function loadLibrary() {
  return [...readKind('specimens', 'specimen', 'demo'), ...readKind('templates', 'template', 'project')];
}

const KIND_NAME = { specimen: '标本', template: '组合示例' };
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** 道具说明：props/office.js 里每个道具上面那段注释（去掉星号），按道具名给出 */
export function readPropDocs() {
  const file = path.join(SKILL_ROOT, 'props', 'office.js');
  const src = fs.readFileSync(file, 'utf8');
  const docs = {};
  const re = /\/\*\*([\s\S]*?)\*\/\s*\n\s{4}([a-z]\w*)\(/g;
  let m;
  while ((m = re.exec(src))) {
    docs[m[2]] = m[1].split('\n').map((l) => l.replace(/^\s*\*\s?/, '').trimEnd()).join('\n').trim();
  }
  return { file, docs };
}

/**
 * 载体词：meta.json 的 carriers 写道具名（Props.win 的 win），制作时直接对应要用的道具；any 表示哪种载体都能用
 * 返回 道具名 → 中文名（说明注释第一句：“对话窗口（内部 AI 助手里的一个会话）……” → “对话窗口”）
 * part 是取部位的工具，不是载体
 */
export function carrierNames() {
  const { docs } = readPropDocs();
  return Object.fromEntries(Object.entries(docs).filter(([k]) => k !== 'part').map(([k, d]) => [k, (d.split('\n')[0].split(/[：（。(:]/)[0] || k).trim()]));
}

/** 载体词给人看的写法：“对话窗口（win）”；any 写成“任意载体” */
export function carrierLabel(c, names = carrierNames()) {
  if (c === 'any') return '任意载体';
  return names[c] ? `${names[c]}（${c}）` : c;
}

// 筛选：--kind、--shape、--carrier（道具名或中文名都认，例如 win、对话窗口、窗口；写 any 的任何载体都算）、--q（在标题、亮点、台词信号、适用场景、形状里找）
export function filterLibrary(items, { kind, shape, carrier, q } = {}) {
  const names = carrier ? carrierNames() : {};
  return items.filter((it) => {
    if (kind && it.kind !== kind) return false;
    if (shape && !arr(it.shapes).some((s) => s.includes(shape))) return false;
    if (carrier) {
      const cs = arr(it.carriers);
      if (!cs.includes('any') && !cs.some((c) => c.includes(carrier) || (names[c] || '').includes(carrier))) return false;
    }
    if (q) {
      const hay = [it.id, it.title, it.idea, it.tone, ...arr(it.signals), ...arr(it.fits), ...arr(it.shapes)].join(' ');
      // 空格、顿号、逗号隔开的几个词，命中一个就算
      const words = String(q).split(/[\s,，、]+/).filter(Boolean);
      if (words.length && !words.some((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

const rel = (p) => path.relative(process.cwd(), p) || '.';

export function printList(items, filters) {
  const shown = filterLibrary(items, filters);
  const fdesc = Object.entries(filters).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('，');
  console.log(`动效库：标本 ${items.filter((i) => i.kind === 'specimen').length} 个，组合示例 ${items.filter((i) => i.kind === 'template').length} 个${fdesc ? `；筛选 ${fdesc}，命中 ${shown.length} 个` : ''}\n`);
  // 不带筛选时列出现有的形状词和载体词，筛选时照着用
  if (!fdesc) {
    const uniq = (k) => [...new Set(items.flatMap((i) => arr(i[k])))].filter((v) => v !== 'any');
    const names = carrierNames();
    console.log(`形状词：${uniq('shapes').join('、')}（--shape 写其中一段就行，例如 --shape 边界）`);
    console.log(`载体词：${uniq('carriers').map((c) => carrierLabel(c, names)).join('、')}（--carrier 写道具名或中文名都行，例如 --carrier 对话窗口；写“任意载体”的，按任何载体筛都会列出）\n`);
  }
  if (!shown.length) {
    // 库不大：直接把全部条目各一行列出来，不用一个词一个词地试
    console.log('没有命中。库里一共就这些，按演法挑，不看题材（换载体也能用）；都不合适就走“原创”：用动作自己搭');
    for (const it of items) console.log(`  ${it.id.padEnd(20)} ${it.title}`);
    return;
  }
  const names = carrierNames();
  for (const kind of ['specimen', 'template']) {
    const group = shown.filter((i) => i.kind === kind);
    if (!group.length) continue;
    console.log(kind === 'specimen'
      ? '【标本】一个亮点的完整演法，几秒长，换载体也能用。直接调用 / 复制改 / 只看思路'
      : '【组合示例】整段示范：看几个动作、标本怎么在一件载体上接成一段');
    for (const it of group) {
      const shapes = arr(it.shapes).join('、');
      const carriers = arr(it.carriers).map((c) => carrierLabel(c, names)).join('、');
      const dur = it.kind === 'template' ? (it.duration ? `${it.duration} 秒` : '') : it.duration || '';
      console.log(`  ${it.id.padEnd(20)} ${it.title}`);
      console.log(`  ${''.padEnd(20)} 形状：${shapes || '—'}｜载体：${carriers || '—'}${dur ? `｜时长：${dur}` : ''}`);
      if (it.idea) console.log(`  ${''.padEnd(20)} 亮点：${it.idea}`);
      if (it.signals) console.log(`  ${''.padEnd(20)} 台词信号：${arr(it.signals).join(' / ')}`);
      console.log('');
    }
  }
  console.log('看详情（角色、调用写法、适用与不适用、样片位置）：cm lib <id>');
}

export function printDetail(items, id) {
  const it = items.find((i) => i.id === id);
  if (!it) {
    console.error(`${logPrefix} 没有「${id}」。现有：${items.map((i) => i.id).join('、')}`);
    process.exit(1);
  }
  const file = (name) => (name ? path.join(it.dir, name) : null);
  const exists = (p) => p && fs.existsSync(p);
  console.log(`${it.id}（${KIND_NAME[it.kind] || it.kind}）：${it.title}`);
  if (it.idea) console.log(`\n亮点：${it.idea}`);
  if (it.tone) console.log(`\n语气：${it.tone}`);
  console.log(`\n形状：${arr(it.shapes).join('、') || '—'}`);
  const names = carrierNames();
  console.log(`载体：${arr(it.carriers).map((c) => carrierLabel(c, names)).join('、') || '—'}`);
  if (it.needs) console.log(`载体上要有：${it.needs}`);
  if (it.signals) console.log(`台词信号：${arr(it.signals).join(' / ')}`);
  if (it.duration) console.log(`时长：${it.kind === 'template' ? it.duration + ' 秒' : it.duration}`);
  if (it.fits) { console.log('\n适合：'); arr(it.fits).forEach((f) => console.log(`  - ${f}`)); }
  if (it.not_fits) { console.log('\n不适合：'); arr(it.not_fits).forEach((f) => console.log(`  - ${f}`)); }
  if (it.assets_needed) console.log(`\n外部资产：${it.assets_needed}`);

  console.log('\n怎么用：');
  if (it.kind === 'specimen') {
    console.log(`  原样参考：在自己的 scene.js 里直接调用（工程 index.html 已引入 /cm/specimens/all.js）`);
    console.log(`    ${it.call}`);
    console.log(`    角色、选项和例子写在 ${rel(file('specimen.js'))} 的开头注释里，先读它`);
    console.log(`  参考修改：把 ${rel(file('specimen.js'))} 里的函数复制进自己的 scene.js，改个名字再改`);
    console.log(`  只看思路：看样片和帧条，自己用动作搭`);
    console.log(`  示范工程：${rel(it.project)}（整个复制出来改：cm new <新工程目录> --from ${it.id}）`);
  } else {
    console.log(`  复制出来改：cm new <新工程目录> --from ${it.id}，再按 ${rel(path.join(it.project, 'scene.js'))} 开头注释的“改编方式”改`);
  }

  const pv = [['样片', file(it.preview || 'preview.mp4')], ['帧条', file(it.sheet || 'preview-sheet.png')], ['关键帧', file(it.key || 'preview-key.png')]];
  console.log('\n样片：');
  for (const [name, p] of pv) console.log(`  ${name}：${exists(p) ? rel(p) : '（还没有）'}`);
}

// cm new --from：按 id 找到要复制的工程目录（标本的 demo/ 或模板的 project/）
export function projectSource(items, id) {
  const it = items.find((i) => i.id === id);
  if (!it || !fs.existsSync(it.project)) return null;
  return it.project;
}
