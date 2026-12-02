# Nexora 产品介绍页

源文件来自用户提供的压缩包，包含 Nexora、NexoraCode 和 NexoraLearning 三个产品页。

## 构建

```powershell
cd NexoraLanding
npm ci
npm run build
```

构建会生成 `ChatDBServer/static/introduce/` 的脚本和样式，并更新 `ChatDBServer/templates/public_site/landing.html`。现有 `/introduce` 与未登录首页使用这个模板。

## 页面内容

- `ComponentOrbit`：Nexora 为中心的组件环绕图，点击组件查看说明；悬停或键盘聚焦暂停。
- `ModelEntryMock`：按 `fde006d2` 的 Provider Console 示例恢复服务商列表、超额策略与模型额度卡片。
- `KnowledgeEditorMock`：按同一历史版本恢复顶部操作栏、格式工具栏和文档正文，保留预览与分屏切换。
- 示例不连接业务接口。

## 历史版本

- `fde006d2`：旧版黑色介绍页及 `landing.css`。
- `8bedc682`：替换前黑色封面、白色正文的介绍页及 `introduce.css`。
