// 看板：账号 KPI、趋势、各平台卡片、近期内容表现。数据来自 /api/dashboard，聚合在 data.js。
import { PLATFORMS, PLATFORM_LIST } from '../platforms.js';
import { escapeHtml } from '../lib.js';
import { buildDashboard, sortRows, fmtNum, fmtPct, delta } from '../data.js';
import { lineChart } from '../chart.js';
import { syncX, api } from '../api.js';
import { $, toast, pdot, fmtDate } from '../ui.js';
import { openAccountForm, openContentEditor, openImport } from './forms.js';

const st = { days: 30, platform: 'all', metric: 'followers', sort: ['views', true], raw: null, loading: false, error: '' };
const METRICS = { followers: '粉丝', views: '阅读 / 曝光', posts: '发布数' };

function deltaTag(d, { pct = false, suffix = '' } = {}) {
  if (d === null || d === undefined || Number.isNaN(d)) return '<span class="delta">—</span>';
  if (d === 0) return '<span class="delta">持平</span>';
  const txt = pct ? `${(Math.abs(d) * 100).toFixed(1)} pt` : fmtNum(Math.abs(d));
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '↑' : '↓'} ${txt}${suffix}</span>`;
}

function kpis(t, days) {
  return `<div class="kpis">
    <div class="kpi"><span class="k-label">总粉丝</span><b>${fmtNum(t.followers)}</b>${deltaTag(t.followersDelta, { suffix: ` · ${days} 天` })}</div>
    <div class="kpi"><span class="k-label">发布数</span><b>${t.posts7}<small> / 7 天</small></b><span class="delta">${t.posts30} 条 / 30 天</span></div>
    <div class="kpi"><span class="k-label">阅读 / 曝光 · ${days} 天</span><b>${fmtNum(t.views)}</b>${deltaTag(delta(t.views, t.viewsPrev), { suffix: ' 环比' })}</div>
    <div class="kpi"><span class="k-label">互动率 · ${days} 天</span><b>${fmtPct(t.er)}</b>${deltaTag(delta(t.er, t.erPrev), { pct: true, suffix: ' 环比' })}</div>
  </div>`;
}

function platformCards(list) {
  if (!list.length) return '';
  return `<div class="pcards">${list.map((p) => {
    const meta = PLATFORMS[p.platform];
    const handles = p.accounts.map((a) => `@${escapeHtml(a.handle)}`).join('、') || '未录入账号';
    return `<div class="pcard">
      <div class="pc-head">${pdot(meta)}<b>${meta?.label || p.platform}</b><span class="pc-handle" title="${handles}">${handles}</span></div>
      <div class="pc-main"><b>${fmtNum(p.followers)}</b><span>粉丝</span>${deltaTag(p.followersDelta)}</div>
      <dl class="pc-grid">
        <div><dt>7 / 30 天发布</dt><dd>${p.posts7} / ${p.posts30}</dd></div>
        <div><dt>阅读</dt><dd>${fmtNum(p.views)}</dd></div>
        <div><dt>互动率</dt><dd>${fmtPct(p.er)}</dd></div>
      </dl>
    </div>`;
  }).join('')}</div>`;
}

function table(rows) {
  if (!rows.length) return '<div class="section"><div class="empty">这段时间没有已发布内容。去<a href="#/library">内容库</a>把发过的稿件标记为已发布，或导入 CSV。</div></div>';
  const [key, desc] = st.sort;
  const th = (k, label, cls = '') => `<th class="${cls} sortable" data-sort="${k}" aria-sort="${key === k ? (desc ? 'descending' : 'ascending') : 'none'}">${label}${key === k ? (desc ? ' ↓' : ' ↑') : ''}</th>`;
  return `<div class="table-wrap"><table class="table perf"><thead><tr>
    ${th('title', '标题')}<th>平台</th>${th('published_at', '发布时间')}${th('views', '阅读', 'num')}${th('interactions', '互动', 'num')}${th('er', '互动率', 'num')}
  </tr></thead><tbody>${sortRows(rows, key, desc).slice(0, 50).map((c) => `<tr data-id="${escapeHtml(c.id)}">
    <td class="t-main"><b>${escapeHtml(c.title || '（无标题）')}</b>${c.url ? `<a class="t-link" href="${escapeHtml(c.url)}" target="_blank" rel="noopener" data-stop>打开 ↗</a>` : ''}</td>
    <td><span class="t-plat">${pdot(PLATFORMS[c.platform])}${PLATFORMS[c.platform]?.label || c.platform}</span></td>
    <td class="t-time">${fmtDate(c.published_at)}</td>
    <td class="num">${fmtNum(c.views)}</td><td class="num">${fmtNum(c.interactions || null)}</td><td class="num">${fmtPct(c.er)}</td>
  </tr>`).join('')}</tbody></table></div>`;
}

function emptyState() {
  return `<div class="panel"><div class="empty-hero">
    <h2>还没有数据</h2>
    <p>看板只显示你录入或导入的真实数据：账号粉丝数、已发布内容的阅读和互动。三种方式开始：</p>
    <ol class="steps">
      <li><b>录入账号</b>：填平台、账号名和当前粉丝数，之后定期更新就有增长曲线。</li>
      <li><b>导入 CSV</b>：从各平台后台导出的数据整理成模板格式，一次导入历史内容和粉丝。</li>
      <li><b>在内容库标记已发布</b>：Wren 生成的稿件发出去后，填上链接和数据，自动进入看板。</li>
    </ol>
    <div class="inline"><button class="btn primary" data-act="add-account">录入账号</button><button class="btn" data-act="import">导入 CSV</button><button class="btn ghost" data-act="sample">先看看示例数据</button></div>
  </div></div>`;
}

function paint(root, ctx) {
  const body = $('[data-body]', root);
  if (st.error) { body.innerHTML = `<div class="alert"><span>${escapeHtml(st.error)}</span><button class="btn sm" data-act="reload">重试</button></div>`; return; }
  if (!st.raw) { body.innerHTML = '<div class="skeleton"><div class="sk-row"></div><div class="sk-row" style="height:240px"></div></div>'; return; }
  const d = buildDashboard(st.raw, { days: st.days, platform: st.platform });
  if (!d.hasData && st.platform === 'all') { body.innerHTML = emptyState(); return; }
  const points = d.series.map((s) => ({ date: s.date, value: s[st.metric] }));
  body.innerHTML = `
    ${d.hasSample ? '<div class="banner"><b>示例数据</b><span>当前看板包含示例账号和内容，仅用于演示，不代表真实表现。</span><button class="btn sm" data-act="clear-sample">清除示例数据</button></div>' : ''}
    ${kpis(d.totals, st.days)}
    <div class="panel">
      <div class="section">
        <div class="section-head"><h2>趋势</h2><span class="hint">${d.start} ~ ${d.end}</span>
          <span class="right"><span class="seg" data-seg="metric">${Object.entries(METRICS).map(([k, l]) => `<button data-v="${k}" aria-pressed="${st.metric === k}">${l}</button>`).join('')}</span></span>
        </div>
        ${lineChart(points, { label: METRICS[st.metric], width: Math.max(300, Math.round(body.clientWidth) - 42), height: body.clientWidth < 600 ? 180 : 220 })}
      </div>
    </div>
    ${platformCards(d.perPlatform)}
    <div class="panel">
      <div class="section" style="padding-bottom:8px"><div class="section-head" style="margin-bottom:0"><h2>近期内容表现</h2><span class="hint">最近 ${st.days} 天发布，点表头排序，点行更新数据</span></div></div>
      ${table(d.recent)}
    </div>`;
}

async function load(root, ctx) {
  st.error = '';
  try { st.raw = await api('dashboard', { query: { days: 90 } }); }
  catch (err) { if (!ctx.onAuthError(err)) st.error = err.message; }
  paint(root, ctx);
}

export function render(root, ctx) {
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = `<div class="page-head">
        <div><h1>看板</h1><p>各平台账号和已发布内容的表现。数据来自手动录入、CSV 导入和内容库。</p></div>
        <div class="head-tools">
          <select data-ctl="platform" aria-label="平台"><option value="all">全部平台</option>${PLATFORM_LIST.map((p) => `<option value="${p.key}">${p.label}</option>`).join('')}</select>
          <span class="seg" data-seg="days">${[7, 30, 90].map((d) => `<button data-v="${d}" aria-pressed="${st.days === d}">${d} 天</button>`).join('')}</span>
          <button class="btn sm" data-act="sync-x">同步 X</button>
          <button class="btn sm" data-act="import">导入 CSV</button>
          <button class="btn sm" data-act="add-content">添加内容</button>
          <button class="btn sm primary" data-act="add-account">录入账号</button>
        </div>
      </div><div data-body></div>`;
    const reload = () => load(root, ctx);
    root.addEventListener('click', async (e) => {
      if (e.target.closest('[data-stop]')) return;
      const seg = e.target.closest('[data-seg] button');
      if (seg) {
        const which = seg.parentElement.dataset.seg;
        if (which === 'days') st.days = Number(seg.dataset.v); else st.metric = seg.dataset.v;
        seg.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === seg)));
        return paint(root, ctx);
      }
      const th = e.target.closest('th[data-sort]');
      if (th) { const k = th.dataset.sort; st.sort = [k, st.sort[0] === k ? !st.sort[1] : k !== 'title']; return paint(root, ctx); }
      const row = e.target.closest('tr[data-id]');
      if (row) {
        const c = st.raw.contents.find((x) => x.id === row.dataset.id);
        if (c) {
          // 看板接口不带正文，打开前补全
          const full = (await api('contents', { query: { id: c.id } }).catch(() => null))?.items?.find((x) => x.id === c.id) || c;
          openContentEditor(ctx, full, reload);
        }
        return;
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'sync-x') {
        try { toast(await syncX(e.target)); reload(); }
        catch (err) { if (!ctx.onAuthError(err)) toast(err.message); }
      }
      if (act === 'add-account') openAccountForm(ctx, reload);
      if (act === 'add-content') openContentEditor(ctx, {}, reload);
      if (act === 'import') openImport(ctx, reload);
      if (act === 'reload') reload();
      if (act === 'sample' || act === 'clear-sample') {
        try {
          await api('sample', { method: act === 'sample' ? 'POST' : 'DELETE' });
          toast(act === 'sample' ? '已填充示例数据（带“示例”标记）' : '已清除示例数据');
          reload();
        } catch (err) { if (!ctx.onAuthError(err)) toast(err.message); }
      }
    });
    $('[data-ctl=platform]', root).addEventListener('change', (e) => { st.platform = e.target.value; paint(root, ctx); });
  }
  paint(root, ctx);
  load(root, ctx);
}
