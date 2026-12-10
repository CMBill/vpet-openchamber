# VPet OpenChamber 扩展

OpenChamber 启动时会拉起这里的本地服务。桌宠插件只跟这个服务说话。

## 构建

```powershell
npm install
npm test
npm run build
```

构建后，`service/main.js` 会出现在这个目录里。安装时选择这个目录。

## 在 OpenChamber 里安装

1. 打开 OpenChamber 的扩展设置，从本机文件夹安装本目录。
2. 批准常驻本地服务、会话控制，以及读取后台回复。
3. 如果 `~\.local\state\vpet-openchamber\bridge.json` 没有出现，暂停再恢复这个扩展，或重启 OpenChamber。

企业模式下，本地文件夹安装需要管理员打开 `allowLocalExtensions`。桌宠和 OpenChamber 服务器必须在同一台机器上。VS Code 不会加载这个扩展。
