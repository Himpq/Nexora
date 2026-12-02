<!--
    SubagentPanel.vue — 子代理只读进度面板

    职责:
      - 列表视图:列出当前会话派发过的全部子代理(含已完成的)
      - 详情视图:展示单个子代理的对话进度
      - 纯观察视图:不提供任何操作入口(不能发消息、不能批准权限、不能中断)

    布局:
      作为 .app-container 的 flex 兄弟节点常驻,宽度从 0 过渡到 --subagent-panel-width,
      main-content 的 flex:1 1 0 自动让位,聊天区被挤压而不是被覆盖。
      左侧分界线可拖拽调整宽度,松手后写入用户偏好。

    复用:
      - 消息渲染复用 MessageItem(与主聊天完全同一套渲染,含工具链/思考块)
      - 触底跟随复用 useBottomFollow
      - 按钮复用 ui/Button
-->
<template>
    <aside
        class="subagent-dock"
        :class="{ 'is-open': open, 'is-resizing': dragging }"
        aria-label="子代理进度"
        :aria-hidden="!open"
    >
        <!-- 分界线:拖拽调整面板宽度 -->
        <div
            class="subagent-dock-splitter"
            role="separator"
            aria-orientation="vertical"
            aria-label="调整子代理面板宽度"
            @pointerdown="handleSplitterDown"
        ></div>

        <div class="subagent-dock-inner">
            <div class="subagent-dock-header">
                <div class="subagent-dock-heading">
                    <!-- 返回列表:仅详情视图显示 -->
                    <button
                        v-if="isDetail"
                        type="button"
                        class="subagent-dock-back"
                        title="返回子代理列表"
                        aria-label="返回子代理列表"
                        @click="handleBack"
                    >
                        <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
                    </button>
                    <i v-else class="fa-solid fa-robot subagent-dock-icon" aria-hidden="true"></i>

                    <span class="subagent-dock-title" :title="title">{{ title }}</span>

                    <!-- 详情视图:归属信息并入标题行 -->
                    <span v-if="isDetail && meta" class="subagent-dock-subtitle" :title="subtitleText">
                        {{ subtitleText }}
                    </span>
                </div>
                <div class="subagent-dock-actions">
                    <Button
                        variant="quiet"
                        size="icon"
                        title="关闭"
                        aria-label="关闭"
                        icon="fa-solid fa-xmark"
                        @click="handleClose"
                    />
                </div>
            </div>

            <!-- 列表视图 -->
            <div v-if="!isDetail" class="subagent-dock-body">
                <div v-if="!items.length" class="subagent-dock-state">当前会话还没有派发子代理</div>

                <button
                    v-for="item in items"
                    v-else
                    :key="item.conversationId"
                    type="button"
                    class="subagent-dock-item"
                    :title="item.role || item.name"
                    @click="handleOpenItem(item)"
                >
                    <span class="subagent-dock-item-main">
                        <span class="subagent-dock-item-name">{{ item.name }}</span>
                        <span v-if="item.role" class="subagent-dock-item-role">{{ item.role }}</span>
                    </span>
                    <span class="subagent-dock-item-state" :class="{ 'is-running': item.running }">
                        <i
                            class="fa-solid"
                            :class="item.running ? 'fa-circle-notch fa-spin' : 'fa-check'"
                            aria-hidden="true"
                        ></i>
                        <span>{{ item.running ? '执行中' : '已完成' }}</span>
                    </span>
                </button>
            </div>

            <!-- 详情视图 -->
            <div v-else ref="bodyRef" class="subagent-dock-body is-detail" @scroll="handleScroll">
                <div v-if="panel.loading && !panel.snapshot" class="subagent-dock-state">加载中…</div>
                <div v-else-if="panel.error" class="subagent-dock-state is-error">{{ panel.error }}</div>
                <div v-else-if="!messages.length" class="subagent-dock-state">子代理还没有产生对话内容</div>

                <!-- 消息渲染与主聊天同一套组件;readonly 去掉编辑/删除/分支等操作入口 -->
                <MessageItem
                    v-for="message in messages"
                    v-else
                    :key="message.index"
                    :message="message"
                    :streaming="false"
                    :readonly="true"
                    :nexoracode="true"
                    :conversation-id="panel.conversationId"
                    :auto-expand-tool-calls="true"
                />
            </div>
        </div>
    </aside>
