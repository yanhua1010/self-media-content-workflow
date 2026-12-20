// /api/ideas —— 创意池：从热点收藏或手动添加。
import { handler, query, readJson, bad, str } from '../_lib/http.js';

export const onRequestGet = handler(async ({ db }) => ({ items: await db.select('ideas', { order: ['created_at', false] }) }));

export const onRequestPost = handler(async ({ request, db }) => {
  const b = await readJson(request);
  const title = str(b.title, 300)?.trim();
  if (!title) throw bad('缺少标题');
  // 热点重复收藏时保留用户备注和归档状态。
  if (b.trend_id && !b.id) {
    const [existing] = await db.select('ideas', { eq: { id: `idea:${b.trend_id}` } });
    if (existing) return { item: existing };
  }
  const status = ['new', 'used', 'archived'].includes(b.status) ? b.status : 'new';
  const row = {
    id: str(b.id, 120) || (b.trend_id ? `idea:${b.trend_id}` : crypto.randomUUID()),
    title, url: str(b.url, 500), source: str(b.source, 40) || 'manual', summary: str(b.summary, 2000),
    note: str(b.note, 2000), status, trend_id: str(b.trend_id, 200), is_sample: !!b.is_sample, created_at: b.created_at || undefined,
  };
  const [saved] = await db.upsert('ideas', row);
  return { item: saved };
});

export const onRequestDelete = handler(async ({ request, db }) => {
  const { id } = query(request);
  if (!id) throw bad('缺少 id');
  await db.remove('ideas', { id });
  return { ok: true };
});
