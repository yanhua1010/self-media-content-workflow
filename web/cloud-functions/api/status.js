import { handler } from '../_lib/http.js';

export const onRequestGet = handler(({ env }) => {
  const allowed = env.ALLOW_SERVER_MODEL === 'true';
  const gateway = allowed && env.AI_GATEWAY_API_KEY?.trim() && env.AI_GATEWAY_BASE_URL?.trim();
  const deepseek = allowed && env.DEEPSEEK_API_KEY?.trim();
  return {
    model: gateway ? 'makers-gateway' : deepseek ? 'deepseek' : 'none',
    model_name: gateway ? (env.AI_GATEWAY_MODEL?.trim() || '@makers/deepseek-v4-flash') : deepseek ? (env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat') : null,
  };
});
