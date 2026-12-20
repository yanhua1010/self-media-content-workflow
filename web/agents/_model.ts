// 模型接入。优先走 Makers AI Gateway（部署时 CLI 按 .env.example 自动注入 AI_GATEWAY_*）；
// 本地没登录拿不到 Gateway 凭据时，可以用自带的 DeepSeek Key 直连（OpenAI 兼容协议）。
// 只通过参数接收 context.env，不读 process.env。

const DEFAULT_GATEWAY_MODEL = '@makers/deepseek-v4-flash';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';

export interface ModelConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  provider: 'makers-gateway' | 'deepseek';
}

export function resolveModel(env: Record<string, string | undefined>): ModelConfig {
  const e = env ?? {};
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
    method: 'POST',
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
  });
  if (!res.ok || !res.body) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`模型接口返回 ${res.status}${detail ? `：${detail}` : ''}`);
  }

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
