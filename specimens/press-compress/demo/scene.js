/*
 * 标本示范：压板压下来，压扁一层、压碎一条（press-compress）
 *
 * 载体：一块“共享盘”面板（几行样式搭的容器，见 style.css），文件一行行摞在底部
 * 呈现：
 *   D1 新文件一份份放进来（橙色），已用 96%
 *   D2 念“自动压缩”时压板落下、整摞压扁，用量降下来；念“概要”时两份旧文件合成一条摘要
 *   D3 念到“盖章”时镜头推近压扁的那一摞（标本默认推近），念“看不清”时盖章合同那一条裂开、标“看不清了”
 * 换内容：改 CONFIG。rows 从上到下；kind 'new' 是新放进来的（橙色），'key' 是会被压碎的那条（蓝色），'old' 会合成摘要
 * 行里只写文件名：压板落下那一刻，整摞的字加上压板标签要在 40 字以内
 */

const CONFIG = {
  title: '共享盘', used: '已用 96%', usedAfter: '已用 58%',
  rows: [
    { text: '设计稿', icon: 'file-text', kind: 'new' },
    { text: '报价单', icon: 'file-spreadsheet', kind: 'new' },
    { text: '盖章合同', icon: 'file-lock', kind: 'key' },
    { text: '会议纪要', icon: 'file-text', kind: 'old' },
    { text: '旧方案', icon: 'file-text', kind: 'old' },
  ],
  label: '自动压缩',
  loseText: '看不清了',
  summary: '旧文件：只剩一行概要',
};

// 全景坐标：面板竖着放在中间，下沿在字幕带以上
const L = { x: 560, y: 70, w: 800, h: 840 };

CM.scene('main', { from: 'D1', to: 'D3', pre: 0.6, post: 1.2 }, (tl, S) => {
  const cam = S.camera;
  const T = S.t;

  const drive = document.createElement('div');
  drive.className = 'demo-drive';
  drive.innerHTML = `<div class="head">${window.icon('hard-drive')}<span>${CONFIG.title}</span><span class="used">${CONFIG.used}</span></div>`
    + `<div class="area">${CONFIG.rows.map((r) => `<div class="row is-${r.kind}">${window.icon(r.icon)}<span>${r.text}</span></div>`).join('')}</div>`;
  Object.assign(drive.style, { left: L.x + 'px', top: L.y + 'px', width: L.w + 'px', height: L.h + 'px' });
  cam.appendChild(drive);
  const area = drive.querySelector('.area');
  const rows = Array.from(area.querySelectorAll('.row'));
  const of = (kind) => rows.filter((_, i) => CONFIG.rows[i].kind === kind);

  // D1：面板和旧文件先在；念“新文件”时新的一份份放进来
  S.appear([drive], { at: 0.1, dur: 0.6, y: 30, sfx: 'paper' });
  S.appear(of('new').reverse(), { at: T('D1@新文件'), dur: 0.45, y: -30, stagger: 0.45, sfx: 'drop' });
  // 放文件到压板落下之间镜头缓慢推近面板，画面不停住
  Specimens.util.push(S, drive, { scale: 1.08, at: 0.6, dur: Math.max(1, T('D2@自动') - 0.6) });

  // 标本：压板落下压扁整摞；旧文件合成摘要；合同那条压碎
  const pc = Specimens.pressCompress(S, { box: area, items: rows, lose: of('key'), fold: of('old') }, {
    at: T('D2@自动'), label: CONFIG.label,
    foldAt: T('D2@概要'), summary: CONFIG.summary,
    loseAt: T('D3@看不清'), loseText: CONFIG.loseText,
    focusAt: T('D3@盖章'), // 念到“盖章的合同”时开始推近，念到“看不清”时裂开
  });

  // 压到底，用量降下来（压缩的目的）
  S.rewrite(drive.querySelector('.used'), CONFIG.usedAfter, { at: pc.pressed + 0.15, tone: 'good' });
});

CM.init({ beats: 'beats.json' });
