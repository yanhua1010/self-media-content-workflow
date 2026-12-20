# Wren · 自媒体工作台

Wren 把选题、写作和发布后的数据放在一个工作区。无需注册或登录，稿件和账号数据保存在当前浏览器。公开环境下，用户需要在设置里填写自己的模型 API Key 才能生成文案。

## 从热点到看板

1. 在「热点」筛选来源或只看命中关键词的条目。默认关注 AI 工具、出海、独立开发、vibe coding。在「设置」中每行填一个关键词。
2. 点击「收藏到创意池」保存选题，或点「一键开写」自动收藏并带入标题、摘要、链接和已有备注。
3. 选择目标平台，生成三个方向。选定方向后，各平台并行流式写稿，可单独停止或重写。
4. 稿件自动保存到「内容库」。实际在外部平台发布后，回来点击「标记已发布」，填入地址、时间和指标。Wren 不代发内容。
5. 在「看板」核对发布数、粉丝趋势、曝光和互动。可手工录入、导入 CSV、同步 X，或在空看板和设置里载入示例数据。清除示例只移除带示例标记的记录。

支持 X、小红书、公众号、视频号、抖音、YouTube、Instagram、微博、知乎、LinkedIn、Threads。微博支持写稿和指标录入，未接入微博热搜。

## 本地运行

需要 Node.js 22.18 或更高版本。本地模拟器直接加载 TypeScript，不需要登录 Makers。

```bash
cd web
npm ci
npm run check
nohup node scripts/local-dev.mjs --port 8088 > /tmp/wren-dev.log 2>&1 < /dev/null &
```

访问 [本地工作台](http://127.0.0.1:8088/)。前端文件刷新即可生效，修改 Agent 或 Cloud Function 后需重启模拟器。模拟器从已忽略的 `.env` 和 `.env.local` 读取环境变量。已有配置时不要覆盖。仓库校验在根目录运行 `python3 scripts/validate.py`。

## 模型与 X

「设置 → 模型」提供 DeepSeek、OpenAI、通义千问、Kimi、智谱和自定义选项。Base URL 应是可信的 HTTPS 服务根地址，程序会追加 `/chat/completions`。DeepSeek 预设为 `https://api.deepseek.com`，可填 `deepseek-chat` 或 `deepseek-reasoner`。模型名可按服务商账户的实际权限修改。测试连接会发起一次最小生成请求，可能消耗额度。保存后顶栏显示当前生效模型及来源。

用户配置优先。公开环境保持 `ALLOW_SERVER_MODEL` 关闭，即使存在服务端凭据也无法调用。仅在可信、非公开的演示环境中，可显式设为 `true`，允许没有本机配置的请求依次使用以下服务。

| 环境变量 | 用途 |
| --- | --- |
| `AI_GATEWAY_API_KEY`、`AI_GATEWAY_BASE_URL`、`AI_GATEWAY_MODEL` | Makers AI Gateway。凭据与地址需同时存在，模型默认 `@makers/deepseek-v4-flash` |
| `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL` | 缺少 Gateway 配置时使用。默认地址和模型为 DeepSeek 官方地址及 `deepseek-chat` |

配置选择发生在调用前。上游报错不会自动切换账号或供应商。切换服务商或编辑地址时会清空输入中的 Key，避免误发。不要在地址中包含密钥。

X 使用个人 Bearer Token。到「设置 → 关注与热点」保存令牌和用户名，然后在设置或看板点击「同步 X」。热点按关键词搜索近期帖子。没有令牌时 X 搜索显示未配置，其他来源照常工作。可参考 X 官方的[近期搜索](https://docs.x.com/x-api/posts/search-recent-posts)、[用户名查询](https://docs.x.com/x-api/users/get-user-by-username)和[用户帖子](https://docs.x.com/x-api/posts/get-posts-by-user-id)。旧 AIsa 接口已停服，项目不再使用。

## 数据位置与备份

- 浏览器 IndexedDB 保存账号、粉丝快照、稿件、创意、关注关键词、来源开关、Reddit 子版块和 X 用户名。localStorage 保存本机资料、外观、模型设置、X 令牌及写作过程记录。不同域名、端口、浏览器或浏览器资料之间不自动同步。
- 左下角菜单可编辑昵称和本地头像、导出 JSON、导入或清空。备份含 IndexedDB 数据、资料与主题，不含模型设置、X 令牌和写作过程记录。导入确认后替换对应数据。清空会同时删除本浏览器的 Wren 密钥和历史记录。换设备或清理站点数据前请备份。
- 本机凭据以明文保存在浏览器存储中，输入框掩码只防旁观。生成或测试时浏览器通过请求头交给后端转发，应用不记录密钥。请求会将必要素材交给所选模型，将用户名或查询词交给 X，将自定义子版块交给 Reddit。请勿在共享设备上留存密钥。
- 服务端只持久化公开热点。手动刷新间隔 60 秒，定时入口间隔 30 分钟。单个来源超时不影响其他来源。个人 X 和自定义 Reddit 响应不会进共享缓存。

## Makers 与代码结构

部署根目录为 `web/`。静态站点在 `public/`，无前端构建步骤。`public/local/` 负责 IndexedDB 和本机业务逻辑。`agents/angles.ts`、`draft.ts`、`model-test.ts` 统一使用 `_model.ts`。

`cloud-functions/api/` 仅提供模型状态、公共热点读取和刷新、个性化搜索、X 同步代理及定时入口。`edgeone.json` 设定每天北京时间 07:00 POST `/api/cron/trends`。Cloud Functions 通过 `@edgeone/pages-blob` 保存公共 JSON。根据 [Makers 存储说明](https://pages.edgeone.ai/document/storage-overview)，KV 仅支持 Edge Functions，Blob 支持 Cloud Functions。无需绑定 PostgreSQL。本地缓存为 `.data/public-trends.json`。

`public/platforms.js` 是平台清单。写作规则来自 [仓库 Skills](../skills/) 和 [补充平台规范](platform-specs/)。修改规则后运行 `npm run sync-skills` 更新 `agents/_skills.generated.ts`，再运行 `npm run check` 检查同步状态和测试。不要直接编辑生成文件。

## 界面预览

| 页面 | 桌面 | 手机 |
| --- | --- | --- |
| 看板 | [桌面](_screenshots/desktop-01-dashboard.png) | [手机](_screenshots/mobile-01-dashboard.png) |
| 热点 | [桌面](_screenshots/desktop-02-trends.png) | [手机](_screenshots/mobile-02-trends.png) |
| 创意池 | [桌面](_screenshots/desktop-03-ideas.png) | [手机](_screenshots/mobile-03-ideas.png) |
| 文案生成中 | [桌面](_screenshots/desktop-04-generating.png) | [手机](_screenshots/mobile-04-generating.png) |
| 文案结果 | [桌面](_screenshots/desktop-05-results.png) | [手机](_screenshots/mobile-05-results.png) |
| 内容库 | [桌面](_screenshots/desktop-06-library.png) | [手机](_screenshots/mobile-06-library.png) |
| 模型设置 | [桌面](_screenshots/desktop-07-settings-model.png) | [手机](_screenshots/mobile-07-settings-model.png) |
