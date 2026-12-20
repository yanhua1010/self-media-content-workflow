// 抽屉表单：录入账号粉丝、编辑/标记已发布内容、CSV 导入。看板、内容库、设置共用。
import { PLATFORM_LIST, PLATFORMS } from '../platforms.js';
import { escapeHtml, renderMarkdown, extractSection } from '../lib.js';
import { csvToRecords, CSV_TEMPLATES, extractTitle } from '../data.js';
import { api } from '../api.js';
import { $, toast, drawer, toLocalInput, download } from '../ui.js';

const platformOptions = (sel) => PLATFORM_LIST.map((p) => `<option value="${p.key}" ${p.key === sel ? 'selected' : ''}>${p.label}</option>`).join('');

async function guard(ctx, btn, fn) {
  btn.disabled = true;
  try { return await fn(); }
  catch (err) { if (!ctx.onAuthError(err)) toast(err.message); return null; }
  finally { btn.disabled = false; }
}

export function openAccountForm(ctx, onSaved, account = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const { el, close } = drawer(account.id ? '更新账号数据' : '录入账号', `
    <form class="form" id="acc-form">
      <label class="field"><span class="field-label">平台</span><select name="platform" ${account.id ? 'disabled' : ''}>${platformOptions(account.platform || 'x')}</select></label>
      <label class="field"><span class="field-label">账号名</span><input name="handle" required maxlength="100" value="${escapeHtml(account.handle || '')}" placeholder="例如 your_handle" ${account.id ? 'readonly' : ''}></label>
      <label class="field"><span class="field-label">显示名称（可选）</span><input name="display_name" maxlength="100" value="${escapeHtml(account.display_name || '')}"></label>
      <div class="grid2">
        <label class="field"><span class="field-label">粉丝数</span><input name="followers" inputmode="numeric" required value="${account.followers ?? ''}" placeholder="3210"></label>
        <label class="field"><span class="field-label">日期</span><input name="date" type="date" value="${today}" max="${today}"></label>
      </div>
      <p class="form-note">每次录入会记一条当天的粉丝快照，看板用它画增长曲线。历史数据可以用 CSV 批量导入。</p>
      <div class="form-actions"><button type="button" class="btn" data-close>取消</button><button class="btn primary">保存</button></div>
    </form>`);
  $('#acc-form', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (account.id) { f.platform = account.platform; f.handle = account.handle; }
    guard(ctx, e.submitter || $('button.primary', el), async () => {
      await api('accounts', { method: 'POST', body: { ...f, connector: account.connector === 'x-api' ? 'x-api' : 'manual' } });
      toast('已保存');
      close();
      onSaved?.();
    });
  });
}

