import { fetchTrends } from './trends.js';

const pending = new Map();
const empty = () => ({ fetched_at: null, sources: [], items: [] });

// 只写所有用户共用的公开源。用户关键词、X、个人订阅不进入共享缓存。
async function cache(env) {
  if (env.LOCAL_TRENDS_FILE) {
    const fs = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    const file = env.LOCAL_TRENDS_FILE;
    return {
      async read() {
        try { return JSON.parse(await fs.readFile(file, 'utf8')); }
        catch (err) { if (err.code === 'ENOENT') return null; throw err; }
      },
      async write(feed) {
        await fs.mkdir(dirname(file), { recursive: true });
        await fs.writeFile(file + '.tmp', JSON.stringify(feed));
        await fs.rename(file + '.tmp', file);
      },
    };
  }
  const { getStore } = await import('@edgeone/pages-blob');
  const store = getStore({ name: 'wren-trends', consistency: 'strong' });
  return {
    read: () => store.get('daily.json', { type: 'json' }),
    write: feed => store.set('daily.json', JSON.stringify(feed)),
  };
}

export async function cached(env) {
  return (await (await cache(env)).read()) || empty();
}

export function refresh(env, cron = false) {
  const scope = env.LOCAL_TRENDS_FILE || 'daily';
  if (!pending.has(scope)) pending.set(scope, update(env, cron).finally(() => pending.delete(scope)));
  return pending.get(scope);
}

async function update(env, cron) {
  const storage = await cache(env);
  const old = await storage.read();
  const remaining = (cron ? 1800 : 60) - Math.floor((Date.now() - Date.parse(old?.fetched_at)) / 1000);
  if (remaining > 0) return { ...old, retry_after: remaining };
  const feed = await fetchTrends({ settings: { sources: { x: false }, subreddits: ['SideProject', 'indiehackers', 'SaaS', 'ChatGPT'] } });
  await storage.write(feed);
  return feed;
}
