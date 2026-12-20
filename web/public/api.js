// 前端调用 /api/* 的统一入口：带访问口令，错误统一成 Error(status)。
export const LS = { code: 'studio_access_code', input: 'studio_input', history: 'studio_history', theme: 'studio_theme', layout: 'studio_layout', prefill: 'studio_prefill' };

export function getCode() { return localStorage.getItem(LS.code) || ''; }

export async function api(path, { method = 'GET', body, query } = {}) {
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''))}` : '';
  const res = await fetch(`/api/${path}${qs}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-access-code': getCode() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `请求失败（${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function syncX(button, handle) {
  const text = button.textContent;
  button.disabled = true;
  button.textContent = '同步中…';
  try {
    const result = await api('x-sync', { method: 'POST', body: { handle } });
    return `@${result.handle} 已同步 · ${result.followers} 粉丝 · ${result.count} 条帖子`;
  } finally { button.disabled = false; button.textContent = text; }
}
