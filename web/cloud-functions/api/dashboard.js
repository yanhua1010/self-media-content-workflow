// /api/dashboard —— 看板原始数据：账号、粉丝快照、已发布内容。聚合在前端做（数据量小，逻辑可单测）。
import { handler, query, int } from '../_lib/http.js';

export const onRequestGet = handler(async ({ request, db }) => {
  const days = Math.min(Math.max(int(query(request).days) || 30, 7), 180);
  const since = new Date(Date.now() - days * 2 * 86400_000);
  const [accounts, snapshots, contents] = await Promise.all([
    db.select('accounts', {}),
    db.select('snapshots', { gte: { date: since.toISOString().slice(0, 10) } }),
    db.select('contents', { eq: { status: 'published' }, order: ['published_at', false], limit: 1000 }),
  ]);
  return {
    accounts,
    snapshots,
    contents: contents.map(({ body, material, angle, ...c }) => c),
  };
});
