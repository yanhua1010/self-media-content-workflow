import { PLATFORM_LIST, PLATFORM_GROUPS, PLATFORM_KEYS, DEFAULT_PLATFORMS } from './platforms.js';
import { localModel, modelHeaders } from './models.js';
import { BRAND, LOGO_SVG } from './brand.js';
import { PLATFORMS, parseAngles, renderMarkdown, extractSection, readSSE, escapeHtml, upsertHistory } from './lib.js';
import { extractTitle } from './data.js';
import { api, LS, getCode } from './api.js';
import { $, $$, toast } from './ui.js';
import * as dashboardView from './views/dashboard.js';
import * as trendsView from './views/trends.js';
import * as ideasView from './views/ideas.js';
import * as libraryView from './views/library.js';
import * as settingsView from './views/settings.js';

const VIEWS = { dashboard: dashboardView, trends: trendsView, ideas: ideasView, new: null, library: libraryView, settings: settingsView };
const CRUMBS = { dashboard: '看板', trends: '热点', ideas: '创意池', new: '新建文案', library: '内容库', settings: '设置' };
const ORDER = PLATFORM_KEYS;
const STATUS = { wait: ['排队中', ''], run: ['生成中', 'run'], ok: ['完成', 'ok'], err: ['失败', 'err'], stop: ['已停止', ''] };

const state = {
  view: 'dashboard',
  model: null,
  anglesBusy: false,
  anglesCtrl: null,
  ctrls: {},
  activeTab: 'x',
  layout: localStorage.getItem(LS.layout) === 'split' ? 'split' : 'tabs',
  job: newJob(),
};

function newJob() {
  return { id: crypto.randomUUID(), createdAt: Date.now(), material: '', note: '', platforms: [...DEFAULT_PLATFORMS], anglesText: '', angles: [], selected: -1, tweak: '', runs: {}, idea: null };
}

// ---------- 本地任务记录（用于从内容库重新打开写作任务）----------
function readHistory() {
  try { return JSON.parse(localStorage.getItem(LS.history) || '[]'); } catch { return []; }
}
function writeHistory(list) {
  localStorage.setItem(LS.history, JSON.stringify(list));
}

function saveJob() {
  const job = state.job;
  if (!Object.keys(job.runs).length) return;
  const runs = {};
  for (const [p, r] of Object.entries(job.runs)) {
    runs[p] = { text: r.text, status: r.status === 'run' ? 'stop' : r.status, usage: r.usage, error: r.error, payload: r.payload };
  }
  writeHistory(upsertHistory(readHistory(), { ...job, runs, updatedAt: Date.now() }));
}

