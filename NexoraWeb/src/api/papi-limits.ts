/**
 * papi-limits.ts — PAPI Key 模型推理限额的共享类型与展示工具
 *
 * 后端字段：
 *   inference_limit = { period: 'total' | 'daily' | 'monthly', tokens: number }
 *   inference_usage = { used_tokens, limit_tokens, is_exhausted, ... }
 * tokens <= 0 表示不限制。
 */

export type InferenceLimitPeriod = 'total' | 'daily' | 'monthly'

export interface InferenceLimit {
    period: InferenceLimitPeriod
    /** 0 表示不限制 */
    tokens: number
}

export interface InferenceUsage {
    period: string
    limit_tokens: number
    used_tokens: number
    remaining_tokens: number | null
    is_limited: boolean
    is_exhausted: boolean
    resets_at: string
}

/** 归一化前端选择的周期，非法值回退为按月 */
export function normalizeInferenceLimitPeriod(period: string): InferenceLimitPeriod {
    if (period === 'total' || period === 'daily') {
        return period
    }

    return 'monthly'
}

/** 构建限额配置；0 或非法 token 数按不限制处理 */
export function buildInferenceLimit(period: string, tokens: number | string): InferenceLimit {
    const value = Math.max(0, Math.floor(Number(tokens) || 0))

    return {
        period: normalizeInferenceLimitPeriod(period),
        tokens: value,
    }
}

/** 千分位 token 数量 */
export function formatTokenCount(value: number): string {
    return Math.max(0, Number(value) || 0).toLocaleString()
}

/** 详情面板的用量文案（未设置限额时也显示当前周期已用量） */
export function describeInferenceUsage(usage: InferenceUsage | undefined, limitTokens: number | string): string {
    if (!usage) {
        return ''
    }

    const used = Number(usage.used_tokens || 0)
    const limit = Math.max(0, Math.floor(Number(limitTokens) || 0))

    if (limit <= 0) {
        return `当前周期已用 ${formatTokenCount(used)} tokens（未设置限额）`
    }

    const exhausted = used >= limit

    return `当前周期已用 ${formatTokenCount(used)} / ${formatTokenCount(limit)} tokens${exhausted ? '，已用尽' : ''}`
}
