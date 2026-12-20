import { readHeader } from './_input.ts';
import { validateBase } from '../public/models.js';

const DEFAULT_GATEWAY_MODEL = '@makers/deepseek-v4-flash';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';

export interface ModelConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  provider: 'makers-gateway' | 'deepseek' | 'custom';
}

export function resolveModel(env: Record<string, string | undefined>, context?: any): ModelConfig {
  const base = readHeader(context, 'x-model-base').trim();
  const apiKey = readHeader(context, 'x-model-key').trim();
  const model = readHeader(context, 'x-model-name').trim();
  if (base || apiKey || model) {
    if (!base || !apiKey || !model) throw new Error('模型设置不完整，请检查地址、Key 和模型名');
    return { baseURL: validateBase(base), apiKey, model, provider: 'custom' };
  }
  const e = env ?? {};
  if (e.ALLOW_SERVER_MODEL !== 'true') throw new Error('缺少模型配置，请在设置中填写自己的 API Key');
  if (e.AI_GATEWAY_API_KEY?.trim() && e.AI_GATEWAY_BASE_URL?.trim()) {
    return {
      baseURL: e.AI_GATEWAY_BASE_URL.trim().replace(/\/+$/, ''),
      apiKey: e.AI_GATEWAY_API_KEY.trim(),
      model: e.AI_GATEWAY_MODEL?.trim() || DEFAULT_GATEWAY_MODEL,
      provider: 'makers-gateway',
    };
  }
  if (e.DEEPSEEK_API_KEY?.trim()) {
    return {
      baseURL: (e.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com').replace(/\/+$/, ''),
      apiKey: e.DEEPSEEK_API_KEY.trim(),
      model: e.DEEPSEEK_MODEL?.trim() || DEFAULT_DEEPSEEK_MODEL,
      provider: 'deepseek',
    };
  }
  throw new Error('缺少模型配置：需要 AI_GATEWAY_API_KEY + AI_GATEWAY_BASE_URL（部署时自动注入），或本地用 DEEPSEEK_API_KEY。');
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface StreamDelta { type: 'text'; text: string }
export interface StreamUsage { type: 'usage'; input_tokens: number; output_tokens: number; total_tokens: number }

// 调 OpenAI 兼容的 /chat/completions，流式产出文本增量和最终用量。
export async function* streamChat(
  cfg: ModelConfig,
  messages: ChatMessage[],
  opts: { signal?: AbortSignal; temperature?: number; maxTokens?: number } = {},
): AsyncGenerator<StreamDelta | StreamUsage> {
  const res = await fetch(`${cfg.baseURL}/chat/completions`, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: opts.temperature ?? 0.8,
      max_tokens: opts.maxTokens ?? 4000,
    }),
    signal: opts.signal,
  }).catch(() => { throw new Error('无法连接模型接口，请检查地址和网络'); });
  if (!res.ok || !res.body) throw new Error(`模型接口返回 HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    if (opts.signal?.aborted) { await reader.cancel().catch(() => {}); return; }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let json: any;
      try { json = JSON.parse(payload); } catch { continue; }
      const text = json?.choices?.[0]?.delta?.content;
      if (typeof text === 'string' && text) yield { type: 'text', text };
      const u = json?.usage;
      if (u && typeof u.total_tokens === 'number') {
        yield {
          type: 'usage',
          input_tokens: u.prompt_tokens ?? 0,
          output_tokens: u.completion_tokens ?? 0,
          total_tokens: u.total_tokens,
        };
      }
    }
  }
}
