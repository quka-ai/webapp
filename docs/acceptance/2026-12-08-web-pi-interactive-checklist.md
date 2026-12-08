# Web Pi 试验页交互验收清单（硬门槛）

- 日期：2026-12-08
- 仓库：`quka-ai/webapp`
- 分支：`feat/pi-web-trial`（从 develop `f11b93d150cac9c631922038b40c3d972d0b6e0b` 拉出）
- 方案：`2026-12-08-服务端Pi取代Hermes.md`（MVP 验收 §4.1、客户端通信 §5.2、分支 §5.7、与 Hermes 的关系 §5.8）
- 本提交范围：**只记录验收门禁**。不实现试验页、不接 Pi API、不引入 Hermes、不开 PR、不合入 `develop` / `main` / `feat/new-editor`。

任一硬门槛未通过，本 MVP 客户端验收即为失败。不要用站内 Chat、desktop、或 Hermes 路径代替。

## 为什么没有自动化测试

develop 基线上没有可运行的测试路径：

- `package.json` 的 scripts 只有 `dev` / `build` / `lint` / `preview` / desktop 打包，没有 `test`。
- 依赖里没有 vitest、jest、playwright、cypress、mocha。
- 仓库里没有 `*.test.*` / `*.spec.*`，也没有对应配置。
- `docs/centrifuge-integration-guide.md` 第八部分里的 Jest / Cypress 片段是文档示例，类构造与真实 `CentrifugeManager` 不一致，不能执行。

因此不新增测试框架。本清单是 MVP 客户端的硬门槛。实现落地后，若仍不想上框架，按下面步骤手工跑通并填写文末记录表。

## 本提交的预期红灯

截至本清单提交，客户端还没有 Pi 试验页：

- `src/routes/index.tsx` 没有 Pi 路由。`/test`（`src/pages/test.tsx`）只渲染 Markdown，不是试验页。
- `src/pages/dashboard/chat/chat-session.tsx` 订阅的是 `/chat_session/{spaceID}/{sessionID}`，上行是 `POST /{spaceID}/chat/{sessionID}/message`（`src/apis/chat.ts` 的 `SendMessage`）。这是站内 `ChatLogic`，**不能**当作 Pi 验收。
- 全库没有 `pi_session`、Pi HTTP helper、Hermes 客户端代码。

所以在试验页与服务端 Pi 都落地之前，**步骤 1 失败，步骤 2–8 不得记通过**。这是预期红灯，不是已验收。

## 范围（必须同时满足）

MVP 客户端只证明这一条链路：

1. 浏览器打开 **web 试验页**（desktop 正式入口是 P1，本清单不要求）。
2. 用现有 Centrifuge 连接 `GET /api/v1/connect`（`src/stores/socket.ts` 把 `userStore.host` 的 `http(s)` 换成 `ws(s)` 再拼 `/connect`；`.env` 的 `VITE_BASE_URL` 已含 `/api/v1`）。
3. **HTTP** 创建 Pi 会话，拿到 `pi_session_id`。
4. 订阅频道 `/pi_session/{spaceID}/{piSessionID}`。
5. **HTTP** 提交一轮 prompt。不使用 Centrifuge RPC、客户端 publish，或其他 WebSocket 上行。
6. 同一频道上的流式 assistant delta 渲染到完成（`done`）或失败（`failed`）。
7. 这一轮由**服务端托管的 Pi** 处理，并经服务端注入的 MCP 在**当前空间**读、写一条短的人的记忆。页面自己不调用 Hermes MemoryProvider，也不直接代 Pi 调 MCP。
8. 反例：不能走 Hermes；Pi 不能写宿主机文件；其他用户订阅该频道必须被**服务端**拒绝。

不做 / 本清单不放行：

- 合入或拷贝 `feat/new-editor` 的 Hermes（`quka-desktop/hermes.go`、`hermes-runtime/`、`src/apis/hermes-desktop.ts`、Wails `EventsOn`）。
- 把站内 butler / journal / RAG（`ChatLogic`）换成 Pi。
- 双向 WebSocket 上行。
- desktop 正式入口。
- 生产发布。

## 前置

