// node --test scripts/*.test.mjs（需要 Node 22.18+ 以直接加载 agents/*.ts）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAngles, renderMarkdown, extractSection, readSSE } from '../public/lib.js';
import { anglesSystemPrompt, draftSystemPrompt, PLATFORMS } from '../agents/_prompts.ts';
import { platforms, text } from '../agents/_input.ts';
import { resolveModel } from '../agents/_model.ts';

test('parseAngles 解析完整和流到一半的方向', () => {
  const s = '【角度1】\n标题方向：A 标题\n核心判断：判断一\n切入点：场景\n续行\n【角度2】\n**标题方向**：B';
  const a = parseAngles(s);
  assert.equal(a.length, 2);
  assert.equal(a[0].fields['标题方向'], 'A 标题');
  assert.equal(a[0].fields['切入点'], '场景\n续行');
  assert.equal(a[1].fields['标题方向'], 'B');
  assert.match(a[0].raw, /^【角度1】/);
});

test('renderMarkdown 转义 HTML 并高亮待补', () => {
  const html = renderMarkdown('## 正文\n<script>x</script>\n- 一\n- 二\n【待补：数据】');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /<h3>正文<\/h3>/);
  assert.match(html, /<ul><li>一<\/li><li>二<\/li><\/ul>/);
  assert.match(html, /class="todo"/);
});

test('extractSection 只取正文', () => {
  const md = '## 标题候选\n1. a\n\n## 正文\n第一段\n\n### 小标题\n第二段\n\n## 待核对\n- x';
  assert.equal(extractSection(md), '第一段\n\n### 小标题\n第二段');
});

test('readSSE 区分正常结束和中断', async () => {
  const mk = (s) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(s)); c.close(); } }));
  const got = [];
  assert.equal(await readSSE(mk('data: {"type":"ai_response","content":"hi"}\n\ndata: [DONE]\n\n'), (e) => got.push(e)), true);
  assert.equal(got[0].content, 'hi');
  assert.equal(await readSSE(mk('data: {"type":"ping"}\n\n'), () => {}), false);
  await assert.rejects(readSSE(mk('data: {"type":"error_message"}\n\n'), () => { throw new Error('boom'); }), /boom/);
});

test('默认禁止服务端模型，必须显式开启', async () => {
  const { onRequestGet } = await import('../cloud-functions/api/status.js');
  const env = { AI_GATEWAY_BASE_URL: 'https://example.org', AI_GATEWAY_API_KEY: crypto.randomUUID(), DEEPSEEK_API_KEY: crypto.randomUUID() };
  assert.throws(() => resolveModel(env), /自己的 API Key/);
  assert.equal((await (await onRequestGet({ env })).json()).model, 'none');
  env.ALLOW_SERVER_MODEL = 'true';
  assert.equal(resolveModel(env).provider, 'makers-gateway');
  assert.equal((await (await onRequestGet({ env })).json()).model, 'makers-gateway');
});

test('系统提示包含仓库 Skill 原文和补充平台规范', () => {
  const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
  assert.ok(anglesSystemPrompt().includes('## 去模板化审校'));
  const map = { x: 'skills/self-media-platform-copywriting/references/x.md', wechat: 'skills/self-media-platform-copywriting/references/wechat.md',
    youtube: 'skills/self-media-platform-copywriting/references/youtube.md', douyin: 'skills/self-media-platform-copywriting/references/short-video-platforms.md',
    weibo: 'web/platform-specs/weibo.md', zhihu: 'web/platform-specs/zhihu.md', linkedin: 'web/platform-specs/linkedin.md', threads: 'web/platform-specs/threads.md' };
  for (const [p, rel] of Object.entries(map)) assert.ok(draftSystemPrompt(p).includes(read(rel).split('\n')[0]), p);
  for (const p of Object.keys(PLATFORMS)) {
    const prompt = draftSystemPrompt(p);
    assert.ok(prompt.includes(PLATFORMS[p].body), `${p} body`);
    assert.ok(!prompt.includes('<skill name="platform:' + p + ':undefined'), p);
    for (const key of PLATFORMS[p].specs) assert.match(prompt, new RegExp(`platform:${p}:${key}">\\n\\S`), `${p}:${key} 非空`);
  }
});

test('输入校验与模型选择', () => {
  assert.deepEqual(platforms(['x', 'x', 'tiktok', 'wechat', 'zhihu']), ['x', 'wechat', 'zhihu']);
  assert.equal(text('  ab  ', 1), 'a');
  assert.equal(resolveModel({ ALLOW_SERVER_MODEL: 'true', AI_GATEWAY_API_KEY: 'k', AI_GATEWAY_BASE_URL: 'https://g/v1/' }).baseURL, 'https://g/v1');
  assert.equal(resolveModel({ ALLOW_SERVER_MODEL: 'true', AI_GATEWAY_API_KEY: 'k', AI_GATEWAY_BASE_URL: 'u' }).model, '@makers/deepseek-v4-flash');
  assert.equal(resolveModel({ ALLOW_SERVER_MODEL: 'true', DEEPSEEK_API_KEY: 'k' }).provider, 'deepseek');
  assert.throws(() => resolveModel({}), /缺少模型配置/);
});

test('历史记录去重、置顶、限量', async () => {
  const { upsertHistory } = await import('../public/lib.js');
  let list = [];
  list = upsertHistory(list, { id: 'a', v: 1 });
  list = upsertHistory(list, { id: 'b' });
  list = upsertHistory(list, { id: 'a', v: 2 });
  assert.deepEqual(list.map((r) => r.id), ['a', 'b']);
  assert.equal(list[0].v, 2);
  assert.equal(upsertHistory(Array.from({ length: 40 }, (_, i) => ({ id: String(i) })), { id: 'x' }, 30).length, 30);
});

test('本机配置优先且不能混用服务端 Key，拒绝非 HTTPS 和本机地址', () => {
  const env = { AI_GATEWAY_API_KEY: crypto.randomUUID(), AI_GATEWAY_BASE_URL: 'https://gateway.example.org' };
  const context = { request: { headers: { 'x-model-base': 'https://example.org/v1/', 'x-model-name': 'demo' } } };
  assert.throws(() => resolveModel(env, context), /不完整/);
  context.request.headers['x-model-key'] = crypto.randomUUID();
  assert.equal(resolveModel(env, context).provider, 'custom');
  for (const url of ['http://example.org', 'https://127.0.0.1', 'https://localhost', 'https://user@example.org']) {
    context.request.headers['x-model-base'] = url;
    assert.throws(() => resolveModel(env, context), /HTTPS/);
  }
});

test('模型连接测试只发一个输出 token，不回显服务商错误正文', async t => {
  const { onRequestPost } = await import('../agents/model-test.ts');
  const key = crypto.randomUUID();
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(key, { status: 401 }));
  const response = await onRequestPost({ request: { headers: {
    'x-model-base': 'https://example.org', 'x-model-name': 'demo', 'x-model-key': key,
  } } });
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes(key));
  const [, init] = mock.mock.calls[0].arguments;
  assert.equal(JSON.parse(init.body).max_tokens, 1);
  assert.ok(init.headers.Authorization === 'Bearer ' + key);
  assert.equal(init.redirect, 'error');
});