// ---------- 主题 ----------
const media = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = localStorage.getItem(LS.theme) || 'system';
  const dark = pref === 'dark' || (pref === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
media.addEventListener('change', applyTheme);

// ---------- 顶栏状态 ----------
async function refreshModel() {
  const custom = localModel();
  state.model = custom ? { model: custom.model, provider: 'custom' } : null;
  renderTopbar();
  if (custom || !getCode()) return;
  try {
    const s = await api('status');
    if (getCode() && !localModel() && s.model_name) {
      state.model = { model: s.model_name, provider: s.model };
      renderTopbar();
    }
  } catch (err) { handleAuthError(err); }
}

function renderTopbar() {
  $('#crumb').innerHTML = `<span class="root">工作台 / </span><b>${CRUMBS[state.view]}</b>`;

  const m = $('#st-model');
  if (state.model) {
    m.className = 'status model ok';
    m.innerHTML = `<span class="dot"></span><span class="label">${escapeHtml(state.model.model)}${state.model.provider === 'makers-gateway' ? ' · AI Gateway' : state.model.provider === 'custom' ? ' · 本机自配' : ' · 服务端 DeepSeek'}</span>`;
    m.title = `当前模型：${state.model.model}`;
  } else {
    m.className = 'status model';
    m.innerHTML = '<span class="dot"></span><span class="label">模型未配置</span>';
  }

  const a = $('#st-access');
  a.className = `status ${getCode() ? 'ok' : 'warn'}`;
  a.innerHTML = `<span class="dot"></span>${getCode() ? '已解锁' : '未解锁'}`;

  const running = Object.values(state.job.runs).filter((r) => r.status === 'run').length;
  const total = Object.keys(state.job.runs).length;
  const act = $('#st-activity');
  if (state.anglesBusy) { act.hidden = false; act.className = 'status busy'; act.innerHTML = '<span class="dot"></span>正在生成方向'; }
  else if (running) { act.hidden = false; act.className = 'status busy'; act.innerHTML = `<span class="dot"></span>生成中 · 已完成 ${total - running}/${total}`; }
  else act.hidden = true;
}

// ---------- 路由 ----------
function route() {
  const v = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  state.view = v in VIEWS ? v : 'dashboard';
  for (const name of Object.keys(VIEWS)) $(`#view-${name}`).hidden = name !== state.view;
  $$('.nav-item[data-view]').forEach((el) => el.setAttribute('aria-current', el.dataset.view === state.view ? 'page' : 'false'));
  $('#app').classList.remove('nav-open');
  const view = VIEWS[state.view];
  if (view) view.render($(`#view-${state.view}`), ctx);
  else renderIdeaRef();
  renderTopbar();
  window.scrollTo(0, 0);
}

// 传给各视图的能力
const ctx = {
  refreshModel,
  onAuthError: (err) => handleAuthError(err),
  openLock: (msg) => openLock(msg),
  clearCode: () => { localStorage.removeItem(LS.code); refreshModel(); toast('已清除口令'); },
  applyTheme: () => applyTheme(),
  openJob: (id) => openHistory(id),
  writeFromIdea: (idea) => writeFromIdea(idea),
};

// ---------- 从创意池 / 热点开写 ----------
function ideaMaterial(idea) {
  return [idea.title, idea.summary, idea.url ? `来源：${idea.url}` : '', idea.note ? `我的角度：${idea.note}` : ''].filter(Boolean).join('\n');
}
function writeFromIdea(idea) {
  stopAll();
  state.anglesBusy = false;
  state.job = { ...newJob(), material: ideaMaterial(idea), platforms: readInput().platforms.length ? readInput().platforms : [...DEFAULT_PLATFORMS], idea: { id: idea.id, title: idea.title, url: idea.url || null } };
  fillInput(state.job);
  renderAngles();
  renderResults();
  location.hash = '#/new';
  if (state.view === 'new') route();
  setTimeout(() => $('#material').focus(), 0);
}
function renderIdeaRef() {
  const el = $('#idea-ref');
  const idea = state.job.idea;
  el.hidden = !idea;
  if (idea) el.innerHTML = `<b>来自创意池</b><span>${escapeHtml(idea.title)}</span>${idea.url ? `<a href="${escapeHtml(idea.url)}" target="_blank" rel="noopener">原文 ↗</a>` : ''}<button class="btn sm ghost" data-act="unlink-idea">取消关联</button>`;
}

// 每个平台写完后存进内容库（草稿）。preserve：已标记发布的不会被覆盖发布信息。
async function saveContent(p) {
  const job = state.job;
  const r = job.runs[p];
  if (!r?.text) return;
  const angle = job.angles[job.selected];
  try {
    await api('contents', { method: 'POST', body: { preserve: true, row: {
      id: `${job.id}:${p}`, job_id: job.id, platform: p, title: extractTitle(r.text), body: r.text,
      angle: angle?.fields?.['标题方向'] || angle?.raw?.slice(0, 300) || null, material: job.material, idea_id: job.idea?.id || null, source: 'studio',
    } } });
  } catch (err) {
    throw Object.assign(new Error(`内容库保存失败：${err.message}`), { status: err.status });
  }
}
async function markIdeaUsed(job) {
  if (!job.idea?.id) return;
  try {
    const { items } = await api('ideas');
    const idea = items.find((i) => i.id === job.idea.id);
    if (idea && idea.status !== 'used') await api('ideas', { method: 'POST', body: { ...idea, status: 'used' } });
  } catch { /* 不影响写作 */ }
}

// ---------- 口令 ----------
function openLock(msg) {
  $('#lock').hidden = false;
  $('#lock-msg').textContent = msg || '';
  $('#lock-input').value = '';
  setTimeout(() => $('#lock-input').focus(), 30);
}
function closeLock() { $('#lock').hidden = true; }
async function verifyCode(code) {
  const res = await fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `校验失败（${res.status}）`);
}
async function submitLock(e) {
  e.preventDefault();
  const code = $('#lock-input').value.trim();
  if (!code) { $('#lock-msg').textContent = '请输入口令'; return; }
  $('#lock-submit').disabled = true;
  try {
    await verifyCode(code);
    localStorage.setItem(LS.code, code);
    closeLock();
    toast('已解锁');
    refreshModel();
    if (VIEWS[state.view]) { $(`#view-${state.view}`).dataset.loaded = ''; VIEWS[state.view].render($(`#view-${state.view}`), ctx); }
  } catch (err) {
    $('#lock-msg').textContent = err.message;
  } finally {
    $('#lock-submit').disabled = false;
  }
}

