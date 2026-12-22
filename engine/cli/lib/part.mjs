// --only：只看其中几句台词（先做一小块时用）。cm check、sheet、render、desk 共用

/**
 * “只看这几句”：'L03-L04'、'L03–L04'、'L03 到 L04'、'L03' → { from, to, ids, label }
 * 从第一句开口（是全片第一句就从头）看到最后一句之后、下一句开口之前（是最后一句就到结尾）
 */
export function beatRange(info, text) {
  const ids = info.beats.map((b) => b.id);
  const m = /^\s*([A-Za-z0-9_]+)\s*(?:(?:[-–—~～]|到|至)\s*([A-Za-z0-9_]+)\s*)?$/.exec(String(text === true ? '' : text ?? ''));
  const find = (x) => ids.findIndex((id) => id.toUpperCase() === x.toUpperCase());
  const a = m ? find(m[1]) : -1;
  const b = m ? find(m[2] || m[1]) : -1;
  if (a < 0 || b < a) throw new Error(`--only 要写台词编号，例如 --only L03-L04 或 --only L03；这个工程有：${ids.join('、')}`);
  return {
    from: a === 0 ? 0 : info.beats[a].start,
    to: b === ids.length - 1 ? info.duration : info.beats[b + 1].start,
    ids: ids.slice(a, b + 1),
    label: a === b ? ids[a] : `${ids[a]}-${ids[b]}`,
  };
}
