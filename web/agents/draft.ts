// POST /draft —— 第二步：按确认的方向写单个平台的正文。前端对每个平台各发一次，并行流式。
import { readBody, text, LIMITS } from './_input.ts';
import { resolveModel, streamChat } from './_model.ts';
import { draftSystemPrompt, draftUserPrompt, isPlatformKey, PLATFORMS } from './_prompts.ts';
import { createSSEResponse, jsonResponse, sseEvent } from './_shared.ts';


export async function onRequestPost(context: any) {
  const env = context.env ?? {};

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
