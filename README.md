# VPet OpenChamber

让 VPet 桌宠通过 OpenChamber 扩展和本地 OpenCode 会话聊天。

桌宠只负责聊天框和气泡；OpenChamber 扩展里的常驻本地服务负责会话、人设和最近编码工作。没有安装并批准扩展、或 OpenChamber 没有运行时，桌宠会在气泡里提示先打开 OpenChamber。

```mermaid
flowchart LR
  pet[VPet 聊天框] --> bridge[本机桥接]
  bridge --> ext[OpenChamber 扩展服务]
  ext --> host[createServiceHost]
  host --> oc[OpenChamber 管理的 OpenCode]
  oc --> events[sessionEvents]
  events --> ext
  ext --> bubble[桌宠说话气泡]
```

## 组成

| 目录 | 内容 |
| --- | --- |
| `openchamber/` | OpenChamber 扩展：清单、常驻本地服务源码和构建脚本 |
| `vpet/` | VPet 插件（`net10.0-windows`）以及 mod 打包用的 `info.lps` 和图标 |
| `PLAN.md` | 设计说明与验证步骤 |

## 环境要求

- Windows。VPet 和 OpenChamber 服务必须在同一台机器上运行。
- OpenChamber `>= 2.9.0`，并配置好一个可用的默认模型。
- Node.js 20+，用于构建扩展。
- .NET 10 SDK，用于构建 VPet 插件。
- 已安装 VPet 本体（`net10.0`）。

## 构建扩展

```powershell
cd openchamber
npm install
npm test
npm run build
npm run check
```

`npm run build` 生成 `openchamber/service/main.js`，安装扩展时需要这个文件。`npm run smoke` 可以启动一次本地服务做冒烟测试，同样需要先构建。

## 安装扩展

1. 打开 OpenChamber 的扩展设置，从本机文件夹安装 `openchamber` 目录。
2. 批准常驻本地服务、会话控制，以及读取后台回复。
3. 成功后会出现 `%USERPROFILE%\.local\state\vpet-openchamber\bridge.json`。如果没有出现，暂停再恢复扩展，或重启 OpenChamber。

企业模式下，本地文件夹安装需要管理员打开 `allowLocalExtensions`。VS Code 不会加载这个扩展。

## 构建 VPet 插件

默认从 `D:\SteamLibrary\steamapps\common\VPet` 读取游戏程序集。游戏装在别处时用 `VPetInstallDir` 覆盖：

```powershell
dotnet build vpet/VPet.Plugin.OpenChamber.csproj -c Release -p:VPetInstallDir="C:\Path\To\VPet"
```

构建完成后，插件 DLL 会自动复制到 `vpet/mod/OpenChamber/plugin/`。

## 安装 VPet Mod

1. 把 `vpet/mod/OpenChamber` 整个目录复制到 `<VPet 游戏目录>/mod/OpenChamber`。
2. 重启游戏；如果 mod 列表提示未签名，选择允许。
3. 在游戏设置里选择创意工坊 API（DIY / Steam Workshop），再从下拉框选择 `OpenChamber`。

## 工作方式

- 扩展服务随 OpenChamber 启动，监听 `127.0.0.1`，并把自己的端口和令牌写入 `%USERPROFILE%\.local\state\vpet-openchamber\bridge.json`。
- VPet 每次请求都重新读取桥接文件，并探测 `/vpet/health`；请求超时、429、令牌失效或扩展不在线时都会写进气泡，不弹错误框。
- 桌宠使用独立的 OpenCode 会话和隔离工作目录，agent 拒绝所有工具，只用于聊天。
- 每个扩展每小时最多发送 60 次消息；超过后桌宠会提示聊得太快。

更完整的协议、事件和验证步骤见 [PLAN.md](PLAN.md)。
