// 看板 / 内容库 / CSV 的纯函数，前端和测试共用。不依赖 DOM。
import { normalizePlatform } from './platforms.js';

const DAY = 86400_000;
export const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const sum = (a) => a.reduce((s, v) => s + (v || 0), 0);
export const interactions = (c) => (c.likes || 0) + (c.comments || 0) + (c.shares || 0) + (c.saves || 0);
export const engagementRate = (c) => (c.views ? interactions(c) / c.views : null);

// 取“标题候选”第一条作为内容库标题；没有就用正文第一行。
export function extractTitle(md) {
  const text = String(md || '');
  const m = /^#{1,3}\s*标题候选\s*$/m.exec(text);
  const scan = (block) => {
    for (const line of block.split('\n')) {
      const t = line.replace(/^\s*(?:[-*]|\d+[.、)])\s*/, '').replace(/\*\*/g, '').trim();
      if (t && !t.startsWith('#')) return t;
    }
    return '';
  };
  if (m) {
    const rest = text.slice(m.index + m[0].length);
    const next = rest.search(/^#{1,3}\s+\S/m);
    const t = scan(next === -1 ? rest : rest.slice(0, next));
    if (t) return t.slice(0, 120);
  }
  return scan(text.replace(/^#{1,3}.*$/gm, '')).slice(0, 120);
}

// 某账号在某天（含）之前最后一次快照的粉丝数
function followersAt(snaps, day) {
  let v = null;
  for (const s of snaps) { if (s.date <= day) v = s.followers; else break; }
  return v;
}

// 汇总看板数据。days：统计窗口；platform：'all' 或平台 key。
export function buildDashboard({ accounts = [], snapshots = [], contents = [] }, { days = 30, now = Date.now(), platform = 'all' } = {}) {
  const inPlat = (p) => platform === 'all' || p === platform;
  const acc = accounts.filter((a) => inPlat(a.platform));
  const published = contents.filter((c) => c.status === 'published' && inPlat(c.platform));
  const end = new Date(dayKey(now) + 'T00:00:00Z').getTime();
  const start = end - (days - 1) * DAY;
  const prevStart = start - days * DAY;
  const time = (c) => (c.published_at ? new Date(c.published_at).getTime() : null);

  const snapsBy = new Map();
  for (const s of snapshots) {
    if (!snapsBy.has(s.account_id)) snapsBy.set(s.account_id, []);
    snapsBy.get(s.account_id).push(s);
  }
  for (const list of snapsBy.values()) list.sort((a, b) => (a.date < b.date ? -1 : 1));

  const accFollowers = (a, day) => {
    const v = followersAt(snapsBy.get(a.id) || [], day);
    return v ?? (day >= dayKey(now) ? a.followers : null);
  };

  const windowStats = (list, from, to) => {
    const items = list.filter((c) => { const t = time(c); return t !== null && t >= from && t < to + DAY; });
    const views = sum(items.map((c) => c.views));
    const withViews = items.filter((c) => c.views);
    return { posts: items.length, views, er: withViews.length ? sum(withViews.map(interactions)) / sum(withViews.map((c) => c.views)) : null };
  };

  const platStats = (pAcc, pContents) => {
    const today = dayKey(now);
    const base = dayKey(start - DAY);
    const followers = sum(pAcc.map((a) => accFollowers(a, today) ?? a.followers));
    const before = pAcc.map((a) => accFollowers(a, base));
    const delta = before.some((v) => v !== null) ? followers - sum(pAcc.map((a, i) => before[i] ?? accFollowers(a, today) ?? 0)) : null;
    const cur = windowStats(pContents, start, end);
    const prev = windowStats(pContents, prevStart, start - DAY);
    return {
      followers: pAcc.length ? followers : null,
      followersDelta: delta,
      posts7: windowStats(pContents, end - 6 * DAY, end).posts,
      posts30: windowStats(pContents, end - 29 * DAY, end).posts,
      views: cur.views, viewsPrev: prev.views,
      posts: cur.posts, postsPrev: prev.posts,
      er: cur.er, erPrev: prev.er,
    };
  };

  const totals = platStats(acc, published);
  const platforms = [...new Set([...acc.map((a) => a.platform), ...published.map((c) => c.platform)])];
  const perPlatform = platforms.map((p) => ({
    platform: p,
    accounts: acc.filter((a) => a.platform === p),
    ...platStats(acc.filter((a) => a.platform === p), published.filter((c) => c.platform === p)),
  })).sort((a, b) => (b.followers || 0) - (a.followers || 0) || (b.views || 0) - (a.views || 0));

  const series = [];
  for (let t = start; t <= end; t += DAY) {
    const d = dayKey(t);
    const dayItems = published.filter((c) => c.published_at && dayKey(c.published_at) === d);
    const fs = acc.map((a) => accFollowers(a, d));
    series.push({
      date: d,
      followers: fs.some((v) => v !== null) ? sum(fs) : null,
      views: sum(dayItems.map((c) => c.views)),
      posts: dayItems.length,
    });
  }

  const recent = published
    .filter((c) => { const t = time(c); return t !== null && t >= start; })
    .map((c) => ({ ...c, interactions: interactions(c), er: engagementRate(c) }));

  return { totals, perPlatform, series, recent, start: dayKey(start), end: dayKey(end), hasData: acc.length > 0 || published.length > 0, hasSample: [...accounts, ...contents].some((r) => r.is_sample) };
}

export function sortRows(rows, key = 'views', desc = true) {
  const val = (r) => (key === 'published_at' ? (r.published_at || '') : key === 'title' ? (r.title || '') : r[key] ?? -1);
  return [...rows].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
}

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

const HEADER_ALIASES = {
  platform: ['platform', '平台'],
  title: ['title', '标题'],
  url: ['url', 'link', '链接'],
  published_at: ['published_at', 'publish_time', 'date_published', '发布时间', '发布日期'],
  views: ['views', 'impressions', 'reads', '阅读', '阅读量', '曝光', '播放', '播放量', '浏览'],
  likes: ['likes', '点赞', '赞'],
  comments: ['comments', 'replies', '评论'],
  shares: ['shares', 'reposts', 'retweets', '转发', '分享'],
  saves: ['saves', 'bookmarks', '收藏'],
  date: ['date', '日期'],
  handle: ['handle', 'account', 'username', '账号', '账号名'],
  followers: ['followers', 'fans', '粉丝', '粉丝数'],
};

export const CSV_TEMPLATES = {
  contents: 'platform,title,url,published_at,views,likes,comments,shares,saves\n小红书,独立开发第 100 天复盘,https://example.com/post/1,2026-12-18 20:30,5321,210,36,12,88\n',
  followers: 'date,platform,handle,followers\n2026-12-18,X,your_handle,3210\n2026-12-19,X,your_handle,3245\n',
};

// 解析导入文件：自动识别“内容数据”或“账号粉丝”两种格式。
export function csvToRecords(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { kind: null, records: [], errors: ['文件里没有数据行'] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [key, names] of Object.entries(HEADER_ALIASES)) {
    const i = head.findIndex((h) => names.includes(h));
    if (i >= 0) idx[key] = i;
  }
  const kind = idx.followers !== undefined && idx.handle !== undefined ? 'followers' : idx.title !== undefined || idx.url !== undefined ? 'contents' : null;
  if (!kind || idx.platform === undefined) return { kind: null, records: [], errors: ['无法识别表头：需要 platform 列，以及 title/url（内容数据）或 handle/followers（账号粉丝）'] };
  const records = [], errors = [];
  rows.slice(1).forEach((r, n) => {
    const get = (k) => (idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim());
    const platform = normalizePlatform(get('platform'));
    if (!platform) { errors.push(`第 ${n + 2} 行：不认识的平台「${get('platform')}」`); return; }
    const num = (k) => { const v = get(k).replace(/[,\s]/g, ''); if (!v) return null; const m = v.match(/^([\d.]+)(万|w|k)?$/i); if (!m) return null; return Math.round(Number(m[1]) * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e4) : 1)); };
    if (kind === 'contents') {
      const pub = get('published_at');
      const d = pub ? new Date(pub.replace(' ', 'T')) : null;
      if (d && Number.isNaN(d.getTime())) { errors.push(`第 ${n + 2} 行：发布时间格式不对「${pub}」`); return; }
      records.push({ platform, title: get('title') || null, url: get('url') || null, published_at: d ? d.toISOString() : null, status: 'published', source: 'csv',
        views: num('views'), likes: num('likes'), comments: num('comments'), shares: num('shares'), saves: num('saves') });
    } else {
      const handle = get('handle');
      if (!handle) { errors.push(`第 ${n + 2} 行：缺少账号`); return; }
      records.push({ platform, handle, date: get('date') || undefined, followers: num('followers'), connector: 'csv' });
    }
  });
  return { kind, records, errors };
}

// ---------- 格式化 ----------
export function fmtNum(n) {
  if (n === null || n === undefined) return '—';
  const a = Math.abs(n);
  if (a >= 1e8) return `${(n / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
  if (a >= 1e4) return `${(n / 1e4).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '')}万`;
  return n.toLocaleString('zh-CN');
}
export const fmtPct = (r) => (r === null || r === undefined ? '—' : `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`);
export function delta(cur, prev) {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
  return cur - prev;
}
