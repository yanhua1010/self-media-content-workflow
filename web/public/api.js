import * as accounts from './local/accounts.js';
import * as contents from './local/contents.js';
import * as dashboard from './local/dashboard.js';
import * as ideas from './local/ideas.js';
import * as sample from './local/sample.js';
import * as settings from './local/settings.js';
import { localDB } from './local/store.js';
import { saveX } from './local/x-sync.js';

export const LS = { input: 'studio_input', history: 'studio_history', theme: 'studio_theme', layout: 'studio_layout',
  profile: 'wren_profile', model: 'wren_model', token: 'wren_x_token' };
const local = { accounts, contents, dashboard, ideas, sample, settings };

async function remote(path, method, body, token) {
  const res = await fetch('/api/' + path, {
    method, redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-bearer-token': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `请求失败（${res.status}）`);
  return data;
}

let personal;
export function resetPersonalFeed() { personal = undefined; }
async function trends(db, method) {
  const { sources, keywords, subreddits } = await settings.readSettings(db);
  const token = localStorage.getItem(LS.token);
  const search = {};
  if (sources.x !== false && token) search.keywords = keywords;
  if (sources.reddit !== false && JSON.stringify(subreddits) !== JSON.stringify(settings.DEFAULT_SETTINGS.subreddits)) search.subreddits = subreddits;
  const query = JSON.stringify(search);
  async function extra() {
    if (!Object.keys(search).length) return { sources: [], items: [] };
    if (personal?.query === query && personal.token === token && Date.now() - personal.time < 60000) return personal.result;
    const result = await remote('search', 'POST', search, search.keywords ? token : null).catch(() => ({
      sources: Object.keys(search).map(k => k === 'keywords' ? { key: 'x', label: 'X 搜索' } : { key: 'reddit', label: 'Reddit' }), items: [],
    }));
    personal = { query, token, result, time: Date.now() };
    return result;
  }
  const feed = await remote('trends', method);
  if (!feed.fetched_at) return feed;
  const personalFeed = await extra();
  const labels = [...personalFeed.sources];
  if (!token && sources.x !== false) labels.push({ key: 'x', label: 'X 搜索', unconfigured: true });
  const enabled = k => sources[k] !== false && !(k === 'reddit' && search.subreddits);
  const items = [...feed.items.filter(i => enabled(i.source)), ...personalFeed.items];
  for (const i of items) {
    const hay = (i.title + ' ' + (i.summary || '')).toLowerCase();
    i.matched = keywords.filter(k => k && hay.includes(k.toLowerCase()));
  }
  return { ...feed, sources: [...feed.sources.filter(s => enabled(s.key)), ...labels],
    items: items.sort((a, b) => b.matched.length - a.matched.length) };
}

export async function api(path, { method = 'GET', body = {}, query = {} } = {}) {
  if (path === 'status') return remote('status', 'GET');
  const db = await localDB();
  if (path === 'trends') return trends(db, method);
  if (path === 'x-sync') {
    const token = localStorage.getItem(LS.token);
    if (!token) throw new Error('请先在设置中填写 X Bearer Token');
    const handle = body.handle || (await settings.readSettings(db)).x_handle;
    return saveX(db, await remote('x-sync', 'POST', { handle }, token));
  }
  const action = method === 'DELETE' ? 'remove' : method.toLowerCase();
  return local[path][action]({ db, body, query });
}

export async function syncX(button, handle) {
  const text = button.textContent;
  button.disabled = true;
  button.textContent = '同步中…';
  try {
    const result = await api('x-sync', { method: 'POST', body: { handle } });
    return `@${result.handle} 已同步 · ${result.followers} 粉丝 · ${result.count} 条帖子`;
  } finally { button.disabled = false; button.textContent = text; }
}
