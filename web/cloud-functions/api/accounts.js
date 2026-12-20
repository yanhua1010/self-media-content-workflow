// /api/accounts —— 平台账号。保存时同时写入当天的粉丝快照，用于看板趋势。
import { handler, query, readJson, bad, int, str } from '../_lib/http.js';
import { normalizePlatform } from '../_lib/platforms.js';

export function accountId(platform, handle) {
  return `${platform}:${String(handle).trim().replace(/^@/, '').toLowerCase()}`;
}

export function todayISO(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const onRequestGet = handler(async ({ db }) => {
  const [accounts, snapshots] = await Promise.all([
    db.select('accounts', { order: ['platform', true] }),
    db.select('snapshots', { order: ['date', true] }),
  ]);
  return { items: accounts, snapshots };
});

export const onRequestPost = handler(async ({ request, db }) => {
  const body = await readJson(request);
  const rows = Array.isArray(body.rows) ? body.rows : [body];
  const accounts = new Map();
  const snaps = [];
  for (const r of rows) {
    const platform = normalizePlatform(r.platform);
    if (!platform) throw bad(`不支持的平台：${r.platform}`);
    const handle = str(r.handle, 100)?.trim();
    if (!handle) throw bad('缺少账号名');
    const id = accountId(platform, handle);
    const followers = int(r.followers);
    const date = r.date ? todayISO(new Date(r.date)) : todayISO();
    const prev = accounts.get(id);
    // CSV 里同一账号多天：账号表保留最新一天的粉丝数
    if (!prev || date >= prev._date) {
      accounts.set(id, { id, platform, handle: handle.replace(/^@/, ''), display_name: str(r.display_name, 100) || prev?.display_name || null,
        followers, connector: str(r.connector, 20) || 'manual', is_sample: !!r.is_sample, _date: date });
    }
    if (followers !== null) snaps.push({ id: `${id}:${date}`, account_id: id, platform, date, followers, is_sample: !!r.is_sample });
  }
  const saved = await db.upsert('accounts', [...accounts.values()].map(({ _date, ...a }) => a));
  if (snaps.length) await db.upsert('snapshots', snaps);
  return { items: saved, snapshots: snaps.length };
});

export const onRequestDelete = handler(async ({ request, db }) => {
  const { id } = query(request);
  if (!id) throw bad('缺少 id');
  await db.remove('accounts', { id });
  await db.remove('snapshots', { account_id: id });
  return { ok: true };
});
