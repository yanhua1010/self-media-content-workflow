// /api/contents —— 内容库：生成的稿件、手动录入和 CSV 导入的已发布内容。
import { handler, query, readJson, bad, int, str } from '../_lib/http.js';
import { normalizePlatform } from '../_lib/platforms.js';

const PUBLISH_FIELDS = ['status', 'url', 'published_at', 'views', 'likes', 'comments', 'shares', 'saves'];

// 导入的行没有 id 时按 链接 或 标题+发布时间 生成稳定 id，重复导入只会更新不会重复
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

export function cleanContent(r, source) {
  const platform = normalizePlatform(r.platform);
  if (!platform) throw bad(`不支持的平台：${r.platform}`);
  const published = r.published_at ? new Date(r.published_at) : null;
  if (published && Number.isNaN(published.getTime())) throw bad(`发布时间格式不对：${r.published_at}`);
  const url = str(r.url, 500);
  return {
    id: str(r.id, 120) || (url || r.title ? `c:${platform}:${fnv(url || `${r.title}|${published ? published.toISOString() : ''}`)}` : crypto.randomUUID()),
    job_id: str(r.job_id, 120),
    platform,
    title: str(r.title, 300),
    body: str(r.body, 60000),
    angle: str(r.angle, 3000),
    material: str(r.material, 9000),
    idea_id: str(r.idea_id, 120),
    status: r.status === 'published' || url || published ? 'published' : 'draft',
    url,
    published_at: published ? published.toISOString() : null,
    views: int(r.views), likes: int(r.likes), comments: int(r.comments), shares: int(r.shares), saves: int(r.saves),
    source: str(r.source, 20) || source || 'studio',
    is_sample: !!r.is_sample,
    created_at: r.created_at || undefined,
  };
}

export const onRequestGet = handler(async ({ request, db }) => {
  const q = query(request);
  const eq = {};
  if (q.status) eq.status = q.status;
  if (q.platform) eq.platform = q.platform;
  if (q.job_id) eq.job_id = q.job_id;
  if (q.id) eq.id = q.id;
  const rows = await db.select('contents', { eq, order: ['updated_at', false], limit: Math.min(int(q.limit) || 500, 1000) });
  return { items: rows };
});

export const onRequestPost = handler(async ({ request, db }) => {
  const body = await readJson(request);
  const rows = Array.isArray(body.rows) ? body.rows : body.row ? [body.row] : [];
  if (!rows.length) throw bad('没有要保存的内容');
  if (rows.length > 1000) throw bad('一次最多 1000 条');
  const clean = rows.map((r) => cleanContent(r, body.source));
  // 小批量（生成稿件、编辑单条）时合并已有行：保留 created_at；preserve=true 时不覆盖发布信息和数据
  if (clean.length <= 20) {
    for (const row of clean) {
      const [old] = await db.select('contents', { eq: { id: row.id }, limit: 1 });
      if (!old) continue;
      row.created_at = old.created_at;
      if (body.preserve) for (const k of PUBLISH_FIELDS) row[k] = old[k];
    }
  }
  return { items: await db.upsert('contents', clean) };
});

export const onRequestDelete = handler(async ({ request, db }) => {
  const { id } = query(request);
  if (!id) throw bad('缺少 id');
  await db.remove('contents', { id });
  return { ok: true };
});
