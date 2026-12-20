// 创意池：从热点收藏或手动添加的选题。点“开写”带着它进入新建文案。
import { escapeHtml } from '../lib.js';
import { api } from '../api.js';
import { $, toast, fmtDate } from '../ui.js';

const st = { items: null, error: '', filter: 'new' };
const SOURCE = { hackernews: 'Hacker News', github: 'GitHub', producthunt: 'Product Hunt', v2ex: 'V2EX', zhihu: '知乎', reddit: 'Reddit', x: 'X', manual: '手动', sample: '示例' };
export const sourceLabel = (s) => SOURCE[s] || s || '手动';

function paint(root) {
  const body = $('[data-body]', root);
  if (st.error) { body.innerHTML = `<div class="section"><div class="alert"><span>${escapeHtml(st.error)}</span></div></div>`; return; }
  if (!st.items) { body.innerHTML = '<div class="section"><div class="skeleton"><div class="sk-row"></div></div></div>'; return; }
  const list = st.items.filter((i) => st.filter === 'all' || i.status === st.filter);
  if (!st.items.length) { body.innerHTML = '<div class="section"><div class="empty">创意池是空的。在<a href="#/trends">热点</a>里点“收藏”，或在上面直接记一条想法。</div></div>'; return; }
  if (!list.length) { body.innerHTML = '<div class="section"><div class="empty">这个分类下没有创意</div></div>'; return; }
  body.innerHTML = `<ul class="ideas">${list.map((i) => `<li class="idea" data-id="${escapeHtml(i.id)}">
    <div class="idea-main">
      <div class="idea-title">${i.url ? `<a href="${escapeHtml(i.url)}" target="_blank" rel="noopener">${escapeHtml(i.title)}</a>` : escapeHtml(i.title)}</div>
      <div class="idea-meta"><span class="src">${escapeHtml(sourceLabel(i.source))}</span><span>${fmtDate(i.created_at)}</span>${i.status === 'used' ? '<span class="badge ok">已开写</span>' : ''}${i.is_sample ? '<span class="badge">示例</span>' : ''}</div>
      ${i.summary ? `<p class="idea-summary">${escapeHtml(i.summary)}</p>` : ''}
      <input class="idea-note" data-note value="${escapeHtml(i.note || '')}" placeholder="写一句你的角度或想补充的事实（自动保存）" maxlength="2000">
    </div>
    <div class="idea-actions">
      <button class="btn sm primary" data-act="write">用它开写</button>
      <button class="btn sm ghost" data-act="${i.status === 'archived' ? 'restore' : 'archive'}">${i.status === 'archived' ? '恢复' : '归档'}</button>
      <button class="btn sm ghost danger" data-act="del">删除</button>
    </div>
  </li>`).join('')}</ul>`;
}

async function load(root, ctx) {
  st.error = '';
  try { st.items = (await api('ideas')).items; }
  catch (err) { if (!ctx.onAuthError(err)) st.error = err.message; }
  paint(root);
}

async function save(ctx, idea, patch) {
  try { const { item } = await api('ideas', { method: 'POST', body: { ...idea, ...patch } }); Object.assign(idea, item); return true; }
  catch (err) { if (!ctx.onAuthError(err)) toast(err.message); return false; }
}

export function render(root, ctx) {
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = `<div class="page-head"><div><h1>创意池</h1><p>值得写的选题先放这里。开写时会把标题、链接和你的备注带进素材。</p></div></div>
      <div class="panel">
        <form class="quick-add" data-add><input name="title" maxlength="300" placeholder="记一条想法或粘贴一个链接，回车保存" required><button class="btn sm">添加</button></form>
        <div class="filters"><span class="seg" data-seg>
          <button data-v="new" aria-pressed="true">待写</button><button data-v="used" aria-pressed="false">已开写</button><button data-v="archived" aria-pressed="false">已归档</button><button data-v="all" aria-pressed="false">全部</button>
        </span></div>
        <div data-body></div>
      </div>`;
    $('[data-add]', root).addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = e.target.title.value.trim();
      if (!v) return;
      const isUrl = /^https?:\/\//.test(v);
      if (await save(ctx, {}, { title: v, url: isUrl ? v : null, source: 'manual' })) { e.target.reset(); toast('已加入创意池'); load(root, ctx); }
    });
    root.addEventListener('click', async (e) => {
      const seg = e.target.closest('[data-seg] button');
      if (seg) {
        st.filter = seg.dataset.v;
        seg.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === seg)));
        return paint(root);
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      const li = e.target.closest('[data-id]');
      if (!act || !li) return;
      const idea = st.items.find((i) => i.id === li.dataset.id);
      if (act === 'write') ctx.writeFromIdea(idea);
      if (act === 'archive' || act === 'restore') { if (await save(ctx, idea, { status: act === 'archive' ? 'archived' : 'new' })) paint(root); }
      if (act === 'del') {
        try { await api('ideas', { method: 'DELETE', query: { id: idea.id } }); st.items = st.items.filter((i) => i !== idea); paint(root); }
        catch (err) { if (!ctx.onAuthError(err)) toast(err.message); }
      }
    });
    root.addEventListener('change', (e) => {
      if (!e.target.matches('[data-note]')) return;
      const idea = st.items.find((i) => i.id === e.target.closest('[data-id]').dataset.id);
      save(ctx, idea, { note: e.target.value }).then((ok) => ok && toast('备注已保存'));
    });
  }
  paint(root);
  load(root, ctx);
}
