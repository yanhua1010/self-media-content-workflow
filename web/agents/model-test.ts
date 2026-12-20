import { checkAccess } from './_auth.ts';
import { readHeader } from './_input.ts';
import { resolveModel } from './_model.ts';
import { jsonResponse } from './_shared.ts';

export async function onRequestPost(context: any) {
  const env = context.env ?? {};
  const auth = checkAccess(env, readHeader(context, 'x-access-code'));
  if (!auth.ok) return jsonResponse(auth.status, { error: auth.error });
  let cfg;
  try { cfg = resolveModel(env, context); }
  catch (e) { return jsonResponse(400, { error: (e as Error).message }); }
  const { model, provider } = cfg;
  try {
    const response = await fetch(`${cfg.baseURL}/chat/completions`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Hi' }], max_tokens: 1 }),
    });
    if (!response.ok) return jsonResponse(502, { model, error: `模型接口返回 HTTP ${response.status}` });
    if (!(await response.json())?.choices?.length) throw new Error();
    return jsonResponse(200, { model, provider });
  } catch {
    return jsonResponse(502, { model, error: '请求超时或响应异常，请检查模型地址和网络' });
  }
}
