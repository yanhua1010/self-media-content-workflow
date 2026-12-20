// /api/settings —— 关注关键词、热点源开关等。
import { handler, readJson, bad } from '../_lib/http.js';

export const DEFAULT_SETTINGS = {
  keywords: ['AI 工具', '出海', '独立开发', 'vibe coding', 'AI agent', 'indie hacker', 'SaaS', 'Claude', 'Cursor'],
  sources: { hackernews: true, github: true, producthunt: true, v2ex: true, zhihu: true, reddit: true, x: true },
  subreddits: ['SideProject', 'indiehackers', 'SaaS', 'ChatGPT'],
  x_handle: '',
};

export async function readSettings(db) {
  const rows = await db.select('settings', {});
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) if (r.key in out) out[r.key] = r.value;
  return out;
}

export const onRequestGet = handler(async ({ db }) => readSettings(db));

export const onRequestPost = handler(async ({ request, db }) => {
  const body = await readJson(request);
  const rows = [];
  for (const [key, value] of Object.entries(body)) {
    if (!(key in DEFAULT_SETTINGS)) throw bad(`未知设置：${key}`);
    if (key === 'keywords' || key === 'subreddits') {
      if (!Array.isArray(value)) throw bad(`${key} 应为数组`);
      rows.push({ key, value: [...new Set(value.map((v) => String(v).trim()).filter(Boolean))].slice(0, 30) });
    } else if (key === 'sources') {
      rows.push({ key, value: Object.fromEntries(Object.entries(value || {}).map(([k, v]) => [k, !!v])) });
    } else {
      rows.push({ key, value: String(value || '').trim().replace(/^@/, '').slice(0, 50) });
    }
  }
  if (rows.length) await db.upsert('settings', rows);
  return readSettings(db);
});
