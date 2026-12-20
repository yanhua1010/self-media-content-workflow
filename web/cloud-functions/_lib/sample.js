// 示例数据：确定性生成（同一天调用结果一致），所有行 is_sample=true，账号名带「示例」字样，
// 看板顶部会显示「当前为示例数据」横幅，一键清除。
const DAY = 86400_000;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const ACCOUNTS = [
  { platform: 'x', handle: 'sample_wren', display_name: '示例账号 · X', base: 3200, growth: 18 },
  { platform: 'xiaohongshu', handle: '示例账号-小红书', display_name: '示例账号 · 小红书', base: 5400, growth: 35 },
  { platform: 'wechat', handle: '示例公众号', display_name: '示例账号 · 公众号', base: 8100, growth: 22 },
  { platform: 'douyin', handle: '示例账号-抖音', display_name: '示例账号 · 抖音', base: 12000, growth: 60 },
  { platform: 'youtube', handle: 'SampleWren', display_name: '示例账号 · YouTube', base: 1500, growth: 9 },
];

const TITLES = [
  ['x', '我用 3 个 AI 工具把一个人的出海 SaaS 跑通了'],
  ['xiaohongshu', '独立开发第 100 天：真实收入和踩坑清单'],
  ['wechat', 'Vibe coding 一个月后，我重新理解了「写代码」'],
  ['douyin', '60 秒看懂：AI 编程工具怎么选'],
  ['youtube', 'Building a SaaS in a weekend with AI agents'],
  ['x', 'Cursor 和 Claude Code 我现在怎么分工'],
  ['xiaohongshu', '出海产品第一笔美元收入，我做对了这 4 件事'],
  ['wechat', '一个人做产品，如何搭建内容飞轮'],
  ['douyin', '这个开源工具帮我每天省 2 小时'],
  ['x', 'Product Hunt 上线复盘：排名、流量和转化'],
  ['youtube', 'My indie hacker stack for 2027'],
  ['xiaohongshu', 'AI 工具清单｜做自媒体必备的 7 个'],
  ['wechat', '从 0 到 1000 个用户：冷启动的笨办法'],
  ['douyin', '独立开发者的一天'],
  ['x', 'Vibe coding 的边界在哪里'],
  ['xiaohongshu', '出海独立站，第一个月我只做了这件事'],
  ['wechat', 'AI agent 落地：三个真实场景'],
  ['douyin', '3 个最值得学的 AI 工作流'],
];

const SCALE = { x: 4000, xiaohongshu: 9000, wechat: 3000, douyin: 40000, youtube: 2500 };

export function buildSampleData(now = new Date()) {
  const today = new Date(now.toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
  const r = rng(20261227);
  const accounts = [];
  const snapshots = [];
  for (const a of ACCOUNTS) {
    const id = `${a.platform}:${a.handle.toLowerCase()}`;
    let f = a.base;
    for (let d = 89; d >= 0; d--) {
      f += Math.round(a.growth * (0.4 + r() * 1.2) + (r() < 0.06 ? a.growth * 6 : 0));
      snapshots.push({ id: `${id}:${new Date(today - d * DAY).toISOString().slice(0, 10)}`, account_id: id, platform: a.platform,
        date: new Date(today - d * DAY).toISOString().slice(0, 10), followers: f, is_sample: true });
    }
    accounts.push({ id, platform: a.platform, handle: a.handle, display_name: a.display_name, followers: f, connector: 'sample', is_sample: true });
  }
  const contents = TITLES.map(([platform, title], i) => {
    const age = Math.floor(i * 3.1 + r() * 2) + 1;
    const views = Math.round(SCALE[platform] * (0.3 + r() * 1.7) * (r() < 0.12 ? 4 : 1));
    const er = 0.02 + r() * 0.07;
    const likes = Math.round(views * er * 0.7);
    return {
      id: `sample:${i}`, platform, title, status: 'published', source: 'sample', is_sample: true,
      url: null, published_at: new Date(today - age * DAY + (1 + Math.floor(r() * 12)) * 3600_000).toISOString(),
      views, likes, comments: Math.round(views * er * 0.12), shares: Math.round(views * er * 0.1), saves: Math.round(views * er * 0.08),
    };
  });
  const ideas = [
    { id: 'sample-idea:1', title: '示例：把本周 HN 热帖改写成小红书清单', source: 'sample', status: 'new', is_sample: true, note: '示例创意，可删除' },
    { id: 'sample-idea:2', title: '示例：独立开发者年度复盘模板', source: 'sample', status: 'new', is_sample: true },
  ];
  return { accounts, snapshots, contents, ideas };
}

export async function seedSample(db, now) {
  const d = buildSampleData(now);
  await db.upsert('accounts', d.accounts);
  await db.upsert('snapshots', d.snapshots);
  await db.upsert('contents', d.contents);
  await db.upsert('ideas', d.ideas);
  return { accounts: d.accounts.length, snapshots: d.snapshots.length, contents: d.contents.length, ideas: d.ideas.length };
}

export async function clearSample(db) {
  for (const t of ['snapshots', 'contents', 'ideas', 'accounts']) await db.remove(t, { is_sample: true });
  return { ok: true };
}
