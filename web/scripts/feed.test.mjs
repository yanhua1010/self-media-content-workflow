import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { openStore } from '../public/local/store.js';
import { post } from '../public/local/ideas.js';
import { SOURCES } from '../cloud-functions/_lib/trends.js';
import { onRequestPost as cron } from '../cloud-functions/api/cron/trends.js';
import { onRequestPost as manual } from '../cloud-functions/api/trends.js';
import { onRequestPost as search } from '../cloud-functions/api/search.js';

test('公开定时抓取隔离异常、跳过 X；个人搜索不污染共享缓存', async t => {
  const dir = await mkdtemp(tmpdir() + '/wren-');
  t.after(() => rm(dir, { recursive: true }));
  const env = { LOCAL_TRENDS_FILE: dir + '/cache' };
  for (const [key, source] of Object.entries(SOURCES)) {
    t.mock.method(source, 'fetch', async () => {
      if (key === 'v2ex') throw new DOMException('', 'TimeoutError');
      return [{ id: key, title: key, url: 'https://example.org' }];
    });
  }
  await cron({ env });
  assert.equal(SOURCES.x.fetch.mock.callCount(), 0);
  const request = new Request('https://example.org', { method: 'POST', headers: { 'x-bearer-token': crypto.randomUUID() },
    body: JSON.stringify({ keywords: ['AI'] }) });
  await search({ env, request });
  assert.equal(SOURCES.x.fetch.mock.callCount(), 1);
  const feed = await (await manual({ env })).json();
  assert.ok(feed.retry_after > 0);
  assert.equal(SOURCES.github.fetch.mock.callCount(), 1);
  assert.equal(feed.sources.find(s => s.key === 'v2ex').error, '请求超时');
  assert.ok(!feed.items.some(i => i.source === 'x'));
});

test('本机重复收藏保留备注', async () => {
  const db = await openStore(crypto.randomUUID());
  const body = { trend_id: 'a', title: 'Vibe Coding' };
  await post({ db, body: { ...body, note: 'keep' } });
  assert.equal((await post({ db, body })).item.note, 'keep');
});
