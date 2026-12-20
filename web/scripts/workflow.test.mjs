import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { onRequestPost as saveIdea } from '../cloud-functions/api/ideas.js';
import { onRequestPost as saveContent } from '../cloud-functions/api/contents.js';
import { onRequestGet as dashboard } from '../cloud-functions/api/dashboard.js';
import { onRequestPost as angles } from '../agents/angles.ts';
import { onRequestPost as draft } from '../agents/draft.ts';
import { readSSE, parseAngles } from '../public/lib.js';
import { buildDashboard } from '../public/data.js';

test('从收藏到多平台写稿、标记发布、回查看板，所有模型请求都使用本机配置', async t => {
  const dir = await mkdtemp(tmpdir() + '/wren-');
  t.after(() => rm(dir, { recursive: true }));
  const env = { LOCAL_STORE_FILE: dir + '/db', ACCESS_CODE: crypto.randomUUID(), DEEPSEEK_API_KEY: crypto.randomUUID() };
  const headers = { 'x-access-code': env.ACCESS_CODE };
  const send = async (fn, body) => {
    const request = new Request('https://example.org', { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body) });
    const res = await fn({ env, request });
    assert.ok(res.ok);
    return res.json();
  };
  const key = crypto.randomUUID();
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://example.org/v1/chat/completions');
    assert.ok(options.headers.Authorization === 'Bearer ' + key);
    assert.equal(JSON.parse(options.body).model, 'demo');
    const content = mock.mock.callCount() === 0 ? '【角度1】\n标题方向：选题' : '## 正文\n正文内容';
    return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n');
  });
  const generate = async (fn, body) => {
    const response = await fn({ env, request: { body, headers: { ...headers, 'x-model-key': key, 'x-model-name': 'demo', 'x-model-base': 'https://example.org/v1' } } });
    let text = '';
    assert.ok(await readSSE(response, event => {
      assert.notEqual(event.type, 'error_message');
      if (event.type === 'ai_response') text += event.content;
    }));
    return text;
  };
  const { item } = await send(saveIdea, { title: '选题', trend_id: 'gh:demo', source: 'github' });
  const input = { material: item.title, platforms: ['x', 'xiaohongshu', 'wechat'] };
  const [angle] = parseAngles(await generate(angles, input));
  const rows = await Promise.all(input.platforms.map(async platform => {
    const body = await generate(draft, { ...input, angle: angle.raw, platform });
    assert.match(body, /正文内容/);
    return (await send(saveContent, { row: { id: 'job:' + platform, title: item.title, idea_id: item.id, platform, body } })).items[0];
  }));
  assert.equal((await send(dashboard)).contents.length, 0);
  const url = 'https://example.org/demo';
  await send(saveContent, { row: { ...rows[0], url, published_at: new Date().toISOString() } });
  await send(saveContent, { row: rows[0], preserve: true });
  const { recent } = buildDashboard(await send(dashboard));
  assert.equal(recent.length, 1);
  assert.equal(recent[0].url, url);
  assert.equal(recent[0].idea_id, item.id);
  assert.equal(mock.mock.callCount(), 4);
});
