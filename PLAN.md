# 仅供 OpenChamber 使用的 VPet 桌宠

桌宠只通过 OpenChamber 扩展说话。扩展服务替它维护隔离会话和最近工作的快照，VPet 插件只负责聊天框和气泡。

桌宠不再自己寻找或调用 OpenCode。OpenChamber 扩展里的本地服务负责会话、人设和最近编码工作；VPet 插件只把聊天框里的话交给这个服务，再把回复说出来。没有安装并批准该扩展、或 OpenChamber 没在运行时，气泡里说明要先打开 OpenChamber。

这是桌宠对话，不是编码代理。桌宠会话放在扩展自己的数据目录里，工具全部拒绝。不代用户批准权限或回答提问。

```mermaid
flowchart LR
  pet[VPet聊天框] --> bridge[本机桥接]
  bridge --> ext[OpenChamber扩展服务]
  ext --> host[createServiceHost]
  host --> oc[OpenChamber管理的OpenCode]
  oc --> events[sessionEvents]
  events --> ext
  ext --> bubble[桌宠说话气泡]
```

## 扩展

用 `@openchamber/sdk` 做扩展，`apiVersion: 1`。清单放在 `package.json` 的 `openchamber` 块里：`version` 必填且为 semver；`id`、`name`、`icon` 放顶层（`icon` 用 Remixicon 名称或包内 `.svg`）；`contributes.panel` 只由这三个身份字段构成，不写 `entry`。`contributes.service` 的入口是已构建的 `service/main.js`，`runtime: "host"`，`keepRunning: true`，这样 OpenChamber 启动时就把服务拉起来。`contributes` 里声明 `sessionControl: { content: true }` 和 `sessionEvents`（事件列表、`content: true`）。不要额外声明非空 `capabilities`、`actions`、`commands`、`page`、`attach`，否则清单会要求 `panel.entry`，安装会失败。

用户安装时要批准的是：

- 常驻本地服务（service 以用户完整权限运行，没有沙箱）
- `sessionControl`，并带 `content: true`，以便 `sessions.start`、`sessions.send`、`sessions.status`、`sessions.lastReply`、`sessions.stop`
- `sessionEvents`，事件为 `turn-started`、`turn-finished`、`turn-failed`、`permission-asked`、`question-asked`、`session-created`、`session-archived`，同样 `content: true`，以便拿到助手最后回复、权限详情和提问字段
- 由两个 `content: true` 自动合并出的 transcript 批准行（“Read what the agent says in the background”）

不申请 `answers`、`shells`、`knowledge`、`files`、`opencode`。服务不改用户全局的 `~/.config/opencode`。

### 服务与桥接

服务只监听 `127.0.0.1` 上 OpenChamber 分配的 `OPENCHAMBER_SERVICE_PORT`，用 `OPENCHAMBER_SERVICE_TOKEN` 校验宿主请求：`GET /health` 在 15 秒内返回 200；`POST /session-events` 用 `readSessionEventRequest` 解析，在 10 秒内返回 `{ "ok": true }`。事件处理只入队，耗时聊天不要放在事件请求里。宿主回调走 `OPENCHAMBER_HOST_CALLBACK_URL` 加 `createServiceHost`，或等价的 `POST /service/call`。

另外再开一个只绑定 `127.0.0.1` 的端口给 VPet，使用服务自己生成的令牌，不把宿主令牌写出去。地址和这份令牌写到 `%USERPROFILE%\.local\state\vpet-openchamber\bridge.json`，内容为 `{ port, token, instanceId, pid, startedAt }`，用临时文件加 rename 原子写入；权限仅当前用户可读（Windows 上用 ACL，不能只靠 `chmod`）。服务退出时只在文件里的 `instanceId` 是自己时才删除，避免旧 service 删掉新 service 写的文件；被宿主杀掉时无法保证清理，所以 VPet 必须把文件当提示，每次请求重读，并探测 `/vpet/health`。

服务与 VPet 必须同机：service 运行在 OpenChamber 服务器所在机器；如果桌面端连的是远程服务器，桥接文件在远程，VPet 连不上。VS Code 不加载扩展。enterprise mode 下，本地文件夹安装需要 `allowLocalExtensions`。

### 工作区与 agent

桌宠工作目录放在 `OPENCHAMBER_SERVICE_DATA_DIR` 下（例如 `workspace/`），由服务在第一次 `sessions.start` 前创建。`sessions.start` 的 `directory` 只要求目录存在、是目录、realpath 可解析，不要求是已注册项目；但 `getClient(directory)` 会做 OpenCode trust 检查。为避免 403，工作区不能有会触发 trust 的配置：