</template>

<script setup lang="ts">
    import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

    import MessageItem from '../MessageItem.vue'
    import Button from '@/ui/Button.vue'

    import { useBottomFollow } from '@/composables/useBottomFollow'
    import { useSplitResize } from '@/composables/useSplitResize'
    import { SUBAGENT_PANEL_WIDTH_BOUNDS } from '@/composables/useSubagentPanelWidth'
    import {
        applySubagentPanelWidth,
        backToSubagentList,
        closeSubagentPanel,
        commitSubagentPanelWidth,
        openSubagentDetail,
        reloadSubagentDetail,
        reloadSubagentList,
        subagentPanel as panel,
        type SubagentListItem,
    } from '@/ui/subagentPanel'

    /** 面板开合由 subagentPanel.open 驱动(常驻挤压,不参与浮层协调器) */
    const open = computed(() => panel.open)

    const isDetail = computed(() => panel.view === 'detail')

    const items = computed(() => panel.items)

    const meta = computed(() => panel.snapshot?.meta || null)

    /** 面板标题:列表视图固定文案;详情视图用子代理名称 */
    const title = computed(() => {
        if (!isDetail.value) {
            return '子代理'
        }

        const name = String(panel.name || '').trim()

        if (name) {
            return name
        }

        return String(panel.snapshot?.title || '').trim() || '子代理'
    })

    /** 标题行的归属信息:任务摘要 + 归属会话 */
    const subtitleText = computed(() => {
        const role = String(meta.value?.role || '').trim()
        const parentId = String(meta.value?.parent_conversation_id || '').trim()
        const parts: string[] = []

        if (role) {
            parts.push(role)
        }

        if (parentId) {
            parts.push(`归属 ${parentId}`)
        }

        return parts.join(' · ')
    })

    /** 详情消息:过滤注入用的 system 消息 */
    const messages = computed(() => {
        const list = panel.snapshot?.messages || []

        return list.filter((message) => String(message.role || '') !== 'system')
    })

    const bodyRef = ref<HTMLElement | null>(null)
    const { following, syncWithScroll, followNow } = useBottomFollow()

    /**
     * 拖拽分界线调整宽度:拖拽中直写 CSS 变量(不经过响应式重渲染),
     * 松手时提交到状态并持久化。
     */
    const { dragging, start: startSplit } = useSplitResize({
        getWidth: () => panel.width,
        applyWidth: (width: number) => applySubagentPanelWidth(width),
        commitWidth: (width: number) => commitSubagentPanelWidth(width),
        min: SUBAGENT_PANEL_WIDTH_BOUNDS.min,
        max: SUBAGENT_PANEL_WIDTH_BOUNDS.max,
    })

    function handleSplitterDown(event: PointerEvent): void {
        startSplit(event)
    }

    function handleScroll(): void {
        if (bodyRef.value) {
            syncWithScroll(bodyRef.value)
        }
    }

    function handleBack(): void {
        void backToSubagentList()
    }

    function handleOpenItem(item: SubagentListItem): void {
        void openSubagentDetail(panel.parentConversationId, item.conversationId, item.name)
    }

    function handleClose(): void {
        closeSubagentPanel()
    }

    /**
     * 触底自动跟随:子代理内容变化后,若用户仍在底部附近则滚到底。
     * 与主聊天一致 —— 用户上滑离开底部即暂停,回到底部附近自动恢复。
     */
    watch(
        () => messages.value.length,
        async () => {
            if (!isDetail.value) {
                return
            }

            await nextTick()

            if (bodyRef.value && following.value) {
                followNow(bodyRef.value)
            }
        },
    )

    /** 进入详情视图时直接落到底部(最新进度) */
    watch(
        () => panel.conversationId,
        async (cid) => {
            if (!cid || !isDetail.value) {
                return
            }

            await nextTick()

            if (bodyRef.value) {
                followNow(bodyRef.value)
            }
        },
        { immediate: true },
    )

    /**
     * 面板宽度:拖拽中由分界线直写,其余情况由 width 变化驱动。
     * 主区右侧的固定定位元素不需要额外偏移 —— .main-content 带 transform,
     * 本身就是 fixed 的包含块,主区被挤压时它们自动跟随。
     */
    watch(
        () => panel.width,
        (width) => applySubagentPanelWidth(width),
        { immediate: true },
    )

    /**
     * 面板自动刷新。
     *
     * 详情视图:拉该子代理的快照,内容随执行实时增长;子代理完成后停止。
     * 列表视图:拉子代理列表,状态(执行中/已完成)会自行变化,所以一直轮询;
     *           列表里全部子代理都已完成时也停止,避免空转。
     */
    const POLL_INTERVAL_MS = 2000
    let pollTimer: number | null = null

    /** 当前查看的子代理是否已完成(列表项标记 finished) */
    const detailFinished = computed(() => {
        const item = items.value.find((entry) => entry.conversationId === panel.conversationId)

        return !!item && !item.running
    })

    /** 列表视图是否还有未完成的子代理(没有子代理时也算静止) */
    const listHasRunning = computed(() => items.value.some((item) => item.running))

    function stopPolling(): void {
        if (pollTimer !== null) {
            window.clearInterval(pollTimer)
            pollTimer = null
        }
    }

    /** 当前视图是否还需要继续轮询 */
    function shouldPoll(): boolean {
        if (!panel.open) {
            return false
        }

        if (!isDetail.value) {
            return listHasRunning.value
        }

        return !!panel.conversationId && !detailFinished.value
    }

    function startPolling(): void {
        stopPolling()

        if (!shouldPoll()) {
            return
        }

        pollTimer = window.setInterval(() => {
            if (isDetail.value) {
                void reloadSubagentDetail()
                return
            }

            void reloadSubagentList()
        }, POLL_INTERVAL_MS)
    }

    watch(
        () => [panel.open, panel.view, panel.conversationId, detailFinished.value, listHasRunning.value] as const,
        () => startPolling(),
        { immediate: true },
    )

    onBeforeUnmount(() => stopPolling())
