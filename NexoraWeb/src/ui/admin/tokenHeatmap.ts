/**
 * tokenHeatmap.ts — Token 用量日历热力图的网格构建
 *
 * 布局对齐 GitHub 贡献图:
 *   - 列 = 一周,行 = 周一…周日(7 行)
 *   - 每格 = 一天,颜色深浅表示当天用量
 *   - 左侧标月份,顶部标星期
 *
 * 只做纯计算,不碰 DOM:输入按天数据,输出可直接渲染的列结构,
 * 这样颜色分档与日期对齐都能单独验证。
 */

/** 一格的数据 */
export interface HeatmapCell {
    /** 日期 YYYY-MM-DD */
    date: string
    /** 当天 token 总量 */
    tokens: number
    /** 颜色档位 0-4,0 表示无用量 */
    level: number
    /** 是否属于当前统计范围(范围外的前后补白格不显示) */
    inRange: boolean
}

/** 一列 = 一周 */
export interface HeatmapWeek {
    /** 该周第一天的日期,用作 key */
    key: string
    /** 7 格,周一到周日 */
    cells: HeatmapCell[]
}

export interface HeatmapMonthLabel {
    /** 该月第一周在 weeks 里的下标 */
    columnIndex: number
    /** 显示文本,如「3月」 */
    label: string
}

export interface HeatmapGrid {
    weeks: HeatmapWeek[]
    months: HeatmapMonthLabel[]
    /** 范围内最大日用量,供图例展示 */
    maxTokens: number
    /** 范围内总用量 */
    totalTokens: number
}

/** 颜色档位数量:0(无)+ 4 档由浅到深 */
const LEVEL_COUNT = 4

/** 把 YYYY-MM-DD 解析成 Date(本地时区,避免跨时区偏一天) */
function parseDate(text: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim())

    if (!match) {
        return null
    }

    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** 格式化成 YYYY-MM-DD */
function formatDate(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    return `${date.getFullYear()}-${month}-${day}`
}

/** 周一为 0、周日为 6(JS 原生 getDay 里周日是 0,需要转换) */
function weekdayIndex(date: Date): number {
    return (date.getDay() + 6) % 7
}

/**
 * 按用量分档。
 *
 * 用「相对最大值」而不是固定阈值:不同用户量级差几个数量级,
 * 固定阈值会让小用量用户整片空白、大用量用户整片最深。
 * 开平方压一下长尾,避免某一天特别大导致其余天全是最浅档。
 */
function resolveLevel(tokens: number, maxTokens: number): number {
    if (tokens <= 0 || maxTokens <= 0) {
        return 0
    }

    const ratio = Math.sqrt(tokens) / Math.sqrt(maxTokens)

    return Math.max(1, Math.min(LEVEL_COUNT, Math.ceil(ratio * LEVEL_COUNT)))
}

/**
 * 构建热力图网格。
 *
 * @param labels  按天升序的日期数组(YYYY-MM-DD)
 * @param values  与 labels 一一对应的 token 用量
 */
export function buildHeatmapGrid(labels: string[], values: number[]): HeatmapGrid {
    const points: Array<{ date: string; parsed: Date; tokens: number }> = []

    labels.forEach((label, index) => {
        const parsed = parseDate(label)

        if (!parsed) {
            return
        }

        points.push({
            date: label,
            parsed,
            tokens: Math.max(0, Number(values[index]) || 0),
        })
    })

    if (!points.length) {
        return { weeks: [], months: [], maxTokens: 0, totalTokens: 0 }
    }

    const maxTokens = points.reduce((max, point) => Math.max(max, point.tokens), 0)
    const totalTokens = points.reduce((sum, point) => sum + point.tokens, 0)
    const byDate = new Map(points.map((point) => [point.date, point.tokens]))

    // 从第一天所在周的周一开始,到最后一天所在周的周日结束,补齐首尾空位
    const first = points[0].parsed
    const last = points[points.length - 1].parsed
    const cursor = new Date(first)
    cursor.setDate(cursor.getDate() - weekdayIndex(first))

    const end = new Date(last)
    end.setDate(end.getDate() + (6 - weekdayIndex(last)))

    const inRangeStart = first.getTime()
    const inRangeEnd = last.getTime()
    const weeks: HeatmapWeek[] = []
    const months: HeatmapMonthLabel[] = []
    let lastMonth = -1

    while (cursor.getTime() <= end.getTime()) {
        const cells: HeatmapCell[] = []

        for (let day = 0; day < 7; day += 1) {
            const date = formatDate(cursor)
            const time = cursor.getTime()
            const inRange = time >= inRangeStart && time <= inRangeEnd
            const tokens = byDate.get(date) || 0

            cells.push({
                date,
                tokens,
                level: resolveLevel(tokens, maxTokens),
                inRange,
            })

            cursor.setDate(cursor.getDate() + 1)
        }

        const weekStart = parseDate(cells[0].date)
        const month = weekStart ? weekStart.getMonth() : -1

        // 月份标签落在该月第一次出现的那一列
        if (month !== lastMonth && month >= 0) {
            months.push({
                columnIndex: weeks.length,
                label: `${month + 1}月`,
            })
            lastMonth = month
        }

        weeks.push({ key: cells[0].date, cells })
    }

    return { weeks, months, maxTokens, totalTokens }
}

/** 星期标签(行标题),只标隔行的三个,避免拥挤 */
export const HEATMAP_WEEKDAY_LABELS = ['一', '', '三', '', '五', '', '日']

/** 颜色档位数量,图例按 0..LEVEL_COUNT 渲染 */
export const HEATMAP_LEVEL_COUNT = LEVEL_COUNT
