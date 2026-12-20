// 设置：口令、外观、关注关键词与热点源、平台账号、服务状态、示例数据。
import { renderModel } from './model.js';
import { PLATFORMS } from '../platforms.js';
import { escapeHtml } from '../lib.js';
import { fmtNum } from '../data.js';
import { syncX, api, getCode, LS } from '../api.js';
import { $, toast, pdot, fmtDate } from '../ui.js';
import { openAccountForm } from './forms.js';

const SOURCES = [
  ['hackernews', 'Hacker News', '首页热帖（官方 Algolia API）'],
  ['github', 'GitHub Trending', '当日趋势仓库（解析公开页面）'],
  ['producthunt', 'Product Hunt', '最新产品（官方 RSS）'],
  ['v2ex', 'V2EX', '全站最热（官方 API）'],
  ['zhihu', '知乎热榜', '非官方接口，可能随时失效'],
  ['reddit', 'Reddit', '子版块当日热门（公开 JSON，常被限流）'],
  ['x', 'X 搜索', '按关键词搜近 7 天，需要 X_BEARER_TOKEN'],
];
const st = { settings: null, accounts: null, status: null, error: '' };

const row = (title, desc, ctl) => `<div class="settings-row"><div><h3>${title}</h3><p>${desc}</p></div><div class="ctl">${ctl}</div></div>`;
const stateTag = (ok, label) => `<span class="kv"><span class="sdot ${ok === true ? 'ok' : ok === false ? 'off' : 'warn'}"></span>${label}</span>`;

function statusRows(s) {
  if (!s) return row('服务状态', '读取中…', '');
  const model = s.model === 'makers-gateway' ? stateTag(true, `Makers AI Gateway · ${escapeHtml(s.model_name)}`) : s.model === 'deepseek' ? stateTag(true, `自带 DeepSeek Key · ${escapeHtml(s.model_name)}`) : stateTag(false, '未配置（AI_GATEWAY_* 或 DEEPSEEK_API_KEY）');
  const storage = s.storage === 'makers-pg' ? stateTag(true, 'Makers PostgreSQL') : s.storage === 'local-file' ? stateTag(null, '本地文件替身（仅本地调试）') : stateTag(false, '未绑定数据库');
  return [
    row('默认模型', '由服务端环境变量决定：优先 Makers AI Gateway，其次自带 Key。', model),
    row('数据库', '看板、内容库、创意池和热点缓存存在这里。线上在 Makers 控制台创建 PostgreSQL 并绑定（前缀 MY_PG）。', storage),
    row('X API', '用于同步 X 账号粉丝、按关键词搜索热点。在环境变量里设置 X_BEARER_TOKEN。', s.x_api ? stateTag(true, '已配置') : stateTag(false, '未配置，X 数据请手动录入或导入')),
    row('AIsa', '原计划的 X 数据代理。该服务已于 2026-12-19 停止，接口返回 410，已改用 X 官方 API。', stateTag(false, s.aisa === 'discontinued' ? '已停服（检测到旧 Key，可删除）' : '已停服，无需配置')),
    row('定时抓取', 'edgeone.json 里配置了每天 07:00（北京时间）抓取一次热点，部署后由 Makers 定时调用。', stateTag(null, '每日 07:00 · 部署后生效')),
  ].join('');
}

function accountsBlock() {
  if (!st.accounts) return '<div class="kv">读取中…</div>';
  const list = st.accounts;
  return `${list.length ? `<ul class="acc-list">${list.map((a) => `<li data-id="${escapeHtml(a.id)}">
      <span class="t-plat">${pdot(PLATFORMS[a.platform])}${PLATFORMS[a.platform]?.label || a.platform}</span>
      <span class="acc-handle">@${escapeHtml(a.handle)}${a.is_sample ? ' <span class="badge">示例</span>' : ''}</span>
      <span class="acc-num">${fmtNum(a.followers)} 粉丝</span>
      <span class="acc-time">${fmtDate(a.updated_at)} · ${a.connector === 'x-api' ? 'X API' : a.connector === 'csv' ? 'CSV' : a.connector === 'sample' ? '示例' : '手动'}</span>
      <span class="acc-tools"><button class="btn sm" data-act="acc-edit">更新粉丝</button><button class="btn sm ghost danger" data-act="acc-del">删除</button></span>
    </li>`).join('')}</ul>` : '<div class="kv">还没有账号</div>'}
    <div class="inline"><button class="btn sm primary" data-act="acc-add">录入账号</button></div>`;
}

