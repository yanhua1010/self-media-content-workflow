import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { searchRecent, searchQuery, syncAccount } from '../cloud-functions/_lib/x.js';
import { onRequestPost } from '../cloud-functions/api/x-sync.js';
import { getStore } from '../cloud-functions/_lib/store.js';

test('X 搜索限制长度、排除转发并按赞数排序，缺少令牌不联网', async t => {
  assert.equal(searchQuery(['vibe coding', '出海', 'a'.repeat(512)]), '("vibe coding" OR "出海") -is:retweet');
  await assert.rejects(syncAccount('', 'demo'), /未配置/);
  t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(url.startsWith('https://api.x.com/2/tweets/search/recent?'));
    return Response.json({ data: [1, 3].map(n => ({ id: String(n), text: 'post', public_metrics: { like_count: n } })) });
  });
  assert.equal((await searchRecent(crypto.randomUUID(), ['AI']))[0].score, 3);
});

test('同步 X 快照和指标，兼容旧域名，保留创意及稿件，重复同步不新增', async t => {
  const dir = await mkdtemp(tmpdir() + '/wren-');
  t.after(() => rm(dir, { recursive: true }));
  const env = { LOCAL_STORE_FILE: dir + '/db', ACCESS_CODE: crypto.randomUUID(), X_BEARER_TOKEN: crypto.randomUUID() };
  const db = await getStore(env);
  await db.upsert('contents', { id: 'draft', platform: 'x', idea_id: 'idea', body: 'original', status: 'published', url: 'https://twitter.com/demo/status/1?s=1' });
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/users/by/username/demo?')) return Response.json({ data: { id: '42', username: 'demo', public_metrics: { followers_count: 50 } } });
    assert.ok(url.includes('/users/42/tweets?'));
    return Response.json({ data: ['1','2'].map(id => ({ id, text: 'post', created_at: new Date().toISOString(),
      public_metrics: { impression_count: 55, like_count: 5, reply_count: 3, retweet_count: 2, bookmark_count: 1 } })) });
  });
  for (let i = 0; i < 2; i++) {
    const request = new Request('https://example.org', { method: 'POST', headers: { 'x-access-code': env.ACCESS_CODE }, body: JSON.stringify({ handle: '@demo' }) });
    assert.equal((await onRequestPost({ env, request })).status, 200);
  }
  assert.equal((await db.select('accounts'))[0].connector, 'x-api');
  assert.equal((await db.select('snapshots')).length, 1);
  const list = await db.select('contents');
  assert.equal(list.length, 2);
  const row = list.find(r => r.id === 'draft');
  assert.deepEqual([row.idea_id, row.body, row.views, row.likes, row.comments, row.shares, row.saves], ['idea','original',55,5,3,2,1]);
});
