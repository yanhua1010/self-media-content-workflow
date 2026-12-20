import { PLATFORM_LIST, PLATFORM_GROUPS, PLATFORM_KEYS, DEFAULT_PLATFORMS } from './platforms.js';
import { BRAND, LOGO_SVG } from './brand.js';
import { PLATFORMS, parseAngles, renderMarkdown, extractSection, readSSE, escapeHtml, upsertHistory, formatTime } from './lib.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const LS = { code: 'studio_access_code', input: 'studio_input', history: 'studio_history', theme: 'studio_theme', layout: 'studio_layout' };
const ORDER = PLATFORM_KEYS;
const STATUS = { wait: ['排队中', ''], run: ['生成中', 'run'], ok: ['完成', 'ok'], err: ['失败', 'err'], stop: ['已停止', ''] };

const state = {
  view: 'new',
  model: null,
  anglesBusy: false,
  anglesCtrl: null,
  ctrls: {},
  activeTab: 'x',
  layout: localStorage.getItem(LS.layout) === 'split' ? 'split' : 'tabs',
  job: newJob(),
};

function newJob() {
  return { id: crypto.randomUUID(), createdAt: Date.now(), material: '', note: '', platforms: [...DEFAULT_PLATFORMS], anglesText: '', angles: [], selected: -1, tweak: '', runs: {} };
}

// ---------- 通用 ----------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
}

function getCode() { return localStorage.getItem(LS.code) || ''; }

function readHistory() {
  try { return JSON.parse(localStorage.getItem(LS.history) || '[]'); } catch { return []; }
}
function writeHistory(list) {
  localStorage.setItem(LS.history, JSON.stringify(list));
  $('#history-count').textContent = list.length ? String(list.length) : '';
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
  const sel = $('#theme');
  if (sel) sel.value = pref;
}
media.addEventListener('change', applyTheme);

// ---------- 顶栏状态 ----------
function renderTopbar() {
  const crumbs = { new: '新建文案', history: '历史记录', settings: '设置' };
  $('#crumb').innerHTML = `<span class="root">工作台 / </span><b>${crumbs[state.view]}</b>`;

  const m = $('#st-model');
  if (state.model) {
    m.className = 'status model ok';
    m.innerHTML = `<span class="dot"></span><span class="label">${escapeHtml(state.model.model)}${state.model.provider === 'makers-gateway' ? ' · AI Gateway' : ' · 自带 Key'}</span>`;
    m.title = `当前模型：${state.model.model}`;
  } else {
    m.className = 'status model';
    m.innerHTML = '<span class="dot"></span><span class="label">模型：首次生成后显示</span>';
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
  const v = (location.hash.replace(/^#\/?/, '') || 'new').split('?')[0];
  state.view = ['new', 'history', 'settings'].includes(v) ? v : 'new';
  for (const name of ['new', 'history', 'settings']) $(`#view-${name}`).hidden = name !== state.view;
  $$('.nav-item[data-view]').forEach((el) => el.setAttribute('aria-current', el.dataset.view === state.view ? 'page' : 'false'));
  $('#app').classList.remove('nav-open');
  if (state.view === 'history') renderHistory();
  if (state.view === 'settings') renderSettings();
  renderTopbar();
  window.scrollTo(0, 0);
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
    renderTopbar();
    if (state.view === 'settings') renderSettings();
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
  state.job = { ...newJob(), ...input };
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
    r.status = 'ok';
  } catch (err) {
    if (err.name === 'AbortError') r.status = 'stop';
    else { r.status = 'err'; r.error = err.message; handleAuthError(err); }
  }
  if (state.job !== job) return;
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

// ---------- 历史 ----------
function renderHistory() {
  const list = readHistory();
  const box = $('#history-body');
  $('#history-clear').hidden = !list.length;
  if (!list.length) {
    box.innerHTML = '<div class="section"><div class="empty">还没有记录。生成过的各平台正文会自动保存在这个浏览器里，不会上传到服务器。</div></div>';
    return;
  }
  box.innerHTML = `<table class="table"><thead><tr><th>时间</th><th>选题 / 方向</th><th class="t-plat">平台</th><th></th></tr></thead><tbody>${list.map((j) => {
    const angle = j.angles?.[j.selected]?.fields?.['标题方向'] || '（未选方向）';
    const plats = Object.entries(j.runs || {}).map(([p, r]) => `<span><span class="pdot" style="background:${PLATFORMS[p]?.color}"></span>${PLATFORMS[p]?.label || p}${r.status === 'ok' ? '' : '·未完成'}</span>`).join('');
    return `<tr data-id="${j.id}">
      <td class="t-time">${formatTime(j.updatedAt || j.createdAt)}</td>
      <td class="t-main"><b>${escapeHtml(angle)}</b><span>${escapeHtml(j.material.slice(0, 80))}</span></td>
      <td class="t-plat">${plats}</td>
      <td style="text-align:right"><button class="btn sm ghost danger" data-del="${j.id}">删除</button></td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

function openHistory(id) {
  const rec = readHistory().find((r) => r.id === id);
  if (!rec) return;
  stopAll();
  state.anglesBusy = false;
  state.job = { ...newJob(), ...rec, runs: rec.runs || {} };
  fillInput(state.job);
  renderAngles();
  renderResults();
  location.hash = '#/new';
  setTimeout(() => $('#sec-results').scrollIntoView({ block: 'start' }), 0);
}

// ---------- 设置 ----------
function renderSettings() {
  const code = getCode();
  $('#set-code-state').textContent = code ? `已保存（${'•'.repeat(Math.min(code.length, 8))}）` : '未设置';
  $('#set-code-clear').hidden = !code;
  $('#set-model').textContent = state.model ? `${state.model.model}（${state.model.provider === 'makers-gateway' ? 'Makers AI Gateway' : '自带 DeepSeek Key'}）` : '首次生成后显示';
  $('#set-history').textContent = `${readHistory().length} 条`;
  applyTheme();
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

  $('#history-body').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      writeHistory(readHistory().filter((r) => r.id !== del.dataset.del));
      renderHistory();
      return;
    }
    const row = e.target.closest('tr[data-id]');
    if (row) openHistory(row.dataset.id);
  });
  $('#history-clear').addEventListener('click', () => { writeHistory([]); renderHistory(); toast('已清空本地历史'); });

  $('#st-access').addEventListener('click', () => openLock());
  $('#set-code-change').addEventListener('click', () => openLock());
  $('#set-code-clear').addEventListener('click', () => { localStorage.removeItem(LS.code); renderSettings(); renderTopbar(); toast('已清除口令'); });
  $('#theme').addEventListener('change', (e) => { localStorage.setItem(LS.theme, e.target.value); applyTheme(); });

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
  if (!getCode()) openLock();
}

init();
