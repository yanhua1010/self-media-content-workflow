# 在线自媒体文案工作台（EdgeOne Makers）

把本仓库的自媒体 Skills 做成一个网页：输入选题或素材 → 选目标平台（X、小红书、公众号）→ 先出 3 个方向让你选 → 选定后三个平台**并行流式**生成正文，每栏一键复制。

文案规则不是另写的：后端把仓库里的 Skill 原文直接拼进系统提示，所以网页版和本地 Agent 版守同一套规则。用到的 Skill 和 references：

| 用途 | 来源 |
|---|---|
| 方向确认 | [self-media-content-brief](../skills/self-media-content-brief/SKILL.md) |
| 平台文案、去模板化审校 | [self-media-platform-copywriting](../skills/self-media-platform-copywriting/SKILL.md) |
| 平台规范 | [x.md](../skills/self-media-platform-copywriting/references/x.md)、[xiaohongshu.md](../skills/self-media-platform-copywriting/references/xiaohongshu.md)、[wechat.md](../skills/self-media-platform-copywriting/references/wechat.md) |
| 合规 | [compliance.md](../skills/self-media-platform-copywriting/references/compliance.md) |
| 账号声音、平台原生度自查 | [quality-gates.md](../skills/self-media-content-workflow/references/quality-gates.md) |

界面是产品后台式布局：左侧导航（新建文案、历史记录、设置）、顶部状态栏（当前模型、生成进度、口令状态）、主工作区按 01 素材 → 02 平台 → 03 方向 → 04 结果 排列。结果区可在“标签”和“分栏”之间切换，每个平台单独显示字数、token、状态，并可复制、重写、停止。历史记录只存在浏览器 localStorage（最多 30 条）。支持浅色 / 深色 / 跟随系统，窄屏时侧边栏折叠为抽屉。截图见 [_screenshots/](_screenshots/)。

不做：公众号草稿推送、竞品抓取、配图、文件交付。

## 结构

```
web/                         ← 部署根目录
├── edgeone.json             outputDirectory=public，agents.timeout=300，cloud function maxDuration=10
├── .env.example             声明要用的环境变量（CLI 靠它决定自动注入 AI_GATEWAY_*）
├── public/                  纯静态前端，无构建
│   ├── index.html
│   ├── style.css
│   ├── app.js               页面逻辑：新建文案 / 历史记录 / 设置三个视图（hash 路由）
│   └── lib.js               纯函数：方向解析、Markdown 渲染、SSE 读取、历史记录
├── agents/                  Makers Agents（文件即路由）
│   ├── angles.ts            POST /angles  出 3 个方向（SSE）
│   ├── draft.ts             POST /draft   写单个平台正文（SSE），前端每个平台发一次
│   ├── _model.ts            AI Gateway / 自带 DeepSeek Key，OpenAI 兼容流式调用
│   ├── _prompts.ts          把 Skill 原文组装成系统提示
│   ├── _skills.generated.ts 由脚本从 ../skills 生成，勿手改
│   ├── _auth.ts             访问口令
│   ├── _input.ts            请求体校验
│   └── _shared.ts           SSE 帮助函数（ping 心跳、[DONE]、error_message）
├── cloud-functions/api/
│   └── verify.js            POST /api/verify 校验口令（Cloud Functions，不占 Agent 实例）
└── scripts/
    ├── sync-skills.mjs      重新生成 / 校验 _skills.generated.ts
    ├── local-dev.mjs        未登录时用的本地模拟器
    └── web.test.mjs         单元测试
```

为什么 Skill 原文要“生成进代码”：部署根是 `web/`，上传时不带上一级的 `skills/`；agents 又会被 CLI 用 esbuild 打包，运行时没法按相对路径读文件。所以 `npm run sync-skills` 把原文编译成字符串常量，`npm run check` 用 hash 校验它和 `skills/` 一致。**改了 skills/ 之后记得跑一次 `npm run sync-skills` 再部署。**

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `ACCESS_CODE` | 是 | 访问口令。没配时所有生成接口一律拒绝（503），避免忘配变量时被刷额度。 |
| `AI_GATEWAY_API_KEY` | 自动 | Makers AI Gateway 凭据。只要 `.env.example` 里声明了，部署时 CLI 自动注入，不用手填。 |
| `AI_GATEWAY_BASE_URL` | 自动 | 同上，默认 `https://ai-gateway.edgeone.link/v1`。 |
| `AI_GATEWAY_MODEL` | 否 | 换模型。不填用 `@makers/deepseek-v4-flash`（Makers Skills 包里的默认值）。官方 Models 文档示例里写的是 `@makers/deepseek-flash`，如果部署后报模型不存在，就在控制台把这个变量设成控制台 Models 页面里列出的 ID。 |
| `DEEPSEEK_API_KEY` | 否 | 只在拿不到 AI Gateway 凭据时使用（例如本地没登录），直连 DeepSeek 官方接口。 |
| `DEEPSEEK_MODEL` | 否 | 默认 `deepseek-chat`。 |

