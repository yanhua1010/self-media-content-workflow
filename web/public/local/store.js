import { TABLES, pk, normalizeRow } from './schema.js';
import { isPlatformKey } from '../platforms.js';
import { DEFAULT_SETTINGS } from './settings.js';

const names = Object.keys(TABLES);
function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function openStore(name = 'wren') {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => {
    for (const table of names) open.result.createObjectStore(table, { keyPath: pk(table) });
  };
  const db = await request(open);
  db.onversionchange = () => db.close();
  // 事务中只等待 IndexedDB 请求，写入成功后再通知界面。
  async function transaction(tables, mode, fn) {
    const tx = db.transaction(tables, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('本地存储写入失败'));
    });
    try {
      const result = await fn(table => tx.objectStore(table));
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* 事务已结束 */ }
      await done.catch(() => {});
      throw error;
    }
  }
  function mutate(table, eq, patch) {
    if (!Object.keys(eq || {}).length) return Promise.reject(new Error('需要过滤条件'));
    return transaction(table, 'readwrite', async store => {
      const target = store(table);
      const rows = (await request(target.getAll())).filter(row => matches(row, { eq }));
      for (const row of rows) {
        if (patch) target.put(Object.assign(row, patch));
        else target.delete(row[pk(table)]);
      }
      return patch ? rows : rows.length;
    });
  }
  return {
    async select(table, q = {}) {
      const target = db.transaction(table).objectStore(table);
      const key = q.eq?.[pk(table)];
      const rows = (await request(target.getAll(key))).filter(row => matches(row, q));
      if (q.order) {
        const [col, asc] = q.order;
        rows.sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * (asc ? 1 : -1));
      }
      return q.limit ? rows.slice(0, q.limit) : rows;
    },
    upsert(table, input) {
      return transaction(table, 'readwrite', async store => {
        const target = store(table);
        const rows = (Array.isArray(input) ? input : [input]).map(r => normalizeRow(table, r));
        for (const row of rows) {
          if (row.created_at) {
            const old = await request(target.get(row[pk(table)]));
            if (old) row.created_at = old.created_at;
          }
          target.put(row);
        }
        return rows;
      });
    },
    update: (table, patch, eq) => mutate(table, eq, patch),
    remove: (table, eq) => mutate(table, eq),
    snapshot: () => transaction(names, 'readonly', async store => Object.fromEntries(
      await Promise.all(names.map(async name => [name, await request(store(name).getAll())])))),
    replace(data) {
      return transaction(names, 'readwrite', store => {
        for (const name of names) {
          const table = store(name);
          table.clear();
          for (const item of data[name]) table.add(item);
        }
      });
    },
  };
}

function matches(row, q) {
  return Object.entries(q.eq || {}).every(([k, v]) => row[k] === v)
    && Object.entries(q.gte || {}).every(([k, v]) => row[k] != null && row[k] >= v);
}

let instance;
export const localDB = () => instance ||= openStore();

export function validateBackup(input) {
  if (input?.version !== 1 || !input.tables) throw new Error('请选择 Wren 导出的 JSON 文件');
  for (const name of names) {
    const rows = input.tables[name];
    if (!Array.isArray(rows)) throw new Error('备份缺少数据表 ' + name);
    for (const row of rows) {
      if (!row || typeof row[pk(name)] !== 'string' || !row[pk(name)] ||
          Object.keys(row).some(k => !TABLES[name].includes(k)) ||
          (name !== 'settings' && Object.values(row).some(v => v !== null && typeof v === 'object')) ||
          (TABLES[name].includes('platform') && !isPlatformKey(row.platform)) ||
          ['followers', 'views', 'likes', 'comments', 'shares', 'saves'].some(k => row[k] != null && !Number.isFinite(row[k])) ||
          (row.url && !/^https?:\/\//i.test(row.url))) throw new Error('备份中有无效记录 ' + name);
      if (name === 'settings') {
        const { key, value } = row;
        if (!Object.hasOwn(DEFAULT_SETTINGS, key) ||
          (key === 'sources' ? !value || typeof value !== 'object' || Object.values(value).some(v => typeof v !== 'boolean')
            : key === 'x_handle' ? typeof value !== 'string' : !Array.isArray(value) || value.some(v => typeof v !== 'string'))) {
          throw new Error('备份中的设置格式无效');
        }
      }
    }
  }
  return input.tables;
}
