import { PLATFORMS, parseAngles, renderMarkdown, extractSection, readSSE, escapeHtml } from './lib.js';

const $ = (s) => document.querySelector(s);
const LS = { code: 'studio_access_code', draft: 'studio_input' };

const state = {
  platforms: new Set(['x', 'xiaohongshu', 'wechat']),
  conversationId: crypto.randomUUID(),
  anglesText: '',
  angles: [],
  selected: -1,
  anglesCtrl: null,
  runs: {}, // platform → { text, status, ctrl, usage }
  model: '',
};

// ---------- 访问口令 ----------
function getCode() { return localStorage.getItem(LS.code) || ''; }
function openLock(msg) {
  $('#lock').hidden = false;
  $('#lock-msg').textContent = msg || '部署者设置了访问口令，避免模型额度被别人刷掉。';
  setTimeout(() => $('#lock-input').focus(), 50);
}
async function submitLock(e) {
  e.preventDefault();
  const code = $('#lock-input').value.trim();
  if (!code) return;
  $('#lock-btn').disabled = true;
  try {
    const res = await fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `校验失败（${res.status}）`);
    localStorage.setItem(LS.code, code);
    $('#lock').hidden = true;
    toast('已解锁');
  } catch (err) {
    $('#lock-msg').textContent = err.message;
  } finally {
    $('#lock-btn').disabled = false;
  }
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

function setStep(n) {
  document.querySelectorAll('.steps span').forEach((el, i) => {
    el.className = i + 1 < n ? 'done' : i + 1 === n ? 'on' : '';
  });
}

function setModel(meta) {
  if (!meta?.model || state.model === meta.model) return;
  state.model = meta.model;
  $('#model').innerHTML = `<i>●</i>${escapeHtml(meta.model)}${meta.provider === 'makers-gateway' ? ' · Makers AI Gateway' : ''}`;
  $('#model').hidden = false;
}

