// P3 半成品：适配器已实测（见 HANDOFF.md），尚未接入接口和页面；X 源依赖未写的 ./x.js。
// 热点源：都是公开、免登录的接口。每个源独立超时、独立失败，失败只影响自己那一栏。
const UA = 'Wren/0.2 (self-media workstation; +https://github.com/yanhua1010/self-media-content-workflow)';
const TIMEOUT = 6000;

async function get(url, { headers = {}, type = 'json', timeout = TIMEOUT } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/json' : '*/*', ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    const err = new Error(res.status === 403 || res.status === 429 ? `被限流或拒绝（HTTP ${res.status}）` : `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return type === 'json' ? res.json() : res.text();
}

const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const stripTags = (s) => decode(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n = 200) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
const iso = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

export const SOURCES = {
  hackernews: {
    label: 'Hacker News',
    async fetch() {
      const d = await get('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30');
      return d.hits.map((h) => ({
        id: `hn:${h.objectID}`, title: h.title, url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        discuss: `https://news.ycombinator.com/item?id=${h.objectID}`, score: h.points, score_label: `${h.points} 分 · ${h.num_comments || 0} 评论`,
        author: h.author, published_at: iso(h.created_at), summary: '',
      }));
    },
  },
  github: {
    label: 'GitHub Trending',
    async fetch() {
      const html = await get('https://github.com/trending?since=daily', { type: 'text', headers: { Accept: 'text/html' } });
      const items = [];
      for (const block of html.split('<article class="Box-row">').slice(1)) {
        const repo = block.match(/<h2[^>]*>\s*<a[^>]*href="\/([^"]+)"/)?.[1];
        if (!repo) continue;
        const desc = block.match(/<p class="col-9[^"]*">([\s\S]*?)<\/p>/)?.[1];
        const today = block.match(/([\d,]+)\s+stars? today/)?.[1];
        const lang = block.match(/itemprop="programmingLanguage">([^<]+)</)?.[1];
        const stars = Number((today || '0').replace(/,/g, ''));
        items.push({ id: `gh:${repo}`, title: repo.replace('/', ' / '), url: `https://github.com/${repo}`, summary: clip(stripTags(desc)),
          score: stars, score_label: [today ? `今日 +${today} ★` : '', lang].filter(Boolean).join(' · '), author: repo.split('/')[0], published_at: null });
      }
      if (!items.length) throw new Error('页面结构变化，未解析到仓库');
      return items;
    },
  },
  producthunt: {
    label: 'Product Hunt',
    async fetch() {
      const xml = await get('https://www.producthunt.com/feed', { type: 'text', headers: { Accept: 'application/atom+xml' } });
      const items = [];
      for (const e of xml.split('<entry>').slice(1)) {
        const title = decode(e.match(/<title>([\s\S]*?)<\/title>/)?.[1]).trim();
        const url = e.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/)?.[1] || e.match(/<link[^>]*href="([^"]+)"/)?.[1];
        if (!title || !url) continue;
        const content = stripTags(e.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1]).replace(/\s*Discussion\s*\|\s*Link\s*$/, '');
        items.push({ id: `ph:${url.split('/').pop()}`, title, url, summary: clip(content), score: null, score_label: '',
          author: decode(e.match(/<name>([\s\S]*?)<\/name>/)?.[1]).trim() || null, published_at: iso(e.match(/<published>([^<]+)</)?.[1]) });
      }
      if (!items.length) throw new Error('RSS 里没有条目');
      return items.slice(0, 30);
    },
  },
  v2ex: {
    label: 'V2EX',
    async fetch() {
      const d = await get('https://www.v2ex.com/api/topics/hot.json');
      return d.map((t) => ({ id: `v2ex:${t.id}`, title: t.title, url: t.url, summary: clip(t.content), score: t.replies, score_label: `${t.replies} 回复 · ${t.node?.title || ''}`,
        author: t.member?.username || null, published_at: t.created ? new Date(t.created * 1000).toISOString() : null }));
    },
  },
  zhihu: {
    label: '知乎热榜',
    async fetch() {
      const d = await get('https://api.zhihu.com/topstory/hot-list?limit=30');
      return (d.data || []).map((x) => {
        const t = x.target || {};
        const qid = String(t.url || '').match(/questions\/(\d+)/)?.[1];
        const heat = Number(String(x.detail_text || '').match(/([\d.]+)\s*万/)?.[1] || 0) * 1e4;
        return { id: `zhihu:${qid || t.id}`, title: t.title, url: qid ? `https://www.zhihu.com/question/${qid}` : t.url, summary: clip(t.excerpt),
          score: heat || null, score_label: x.detail_text || '', author: null, published_at: t.created ? new Date(t.created * 1000).toISOString() : null };
      }).filter((x) => x.title);
    },
  },
  reddit: {
    label: 'Reddit',
    async fetch({ settings }) {
      const subs = (settings.subreddits || []).slice(0, 6);
      if (!subs.length) throw new Error('没有配置子版块');
      const results = await Promise.allSettled(subs.map((s) => get(`https://www.reddit.com/r/${encodeURIComponent(s)}/top.json?t=day&limit=10&raw_json=1`)));
      const items = [];
      const failed = [];
      results.forEach((r, i) => {
        if (r.status === 'rejected') { failed.push(`r/${subs[i]}：${r.reason.message}`); return; }
        for (const { data: p } of r.value?.data?.children || []) {
          if (p.stickied) continue;
          items.push({ id: `reddit:${p.id}`, title: p.title, url: `https://www.reddit.com${p.permalink}`, summary: clip(p.selftext),
            score: p.ups, score_label: `r/${p.subreddit} · ${p.ups} 赞 · ${p.num_comments} 评论`, author: p.author, published_at: new Date(p.created_utc * 1000).toISOString() });
        }
      });
      if (!items.length) throw new Error(failed[0] || '没有内容');
      return items.sort((a, b) => b.score - a.score);
    },
  },
  x: {
    label: 'X 搜索',
    needs: 'X_BEARER_TOKEN',
    async fetch({ env, settings }) {
      if (!env.X_BEARER_TOKEN) { const e = new Error('未配置 X_BEARER_TOKEN'); e.unconfigured = true; throw e; }
      const { searchRecent } = await import('./x.js');
      return searchRecent(env.X_BEARER_TOKEN, settings.keywords || []);
    },
  },
  weibo: {
    label: '微博热搜',
    async fetch() {
      // 公开接口对服务器请求返回 403 / 跳转登录（2026-12 实测），暂不提供。
      const e = new Error('微博热搜接口需要登录 Cookie，服务端无法稳定获取，暂不接入');
      e.unconfigured = true;
      throw e;
    },
  },
};

export function matchKeywords(item, keywords) {
  const hay = `${item.title} ${item.summary || ''}`.toLowerCase();
  return keywords.filter((k) => k && hay.includes(k.toLowerCase()));
}

// 抓取所有启用的源。返回 { fetched_at, sources: [{key,label,ok,count,error}], items }
export async function fetchTrends({ env = {}, settings = {}, only } = {}) {
  const enabled = Object.keys(SOURCES).filter((k) => (only ? only.includes(k) : settings.sources?.[k] !== false));
  const started = Date.now();
  const results = await Promise.allSettled(enabled.map((k) => SOURCES[k].fetch({ env, settings })));
  const sources = [];
  const items = [];
  const kws = settings.keywords || [];
  results.forEach((r, i) => {
    const key = enabled[i];
    if (r.status === 'fulfilled') {
      const list = r.value.filter((x) => x.title).slice(0, 40).map((x) => ({ ...x, source: key, matched: matchKeywords(x, kws) }));
      items.push(...list);
      sources.push({ key, label: SOURCES[key].label, ok: true, count: list.length });
    } else {
      const err = r.reason || {};
      sources.push({ key, label: SOURCES[key].label, ok: false, count: 0, unconfigured: !!err.unconfigured,
        error: err.name === 'TimeoutError' ? '请求超时' : String(err.message || err).slice(0, 160) });
    }
  });
  return { fetched_at: new Date().toISOString(), took_ms: Date.now() - started, sources, items };
}
