import { handler, bad } from '../_lib/http.js';
import { fetchTrends } from '../_lib/trends.js';

// 个性化查询不进入定时任务和公共缓存。
export const onRequestPost = handler(async ({ request }) => {
  const body = await request.json();
  const only = [];
  const settings = {};
  if (Array.isArray(body.keywords)) {
    only.push('x');
    settings.keywords = body.keywords.slice(0, 30).map(k => String(k).slice(0, 512));
  }
  if (Array.isArray(body.subreddits)) {
    only.push('reddit');
    settings.subreddits = body.subreddits.filter(s => /^[A-Za-z0-9_]{1,40}$/.test(s)).slice(0, 6);
  }
  if (!only.length) throw bad('请选择搜索源');
  return fetchTrends({ only, settings, token: request.headers.get('x-bearer-token') });
});