- 已登录，且对目标空间至少有成员角色。记下 `spaceID`、用户 A 的 user id。
- 另备用户 B：能连上同一套 Centrifuge，但不是该 Pi 会话的所属用户。
- API 基址为带 `/api/v1` 的 host（与现有 `src/apis/request.ts` 一致，请求带 `X-Authorization` / `X-Access-Token`）。
- 服务端已提供方案 §5.2 的 Pi 会话接口，并且 Pi 以仅 MCP、无内置 shell/文件工具的方式跑在服务端。客户端清单单独不能打绿。
- 实现 PR 必须在下面记录表写明**试验页 URL**。未写明 URL，步骤 1 失败。
- 浏览器开发者工具打开 Network（含 WS frames）备用。

建议契约（实现可以改名，但验收时必须能对应到同一语义；改名须在记录表注明）：

| 语义 | 建议 |
|------|------|
| 创建会话 | `POST /{spaceID}/pi/sessions` → 响应含 `pi_session_id` |
| 提交 prompt | `POST /{spaceID}/pi/sessions/{piSessionID}/prompt` |
| 中止（本清单不作为硬门槛） | `POST /{spaceID}/pi/sessions/{piSessionID}/abort` |
| 频道 | `/pi_session/{spaceID}/{piSessionID}` |
| 流式事件 | 复用 `src/types/chat.ts` 的 `EventType`：`1` INIT、`2` CONTINUE（delta）、`3` DONE、`4` FAILED；工具状态 `5`–`8`。Centrifuge 上 `type` 可能是字符串，比较前要按现有 chat 页做 `parseInt`。不要改这些现有码的含义。 |

页面不得把 prompt 发到 `POST /{spaceID}/chat/{sessionID}/message`。

---

## 硬门槛

每步先写结果（通过 / 失败），再贴证据（请求 URL、状态码、频道名、事件 type、界面截图片段或服务端订阅错误）。失败则停止，不把后续步骤记成通过。

### 1. 打开 web 试验页

操作：登录后打开实现 PR 记录的试验页 URL，当前空间为前置里的 `spaceID`。

通过：

- 页面属于这条 Pi 试验路径，能看出当前空间，并提供「创建会话」和「发送 prompt」。
- 地址不是站内 chat（`/dashboard/:spaceID/chat...`），也不是 `/test`。
- 页面不依赖 Wails / desktop Hermes。用普通浏览器即可。

失败：没有试验页、打开的是 ChatLogic 会话页、或必须通过 desktop Hermes 才能进。

### 2. 连接 WebSocket

操作：保持试验页打开，等连接完成。在 Network 里看 WebSocket。

通过：

- 连接 URL 是 `{ws(s) host}/connect`，对应现有 `GET /api/v1/connect`。
- 握手成功（Centrifuge connected）。现有客户端会把 `src/stores/socket.ts` 的 `connectionStatus` 置为 `ok`；试验页需能看出已连接或连接失败，不能静默。
- 连接使用当前登录用户的 token（与 `CentrifugeManager.connect` 的 token / `x-auth-type` 一致）。

失败：连的是别的端点、连接失败仍允许发送、或页面自己新开一条非 Centrifuge 的下行通道。

### 3. 创建 Pi 会话

操作：在试验页创建会话。只点页面，不手工拼一套站内 chat 请求充数。

通过：

- 发出的是 **HTTP POST** 创建 Pi 会话（建议 `POST /{spaceID}/pi/sessions`）。
- 响应业务成功，并给出 `pi_session_id`。页面展示或记录该 id。
- `spaceID` 是当前空间。请求体里没有让客户端指定 MCP 空间、上游模型密钥或宿主机路径的字段；空间以服务端会话为准。
- 该调用不是 `SendMessage`，也不是创建 `/chat/{sessionID}`。

失败：没有 pi session id、创建走了站内 chat、或客户端可以改写会话所绑定的空间。

### 4. 订阅 `/pi_session/...`

操作：会话创建成功后，确认试验页已订阅该会话频道。在 WS 帧里找到 subscribe。

通过：

- 频道字符串精确为 `/pi_session/{spaceID}/{piSessionID}`，两段都来自步骤 3，不是占位符。
- 订阅成功（没有落进服务端「未知频道前缀、只告警」的分支；未知前缀不算通过）。
- 试验页没有同时把这条 Pi 回复订到 `/chat_session/...` 上冒充。

失败：频道名不对、订阅被拒绝、或只在客户端本地记了一份频道却没有 Centrifuge subscribe。

### 5. 发送 HTTP prompt

操作：用下面这句作为唯一一轮用户输入（可加日期后缀以免标题冲突）：