想在线上用自己的厂商 Key（DeepSeek、Anthropic 等）：在 Makers 控制台的 Models →「使用厂商 Key」里绑定，调用仍然走 AI Gateway，代码不用改，必要时用 `AI_GATEWAY_MODEL` 换模型 ID。

密钥只放环境变量。`.env`、`.env.*`（`.env.example` 除外）和 `.edgeone/` 已在 `.gitignore` 里。

## 本地运行

需要 Node 22.18 或更高（本地模拟器和测试直接加载 `.ts`）。没有任何 npm 依赖。

```bash
cd web
cp .env.example .env      # 至少填 ACCESS_CODE，以及 DEEPSEEK_API_KEY（本地没登录时）
npm run check             # skills 同步校验 + 单元测试
```

**方式一：已登录 Makers（推荐，真实运行时）**

```bash
npm install -g @edgeone/makers@1.0.2
makers login
npm run dev               # = makers dev，打开 http://127.0.0.1:8088/
```

`makers dev` 会拉取 AI Gateway 凭据，可以不配 `DEEPSEEK_API_KEY`。注意 CLI 1.0.2 的 `dev` 必须登录；`package.json` 里的 `dev` 脚本带了 `--skip-env-sync --skip-ai-gateway-sync`，想用 Gateway 就直接运行 `PAGES_SOURCE=skills makers dev`。

**方式二：不登录，用本地模拟器**

```bash
node scripts/local-dev.mjs          # http://127.0.0.1:8088/
```

模拟器按 Makers 约定调用同一份 `agents/*.ts` 和 `cloud-functions/**/*.js`（请求体已解析、headers 是普通对象、客户端断开会触发 signal），但它不是 Makers 运行时，不提供 store/tools/sandbox。

`makers build` 不需要登录，可以用来确认打包结果：会识别出 2 个 agent 路由（`/angles`、`/draft`）、1 个 cloud function（`/api/verify`）和 `public/` 静态资源。

## 部署到 EdgeOne Makers

1. 在 Claude Code 里安装 Makers Skills（只装在本机或项目里，不要提交）：

   ```bash
   npx skills add TencentEdgeOne/edgeone-makers-tools
   ```

2. 在 Claude Code 里说一句：

   > 把 web/ 目录部署到 EdgeOne Makers

   Skill 会安装 CLI、引导登录，然后在 `web/` 里执行 `makers deploy --platform skill-claude`。`AI_GATEWAY_*` 会自动注入。

3. 部署完成后，在 Makers 控制台 → 项目 → 环境变量里添加 `ACCESS_CODE`（也可以 `makers env set ACCESS_CODE "<口令>"`），然后**重新部署一次**，变量才会生效。

4. 打开站点，输入口令即可使用。

## 接口约定

- 所有 Agent 请求都带 `makers-conversation-id` 请求头（Makers 约定，用于粘性路由和取消），以及 `x-access-code`。
- SSE 事件：`meta`（模型名）、`ai_response`（文本增量）、`usage`、`ping`（5 秒心跳）、`error_message`，以 `data: [DONE]` 结束。前端只有收到 `[DONE]` 才算完成，否则提示“连接中断”。
- 点“停止”会中断 fetch，服务端通过 `context.request.signal` 感知并停止向模型读流。

## 已知限制

- 访问口令是单一共享口令，没有限流。被猜中或泄露后请在控制台换掉并重新部署。
- 模型仍可能写出素材里没有的细节，所以每栏都有“待核对”，发布前要人工核对。
- `agents.framework` 设为 `deepagents`：Makers 要求在五个框架里选一个（主要影响控制台图标和 `context.tools` 的形态）。本项目只做纯文本生成，Skills 包建议这类场景走 DeepAgents 路线，但代码里没有引入 deepagents 依赖，而是直接调用 OpenAI 兼容的 Gateway，零依赖、冷启动快。
