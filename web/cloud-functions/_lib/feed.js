import { readSettings } from '../api/settings.js';
import { fetchTrends, SOURCES, matchKeywords } from './trends.js';

const key = 'trends_cache';
const pending = new Map();

export async function cached(db) {
  const [row] = await db.select('settings', { eq: { key } });
  return row?.value || { fetched_at: null, sources: [], items: [] };
}

export async function displayFeed(db, feed) {
  const { keywords, sources } = await readSettings(db);
  return {
    ...feed,
    sources: feed.sources.filter(s => sources[s.key] !== false),
    items: feed.items.filter(i => sources[i.source] !== false)
      .map(i => ({ ...i, matched: matchKeywords(i, keywords) }))
      .sort((a, b) => b.matched.length - a.matched.length),
  };
}

// 同一实例合并并发刷新。跨实例通过持久化的抓取时间节流。
export function refresh({ db, env }, cron = false) {
  const scope = env.LOCAL_STORE_FILE || env.MY_PG_URL;
  if (!pending.has(scope)) pending.set(scope, update(db, env, cron).finally(() => pending.delete(scope)));
  return pending.get(scope);
}

async function update(db, env, cron) {
  const old = await cached(db);
  const remaining = (cron ? 1800 : 60) - Math.floor((Date.now() - Date.parse(old.fetched_at)) / 1000);
  if (remaining > 0) return { ...old, retry_after: remaining };
  const settings = await readSettings(db);
  // 无口令的定时入口不能触发需要令牌的 X 查询。
  const only = Object.keys(SOURCES).filter(k => settings.sources[k] !== false && !(cron && k === 'x'));
  const feed = await fetchTrends({ env, settings, only });
  if (cron && settings.sources.x !== false) {
    const x = old.sources.find(s => s.key === 'x');
    if (env.X_BEARER_TOKEN && x?.ok) {
      feed.sources.push({ ...x, cached_at: x.cached_at || old.fetched_at });
      feed.items.push(...old.items.filter(i => i.source === 'x'));
    } else {
      feed.sources.push({ key: 'x', label: SOURCES.x.label, ok: false, unconfigured: !env.X_BEARER_TOKEN, error: '请手动刷新' });
    }
  }
  await db.upsert('settings', { key, value: feed });
  return feed;
}
