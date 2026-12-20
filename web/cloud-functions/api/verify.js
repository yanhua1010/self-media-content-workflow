// POST /api/verify —— 校验访问口令。走 Cloud Functions（不占 Agent 实例），只返回 ok，不回显口令。
function safeEqual(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function onRequestPost(context) {
  const expected = String(context.env?.ACCESS_CODE || '').trim();
  const headers = { 'Cache-Control': 'no-store' };
  if (!expected) {
    return Response.json({ ok: false, error: '服务端未配置 ACCESS_CODE，请在 Makers 控制台的环境变量里设置后重新部署。' }, { status: 503, headers });
  }
  let code = '';
  try { code = String((await context.request.json())?.code || '').trim(); } catch { /* 空 */ }
  if (!code || !safeEqual(code, expected)) {
    return Response.json({ ok: false, error: '访问口令不正确。' }, { status: 401, headers });
  }
  return Response.json({ ok: true }, { headers });
}
