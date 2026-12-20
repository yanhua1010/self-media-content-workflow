import { bad } from './http.js';

async function get(token, path, params) {
  if (!token?.trim()) throw bad('未配置 X_BEARER_TOKEN，请先在服务端设置');
  const res = await fetch('https://api.x.com/2/' + path + '?' + new URLSearchParams(params), {
    headers: { Authorization: 'Bearer ' + token.trim() }, redirect: 'error', signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('X API 超时或网络不可用'); });
  if (!res.ok) throw new Error(`X API 暂不可用（HTTP ${res.status}）`);
  const json = await res.json();
  if (!json.data && json.errors?.length) throw new Error('X API 无法返回数据，请检查权限和用户名');
  return json.data;
}

const fields = { 'tweet.fields': 'created_at,public_metrics', max_results: '30' };
export function searchQuery(keywords) {
  const terms = [];
  const join = words => '(' + words.join(' OR ') + ') -is:retweet';
  for (const word of keywords) {
    const text = word.replace(/["\\\r\n]/g, ' ').trim();
    if (!text) continue;
    const term = `"${text}"`;
    if (join([...terms, term]).length <= 512) terms.push(term);
  }
  if (!terms.length) throw bad('请设置有效的 X 搜索关键词');
  return join(terms);
}

export async function searchRecent(token, keywords) {
  const data = await get(token, 'tweets/search/recent', { ...fields, query: searchQuery(keywords) });
  return (data || []).map(t => {
    const score = t.public_metrics?.like_count ?? 0;
    return { id: 'x:' + t.id, title: t.text.slice(0, 100), summary: t.text.slice(100),
      url: 'https://x.com/i/status/' + t.id, published_at: t.created_at, score, score_label: score + ' 赞' };
  }).sort((a, b) => b.score - a.score);
}

export async function syncAccount(token, handle) {
  if (!/^[a-zA-Z0-9_]{1,15}$/.test(handle)) throw bad('请在设置中填写有效的 X 用户名');
  const user = await get(token, 'users/by/username/' + handle, { 'user.fields': 'public_metrics' });
  if (!user?.id || !Number.isFinite(user.public_metrics?.followers_count)) throw bad('未获取到 X 账号或粉丝数据');
  const tweets = await get(token, `users/${user.id}/tweets`, { ...fields, exclude: 'retweets' });
  const posts = (tweets || []).map(t => {
    const m = t.public_metrics || {};
    return { id: 'x:' + t.id, platform: 'x', status: 'published', source: 'x-api',
      title: t.text.slice(0, 100), body: t.text, url: `https://x.com/${user.username}/status/${t.id}`, published_at: t.created_at,
      views: m.impression_count, likes: m.like_count, comments: m.reply_count, shares: m.retweet_count, saves: m.bookmark_count };
  });
  return { handle: user.username, display_name: user.name, followers: user.public_metrics.followers_count, posts };
}
