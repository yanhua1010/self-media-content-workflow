// POST /draft —— 第二步：按确认的方向写单个平台的正文。前端对每个平台各发一次，并行流式。
import { checkAccess } from './_auth.ts';
import { readBody, readHeader, text, LIMITS } from './_input.ts';
import { resolveModel, streamChat } from './_model.ts';
import { draftSystemPrompt, draftUserPrompt, isPlatformKey, PLATFORMS } from './_prompts.ts';
import { createLogger, createSSEResponse, jsonResponse, sseEvent } from './_shared.ts';

const logger = createLogger('draft');

export async function onRequestPost(context: any) {
  const env = context.env ?? {};
  const auth = checkAccess(env, readHeader(context, 'x-access-code'));
  if (!auth.ok) return jsonResponse(auth.status, { error: auth.error });

  const body = readBody(context);
  const material = text(body.material, LIMITS.material);
  const angle = text(body.angle, LIMITS.angle);
  const note = text(body.note, LIMITS.note);
  const platform = body.platform;
  if (!material) return jsonResponse(400, { error: '缺少素材。' });
  if (!angle) return jsonResponse(400, { error: '请先确认一个方向。' });
  if (!isPlatformKey(platform)) return jsonResponse(400, { error: '不支持的平台。' });

  let model;
  try { model = resolveModel(env, context); } catch (e) { return jsonResponse(400, { error: (e as Error).message }); }

  const signal: AbortSignal | undefined = context.request?.signal;
  logger.log('start', { conversation: context.conversation_id, platform });

  return createSSEResponse(async function* () {
    yield sseEvent({ type: 'meta', model: model.model, provider: model.provider, platform });
    for await (const part of streamChat(model, [
      { role: 'system', content: draftSystemPrompt(platform) },
      { role: 'user', content: draftUserPrompt(material, angle, note) },
    ], { signal, temperature: 0.8, maxTokens: PLATFORMS[platform].maxTokens || 3000 })) {
      if (part.type === 'text') yield sseEvent({ type: 'ai_response', content: part.text });
      else yield sseEvent({ ...part });
    }
  }, signal);
}
