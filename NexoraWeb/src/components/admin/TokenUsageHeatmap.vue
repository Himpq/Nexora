<!--
    TokenUsageHeatmap.vue — Token 用量日历热力图(GitHub 贡献图样式)

    结构:
      - 左侧行标题:一 / 三 / 五 / 日
      - 顶部月份标签
      - 主体:每周一列,每列 7 格(周一…周日)
      - 底部图例:少 → 多

    交互:
      - hover 格子显示自建小标签(日期 + 实际用量),不用原生 title
      - 标签跟随鼠标,靠近右边缘时翻到左侧,避免被面板裁掉

    数据:
      - 由父组件传入 labels(日期) 与 values(当日 token),组件内部只做网格构建
      - 颜色分档用相对最大值,不同量级用户都能看出深浅差异
-->

<template>
    <div ref="rootEl" class="token-heatmap">
        <div class="token-heatmap-head">
            <h4>Token 用量</h4>
            <span class="token-heatmap-meta">{{ metaText }}</span>
        </div>

        <div v-if="!grid.weeks.length" class="token-heatmap-empty">暂无用量数据</div>

        <div v-else class="token-heatmap-body">
            <!-- 行标题:周一…周日 -->
            <div class="token-heatmap-weekdays" aria-hidden="true">
                <span v-for="(label, index) in HEATMAP_WEEKDAY_LABELS" :key="index">{{ label }}</span>
            </div>

            <div class="token-heatmap-main">
                <!-- 月份标签:按列位置对齐 -->
                <div class="token-heatmap-months" aria-hidden="true">
                    <span
                        v-for="month in grid.months"
                        :key="month.label + month.columnIndex"
                        class="token-heatmap-month"
                        :style="{ left: `${month.columnIndex * CELL_STEP}px` }"
                    >{{ month.label }}</span>
                </div>

                <div class="token-heatmap-grid">
                    <div v-for="week in grid.weeks" :key="week.key" class="token-heatmap-week">
                        <span
                            v-for="cell in week.cells"
                            :key="cell.date"
                            class="token-heatmap-cell"
                            :class="[
                                `level-${cell.level}`,
                                { 'is-out': !cell.inRange },
                            ]"
                            :data-date="cell.date"
                            @mouseenter="handleEnter(cell, $event)"
                            @mousemove="handleMove($event)"
                            @mouseleave="handleLeave"
                        ></span>
                    </div>
                </div>
            </div>
        </div>

        <!-- 图例 + 汇总 -->
        <div v-if="grid.weeks.length" class="token-heatmap-foot">
            <span class="token-heatmap-total">
                近 {{ dayCount }} 天共 <b>{{ formatTokenVolume(grid.totalTokens) }}</b>
            </span>
            <div class="token-heatmap-legend" aria-hidden="true">
                <span>少</span>
                <span
                    v-for="level in legendLevels"
                    :key="level"
                    class="token-heatmap-cell"
                    :class="`level-${level}`"
                ></span>
                <span>多</span>
            </div>
        </div>

        <!-- hover 小标签:自建元素,跟随鼠标 -->
        <div
            v-if="tip.visible"
            ref="tipEl"
            class="token-heatmap-tip"
            :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
        >
            <span class="token-heatmap-tip-date">{{ tip.date }}</span>
            <span class="token-heatmap-tip-value">{{ tip.value }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
    import { computed, nextTick, reactive, ref } from 'vue'

    import {
        buildHeatmapGrid,
        HEATMAP_LEVEL_COUNT,
        HEATMAP_WEEKDAY_LABELS,
        type HeatmapCell,
    } from '@/ui/admin/tokenHeatmap'
    import { formatTokenVolume } from '@/ui/admin/tokenVolume'

    const props = defineProps<{
        /** 按天升序的日期(YYYY-MM-DD) */
        labels: string[]
        /** 与 labels 一一对应的当日 token 用量 */
        values: number[]
    }>()

    /** 格子边长 + 间距,月份标签按这个步长对齐列 */
    const CELL_SIZE = 10
    const CELL_GAP = 3
    const CELL_STEP = CELL_SIZE + CELL_GAP

    const legendLevels = Array.from({ length: HEATMAP_LEVEL_COUNT + 1 }, (_, index) => index)

    const grid = computed(() => buildHeatmapGrid(props.labels, props.values))

    const dayCount = computed(() => props.labels.length)

    /** 头部说明:统计范围与峰值 */
    const metaText = computed(() => {
        if (!grid.value.weeks.length) {
            return ''
        }

        return `单日峰值 ${formatTokenVolume(grid.value.maxTokens)}`
    })

    /** hover 标签状态:位置相对组件根元素,避免被面板 overflow 裁掉 */
    const tip = reactive({
        visible: false,
        left: 0,
        top: 0,
        date: '',
        value: '',
    })

    const rootEl = ref<HTMLElement | null>(null)
    const tipEl = ref<HTMLElement | null>(null)

    /** 把鼠标坐标换算成相对组件根元素的位置,并做边缘翻转 */
    function placeTip(event: MouseEvent): void {
        const root = rootEl.value

        if (!root) {
            return
        }

        const rect = root.getBoundingClientRect()
        const x = event.clientX - rect.left
        const y = event.clientY - rect.top
        const offset = 12

        // 标签宽度随内容变化("无用量"和"113.3万"差一倍),必须实测,
        // 用固定值会让长文本在右边缘被裁掉、短文本翻转得莫名其妙
        const tipWidth = tipEl.value ? tipEl.value.offsetWidth : 0
        const overflowsRight = x + offset + tipWidth > rect.width

        // 右侧空间不够时翻到鼠标左边
        const left = overflowsRight ? x - offset - tipWidth : x + offset

        tip.left = Math.max(0, left)
        tip.top = Math.max(0, y - 34)
    }

    function handleEnter(cell: HeatmapCell, event: MouseEvent): void {
        if (!cell.inRange) {
            return
        }

        tip.visible = true
        tip.date = cell.date
        tip.value = cell.tokens > 0 ? formatTokenVolume(cell.tokens) : '无用量'

        // 首次 hover 时标签还没挂载,offsetWidth 读不到,
        // 等一帧渲染完再定位,否则第一格的位置会按宽度 0 算错
        void nextTick(() => placeTip(event))
    }

    function handleMove(event: MouseEvent): void {
        if (tip.visible) {
            placeTip(event)
        }
    }

    function handleLeave(): void {
        tip.visible = false
    }
</script>

<style scoped>
    .token-heatmap {
        position: relative;
        padding: 14px 16px 12px;
        border: 1px solid var(--color-border);
        border-radius: 10px;
        background: var(--color-bg-elevated);
    }

    .token-heatmap-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 10px;
    }

    .token-heatmap-head h4 {
        margin: 0;
        color: var(--color-text-primary);
        font-size: 13px;
        font-weight: 600;
    }

    .token-heatmap-meta {
        color: var(--color-text-secondary);
        font-size: 11px;
    }

    .token-heatmap-empty {
        padding: 20px 0;
        color: var(--color-text-secondary);
        font-size: 12px;
        text-align: center;
    }

    .token-heatmap-body {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        padding-bottom: 2px;
    }

    /* 行标题:7 行,与格子行高严格对齐 */
    .token-heatmap-weekdays {
        display: flex;
        flex-direction: column;
        gap: 3px;
        flex-shrink: 0;
        padding-top: 18px;
    }

    .token-heatmap-weekdays span {
        height: 10px;
        color: var(--color-text-secondary);
        font-size: 9px;
        line-height: 10px;
        opacity: 0.7;
    }

    .token-heatmap-main {
        position: relative;
        flex-shrink: 0;
    }

    /* 月份标签层:高度固定,给网格让出位置 */
    .token-heatmap-months {
        position: relative;
        height: 16px;
    }

    .token-heatmap-month {
        position: absolute;
        top: 0;
        color: var(--color-text-secondary);
        font-size: 9px;
        white-space: nowrap;
        opacity: 0.75;
    }

    .token-heatmap-grid {
        display: flex;
        gap: 3px;
    }

    .token-heatmap-week {
        display: flex;
        flex-direction: column;
        gap: 3px;
    }

    .token-heatmap-cell {
        width: 10px;
        height: 10px;
        border-radius: 2px;
        background: var(--color-bg-sunken);
        transition: outline-color 0.12s ease;
        outline: 1px solid transparent;
        outline-offset: 0;
    }

    /* 范围外的补白格:不显示,只占位保证周对齐 */
    .token-heatmap-cell.is-out {
        background: transparent;
    }

    .token-heatmap-cell:hover {
        outline-color: var(--color-text-secondary);
    }

    /* 颜色档位:0 无用量 → 4 最深。用蓝色系,与主色一致 */
    .token-heatmap-cell.level-0 {
        background: var(--color-bg-sunken);
    }

    .token-heatmap-cell.level-1 {
        background: rgba(37, 99, 235, 0.22);
    }

    .token-heatmap-cell.level-2 {
        background: rgba(37, 99, 235, 0.45);
    }

    .token-heatmap-cell.level-3 {
        background: rgba(37, 99, 235, 0.7);
    }

    .token-heatmap-cell.level-4 {
        background: rgba(37, 99, 235, 1);
    }

    .token-heatmap-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-top: 10px;
    }

    .token-heatmap-total {
        color: var(--color-text-secondary);
        font-size: 11px;
    }

    .token-heatmap-total b {
        color: var(--color-text-primary);
        font-weight: 600;
    }

    .token-heatmap-legend {
        display: flex;
        align-items: center;
        gap: 3px;
        color: var(--color-text-secondary);
        font-size: 9px;
    }

    .token-heatmap-legend span:first-child,
    .token-heatmap-legend span:last-child {
        margin: 0 2px;
    }

    /* hover 标签:绝对定位于组件内,不用原生 title */
    .token-heatmap-tip {
        position: absolute;
        z-index: 5;
        display: flex;
        flex-direction: column;
        gap: 1px;
        padding: 5px 8px;
        border: 1px solid var(--color-border);
        border-radius: 6px;
        background: var(--color-bg-elevated);
        box-shadow: 0 4px 14px rgba(18, 28, 42, 0.16);
        pointer-events: none;
        white-space: nowrap;
    }

    .token-heatmap-tip-date {
        color: var(--color-text-secondary);
        font-size: 10px;
    }

    .token-heatmap-tip-value {
        color: var(--color-text-primary);
        font-size: 12px;
        font-weight: 600;
    }
</style>