</script>

<style scoped>
    /*
     * 常驻挤压布局:作为 .app-container 的 flex 兄弟节点,宽度从 0 过渡到变量值,
     * main-content 的 flex:1 1 0 自动让位,聊天区被挤压而不是被覆盖。
     */
    .subagent-dock {
        position: relative;
        flex: 0 0 0;
        width: 0;
        min-width: 0;
        height: 100%;
        overflow: hidden;
        background: var(--color-bg-elevated);
        transition: flex-basis 0.26s cubic-bezier(0.16, 1, 0.3, 1), width 0.26s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .subagent-dock.is-open {
        flex-basis: var(--subagent-panel-width);
        width: var(--subagent-panel-width);
    }

    /* 拖拽中禁用过渡,否则宽度跟不上指针 */
    .subagent-dock.is-resizing {
        transition: none;
    }

    /* 分界线:落在面板左边缘,可左右拖拽 */
    .subagent-dock-splitter {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        z-index: 2;
        width: 5px;
        cursor: col-resize;
        background: transparent;
        transition: background-color 0.15s ease;
    }

    .subagent-dock-splitter:hover,
    .subagent-dock.is-resizing .subagent-dock-splitter {
        background: rgba(37, 99, 235, 0.28);
    }

    /* 内层固定宽度跟随变量:外层宽度归零时不挤压内容布局 */
    .subagent-dock-inner {
        display: flex;
        width: var(--subagent-panel-width);
        max-width: 100%;
        height: 100%;
        flex-direction: column;
        border-left: 1px solid var(--border-light);
    }

    .subagent-dock-header {
        display: flex;
        flex-shrink: 0;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        padding: 12px 12px 10px;
        border-bottom: 1px solid var(--border-light);
    }

    .subagent-dock-heading {
        display: flex;
        min-width: 0;
        flex: 1;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
    }

    .subagent-dock-icon {
        flex-shrink: 0;
        color: var(--color-text-secondary);
        font-size: 11px;
    }

    .subagent-dock-back {
        display: inline-flex;
        width: 22px;
        height: 22px;
        flex-shrink: 0;
        align-items: center;
        justify-content: center;
        border: 0;
        border-radius: 5px;
        background: none;
        color: var(--color-text-secondary);
        font-size: 11px;
        cursor: pointer;
        transition: background-color 0.15s ease, color 0.15s ease;
    }

    .subagent-dock-back:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
    }

    .subagent-dock-title {
        overflow: hidden;
        color: var(--color-text-primary);
        font-size: 14px;
        font-weight: 600;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* 归属信息并入标题行:弱化字号,与标题同一行换行显示 */
    .subagent-dock-subtitle {
        width: 100%;
        overflow: hidden;
        color: var(--color-text-secondary);
        font-size: 11px;
        line-height: 1.45;
        text-overflow: ellipsis;
        white-space: nowrap;
        opacity: 0.8;
    }

    .subagent-dock-actions {
        display: inline-flex;
        flex-shrink: 0;
        align-items: center;
        gap: 2px;
    }

    .subagent-dock-body {
        flex: 1;
        min-height: 0;
        padding: 8px 12px 24px;
        overflow-y: auto;
        overscroll-behavior: contain;
    }

    .subagent-dock-state {
        padding: 22px 0;
        color: var(--color-text-secondary);
        font-size: 12px;
        text-align: center;
    }

    .subagent-dock-state.is-error {
        color: #dc2626;
    }

    /* ===== 列表视图:子代理条目 ===== */
    .subagent-dock-item {
        display: flex;
        width: 100%;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 8px;
        border: 0;
        border-bottom: 1px solid var(--color-border);
        background: transparent;
        text-align: left;
        cursor: pointer;
        transition: background-color 0.15s ease;
    }

    .subagent-dock-item:hover {
        background: var(--color-bg-hover);
    }

    .subagent-dock-item-main {
        display: flex;
        min-width: 0;
        flex: 1;
        flex-direction: column;
        gap: 2px;
    }

    .subagent-dock-item-name {
        overflow: hidden;
        color: var(--color-text-primary);
        font-size: 13px;
        font-weight: 600;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .subagent-dock-item-role {
        overflow: hidden;
        color: var(--color-text-secondary);
        font-size: 11px;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .subagent-dock-item-state {
        display: inline-flex;
        flex-shrink: 0;
        align-items: center;
        gap: 4px;
        color: var(--color-text-secondary);
        font-size: 11px;
        opacity: 0.8;
    }

    .subagent-dock-item-state.is-running {
        color: #2563eb;
        opacity: 1;
    }

    /* ===== 详情视图:子代理消息字号整体小一档 ===== */
    .subagent-dock-body.is-detail :deep(.message-content) {
        font-size: 12px;
    }

    .subagent-dock-body.is-detail :deep(.message-bubble) {
        font-size: 12px;
        line-height: 1.6;
    }

    .subagent-dock-body.is-detail :deep(.content-body) {
        font-size: 12px;
        line-height: 1.6;
    }

    .subagent-dock-body.is-detail :deep(.tool-name.execution-flow-title),
    .subagent-dock-body.is-detail :deep(.thinking-title.execution-flow-title) {
        font-size: 11.5px;
    }

    .subagent-dock-body.is-detail :deep(.tool-output) {
        font-size: 11px;
    }

    .subagent-dock-body.is-detail :deep(.model-badge) {
        font-size: 10px;
    }

    .subagent-dock-body.is-detail :deep(.message) {
        gap: 4px;
    }
</style>
