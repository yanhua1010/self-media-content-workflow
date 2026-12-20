// 访问口令：部署后防止别人刷模型额度。口令只放在环境变量 ACCESS_CODE 里。
// 未配置 ACCESS_CODE 时一律拒绝，而不是放行——忘配变量时宁可用不了，也不要裸奔。

export type AuthResult = { ok: true } | { ok: false; status: number; error: string };

function safeEqual(a: string, b: string): boolean {
  // 常量时间比较，避免按响应时间逐字符猜口令。
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function checkAccess(env: Record<string, string | undefined>, provided: unknown): AuthResult {
  const expected = (env?.ACCESS_CODE || '').trim();
  if (!expected) {
    return { ok: false, status: 503, error: '服务端未配置 ACCESS_CODE，请在 Makers 控制台的环境变量里设置后重新部署。' };
  }
  const given = typeof provided === 'string' ? provided.trim() : '';
  if (!given || !safeEqual(given, expected)) {
    return { ok: false, status: 401, error: '访问口令不正确。' };
  }
  return { ok: true };
}
