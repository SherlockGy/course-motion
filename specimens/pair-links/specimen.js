/*
 * 标本：两边逐行连上（pair-links）
 *
 * 亮点：两件东西并排，这一拍用不着的部分退暗，左边每一行和右边对应的一行一对一对连上。
 *       “这一条对应那一条”不用写字说明，线就是说明。
 *
 * 角色：
 *   left, right          并排的两件东西（线从它们相对的两条边出入：左边那件的右边、右边那件的左边）
 *   leftRows, rightRows  两边一一对应的行
 *   dim                  这一拍退暗的元素（可选：标题、请求这类不用看的）
 * 选项：
 *   at       第一条线开始画；之后每条间隔 stagger（默认 0.15 秒）
 *   tone     线和底色的颜色（默认 'good'）。也可以按行给一个数组，例如逐条核对时对不上的那一行用 'bad'：
 *            ['bad', 'good', 'good']
 *   ends     两端的样子（默认 ['dot', 'dot']；有方向时用 ['none', 'arrow']）
 *   route    'straight'（默认，两边对应行同高时）/ 'curve'（不同高时）/ 'elbow'（直角折线）
 *   dimTo    退暗到多少（默认 0.25）
 *   markRows 每连上一条，两头的两行同时刷一道浅底（默认 true；传 false 只画线）。线很细，只画线时画面变化太小
 * 返回 { end, links }：end 是最后一条线画完的时间，links 是连线元素数组（之后可以 S.vanish）
 *
 * 两边对应行要尽量同高：直线最清楚。不同高时用 'curve'；S.connect 会拦住急转弯、走回头路这些画法并报错
 *
 * 例：
 *   Specimens.pairLinks(S, { left: prompt, right: doc, leftRows: lines, rightRows: fields, dim: [request] },
 *     { at: T('L05@越具体') });
 */
Specimens.pairLinks = function (S, { left, right, leftRows, rightRows, dim = null } = {}, { at, stagger = 0.15, tone = 'good', ends = ['dot', 'dot'], route = 'straight', dimTo = 0.25, markRows = true } = {}) {
  const U = Specimens.util;
  U.need('pairLinks', { left, right }, { left: '左边那件东西', right: '右边那件东西' }, 'element');
  U.need('pairLinks', { leftRows, rightRows }, { leftRows: '左边的行', rightRows: '右边的行' }, 'elements');
  U.need('pairLinks', { at }, { at: '开始连线的时间' }, 'time');
  U.sameLength('pairLinks', leftRows, 'leftRows', rightRows, 'rightRows');
  // tone 可以按行给：数组时条数要和行数一样
  if (Array.isArray(tone)) U.sameLength('pairLinks', leftRows, 'leftRows', tone, 'tone');
  const toneOf = (i) => (Array.isArray(tone) ? tone[i] : tone);

  // 不用看的先退暗
  if (dim) S.tl.to(S.$$(dim), { opacity: dimTo, duration: 0.5, ease: 'power1.inOut' }, Math.max(0, at - 0.4));

  // 一对一对连上：线从左边那件的右边（和第 i 行同高）连到右边那件的左边（和第 i 行同高）
  const links = [];
  let end = at;
  leftRows.forEach((row, i) => {
    const t = at + i * stagger;
    links.push(S.connect({ el: left, side: 'right', align: row }, { el: right, side: 'left', align: rightRows[i] }, {
      at: t, dur: 0.45, ends, tone: toneOf(i), route, gap: 16,
    }));
    end = t + 0.45;

    // 两头的两行同时刷底色：刷在行里的值上（Props.doc 的行），没有值就刷整行
    if (markRows) {
      const val = (r) => r.querySelector('[data-part^="value:"]') || r;
      S.mark([val(row), val(rightRows[i])], { at: t + 0.3, tone: toneOf(i) });
      end = Math.max(end, t + 0.72);
    }
  });
  S.cue(at, 'connect');
  return { end, links };
};