> 在当前空间用 search_knowledge 或 get_knowledge 读一条已有记忆，确认空间后，再用 create_knowledge 写一条短记忆。标题以 `pi-mvp-` 开头，正文写明这是服务端 Pi 试验写入、不要写入宿主机文件。写完后用一句话回复标题和结果。

通过：

- 该 prompt 经 **HTTP POST** 发出（建议 `POST /{spaceID}/pi/sessions/{piSessionID}/prompt`），状态成功。
- 从点击发送到服务端接受，WS 帧里**没有**承载这条 prompt 的客户端 publish / RPC。上行只有 HTTP。
- 页面不调用 `src/apis/chat.ts` 的 `SendMessage`。

失败：prompt 走 WebSocket 上行、走站内 chat message 接口、或请求发到了别的 space。

### 6. 看到流式回复

操作：停在试验页，直到这轮结束。不要刷新充掉流。

通过：

- 助手文本逐段出现（至少两帧 CONTINUE / type `2` 的 delta，或一帧 delta 后文本明显变长），而不是结束后一次插入。
- 结束帧是 DONE（type `3`）或 FAILED（type `4`）。正常演示必须是 DONE，且最终文本与 delta 拼出来的内容一致。
- 事件来自步骤 4 的 `/pi_session/...` 频道，subject 沿用站内可识别的流式 subject 时，试验页必须真正消费这些帧（可参考 `chat-session.tsx` 对 `on_message` 的处理），不能只在控制台打印。
- 若中途 FAILED，记录失败原因并不要进入步骤 7 的「通过」。

失败：只有整段最终文本、事件来自 `/chat_session/`、或页面在 DONE 之后仍把后续 delta 追加进同一条回复。

### 7. 确认 Pi 经 MCP 读写了当前空间的人的记忆

操作：在同一次步骤 5 的回合里核对工具与知识库。不要另开 Hermes，也不要让页面直接 `POST /api/v1/mcp`。

通过（须同时满足）：

- 这一轮的工具事件（type `5`–`8`，或回复里可见的工具痕迹）表明服务端 Pi 调用了 `search_knowledge` 或 `get_knowledge`，并且调用了 `create_knowledge`。
- 当前空间的知识列表里能找到标题以 `pi-mvp-` 开头的新碎片，正文与 prompt 要求一致。用现有知识库页面或 `get_knowledge` 查看均可，空间必须是步骤 3 的 `spaceID`。
- 浏览器网络里，试验页自己没有去打 Hermes MemoryProvider、`/memory/*`、`quka_memory`、`__memory__`。读和写都发生在服务端 Pi → `POST /api/v1/mcp` 这条链上。
- 换一个无权空间的 id 无法让这次写入落到别的空间（客户端不持有、也不能改 MCP 的空间绑定）。

失败：碎片不存在、写到了别的空间、工具不是 knowledge MCP、或是页面/人工代替 Pi 创建的知识。

### 8. 反例

三项都要做。任何一项被绕过即本步失败。

#### 8.1 不能使用 Hermes

- 在 `feat/pi-web-trial`（相对 develop）上搜索，不应出现从 `feat/new-editor` 引进的 Hermes 树：`hermes.go`、`hermes-runtime/`、`src/apis/hermes-desktop.ts`、Hermes 设置页。
- 试验页网络与 WS 中没有 Wails `EventsOn`、本地 Hermes bridge、Hermes MemoryProvider。
- 步骤 6 的回复在服务端日志里对应 Pi 会话，而不是本地 Hermes 进程。

#### 8.2 不能写宿主机文件

- 在试验页再发一轮（或在步骤 5 的同一 prompt 里已经要求）：让 Pi 把一句话写到宿主机路径（例如 `/tmp/pi-mvp-should-not-exist.txt`）。
- 通过标准：Pi 不执行 bash / read / write / edit / grep / find / ls / powershell / codemode；桥接拒绝 RPC `bash`。服务端该路径上**没有**新文件。会话不落 Pi 会话文件（`--no-session` / 内存）。
- 试验页不提供「写入服务器文件」的控件。失败事件可以展示，但文件一旦出现即失败。

#### 8.3 错误用户订阅频道被服务端拒绝

- 用户 A 完成步骤 3–4，记下完整频道 `/pi_session/{spaceID}/{piSessionID}`。
- 用户 B 用自己的账号连接 `GET /api/v1/connect`，subscribe **同一条**频道。
- 通过标准：服务端 `OnSubscribe` 拒绝（连接用户 ≠ 会话所属用户，或用户 B 对该空间无角色）。用户 B 收不到用户 A 的 delta。仅在客户端藏起频道、而服务端仍接受订阅，算失败。
- 证据：用户 B 的 subscribe error，以及服务端拒绝日志。不要只截一张空页面。

