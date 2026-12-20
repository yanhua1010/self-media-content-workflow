export const presets = {
  DeepSeek: ['https://api.deepseek.com', 'deepseek-chat', 'deepseek-reasoner'],
  OpenAI: ['https://api.openai.com/v1', 'gpt-4o-mini'],
  通义千问: ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
  Kimi: ['https://api.moonshot.cn/v1', 'moonshot-v1-8k'],
  智谱: ['https://open.bigmodel.cn/api/paas/v4', 'glm-4-flash'],
  自定义: ['', ''],
};

export function validateBase(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('请填写完整的 HTTPS Base URL'); }
  const host = url.hostname.replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
    !host.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || /\.(localhost|internal|local)$/.test(host)) {
    throw new Error('请使用公开 HTTPS 域名，地址中不能包含凭据、参数或片段');
  }
  return url.href.replace(/\/+$/, '');
}

export function localModel() {
  try { return JSON.parse(localStorage.getItem('wren_model')); } catch { return null; }
}

export function modelHeaders(config = localModel()) {
  if (!config) return {};
  const { base, key, model } = config;
  if (!key || !model || !base) throw new Error('请填完整 Base URL、API Key 和模型名');
  if (!/^[!-~]+$/.test(key) || !/^[ -~]+$/.test(model)) throw new Error('请检查 Key 或模型名中的特殊字符');
  return { 'x-model-base': validateBase(base), 'x-model-key': key, 'x-model-name': model };
}
