/**
 * useSubagentPanelWidth.ts — 子代理面板宽度偏好持久化
 *
 * 为什么不能只用 localStorage:
 *   桌面端每次启动都会向系统申请随机空闲端口作为本地服务 origin,
 *   localStorage 按 origin(含端口)隔离,重启后读不到。
 *
 * 因此权威存储放在后端 /api/user/preferences(落盘 config.json,与端口无关),
 * localStorage 仅作为同步首帧缓存,避免挂载时闪一下默认宽度。
 *
 * 存储结构:{ width: number }
 */

const STORAGE_KEY = 'nexora_subagent_panel_width_v1'
const PREFERENCE_KEY = 'ui_subagent_panel_width'
const PREFERENCES_ENDPOINT = '/api/user/preferences'

const DEFAULT_WIDTH = 460
const MIN_WIDTH = 320
const MAX_WIDTH = 900

/** 夹取到合法区间;非法值返回默认宽度(面板状态与偏好存储共用同一套边界) */
export function clampSubagentPanelWidth(raw: unknown): number {
    const value = Number(raw)

    if (!Number.isFinite(value) || value <= 0) {
        return DEFAULT_WIDTH
    }

    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(value)))
}

/** 面板宽度边界(供拖拽分界线使用) */
export const SUBAGENT_PANEL_WIDTH_BOUNDS = { min: MIN_WIDTH, max: MAX_WIDTH }

/** 读取 localStorage 缓存(同步,供首帧渲染) */
export function cacheSubagentPanelWidthOf(): number {
    try {
        const raw = localStorage.getItem(STORAGE_KEY)

        return raw ? clampSubagentPanelWidth(JSON.parse(raw)) : DEFAULT_WIDTH
    } catch {
        return DEFAULT_WIDTH
    }
}

/** 写入 localStorage 缓存 */
export function cacheSubagentPanelWidth(width: number): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(clampSubagentPanelWidth(width)))
    } catch {
        // 配额/隐私模式失败不阻塞交互
    }
}

/** 从后端读取权威宽度;失败或未存过时用本地缓存 */
export async function fetchSubagentPanelWidth(): Promise<number> {
    try {
        const res = await fetch(PREFERENCES_ENDPOINT, { credentials: 'include' })

        if (!res.ok) {
            return cacheSubagentPanelWidthOf()
        }

        const data = await res.json()
        const preferences = data && typeof data === 'object'
            ? (data as Record<string, unknown>).preferences
            : null
        const stored = preferences && typeof preferences === 'object'
            ? (preferences as Record<string, unknown>)[PREFERENCE_KEY]
            : null

        if (stored === null || stored === undefined) {
            return cacheSubagentPanelWidthOf()
        }

        const width = clampSubagentPanelWidth(stored)
        cacheSubagentPanelWidth(width)

        return width
    } catch {
        return cacheSubagentPanelWidthOf()
    }
}

/** 保存宽度:后端为权威存储,同时刷新 localStorage 缓存 */
export function saveSubagentPanelWidth(width: number): void {
    const value = clampSubagentPanelWidth(width)

    cacheSubagentPanelWidth(value)

    try {
        void fetch(PREFERENCES_ENDPOINT, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                preferences: { [PREFERENCE_KEY]: value },
            }),
        }).catch(() => {
            // 网络失败不阻塞交互;下次拖拽会重试写入
        })
    } catch {
        // fetch 同步抛异常时同样不阻塞交互
    }
}