function paint(root, ctx) {
  const s = st.settings;
  const code = getCode();
  const theme = localStorage.getItem(LS.theme) || 'system';
  $('[data-body]', root).innerHTML = `
    ${st.error ? `<div class="alert" style="margin-bottom:16px"><span>${escapeHtml(st.error)}</span></div>` : ''}
    <div class="panel">
      <div class="panel-title">关注与热点</div>
      ${row('关注关键词', '热点里命中这些词的条目会高亮并排在前面；X 搜索也用这些词。每行一个。',
        `<textarea rows="5" data-f="keywords">${escapeHtml((s?.keywords || []).join('\n'))}</textarea>`)}
      ${row('热点源', '关掉不想看的来源。抓取失败的来源会在热点页标出，不影响其他来源。',
        `<div class="checks">${SOURCES.map(([k, l, d]) => `<label class="check"><input type="checkbox" data-src="${k}" ${s?.sources?.[k] !== false ? 'checked' : ''}><span><b>${l}</b><small>${d}</small></span></label>`).join('')}</div>`)}
      ${row('Reddit 子版块', '每行一个，不带 r/。', `<textarea rows="3" data-f="subreddits">${escapeHtml((s?.subreddits || []).join('\n'))}</textarea>`)}
      ${row('X 账号', '你自己的 X 用户名，配置 X_BEARER_TOKEN 后可一键同步粉丝和近期帖子数据。', `<input data-f="x_handle" value="${escapeHtml(s?.x_handle || '')}" placeholder="your_handle"><div class="inline"><button class="btn sm" data-act="sync-x" ${st.status?.x_api ? '' : 'disabled'}>同步 X</button>${st.status?.x_api ? '' : '<span class="kv">未配置 X_BEARER_TOKEN</span>'}</div>`)}
      <div class="panel-foot"><button class="btn sm primary" data-act="save" ${s ? '' : 'disabled'}>保存</button></div>
    </div>
    <div class="panel">
      <div class="panel-title">平台账号</div>
      <div class="section" data-accounts>${accountsBlock()}</div>
    </div>
    <div class="panel">
      <div class="panel-title">服务状态</div>
      ${statusRows(st.status)}
    </div>
    <div class="panel">
      <div class="panel-title">本机</div>
      ${row('访问口令', '部署者在环境变量 ACCESS_CODE 里设置。口令只保存在这个浏览器。',
        `<span class="kv">${code ? `已保存（${'•'.repeat(Math.min(code.length, 8))}）` : '未设置'}</span><div class="inline"><button class="btn sm" data-act="code">更换口令</button>${code ? '<button class="btn sm ghost danger" data-act="code-clear">清除</button>' : ''}</div>`)}
      ${row('外观', '跟随系统，或固定浅色 / 深色。',
        `<select data-act-change="theme" style="max-width:200px">${[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([v, l]) => `<option value="${v}" ${theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      ${row('示例数据', '填充一组带“示例”标记的账号、内容和创意，用来体验看板。随时可以一键清除，不影响真实数据。',
        '<div class="inline"><button class="btn sm" data-act="sample">填充示例数据</button><button class="btn sm ghost danger" data-act="sample-clear">清除示例数据</button></div>')}
    </div>`;
}

async function load(root, ctx) {
  st.error = '';
  const [s, a, status] = await Promise.allSettled([api('settings'), api('accounts'), api('status')]);
  for (const r of [s, a, status]) if (r.status === 'rejected' && !ctx.onAuthError(r.reason)) st.error = r.reason.message;
  if (s.status === 'fulfilled') st.settings = s.value;
  if (a.status === 'fulfilled') st.accounts = a.value.items;
  if (status.status === 'fulfilled') st.status = status.value;
  paint(root, ctx);
}

export function render(root, ctx) {
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = '<div class="page-head"><div><h1>设置</h1><p>本机模型优先，其次是 Makers AI Gateway 和服务端 DeepSeek。</p></div></div><div class="panel" data-model></div><div data-body></div>';
    renderModel($('[data-model]', root), ctx);
    const reload = () => load(root, ctx);
    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-act-change=theme]')) { localStorage.setItem(LS.theme, e.target.value); ctx.applyTheme(); }
    });
    root.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      const li = e.target.closest('li[data-id]');
      const acc = li && st.accounts.find((a) => a.id === li.dataset.id);
      const lines = (sel) => $(sel, root).value.split(/[\n,，]/).map((v) => v.trim()).filter(Boolean);
      try {
        if (act === 'sync-x') {
          const handle = $('[data-f=x_handle]', root).value.trim();
          if (!handle) return toast('请先填写 X 用户名');
          toast(await syncX(e.target, handle));
          st.settings = await api('settings', { method: 'POST', body: { x_handle: handle } });
          st.accounts = (await api('accounts')).items;
          $('[data-accounts]', root).innerHTML = accountsBlock();
        }
        if (act === 'save') {
          const sources = Object.fromEntries([...root.querySelectorAll('[data-src]')].map((c) => [c.dataset.src, c.checked]));
          st.settings = await api('settings', { method: 'POST', body: { keywords: lines('[data-f=keywords]'), subreddits: lines('[data-f=subreddits]').map((v) => v.replace(/^r\//, '')), sources, x_handle: $('[data-f=x_handle]', root).value } });
          toast('设置已保存');
          paint(root, ctx);
        }
        if (act === 'acc-add') openAccountForm(ctx, reload);
        if (act === 'acc-edit') openAccountForm(ctx, reload, acc);
        if (act === 'acc-del') { await api('accounts', { method: 'DELETE', query: { id: acc.id } }); toast('已删除账号及其粉丝记录'); reload(); }
        if (act === 'code') ctx.openLock();
        if (act === 'code-clear') { ctx.clearCode(); paint(root, ctx); }
        if (act === 'sample') { await api('sample', { method: 'POST' }); toast('已填充示例数据'); reload(); }
        if (act === 'sample-clear') { await api('sample', { method: 'DELETE' }); toast('已清除示例数据'); reload(); }
      } catch (err) { if (!ctx.onAuthError(err)) toast(err.message); }
    });
  }
  paint(root, ctx);
  load(root, ctx);
}
