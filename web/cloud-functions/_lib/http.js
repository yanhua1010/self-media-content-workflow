// Cloud Functions 公用：JSON 响应、访问口令、错误兜底。没有导出 onRequest*，不会注册成路由。
import { getStore } from './store.js';

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function safeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function checkCode(env, code) {
  const expected = String(env?.ACCESS_CODE || '').trim();
  if (!expected) return { ok: false, status: 503, error: '服务端未配置 ACCESS_CODE，请在 Makers 控制台的环境变量里设置后重新部署。' };
  const given = String(code || '').trim();
  if (!given || !safeEqual(given, expected)) return { ok: false, status: 401, error: '访问口令不正确。' };
  return { ok: true };
}

export async function readJson(request) {
  try { return (await request.json()) || {}; } catch { return {}; }
}

export function query(request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

// 包一层：校验口令 → 打开存储 → 执行 → 统一错误格式。
export function handler(fn, { auth = true, store = true } = {}) {
  return async (context) => {
    const env = context.env || {};
    try {
      if (auth) {
        const r = checkCode(env, context.request.headers.get('x-access-code'));
        if (!r.ok) return json({ error: r.error }, r.status);
      }
      const db = store ? await getStore(env) : null;
      const out = await fn({ ...context, env, db });
      return out instanceof Response ? out : json(out ?? { ok: true });
    } catch (e) {
      console.error('[api]', e);
      return json({ error: e.message || '服务端错误' }, e.status || 500);
    }
  };
}

export function bad(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

export const int = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
};
export const str = (v, max = 2000) => (v === null || v === undefined ? null : String(v).slice(0, max));