function handleAuthError(err) {
  if (err.status === 401 || err.status === 503) {
    if (err.status === 401) localStorage.removeItem(LS.code);
    openLock(err.message);
    renderTopbar();
    return true;
  }
  return false;
}

async function callAgent(path, body, signal) {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'makers-conversation-id': state.job.id, // Makers 约定：每个 Agent 请求都带会话 ID
      'x-access-code': getCode(),
      ...modelHeaders(),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `请求失败（${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return res;
}

function onMeta(ev) {
  if (!ev?.model) return;
  state.model = { model: ev.model, provider: ev.provider };
  renderTopbar();
}

// ---------- 第 1、2 步：输入 ----------
function readInput() {
  return {
    material: $('#material').value.trim(),
    note: $('#note').value.trim(),
    platforms: ORDER.filter((p) => $(`#plat-${p}`).checked),
  };
}
function fillInput(job) {
  $('#material').value = job.material || '';
  $('#note').value = job.note || '';
  ORDER.forEach((p) => { $(`#plat-${p}`).checked = job.platforms.includes(p); });
  updateCount();
}
function updateCount() { $('#count').textContent = `${$('#material').value.length} / 8000`; }

// ---------- 第 3 步：方向 ----------
async function generateAngles() {
  const input = readInput();
  if (!input.material) { toast('先输入选题或素材'); $('#material').focus(); return; }
  if (!input.platforms.length) { toast('至少选择一个平台'); return; }
  if (!getCode()) { openLock(); return; }
  localStorage.setItem(LS.input, JSON.stringify(input));

  stopAll();
  state.job = { ...newJob(), ...input, idea: state.job.idea };
  state.anglesBusy = true;
  state.anglesCtrl = new AbortController();
  renderAngles();
  renderResults();
  renderTopbar();
  $('#sec-angles').scrollIntoView({ behavior: 'smooth', block: 'start' });

  const job = state.job;
  try {
    const res = await callAgent('/angles', input, state.anglesCtrl.signal);
    const ok = await readSSE(res, (ev) => {
      if (ev.type === 'meta') onMeta(ev);
      else if (ev.type === 'ai_response') {
        job.anglesText += ev.content;
        job.angles = parseAngles(job.anglesText);
        renderAngles();
      } else if (ev.type === 'error_message') throw new Error(ev.content);
    });
    if (!ok) throw new Error('连接中断，请重试');
    if (!job.angles.length) throw new Error('模型没有按格式返回方向，请重试');
    job.anglesError = '';
  } catch (err) {
    if (err.name !== 'AbortError' && !handleAuthError(err)) job.anglesError = err.message;
  } finally {
    if (state.job === job) {
      state.anglesBusy = false;
      renderAngles();
      renderTopbar();
    }
  }
}

