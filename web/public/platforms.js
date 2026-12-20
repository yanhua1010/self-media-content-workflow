// 平台注册表：前端（选择、看板、内容库）和 agents（系统提示）共用同一份。
// specs：系统提示里要拼接的规范原文 key，对应 agents/_skills.generated.ts 的 SKILLS。
// body：本平台“正文”一节的格式要求。

export const PLATFORM_GROUPS = [
  { key: 'social', label: '图文与社交' },
  { key: 'longform', label: '长文与问答' },
  { key: 'video', label: '视频' },
];

export const PLATFORM_LIST = [
  { key: 'x', label: 'X', group: 'social', color: '#18181b', hint: '短帖或线程', specs: ['x'], maxTokens: 3000,
    body: '先写主帖；如果内容适合线程，用 1/、2/ 编号逐条写，每条承担独立信息任务。' },
  { key: 'xiaohongshu', label: '小红书', group: 'social', color: '#e5484d', hint: '图文 6–9 页', specs: ['xiaohongshu'], maxTokens: 3500,
    body: '先写完整正文；再用“P1 封面：…… / P2：……”列出 6 到 9 页的每页信息任务，封面文字标为待定。最后给话题和首评建议。' },
  { key: 'weibo', label: '微博', group: 'social', color: '#f97316', hint: '短博文 + 话题', specs: ['weibo'], maxTokens: 2500,
    body: '写一条可直接发布的微博正文，带 1 到 3 个 #话题#；可选再给一条补充评论。' },
  { key: 'threads', label: 'Threads', group: 'social', color: '#52525b', hint: '对话式短帖', specs: ['threads', 'englishAudience'], maxTokens: 2500,
    body: '写主帖和最多 3 条串联回复，每条一段，口语、像在聊天。' },
  { key: 'instagram', label: 'Instagram', group: 'social', color: '#c13584', hint: 'caption + hashtags', specs: ['instagram', 'englishAudience'], maxTokens: 3000,
    body: '写 caption（第一行就是钩子），给出轮播每页文字或 Reels 画面要点，最后单独一行 hashtags（5 到 10 个）。' },
  { key: 'linkedin', label: 'LinkedIn', group: 'longform', color: '#0a66c2', hint: '职业观点帖', specs: ['linkedin', 'englishAudience'], maxTokens: 3000,
    body: '写一篇 LinkedIn 帖子：前两行决定是否展开，短段落，结尾一个问题或行动；最后 3 个以内 hashtags。' },
  { key: 'wechat', label: '公众号', group: 'longform', color: '#30a46c', hint: '长文，小标题表达结论', specs: ['wechat'], maxTokens: 6000,
    body: '先写摘要一行，再写正文，小标题表达结论，段落适合手机阅读。' },
  { key: 'zhihu', label: '知乎', group: 'longform', color: '#1772f6', hint: '回答或文章', specs: ['zhihu'], maxTokens: 5000,
    body: '先写适合回答的问题（或文章标题），再写回答正文：第一段直接给结论，再给依据、经历和边界。' },
  { key: 'channels', label: '视频号', group: 'video', color: '#16a34a', hint: '短视频脚本', specs: ['shortVideo', 'shortVideoPlatforms'], maxTokens: 3500,
    body: '写 60 秒左右的口播脚本：前 3 秒钩子、分段口播（标注秒数）、对应画面/字幕、结尾行动；再给视频号发布描述和话题。' },
  { key: 'douyin', label: '抖音', group: 'video', color: '#111827', hint: '短视频脚本', specs: ['shortVideo', 'shortVideoPlatforms'], maxTokens: 3500,
    body: '写 30 到 60 秒的口播脚本：前 3 秒强冲突钩子、分段口播（标注秒数）、对应画面/字幕、结尾行动；再给抖音标题和话题。' },
  { key: 'youtube', label: 'YouTube', group: 'video', color: '#dc2626', hint: '标题 + 简介 + 章节', specs: ['youtube'], maxTokens: 3500,
    body: '写视频简介（前两行是钩子），章节时间戳列表（00:00 开始），标签建议，以及缩略图文字方案。' },
];

export const PLATFORMS = Object.fromEntries(PLATFORM_LIST.map((p) => [p.key, p]));
export const PLATFORM_KEYS = PLATFORM_LIST.map((p) => p.key);
export const DEFAULT_PLATFORMS = ['x', 'xiaohongshu', 'wechat'];

export function isPlatformKey(v) {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PLATFORMS, v);
}

// CSV、录入里允许写中文名或英文 key。
export function normalizePlatform(v) {
  const s = String(v || '').trim().toLowerCase();
  if (isPlatformKey(s)) return s;
  const hit = PLATFORM_LIST.find((p) => p.label.toLowerCase() === s);
  if (hit) return hit.key;
  const alias = { twitter: 'x', 'x/twitter': 'x', xhs: 'xiaohongshu', rednote: 'xiaohongshu', 微信公众号: 'wechat', 公众号: 'wechat', ig: 'instagram', yt: 'youtube', 微信视频号: 'channels' };
  return alias[s] || null;
}
