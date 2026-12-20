import { showProfile } from '../profile.js';
// 设置：资料、外观、关注关键词与热点源、平台账号、服务状态、示例数据。
import { renderModel } from './model.js';
import { PLATFORMS } from '../platforms.js';
import { escapeHtml } from '../lib.js';
import { fmtNum } from '../data.js';
import { resetPersonalFeed, syncX, api, LS } from '../api.js';
import { $, toast, pdot, fmtDate } from '../ui.js';
import { openAccountForm } from './forms.js';

const SOURCES = [
  ['hackernews', 'Hacker News', '首页热帖（官方 Algolia API）'],
  ['github', 'GitHub Trending', '当日趋势仓库（解析公开页面）'],
  ['producthunt', 'Product Hunt', '最新产品（官方 RSS）'],
  ['v2ex', 'V2EX', '全站最热（官方 API）'],
  ['zhihu', '知乎热榜', '非官方接口，可能随时失效'],
  ['reddit', 'Reddit', '子版块当日热门（公开 JSON，常被限流）'],
  ['x', 'X 搜索', '按关键词搜近 7 天，需要个人 Bearer Token'],
];
const st = { settings: null, accounts: null, status: null, error: '' };

const row = (title, desc, ctl) => `<div class="settings-row"><div><h3>${title}</h3><p>${desc}</p></div><div class="ctl">${ctl}</div></div>`;
const stateTag = (ok, label) => `<span class="kv"><span class="sdot ${ok === true ? 'ok' : ok === false ? 'off' : 'warn'}"></span>${label}</span>`;

function statusRows(s) {
  if (!s) return row('服务状态', '读取中…', '');
  const model = s.model === 'makers-gateway' ? stateTag(true, `Makers AI Gateway · ${escapeHtml(s.model_name)}`) : s.model === 'deepseek' ? stateTag(true, `自带 DeepSeek Key · ${escapeHtml(s.model_name)}`) : stateTag(false, '未配置（AI_GATEWAY_* 或 DEEPSEEK_API_KEY）');
  return [
    row('服务端模型', '仅在私人演示环境中开启。本机模型始终优先。', s.model === 'none' ? stateTag(false, '已关闭或未配置') : model),
    row('数据存储', '仅保存在这个浏览器中。通过左下角菜单导出 JSON 备份。', stateTag(true, 'IndexedDB · 本机')),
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
      ${row('X Bearer Token', '仅保存在本浏览器。搜索和同步时随请求头转发给 X，服务端不保存。',
        '<input data-token type="password" autocomplete="new-password" placeholder="可选，填写个人令牌"><div class="inline"><button class="btn sm" data-act="token-save">保存令牌</button><button class="btn sm ghost danger" data-act="token-clear">清除令牌</button></div>')}
      ${row('X 账号', '同步粉丝和近期帖子到本机看板。', `<input data-f="x_handle" value="${escapeHtml(s?.x_handle || '')}" placeholder="your_handle"><div class="inline"><button class="btn sm" data-act="sync-x">同步 X</button></div>`)}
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
      ${row('外观', '跟随系统，或固定浅色 / 深色。',
        `<select data-act-change="theme" style="max-width:200px">${[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([v, l]) => `<option value="${v}" ${theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      ${row('示例数据', '填充一组带“示例”标记的账号、内容和创意，用来体验看板。随时可以一键清除，不影响真实数据。',
        '<div class="inline"><button class="btn sm" data-act="sample">填充示例数据</button><button class="btn sm ghost danger" data-act="sample-clear">清除示例数据</button></div>')}
    </div>`;
  $('[data-token]', root).value = localStorage.getItem(LS.token) || '';
}

async function load(root, ctx) {
  st.error = '';
  const [s, a, status] = await Promise.allSettled([api('settings'), api('accounts'), api('status')]);
  for (const r of [s, a, status]) if (r.status === 'rejected') st.error = r.reason.message;
  if (s.status === 'fulfilled') st.settings = s.value;
  if (a.status === 'fulfilled') st.accounts = a.value.items;
  if (status.status === 'fulfilled') st.status = status.value;
  paint(root, ctx);
}

export function render(root, ctx) {
  if (!root.dataset.ready) {
    root.dataset.ready = '1';
    root.innerHTML = '<div class="page-head"><div><h1>设置</h1><p>配置自己的模型和关注来源。资料与工作数据保存在本浏览器。</p></div></div><div class="panel" data-model></div><div class="panel" data-person></div><div data-body></div>';
    showProfile($('[data-person]', root));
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
        if (act === 'token-save' || act === 'token-clear') {
          resetPersonalFeed();
          const input = $('[data-token]', root);
          if (act === 'token-clear') {
            localStorage.removeItem(LS.token);
            input.value = '';
            toast('令牌已清除');
          } else {
            if (!/^[!-~]+$/.test(input.value.trim())) return toast('请填写有效的 Bearer Token');
            localStorage.setItem(LS.token, input.value.trim());
            toast('令牌已保存到本机');
          }
        }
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
        if (act === 'sample') { await api('sample', { method: 'POST' }); toast('已填充示例数据'); reload(); }
        if (act === 'sample-clear') { await api('sample', { method: 'DELETE' }); toast('已清除示例数据'); reload(); }
      } catch (err) { toast(err.message); }
    });
  }
  $('[data-person]', root).hidden = location.hash !== '#/settings?profile';
  $('[data-model]', root).hidden = !$('[data-person]', root).hidden;
  $('.page-head p', root).innerHTML = '<a href="#/settings">模型与偏好</a>　<a href="#/settings?profile">个人资料</a>　·　数据保存在本浏览器';
  paint(root, ctx);
  load(root, ctx);
}