function renderAngles() {
  const job = state.job;
  const box = $('#angles');
  const has = job.angles.length > 0;
  $('#sec-angles').classList.toggle('muted', !has && !state.anglesBusy);
  $('#regen').hidden = !has || state.anglesBusy;
  $('#angles-hint').textContent = state.anglesBusy ? '正在比较切入点…' : has ? '选一个方向，再写各平台正文' : '';

  if (!has && state.anglesBusy) {
    box.innerHTML = '<div class="skeleton"><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div></div>';
  } else if (!has) {
    box.innerHTML = '<div class="empty">填好素材和平台后点“生成方向”，这里会给出 3 个切入方向。方向确认后才会写正文。</div>';
  } else {
    box.innerHTML = `<div class="angles" role="radiogroup">${job.angles.map((a, i) => {
      const f = a.fields;
      const last = state.anglesBusy && i === job.angles.length - 1;
      const meta = ['切入点', '平台分工', '待补证据'].filter((k) => f[k]).map((k) => `<div><dt>${k}</dt><dd>${escapeHtml(f[k])}</dd></div>`).join('');
      return `<button class="angle ${job.selected === i ? 'sel' : ''}" role="radio" aria-checked="${job.selected === i}" data-i="${i}" ${state.anglesBusy ? 'disabled' : ''}>
        <span class="radio"></span>
        <div class="angle-title"><span class="no">0${a.no}</span><span class="${last && !f['核心判断'] ? 'caret' : ''}">${escapeHtml(f['标题方向'] || '…')}</span></div>
        ${f['核心判断'] ? `<div class="angle-judge ${last && !meta ? 'caret' : ''}">${escapeHtml(f['核心判断'])}</div>` : ''}
        ${meta ? `<dl class="angle-meta ${last ? 'caret' : ''}">${meta}</dl>` : ''}
      </button>`;
    }).join('')}</div>`;
  }
  const err = $('#angles-err');
  err.hidden = !job.anglesError;
  if (job.anglesError) err.innerHTML = `<span>${escapeHtml(job.anglesError)}</span><button class="btn sm" data-act="retry-angles">重试</button>`;
  $('#confirm').hidden = job.selected < 0 || state.anglesBusy;
  if (!$('#confirm').hidden) $('#tweak').value = job.tweak || '';
}

function selectAngle(i) {
  state.job.selected = i;
  renderAngles();
  $('#tweak').focus();
}