export function openContentEditor(ctx, row = {}, onSaved) {
  const isNew = !row.id;
  const p = PLATFORMS[row.platform];
  const body = row.body ? `<details class="body-preview" ${isNew ? '' : 'open'}><summary>稿件内容</summary>
      <div class="inline" style="margin:8px 0"><button type="button" class="btn sm" data-copy="body">复制正文</button><button type="button" class="btn sm" data-copy="all">复制全部</button></div>
      <div class="md">${renderMarkdown(row.body)}</div></details>` : '';
  const { el, close } = drawer(isNew ? '添加已发布内容' : (row.status === 'published' ? '内容详情' : '标记为已发布'), `
    <form class="form" id="ct-form">
      ${isNew ? `<label class="field"><span class="field-label">平台</span><select name="platform">${platformOptions('xiaohongshu')}</select></label>`
        : `<div class="kv-line"><span class="pdot" style="background:${p?.color}"></span>${p?.label || row.platform}<span class="badge ${row.status === 'published' ? 'ok' : ''}">${row.status === 'published' ? '已发布' : '草稿'}</span>${row.is_sample ? '<span class="badge">示例</span>' : ''}</div>`}
      <label class="field"><span class="field-label">标题</span><input name="title" maxlength="300" value="${escapeHtml(row.title || '')}" placeholder="发布时用的标题"></label>
      <label class="field"><span class="field-label">发布链接</span><input name="url" type="url" maxlength="500" value="${escapeHtml(row.url || '')}" placeholder="https://"></label>
      <label class="field"><span class="field-label">发布时间</span><input name="published_at" type="datetime-local" value="${toLocalInput(row.published_at || (isNew || row.status !== 'published' ? new Date().toISOString() : ''))}"></label>
      <div class="metrics">
        ${[['views', '阅读 / 曝光'], ['likes', '点赞'], ['comments', '评论'], ['shares', '转发'], ['saves', '收藏']].map(([k, l]) => `<label class="field"><span class="field-label">${l}</span><input name="${k}" inputmode="numeric" value="${row[k] ?? ''}" placeholder="—"></label>`).join('')}
      </div>
      <p class="form-note">填了链接或发布时间就算已发布，会出现在看板里。数据可以之后再回来更新。</p>
      <div class="form-actions">
        ${isNew ? '' : '<button type="button" class="btn ghost danger" data-del>删除</button>'}
        ${row.job_id && ctx.openJob ? '<button type="button" class="btn ghost" data-job>打开写作任务</button>' : ''}
        <span class="grow"></span>
        <button type="button" class="btn" data-close>取消</button><button class="btn primary">${row.status === 'published' || isNew ? '保存' : '标记已发布'}</button>
      </div>
      ${body}
    </form>`, { wide: !!row.body });
  const form = $('#ct-form', el);
  form.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) navigator.clipboard.writeText(c.dataset.copy === 'body' ? extractSection(row.body) : row.body).then(() => toast('已复制'), () => toast('复制失败'));
    if (e.target.closest('[data-job]')) { close(); ctx.openJob(row.job_id); }
    if (e.target.closest('[data-del]')) {
      guard(ctx, e.target, async () => { await api('contents', { method: 'DELETE', query: { id: row.id } }); toast('已删除'); close(); onSaved?.(); });
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const published = f.published_at ? new Date(f.published_at).toISOString() : null;
    const next = { ...row, ...f, platform: isNew ? f.platform : row.platform, published_at: published, status: published || f.url ? 'published' : 'draft', title: f.title || row.title || extractTitle(row.body), source: row.source || 'manual' };
    guard(ctx, $('button.primary', form), async () => {
      await api('contents', { method: 'POST', body: { row: next } });
      toast(next.status === 'published' ? '已保存，看板已更新' : '已保存');
      close();
      onSaved?.();
    });
  });
}

export function openImport(ctx, onSaved) {
  const { el, close } = drawer('导入 CSV', `
    <div class="form">
      <p class="form-note">支持两种表：<b>内容数据</b>（每行一条已发布内容）和<b>账号粉丝</b>（每行一个账号某天的粉丝数）。表头可以用英文或中文（平台、标题、链接、发布时间、阅读、点赞、评论、转发、收藏 / 日期、账号、粉丝）。平台可写中文名。</p>
      <div class="inline"><button class="btn sm" data-tpl="contents">下载内容数据模板</button><button class="btn sm" data-tpl="followers">下载账号粉丝模板</button></div>
      <label class="field"><span class="field-label">选择文件</span><input type="file" accept=".csv,.tsv,.txt,text/csv"></label>
      <label class="field"><span class="field-label">或直接粘贴</span><textarea rows="7" placeholder="platform,title,url,published_at,views,likes,comments,shares,saves"></textarea></label>
      <div class="import-preview" data-preview></div>
      <div class="form-actions"><span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" data-go disabled>导入</button></div>
    </div>`);
  let parsed = null;
  const ta = $('textarea', el);
  const preview = () => {
    parsed = ta.value.trim() ? csvToRecords(ta.value) : null;
    const box = $('[data-preview]', el);
    $('[data-go]', el).disabled = !parsed?.records.length;
    if (!parsed) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="kv-line">${parsed.kind ? `识别为<b>${parsed.kind === 'contents' ? '内容数据' : '账号粉丝'}</b>，可导入 ${parsed.records.length} 行` : '无法识别'}</div>
      ${parsed.errors.length ? `<ul class="errors">${parsed.errors.slice(0, 6).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}${parsed.errors.length > 6 ? `<li>…还有 ${parsed.errors.length - 6} 条</li>` : ''}</ul>` : ''}`;
  };
  ta.addEventListener('input', preview);
  $('input[type=file]', el).addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { ta.value = await f.text(); preview(); } });
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tpl]');
    if (t) download(`wren-${t.dataset.tpl}-template.csv`, CSV_TEMPLATES[t.dataset.tpl]);
  });
  $('[data-go]', el).addEventListener('click', (e) => guard(ctx, e.target, async () => {
    if (parsed.kind === 'contents') await api('contents', { method: 'POST', body: { rows: parsed.records, source: 'csv' } });
    else await api('accounts', { method: 'POST', body: { rows: parsed.records } });
    toast(`已导入 ${parsed.records.length} 行`);
    close();
    onSaved?.();
  }));
}
