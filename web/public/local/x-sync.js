import { accountId, todayISO } from './accounts.js';

export async function saveX(db, { posts, ...account }) {
  const id = accountId('x', account.handle);
  const date = todayISO();
  await db.upsert('accounts', { ...account, id, platform: 'x', connector: 'x-api' });
  await db.upsert('snapshots', { id: id + ':' + date, account_id: id, date, platform: 'x', followers: account.followers });
  // 按帖子编号合并用户在内容库填过的链接，保留文稿、原始选题和任务关联。
  const existing = await db.select('contents', { eq: { platform: 'x', status: 'published' } });
  const byId = new Map();
  for (const item of existing) {
    const number = item.url?.match(/^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:\w+|i\/web)\/status\/(\d+)(?:[/?#]|$)/i)?.[1];
    if (number && !item.is_sample) byId.set('x:' + number, item);
  }
  const rows = posts.map(post => {
    const old = byId.get(post.id);
    if (!old) return post;
    const merged = { ...old, published_at: post.published_at || old.published_at };
    for (const metric of ['views', 'likes', 'comments', 'shares', 'saves']) merged[metric] = post[metric] ?? old[metric];
    return merged;
  });
  if (rows.length) await db.upsert('contents', rows);
  return { ...account, count: rows.length };
}
