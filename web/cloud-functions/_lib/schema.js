// 表结构的代码侧描述，与 db/migrations/0001_init.sql 保持一致。
// 两个存储实现（Makers PostgreSQL / 本地文件）都按这里的列做归一化，
// 这样批量 upsert 时每行的键完全相同（PostgREST 的要求），本地替身的行为也一致。

export const TABLES = {
  accounts: ['id', 'platform', 'handle', 'display_name', 'followers', 'connector', 'is_sample', 'updated_at'],
  snapshots: ['id', 'account_id', 'platform', 'date', 'followers', 'is_sample'],
  contents: ['id', 'job_id', 'platform', 'title', 'body', 'angle', 'material', 'idea_id', 'status', 'url', 'published_at',
    'views', 'likes', 'comments', 'shares', 'saves', 'source', 'is_sample', 'created_at', 'updated_at'],
  ideas: ['id', 'title', 'url', 'source', 'summary', 'note', 'status', 'trend_id', 'is_sample', 'created_at'],
  trends: ['id', 'source', 'title', 'url', 'summary', 'score', 'score_label', 'author', 'published_at', 'fetched_at'],
  settings: ['key', 'value', 'updated_at'],
};

export const PRIMARY = { settings: 'key' };
export const pk = (table) => PRIMARY[table] || 'id';

const DEFAULTS = {
  accounts: { connector: 'manual', is_sample: false },
  snapshots: { is_sample: false },
  contents: { status: 'draft', source: 'studio', is_sample: false },
  ideas: { status: 'new', is_sample: false },
  trends: {},
  settings: {},
};

export function normalizeRow(table, row, now = new Date().toISOString()) {
  const cols = TABLES[table];
  if (!cols) throw new Error(`未知表：${table}`);
  const out = {};
  for (const c of cols) {
    let v = row[c];
    if (v === undefined) v = DEFAULTS[table][c];
    if (v === undefined && (c === 'updated_at' || c === 'created_at' || c === 'fetched_at')) v = now;
    out[c] = v === undefined ? null : v;
  }
  if (table === 'contents' || table === 'accounts' || table === 'settings') out.updated_at = now;
  if (!out[pk(table)]) throw new Error(`${table} 缺少主键 ${pk(table)}`);
  return out;
}