// ---------- 第 4 步：结果 ----------
function startDrafts() {
  const job = state.job;
  const angle = job.angles[job.selected];
  if (!angle) return;
  job.tweak = $('#tweak').value.trim();
  const angleText = job.tweak ? `${angle.raw}\n用户调整：${job.tweak}` : angle.raw;
  stopDrafts();
  job.runs = {};
  const order = ORDER.filter((p) => job.platforms.includes(p));
  order.forEach((p) => { job.runs[p] = { text: '', status: 'wait', usage: null, error: '', payload: { material: job.material, note: job.note, angle: angleText } }; });
  state.activeTab = order[0];
  markIdeaUsed(job);
  renderResults();
  $('#sec-results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  // 并行发起：每个平台一条独立的流。
  order.forEach((p) => runDraft(p));
}

async function runDraft(p) {
  const job = state.job;
  const r = job.runs[p];
  const ctrl = new AbortController();
  state.ctrls[p] = ctrl;
  Object.assign(r, { text: '', status: 'run', usage: null, error: '' });
  paint(p);
  renderTopbar();
  try {
    const res = await callAgent('/draft', { ...r.payload, platform: p }, ctrl.signal);
    const ok = await readSSE(res, (ev) => {
      if (ev.type === 'meta') onMeta(ev);
      else if (ev.type === 'ai_response') { r.text += ev.content; paint(p); }
      else if (ev.type === 'usage') r.usage = ev;
      else if (ev.type === 'error_message') throw new Error(ev.content);
    });
    if (!ok) throw new Error('连接中断，请点“重写”');
    if (!r.text.trim()) throw new Error('模型没有返回正文，请检查模型设置后重试');
    if (state.job !== job || job.runs[p] !== r) return;
    await saveContent(p);
    r.status = 'ok';
  } catch (err) {
    if (ctrl.signal.aborted || err.name === 'AbortError') r.status = 'stop';
    else { r.status = 'err'; r.error = err.message; handleAuthError(err); }
  }
  if (state.job !== job || state.ctrls[p] !== ctrl) return;
  delete state.ctrls[p];
  paint(p);
  renderTopbar();
  saveJob();
}

function stopDrafts() { Object.values(state.ctrls).forEach((c) => c.abort()); state.ctrls = {}; }
function stopAll() { state.anglesCtrl?.abort(); stopDrafts(); }

function renderResults() {
  const job = state.job;
  const order = ORDER.filter((p) => job.runs[p]);
  const sec = $('#sec-results');
  sec.classList.toggle('muted', !order.length);
  const body = $('#results');
  if (!order.length) {
    $('#results-tools').hidden = true;
    body.innerHTML = '<div class="section" style="padding-top:0"><div class="empty">确认方向后，各平台正文会在这里并行生成。</div></div>';
    return;
  }
  $('#results-tools').hidden = false;
  if (!order.includes(state.activeTab)) state.activeTab = order[0];
  const split = state.layout === 'split';
  $$('#layout button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === state.layout)));
  body.innerHTML = `
    ${split ? '' : `<div class="results-head"><div class="tabs" role="tablist">${order.map((p) => `
      <button class="tab" role="tab" data-tab="${p}" aria-selected="${p === state.activeTab}">
        <span class="pdot" style="background:${PLATFORMS[p]?.color}"></span>${PLATFORMS[p].label}<span class="badge" data-role="tbadge"></span><span class="tmeta" data-role="tmeta"></span>
      </button>`).join('')}</div></div>`}
    <div class="outputs ${split ? 'split' : ''}" style="--cols:${order.length}">
      ${order.map((p) => `
      <section class="out" data-p="${p}" ${!split && p !== state.activeTab ? 'hidden' : ''}>
        <div class="out-bar">
          <span class="pname"><span class="pdot" style="background:${PLATFORMS[p]?.color}"></span>${PLATFORMS[p].label}</span>
          <span class="badge" data-role="badge"></span>
          <span class="stats" data-role="stats"></span>
          <span class="tools">
            <button class="btn sm" data-act="copy-body">复制正文</button>
            <button class="btn sm" data-act="copy-all">复制全部</button>
            <button class="btn sm ghost" data-act="retry">重写</button>
            <button class="btn sm ghost" data-act="stop">停止</button>
          </span>
        </div>
        <div class="out-body md" data-role="body"></div>
      </section>`).join('')}
    </div>`;
  order.forEach(paint);
}

function paint(p) {
  const r = state.job.runs[p];
  const el = $(`.out[data-p="${p}"]`);
  if (!r || !el) return;
  const body = $('[data-role=body]', el);
  const scroller = state.layout === 'split' ? body : document.scrollingElement;
  const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
  if (r.text || r.error) {
    body.innerHTML = renderMarkdown(r.text) + (r.error ? `<div class="alert"><span>${escapeHtml(r.error)}</span></div>` : '');
  } else {
    body.innerHTML = `<p class="out-empty">${r.status === 'run' ? '等待模型返回首个字…' : r.status === 'stop' ? '已停止，点“重写”重新生成。' : '排队中'}</p>`;
  }
  body.classList.toggle('caret', r.status === 'run' && !!r.text);
  if (r.status === 'run' && nearBottom && state.layout === 'split') body.scrollTop = body.scrollHeight;

  const [label, cls] = STATUS[r.status];
  const chars = extractSection(r.text).replace(/\s/g, '').length;
  const stats = [chars ? `${chars} 字` : '', r.usage ? `${r.usage.total_tokens.toLocaleString()} tokens` : ''].filter(Boolean).join(' · ');
  const badge = $('[data-role=badge]', el);
  badge.textContent = label;
  badge.className = `badge ${cls}`;
  $('[data-role=stats]', el).textContent = stats;
  $('[data-act=stop]', el).disabled = r.status !== 'run';
  $('[data-act=retry]', el).disabled = r.status === 'run';
  $('[data-act=copy-body]', el).disabled = !r.text;
  $('[data-act=copy-all]', el).disabled = !r.text;

  const tab = $(`.tab[data-tab="${p}"]`);
  if (tab) {
    const tb = $('[data-role=tbadge]', tab);
    tb.textContent = label;
    tb.className = `badge ${cls}`;
    $('[data-role=tmeta]', tab).textContent = chars ? `${chars}字` : '';
  }
}

function setTab(p) {
  state.activeTab = p;
  $$('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === p)));
  $$('.out').forEach((o) => { o.hidden = o.dataset.p !== p; });
}

async function copy(text, label) {
  if (!text.trim()) { toast('还没有内容'); return; }
  try { await navigator.clipboard.writeText(text); toast(`已复制${label}`); }
  catch { toast('复制失败，请手动选择文本'); }
}

// ---------- 重新打开写作任务 ----------
function openHistory(id) {
  const rec = readHistory().find((r) => r.id === id);
  if (!rec) { toast('这个任务的方向和过程只保存在生成它的浏览器里，这里只能查看稿件'); return; }
  stopAll();
  state.anglesBusy = false;
  state.job = { ...newJob(), ...rec, runs: rec.runs || {} };
  fillInput(state.job);
  renderAngles();
  renderResults();
  location.hash = '#/new';
  setTimeout(() => $('#sec-results').scrollIntoView({ block: 'start' }), 0);
}

// ---------- 事件 ----------
function bind() {
  window.addEventListener('hashchange', route);
  $('#menu').addEventListener('click', () => $('#app').classList.toggle('nav-open'));
  $('#scrim').addEventListener('click', () => $('#app').classList.remove('nav-open'));
  $('#nav-new').addEventListener('click', (e) => {
    if (state.view === 'new' && (state.job.angles.length || Object.keys(state.job.runs).length)) {
      e.preventDefault();
      stopAll();
      state.anglesBusy = false;
      state.job = newJob();
      fillInput({ material: '', note: '', platforms: [...DEFAULT_PLATFORMS] });
      renderIdeaRef();
      renderAngles();
      renderResults();
      renderTopbar();
      $('#material').focus();
    }
  });

  $('#material').addEventListener('input', updateCount);
  $('#material').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generateAngles(); });
  $('#gen').addEventListener('click', generateAngles);
  $('#regen').addEventListener('click', generateAngles);
  $('#angles').addEventListener('click', (e) => {
    const card = e.target.closest('.angle[data-i]');
    if (card && !card.disabled) selectAngle(Number(card.dataset.i));
  });
  $('#angles-err').addEventListener('click', (e) => { if (e.target.closest('[data-act=retry-angles]')) generateAngles(); });
  $('#tweak').addEventListener('keydown', (e) => { if (e.key === 'Enter') startDrafts(); });
  $('#go').addEventListener('click', startDrafts);

  $('#layout').addEventListener('click', (e) => {
    const b = e.target.closest('[data-layout]');
    if (!b) return;
    state.layout = b.dataset.layout;
    localStorage.setItem(LS.layout, state.layout);
    renderResults();
  });
  $('#results').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) return setTab(tab.dataset.tab);
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const p = btn.closest('.out').dataset.p;
    const r = state.job.runs[p];
    if (!r) return;
    if (btn.dataset.act === 'copy-body') copy(extractSection(r.text), `${PLATFORMS[p].label}正文`);
    if (btn.dataset.act === 'copy-all') copy(r.text, `${PLATFORMS[p].label}全部内容`);
    if (btn.dataset.act === 'stop') state.ctrls[p]?.abort();
    if (btn.dataset.act === 'retry') runDraft(p);
  });

  $('#st-access').addEventListener('click', () => openLock());
  $('#idea-ref').addEventListener('click', (e) => {
    if (e.target.closest('[data-act=unlink-idea]')) { state.job.idea = null; renderIdeaRef(); }
  });

  $('#lock-form').addEventListener('submit', submitLock);
  $('#lock-cancel').addEventListener('click', closeLock);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#lock').hidden) closeLock(); });
}