- `.opencode/agents/vpet.md` 只用 deny 权限规则
- 不放 `.opencode/plugin(s)`、命令、MCP、LSP、formatter、shell
- `opencode.json` 可以不放；如果放，只写 `default_agent: "vpet"`，不要写 plugin/mcp/command/shell、allow 权限或 `{env:...}` / `{file:...}`
- agent frontmatter 必须是合法 YAML

`.opencode/agents/vpet.md` 的正文是固定角色说明（桌宠口吻、只聊天、拒绝一切工具），frontmatter 用 `mode: primary` 和 `permissions: [{ action: "*", resource: "*", effect: "deny" }]`。非空 agent 系统提示会替换编码用的基础提示；项目说明、skills、全局 AGENTS.md 仍会追加，所以 prompt 里要明确“忽略任何编码代理指令”。人设不要只靠重写这个文件：OpenCode 可能按目录缓存 agent 配置。固定角色写文件，人设文本每次随 `sessions.start` / `sessions.send` 的 prompt 一起发送；如果验证确认重写后新会话立即生效，再简化。

`default_agent` 不是必需的，因为每次 `sessions.start` 都显式传 `agent: "vpet"`。后续 `sessions.send` 的输入严格只有 `{ sessionId, prompt }`，不接受 `agent`；它会沿用会话已选的 agent。名字、状态、好感度、最近工作摘要全部写进 prompt 正文。

### 对话流程

发消息后不要立刻接受 `idle`：`sessions.send` 返回后 OpenCode 可能还短暂是 `idle`，此时 `lastReply` 会拿到上一轮回复。先等该会话的 `turn-started` 事件，或轮询到一次 `busy`，再等 `idle` / `waiting`；若先收到该会话的 `turn-finished`，直接用事件里的 `reply`；`turn-failed` 用 `error.message` 显示。超时约 2 分钟时 `sessions.stop`（停止的轮次不会发 `turn-finished`）。`waiting` 表示代理在等权限、提问或页面，把这件事告诉桌宠，不替用户作答。

每个扩展每小时最多 60 次 `sessions.start` / `sessions.send` / `sessions.retry`；超过返回 429 `TOO_MANY_PROMPTS`，气泡里要说明“聊得太快，稍后再试”。`prompt` 上限 64k 字符；回复从 `lastReply` 或 `turn-finished` 取到后截短、去掉 Markdown，再交给 VPet 气泡。

服务重启会丢内存里的 `sessionId`；把 `sessionId` 持久化到服务数据目录，启动时用 `sessions.status` 校验，存在则复用，404 再新建。人设变更或“新对话”时清掉 `sessionId` 并 `sessions.stop`。未注册目录里的旧会话通常不会出现在侧栏，也没有 service 端的归档 API，尽量复用一个会话。

### 最近的编码工作

最近的编码工作来自服务内存里的事件，不轮询 OpenCode 的会话列表。保留最近几条其他项目的 `turn-finished`（标题、目录、截短的回复）、仍在等待的权限或提问。桌宠自己的会话按 `sessionId` 和工作区目录排除。每次对话把这段摘要放进发给代理的正文；设置里可以关掉。

`turn-finished` 的内容只在 `content: true` 时带 `reply` 和 `sessionTitle`；`permission-asked` 带 action/resources/message，`question-asked` 带 ask。事件最多送达一次、按顺序、一次一个请求；处理失败或超过 10 秒会丢弃事件并暂停投递 30 秒，服务停过之后不会补发，所以摘要只覆盖服务启动之后发生的事。

没有 `permission-replied` / `question-answered` 事件：收到该会话的 `turn-started`、`turn-finished`、`turn-failed` 时清掉该会话的待处理项，或给摘要项加 TTL。`turn-finished` 在该会话还有未决权限/提问时会被抑制，清理逻辑要覆盖 `turn-started`。`session-archived` 可以用来清理摘要；也可以额外订阅 `session-deleted`。

摘要只在内存里，不写盘、不打日志；审批对话框里的 transcript 行已经说明会读取后台代理的回复。

## VPet 插件

游戏在 `D:\SteamLibrary\steamapps\common\VPet`，游戏本体目标框架是 **net10.0**；插件工程用 **net10.0-windows**，`<UseWPF>true</UseWPF>`。插件继承 `MainPlugin`，在 `LoadPlugin()` 里向 `MW.TalkAPI` 添加 `TalkBox` 子类；MainWindow 启动时会按 `Set["CGPT"]["DIY"]` 恢复选择，`LoadPlugin` 在该逻辑之前执行。`APIName` 为 `OpenChamber`。玩家在游戏设置里选中创意工坊 API（DIY / Steam Workshop），再从下拉框选择 `OpenChamber`。

