// 把 runtime/icons/*.svg 打包成 runtime/icons.js（window.CM_ICONS），道具和模板按名字取图标
// 图标来自 Lucide（ISC 许可，见 runtime/icons/LICENSE-lucide.txt）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../runtime/icons');
const map = {};
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svg')).sort()) {
  const svg = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\s*\n\s*/g, ' ').replace(/>\s+</g, '><').trim();
  map[f.replace(/\.svg$/, '')] = svg;
}
const out = `// 自动生成：node engine/cli/build-icons.mjs\nwindow.CM_ICONS = ${JSON.stringify(map, null, 0)};\nwindow.icon = (name) => '<span class="p-icon">' + (window.CM_ICONS[name] || '') + '</span>';\n`;
fs.writeFileSync(path.join(dir, '../icons.js'), out);
console.log('图标', Object.keys(map).length, '个 →', path.join(dir, '../icons.js'));
