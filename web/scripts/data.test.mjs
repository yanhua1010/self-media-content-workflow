// 数据层：本地文件存储、看板聚合、CSV、平台别名、示例数据、内容接口
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getStore, storageKind } from '../cloud-functions/_lib/store.js';
import { buildSampleData, seedSample, clearSample } from '../cloud-functions/_lib/sample.js';
import { buildDashboard, parseCSV, csvToRecords, extractTitle, sortRows, fmtNum } from '../public/data.js';
import { normalizePlatform } from '../public/platforms.js';
import { lineChart } from '../public/chart.js';
import * as contentsApi from '../cloud-functions/api/contents.js';

const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'wren-')); return { dir: d, file: join(d, 'store.json') }; };

test('storageKind 按环境变量选择存储', () => {
  assert.equal(storageKind({ MY_PG_URL: 'u', MY_PG_SECRET_KEY: 'k' }), 'makers-pg');
  assert.equal(storageKind({ LOCAL_STORE_FILE: '/tmp/x' }), 'local-file');
  assert.equal(storageKind({}), 'none');
});

test('getStore 未绑定数据库时返回 503 提示', async () => {
  await assert.rejects(getStore({}), (e) => e.status === 503 && /PostgreSQL/.test(e.message));
});

test('本地文件存储：upsert / select / update / remove，保留 created_at', async () => {
  const { dir, file } = tmp();
  try {
    const db = await getStore({ LOCAL_STORE_FILE: file });
    const [a] = await db.upsert('ideas', { id: 'i1', title: 'A' });
    assert.equal(a.status, 'new');
    assert.ok(a.created_at);
    await new Promise((r) => setTimeout(r, 5));
    const [b] = await db.upsert('ideas', { id: 'i1', title: 'B' });
    assert.equal(b.created_at, a.created_at);
    await db.upsert('ideas', [{ id: 'i2', title: 'C', status: 'used' }, { id: 'i3', title: 'D' }]);
    assert.equal((await db.select('ideas', { eq: { status: 'new' } })).length, 2);
    assert.deepEqual((await db.select('ideas', { order: ['title', false], limit: 2 })).map((r) => r.title), ['D', 'C']);
    await db.update('ideas', { status: 'archived' }, { id: 'i3' });
    assert.equal((await db.select('ideas', { eq: { id: 'i3' } }))[0].status, 'archived');
    assert.equal(await db.remove('ideas', { id: 'i2' }), 1);
    await assert.rejects(db.remove('ideas', {}), /过滤条件/);
    await assert.rejects(db.upsert('ideas', { title: 'no id' }), /主键/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('示例数据可填充、可只清除示例行', async () => {
  const { dir, file } = tmp();
  try {
    const db = await getStore({ LOCAL_STORE_FILE: file });
    await db.upsert('contents', { id: 'real', platform: 'x', status: 'published', title: '真实' });
    const n = await seedSample(db, new Date('2026-12-20T00:00:00Z'));
    assert.equal(n.accounts, 5);
    assert.ok((await db.select('contents', {})).length > 10);
    await clearSample(db);
    const left = await db.select('contents', {});
    assert.deepEqual(left.map((r) => r.id), ['real']);
    assert.equal((await db.select('accounts', {})).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('buildDashboard 汇总粉丝增长、发布数、阅读和互动率', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const data = {
    accounts: [{ id: 'x:a', platform: 'x', handle: 'a', followers: 130 }],
    snapshots: [
      { account_id: 'x:a', date: '2026-11-10', followers: 90 },
      { account_id: 'x:a', date: '2026-12-13', followers: 100 },
      { account_id: 'x:a', date: '2026-12-20', followers: 130 },
    ],
    contents: [
      { id: '1', platform: 'x', status: 'published', published_at: '2026-12-19T10:00:00Z', views: 1000, likes: 40, comments: 5, shares: 5 },
      { id: '2', platform: 'xiaohongshu', status: 'published', published_at: '2026-12-01T10:00:00Z', views: 500, likes: 50 },
      { id: '3', platform: 'x', status: 'draft', views: 99999 },
      { id: '4', platform: 'x', status: 'published', published_at: '2026-12-10T10:00:00Z', views: 200 },
    ],
  };
  const d = buildDashboard(data, { days: 7, now });
  assert.equal(d.totals.followers, 130);
  assert.equal(d.totals.followersDelta, 30);
  assert.equal(d.totals.posts7, 1);
  assert.equal(d.totals.posts30, 3);
  assert.equal(d.totals.views, 1000);
  assert.equal(d.totals.viewsPrev, 200);
  assert.equal(d.totals.er, 0.05);
  assert.equal(d.series.length, 7);
  assert.equal(d.series.at(-1).followers, 130);
  assert.equal(d.series[0].followers, 100);
  assert.deepEqual(d.recent.map((r) => r.id), ['1']);
  assert.deepEqual(d.perPlatform.map((p) => p.platform), ['x', 'xiaohongshu']);
  const xhs = buildDashboard(data, { days: 30, now, platform: 'xiaohongshu' });
  assert.equal(xhs.totals.followers, null);
  assert.equal(xhs.totals.views, 500);
  assert.equal(buildDashboard({}, {}).hasData, false);
});

test('buildDashboard 处理示例数据', () => {
  const s = buildSampleData(new Date('2026-12-20T00:00:00Z'));
  const d = buildDashboard(s, { days: 30, now: Date.parse('2026-12-20T08:00:00Z') });
  assert.ok(d.hasSample);
  assert.ok(d.totals.followersDelta > 0);
  assert.ok(d.recent.length > 5);
  assert.equal(sortRows(d.recent, 'views')[0].views, Math.max(...d.recent.map((r) => r.views)));
});

test('parseCSV 处理引号、逗号、换行和 BOM', () => {
  const rows = parseCSV('\uFEFFa,b\r\n"x, y","say ""hi""\nok"\n\n1,2');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"\nok'], ['1', '2']]);
});

test('csvToRecords 识别内容表和粉丝表，支持中文表头和万', () => {
  const c = csvToRecords('平台,标题,链接,发布时间,阅读,点赞\n小红书,A,https://a,2026-12-18 20:30,1.2万,300\n火星,B,,,,');
  assert.equal(c.kind, 'contents');
  assert.equal(c.records.length, 1);
  assert.equal(c.records[0].platform, 'xiaohongshu');
  assert.equal(c.records[0].views, 12000);
  assert.equal(c.errors.length, 1);
  const f = csvToRecords('date,platform,handle,followers\n2026-12-18,X,me,"3,210"');
  assert.equal(f.kind, 'followers');
  assert.deepEqual(f.records[0], { platform: 'x', handle: 'me', date: '2026-12-18', followers: 3210, connector: 'csv' });
  assert.equal(csvToRecords('foo,bar\n1,2').kind, null);
});

test('normalizePlatform 接受中文名和别名', () => {
  assert.equal(normalizePlatform('小红书'), 'xiaohongshu');
  assert.equal(normalizePlatform('Twitter'), 'x');
  assert.equal(normalizePlatform('公众号'), 'wechat');
  assert.equal(normalizePlatform('视频号'), 'channels');
  assert.equal(normalizePlatform('nope'), null);
});

test('extractTitle 取第一条标题候选', () => {
  assert.equal(extractTitle('## 标题候选\n1. **第一个标题**\n2. 第二个\n\n## 正文\n内容'), '第一个标题');
  assert.equal(extractTitle('## 正文\n一段话'), '一段话');
});

test('lineChart 空数据显示提示，有数据输出 SVG', () => {
  assert.match(lineChart([{ date: '2026-12-01', value: null }], { label: '粉丝' }), /还没有粉丝数据/);
  const svg = lineChart([{ date: '2026-12-01', value: 1 }, { date: '2026-12-02', value: 3 }]);
  assert.match(svg, /<svg/);
  assert.match(svg, /<path class="line" d="M/);
  assert.equal(fmtNum(12345), '1.2万');
});

test('contents 接口：口令、导入去重、preserve 不覆盖发布信息', async () => {
  const { dir, file } = tmp();
  const env = { ACCESS_CODE: 'c', LOCAL_STORE_FILE: file };
  const call = (method, body, q = '') => contentsApi[`onRequest${method[0]}${method.slice(1).toLowerCase()}`]({
    env, request: new Request(`http://x/api/contents${q}`, { method, headers: { 'x-access-code': 'c', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }),
  }).then(async (r) => ({ status: r.status, data: await r.json() }));
  try {
    const denied = await contentsApi.onRequestGet({ env, request: new Request('http://x/api/contents') });
    assert.equal(denied.status, 401);
    const rows = [{ platform: '小红书', title: 'A', url: 'https://a', views: '1,000' }];
    await call('POST', { rows, source: 'csv' });
    await call('POST', { rows, source: 'csv' });
    let { data } = await call('GET');
    assert.equal(data.items.length, 1);
    assert.equal(data.items[0].views, 1000);
    assert.equal(data.items[0].status, 'published');
    await call('POST', { row: { id: 'j:x', platform: 'x', body: 'v1' } });
    await call('POST', { row: { id: 'j:x', platform: 'x', body: 'v1', url: 'https://x.com/1', views: 5 } });
    await call('POST', { preserve: true, row: { id: 'j:x', platform: 'x', body: 'v2' } });
    ({ data } = await call('GET', null, '?id=j:x'));
    assert.equal(data.items[0].body, 'v2');
    assert.equal(data.items[0].status, 'published');
    assert.equal(data.items[0].views, 5);
    assert.equal((await call('POST', { row: { platform: '火星' } })).status, 400);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