function renderPlatformPicker() {
  $('#platforms').innerHTML = PLATFORM_GROUPS.map((g) => `
    <div class="plat-group"><div class="plat-group-label">${g.label}</div><div class="platforms">
      ${PLATFORM_LIST.filter((p) => p.group === g.key).map((p) => `<label class="plat"><input type="checkbox" id="plat-${p.key}"><span><b><span class="pdot" style="background:${p.color}"></span>${p.label}</b><small>${p.hint}</small></span></label>`).join('')}
    </div></div>`).join('');
}

function renderBrand() {
  document.title = `${BRAND.name} · ${BRAND.tagline}`;
  $$('[data-brand]').forEach((el) => { el.innerHTML = `${LOGO_SVG}<span class="wordmark">${BRAND.wordmark}</span>`; });
}

function init() {
  renderBrand();
  renderPlatformPicker();
  applyTheme();
  bind();
  try {
    const saved = JSON.parse(localStorage.getItem(LS.input) || 'null');
    if (saved) state.job = { ...state.job, material: saved.material || '', note: saved.note || '', platforms: saved.platforms?.filter((p) => ORDER.includes(p)).length ? saved.platforms.filter((p) => ORDER.includes(p)) : [...DEFAULT_PLATFORMS] };
  } catch { /* 忽略 */ }
  fillInput(state.job);
  writeHistory(readHistory());
  renderAngles();
  renderResults();
  route();
  refreshModel();
  window.addEventListener('storage', e => { if (e.key === 'wren_model') refreshModel(); });
  if (!getCode()) openLock();
}

init();
