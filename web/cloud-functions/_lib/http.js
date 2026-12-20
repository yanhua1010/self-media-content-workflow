export function handler(fn) {
  return async ({ request, env = {} }) => {
    const headers = { 'Cache-Control': 'no-store' };
    try {
      return Response.json(await fn({ request, env }), { headers });
    } catch (err) {
      return Response.json({ error: err.status === 400 ? err.message : '服务暂不可用，请稍后再试' },
        { status: err.status === 400 ? 400 : 502, headers });
    }
  };
}

export function bad(message) {
  return Object.assign(new Error(message), { status: 400 });
}