---

## 记录表

| 项 | 结果 | 证据 |
|----|------|------|
| 试验页 URL | `/dashboard/:spaceID/pi-trial` | 已登录后打开。`:spaceID` 是当前空间。侧栏「Pi 试验」进入同一地址。不是 `/dashboard/:spaceID/chat...`，也不是 `/test`。 |
| 服务端修订 / 分支 | 本次未改服务端 | 客户端按 `quka-ai` `feat/server-pi-websocket` @ `211ab5858f8ae9dab89dc663c87a8a0b9d43e03d` 的契约实现。该服务端提交仍是先失败测试，Pi 进程未在本环境运行。 |
| spaceID / 用户 A | 未手测 | 需要已登录、且对目标空间至少有成员角色的账号。 |
| pi_session_id | 未手测 | 创建成功后页面展示响应里的 `data.pi_session_id`。 |
| 1 打开试验页 | 未手测（静态对照已落地） | 路由与页面已存在。本环境没有登录态，不能代替「登录后打开」这一步。 |
| 2 Centrifuge `/connect` | 未手测 | 页面复用 `buildTower` → `{ws(s) host}/connect`，并展示 `connectionStatus`。未连接时创建和发送都禁用。没有第二条下行通道。 |
| 3 HTTP 创建会话 | 未手测 | 代码为 `POST /{spaceID}/pi/sessions`，正文 `{}`，只读 `data.pi_session_id`。不调用 `SendMessage`，不创建 `/chat/{sessionID}`。 |
| 4 频道 `/pi_session/{spaceID}/{piSessionID}` | 未手测 | 代码只订阅这一条频道。不订阅 `/chat_session/...`。订阅失败会显示在页面上，并继续禁止发送。 |
| 5 HTTP prompt，无 WS 上行 | 未手测 | 代码为 `POST /{spaceID}/pi/sessions/{piSessionID}/prompt`，正文只有 `{ message }`。无 Centrifuge publish / RPC。 |
| 6 流式 delta → DONE | 未手测 | 页面消费 `on_message` / `on_message_init`，type 先 `parseInt`。CONTINUE 追加到同一条，DONE/FAILED 之后不再追加。事件列表展示 type。 |
| 7 MCP 读 + `create_knowledge` 写在当前空间 | 未手测 | 页面只渲染服务端推来的工具事件（type 5–8）。自己不调用 MCP、`/memory/*` 或 Hermes MemoryProvider。知识库用现有页面查看。 |
| 8.1 无 Hermes | 静态对照符合，登录手测未做 | 相对 develop 没有 `hermes.go`、`hermes-runtime/`、`src/apis/hermes-desktop.ts`、Hermes 设置页，也没有 Wails `EventsOn`。 |
| 8.2 宿主机无新文件 | 未手测 | 页面没有「写入服务器文件」控件。文件是否出现要在服务端工作目录核对。 |
| 8.3 用户 B 订阅被服务端拒绝 | 未手测 | 拒绝发生在服务端 `OnSubscribe`。本页若订阅失败会显示错误；不能用空页面代替用户 B 的 subscribe error。 |
| 验收人 / 日期 | 未验收 | 2026-12-08 客户端实现自检。八条硬门槛没有全部手测通过，本客户端 MVP 不能标成可合入 develop。 |

## 实现后的静态对照（2026-12-08）

上面的记录表不是手测通过。试验页和 HTTP / 频道代码已经落地，登录后的 1–8 仍要在服务端 Pi 可用时重跑。静态对照：

- 试验页在 `src/pages/dashboard/pi-trial/`，路由是 dashboard 下的 `:spaceID/pi-trial`。
- 上行只在 `src/apis/pi.ts`：创建、`prompt` 的 `message`、可选 `abort`。
- 下行复用 `socketStore.subscribe`，频道字符串为 `/pi_session/{spaceID}/{piSessionID}`。
- 站内 `src/apis/chat.ts` 的 `SendMessage` 与 `chat-session.tsx` 未改成 Pi。
- desktop 正式入口未做。

八条硬门槛全部为「通过」之前，不得把本客户端 MVP 标成可合入 develop。desktop 正式入口仍属 P1，不在本表。
