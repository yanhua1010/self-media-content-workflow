// 内容库：所有生成的稿件和录入的已发布内容。可筛选、标记已发布、更新数据、删除。
import { PLATFORMS, PLATFORM_LIST } from '../platforms.js';
import { escapeHtml } from '../lib.js';
import { fmtNum, fmtPct, engagementRate } from '../data.js';
import { api } from '../api.js';
import { $, toast, pdot, fmtDate } from '../ui.js';
import { openContentEditor, openImport } from './forms.js';

const st = { items: null, status: 'all', platform: 'all', q: '', error: '' };

function rows() {
  const q = st.q.trim().toLowerCase();
  return (st.items || []).filter((c) => (st.status === 'all' || c.status === st.status)
    && (st.platform === 'all' || c.platform === st.platform)
    && (!q || `${c.title || ''} ${c.material || ''}`.toLowerCase().includes(q)));
}

function paint(root) {
  const body = $('[data-body]', root);
  const all = st.items || [];
  $('[data-count=all]', root).textContent = all.length || '';
  $('[data-count=draft]', root).textContent = all.filter((c) => c.status === 'draft').length || '';
  $('[data-count=published]', root).textContent = all.filter((c) => c.status === 'published').length || '';
  if (st.error) { body.innerHTML = `<div class="section"><div class="alert"><span>${escapeHtml(st.error)}</span></div></div>`; return; }
  if (!st.items) { body.innerHTML = '<div class="section"><div class="skeleton"><div class="sk-row"></div><div class="sk-row"></div></div></div>'; return; }
  const list = rows();
  if (!all.length) {
    body.innerHTML = '<div class="section"><div class="empty">内容库是空的。<a href="#/new">新建文案</a>生成的各平台稿件会自动存到这里；发布后回来填上链接和数据，就会进入看板。</div></div>';
    return;
  }
  if (!list.length) { body.innerHTML = '<div class="section"><div class="empty">没有符合筛选条件的内容</div></div>'; return; }
  body.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>标题</th><th>平台</th><th>状态</th><th>时间</th><th class="num">阅读</th><th class="num">互动率</th><th></th></tr></thead><tbody>
    ${list.map((c) => `<tr data-id="${escapeHtml(c.id)}">
      <td class="t-main"><b>${escapeHtml(c.title || '（无标题）')}</b><span>${escapeHtml((c.angle || c.material || '').split('\n')[0].slice(0, 80))}</span></td>
      <td><span class="t-plat">${pdot(PLATFORMS[c.platform])}${PLATFORMS[c.platform]?.label || c.platform}</span></td>
      <td>${c.status === 'published' ? '<span class="badge ok">已发布</span>' : '<span class="badge">草稿</span>'}${c.is_sample ? ' <span class="badge">示例</span>' : ''}</td>
      <td class="t-time">${fmtDate(c.published_at || c.updated_at || c.created_at)}</td>
      <td class="num">${fmtNum(c.views)}</td><td class="num">${fmtPct(engagementRate(c))}</td>
      <td style="text-align:right;white-space:nowrap">${c.status === 'published'
        ? (c.url ? `<a class="btn sm ghost" href="${escapeHtml(c.url)}" target="_blank" rel="noopener" data-stop>打开 ↗</a>` : '')
        : '<button class="btn sm" data-act="publish">标记已发布</button>'}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

async function load(root, ctx) {
  st.error = '';
  try { st.items = (await api('contents', { query: { limit: 1000 } })).items; }
  catch (err) { if (!ctx.onAuthError(err)) st.error = err.message; }
  paint(root);
}

export function render(root, ctx) {
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = `<div class="page-head">
        <div><h1>内容库</h1><p>生成的稿件自动保存在这里。发布后标记为已发布并填上链接和数据，就会进入看板。</p></div>
        <div class="head-tools"><button class="btn sm" data-act="import">导入 CSV</button><button class="btn sm primary" data-act="add">添加已发布内容</button></div>
      </div>
      <div class="panel">
        <div class="filters">
          <span class="seg" data-seg="status">
            <button data-v="all" aria-pressed="true">全部 <span class="c" data-count="all"></span></button>
            <button data-v="draft" aria-pressed="false">草稿 <span class="c" data-count="draft"></span></button>
            <button data-v="published" aria-pressed="false">已发布 <span class="c" data-count="published"></span></button>
          </span>
          <select data-ctl="platform" aria-label="平台"><option value="all">全部平台</option>${PLATFORM_LIST.map((p) => `<option value="${p.key}">${p.label}</option>`).join('')}</select>
          <input type="search" data-ctl="q" placeholder="搜索标题或素材">
        </div>
        <div data-body></div>
      </div>`;
    const reload = () => load(root, ctx);
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-stop]')) return;
      const seg = e.target.closest('[data-seg] button');
      if (seg) {
        st.status = seg.dataset.v;
        seg.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === seg)));
        return paint(root);
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'add') return openContentEditor(ctx, {}, reload);
      if (act === 'import') return openImport(ctx, reload);
      const row = e.target.closest('tr[data-id]');
      if (row) {
        const c = st.items.find((x) => x.id === row.dataset.id);
        if (c) openContentEditor(ctx, c, reload);
      }
    });
    $('[data-ctl=platform]', root).addEventListener('change', (e) => { st.platform = e.target.value; paint(root); });
    $('[data-ctl=q]', root).addEventListener('input', (e) => { st.q = e.target.value; paint(root); });
  }
  paint(root);
  load(root, ctx);
}
