<!--
    AdminStatsPanel.vue — 管理员:统计信息(对齐原版 settings-admin-stats-tab)

    结构:
      - 总览卡(总用户 / 管理员 / 总 Token)
      - Token Trend 30d:ECharts 折线 + 模型 Top
      - 单用户 Token 查询:用户选择器 + 范围 + 摘要卡 + 明细表
      - Tool Observability 30d:四卡 + ECharts + 24h 失败工具
-->

<template>
    <div class="admin-stats-panel">
        <!-- 总览 -->
        <div class="admin-stats-grid">
            <div class="stat-card">
                <span class="label">总用户数</span>
                <span class="value mono">{{ totalUsers }}</span>
            </div>
            <div class="stat-card">
                <span class="label">管理员数</span>
                <span class="value mono">{{ adminCount }}</span>
            </div>
            <div class="stat-card">
                <span class="label">总 Token 消耗</span>
                <span class="value mono">{{ formatNumber(totalTokens) }}</span>
            </div>
            <div class="stat-card">
                <span class="label">累计模型费用</span>
                <span class="value mono">¥{{ formatMoney(totalCost) }}</span>
                <span v-if="unpricedBillingRecords" class="admin-billing-note">{{ unpricedBillingRecords }} 条未计价</span>
            </div>
        </div>

        <!-- Token Trend -->
        <div class="admin-token-trend-card">
            <div class="admin-token-trend-head">
                <h4>Token Trend (30d)</h4>
                <span class="admin-token-trend-meta">{{ trendMeta }}</span>
            </div>
            <div ref="trendChartRef" class="admin-token-trend-chart"></div>
            <div v-if="trendTopModels.length" class="admin-token-trend-top">
                <span v-for="row in trendTopModels" :key="row.name" class="trend-top-chip" :title="`${row.name}: ${formatNumber(row.tokens)}`">
                    <span class="trend-top-chip-name">{{ row.name }}</span>
                    <b>{{ formatNumber(row.tokens) }}</b>
                </span>
            </div>
            <div v-if="trendTopModels.length" class="admin-model-usage-wrap">
                <GddpSortableTable
                    :rows="trendTopModels"
                    :columns="trendModelTableColumns"
                    row-key="name"
                    class="admin-stats-table"
                    empty-text="暂无模型统计"
                >
                    <template #cell-name="{ row }">
                        <span class="admin-table-name" :title="row.name">{{ row.name }}</span>
                    </template>
                    <template #cell-requests="{ row }">
                        {{ formatNumber(row.requests) }}
                    </template>
                    <template #cell-tokens="{ row }">
                        {{ formatNumber(row.tokens) }}
                    </template>
                    <template #cell-cost="{ row }">
                        ¥{{ formatMoney(row.cost) }}
                    </template>
                </GddpSortableTable>
            </div>
        </div>

        <!-- Token 用量日历热力图(GitHub 贡献图样式) -->
        <TokenUsageHeatmap :labels="heatmapLabels" :values="heatmapValues" />

        <!-- 单用户 Token 查询 -->
        <div class="admin-token-trend-card admin-user-token-card">
            <div class="admin-token-trend-head">
                <h4>单用户 Token 查询</h4>
                <span class="admin-token-trend-meta">{{ userQueryMeta }}</span>
            </div>
            <div class="admin-user-token-query">
                <div class="admin-user-token-selector" ref="userSelectorRef">
                    <input
                        v-model="userQueryInput"
                        class="input-modern"
                        placeholder="输入用户 ID"
                        autocomplete="off"
                        @focus="openUserMenu"
                        @input="openUserMenu"
                        @keydown="onUserKeydown"
                    >
                    <button class="admin-user-token-clear" type="button" title="清空" @click="clearUserQuery">
                        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                    </button>
                    <div v-if="userMenuOpen && filteredUsers.length" class="admin-user-token-menu" role="listbox">
                        <button
                            v-for="(user, index) in filteredUsers"
                            :key="user.user_id"
                            type="button"
                            class="admin-user-token-item"
                            :class="{ 'is-active': index === userActiveIndex }"
                            @click="pickUser(user)"
                        >
                            <span class="admin-user-token-avatar">
                                <img v-if="user.avatar_url" :src="user.avatar_url" alt="">
                                <i v-else class="fa-solid fa-user" aria-hidden="true"></i>
                            </span>
                            <span class="admin-user-token-meta">
                                <span class="admin-user-token-name">{{ user.username || user.user_id }}</span>
                                <span class="admin-user-token-handle">@{{ user.user_id }} · {{ roleText(user.role) }}</span>
                            </span>
                        </button>
                    </div>
                </div>
                <SettingSelect
                    v-model="userQueryRange"
                    :options="rangeOptions"
                    width="120px"
                />
                <button class="btn-primary-outline" type="button" @click="submitUserQuery">
                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                    <span>查询</span>
                </button>
            </div>

            <div v-if="userStats" class="admin-user-token-summary-grid">
                <div class="stat-card">
                    <span class="label">PAPI 调用 Token</span>
                    <span class="value mono">{{ formatNumber(userStats.summary.papi_total_tokens) }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">输入 Token</span>
                    <span class="value mono">{{ formatNumber(userStats.summary.input_tokens) }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">输出 Token</span>
                    <span class="value mono">{{ formatNumber(userStats.summary.output_tokens) }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">总 Token</span>
                    <span class="value mono">{{ formatNumber(userStats.summary.total_tokens) }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">模型费用</span>
                    <span class="value mono">¥{{ formatMoney(userStats.summary.cost) }}</span>
                    <span v-if="userStats.summary.unpriced_records" class="admin-billing-note">{{ userStats.summary.unpriced_records }} 条未计价</span>
                </div>
            </div>

            <div v-if="userStats" class="admin-user-token-recent-wrap">
                <GddpSortableTable
                    :rows="userStats.recent"
                    :columns="recentTableColumns"
                    :row-key="recentRowKey"
                    class="admin-stats-table admin-recent-table"
                    empty-text="暂无查询结果"
                >
                    <template #cell-timestamp="{ row }">
                        {{ formatDateTime(row.timestamp) }}
                    </template>
                    <template #cell-source="{ row }">
                        {{ row.source }}
                    </template>
                    <template #cell-model="{ row }">
                        <span class="admin-table-name" :title="row.model">{{ row.model }}</span>
                    </template>
                    <template #cell-total_tokens="{ row }">
                        {{ formatNumber(row.total_tokens) }}
                    </template>
                    <template #cell-cost="{ row }">
                        <span v-if="row.cost !== null && row.cost !== undefined">¥{{ formatMoney(row.cost) }}</span>
                        <span v-else>-</span>
                        <small v-if="row.billing_estimated" class="admin-billing-estimated">估算</small>
                    </template>
                </GddpSortableTable>
            </div>

            <!-- Top Providers / Top Models(对齐原版 renderAdminUserTokenStats topEl) -->
            <div v-if="userStats" class="admin-user-token-top-blocks">
                <div class="admin-user-token-top-block">
                    <div class="admin-user-token-top-title">Top Providers</div>
                    <div v-if="userStats.top_providers.length" class="admin-user-token-top-rows">
                        <div v-for="row in userStats.top_providers.slice(0, 5)" :key="row.name" class="admin-user-token-top-row">
                            <span>{{ row.name }}</span>
                            <span class="mono">{{ formatNumber(row.tokens) }} · ¥{{ formatMoney(row.cost) }}</span>
                        </div>
                    </div>
                    <div v-else class="admin-user-token-top-empty">-</div>
                </div>
                <div class="admin-user-token-top-block">
                    <div class="admin-user-token-top-title">Top Models</div>
                    <div v-if="userStats.top_models.length" class="admin-user-token-top-rows">
                        <div v-for="row in userStats.top_models.slice(0, 5)" :key="row.name" class="admin-user-token-top-row">
                            <span>{{ row.name }}</span>
                            <span class="mono">{{ formatNumber(row.tokens) }} · ¥{{ formatMoney(row.cost) }}</span>
                        </div>
                    </div>
                    <div v-else class="admin-user-token-top-empty">-</div>
                </div>
            </div>
        </div>

        <!-- Tool Observability -->
        <div class="admin-token-trend-card">
            <div class="admin-token-trend-head">
                <h4>Tool Observability (30d)</h4>
                <span class="admin-token-trend-meta">{{ toolMeta }}</span>
            </div>
            <div class="admin-tool-stats-grid">
                <div class="stat-card">
                    <span class="label">工具调用总数</span>
                    <span class="value mono">{{ formatNumber(toolSummary.total_calls) }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">错误率</span>
                    <span class="value mono">{{ toolSummary.error_rate }}%</span>
                </div>
                <div class="stat-card">
                    <span class="label">平均耗时(ms)</span>
                    <span class="value mono">{{ toolSummary.avg_latency_ms }}</span>
                </div>
                <div class="stat-card">
                    <span class="label">24h 失败工具数</span>
                    <span class="value mono">{{ failedTools24h }}</span>
                </div>
            </div>
            <div ref="toolChartRef" class="admin-token-trend-chart"></div>
            <div v-if="topFailedTools.length" class="admin-token-trend-top">
                <span v-for="row in topFailedTools" :key="row.name" class="trend-top-chip danger" :title="`${row.name}: ${row.errors} 次失败`">
                    <span class="trend-top-chip-name">{{ row.name }}</span>
                    <b>{{ row.errors }}</b>
                </span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
    import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
    import * as echarts from 'echarts'
    import { chartPalette, echartsTheme, theme } from '@/ui/theme'

    import type { AdminUser } from '@/api/admin-users'
    import { listAdminUsers } from '@/api/admin-users'
    import type { ToolStats, UserTokenStats } from '@/api/admin-stats'
    import { fetchAdminTokenStats, fetchToolStats, fetchTokenTimeseries, fetchUserTokenStats } from '@/api/admin-stats'
    import TokenUsageHeatmap from './admin/TokenUsageHeatmap.vue'
    import { showError } from '@/stores/notify'
    import { isInsideOpenPopover } from '@/ui/overlay'

    import GddpSortableTable from '@/ui/GddpSortableTable.vue'
    import SettingSelect from '@/ui/settings/SettingSelect.vue'

    const totalUsers = ref(0)
    const adminCount = ref(0)
    const totalTokens = ref(0)
    const totalCost = ref(0)
    const unpricedBillingRecords = ref(0)

    /** Token 趋势 */
    const trendChartRef = ref<HTMLDivElement | null>(null)
    const trendMeta = ref('加载中...')
    const trendTopModels = ref<Array<{ name: string; tokens: number; requests: number; cost: number }>>([])
    let trendChart: echarts.ECharts | null = null

    const trendModelTableColumns = [
        { key: 'name', label: '模型', sortValue: (row: { name: string }) => row.name },
        { key: 'requests', label: '请求数', align: 'right' as const, sortValue: (row: { requests: number }) => row.requests },
        { key: 'tokens', label: '统计 Token', align: 'right' as const, sortValue: (row: { tokens: number }) => row.tokens },
        { key: 'cost', label: '费用', align: 'right' as const, sortValue: (row: { cost: number }) => row.cost },
    ]

    /**
     * 日历热力图数据。
     *
     * 单独拉一年而不是复用趋势图的 30 天:GitHub 式日历图的价值就在于看长期节奏,
     * 30 天只有 4 列,看不出季节性。后端 days 上限是 365,正好一年。
     */
    const heatmapLabels = ref<string[]>([])
    const heatmapValues = ref<number[]>([])

    /** 单用户查询 */
    const userSelectorRef = ref<HTMLElement | null>(null)
    const userQueryInput = ref('')
    const userQueryRange = ref('30d')
    const userMenuOpen = ref(false)
    const userActiveIndex = ref(0)
    const userQueryMeta = ref('请选择用户')
    const userStats = ref<UserTokenStats | null>(null)
    const allUsers = ref<AdminUser[]>([])

    const recentTableColumns = [
        { key: 'timestamp', label: '时间', sortValue: (row: { timestamp: string }) => timestampSortValue(row.timestamp) },
        { key: 'source', label: '来源', sortValue: (row: { source: string }) => row.source },
        { key: 'model', label: '模型', sortValue: (row: { model: string }) => row.model },
        { key: 'total_tokens', label: 'Token', align: 'right' as const, sortValue: (row: { total_tokens: number }) => row.total_tokens },
        { key: 'cost', label: '费用', align: 'right' as const, sortValue: (row: { cost?: number | null }) => row.cost },
    ]

    const recentRowKey = (row: UserTokenStats['recent'][number], index: number): string => {
        return `${row.timestamp}-${row.model}-${index}`
    }

    const rangeOptions = [
        { value: 'today', label: '今日' },
        { value: '7d', label: '7 天' },
        { value: '30d', label: '30 天' },
        { value: 'all', label: '全部' },
    ]

    /** Tool 观测 */
    const toolChartRef = ref<HTMLDivElement | null>(null)
    const toolSummary = ref({ total_calls: 0, error_rate: 0, avg_latency_ms: 0 })
    const toolMeta = ref('加载中...')
    const failedTools24h = ref(0)
    const topFailedTools = ref<Array<{ name: string; errors: number }>>([])
    let toolChart: echarts.ECharts | null = null

    const filteredUsers = computed(() => {
        const keyword = userQueryInput.value.trim().toLowerCase()

        if (!keyword) {
            return allUsers.value.slice(0, 8)
        }

        return allUsers.value.filter((user) => {
            return [
                String(user.user_id || ''),
                String(user.username || ''),
                String(user.role || ''),
            ].join(' ').toLowerCase().includes(keyword)
        }).slice(0, 8)
    })

    /** 角色友好文案(对齐原版菜单 handle) */
    function roleText(role: string): string {
        return String(role || 'member').toLowerCase() === 'admin' ? '管理员' : '成员'
    }

    onMounted(() => {
        void loadAll()
    })

    /*
     * 主题切换时重建全部图表:echarts canvas 不响应 CSS 令牌,
     * 旧实例配色会滞留;dispose 后按新主题重新 init 是唯一正确路径。
     */
    watch(() => theme.resolved, () => {
        void loadAll()
    })

    onBeforeUnmount(() => {
        trendChart?.dispose()
        toolChart?.dispose()
        document.removeEventListener('click', onPageClick)
    })

    async function loadAll(): Promise<void> {
        try {
            const [users, tokenStats] = await Promise.all([listAdminUsers(), fetchAdminTokenStats()])

            allUsers.value = users
            totalUsers.value = users.length
            adminCount.value = users.filter((user) => String(user.role || '').toLowerCase() === 'admin').length
            totalTokens.value = tokenStats.total_tokens
            totalCost.value = tokenStats.total_cost
            unpricedBillingRecords.value = tokenStats.unpriced_records
        } catch (error) {
            showError(error instanceof Error ? error.message : '加载统计失败')
        }

        void loadTrend()
        void loadHeatmap()
        void loadTools()
    }

    /** 日历热力图:拉一年按天用量 */
    async function loadHeatmap(): Promise<void> {
        try {
            const data = await fetchTokenTimeseries(365)

            heatmapLabels.value = data.labels
            heatmapValues.value = data.series.total_tokens
        } catch {
            // 热力图是补充视图,失败时留空由组件显示「暂无用量数据」,
            // 不弹错误打扰主统计的展示
            heatmapLabels.value = []
            heatmapValues.value = []
        }
    }

    /** Token 趋势图 */
    async function loadTrend(): Promise<void> {
        try {
            const data = await fetchTokenTimeseries(30)

            const trendCost = data.series.cost.reduce((a, b) => a + b, 0)
            const trendUnpriced = data.series.unpriced_records.reduce((a, b) => a + b, 0)

            trendMeta.value = data.series.total_tokens.length
                ? `共 ${formatNumber(data.series.total_tokens.reduce((a, b) => a + b, 0))} 统计 Token · ${data.series.requests.reduce((a, b) => a + b, 0)} 次请求 · ¥${formatMoney(trendCost)}${trendUnpriced ? ` · ${trendUnpriced} 条未计价` : ''}`
                : '暂无数据'
            trendTopModels.value = data.top_models

            await nextTick()

            if (trendChartRef.value) {
                trendChart?.dispose()
                trendChart = echarts.init(trendChartRef.value, echartsTheme())

                trendChart.setOption({
                    
                    backgroundColor: 'transparent',grid: { left: 12, right: 12, top: 28, bottom: 8, containLabel: true },
                    tooltip: { trigger: 'axis', confine: true },
                    legend: { top: 0, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11, color: chartPalette.value.muted } },
                    xAxis: { type: 'category', data: data.labels, axisLine: { lineStyle: { color: chartPalette.value.lineSplit } }, axisLabel: { fontSize: 10, color: chartPalette.value.muted } },
                    yAxis: { type: 'value', splitLine: { lineStyle: { color: chartPalette.value.lineSplit } }, axisLabel: { fontSize: 10, color: chartPalette.value.muted } },
                    series: [
                        { name: '输入', type: 'line', smooth: true, showSymbol: false, data: data.series.input_tokens, lineStyle: { width: 2, color: '#8b95a7' }, itemStyle: { color: '#8b95a7' } },
                        { name: '输出', type: 'line', smooth: true, showSymbol: false, data: data.series.output_tokens, lineStyle: { width: 2, color: '#4f46e5' }, itemStyle: { color: '#4f46e5' } },
                        { name: '总', type: 'line', smooth: true, showSymbol: false, data: data.series.total_tokens, lineStyle: { width: 2, color: chartPalette.value.text }, itemStyle: { color: chartPalette.value.text } },
                    ],
                })
            }
        } catch (error) {
            trendMeta.value = '加载失败'
            showError(error instanceof Error ? error.message : '加载趋势失败')
        }
    }

    /** 单用户查询 */
    function onPageClick(event: MouseEvent): void {
        const target = event.target as Node | null

        // 点击打开中的 GDDP 下拉菜单(Teleport 到 body)不算外部点击,
        // 否则在模型下拉里选选项时整个用户选择面板被误关
        if (target && isInsideOpenPopover(target)) {
            return
        }

        if (userSelectorRef.value && !userSelectorRef.value.contains(event.target as Node)) {
            userMenuOpen.value = false
        }
    }

    function openUserMenu(): void {
        userMenuOpen.value = true
        userActiveIndex.value = 0
        document.addEventListener('click', onPageClick)
    }

    /** 用户选择器键盘导航(对齐原版 papi-scope bindSelector keydown) */
    function onUserKeydown(event: KeyboardEvent): void {
        const rows = filteredUsers.value

        if (event.key === 'Escape') {
            event.preventDefault()
            userMenuOpen.value = false

            return
        }

        if (event.key === 'ArrowDown') {
            event.preventDefault()
            userActiveIndex.value = (userActiveIndex.value + 1) % Math.max(rows.length, 1)

            return
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault()
            userActiveIndex.value = (userActiveIndex.value - 1 + Math.max(rows.length, 1)) % Math.max(rows.length, 1)

            return
        }

        if (event.key === 'Enter') {
            event.preventDefault()
            const user = rows[userActiveIndex.value]

            if (user) {
                pickUser(user)
            } else if (!userMenuOpen.value) {
                void submitUserQuery()
            }
        }
    }

    /** 选中用户:填入 user_id(后端按 user_id 查,对齐原版 selectAdminUserTokenUser) */
    function pickUser(user: AdminUser): void {
        userQueryInput.value = String(user.user_id || user.username || '')
        userMenuOpen.value = false
        void submitUserQuery()
    }

    function clearUserQuery(): void {
        userQueryInput.value = ''
        userStats.value = null
        userQueryMeta.value = '请选择用户'
    }

    async function submitUserQuery(): Promise<void> {
        const userId = userQueryInput.value.trim()

        if (!userId) {
            userQueryMeta.value = '请先输入用户 ID'

            return
        }

        userQueryMeta.value = '查询中...'
        userMenuOpen.value = false

        try {
            const stats = await fetchUserTokenStats(userId, userQueryRange.value)

            userStats.value = stats
            userQueryMeta.value = `${userId} · ${stats.matched_logs} 条记录`
        } catch (error) {
            userStats.value = null
            userQueryMeta.value = '查询失败'
            showError(error instanceof Error ? error.message : '查询失败')
        }
    }

    /** 切换统计范围后自动重查当前用户:否则选完范围看似无效果,需再手点查询 */
    watch(userQueryRange, () => {
        if (userQueryInput.value.trim() && userStats.value) {
            void submitUserQuery()
        }
    })

    /** Tool 观测图 */
    async function loadTools(): Promise<void> {
        try {
            const data: ToolStats = await fetchToolStats(30)

            toolSummary.value = {
                total_calls: data.summary.total_calls,
                error_rate: data.summary.error_rate,
                avg_latency_ms: data.summary.avg_latency_ms,
            }
            toolMeta.value = data.summary.total_calls
                ? `${data.summary.total_calls} 次调用 · 成功率 ${(100 - data.summary.error_rate).toFixed(1)}%`
                : '暂无数据'
            failedTools24h.value = data.top_failed_tools_24h.reduce((sum, row) => sum + row.errors, 0)
            topFailedTools.value = data.top_failed_tools_24h.map((row) => ({ name: row.name, errors: row.errors }))

            await nextTick()

            if (toolChartRef.value) {
                toolChart?.dispose()
                toolChart = echarts.init(toolChartRef.value, echartsTheme())

                toolChart.setOption({
                    
                    backgroundColor: 'transparent',grid: { left: 12, right: 12, top: 28, bottom: 8, containLabel: true },
                    tooltip: { trigger: 'axis', confine: true },
                    legend: { top: 0, itemWidth: 10, itemHeight: 10, textStyle: { fontSize: 11, color: chartPalette.value.muted } },
                    xAxis: { type: 'category', data: data.labels, axisLine: { lineStyle: { color: chartPalette.value.lineSplit } }, axisLabel: { fontSize: 10, color: chartPalette.value.muted } },
                    yAxis: { type: 'value', splitLine: { lineStyle: { color: chartPalette.value.lineSplit } }, axisLabel: { fontSize: 10, color: chartPalette.value.muted } },
                    series: [
                        { name: '调用', type: 'bar', barMaxWidth: 14, data: data.series.map((row) => row.calls), itemStyle: { color: chartPalette.value.text, borderRadius: [3, 3, 0, 0] } },
                        { name: '错误', type: 'bar', barMaxWidth: 14, data: data.series.map((row) => row.errors), itemStyle: { color: '#e0a0a0', borderRadius: [3, 3, 0, 0] } },
                    ],
                })
            }
        } catch (error) {
            showError(error instanceof Error ? error.message : '加载工具统计失败')
        }
    }

    /** 时间格式化 */
    function formatDateTime(raw: string): string {
        if (!raw) {
            return '-'
        }

        const ms = /^\d+$/.test(raw) ? (Number(raw) > 1000000000000 ? Number(raw) : Number(raw) * 1000) : Date.parse(raw)

        try {
            return new Date(ms).toLocaleString()
        } catch {
            return raw
        }
    }

    function formatNumber(value: number | undefined): string {
        const num = Number(value || 0)

        return Number.isFinite(num) ? num.toLocaleString() : '-'
    }

    function timestampSortValue(raw: string): number {
        if (!raw) {
            return 0
        }

        const numeric = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw)

        if (!Number.isFinite(numeric)) {
            return 0
        }

        return numeric < 1000000000000 ? numeric * 1000 : numeric
    }

    function formatMoney(value: number | undefined): string {
        const num = Number(value || 0)

        return Number.isFinite(num)
            ? num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : '-'
    }
</script>

<style scoped>
    .admin-stats-panel {
        display: flex;
        flex-direction: column;
        gap: 16px;
    }

    .admin-token-trend-card {
        border: 1px solid var(--color-border);
        border-radius: 10px;
        background: var(--color-bg-elevated);
        padding: 16px;
    }

    .admin-token-trend-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 12px;
    }

    .admin-token-trend-head h4 {
        margin: 0;
        font-size: 13.5px;
        font-weight: 650;
        color: var(--color-text-primary);
    }

    .admin-token-trend-meta {
        font-size: 11.5px;
        color: var(--color-text-secondary);
    }

    .admin-token-trend-chart {
        width: 100%;
        height: 220px;
        /*
         * 覆盖 legacy 全局的白色渐变底(style.css: linear-gradient(#fbfdff→#ffffff)):
         * 画布 backgroundColor 为 transparent,不覆盖时暗色模式下透出白色渐变。
         * 直接露出卡片令牌底色,明暗主题自适应。
         */
        background: transparent;
    }

    .admin-token-trend-top {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 10px;
    }

    .trend-top-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 3px 10px;
        border: 1px solid var(--color-border);
        border-radius: 999px;
        background: var(--color-bg-sunken);
        font-size: 11.5px;
        color: var(--color-text-secondary);
        max-width: 220px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .trend-top-chip-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .trend-top-chip b {
        flex: none;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }

    .trend-top-chip.danger {
        border-color: var(--color-danger-border);
        color: var(--color-danger-text);
    }

    .trend-top-chip.danger b {
        color: var(--color-danger-text);
    }

    /* 单用户查询 */
    .admin-user-token-query {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 14px;
    }

    .admin-user-token-selector {
        position: relative;
        flex: 1;
        max-width: 260px;
    }

    .admin-user-token-selector .input-modern {
        padding-right: 32px;
    }

    .admin-user-token-clear {
        position: absolute;
        right: 6px;
        top: 50%;
        transform: translateY(-50%);
        width: 22px;
        height: 22px;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: var(--color-text-secondary);
        cursor: pointer;
    }

    .admin-user-token-clear:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
    }

    .admin-user-token-menu {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        right: 0;
        z-index: 60;
        max-height: 220px;
        overflow-y: auto;
        padding: 4px;
        border: 1px solid var(--color-border);
        border-radius: 8px;
        background: var(--color-bg-elevated);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.10);
    }

    .admin-user-token-menu button {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 8px 10px;
        border: none;
        border-radius: 6px;
        background: transparent;
        font-size: 12.5px;
        color: var(--color-text-secondary);
        text-align: left;
        cursor: pointer;
    }

    .admin-user-token-avatar {
        flex: none;
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        background: var(--color-bg-hover);
        color: var(--color-text-secondary);
        font-size: 11px;
        overflow: hidden;
    }

    .admin-user-token-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }

    .admin-user-token-meta {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 1px;
    }

    .admin-user-token-name {
        font-size: 12.5px;
        font-weight: 550;
        color: var(--color-text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .admin-user-token-handle {
        font-size: 11px;
        color: var(--color-text-secondary);
        font-variant-numeric: tabular-nums;
    }

    .admin-user-token-menu button:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
    }

    .admin-user-token-menu button.is-active {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
    }

    .admin-user-token-menu button span {
        color: var(--color-text-secondary);
        font-size: 11px;
    }

    .admin-user-token-summary-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 10px;
        margin-bottom: 14px;
    }

    .admin-user-token-recent-wrap {
        max-height: 320px;
        margin-top: 2px;
    }

    .admin-model-usage-wrap {
        margin-top: 12px;
    }

    .admin-stats-table :deep(.gddp-table) {
        min-width: 520px;
    }

    .admin-recent-table :deep(.gddp-table) {
        min-width: 640px;
    }

    .admin-table-name {
        display: block;
        max-width: 360px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* Top Providers / Top Models(对齐原版 trend-block) */
    .admin-user-token-top-blocks {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
        margin-top: 14px;
    }

    .admin-user-token-top-block {
        border: 1px solid var(--color-border);
        border-radius: 8px;
        padding: 10px 12px;
        min-width: 0;
    }

    .admin-user-token-top-title {
        font-size: 11.5px;
        font-weight: 650;
        color: var(--color-text-secondary);
        margin-bottom: 6px;
    }

    .admin-user-token-top-rows {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }

    .admin-user-token-top-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 12px;
        color: var(--color-text-secondary);
        min-width: 0;
    }

    .admin-user-token-top-row span:first-child {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .admin-user-token-top-row .mono {
        flex: none;
        color: var(--color-text-primary);
        font-variant-numeric: tabular-nums;
    }

    .admin-user-token-top-empty {
        font-size: 12px;
        color: var(--color-text-secondary);
    }

    /* Tool 观测 */
    .admin-tool-stats-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 12px;
    }
</style>
