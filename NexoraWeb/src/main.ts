/**
 * main.ts — 应用入口
 *
 * 职责:
 *   - 创建 Vue 应用,挂载 Pinia 与 Router
 *   - 设计资产层(原版 CSS)已在 index.html 引入
 */

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { registerDesktopRefreshBridge } from '@/bridge/desktopRefresh'
import { initializeDesktopErrorLogging } from '@/bridge/desktopErrorLogging'
import { initTheme, initThemeFromServer } from '@/ui/theme'
import { startNexoraCodePerformance } from '@/ui/nexoracodePerformance'

// 设计资产加载顺序:原版 CSS(legacy)在前,GDDP 在后 —— 与收编前入口页的层叠顺序一致
import './styles/legacy.css'
import './styles/gddp.css'
import './styles/changes.css'
import './styles/scrollbar.css'
import './styles/model-select.css'
import './styles/gddp-layout.css'
import './styles/files-center.css'
import './styles/form.css'
import './styles/timeline.css'
import './styles/global-search.css'
import './styles/skills.css'
import './styles/notes.css'
import './styles/knowledge.css'
import './styles/knowledge-references.css'
import './styles/interactive-html.css'
import './styles/model.css'
import './styles/knowledge-collab.css'
import './styles/chat-input.css'
import './styles/token-budget-card.css'
import './styles/mail-center.css'
import './styles/tool-chain.css'
import './styles/tool-diff.css'
import './styles/subagent-entry.css'
import './styles/exa-image-gallery.css'
import './styles/generated-image-gallery.css'
import './styles/workspaces.css'
import './styles/toastui-theme.css'
import './styles/tool-stage-focus.css'
import './styles/tool-stage-reply-preview.css'
// 文本选择策略放最后:需覆盖 chat-core.css 里 .chat-header 的整体 user-select: none
import './styles/text-selection.css'
// 顶栏标题避让模型选择框:需覆盖 gddp-layout.css 的 .chat-header 网格列定义
import './styles/header-avoid.css'

const app = createApp(App)

app.use(createPinia())
app.use(router)

// 主题初始化必须在挂载前:首帧即落 data-theme,避免浅色闪屏。
// NexoraCode 构建下偏好存服务端 config.json(端口随机,localStorage 不可用),
// 因此先 await 拉取服务端值再落文档;接口不可达时 initTheme 用系统兜底。
async function bootstrapTheme(): Promise<void> {
    if (import.meta.env.MODE === 'nexoracode') {
        await initThemeFromServer()
    }

    initTheme()
}

await bootstrapTheme()

if (import.meta.env.MODE === 'nexoracode') {
    startNexoraCodePerformance()
    // 暴露桌面端设置保存后的刷新钩子(__ncLoadModels / __ncRefreshToolPermissions),
    // 仅 nexoracode 构建注册,本体网页端不受影响。
    registerDesktopRefreshBridge()
    initializeDesktopErrorLogging()
}

// 云端正式包保留 console 错误记录,但不把异常堆栈覆盖在聊天界面。
const showErrorOverlay = import.meta.env.DEV || import.meta.env.MODE === 'nexoracode'
const errorOverlay = showErrorOverlay ? document.createElement('pre') : null

if (errorOverlay) {
    errorOverlay.id = 'nexora-global-error-overlay'
    errorOverlay.style.cssText = [
        'display:none',
        'position:fixed',
        'left:0',
        'right:0',
        'bottom:0',
        'max-height:45vh',
        'overflow:auto',
        'z-index:99999',
        'margin:0',
        'padding:12px 16px',
        'background:rgba(153,27,0,0.94)',
        'color:#ffe4e6',
        'font:12px/1.5 Consolas,monospace',
        'white-space:pre-wrap',
        'word-break:break-all',
        'border-top:2px solid #fca5a5',
    ].join(';')

    document.body.appendChild(errorOverlay)
}

function showGlobalError(kind: string, error: unknown): void {
    const stack = error instanceof Error ? (error.stack || error.message) : String(error)

    console.error(`[nexora:${kind}]`, error)

    if (!errorOverlay) {
        return
    }

    errorOverlay.style.display = 'block'
    errorOverlay.textContent += `\n[${new Date().toLocaleTimeString()}][${kind}]\n${stack}\n`
}

app.config.errorHandler = (err, _instance, info) => {
    showGlobalError(`vue ${info}`, err)
}

window.addEventListener('error', (event) => {
    showGlobalError('window.error', event.error || event.message)
})

window.addEventListener('unhandledrejection', (event) => {
    showGlobalError('unhandledrejection', event.reason)
})

// 运行时诊断探针(1Hz):事件循环滞后 + JS 堆采样。
// 滞后≈间隔 → 主线程被同步循环占死;滞后小但堆持续攀升 → 异步无界分配。
const diagSamples: Array<string> = []

let diagLast = performance.now()

window.setInterval(() => {
    const now = performance.now()
    const lag = Math.round(now - diagLast - 1000)

    diagLast = now

    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory

    const heap = mem ? `${Math.round(mem.usedJSHeapSize / 1048576)}MB` : 'n/a'

    const line = `[diag] lag=${lag}ms heap=${heap}`

    diagSamples.push(line)

    if (diagSamples.length > 30) {
        diagSamples.shift()
    }

    if (lag > 300 || diagSamples.length % 5 === 0) {
        console.debug(line)
    }
}, 1000)

app.mount('#app')