async function callAgent(path, body, signal) {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'makers-conversation-id': state.conversationId, // Makers 约定：每个 Agent 请求都带会话 ID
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

function handleAuthError(err) {
  if (err.status === 401 || err.status === 503) {
    if (err.status === 401) localStorage.removeItem(LS.code);
    openLock(err.message);
    return true;
  }
  return false;
}

function input() {
  return {
    material: $('#material').value.trim(),
    note: $('#note').value.trim(),
    platforms: [...state.platforms],
  };
}

function saveInput() {
  localStorage.setItem(LS.draft, JSON.stringify(input()));
}

// ---------- 第一步：方向 ----------
async function generateAngles() {
  const { material, note, platforms } = input();
  if (!material) { toast('先输入选题或素材'); $('#material').focus(); return; }
  if (!platforms.length) { toast('至少选一个平台'); return; }
  if (!getCode()) { openLock(); return; }
  saveInput();

  state.anglesCtrl?.abort();
  Object.values(state.runs).forEach((r) => r.ctrl?.abort());
  state.conversationId = crypto.randomUUID();
  state.anglesText = '';
  state.angles = [];
  state.selected = -1;
  state.anglesCtrl = new AbortController();
  $('#step2').hidden = false;
  $('#step3').hidden = true;
  $('#angles-err').hidden = true;
  $('#confirm').hidden = true;
  $('#gen-angles').disabled = true;
  $('#regen').disabled = true;
  renderAngles(true);
  setStep(2);
  $('#step2').scrollIntoView({ behavior: 'smooth', block: 'start' });

  try {
    const res = await callAgent('/angles', { material, note, platforms }, state.anglesCtrl.signal);
    const ok = await readSSE(res, (ev) => {
      if (ev.type === 'meta') setModel(ev);
      else if (ev.type === 'ai_response') {
        state.anglesText += ev.content;
        state.angles = parseAngles(state.anglesText);
        renderAngles(true);
      } else if (ev.type === 'error_message') throw new Error(ev.content);
    });
    if (!ok) throw new Error('连接中断，请重试');
    if (!state.angles.length) throw new Error('模型没有按格式返回方向，请重试');
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (!handleAuthError(err)) {
      $('#angles-err').textContent = err.message;
      $('#angles-err').hidden = false;
    }
  } finally {
    $('#gen-angles').disabled = false;
    $('#regen').disabled = false;
    renderAngles(false);
  }
}

function renderAngles(streaming) {
  const box = $('#angles');
  const cards = state.angles.map((a, i) => {
    const f = a.fields;
    const last = streaming && i === state.angles.length - 1;
    const dl = ['核心判断', '切入点', '平台分工', '待补证据']
      .filter((k) => f[k])
      .map((k) => `<dt>${k}</dt><dd>${escapeHtml(f[k])}</dd>`).join('');
    return `<button class="angle ${state.selected === i ? 'sel' : ''}" data-i="${i}" ${streaming ? 'disabled' : ''}>
      <div class="no"><span>方向 ${a.no}</span><span class="pick">${state.selected === i ? '已选 ✓' : streaming ? '' : '点击选择'}</span></div>
      <h3 class="${last && !dl ? 'caret' : ''}">${escapeHtml(f['标题方向'] || '')}</h3>
      <dl class="${last && dl ? 'caret' : ''}">${dl}</dl>
    </button>`;
  });
  for (let i = cards.length; i < 3 && streaming; i++) {
    cards.push(`<div class="angle ghost">${i === cards.length ? '正在比较切入点…' : ''}</div>`);
  }
  box.innerHTML = cards.join('');
}

function selectAngle(i) {
  state.selected = i;
  renderAngles(false);
  $('#confirm').hidden = false;
  $('#tweak').focus();
}

// ---------- 第二步：分平台正文 ----------
function startDrafts() {
  const angle = state.angles[state.selected];
  if (!angle) return;
  const { material, note, platforms } = input();
  const tweak = $('#tweak').value.trim();
  const angleText = tweak ? `${angle.raw}\n用户调整：${tweak}` : angle.raw;

  Object.values(state.runs).forEach((r) => r.ctrl?.abort());
  state.runs = {};
  const order = Object.keys(PLATFORMS).filter((p) => platforms.includes(p));
  $('#results').style.setProperty('--cols', String(Math.min(order.length, 3)));
  $('#results').innerHTML = order.map((p) => `
    <section class="panel" data-p="${p}">
      <div class="panel-h">
        <span class="pname"><span class="dot"></span>${PLATFORMS[p].label}</span>
        <span class="pill" data-role="status">排队中</span>
        <span class="meta" data-role="meta"></span>
      </div>
      <div class="panel-b md" data-role="body"></div>
      <div class="panel-f">
        <button class="btn sm" data-act="copy-body">复制正文</button>
        <button class="btn sm" data-act="copy-all">复制全部</button>
        <span class="spacer"></span>
        <button class="btn sm" data-act="stop">停止</button>
        <button class="btn sm" data-act="retry">重写</button>
      </div>
    </section>`).join('');
  $('#step3').hidden = false;
  setStep(3);
  $('#step3').scrollIntoView({ behavior: 'smooth', block: 'start' });
  // 并行发起：每个平台一个独立的流，三栏同时出字。
  order.forEach((p) => runDraft(p, { material, note, angle: angleText }));
}

function panel(p) { return document.querySelector(`.panel[data-p="${p}"]`); }

function paint(p) {
  const r = state.runs[p];
  const el = panel(p);
  if (!el || !r) return;
  const body = el.querySelector('[data-role=body]');
  const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
  body.innerHTML = renderMarkdown(r.text) + (r.error ? `<div class="err-box">${escapeHtml(r.error)}</div>` : '');
  body.classList.toggle('caret', r.status === 'run');
  if (atBottom && r.status === 'run') body.scrollTop = body.scrollHeight;
  const status = el.querySelector('[data-role=status]');
  const map = { wait: ['排队中', ''], run: ['生成中', 'run'], ok: ['完成', 'ok'], err: ['失败', 'err'], stop: ['已停止', ''] };
  status.textContent = map[r.status][0];
  status.className = `pill ${map[r.status][1]}`;
  const chars = extractSection(r.text).replace(/\s/g, '').length;
  el.querySelector('[data-role=meta]').textContent = [chars ? `正文 ${chars} 字` : '', r.usage ? `${r.usage.total_tokens} tokens` : ''].filter(Boolean).join(' · ');
  el.querySelector('[data-act=stop]').disabled = r.status !== 'run';
  el.querySelector('[data-act=retry]').disabled = r.status === 'run';
}

async function runDraft(p, payload) {
  const ctrl = new AbortController();
  const r = (state.runs[p] = { text: '', status: 'run', ctrl, payload, usage: null, error: '' });
  paint(p);
  try {
    const res = await callAgent('/draft', { ...payload, platform: p }, ctrl.signal);
    const ok = await readSSE(res, (ev) => {
      if (ev.type === 'meta') setModel(ev);
      else if (ev.type === 'ai_response') { r.text += ev.content; paint(p); }
      else if (ev.type === 'usage') r.usage = ev;
      else if (ev.type === 'error_message') throw new Error(ev.content);
    });
    if (!ok) throw new Error('连接中断，请点“重写”');
    r.status = 'ok';
  } catch (err) {
    if (err.name === 'AbortError') { r.status = 'stop'; }
    else {
      r.status = 'err';
      r.error = err.message;
      handleAuthError(err);
    }
  }
  paint(p);
}

async function copy(text, label) {
  if (!text.trim()) { toast('还没有内容'); return; }
  try { await navigator.clipboard.writeText(text); toast(`已复制${label}`); }
  catch { toast('复制失败，请手动选择文本'); }
}

// ---------- 事件 ----------
function bind() {
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const p = chip.dataset.p;
      state.platforms.has(p) ? state.platforms.delete(p) : state.platforms.add(p);
      chip.setAttribute('aria-pressed', String(state.platforms.has(p)));
    });
  });
  $('#material').addEventListener('input', () => { $('#count').textContent = `${$('#material').value.length} / 8000`; });
  $('#material').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generateAngles(); });
  $('#gen-angles').addEventListener('click', generateAngles);
  $('#regen').addEventListener('click', generateAngles);
  $('#angles').addEventListener('click', (e) => {
    const card = e.target.closest('.angle[data-i]');
    if (card && !card.disabled) selectAngle(Number(card.dataset.i));
  });
  $('#go').addEventListener('click', startDrafts);
  $('#results').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const p = btn.closest('.panel').dataset.p;
    const r = state.runs[p];
    if (!r) return;
    if (btn.dataset.act === 'copy-body') copy(extractSection(r.text), `${PLATFORMS[p].label}正文`);
    if (btn.dataset.act === 'copy-all') copy(r.text, `${PLATFORMS[p].label}全部内容`);
    if (btn.dataset.act === 'stop') r.ctrl?.abort();
    if (btn.dataset.act === 'retry') runDraft(p, r.payload);
  });
  $('#lock-form').addEventListener('submit', submitLock);
  $('#lock-open').addEventListener('click', () => openLock());
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS.draft) || 'null');
    if (saved) {
      $('#material').value = saved.material || '';
      $('#note').value = saved.note || '';
      if (Array.isArray(saved.platforms) && saved.platforms.length) state.platforms = new Set(saved.platforms);
    }
  } catch { /* 忽略 */ }
  document.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(state.platforms.has(c.dataset.p))));
  $('#count').textContent = `${$('#material').value.length} / 8000`;
}

bind();
restore();
setStep(1);
if (!getCode()) openLock();
