// POST /angles —— 第一步：根据素材给出 3 个方向（确认关口），SSE 流式输出。
import { checkAccess } from './_auth.ts';
import { readBody, readHeader, text, platforms, LIMITS } from './_input.ts';
import { resolveModel, streamChat } from './_model.ts';
import { anglesSystemPrompt, anglesUserPrompt } from './_prompts.ts';
import { createLogger, createSSEResponse, jsonResponse, sseEvent } from './_shared.ts';

const logger = createLogger('angles');

export async function onRequestPost(context: any) {
  const env = context.env ?? {};
  const auth = checkAccess(env, readHeader(context, 'x-access-code'));
  if (!auth.ok) return jsonResponse(auth.status, { error: auth.error });

  const body = readBody(context);
  const material = text(body.material, LIMITS.material);
  const note = text(body.note, LIMITS.note);
  const targets = platforms(body.platforms);
  if (!material) return jsonResponse(400, { error: '请先输入选题或素材。' });
  if (!targets.length) return jsonResponse(400, { error: '至少选择一个平台。' });

  let model;
  try { model = resolveModel(env, context); } catch (e) { return jsonResponse(400, { error: (e as Error).message }); }

  const signal: AbortSignal | undefined = context.request?.signal;
  logger.log('start', { conversation: context.conversation_id, platforms: targets, chars: material.length });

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