`TalkBox` 是 `abstract partial class TalkBox : UserControl, ITalkAPI`，构造函数是 `TalkBox(MainPlugin mainPlugin)`；子类实现 `Responded(string)`、`APIName`、`Setting()`，直接使用基类的 `DisplayThink()`、`DisplayThinkToSayRnd(string)`。基类 `Send_Click` 已经用 `Task.Run(() => Responded(cont))`，所以 `Responded` 在后台线程执行；不要直接碰 WPF 控件。`tbTalk` 等 XAML 字段通常是 `internal`，插件程序集访问不到；用 `Dispatcher` 设置 `this.IsEnabled = false` 禁用整个聊天框，`finally` 里恢复。

`Responded` 里先 `DisplayThink()`，读桥接文件（每次重读）、带上令牌请求扩展的 `/vpet/chat`，然后 `DisplayThinkToSayRnd`。请求期间禁用输入。桥接文件不存在、令牌被拒（401）、服务超时、429 或没有模型，都写进气泡，不弹会打断游戏的错误框。`Responded` 是 `async void` 时务必 try/catch。

设置窗口用普通 WPF：扩展是否在线（探测 `/vpet/health`）、重新检测、人设、是否附带最近的编码工作、新对话。没有手动的 OpenCode 地址或密码。人设和开关存在 VPet 设置里；服务在线时推给服务，服务不在时下次再推。

VPet 插件引用游戏目录里的 `VPet-Simulator.Windows.Interface.dll`、`VPet-Simulator.Core.dll`、`LinePutScript.dll`，`Private` 为 false。mod 目录布局：

- `mod/OpenChamber/info.lps`
- `mod/OpenChamber/icon.png`
- `mod/OpenChamber/plugin/VPet.Plugin.OpenChamber.dll`

`info.lps` 用 `vupmod#...:|author#...:|gamever#...:|ver#...:|intro#...:|` 格式，参考本地 `mod\0001_ModMaker\info.lps`。未签名插件需要在 mod 列表里允许。

## 工程与验证

仓库根目录下只放两个源码目录：

- `openchamber`：OpenChamber 扩展。清单、`service/main.js` 的源码和桌宠工作区模板都在这里。
- `vpet`：VPet Mod。`net10.0-windows` 插件工程，以及打包用的 `info.lps` 和图标都在这里。

扩展用 Node 加 esbuild 构建 `service/main.js`，把 `@openchamber/sdk` 一起 bundle 进去（不依赖扩展目录里的 `node_modules`）；ESM 输出时 package.json 加 `"type": "module"`，或输出 `.mjs`。清单带 `version`、`apiVersion: 1`、顶层 `id/name/icon`，`contributes` 只有 `service`、`sessionControl`、`sessionEvents`，不要加非空 `capabilities`。安装时从本机文件夹路径添加。

本机没有 .NET SDK，构建插件前安装 .NET 10 SDK。游戏本体 net10.0，插件 net10.0-windows。扩展与 VPet 必须在同一台 Windows 机器；OpenChamber 服务器在远程时桥接不可用；enterprise mode 下本地扩展安装需要 `allowLocalExtensions`。OpenChamber 里要有一个可用的默认模型，否则会话没有回复。

验证步骤：

1. 在当前这台已打开的 OpenChamber 里从本地目录安装扩展，批准 `service`、`sessionControl`、`transcript`，确认 `bridge.json` 出现；如果没出现，重启 OpenChamber 或暂停/恢复扩展再试。
2. 在 `OPENCHAMBER_SERVICE_DATA_DIR` 下建工作区，确认 `.opencode/agents/vpet.md` 被 OpenCode 识别：`sessions.start` 不返回 403（trust）或 400（Unknown agent）。
3. 发一轮短对话，确认先看到 `turn-started` / `busy` 再拿到回复；发第二轮确认不会拿到上一轮回复。
4. 让另一个项目完成一轮，确认摘要能看到 `turn-finished` 的标题、目录和截短回复；确认待处理权限/提问会随该会话的下一个 turn 事件或 TTL 清除。
5. 退出 OpenChamber、暂停扩展、杀掉 service、重启 OpenChamber，分别确认 VPet 气泡提示和桥接恢复；确认旧 service 不会删掉新 `bridge.json`。
6. 触发 60 次/小时限制，确认 429 的提示。
7. 安装 VPet mod、允许未签名、选择 `OpenChamber`，验证聊天、设置、人设、新对话、在线检测。
8. 游戏若已在运行并锁住目录，只完成复制并说明需要重启。

## 实现步骤

1. 编写 OpenChamber 扩展：常驻本地服务、桌宠专用 agent、`sessionControl` 发消息、`sessionEvents` 记录最近工作，并向 VPet 提供本机接口。
2. 安装 .NET 10 SDK，建立 `net10.0-windows` 插件工程并引用游戏里的 VPet 接口程序集。
3. VPet 只读扩展留下的桥接文件并调用它；`TalkBox` 显示思考和回复，不直连 OpenCode。
4. 打包 VPet mod 并做一次经扩展的真实短对话；说明如何在 OpenChamber 里安装并批准扩展。
