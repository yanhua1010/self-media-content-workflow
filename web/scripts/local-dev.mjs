#!/usr/bin/env node
// 本地调试用的最小模拟器，只在没有登录 Makers、用不了 `makers dev` 时使用。
//
// `makers dev` 需要登录（CLI 1.0.2 把 dev 列为必须登录的命令），而录屏前主人未必想先登录。
// 这个脚本按 Makers 的约定调用同一份 agents/*.ts 和 cloud-functions/**/*.js：
//   - agents：context.request.body 已解析、headers 是普通对象、signal 跟随客户端断开、context.env、context.conversation_id
//   - cloud functions：context.request 是标准 Request、context.env
// 它不是 Makers 运行时，不模拟 store/tools/sandbox。能登录时请用 `npm run dev`（makers dev）。
//
// 需要 Node 22.18+（原生剥离 TypeScript 类型）。用法：node scripts/local-dev.mjs [--port 8088]

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const portArg = process.argv.indexOf('--port');
const PORT = portArg > -1 ? Number(process.argv[portArg + 1]) : 8088;

function loadEnv() {
  const env = {};
  for (const name of ['.env', '.env.local']) {
    const file = join(ROOT, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return env;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

async function readRaw(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

async function sendResponse(res, response) {
  const headers = Object.fromEntries(response.headers.entries());
  res.writeHead(response.status, headers);
  if (!response.body) return res.end();
  Readable.fromWeb(response.body).pipe(res);
}

function pick(mod, method) {
  const name = `onRequest${method[0]}${method.slice(1).toLowerCase()}`;
  return mod[name] || mod.onRequest;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const env = loadEnv(); // 每次请求重读，改 .env 不用重启
  // 没有绑定 Makers PostgreSQL 时，本地用 JSON 文件替身（已在 .gitignore 里忽略 .data/）
  if (!env.MY_PG_URL && !env.LOCAL_STORE_FILE) env.LOCAL_STORE_FILE = join(ROOT, '.data', 'store.json');
  try {
    // 1) agents/<name>.ts → POST /<name>
    const agentFile = join(ROOT, 'agents', `${url.pathname.slice(1)}.ts`);
    if (/^\/[a-z0-9-]+$/.test(url.pathname) && existsSync(agentFile)) {
      const mod = await import(pathToFileURL(agentFile).href);
      const handler = pick(mod, req.method);
      if (!handler) { res.writeHead(405); return res.end(); }
      const raw = await readRaw(req);
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch { body = raw; }
      const ac = new AbortController();
      res.on('close', () => { if (!res.writableFinished) ac.abort(); });
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
      const context = {
        request: { body, headers, method: req.method, url: url.href, query: Object.fromEntries(url.searchParams), signal: ac.signal },
        env,
        conversation_id: headers['makers-conversation-id'] || '',
        run_id: crypto.randomUUID(),
      };
      return sendResponse(res, await handler(context));
    }

    // 2) cloud-functions/<path>.js → /<path>
    const fnFile = join(ROOT, 'cloud-functions', `${url.pathname.slice(1)}.js`);
    if (/^\/[a-z0-9/_-]+$/.test(url.pathname) && !url.pathname.includes('/_') && existsSync(fnFile)) {
      const mod = await import(pathToFileURL(fnFile).href);
      const handler = pick(mod, req.method);
      if (!handler) { res.writeHead(405); return res.end(); }
      const raw = await readRaw(req);
      const request = new Request(url.href, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : raw });
      return sendResponse(res, await handler({ request, env, params: {}, server: { region: 'local' } }));
    }

    // 3) 静态文件
    let file = normalize(join(PUBLIC, decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) file = join(PUBLIC, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`本地模拟器：http://127.0.0.1:${PORT}/  （非 Makers 运行时，仅用于未登录时调试）`);
});
