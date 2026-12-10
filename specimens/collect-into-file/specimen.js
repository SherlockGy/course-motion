/*
 * 标本：摘出要点，装进一份文件（collect-into-file）
 *
 * 亮点：要点先在原处刷绿（“就是这几句”）；文件从一个文件图标里长出来；要点一条条从原处飞进文件里对应的行；
 *       光带扫一遍、盖“已确认”；需要时文件再收回图标。观众看到的是“文件里的每一句都从哪来”。
 *
 * 角色：
 *   sources  要点数组：原处的那几句（最好在道具文字里用 {{名字:文字}} 标出来再取）
 *   file     装要点的文件（通常是 Props.doc）。它的行内容要和 sources 一字不差：建一份时从 sources[i].textContent 取
 *   slots    文件里接收每条要点的元素，和 sources 一一对应（例如 file.get('value:a1')）
 *   from     文件从哪里长出来、最后收回哪里（可选：消息里的文件、附件图标、文件卡片）。不给就原地淡入，也不能收回
 * 选项：
 *   markAt   要点刷绿的时间：一个数（依次间隔 0.15 秒）或数组（和 sources 一一对应，念到哪句刷哪句）
 *   openAt   文件长出来的时间。至少等第一条要点刷完
 *   confirm  { text, at }：飞完后光带扫一遍、弹出徽章（可选，例如 '已确认'）。at 是念到“确认”的时间，至少等扫完
 *   closeAt  文件收回 from 的时间（可选，要有 from）。徽章至少停 1.25 秒才收
 *   tone     要点刷的颜色和飞行卡片的颜色（默认 'good'）
 * 返回 { end, landed, closeEnd }：landed 是最后一条落地的时间，closeEnd 是收回完成的时间（没收回时为 null）
 *
 * 例：
 *   Specimens.collectIntoFile(S, { sources: ['a1','a2','a3'].map((p) => notes.get(p)), file: todo,
 *     slots: ['a1','a2','a3'].map((p) => todo.get('value:' + p)), from: chip },
 *     { markAt: T('L01@三句'), openAt: T('L02@整理成'), confirm: { text: '已确认', at: T('L03@确认') } });
 */
Specimens.collectIntoFile = function (S, { sources, file, slots, from = null } = {}, { markAt, openAt, confirm = null, closeAt = null, tone = 'good' } = {}) {
  const U = Specimens.util;
  U.need('collectIntoFile', { sources, slots }, { sources: '原处的要点', slots: '文件里接收的位置' }, 'elements');
  U.need('collectIntoFile', { file }, { file: '装要点的文件' }, 'element');
  U.need('collectIntoFile', { openAt }, { openAt: '文件长出来的时间' }, 'time');
  U.sameLength('collectIntoFile', sources, 'sources', slots, 'slots');
  if (markAt == null) throw new Error('[Specimens.collectIntoFile] 缺少「markAt」：要点刷绿的时间（一个数或数组）');
  if (Array.isArray(markAt)) U.sameLength('collectIntoFile', sources, 'sources', markAt, 'markAt');
  if (closeAt != null && !from) throw new Error('[Specimens.collectIntoFile] 要收回时需要「from」：文件收回到哪里');

  // 1. 要点在原处刷绿
  let firstMarked = Infinity;
  sources.forEach((el, i) => {
    const at = Array.isArray(markAt) ? markAt[i] : markAt + i * 0.15;
    firstMarked = Math.min(firstMarked, S.mark(el, { at, tone }));
  });

  // 2. 文件长出来：从图标里等比长到原位；没有图标就原地淡入
  const oAt = Math.max(openAt, firstMarked);
  const openEnd = from ? S.open(file, from, { at: oAt }) : (S.appear(file, { at: oAt, dur: 0.5, sfx: 'pop' }), oAt + 0.5);

  // 3. 要点一条条飞进去：文件快长好时第一条起飞，间隔 0.2 秒；只有第一条带呼的一声，免得音效挤成一串
  let landed = openEnd;
  sources.forEach((el, i) => {
    landed = S.carry(el, slots[i], { at: openEnd - 0.2 + i * 0.2, dur: 0.65, tone, sfx: i ? null : 'whoosh' });
  });
  let end = landed;

  // 4. 扫一遍、确认
  let okAt = null;
  if (confirm) {
    const scanEnd = S.scan(file, { at: landed + 0.05, dur: 0.7 });
    okAt = Math.max(confirm.at ?? scanEnd - 0.1, scanEnd - 0.1);
    S.badge(file, confirm.text, { at: okAt, iconName: 'check', place: 'tr' });
    end = okAt + 0.5;
  }

  // 5. 收回图标：徽章至少停 1.25 秒（三个字读完约 1.1 秒，收回时先淡出）
  let closeEnd = null;
  if (closeAt != null) {
    const cAt = Math.max(closeAt, (okAt ?? landed) + 1.25);
    closeEnd = S.close(file, from, { at: cAt });
    S.mark(from, { at: cAt + 0.4, tone });
    end = Math.max(end, closeEnd);
  }
  return { end, landed, closeEnd };
};
