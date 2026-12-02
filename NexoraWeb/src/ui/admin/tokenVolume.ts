/**
 * tokenVolume.ts — Token 用量的人类可读格式化
 *
 * 用途:热力图 hover 标签、图例、汇总数字。
 * 单位规则(按中文习惯,以 4 位为一级):
 *   < 10000        → 原样显示,带千分位,如 8,432
 *   >= 10000       → 万,保留 1 位小数,如 1.2万
 *   >= 100000000   → 亿,保留 2 位小数,如 3.45亿
 *
 * 小数位按量级递减:数字越大,末位精度越没意义,少留一位更好读。
 */

const WAN = 10000
const YI = 100000000

/** 去掉无意义的尾随零:1.20 → 1.2,1.00 → 1 */
function trimZeros(text: string): string {
    return text.includes('.') ? text.replace(/\.?0+$/, '') : text
}

/** 整数加千分位 */
function groupDigits(value: number): string {
    return Math.round(value).toLocaleString('en-US')
}

/**
 * 把 Token 数量格式化成带单位的短文本。
 *
 * 负数与非法值一律按 0 处理:热力图里出现负数是数据异常,
 * 显示 0 比显示 NaN 更有助于定位问题。
 */
export function formatTokenVolume(raw: number): string {
    const value = Number(raw)

    if (!Number.isFinite(value) || value <= 0) {
        return '0'
    }

    if (value < WAN) {
        return groupDigits(value)
    }

    if (value < YI) {
        return `${trimZeros((value / WAN).toFixed(1))}万`
    }

    return `${trimZeros((value / YI).toFixed(2))}亿`
}
