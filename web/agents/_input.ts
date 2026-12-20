// 请求体校验。context.request.body 由平台预先解析好；本地或异常情况下也兼容字符串。
import { LIMITS, isPlatformKey, type PlatformKey } from './_prompts.ts';

export function readBody(context: any): Record<string, unknown> {
  const body = context?.request?.body;
  if (body && typeof body === 'object') return body as Record<string, unknown>;
  if (typeof body === 'string') {
    try { return JSON.parse(body); } catch { return {}; }
  }
  return {};
}

export function readHeader(context: any, name: string): string {
  // Makers 的 headers 是普通对象，不是 Web Headers。
  const headers = context?.request?.headers ?? {};
  const v = headers[name] ?? headers[name.toLowerCase()];
  return typeof v === 'string' ? v : Array.isArray(v) ? String(v[0] ?? '') : '';
}

export function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function platforms(v: unknown): PlatformKey[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isPlatformKey))];
}

export { LIMITS };
