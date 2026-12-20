// /api/status —— 各项服务是否已配置。只返回布尔值和类型，不返回任何密钥。
import { handler } from '../_lib/http.js';
import { storageKind } from '../_lib/store.js';

export const onRequestGet = handler(async ({ env }) => {
  const gateway = env.AI_GATEWAY_API_KEY?.trim() && env.AI_GATEWAY_BASE_URL?.trim();
  const deepseek = env.DEEPSEEK_API_KEY?.trim();
  return {
  storage: storageKind(env),
  model: gateway ? 'makers-gateway' : deepseek ? 'deepseek' : 'none',
  model_name: gateway ? (env.AI_GATEWAY_MODEL?.trim() || '@makers/deepseek-v4-flash') : deepseek ? (env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat') : null,
  x_api: !!env.X_BEARER_TOKEN,
  aisa: env.AISA_API_KEY ? 'discontinued' : 'not_configured',
  };
}, { store: false });
