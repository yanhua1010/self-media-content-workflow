import { escapeHtml as esc } from '../lib.js';
import { api } from '../api.js';
import { $, toast, fmtDate } from '../ui.js';

function status(s) {
  if (s.ok) return s.count + (s.cached_at ? ' · 缓存 ' + fmtDate(s.cached_at) : '');
  if (s.unconfigured) return '未配置';
  if (s.key === 'x' && s.error === '请手动刷新') return s.error;
  return /timeout|超时/i.test(s.error) ? '暂不可用 · 超时' : '暂不可用';
}

export async function render(root, ctx) {
  root.innerHTML = `<div class="page-head"><div><h1>热点</h1><p data-info>正在读取热点…</p></div>
    <div class="head-tools"><a href="#/settings" class="btn sm">设置关键词</a><button class="btn sm primary" data-refresh disabled>刷新热点</button></div></div>
    <div class="panel"><div class="filters" data-sources></div>
    <div class="filters"><label class="trend-check"><input type="checkbox">只看命中关键词</label><span class="kv" data-count></span></div>
    <ul class="ideas" data-list></ul></div>`;
  const panel = $('.panel', root);
  const button = $('[data-refresh]', root);
  const info = $('[data-info]', root);
  const filters = $('[data-sources]', panel);
  const matched = $('input', panel);
  const list = $('[data-list]', panel);
  let feed, source = '';
  const saved = new Map();
  function paint() {
    filters.innerHTML = [{ key: '', label: '全部', ok: true, count: feed.items.length }, ...feed.sources].map(s =>
      `<button class="btn sm ${source === s.key ? 'primary' : ''}" data-key="${s.key}" title="${esc(s.error || '')}" ${s.ok ? '' : 'disabled'}>${esc(s.label)} · ${status(s)}</button>`).join('');
    const items = feed.items.filter(i => (!source || i.source === source) && (!matched.checked || i.matched.length));
    $('[data-count]', panel).textContent = `${items.length} 条 · 关键词优先`;
    const labels = Object.fromEntries(feed.sources.map(s => [s.key, s.label]));
    list.innerHTML = items.map(i => `<li class="idea" data-id="${esc(i.id)}">
      <div class="idea-main"><div class="idea-title"><a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a></div>
      <div class="idea-meta"><span class="src">${esc(labels[i.source])}</span>${esc(i.score_label || '')}
      ${i.matched.map(k => `<span class="badge ok">${esc(k)}</span>`).join('')}</div>
      ${i.summary ? `<p class="idea-summary">${esc(i.summary)}</p>` : ''}</div>
      <div class="idea-actions"><button class="btn sm" data-save ${saved.has(i.id) ? 'disabled>已收藏' : '>收藏到创意池'}</button>
      <button class="btn sm primary" data-write>一键开写</button></div></li>`).join('') || '<li class="empty">暂无符合条件的热点，请调整筛选或刷新热点。</li>';
  }
  async function load(manual) {
    button.disabled = true;
    try {
      if (!manual) {
        const [cache, ideas] = await Promise.all([api('trends'), api('ideas')]);
        feed = cache;
        for (const i of ideas.items) if (i.trend_id) saved.set(i.trend_id, i);
      }
      if (manual || !feed.fetched_at) {
        info.textContent = '正在抓取各来源，预计几秒钟…';
        feed = await api('trends', { method: 'POST' });
        if (feed.retry_after) toast(`请在 ${feed.retry_after} 秒后再刷新`);
      }
      info.textContent = `更新于 ${fmtDate(feed.fetched_at)} · 公开来源每天 07:00 更新`;
      source = '';
      paint();
    } catch (err) { if (!ctx.onAuthError(err)) info.textContent = err.message; }
    finally { button.disabled = false; }
  }
  button.onclick = () => load(true);
  filters.onclick = e => { if (e.target.matches('button')) { source = e.target.dataset.key; paint(); } };
  matched.onchange = () => { if (feed) paint(); };
  list.onclick = async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const li = btn.closest('li');
    const item = feed.items.find(i => i.id === li.dataset.id);
    btn.disabled = true;
    try {
      const idea = saved.get(item.id) || (await api('ideas', { method: 'POST', body: {
        trend_id: item.id, source: item.source, title: item.title, url: item.url, summary: item.summary,
      } })).item;
      saved.set(item.id, idea);
      if (btn.hasAttribute('data-write')) ctx.writeFromIdea(idea);
      else { btn.textContent = '已收藏'; toast('已收藏到创意池'); }
    } catch (err) { if (!ctx.onAuthError(err)) toast(err.message); }
    finally { btn.disabled = btn.hasAttribute('data-save') && saved.has(item.id); }
  };
  await load(false);
}
