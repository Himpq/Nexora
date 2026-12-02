<!--
    MessageItem.vue — 单条消息(逐像素复刻原版消息结构)

    结构(与原版 chat_messages.js appendMessage 一致):
      .message.user|.assistant > .message-content
        > user: .message-bubble(markdown) + .msg-actions(编辑/复制/删除)
        > assistant: model-badge + 内容分段顺序渲染(思考块/正文按输出时序交错)
                     + .msg-actions(复制/重答/分支/版本切换)

    思考块策略(对齐原版 chat_render.js):
      正在输出的思考块自动展开,思考结束自动收起;用户手动切换过的块不被自动策略覆盖。

    渲染实现可替换(markdown 统一走 MarkdownView),class 结构与原版一致。
-->

<template>
    <div
        class="message"
        :class="[message.role, { pending: message.pending, 'output-finished': message.outputFinished, 'stream-caret-active': streamCaretActive }]"
        :data-index="message.index"
    >
        <div class="message-content">
            <template v-if="message.role === 'user'">
                <!-- 内联编辑(对齐原版 toggleEditUserPrompt:气泡变 textarea,Enter 保存重答) -->
                <div v-if="editing" class="message-bubble">
                    <textarea
                        ref="editInputRef"
                        class="user-prompt-inline-editor"
                        :value="editDraft"
                        rows="3"
                        @input="editDraft = ($event.target as HTMLTextAreaElement).value"
                        @keydown="handleEditKeydown"
                    ></textarea>
                    <div class="user-prompt-inline-hint">Enter 保存并重答,Shift+Enter 换行,Esc 取消</div>
                </div>

                <div v-else-if="message.content" class="message-bubble">
                    <MarkdownView
                        :content="message.content"
                        raw-html-mode="escape"
                        @knowledge-reference="handleKnowledgeReference"
                    />
                </div>

                <!-- 附件(对齐原版 appendUserAttachments:图片缩略图可点击查看大图,文件为胶囊) -->
                <div v-if="!editing && attachments.length" class="message-attachments" :class="{ 'file-list': !hasImageAttachments }">
                    <button
                        v-for="att in imageAttachments"
                        :key="att.url"
                        type="button"
                        class="message-attachment image"
                        :title="att.name || 'image'"
                        @click="emit('open-image', att.url)"
                    >
                        <img loading="lazy" :src="att.url" :alt="att.name || 'image'">
                    </button>

                    <div
                        v-for="att in fileAttachments"
                        :key="att.url || att.local_path || att.name"
                        class="message-attachment file"
                        :title="attachmentTitle(att)"
                    >
                        <i :class="attachmentIconClass(att)" aria-hidden="true"></i>
                        <span class="name">{{ att.name || 'attachment' }}</span>
                        <span v-if="formatFileSize(att.size)" class="meta">{{ formatFileSize(att.size) }}</span>
                    </div>
                </div>

                <div class="msg-actions">
                    <button
                        v-if="isLastUserMessage && !readonly && !nexoracode"
                        class="btn-action"
                        :title="editing ? '保存修改' : '编辑提示词'"
                        @click="handleEditClick"
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M12 20h9"></path>
                            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"></path>
                        </svg>
                    </button>
                    <button class="btn-action" title="复制消息" @click="handleCopy">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                    </button>
                    <button v-if="!readonly && !nexoracode" class="btn-action btn-del" title="删除" @click="handleDelete">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
                        </svg>
                    </button>
                </div>
            </template>

            <template v-else>
                <!-- model badge(对齐原版:有 token 数据展开显示 I/O,无数据折叠为模型名,点击切换) -->
                <div
                    v-if="badgeText"
                    class="model-badge"
                    :class="{ collapsed: !badgeExpanded || !hasBadgeDetails }"
                    :title="badgeTitle"
                    @click="badgeExpanded = !badgeExpanded"
                >
                    {{ badgeExpanded && hasBadgeDetails ? badgeFullText : (nexoracode ? badgeCompactText : badgeText) }}
                </div>

                <!-- 知识 diff 伪工具：挂在 assistant 首位，复用 tool-usage execution-flow 形态，避免独立 banner 时有时无 -->
                <template v-if="message.role === 'assistant' && knowledgeDiffs.length">
                    <div
                        v-for="(diff, diffIndex) in knowledgeDiffs"
                        :key="`knowledge-diff-${diffIndex}-${diff.scope}`"
                        class="tool-usage execution-flow-item has-output expanded knowledge-diff-tool"
                        :data-flow-kind="diff.scope === 'workspace' ? 'knowledge' : 'knowledge'"
                    >
                        <div class="tool-badge execution-flow-header">
                            <span class="execution-flow-node" aria-hidden="true">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>
                            </span>
                            <span class="execution-flow-main">
                                <span class="tool-name execution-flow-title">{{ diff.title }}</span>
                            </span>
                            <span class="tool-status execution-flow-summary">{{ diff.summary }}</span>
                        </div>
                        <div class="tool-output">
                            <div v-for="row in diff.rows" :key="`${row.kind}-${row.title}`" class="knowledge-diff-row" :class="row.kind">
                                <span class="knowledge-diff-sign">{{ row.kind === 'added' ? '+' : '-' }}</span>
                                <span>{{ row.title }}</span>
                            </div>
                        </div>
                    </div>
                </template>

                <!--
                    内容分段顺序渲染(思考/正文/工具链按输出时序交错):
                    思考行与工具行共用执行流程时间线形态;
                    思考默认收起,流式输出时标题显示「思考中:末段字符滚动窗口」,点击展开完整内容;
                    工具行为时间线节点 + 中文动作标题。

                    生成结束后,最终回复之前的全部内容(思考/工具/过程正文)由
                    process-collapsed 类统一收起,只留最终回复平铺。
                -->
                <button
                    v-if="hasProcessSection"
                    type="button"
                    class="process-section-toggle"
                    :class="{ expanded: processSectionExpanded }"
                    :aria-expanded="processSectionExpanded"
                    @click="toggleProcessSection"
                >
                    <span class="process-section-node" aria-hidden="true"></span>
                    <span class="process-section-label">{{ processSectionExpanded ? '收起过程' : '已折叠过程' }}</span>
                    <span v-if="processSectionSummary" class="process-section-summary">{{ processSectionSummary }}</span>
                    <i class="fa-solid fa-chevron-right process-section-chevron" aria-hidden="true"></i>
                </button>

                <!--
                    过程区:折叠容器只包过程项。
                    最终回复必须渲染在容器之外 —— 容器收起时 grid-template-rows: 0fr
                    会把内部所有内容压成 0 高度,若最终回复也在里面会一并消失。
                -->
                <div
                    class="process-section-body"
                    :class="{ 'is-collapsed': hasProcessSection && !processSectionExpanded }"
                >
                    <div class="process-section-inner">
                        <MessageRenderItem
                            v-for="item in processItems"
                            :key="`${item.kind}-${item.sourceIndex}`"
                            :item="item"
                        />
                    </div>
                </div>

                <!-- 最终回复:容器外,永不随过程区折叠 -->
                <MessageRenderItem
                    v-for="item in finalItems"
                    :key="`${item.kind}-${item.sourceIndex}`"
                    :item="item"
                />

                <!--
                    操作栏(对齐原版:助手消息无条件提供重答/分支,不依赖正文存在,
                    思考阶段被终止的回复同样可重答;生成中隐藏整条操作栏)
                -->
                <div v-if="!streaming" class="msg-actions">
                    <!-- 版本切换器(对齐原版 buildVersionNavigation:多版本时显示 prev/next + 计数);只读模式隐藏 -->
                    <div v-if="versionNav.total > 1 && !readonly && !nexoracode" class="version-switcher">
                        <button
                            class="btn-ver"
                            :title="'上一版本'"
                            :disabled="versionNav.prevIndex === null"
                            @click="handleSwitchVersion(versionNav.prevIndex)"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                                <polyline points="15 18 9 12 15 6"></polyline>
                            </svg>
                        </button>
                        <span>{{ versionNav.current }} / {{ versionNav.total }}</span>
                        <button
                            class="btn-ver"
                            :title="'下一版本'"
                            :disabled="versionNav.nextIndex === null"
                            @click="handleSwitchVersion(versionNav.nextIndex)"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                                <polyline points="9 18 15 12 9 6"></polyline>
                            </svg>
                        </button>
                    </div>
                    <button v-if="message.content" class="btn-action" title="复制消息" @click="handleCopy">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                    </button>
                    <button v-if="!readonly && !nexoracode" class="btn-action" title="重新回答" @click="emit('regenerate', message)">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="23 4 23 10 17 10"></polyline>
                            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
                        </svg>
                    </button>
                    <button v-if="!readonly && !nexoracode" class="btn-action" title="从这里创建分支" @click="handleFork">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="6" cy="4" r="2"></circle>
                            <circle cx="18" cy="8" r="2"></circle>
                            <circle cx="6" cy="20" r="2"></circle>
                            <path d="M6 6v12"></path>
                            <path d="M8 10h4a6 6 0 0 0 6-6"></path>
                        </svg>
                    </button>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
    import { computed, provide, ref, watch } from 'vue'

    import type { ChatMessage } from '@/api/conversations'
    import type { MessageSegment } from '@/stream/messageSegments'
    import type { KnowledgeReference } from '@/stream/knowledgeReferences'
    import { readSubagentConversationIdFromResult, readSubagentNameFromResult } from '@/api/subagent'
    import { openSubagentDetail } from '@/ui/subagentPanel'
    import {
        buildChineseToolAction,
        buildMapResultMarkdown,
        getToolExecutionFlowKind,
        isMapToolName,
        stripMapSceneSection,
    } from '@/stream/toolFlow'
    import {
        buildStreamingDraftCall,
        isDraftToolName,
        resolveDraftCallResult,
    } from '@/stream/draftCall'
    import {
        isExaWebSearchToolName,
        readExaImageGallery,
        readExaImageGalleryFromResult,
        stripExaImageMarkdown,
        type ExaImageGalleryData,
    } from '@/stream/exaMedia'
    import {
        readGeneratedImageGallery,
        type GeneratedImageGalleryData,
    } from '@/stream/generatedImage'
    import type { QuestionPayload } from '@/stream/questionCard'
    import { buildQuestionCardId, readQuestionLock, writeQuestionLock } from '@/stream/questionCard'
    import { ensureNexoraMapRendererAssets } from '@/stream/mapRenderer'
    import { showToast } from '@/stores/notify'
    import type { ContextCompressionStep } from '@/stream/contextCompression'
    import { parseContextCompressionStep, resolveActiveContextCompressionStep } from '@/stream/contextCompression'
    import type { ContextInjectionStep } from '@/stream/contextInjection'
    import { parseContextInjectionStep, resolveActiveContextInjectionStep } from '@/stream/contextInjection'
    import { hasAnyIo, readMessageIoTokens } from '@/stream/tokenBudget'
    import {
        buildProcessSectionSummary,
        resolveProcessFoldBoundaryIndex,
        resolveProcessItemIndexes,
        type ProcessFoldItem,
    } from '@/stream/processFold'
    import { resolveStreamCaretIndex } from '@/stream/streamCaret'
    import {
        MESSAGE_ITEM_RENDER_KEY,
        type MessageItemRenderContext,
        type RenderItem,
        type TextRenderItem,
        type ToolRenderItem,
        type QuestionRenderItem,
    } from './messageItemRenderContext'

    import MarkdownView from './MarkdownView.vue'
    import MessageRenderItem from './MessageRenderItem.vue'

    import type { ConversationContextEvent } from '@/api/conversations'

    const props = withDefaults(defineProps<{
        message: ChatMessage
        streaming?: boolean
        /** 是否按流状态自动展开正在执行和最新工具结果。 */
        autoExpandToolCalls?: boolean
        modelName?: string
        /** NexoraCode 保留本地耗时、首 token、速率和缓存徽标。 */
        nexoracode?: boolean
        isLastUserMessage?: boolean
        /** 当前会话 ID(地图 ref 结果组装 conversation_id 用) */
        conversationId?: string
        /** 只读模式(Workspace 共享对话):隐藏编辑/删除/重答/分支/版本切换与作答交互 */
        readonly?: boolean
        /** 知识 diff 伪工具：按 effective 挂到 assistant 首位，复用 tool-usage 形态（非独立 banner） */
        knowledgeEvents?: ConversationContextEvent[]
    }>(), {
        readonly: false,
        nexoracode: false,
        autoExpandToolCalls: true,
        knowledgeEvents: () => [],
    })

    const emit = defineEmits<{
        delete: [message: ChatMessage]
        'edit-save': [message: ChatMessage, content: string]
        regenerate: [message: ChatMessage]
        'open-image': [url: string]
        'open-knowledge': [reference: KnowledgeReference]
        fork: [message: ChatMessage]
        'switch-version': [message: ChatMessage, versionIndex: number]
        /** question 卡片作答:父级把回答作为普通用户消息发送 */
        'question-answer': [message: ChatMessage, questionId: string, answer: string]
    }>()

    /** 用户手动切换过的思考块折叠状态(分段索引 → 是否折叠);未手动操作的分块走自动策略 */
    const reasoningUserStates = ref<Record<number, boolean>>({})
    const badgeExpanded = ref(true)

    /** 用户手动展开过的工具徽标(分段索引 → 是否展开);默认全部收起 */
    const expandedTools = ref<Record<number, boolean>>({})

    /** 知识 diff 伪工具（仅 assistant，首位展示，复用 tool-usage 样式） */
    const knowledgeDiffs = computed(() => {
        if (props.message.role !== 'assistant') return []
        const events = Array.isArray(props.knowledgeEvents) ? props.knowledgeEvents : []
        return events.map((event) => {
            const scopeLabel = event.scope === 'workspace' ? 'Workspace' : '全局知识库'
            const added = Array.isArray(event.added) ? event.added : []
            const removed = Array.isArray(event.removed) ? event.removed : []
            const rows: Array<{ kind: 'added' | 'removed'; title: string }> = []
            for (const item of added) {
                const title = typeof item === 'string' ? String(item).trim() : String((item as Record<string, unknown>).title || (item as Record<string, unknown>).name || '').trim()
                if (title) rows.push({ kind: 'added', title })
            }
            for (const item of removed) {
                const title = typeof item === 'string' ? String(item).trim() : String((item as Record<string, unknown>).title || (item as Record<string, unknown>).name || '').trim()
                if (title) rows.push({ kind: 'removed', title })
            }
            return {
                scope: event.scope,
                title: `知识库已更新 · ${scopeLabel}`,
                summary: `+${added.filter((x) => String(typeof x === 'string' ? x : (x as Record<string, unknown>).title || '').trim()).length} -${removed.filter((x) => String(typeof x === 'string' ? x : (x as Record<string, unknown>).title || '').trim()).length}`,
                rows,
            }
        }).filter((d) => d.rows.length > 0)
    })

    /** 参数 JSON 美化(非 JSON 文本原样展示,对齐原版 formatToolArgsForOutput) */
    function prettyToolArgs(raw: string): string {
        const text = String(raw || '').trim()

        if (!text) {
            return ''
        }

        try {
            return JSON.stringify(JSON.parse(text), null, 2)
        } catch {
            return text
        }
    }

    /** 执行流程文本截断(对齐原版 clipExecutionFlowText:空白折叠,超长省略号) */
    function clipExecutionFlowText(text: string, limit = 96): string {
        const value = String(text || '').replace(/\s+/g, ' ').trim()

        if (value.length <= limit) {
            return value
        }

        return `${value.slice(0, Math.max(0, limit - 1)).trim()}...`
    }

    /** 参数 JSON 解析为对象(供中文动作标题提取 subject/title 等字段) */
    function parseToolArgsObject(raw: string): Record<string, unknown> {
        try {
            const parsed = JSON.parse(String(raw || ''))

            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
        } catch {
            return {}
        }
    }

    /** 文件读取类工具:结果只保留折叠摘要,不提供展开(对齐原版 isFileReadTool 规则) */
    function isFileReadToolName(rawName: string): boolean {
        return /(?:^|_)(?:local_|cloud_)?file_read$/i.test(String(rawName || ''))
    }

    /** 文件修改类工具:输出里带 diff 围栏,交给绿红渲染器 */
    function isFilePatchToolName(rawName: string): boolean {
        return /(?:^|_)(?:local_|cloud_)?file_(?:patch|write)$/i.test(String(rawName || ''))
    }

    /** 工具结果文本 → JSON 载荷(非 JSON 返回 null,对齐原版 parseToolResultPayload) */
    function parseToolResultPayload(raw: string): Record<string, unknown> | null {
        try {
            const parsed = JSON.parse(String(raw || ''))

            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? parsed as Record<string, unknown>
                : null
        } catch {
            return null
        }
    }

    /** 内容分段(顺序结构:思考与正文按输出时序交错) */
    const contentSegments = computed<MessageSegment[]>(() => {
        const segments = props.message.segments

        return Array.isArray(segments) ? segments : []
    })

    /**
     * 当前生效的上下文压缩步骤:
     * 流式阶段优先读本地 compressionStep(store 由 context_compression_status 块驱动),
     * 历史回放回退到 metadata.process_steps 中的最后一条,保证重载/收尾后卡片不消失。
     *
     * 必须定义在 renderItems 之前:renderItems 会读取它，而 computed 首次求值
     * 可能早于下方定义，导致 TDZ（Cannot access before initialization）。
     */
    const compressionStep = computed<ContextCompressionStep | null>(() => {
        return resolveActiveContextCompressionStep(props.message)
    })

    /**
     * 当前生效的 Modified Injection 诊断:
     * 流式阶段优先读本地 injectionStep(store 由 context_injection 块驱动),
     * 历史回放回退到 metadata.context_injection,保证重载/收尾后卡片不消失。
     *
     * 同样必须定义在 renderItems 之前,避免 TDZ。
     */
    const injectionStep = computed<ContextInjectionStep | null>(() => {
        return resolveActiveContextInjectionStep(props.message)
    })

    /**
     * 分段 → 渲染项:
     * 思考/正文逐段直出;function_call 开一行工具流程节点,function_result 按
     * callId 回溯配对到最近的未填结果调用行(无匹配时独立成行,不丢数据)。
     */
    const renderItems = computed<Array<RenderItem>>(() => {
        const items: Array<RenderItem> = []
        const segments = contentSegments.value

        // 历史回放兜底：旧数据/无 process_steps 时，segments 里没有压缩/注入分段，
        // 但 metadata 里仍有载荷。此时补插到最前（二者都在首轮请求前发生）。
        // 有新数据（process_steps 含对应步骤）时此分支不生效，位置由分段顺序决定。
        const hasCompressionSegment = segments.some(segment => segment.type === 'compression')
        const hasInjectionSegment = segments.some(segment => segment.type === 'injection')

        if (!hasInjectionSegment && injectionStep.value) {
            items.push({ kind: 'injection', sourceIndex: -2, step: injectionStep.value })
        }

        if (!hasCompressionSegment && compressionStep.value) {
            items.push({ kind: 'compression', sourceIndex: -1, step: compressionStep.value })
        }

        segments.forEach((segment, sourceIndex) => {
            if (segment.type === 'function_call') {
                const rawName = segment.name || 'tool'
                const args = parseToolArgsObject(segment.text)

                items.push({
                    kind: 'tool',
                    sourceIndex,
                    callId: String(segment.callId || ''),
                    rawName,
                    // 运行中标题仅由工具名+参数决定(与原版 appendToolEvent 一致)
                    title: buildChineseToolAction(rawName, args),
                    flowKind: getToolExecutionFlowKind(rawName),
                    status: '执行中',
                    running: true,
                    hasOutput: false,
                    args,
                    outputText: prettyToolArgs(segment.text),
                    markdownMode: false,
                    draft: isDraftToolName(rawName) ? buildStreamingDraftCall(segment.text) : undefined,
                })

                return
            }

            if (segment.type === 'function_result') {
                const rawName = segment.name || 'tool'
                const displaySource = String((segment as any).displayResult || segment.modelVisibleResult || '').trim()
                const markdownMode = displaySource !== ''
                const rawDisplay = markdownMode ? displaySource : String(segment.text || '')
                const isExaSearch = isExaWebSearchToolName(rawName)
                const generatedImageGallery = readGeneratedImageGallery(rawName, String(segment.text || ''))
                const display = isExaSearch ? stripExaImageMarkdown(rawDisplay) : rawDisplay
                const exaImageGallery = isExaSearch
                    ? (readExaImageGallery(segment.displayMedia) || readExaImageGalleryFromResult(String(segment.text || '')))
                    : undefined

                for (let i = items.length - 1; i >= 0; i -= 1) {
                    const candidate = items[i]

                    if (candidate.kind !== 'tool' || !candidate.running) {
                        continue
                    }

                    const callId = String(segment.callId || '')

                    if (callId && candidate.callId && candidate.callId !== callId) {
                        continue
                    }

                    applyToolResult(candidate, display, markdownMode, String(segment.text || ''), exaImageGallery, generatedImageGallery)

                    return
                }

                const orphan: ToolRenderItem = {
                    kind: 'tool',
                    sourceIndex,
                    callId: String(segment.callId || ''),
                    rawName,
                    title: buildChineseToolAction(rawName, {}, display, String(segment.text || '')),
                    flowKind: getToolExecutionFlowKind(rawName),
                    status: '完成',
                    running: false,
                    hasOutput: false,
                    args: {},
                    outputText: '',
                    markdownMode: false,
                    exaImageGallery,
                    generatedImageGallery,
                }

                applyToolResult(orphan, display, markdownMode, String(segment.text || ''), exaImageGallery, generatedImageGallery)
                items.push(orphan)

                return
            }

            if (segment.type === 'question') {
                items.push({
                    kind: 'question',
                    sourceIndex,
                    callId: String(segment.callId || ''),
                    payload: (segment.question && typeof segment.question === 'object')
                        ? segment.question as QuestionPayload
                        : {},
                })

                return
            }

            // 上下文压缩卡片:作为普通分段参与时序渲染,位置与工具链一致
            // (对齐原版 appendToolEvent 的追加语义,而非固定在消息顶部/末尾)。
            if (segment.type === 'compression') {
                const step = parseContextCompressionStep(segment.step)

                if (step) {
                    items.push({ kind: 'compression', sourceIndex, step })
                }

                return
            }

            // Modified Injection 卡片:同上,按事件时序插入内容流。
            if (segment.type === 'injection') {
                const step = parseContextInjectionStep(segment.step)

                if (step) {
                    items.push({ kind: 'injection', sourceIndex, step })
                }

                return
            }

            // 终态错误步骤(process_steps 中 type=error):渲染为红色错误条目,
            // 对齐原版 appendErrorEvent 的「节点圆点 + 发生错误 + 截断错误文本」;
            // 展开区保留完整错误内容,避免“只弹 toast、气泡全空”。
            if (segment.type === 'error') {
                const errText = String(segment.text || '')

                items.push({
                    kind: 'tool',
                    sourceIndex,
                    callId: String(segment.callId || ''),
                    rawName: 'Error',
                    title: '发生错误',
                    flowKind: 'error',
                    status: clipExecutionFlowText(errText, 112),
                    running: false,
                    hasOutput: !!errText.trim(),
                    args: {},
                    outputText: errText,
                    markdownMode: false,
                })

                return
            }

            // 自动重试提示(process_steps 中 type=auto_retry):渲染为消息内提示条目。
            // 与终态 error 区分——重试不是失败,用中性色而非红色,标题带 第N/MAX 次。
            if (segment.type === 'auto_retry') {
                const retryStep = (segment.step && typeof segment.step === 'object')
                    ? segment.step as Record<string, unknown>
                    : {}
                const attempt = Number(retryStep.attempt) || 0
                const limit = Number(retryStep.limit) || 0
                const reasonText = String(segment.text || '')
                const attemptText = limit > 0 ? `第 ${attempt}/${limit} 次` : `第 ${attempt} 次`

                items.push({
                    kind: 'tool',
                    sourceIndex,
                    callId: String(segment.callId || ''),
                    rawName: 'AutoRetry',
                    title: `自动重试：${attemptText}`,
                    flowKind: 'auto_retry',
                    status: clipExecutionFlowText(reasonText, 112),
                    running: false,
                    hasOutput: !!reasonText.trim(),
                    args: {},
                    outputText: reasonText,
                    markdownMode: false,
                })

                return
            }

            items.push({ kind: segment.type, segment, sourceIndex })
        })

        return items
    })

    /**
     * 地图结果出现时，从地图前最近的正文开始展示，保证说明、地图和地图后的回复都不折叠。
     */
    const isMapResultProcessItem = (item: ProcessFoldItem): boolean => {
        return item.kind === 'tool' && !!item.mapMarkdown
    }

    const processItemIndexes = computed<Set<number>>(() => {
        return resolveProcessItemIndexes(renderItems.value, {
            isStreaming: !!props.streaming || !!props.message.pending,
            isQuestionAnswered: (item) => isQuestionAnswered(item as QuestionRenderItem),
            isMapResult: isMapResultProcessItem,
        })
    })

    /** 是否存在可折叠的过程内容(决定是否渲染折叠开关) */
    const hasProcessSection = computed(() => processItemIndexes.value.size > 0)

    /**
     * 过程区折叠态:默认展开,仅在出现可折叠过程区后自动收起一次。
     *
     * 默认必须是 true —— 组件挂载瞬间若默认收起,流式期间整条内容都会被
     * visibility:hidden 藏掉(只剩 model badge)。
     */
    const processSectionExpanded = ref(true)
    const processSectionUserToggled = ref(false)

    // 出现可折叠过程区时自动收起(仅在用户未手动干预过时)
    watch(
        () => hasProcessSection.value,
        (hasProcess) => {
            if (hasProcess && !processSectionUserToggled.value) {
                processSectionExpanded.value = false
            }
        },
        { immediate: true }
    )

    function toggleProcessSection(): void {
        processSectionExpanded.value = !processSectionExpanded.value
        processSectionUserToggled.value = true
    }

    /** 过程区摘要:统计折叠了多少次工具调用 / 思考 / 过程输出 */
    const processSectionSummary = computed<string>(() => {
        return buildProcessSectionSummary(renderItems.value, processItemIndexes.value)
    })

    /** 过程区只收起可见起点之前的渲染项。 */
    const processBoundaryIndex = computed<number>(() => {
        return resolveProcessFoldBoundaryIndex(renderItems.value, isMapResultProcessItem)
    })

    const processItems = computed<Array<RenderItem>>(() => {
        const items = renderItems.value

        // 没有正文分段时不切分，避免 slice(0, -1) 把最后一项错切出去。
        if (processItemIndexes.value.size === 0 || processBoundaryIndex.value < 0) {
            return []
        }

        return items.slice(0, processBoundaryIndex.value)
    })

    const finalItems = computed<Array<RenderItem>>(() => {
        const items = renderItems.value

        if (processItemIndexes.value.size === 0 || processBoundaryIndex.value < 0) {
            return items
        }

        return items.slice(processBoundaryIndex.value)
    })

    /**
     * 子代理工具行的绑定字段:工具结果里带 conversation_id 时,
     * 该行标题额外渲染子代理名称高亮(点击打开只读进度面板)。
     *
     * id 只存在于结果里 —— 父代理派发时只传自己起的 name,
     * 会话 id 由后端创建后才产生(见 SubagentTool 的 result.conversation_id)。
     */
    function readSubagentBinding(rawResult: string): Pick<ToolRenderItem, 'subagentConversationId' | 'subagentName'> {
        const conversationId = readSubagentConversationIdFromResult(rawResult)

        if (!conversationId) {
            return {}
        }

        return {
            subagentConversationId: conversationId,
            subagentName: readSubagentNameFromResult(rawResult),
        }
    }

    /**
     * 渲染上下文:子组件 MessageRenderItem 通过 inject 取用。
     * 用 provide 而非逐项 props,避免十几个回调穿透。
     */
    provide(MESSAGE_ITEM_RENDER_KEY, {
        get nexoracode() { return !!props.nexoracode },
        get interactiveHtmlReady() { return !props.streaming && !props.message.pending },
        get questionSubmitting() { return questionSubmitting.value },
        isReasoningCollapsed,
        isLiveReasoning,
        toggleReasoning,
        reasoningTitle,
        setReasoningTitleRef,
        isTailContent,
        isToolExpanded,
        toggleTool,
        isQuestionAnswered,
        isPermissionCard,
        questionCardIdOf,
        lockedAnswerText,
        otherDraftValue,
        setOtherDraft,
        submitQuestionAnswer,
        submitQuestionOther,
        handleKnowledgeReference,
        emitOpenImage: (url: string) => emit('open-image', url),
        openSubagentPanel: (conversationId: string, name: string) => {
            void openSubagentDetail(String(props.conversationId || ''), conversationId, name)
        },
    } as MessageItemRenderContext)

    /** 结果落位到工具行:更新标题/状态/输出(文件读取类不提供展开,对齐原版规则) */
    function applyToolResult(
        item: ToolRenderItem,
        display: string,
        markdownMode: boolean,
        rawResult: string,
        exaImageGallery?: ExaImageGalleryData,
        generatedImageGallery?: GeneratedImageGalleryData,
    ): void {
        item.running = false
        item.status = '完成'

        // 草稿卡片:结果只影响状态角标(已存入/失败),内容仍来自调用参数
        if (item.draft) {
            item.draft = resolveDraftCallResult(rawResult, item.draft)
        }

        item.title = buildChineseToolAction(item.rawName, item.args, display, rawResult)
        item.markdownMode = markdownMode
        item.exaImageGallery = exaImageGallery
        item.generatedImageGallery = generatedImageGallery

        // 子代理绑定:派发类工具的结果里带 conversation_id,据此把工具行接到进度面板
        Object.assign(item, readSubagentBinding(rawResult))

        if (isFileReadToolName(item.rawName)) {
            item.outputText = ''
            item.hasOutput = false

            return
        }

        let output = display.trim() ? display : item.outputText

        // 地图工具:结果转独立交互地图卡片;输出面板去掉 ### Scene 原始段(对齐原版)
        if (isMapToolName(item.rawName)) {
            const payload = parseToolResultPayload(rawResult)

            if (payload && payload.success === true) {
                const mapMarkdown = buildMapResultMarkdown(payload, props.conversationId || '')

                if (mapMarkdown) {
                    item.mapMarkdown = mapMarkdown
                    output = stripMapSceneSection(output.trim() ? output : mapMarkdown)
                }
            }
        }

        item.outputText = output
        item.hasOutput = !!item.outputText.trim()

        // NexoraCode:文件修改类工具把完整结果交给 diff 卡片渲染，
        // 卡片自己解析元信息（文件/hash/增删）与 ```diff 围栏，输出面板不再重复显示原文。
        if (props.nexoracode && isFilePatchToolName(item.rawName)) {
            item.diffText = output
        }
    }

    /** 用户手动状态优先;设置允许时,流式期展开执行中的工具和最新结果。 */
    const lastResolvedToolIndex = computed<number>(() => {
        let last = -1

        renderItems.value.forEach((item) => {
            if (item.kind === 'tool' && item.hasOutput) {
                last = item.sourceIndex
            }
        })

        return last
    })

    function isToolExpanded(item: ToolRenderItem): boolean {
        const userState = expandedTools.value[item.sourceIndex]

        if (userState !== undefined) {
            return userState
        }

        if (!props.autoExpandToolCalls) {
            return false
        }

        // 自动展开仅限流式进行中(执行中行可见参数、最新完成行保持展开);
        // 流结束/历史回放一律默认收起,避免刷新后工具块自动摊开
        if (!props.streaming) {
            return false
        }

        return item.running || (item.hasOutput && item.sourceIndex === lastResolvedToolIndex.value)
    }

    /** 切换工具行展开态(仅在有可看内容时生效,记录用户选择,对齐原版 bindToolUsageToggle) */
    function toggleTool(item: ToolRenderItem): void {
        if (!item.hasOutput) {
            return
        }

        expandedTools.value[item.sourceIndex] = !isToolExpanded(item)
    }

    // ---------- question 交互卡片 ----------

    /** 作答提交中(分段索引 → 防重复) */
    const questionSubmitting = ref<Record<number, boolean>>({})

    /** 其他选项输入草稿(分段索引 → 文本) */
    const questionOtherDrafts = ref<Record<number, string>>({})

    /** 回答锁版本号:提交后自增驱动已答状态重算(localStorage 读取非响应式) */
    const questionLockVersion = ref(0)

    function setOtherDraft(sourceIndex: number, value: string): void {
        questionOtherDrafts.value[sourceIndex] = value
    }

    function otherDraftValue(item: QuestionRenderItem): string {
        return String(questionOtherDrafts.value[item.sourceIndex] || '')
    }

    /** 卡片稳定 ID(question_card_id → question_id → 内容哈希) */
    function questionCardIdOf(item: QuestionRenderItem): string {
        return buildQuestionCardId(item.payload)
    }

    /**
     * 服务端作答登记 ID:会话文件中 question 事件的权威标识是 question_id,
     * 权限卡的 question_card_id 是随机 uuid(仅用于本地锁与 DOM 定位),不能作为登记键。
     */
    function trackedQuestionIdOf(item: QuestionRenderItem): string {
        return String(item.payload.question_id || '').trim() || questionCardIdOf(item)
    }

    /** 已回答判定:载荷 resolved 标记优先,其次本地锁定存储 */
    function isQuestionAnswered(item: QuestionRenderItem): boolean {
        if (item.payload.resolved === true) {
            return true
        }

        void questionLockVersion.value

        return !!readQuestionLock(props.conversationId || '', questionCardIdOf(item))
    }

    function lockedAnswerText(item: QuestionRenderItem): string {
        if (item.payload.resolved === true) {
            return String(item.payload.answer || '').trim()
        }

        void questionLockVersion.value

        return readQuestionLock(props.conversationId || '', questionCardIdOf(item))
    }

    function isPermissionCard(item: QuestionRenderItem): boolean {
        return !!item.payload.permission_request || !!item.payload.tool_permission_request
    }

    async function submitQuestionAnswer(item: QuestionRenderItem, answerText: string): Promise<void> {
        const answer = String(answerText || '').trim()

        if (!answer || isQuestionAnswered(item) || questionSubmitting.value[item.sourceIndex]) {
            return
        }

        questionSubmitting.value[item.sourceIndex] = true

        try {
            const qid = questionCardIdOf(item)

            writeQuestionLock(props.conversationId || '', qid, answer)

            questionLockVersion.value += 1

            emit('question-answer', props.message, trackedQuestionIdOf(item), answer)
        } finally {
            questionSubmitting.value[item.sourceIndex] = false
        }
    }

    function submitQuestionOther(item: QuestionRenderItem): void {
        const draft = otherDraftValue(item)

        if (!draft.trim() || isQuestionAnswered(item)) {
            return
        }

        void submitQuestionAnswer(item, draft)
        setOtherDraft(item.sourceIndex, '')
    }

    /**
     * 正在输出的思考段索引(滚动窗口标题的判定依据):
     * - 历史：仅最后一个分段是思考时该思考块处于"思考中"状态（严格，保证收尾后自动收起）。
     * - 兼容：纯 reasoning 轮次（无工具）老对话在云端仍显示"思考过程"，
     *   经用户反馈定位为 props.streaming 偶发为 false（pending 已 true 但 isStreamingMessage 判定失败），
     *   故以 message.pending 作为流式兜底，确保纯推理也能滑动。
     */
    const liveReasoningIndex = computed<number>(() => {
        const isStreaming = !!props.streaming || !!(props.message as unknown as Record<string, unknown>).pending
        if (!isStreaming) {
            return -1
        }

        const segments = contentSegments.value
        if (segments.length === 0) return -1
        const last = segments[segments.length - 1]
        if (last && last.type === 'reasoning') return segments.length - 1

        // 兼容分支：流式中但末尾已不是 reasoning（已开始吐正文/工具），
        // 最后一个 reasoning 仍应保持"思考中"滑动，直到流结束被折叠
        for (let i = segments.length - 1; i >= 0; i -= 1) {
            if (segments[i].type === 'reasoning') return i
        }
        return -1
    })

    /**
     * 思考行折叠状态:默认恒收起(DeepSeek 风格,流式中以标题滚动窗口代替展开);
     * 用户手动点击过的块记录选择,自动策略不再覆盖。
     */
    function isReasoningCollapsed(segmentIndex: number): boolean {
        const userState = reasoningUserStates.value[segmentIndex]

        return userState !== undefined ? userState : true
    }

    /**
     * 思考行标题:流式中显示末段字符滚动窗口「思考中:…xxx」;
     * 其余状态(已完成/历史回放)显示「思考过程」。
     *
     * 滚动窗口宽度自适应:按标题容器实际可用宽度测算可容纳字符(而非固定字符数),
     * 窗口起点采用换行锚定 + 保底跨行的混合策略(见下方常量注释)。
     */
    function reasoningTitle(segment: MessageSegment, sourceIndex: number): string {
        if (!isLiveReasoning(sourceIndex)) {
            return '思考过程'
        }

        const raw = String(segment.text || '')
        const titlePrefix = '思考中：'

        // 窗口起点锚定的最小行长:当前行达到该长度才按换行锚定(不残留上一行),
        // 否则保底跨行取增量尾部。真实思考文本几乎每两三个短句就换行,严格
        // 「换行即清零」会让标题反复归零、大部分时间只剩最新分片的几个字符。
        const MIN_ANCHOR_LINE = 14

        const lineStart = raw.lastIndexOf('\n') + 1
        const anchorStart = raw.length - lineStart >= MIN_ANCHOR_LINE ? lineStart : 0
        const line = raw.slice(anchorStart)

        const titleEl = reasoningTitleEls.value[sourceIndex]

        // 首帧未挂载/SSR 环境无元素可测:退化为固定字符数窗口
        if (!titleEl) {
            const fallbackCapacity = 26
            let fallbackTail = line
            let fallbackEllipsis = anchorStart > 0

            if (line.length > fallbackCapacity) {
                fallbackTail = line.slice(-fallbackCapacity)
                fallbackEllipsis = true
            }

            return `${titlePrefix}${fallbackEllipsis ? '…' : ''}${fallbackTail}`
        }

        const font = getComputedStyle(titleEl).font

        // 宽度基准必须取父容器(.execution-flow-main 恒等于网格列宽,与文本无关):
        // 标题 span 自身是内容自适应宽度(随已展示窗口文本伸缩),若以其 clientWidth
        // 推算下一帧窗口会形成「文本→窗口→文本」自反馈回路,测量偏差在流式渲染中
        // 逐帧累积,最终把窗口压缩成单字符。预留 2px 余量抵消亚像素取整误差。
        const measureBase = titleEl.parentElement as HTMLElement | null
        const baseWidth = measureBase ? measureBase.clientWidth : 0
        const prefixWidth = reasoningTextWidth(titlePrefix, font)
        let availableWidth = Math.max(1, baseWidth - prefixWidth - 2)

        // 云端/窄视口兜底:若容器尚未布局(首帧 0)或过窄(<80px ≈ 5 个汉字),
        // 固定字符数窗口避免被压缩成空/单字符(用户感知为“滑动窗口没了”)。
        // 同时打 debug 便于云端复现时在控制台定位原因。
        if (!measureBase || baseWidth <= 0 || availableWidth < 80) {
            if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__NEXORA_DEBUG_REASONING !== false) {
                console.debug('[ReasoningTitle] fallback: narrow or unmeasured', {
                    sourceIndex,
                    baseWidth,
                    prefixWidth,
                    availableWidth,
                    lineLen: line.length,
                    hasEl: !!titleEl,
                    hasParent: !!measureBase,
                })
            }

            const fallbackCapacity = 26
            let fallbackTail = line
            let fallbackEllipsis = anchorStart > 0

            if (line.length > fallbackCapacity) {
                fallbackTail = line.slice(-fallbackCapacity)
                fallbackEllipsis = true
            }

            return `${titlePrefix}${fallbackEllipsis ? '…' : ''}${fallbackTail}`
        }

        const { tail, truncated } = fitReasoningTail(line, availableWidth, font)

        // 云端老对话/宽窄容器差异兜底：自适应测宽可能仅得 1~6 字符，
        // 视觉上等同“滑动窗口没了”。保证老对话与新对话一致的最小窗口，
        // 若自适应结果短于固定窗口则回退到固定窗口，避免新旧表现分叉。
        const fallbackCapacity = 26
        if (!tail && line) {
            let fallbackTail = line
            let fallbackEllipsis = anchorStart > 0

            if (line.length > fallbackCapacity) {
                fallbackTail = line.slice(-fallbackCapacity)
                fallbackEllipsis = true
            }

            return `${titlePrefix}${fallbackEllipsis ? '…' : ''}${fallbackTail}`
        }

        if (tail.length > 0 && tail.length < fallbackCapacity && line.length > fallbackCapacity) {
            let fallbackTail = line.slice(-fallbackCapacity)
            let fallbackEllipsis = anchorStart > 0 || line.length > fallbackCapacity

            return `${titlePrefix}${fallbackEllipsis ? '…' : ''}${fallbackTail}`
        }

        const showEllipsis = anchorStart > 0 || truncated

        return `${titlePrefix}${showEllipsis ? '…' : ''}${tail}`
    }

    /** 思考行标题元素引用(分段索引 → 元素);宽度自适应测量用,卸载时置空 */
    const reasoningTitleEls = ref<Record<number, HTMLElement | null>>({})

    function setReasoningTitleRef(sourceIndex: number, el: unknown): void {
        reasoningTitleEls.value[sourceIndex] = (el as HTMLElement | null) || null
    }

    /** 文本测宽 canvas 上下文(懒创建,仅测宽用,不依赖布局) */
    let reasoningMeasureCtx: CanvasRenderingContext2D | null = null

    function reasoningTextWidth(text: string, font: string): number {
        if (typeof document === 'undefined') {
            return 0
        }

        if (!reasoningMeasureCtx) {
            reasoningMeasureCtx = document.createElement('canvas').getContext('2d')
        }

        if (!reasoningMeasureCtx) {
            return 0
        }

        reasoningMeasureCtx.font = font

        return reasoningMeasureCtx.measureText(text).width
    }

    /**
     * 宽度内最大尾部子串(二分查找):尾部超出可用宽度时截断并占省略号宽度,
     * 保证「…+尾部」整体落在组件可用宽度内。
     */
    function fitReasoningTail(line: string, availableWidth: number, font: string): { tail: string; truncated: boolean } {
        if (availableWidth <= 0 || !line) {
            return { tail: '', truncated: !!line }
        }

        const ellipsisWidth = reasoningTextWidth('…', font)
        let low = 0
        let high = line.length

        while (low < high) {
            const mid = Math.ceil((low + high) / 2)
            const tail = line.slice(-mid)
            const width = reasoningTextWidth(tail, font) + (mid < line.length ? ellipsisWidth : 0)

            if (width <= availableWidth) {
                low = mid
            } else {
                high = mid - 1
            }
        }

        return { tail: line.slice(-low), truncated: low < line.length }
    }

    /** 手动切换思考块折叠(记录用户选择,后续自动展开/收起策略不再覆盖该块) */
    function toggleReasoning(segmentIndex: number): void {
        reasoningUserStates.value[segmentIndex] = !isReasoningCollapsed(segmentIndex)
    }

    /** 正在输出的思考块(驱动 data-stream-live,复用原版旋转图标样式) */
    function isLiveReasoning(segmentIndex: number): boolean {
        return segmentIndex === liveReasoningIndex.value
    }

    /**
     * 正文流式尾标:定位「最后一个分段」,保证光标始终在整条消息最下方。
     *
     * 工具轮里分段末尾是 function_call / function_result。若把尾标固定挂在
     * 「最后一个正文分段」上,光标会停留在上一段正文尾部,而工具卡片渲染在
     * 它下方 —— 视觉上光标被工具卡片甩在后面,不再是内容末尾。
     * 因此尾标统一挂末段:末段是正文就挂正文,末段是工具就挂工具之后。
     *
     * 不读 message.pending:云端 Remote 主区的 pending 会被 queue_turn_end /
     * done 帧的定稿置为 false,上一轮收尾时当前气泡的 pending 可能已变 false,
     * 尾标便整轮不再出现。props.streaming 是会话级权威信号。
     */
    const tailContentIndex = computed<number>(() => resolveStreamCaretIndex(contentSegments.value, {
        isStreaming: !!props.streaming,
        outputFinished: !!props.message.outputFinished,
    }))

    function isTailContent(item: TextRenderItem | ToolRenderItem): boolean {
        return item.sourceIndex === tailContentIndex.value
    }

    /**
     * 正文流式尾标是否正在显示:
     * 此时隐藏 legacy pending ●,避免与 stream-caret 两个闪烁指示重复。
     *
     * 必须与「实际会渲染 .stream-caret 的分支」严格一致 —— 目前只有
     * content 与 tool 两个分支渲染光标。若末段是 reasoning / compression /
     * injection 等不渲染光标的项,这里必须为 false,否则圆点被隐藏、
     * 光标又不渲染,用户会看到「两个指示都不见了」。
     */
    const streamCaretActive = computed(() => {
        const index = tailContentIndex.value

        if (index < 0) {
            return false
        }

        const item = renderItems.value.find((candidate) => candidate.sourceIndex === index)

        return item?.kind === 'content' || item?.kind === 'tool'
    })

    // 新一轮流式开始时分段被清空:重置手动折叠记录,避免旧状态影响新思考块/工具徽标
    watch(() => contentSegments.value.length, (length) => {
        if (length === 0) {
            reasoningUserStates.value = {}
            expandedTools.value = {}
        }
    })

    // 出现真实地图结果时才按需加载地图渲染器(其 observer 常驻扫描,不可无条件加载)
    const hasMapCard = computed(() => renderItems.value.some(
        (renderItem) => renderItem.kind === 'tool' && !!renderItem.mapMarkdown
    ))

    watch(hasMapCard, (present) => {
        if (present) {
            void ensureNexoraMapRendererAssets()
        }
    }, { immediate: true })

    /** 内联编辑状态 */
    const editing = ref(false)
    const editDraft = ref('')
    const editInputRef = ref<HTMLTextAreaElement | null>(null)

    /** 编辑按钮:切换内联编辑(对齐原版 toggleEditUserPrompt) */
    function handleEditClick(): void {
        if (editing.value) {
            submitEdit()

            return
        }

        editing.value = true
        editDraft.value = String(props.message.content || '')

        requestAnimationFrame(() => {
            editInputRef.value?.focus()
        })
    }

    /** 编辑框键盘:Enter 保存重答,Shift+Enter 换行,Esc 取消 */
    function handleEditKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault()

            editing.value = false

            return
        }

        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault()

            submitEdit()
        }
    }

    /** 提交编辑内容 */
    function submitEdit(): void {
        const content = editDraft.value.trim()

        editing.value = false

        if (!content || content === props.message.content) {
            return
        }

        emit('edit-save', props.message, content)
    }

    /** Show the model badge on assistant output, hiding NexoraCode tool-only rounds. */
    const badgeText = computed(() => {
        if (props.message.role !== 'assistant') {
            return ''
        }

        const trace = props.message.trace && typeof props.message.trace === 'object'
            ? props.message.trace as Record<string, unknown>
            : {}
        const metadata = props.message.metadata && typeof props.message.metadata === 'object'
            ? props.message.metadata as Record<string, unknown>
            : {}
        const processSteps = Array.isArray(metadata.process_steps) ? metadata.process_steps : []
        const traceEvents = Array.isArray(trace.events) ? trace.events : []
        const hasOrderedPersistedToolSteps = processSteps.some((step) => isToolEventStep(step))
            || traceEvents.some((step) => isToolEventStep(step))
        const hasPersistedToolCalls = (Array.isArray(trace.tool_calls) && trace.tool_calls.length > 0)
            || hasOrderedPersistedToolSteps
        const badgeTiming = metadata.badge_timing && typeof metadata.badge_timing === 'object'
            ? metadata.badge_timing as Record<string, unknown>
            : {}
        const hasFinalContentText = !!String(props.message.content || '').trim()
        const hasPersistedFinalContent = hasContentAfterToolStep(processSteps)
            || hasContentAfterToolStep(traceEvents)
            || (hasPersistedToolCalls && Number(badgeTiming.endedAt) > 0 && hasFinalContentText)
            || (!hasOrderedPersistedToolSteps && hasPersistedToolCalls && hasFinalContentText)
        const hasToolCalls = hasPersistedToolCalls

        const status = String((props.message as Record<string, unknown>).status || '').trim()
        // v4 events and legacy process_steps preserve ordering, so a final content step keeps its badge.
        const hasNexoraCodeFinalContent = hasPersistedFinalContent
        // Keep the badge visible while the request is streaming; suppress only stored tool-only history rounds.
        const isNexoraCodeToolRound = props.nexoracode
            && !props.streaming
            && hasPersistedToolCalls
            && !hasNexoraCodeFinalContent
        const isIntermediate = isNexoraCodeToolRound
            || (!props.nexoracode && !!props.streaming && hasToolCalls && status !== 'completed' && status !== 'error')

        if (isIntermediate) {
            return ''
        }

        const metadataName = readMetadataString('model_name')
        const model = props.message.model && typeof props.message.model === 'object'
            ? props.message.model as Record<string, unknown>
            : {}
        const v4ModelName = String(model.name || '').trim()

        return v4ModelName || metadataName || props.message.model_name || props.modelName || ''
    })

    /** Identify tool boundaries in process_steps or v4 trace.events. */
    function isToolEventStep(step: unknown): boolean {
        if (!step || typeof step !== 'object') {
            return false
        }

        const type = String((step as Record<string, unknown>).type || '')

        return type === 'function_call' || type === 'function_result'
    }

    /** Keep the badge when a final assistant content event follows the last tool event. */
    function hasContentAfterToolStep(steps: unknown[]): boolean {
        const lastToolStepIndex = steps.reduce<number>((lastIndex, step, index) => (
            isToolEventStep(step) ? index : lastIndex
        ), -1)

        if (lastToolStepIndex < 0) {
            return false
        }

        return steps.some((step, index) => {
            if (index <= lastToolStepIndex || !step || typeof step !== 'object') {
                return false
            }

            const record = step as Record<string, unknown>

            return String(record.type || '') === 'content'
                && !!String(record.content ?? record.text ?? '').trim()
        })
    }

    /**
     * 归一化 badge 的 raw / cached 口径(对齐云端/原版: raw 为完整 prompt 含缓存命中,
     * cached 为命中部分,命中率 = cached / raw):
     * - raw 缺失时用计费 input + cached 回补(对齐 chat.js normalizedRawInput),
     * - cached 不得超过 raw,避免脏数据导致命中率 >100% 或 effective 为负。
     */
    function normalizeBadgeRawCached(rawInput: number, cachedInput: number, billedInput: number): { raw: number; cached: number } {
        const rawN = Math.max(0, Math.floor(Number(rawInput) || 0))
        const cachedN = Math.max(0, Math.floor(Number(cachedInput) || 0))
        const billedN = Math.max(0, Math.floor(Number(billedInput) || 0))

        // raw 为完整 prompt 口径:缺失时用 billed + cached 回补(旧数据仅有 billed/cached 时仍可计算命中率)
        let raw = rawN > 0 ? rawN : 0

        if (raw <= 0 && (billedN > 0 || cachedN > 0)) {
            raw = billedN + cachedN
        }

        let cached = cachedN

        if (raw > 0 && cached > raw) {
            cached = raw
        }

        return { raw, cached }
    }

    const localBadgeStats = computed(() => {
        const tokens = ioTokens.value
        const metadata = messageMetadata()
        const savedTiming = metadata.badge_timing && typeof metadata.badge_timing === 'object'
            ? metadata.badge_timing as Record<string, unknown>
            : {}
        const memoryPayload = metadata.memory_io_tokens
        const savedMemory = metadata.memory_io_tokens && typeof metadata.memory_io_tokens === 'object'
            ? metadata.memory_io_tokens as Record<string, unknown>
            : {}
        const startedAt = Number(savedTiming.startedAt) || 0
        const firstTokenAt = Number(savedTiming.firstTokenAt) || 0
        const endedAt = Number(savedTiming.endedAt) || (props.streaming ? Date.now() : 0)
        const elapsedMs = startedAt > 0 && endedAt > 0 ? Math.max(0, endedAt - startedAt) : 0
        const outputTokens = Number(savedTiming.outputTokens) || tokens.output
        // 速率分母优先用后端累计的「净生成时长」（不含工具执行/审批等待）；
        // 老数据无 providerMs 时回退到整次请求墙钟时间，保持向后兼容。
        const providerMs = Math.max(0, Number(savedTiming.providerMs) || 0)
        const rateMs = providerMs > 0 ? providerMs : elapsedMs
        const { raw, cached } = normalizeBadgeRawCached(
            Number(savedTiming.rawInput) || tokens.rawInput,
            Number(savedTiming.cachedInput) || tokens.cachedInput,
            tokens.input,
        )

        return {
            raw,
            cached,
            cacheRate: raw > 0 ? (cached / raw) * 100 : null,
            elapsedMs,
            firstTokenMs: startedAt > 0 && firstTokenAt > 0 ? Math.max(0, firstTokenAt - startedAt) : 0,
            tokensPerSecond: rateMs > 0 ? outputTokens / (rateMs / 1000) : 0,
            memoryReady: !!memoryPayload && typeof memoryPayload === 'object',
            memoryInput: Number(savedMemory.input) || 0,
            memoryOutput: Number(savedMemory.output) || 0,
        }
    })

    const badgeCompactText = computed(() => {
        if (!props.nexoracode) {
            return badgeText.value
        }

        const stats = localBadgeStats.value

        return stats.cacheRate === null
            ? badgeText.value
            : `${badgeText.value} · 缓存 ${Math.round(stats.cacheRate)}%`
    })

    const hasBadgeDetails = computed(() => hasIoData.value || (props.nexoracode && localBadgeStats.value.elapsedMs > 0))

    /** 展开文本:模型名 - I/O: 输入/输出 + E/C 缓存命中(对齐原版 buildModelBadgeText + NexoraCode) */
    const badgeFullText = computed(() => {
        const model = badgeText.value || '-'
        const tokens = ioTokens.value

        if (props.nexoracode) {
            const stats = localBadgeStats.value
            const parts = [model, `I/O: ${tokens.input.toLocaleString()}/${tokens.output.toLocaleString()}`]

            if (stats.cacheRate !== null) {
                parts.push(`缓存 ${stats.cacheRate.toFixed(1)}% ${stats.cached.toLocaleString()}/${stats.raw.toLocaleString()}`)
            }

            if (stats.memoryReady || stats.memoryInput || stats.memoryOutput) {
                parts.push(`记忆 I/O: ${stats.memoryInput.toLocaleString()}/${stats.memoryOutput.toLocaleString()}`)
            }

            if (stats.elapsedMs > 0) {
                parts.push(`总耗时 ${formatLocalDuration(stats.elapsedMs)}`)
            }

            if (stats.firstTokenMs > 0) {
                parts.push(`首 token ${formatLocalDuration(stats.firstTokenMs)}`)
            }

            if (stats.tokensPerSecond > 0) {
                parts.push(`速率 ${Math.round(stats.tokensPerSecond)} token/s`)
            }

            return parts.join('  ·  ')
        }

        const input = tokens.input
        const output = tokens.output
        const { raw, cached } = normalizeBadgeRawCached(tokens.rawInput, tokens.cachedInput, input)
        const effective = Math.max(0, raw - cached)
        let ecText = ''
        if (raw > 0 || cached > 0) {
            const pct = raw > 0 ? (Math.min(100, Math.round((cached / raw) * 10000) / 100)).toFixed(2) : '0.00'
            ecText = ` - E/C: ${effective.toLocaleString()}/${cached.toLocaleString()} (${pct}%)`
        }
        return `${model} - I/O: ${input.toLocaleString()}/${output.toLocaleString()}${ecText}`
    })

    /** 折叠时 title:多行详情(对齐原版 buildModelBadgeDetailTitle) */
    const badgeTitle = computed(() => {
        const model = badgeText.value || '-'
        const tokens = ioTokens.value

        if (props.nexoracode) {
            return badgeFullText.value.replace(/  ·  /g, '\n')
        }

        const input = tokens.input
        const output = tokens.output
        const { raw, cached } = normalizeBadgeRawCached(tokens.rawInput, tokens.cachedInput, input)
        let ecLine = ''
        if (raw > 0 || cached > 0) {
            const effective = Math.max(0, raw - cached)
            const pct = raw > 0 ? (Math.min(100, Math.round((cached / raw) * 10000) / 100)).toFixed(2) : '0.00'
            ecLine = `\nE/C: ${effective.toLocaleString()}/${cached.toLocaleString()} (${pct}%) [raw ${raw.toLocaleString()}]`
        }
        return `模型: ${model}\n输入: ${input.toLocaleString()} | 输出: ${output.toLocaleString()}${ecLine}`
    })

    function formatLocalDuration(milliseconds: number): string {
        const seconds = milliseconds / 1000

        return seconds < 60
            ? `${seconds.toFixed(1)}s`
            : `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(0)}s`
    }

    /** 是否有真实 token 数据(无数据时折叠显示,避免 0/0 噪音) */
    const hasIoData = computed(() => {
        const tokens = ioTokens.value

        return tokens.input > 0 || tokens.output > 0 || tokens.rawInput > 0
    })

    /** 读 metadata 字符串字段 */
    function readMetadataString(key: string): string {
        const metadata = messageMetadata()

        const value = metadata[key]

        return typeof value === 'string' ? value : ''
    }

    /** 消息 metadata(对齐原版 normalizeIoTokensPayload 读 io_tokens_cumulative / io_tokens_window) */
    function messageMetadata(): Record<string, unknown> {
        return (props.message.metadata && typeof props.message.metadata === 'object')
            ? props.message.metadata as Record<string, unknown>
            : {}
    }

    /** 整次 assistant 回复累计 I/O token;最后一轮 window 仅供 CTX 卡片使用 */
    const ioTokens = computed(() => {
        const messagePayload: Record<string, unknown> = {
            ...messageMetadata(),
            usage: props.message.usage,
        }

        if (props.message.io_tokens_window !== undefined) {
            messagePayload.io_tokens_window = props.message.io_tokens_window
        }

        if (props.message.io_tokens_cumulative !== undefined) {
            messagePayload.io_tokens_cumulative = props.message.io_tokens_cumulative
        }

        const tokens = readMessageIoTokens(messagePayload)

        return hasAnyIo(tokens.cumulative) ? tokens.cumulative : tokens.round
    })

    /** 知识来源按钮由 MarkdownView 捕获,向 ChatView 转发以打开 KnowledgeViewer。 */
    function handleKnowledgeReference(reference: KnowledgeReference): void {
        emit('open-knowledge', reference)
    }

    async function handleCopy(): Promise<void> {
        try {
            await navigator.clipboard.writeText(props.message.content || '')

            showToast('已复制', 'success')
        } catch {
            showToast('复制失败', 'error')
        }
    }

    function handleDelete(): void {
        emit('delete', props.message)
    }

    /** 从这里创建分支:通知父级发起 fork(对齐原版 fork-conversation 按钮) */
    function handleFork(): void {
        emit('fork', props.message)
    }

    /** 切换到指定历史版本(对齐原版 switchVersion:verIndex 为 null 时不触发) */
    function handleSwitchVersion(versionIndex: number | null): void {
        if (versionIndex === null || versionIndex === undefined || Number.isNaN(Number(versionIndex))) {
            return
        }

        emit('switch-version', props.message, Number(versionIndex))
    }

    interface VersionVariant {
        content: string
        timestamp: string
        __serverIndex: number
        __isCurrent: boolean
    }

    /** 历史版本列表(v4 versions 优先，兼容旧 metadata.versions)。 */
    const versionVariants = computed<VersionVariant[]>(() => {
        const metadata = messageMetadata()
        const raw = Array.isArray(props.message.versions) ? props.message.versions : metadata.versions

        if (!Array.isArray(raw)) {
            return []
        }

        const variants: VersionVariant[] = []

        raw.forEach((entry, index) => {
            if (!entry || typeof entry !== 'object') {
                return
            }

            const record = entry as Record<string, unknown>
            const content = String(record.content || '').trim()

            if (!content) {
                return
            }

            variants.push({
                content: String(record.content || ''),
                timestamp: String(record.timestamp || ''),
                __serverIndex: index,
                __isCurrent: false,
            })
        })

        return variants
    })

    /** 版本导航信息(对齐原版 buildVersionNavigation:全部变体按时间戳排序后定位当前位次) */
    const versionNav = computed<{
        total: number
        current: number
        prevIndex: number | null
        nextIndex: number | null
    }>(() => {
        const currentVariant: VersionVariant = {
            content: props.message.content || '',
            timestamp: String(props.message.timestamp || ''),
            __serverIndex: versionVariants.value.length,
            __isCurrent: true,
        }
        const pool = [
            ...versionVariants.value,
            currentVariant,
        ]

        if (pool.length <= 1) {
            return { total: 1, current: 1, prevIndex: null, nextIndex: null }
        }

        const sorted = pool
            .map((variant, index) => ({ ...variant, __originOrder: index }))
            .sort((left, right) => {
                const leftTime = parseTimestamp(left.timestamp)
                const rightTime = parseTimestamp(right.timestamp)

                if (leftTime !== rightTime) {
                    return leftTime - rightTime
                }

                return left.__originOrder - right.__originOrder
            })
        const currentSignature = `${currentVariant.timestamp}::${currentVariant.content.slice(0, 120)}`
        let currentPosition = sorted.findIndex((variant) => {
            return `${variant.timestamp}::${variant.content.slice(0, 120)}` === currentSignature && variant.__isCurrent
        })

        if (currentPosition < 0) {
            currentPosition = sorted.length - 1
        }

        const previous = currentPosition > 0 ? sorted[currentPosition - 1] : null
        const next = currentPosition < sorted.length - 1 ? sorted[currentPosition + 1] : null

        return {
            total: sorted.length,
            current: currentPosition + 1,
            prevIndex: previous ? Number(previous.__serverIndex) : null,
            nextIndex: next ? Number(next.__serverIndex) : null,
        }
    })

    /** 解析变体时间戳(无效返回 0,对齐原版 normalizeVariantTimestamp) */
    function parseTimestamp(raw: string): number {
        const value = String(raw || '').trim()

        if (!value) {
            return 0
        }

        const parsed = Date.parse(value)

        return Number.isFinite(parsed) ? parsed : 0
    }

    interface MessageAttachment {
        type?: string
        mime?: string
        name?: string
        url: string
        asset_url?: string
        size?: number
        sandbox_path?: string
        /** 本地文件真实磁盘路径（NexoraCode 桌面端拖入，无 URL） */
        local_path?: string
    }

    /**
     * 归一化附件列表:url 取 asset_url || url(对齐原版 appendUserAttachments)。
     * 顶层 attachments 与 metadata.attachments 双源合并:
     * 旧后端把图片只写 metadata(顶层为空数组),新后端只写顶层;
     * 二选一会吞掉另一源——空数组也是数组,直接命中导致单图/单文件轮次在历史里渲染空白。
     */
    const attachments = computed<MessageAttachment[]>(() => {
        const metadata = messageMetadata()
        const primary = Array.isArray(props.message.attachments) ? props.message.attachments : []
        const legacy = Array.isArray(metadata.attachments) ? metadata.attachments as unknown[] : []
        const raw = [...primary, ...legacy]

        if (raw.length === 0) {
            return []
        }

        const seen = new Set<string>()
        const list: MessageAttachment[] = []

        raw.forEach((entry) => {
            if (!entry || typeof entry !== 'object') {
                return
            }

            const record = entry as Record<string, unknown>

            // 双源同时落库时会重复,按身份键去重(名称/路径/资产缺一即视为不同附件)
            const signature = [
                String(record.asset_id || ''),
                String(record.asset_url || ''),
                String(record.url || ''),
                String(record.sandbox_path || ''),
                String(record.stored_path || ''),
                String(record.name || ''),
                String(record.size || ''),
            ].join('|')

            if (seen.has(signature)) {
                return
            }

            seen.add(signature)

            // 本地文件（NexoraCode 桌面端拖入/粘贴）只有磁盘路径，
            // 图片经本地服务读出字节渲染，其余按文件胶囊展示。
            const localPath = String(record.local_path || '').trim()

            if (localPath) {
                list.push({
                    type: 'local_file',
                    mime: String(record.mime || '').toLowerCase(),
                    name: String(record.name || '').trim() || localPath.split(/[\\/]/).filter(Boolean).pop() || 'attachment',
                    url: `/nc/api/local-image?path=${encodeURIComponent(localPath)}`,
                    size: Number(record.size || 0),
                    sandbox_path: '',
                    local_path: localPath,
                })

                return
            }

            // 兼容旧会话：仅有 sandbox_path / stored_path 时即时合成下载链接（对齐原版旧数据）
            const sandbox = String(record.sandbox_path || record.stored_path || '').trim()
            const url = String(
                record.asset_url || record.url || (sandbox ? `/api/files/download?file_ref=${encodeURIComponent(sandbox)}&inline=1` : '')
            ).trim()

            if (!url) {
                return
            }

            list.push({
                type: String(record.type || '').toLowerCase(),
                mime: String(record.mime || '').toLowerCase(),
                name: String(record.name || '').trim() || 'attachment',
                url,
                size: Number(record.size || 0),
                sandbox_path: String(record.sandbox_path || ''),
            })
        })

        return list
    })

    /** 附件悬停提示：本地文件展示完整磁盘路径，其余按类型描述 */
    function attachmentTitle(att: MessageAttachment): string {
        if (att.type === 'local_file') {
            return `本地文件: ${att.local_path || att.name || ''}`
        }

        if (att.type === 'sandbox_file') {
            return `沙箱文件: ${att.sandbox_path || ''}`
        }

        return att.name || 'attachment'
    }

    /** 附件图标：本地文件用磁盘图标，其余按类型区分 */
    function attachmentIconClass(att: MessageAttachment): string {
        if (att.type === 'local_file') {
            return 'fa-solid fa-hard-drive'
        }

        if (att.type === 'sandbox_file') {
            return 'fa-solid fa-folder-tree'
        }

        return att.type === 'text' ? 'fa-regular fa-file-lines' : 'fa-regular fa-file'
    }

    /** 图片附件:type 为 image/image_url 或 mime 以 image/ 开头，兼容旧 sandbox_file 按扩展名判断(对齐原版缩略图) */
    const imageAttachments = computed(() => {
        return attachments.value.filter((att) => {
            if (att.type === 'image' || att.type === 'image_url') {
                return true
            }

            if ((att.mime || '').startsWith('image/')) {
                return true
            }

            // 本地文件按扩展名判定：非图片的 local_file 仍是文件胶囊
            const name = String(att.name || att.sandbox_path || att.local_path || '').toLowerCase()

            return /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name)
        })
    })

    /** 其余附件(文件胶囊) */
    const fileAttachments = computed(() => {
        return attachments.value.filter((att) => !imageAttachments.value.includes(att))
    })

    /** 是否含图片附件(决定 message-attachments 是否加 file-list 类) */
    const hasImageAttachments = computed(() => imageAttachments.value.length > 0)

    /** 文件大小格式化(对齐原版 chat_files.js formatFileSize)
        无有效体积时返回空字符串:本地拖入文件不经上传、前端拿不到字节数,
        不显示体积而不是显示误导性的 "0 B" */
    function formatFileSize(bytes?: number): string {
        const n = Number(bytes || 0)

        if (!Number.isFinite(n) || n <= 0) {
            return ''
        }

        const units = ['B', 'KB', 'MB', 'GB', 'TB']
        let val = n
        let idx = 0

        while (val >= 1024 && idx < units.length - 1) {
            val /= 1024
            idx += 1
        }

        return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`
    }
</script>

<style scoped>
    /* 正文流式尾标光标(DeepSeek 风格:文本末尾闪烁方块,仅合成器层动画不阻塞主线程) */
    /* 正文尾标(stream-caret)显示时,隐藏 legacy pending ●(style.css .message-content::after),
       避免同一消息内两个闪烁指示重复;思考/等待首 token 阶段(无正文尾标)保留 ● */
    .message.assistant.pending.stream-caret-active .message-content::after {
        display: none;
    }

    .message.assistant.pending.output-finished .message-content::after {
        display: none;
    }

    /* 版本切换器(对齐原版 style.css .version-switcher/.btn-ver) */
    .version-switcher {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-right: 2px;
        font-size: 11px;
        color: var(--color-text-secondary);
    }

    .btn-ver {
        border: 1px solid var(--color-border);
        background: var(--color-bg-elevated);
        color: var(--color-text-secondary);
        width: 20px;
        height: 20px;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
    }

    .btn-ver:hover:not(:disabled) {
        background: var(--color-bg-sunken);
        color: var(--color-text-primary);
    }

    .btn-ver:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }

    /* ===== Workspace 草稿小卡片(随参数流式呈现,替代折叠工具行) ===== */
    .draft-call-card {
        max-width: 640px;
        /* 在 message-content 内水平居中(左右 auto),与上下内容留 6px 间距 */
        margin: 6px auto;
        border: 1px solid var(--color-border);
        border-radius: 12px;
        background: var(--color-bg-elevated);
        padding: 12px 14px;
    }

    .draft-call-head {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }

    .draft-call-icon {
        width: 26px;
        height: 26px;
        border: 1px solid var(--color-border);
        border-radius: 7px;
        background: var(--color-bg-sunken);
        color: var(--color-text-secondary);
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
    }

    .draft-call-kicker {
        color: var(--color-accent-text);
        font-size: 12px;
        font-weight: 700;
        flex: 0 0 auto;
    }

    .draft-call-title {
        flex: 1 1 auto;
        min-width: 0;
        color: var(--color-text-primary);
        font-size: 14px;
        font-weight: 650;
        line-height: 1.4;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .draft-call-state {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex: 0 0 auto;
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 600;
    }

    .draft-call-state.is-success {
        color: var(--color-success-text);
    }

    .draft-call-state.is-failed {
        color: var(--color-danger-text);
    }

    .draft-call-content {
        margin-top: 10px;
        color: var(--color-text-primary);
        font-size: 14px;
        line-height: 1.7;
        overflow-wrap: anywhere;
    }

    .draft-call-error {
        margin-top: 8px;
        color: var(--color-danger-text);
        font-size: 12px;
        line-height: 1.5;
    }

    /* 知识 diff 伪工具（复用 tool-usage，但内容为 + / - 列表） */
    .knowledge-diff-tool .tool-output {
        display: grid;
        gap: 4px;
        padding: 8px 12px 10px;
    }

    .knowledge-diff-row {
        display: flex;
        gap: 8px;
        font-size: 12px;
        line-height: 1.5;
    }

    .knowledge-diff-row.added {
        color: #15803d;
    }

    .knowledge-diff-row.removed {
        color: #b91c1c;
    }

    .knowledge-diff-sign {
        width: 12px;
        flex: 0 0 12px;
        font-weight: 700;
        text-align: center;
    }

    /* ---------- 过程折叠区 ----------
     * 收尾后,最终回复之前的全部内容(思考/工具/过程正文)统一收起,
     * 只留最终回复平铺。最终回复渲染在折叠容器之外,不受容器塌陷影响。
     *
     * 视觉沿用执行流程时间线语言(节点圆点 + 灰色标题 + 无边框透明底),
     * 与思考行/工具行保持同一层级观感,而不是另起一套胶囊控件。
     */
    .process-section-toggle {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        max-width: 100%;
        margin: 7px 0 7px -16px;
        padding: 2px 8px 2px 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--color-text-secondary);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.6;
        cursor: pointer;
        user-select: none;
        transition: color 0.16s ease;
    }

    .process-section-toggle:hover {
        color: var(--color-text-primary);
    }

    /* 节点圆点:与 execution-flow-node 同规格,左缩进对齐时间线竖线 */
    .process-section-node {
        position: relative;
        z-index: 1;
        flex: 0 0 8px;
        width: 8px;
        height: 8px;
        margin-left: 4px;
        border-radius: 50%;
        background: var(--color-scrollbar-thumb);
        transition: background 0.16s ease;
    }

    .process-section-toggle:hover .process-section-node,
    .process-section-toggle.expanded .process-section-node {
        background: var(--color-text-secondary);
    }

    .process-section-chevron {
        flex: none;
        font-size: 10px;
        opacity: 0.7;
        transition: transform 0.24s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .process-section-toggle.expanded .process-section-chevron {
        transform: rotate(90deg);
    }

    .process-section-label {
        flex: none;
        font-weight: 600;
        white-space: nowrap;
    }

    .process-section-summary {
        min-width: 0;
        color: var(--color-text-secondary);
        font-size: 12px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* 折叠动画:用 grid-template-rows 0fr→1fr 过渡,无需测量内容高度,
     * 长列表也不会像 max-height 那样出现过渡提前结束或撑爆的问题。
     * inner 层 overflow: hidden 是 0fr 生效的必要条件(否则内容溢出仍可见)。
     */
    .process-section-body {
        display: grid;
        grid-template-rows: 1fr;
        transition: grid-template-rows 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .process-section-inner {
        min-height: 0;
        overflow: hidden;
    }

    .process-section-body.is-collapsed {
        grid-template-rows: 0fr;
    }

    @media (prefers-reduced-motion: reduce) {
        .process-section-body,
        .process-section-chevron,
        .process-section-node {
            transition: none;
        }
    }
</style>
