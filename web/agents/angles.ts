// POST /angles —— 第一步：根据素材给出 3 个方向（确认关口），SSE 流式输出。
import { readBody, text, platforms, LIMITS } from './_input.ts';
import { resolveModel, streamChat } from './_model.ts';
import { anglesSystemPrompt, anglesUserPrompt } from './_prompts.ts';
import { createSSEResponse, jsonResponse, sseEvent } from './_shared.ts';


export async function onRequestPost(context: any) {
  const env = context.env ?? {};

  const body = readBody(context);
  const material = text(body.material, LIMITS.material);
  const note = text(body.note, LIMITS.note);
  const targets = platforms(body.platforms);
  if (!material) return jsonResponse(400, { error: '请先输入选题或素材。' });
  if (!targets.length) return jsonResponse(400, { error: '至少选择一个平台。' });

  let model;
  try { model = resolveModel(env, context); } catch (e) { return jsonResponse(400, { error: (e as Error).message }); }

  const signal: AbortSignal | undefined = context.request?.signal;

  return createSSEResponse(async function* () {
    yield sseEvent({ type: 'meta', model: model.model, provider: model.provider });
    for await (const part of streamChat(model, [
      { role: 'system', content: anglesSystemPrompt() },
      { role: 'user', content: anglesUserPrompt(material, targets, note) },
    ], { signal, temperature: 0.9, maxTokens: 1500 })) {
      if (part.type === 'text') yield sseEvent({ type: 'ai_response', content: part.text });
      else yield sseEvent({ ...part });
    }
  }, signal);
}
