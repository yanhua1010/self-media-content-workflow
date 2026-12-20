// 极简 SVG 折线图：单序列、横向网格、首尾和极值标注。返回字符串，悬停用原生 <title>。
import { fmtNum } from './data.js';

export function lineChart(points, { width = 720, height = 220, label = '', format = fmtNum } = {}) {
  const pad = { t: 12, r: 12, b: 24, l: 44 };
  const vals = points.map((p) => p.value).filter((v) => v !== null && v !== undefined);
  if (!vals.length) return `<div class="chart-empty">这段时间还没有${label}数据</div>`;
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min = Math.max(0, min - 1); max += 1; }
  // 取整的刻度：1/2/5 × 10^n
  const raw = (max - min) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  min = Math.max(0, Math.floor(min / step) * step);
  max = Math.ceil(max / step) * step;
  if (max === min) max = min + step;
  const w = width - pad.l - pad.r, h = height - pad.t - pad.b;
  const x = (i) => pad.l + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v) => pad.t + h - ((v - min) / (max - min)) * h;
  const ticks = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(t);
  let d = '', pen = false;
  points.forEach((p, i) => {
    if (p.value === null || p.value === undefined) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    pen = true;
  });
  const first = points.findIndex((p) => p.value != null);
  const area = d && first >= 0 ? `${d}L${x(points.length - 1).toFixed(1)},${pad.t + h}L${x(first).toFixed(1)},${pad.t + h}Z` : '';
  const labelEvery = Math.ceil(points.length / 6);
  const xLabels = points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1) && !(i !== points.length - 1 && points.length - 1 - i < labelEvery / 2)
    ? `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${p.date.slice(5)}</text>` : '').join('');
  const dots = points.map((p, i) => (p.value == null ? '' : `<g class="pt"><rect x="${x(i) - w / points.length / 2}" y="${pad.t}" width="${w / points.length}" height="${h}" fill="transparent"/><circle cx="${x(i)}" cy="${y(p.value)}" r="3"/><title>${p.date}　${format(p.value)}</title></g>`)).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}趋势">
    ${ticks.map((t) => `<line class="grid" x1="${pad.l}" x2="${width - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="ytick" x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end">${format(Math.round(t))}</text>`).join('')}
    ${area ? `<path class="area" d="${area}"/>` : ''}<path class="line" d="${d}"/>
    <g class="xtick">${xLabels}</g>${dots}
  </svg>`;
}
