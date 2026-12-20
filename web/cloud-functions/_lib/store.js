// 存储适配：线上用 Makers PostgreSQL（Beta，@edgeone/makers-pg，项目绑定后注入 MY_PG_URL / MY_PG_SECRET_KEY）；
// 本地模拟器设置 LOCAL_STORE_FILE，用一个 JSON 文件当替身。两者对外接口相同：
//   select(table, { eq, gte, lte, order: [column, ascending], limit })
//   upsert(table, rows)   按主键合并
//   update(table, patch, eq)
//   remove(table, eq)
import { TABLES, pk, normalizeRow } from './schema.js';

export function storageKind(env = {}) {
  if (env.MY_PG_URL && env.MY_PG_SECRET_KEY) return 'makers-pg';
  if (env.LOCAL_STORE_FILE) return 'local-file';
  return 'none';
}

export async function getStore(env = {}) {
  const kind = storageKind(env);
  if (kind === 'makers-pg') return pgStore(env);
  if (kind === 'local-file') return fileStore(env.LOCAL_STORE_FILE);
  const err = new Error('还没有绑定数据库：在 Makers 控制台创建 PostgreSQL 并绑定到项目（前缀 MY_PG），然后重新部署。');
  err.status = 503;
  throw err;
}

// ---------- Makers PostgreSQL ----------
async function pgStore(env) {
  const { createClient } = await import('@edgeone/makers-pg');
  const db = createClient(env.MY_PG_URL, env.MY_PG_SECRET_KEY);
  const check = ({ data, error }) => {
    if (error) throw new Error(`数据库错误：${error.message || error.code}`);
    return data || [];
  };
  return {
    kind: 'makers-pg',
    async select(table, q = {}) {
      let query = db.from(table).select('*');
      for (const [k, v] of Object.entries(q.eq || {})) query = query.eq(k, v);
      for (const [k, v] of Object.entries(q.gte || {})) query = query.gte(k, v);
      for (const [k, v] of Object.entries(q.lte || {})) query = query.lte(k, v);
      if (q.order) query = query.order(q.order[0], { ascending: !!q.order[1] });
      if (q.limit) query = query.limit(q.limit);
      return check(await query);
    },
    async upsert(table, rows) {
      const list = (Array.isArray(rows) ? rows : [rows]).map((r) => normalizeRow(table, r));
      if (!list.length) return [];
      const out = [];
      for (let i = 0; i < list.length; i += 200) out.push(...check(await db.from(table).upsert(list.slice(i, i + 200))));
      return out;
    },
    async update(table, patch, eq) {
      if (!eq || !Object.keys(eq).length) throw new Error('update 需要过滤条件');
      let query = db.from(table).update(patch);
      for (const [k, v] of Object.entries(eq)) query = query.eq(k, v);
      return check(await query);
    },
    async remove(table, eq) {
      if (!eq || !Object.keys(eq).length) throw new Error('remove 需要过滤条件');
      let query = db.from(table).delete();
      for (const [k, v] of Object.entries(eq)) query = query.eq(k, v);
      return check(await query);
    },
  };
}

// ---------- 本地 JSON 文件替身 ----------
const locks = new Map();
async function fileStore(file) {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const load = async () => {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return {}; }
  };
  const save = async (data) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data));
    await fs.rename(tmp, file);
  };
  // 串行化写入，避免并发请求互相覆盖
  const mutate = (fn) => {
    const prev = locks.get(file) || Promise.resolve();
    const next = prev.then(async () => { const data = await load(); const r = await fn(data); await save(data); return r; });
    locks.set(file, next.catch(() => {}));
    return next;
  };
  const match = (row, q) =>
    Object.entries(q.eq || {}).every(([k, v]) => row[k] === v)
    && Object.entries(q.gte || {}).every(([k, v]) => row[k] != null && row[k] >= v)
    && Object.entries(q.lte || {}).every(([k, v]) => row[k] != null && row[k] <= v);
  const table = (data, t) => {
    if (!TABLES[t]) throw new Error(`未知表：${t}`);
    return (data[t] ||= []);
  };
  return {
    kind: 'local-file',
    async select(t, q = {}) {
      const data = await load();
      let rows = (data[t] || []).filter((r) => match(r, q));
      if (q.order) {
        const [col, asc] = q.order;
        rows.sort((a, b) => (a[col] ?? '') < (b[col] ?? '') ? (asc ? -1 : 1) : (a[col] ?? '') > (b[col] ?? '') ? (asc ? 1 : -1) : 0);
      }
      if (q.limit) rows = rows.slice(0, q.limit);
      return rows;
    },
    async upsert(t, rows) {
      return mutate((data) => {
        const list = table(data, t);
        const key = pk(t);
        const out = [];
        for (const raw of Array.isArray(rows) ? rows : [rows]) {
          const row = normalizeRow(t, raw);
          const i = list.findIndex((r) => r[key] === row[key]);
          if (i >= 0) {
            // 与 PostgREST 一致：未出现在新行里的列也会被覆盖；created_at 保留原值
            if (list[i].created_at && 'created_at' in row) row.created_at = list[i].created_at;
            list[i] = row;
          } else list.push(row);
          out.push(row);
        }
        return out;
      });
    },
    async update(t, patch, eq) {
      if (!eq || !Object.keys(eq).length) throw new Error('update 需要过滤条件');
      return mutate((data) => {
        const out = [];
        for (const row of table(data, t)) if (match(row, { eq })) { Object.assign(row, patch); out.push(row); }
        return out;
      });
    },
    async remove(t, eq) {
      if (!eq || !Object.keys(eq).length) throw new Error('remove 需要过滤条件');
      return mutate((data) => {
        const list = table(data, t);
        data[t] = list.filter((r) => !match(r, { eq }));
        return list.length - data[t].length;
      });
    },
  };
}
