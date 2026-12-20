// 内部模块（下划线开头不会注册为路由）：日志、SSE、JSON 响应。
// SSE 约定沿用 EdgeOne Makers Agents 推荐协议：ai_response / usage / ping / error_message，最后 [DONE]。

export function createLogger(name: string) {
  return {
    log(...args: unknown[]) { console.log(`[${name}][${new Date().toISOString()}]`, ...args); },
    error(...args: unknown[]) { console.error(`[${name}][${new Date().toISOString()}]`, ...args); },
  };
}

export function sseEvent(data: Record<string, unknown>): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

export function jsonResponse(status: number, data: Record<string, unknown>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function createSSEResponse(
  generator: (signal?: AbortSignal) => AsyncGenerator<string>,
  signal?: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (chunk: string) => {
        try { controller.enqueue(encoder.encode(chunk)); } catch { /* 已关闭 */ }
      };
      // 5 秒心跳：冷启动到首个 token 可能超过 10 秒，避免中间层断开。
      const heartbeat = setInterval(() => send(sseEvent({ type: 'ping', ts: Date.now() })), 5_000);
      try {
        for await (const chunk of generator(signal)) {
          if (signal?.aborted) break;
          send(chunk);
        }
        if (!signal?.aborted) send('data: [DONE]\n\n');
      } catch (e) {
        const error = e as Error;
        if (error?.name !== 'AbortError' && !signal?.aborted) {
          send(sseEvent({ type: 'error_message', content: error?.message || '生成失败' }));
          send('data: [DONE]\n\n');
        }
      } finally {
        clearInterval(heartbeat);
        try { controller.close(); } catch { /* 已关闭 */ }
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
