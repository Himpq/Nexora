<!--
    ChatInput.vue — 消息输入区(72px 紧凑单行:工具簇 / 正文 / 状态+发送 同排)

    结构:
      input-wrapper > input-container.composer-compact(单行 flex)
        > input-options(左侧工具簇:上传/Thinking/Search/Tools)
        > textarea#messageInput(flex:1 自适应)
        > input-footer(右侧:token 簇 + 折叠按钮 + sendBtn)
    多行输入时容器增高(is-multiline 改为底对齐),收起态(44px 圆钮)见 chat-input.css。
-->

<template>
    <div class="input-dock" :class="{ 'input-dock-collapsed': inputDockCollapsed }">
        <!-- 待发送附件条(对齐原版 filePreviewArea:卡片式预览,右上角删除) -->
        <div
            v-if="attachmentList.length"
            class="input-attachments"
            id="filePreviewArea"
            @wheel="handleAttachmentsWheel"
        >
            <div
                v-for="(att, index) in attachmentList"
                :key="`${att.local_path || att.sandbox_path || att.name}-${index}`"
                class="upload-preview-card"
                :class="isImageAttachment(att) ? 'is-image' : 'is-file'"
            >
                <button type="button" class="upload-preview-remove" title="移除" @click="emit('remove-attachment', index)">
                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>

                <div class="upload-preview-media">
                    <img
                        v-if="isImageAttachment(att)"
                        :src="attachmentPreviewUrl(att)"
                        :alt="attachmentDisplayName(att)"
                        loading="lazy"
                    >
                    <i v-else :class="attachmentIconClass(att)" aria-hidden="true"></i>
                </div>

                <div class="upload-preview-body">
                    <div class="upload-preview-title" :title="att.local_path || att.sandbox_path || att.name">{{ attachmentDisplayName(att) }}</div>
                    <div class="upload-preview-meta">{{ attachmentMeta(att) }}</div>
                </div>
            </div>
        </div>

        <div
            id="inputWrapper"
            class="input-wrapper"
            :class="{ 'input-wrapper-collapsed': inputWrapperCollapsed }"
        >
            <NexoraCodeMessageQueue
                v-if="(isNexoraCode || isRemote) && !collapsed"
                :items="queueItems"
                :paused="queuePaused"
                :busy="queueBusy"
                :streaming="streaming"
                @edit="(id, message) => emit('queue-edit', id, message)"
                @remove="(id) => emit('queue-remove', id)"
                @steer="(id) => emit('queue-steer', id)"
            />
            <div
                class="input-container composer-compact"
                :class="{ 'input-collapsed': inputContainerCollapsed, 'is-multiline': isMultiline, 'tools-mode-menu-open': toolsMenuOpen, 'file-drop-active': isDragOver }"
                @dragover.prevent="handleDragOver"
                @dragleave="handleDragLeave"
                @drop="handleDrop"
            >
                <!-- 行内工具簇(左侧):上传 / Thinking / Search / Tools —— 与正文同排,不占独立行 -->
                <div class="input-options">
                    <div class="input-options-tools">
                        <div class="input-options-tools-inner" :class="{ 'tools-mode-menu-open': toolsMenuOpen }">
                            <!--
                                云端专属控件整体隐去于 remote 形态:附件进的是云端沙箱,
                                Search/Tools 是云端 Agent 开关;Thinking 同时提供给 NexoraCode。
                            -->
                            <template v-if="isCloud">
                                <label
                                    class="composer-chip composer-chip-upload"
                                    :title="uploadingFiles ? '上传中...' : 'Upload File / Image'"
                                    :class="{ 'is-uploading': uploadingFiles }"
                                >
                                    <input type="file" id="fileInput" style="display:none" multiple @change="handleFileSelection">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
                                    </svg>
                                </label>
                            </template>

                            <button
                                v-if="isCloud || isNexoraCode || isRemote"
                                type="button"
                                class="composer-chip composer-chip-thinking"
                                :class="{ 'is-active': enableThinking }"
                                :title="thinkingSwitchTitle"
                                :aria-pressed="enableThinking"
                                :disabled="thinkingSwitchDisabled"
                                @click="enableThinking = !enableThinking"
                            >
                                <i class="fa-solid fa-brain" aria-hidden="true"></i>
                            </button>

                            <template v-if="isCloud">
                                <button
                                    type="button"
                                    class="composer-chip composer-chip-search"
                                    :class="{ 'is-active': enableWebSearch }"
                                    :title="enableWebSearch ? 'Web Search: On' : 'Web Search: Off'"
                                    :aria-pressed="enableWebSearch"
                                    @click="enableWebSearch = !enableWebSearch"
                                >
                                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                                </button>

                                <!-- Tools 模式下拉(复用通用 GDDP SettingSelect,icon + 当前模式) -->
                                <SettingSelect
                                    v-model="toolsMode"
                                    :options="toolsModes"
                                    popover-key="tools-menu"
                                    placement="top"
                                    class="chat-tools-select"
                                    prefix-icon="fa-solid fa-screwdriver-wrench"
                                />
                            </template>
                            <NexoraCodePermissionMenu
                                v-if="isNexoraCode || (isRemote && remoteDeviceId)"
                                :selected-model-id="permissionModelId"
                                :remote-device-id="isRemote ? remoteDeviceId : undefined"
                                :conversation-id="isNexoraCode ? activeConversationId : (isRemote ? remoteConversationId : undefined)"
                            />
                        </div>
                    </div>
                </div>

                <textarea
                    id="messageInput"
                    ref="inputRef"
                    :placeholder="placeholder || 'Type a message...'"
                    rows="1"
                    :value="draft"
                    @input="handleInput"
                    @keydown="handleKeydown"
                    @paste="handlePaste"
                >                </textarea>

                <!-- 上下文/队列状态簇:作为容器独立子级(桌面与 footer 同排视觉不变;
                    手机 Grid 布局放工具行右端作锚点,平衡整行)。
                    RemoteControl 与 NexoraCode 形态只保留上下文窗口圆环 + CTX 文本，
                    使用所选电脑模型的 context_window 与远程会话消息的 io_tokens_window；
                    TK 累计计数仍仅云端显示。 -->
                <div v-if="isCloud || isNexoraCode || isRemote" class="token-footer-left">
                    <span
                        v-if="isCloud && conversationStore.queueCount > 0"
                        class="queue-badge"
                        title="待发送消息数"
                    >
                        <i class="fa-solid fa-layer-group" aria-hidden="true"></i>
                        {{ conversationStore.queueCount }}
                    </span>

                    <button
                        type="button"
                        class="token-budget-mini"
                        id="tokenBudgetMini"
                        title="查看上下文窗口"
                        aria-label="查看上下文窗口"
                        @click.stop="toggleTokenBudgetCard($event)"
                    >
                        <span
                            class="token-budget-ring"
                            id="tokenBudgetRing"
                            :style="{ '--tb-color': tokenRing.color, '--tb-angle': `${tokenRing.angle}deg` }"
                        ></span>
                    </button>
                    <button
                        type="button"
                        class="token-budget-usage"
                        id="tokenBudgetUsage"
                        :title="hoverText"
                        :style="{ color: tokenRing.color }"
                        @click.stop="toggleTokenBudgetCard($event)"
                    >
                        {{ ctxText }}
                    </button>
                    <button
                        v-if="isCloud"
                        type="button"
                        class="token-mini"
                        id="tokenDisplay"
                        title="查看 Token 使用详情"
                        aria-label="查看 Token 使用详情"
                        @click="emit('open-token-detail')"
                    >
                        TK <span id="totalInputTokens">{{ tokenMiniInput }}</span> / <span id="totalOutputTokens">{{ tokenMiniOutput }}</span>
                    </button>
                </div>

                <div class="input-footer">
                    <button
                        type="button"
                        class="btn-icon-small input-collapse-btn"
                        id="inputCollapseBtn"
                        :title="collapsed ? '展开输入框' : '折叠输入框'"
                        :aria-label="collapsed ? '展开输入框' : '折叠输入框'"
                        :aria-expanded="!collapsed"
                        @click="toggleCollapsed"
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline :points="collapsed ? '18 15 12 9 6 15' : '6 9 12 15 18 9'"></polyline>
                        </svg>
                    </button>

                    <button
                        id="sendBtn"
                        class="btn-send"
                        :disabled="(sendDisabled || queueBusy) && !stopMode"
                        :class="{ 'stop-mode': stopMode }"
                        :title="stopMode ? '停止生成' : (isNexoraCode && streaming ? '加入队列' : '发送消息')"
                        @click="handleSendOrStop"
                    >
                        <template v-if="!stopMode">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <line x1="22" y1="2" x2="11" y2="13"></line>
                                <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                            </svg>
                        </template>
                        <template v-else>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                <rect x="6" y="6" width="12" height="12" rx="2"></rect>
                            </svg>
                        </template>
                    </button>
                </div>
            </div>
        </div>

        <!-- 上下文窗口卡片:点击 tokenBudgetMini / tokenBudgetUsage 触发(对齐原版 #tokenBudgetTooltip) -->
        <TokenBudgetCard
            :popover-key="tokenBudgetPopoverKey"
            :open="tokenBudgetCardOpen"
            :model="tipModel"
            :trigger="cardTrigger"
            :estimated="usedEstimated"
            @open-token-detail="emit('open-token-detail')"
            @close="closePopover(tokenBudgetPopoverKey)"
        />
    </div>
</template>

<script setup lang="ts">
    import { computed, onMounted, ref, useId, watch } from 'vue'

    import type { AttachmentInput } from '@/api/attachments'
    import { uploadFile } from '@/api/files-center'
    import { readClipboardImages, uploadClipboardImage } from '@/bridge/clipboardImage'
    import { useConversationStore } from '@/stores/conversation'
    import { useModelStore } from '@/stores/model'
    import { showToast } from '@/stores/notify'
    import {
        buildTokenBudgetHoverText,
        buildTokenBudgetTooltipModel,
        computeContextWindowUsedTokens,
        estimateStreamTokensByText,
        normalizeContextWindow,
        readLastAssistantIoTokens,
        safeTokenInt,
    } from '@/stream/tokenBudget'
    import { closePopover, openPopover, overlay } from '@/ui/overlay'
    import { clearDraft, loadDraft, saveDraft } from '@/composables/useChatDraft'
    import SettingSelect from '@/ui/settings/SettingSelect.vue'
    import TokenBudgetCard from '@/components/TokenBudgetCard.vue'
    import NexoraCodePermissionMenu from '@/components/nexoracode/NexoraCodePermissionMenu.vue'
    import NexoraCodeMessageQueue from '@/components/nexoracode/NexoraCodeMessageQueue.vue'
    import type { LocalQueueItem } from '@/api/nexoracodeQueue'
    import '@/styles/nexoracode-permissions.css'

    interface ContextUsageMessage {
        role?: string
        content?: unknown
        metadata?: unknown
        usage?: unknown
        io_tokens_window?: unknown
        io_tokens_cumulative?: unknown
    }

    const props = withDefaults(defineProps<{
        /** 待发送附件列表(由 ChatView 管理,发送成功后清空) */
        attachments?: AttachmentInput[]
        /**
         * 输入坞形态:
         *   cloud  —— 走云端 Agent,附件/Thinking/Search/Tools 与 CTX 计数齐全;
         *   remote —— 同一套输入坞,但内容下发给电脑,这些云端专属控件整体隐去
         *              (附件/Search/Tools 不适用;Thinking、CTX 与权限由电脑端配置提供)。
         *   nexoracode —— 使用电脑端 Agent,显示 Thinking 与本地工具权限菜单。
         */
        variant?: 'cloud' | 'remote' | 'nexoracode'
        /** RemoteControl 当前会话消息，用于按电脑侧 token_usage 计算上下文窗口。 */
        contextMessages?: ContextUsageMessage[]
        contextTokenProfile?: Record<string, unknown>
        /** RemoteControl 当前模型的上下文窗口上限。 */
        contextWindow?: number
        /** NexoraCode 或 RemoteControl 当前模型的 Thinking 请求协议。 */
        thinkingProtocol?: string
        /** RemoteControl 目标电脑与模型，用于代理本地权限设置。 */
        remoteDeviceId?: string
        /** RemoteControl 当前远程会话 id：权限/模型按会话独立保存时用它定位。 */
        remoteConversationId?: string
        permissionModelId?: string
        /** remote 形态下由远程任务状态机驱动发送/停止按钮,不再看云端会话。 */
        streaming?: boolean
        queueItems?: LocalQueueItem[]
        queuePaused?: boolean
        queueBusy?: boolean
        /** 历史窗口初次载入时禁止发送，避免新消息索引早于尚未加载的历史。 */
        sendDisabled?: boolean
        /** 草稿命名空间:remote 传远程会话 id,避免与云端会话草稿串台。 */
        draftKey?: string
        placeholder?: string
    }>(), {
        attachments: undefined,
        variant: 'cloud',
        contextMessages: undefined,
        contextTokenProfile: undefined,
        contextWindow: undefined,
        thinkingProtocol: undefined,
        remoteDeviceId: '',
        remoteConversationId: '',
        permissionModelId: '',
        streaming: false,
        queueItems: () => [],
        queuePaused: false,
        queueBusy: false,
        sendDisabled: false,
        draftKey: '',
        placeholder: '',
    })

    const emit = defineEmits<{
        send: [content: string, options: {
            enableThinking: boolean
            enableWebSearch: boolean
            enableTools: boolean
            /** Tools 模式原值(auto_off/force/off),发送链路透传给后端 tool_mode */
            toolsMode: string
        }]
        stop: []
        'queue-edit': [id: string, message: string]
        'queue-remove': [id: string]
        'queue-steer': [id: string]
        'queue-send': [content: string, thinking: boolean, complete: (accepted: boolean) => void]
        /** 移除某条待发送附件 */
        'remove-attachment': [index: number]
        /** 直选文件上传完成:父级并入待发送附件列表 */
        'files-uploaded': [attachments: AttachmentInput[]]
        /** 打开 Token 详情弹窗(GDDP) */
        'open-token-detail': []
    }>()

    const conversationStore = useConversationStore()
    const modelStore = useModelStore()

    /** 是否云端形态:决定云端专属控件(工具簇/CTX 计数)是否渲染。 */
    const isCloud = computed(() => props.variant === 'cloud')
    const isNexoraCode = computed(() => props.variant === 'nexoracode')
    const isRemote = computed(() => props.variant === 'remote')
    const remoteDeviceId = computed(() => String(props.remoteDeviceId || '').trim())
    const remoteConversationId = computed(() => String(props.remoteConversationId || '').trim())
    const permissionModelId = computed(() => props.permissionModelId || modelStore.selectedId)

    /** 本地形态下当前会话 id：工具权限按会话独立保存，菜单据此读写本会话的设置。 */
    const activeConversationId = computed(() => String(conversationStore.currentId || '').trim())

    /** 草稿命名空间:remote 用远程会话 id,云端沿用当前会话 id。 */
    const draftNamespace = computed(() => props.draftKey || conversationStore.currentId)

    const draft = ref('')
    const inputRef = ref<HTMLTextAreaElement | null>(null)

    /** 是否多行输入:容器由垂直居中切为底对齐,工具簇/发送按钮贴近末行(对齐主流聊天输入框) */
    const isMultiline = ref(false)

    /** 恢复当前会话草稿(挂载与切换对话时调用):回到上次未发送的文字,并同步输入框高度 */
    function restoreDraft(): void {
        const saved = loadDraft(draftNamespace.value)

        if (saved === draft.value) {
            return
        }

        draft.value = saved

        const el = inputRef.value

        if (el) {
            el.value = saved

            autoResize()
        }
    }

    onMounted(() => {
        restoreDraft()
    })

    // 切换对话/新建对话:换回该会话的草稿
    watch(draftNamespace, () => {
        restoreDraft()
    })

    // 输入即按会话落缓存(防刷新丢失);草稿清空时自动移除该会话缓存
    watch(draft, (text) => {
        saveDraft(draftNamespace.value, text)
    })

    /** 附件列表(空值安全:父级未传时为空数组) */
    const attachmentList = computed(() => props.attachments || [])

    /** 输入区偏好(Thinking/Search/Tools)localStorage 键,对齐原版 CHAT_COMPOSER_PREFS_KEY */
    const COMPOSER_PREFS_KEY = 'nexora_chat_composer_prefs_v1'

    interface ComposerPrefs {
        thinking: boolean
        search: boolean
        toolsMode: string
    }

    const toolsModes = [
        { value: 'off', label: 'Off' },
        { value: 'auto_off', label: 'Auto(OFF)' },
        { value: 'force', label: 'Force' },
    ]

    /** 读取输入区偏好缓存(缺失/损坏返回空对象) */
    function readComposerPrefs(): Partial<ComposerPrefs> {
        try {
            const raw = localStorage.getItem(COMPOSER_PREFS_KEY)

            if (!raw) {
                return {}
            }

            const parsed = JSON.parse(raw) as Partial<ComposerPrefs>

            return parsed && typeof parsed === 'object' ? parsed : {}
        } catch {
            return {}
        }
    }

    /** 写入输入区偏好缓存(失败静默,不影响输入区使用) */
    function writeComposerPrefs(prefs: ComposerPrefs): void {
        try {
            localStorage.setItem(COMPOSER_PREFS_KEY, JSON.stringify(prefs))
        } catch {
            // 缓存写入失败不影响输入区使用
        }
    }

    /** 归一化 Tools 模式:非法值回退 auto_off(对齐原版 normalizeToolsMode) */
    function normalizeToolsMode(raw: unknown): string {
        const value = String(raw || '').trim()

        return toolsModes.some((item) => item.value === value) ? value : 'auto_off'
    }

    /** 输入区偏好:优先恢复本地缓存,无缓存用默认(Thinking 关 / Search 开 / Tools auto_off) */
    const composerPrefs = readComposerPrefs()

    const enableThinking = ref(typeof composerPrefs.thinking === 'boolean' ? composerPrefs.thinking : false)
    const enableWebSearch = ref(typeof composerPrefs.search === 'boolean' ? composerPrefs.search : true)

    const thinkingProtocol = computed(() => {
        if (isRemote.value) {
            return String(props.thinkingProtocol || 'none')
        }

        return String(modelStore.selectedModel?.thinking_protocol || 'none')
    })
    const thinkingSwitchDisabled = computed(() =>
        (isNexoraCode.value || isRemote.value) && thinkingProtocol.value === 'none'
    )
    const thinkingSwitchTitle = computed(() => {
        if (thinkingSwitchDisabled.value) {
            return '请先在电脑端 Provider 设置中选择 Thinking 协议'
        }

        return enableThinking.value ? 'Deep Thinking: On' : 'Deep Thinking: Off'
    })

    /** 输入区折叠状态(容器与 wrapper 同步单段收缩,按钮随卡片右缘平滑滑入右下角,不会先居中再跳变) */
    const collapsed = ref(false)
    const inputContainerCollapsed = ref(false)
    const inputWrapperCollapsed = ref(false)

    /** input-dock 收起态:dock 保持自然高度(不清零),按钮始终可见可点 */
    const inputDockCollapsed = ref(false)

    /** Tools 模式(对齐原版 auto_off 默认);下拉状态由浮层协调器管理 */
    const toolsMode = ref(normalizeToolsMode(composerPrefs.toolsMode))
    const toolsMenuOpen = computed(() => overlay.popover === 'tools-menu')

    /** 生成中:输入框保持可用,发送按钮切换为"停止"。
     *  remote 形态由远程任务状态机决定,云端形态看当前会话。 */
    const streaming = computed(() => isCloud.value
        ? conversationStore.currentConversationGenerating
        : props.streaming)

    // 本地生成中有文字时发送入队，清空文字后恢复停止按钮。
    const stopMode = computed(() => streaming.value && !(isNexoraCode.value && draft.value.trim()))

    /** CTX 显示:当前模型上下文窗口(对齐原版 tokenBudgetUsage) */
    const ctxText = computed(() => {
        return tokenRing.value.text
    })

    /** token 画像(prompt_token_profile 块,CTX/卡片数据源) */
    const tokenProfile = computed(() => {
        if (props.contextTokenProfile) {
            return props.contextTokenProfile as Record<string, unknown>
        }

        if (isRemote.value) {
            return {}
        }

        return (conversationStore.streamTokenProfile || {}) as Record<string, unknown>
    })
    const contextMessages = computed(() => props.contextMessages || conversationStore.messages)
    const contextWindow = computed(() => {
        if (isRemote.value) {
            return normalizeContextWindow(props.contextWindow)
        }

        return normalizeContextWindow(props.contextWindow ?? modelStore.selectedModel?.context_window)
    })

    /**
     * 本轮上下文真实占用:优先最后一条助手消息 io_tokens_window 的 raw_input
     * (完整 prompt 口径,含缓存命中历史);缺失时回退 input 补全或文本估算。
     */
    const ctxUsed = computed(() => {
        const systemTokens = safeTokenInt(tokenProfile.value.system_tokens)
        const toolsTokens = safeTokenInt(tokenProfile.value.tools_tokens)
        const ioTokens = readLastAssistantIoTokens(contextMessages.value)
        const historyText = contextMessages.value.map((m) => String(m.content || '')).join('')

        // input 是缓存计费增量(命中缓存的历史不计入),不能代表窗口占用;
        // 只有 raw_input 缺失时才走"增量+固定部分"补全公式(responses 续接场景)。
        if (ioTokens.round.rawInput > 0) {
            return ioTokens.round.rawInput
        }

        const roundInput = ioTokens.round.input > 0 ? ioTokens.round.input : estimateStreamTokensByText(historyText)

        return computeContextWindowUsedTokens({ roundInput, systemTokens, toolTokens: toolsTokens })
    })

    /** 是否估算口径(本轮无真实 usage 数据,展示"近似/上限估算"标注) */
    const usedEstimated = computed(() => {
        const ioTokens = readLastAssistantIoTokens(contextMessages.value)

        return ioTokens.round.input <= 0 && ioTokens.round.rawInput <= 0
    })

    /** 上下文窗口卡片数据模型(对齐原版 buildTokenBudgetTooltipModel) */
    const tipModel = computed(() => {
        const limit = contextWindow.value
        const ioTokens = readLastAssistantIoTokens(contextMessages.value)

        return buildTokenBudgetTooltipModel({
            limit,
            used: ctxUsed.value,
            contextOn: true,
            totalInput: ioTokens.round.input,
            rawInput: ioTokens.round.rawInput,
            cumulativeInput: ioTokens.cumulative.input,
            cachedInput: ioTokens.round.cachedInput,
            systemTokens: safeTokenInt(tokenProfile.value.system_tokens),
            toolTokens: safeTokenInt(tokenProfile.value.tools_tokens),
            estimated: usedEstimated.value,
        })
    })

    /** usage 悬浮提示文本(对齐原版 buildTokenBudgetHoverText) */
    const hoverText = computed(() => buildTokenBudgetHoverText(tipModel.value))

    /** 每个输入框独占弹层标识,后台保留的 Remote/其他聊天不能开关当前卡片。 */
    const tokenBudgetPopoverKey = `token-budget-card-${useId()}`
    const cardTrigger = ref<HTMLElement | null>(null)
    const tokenBudgetCardOpen = computed(() => overlay.popover === tokenBudgetPopoverKey)

    /** 点击 tokenBudgetMini / tokenBudgetUsage 切换上下文窗口卡片(对齐原版 bindTokenBudgetTooltipTriggers) */
    function toggleTokenBudgetCard(event: Event): void {
        cardTrigger.value = (event.currentTarget as HTMLElement) || null

        const stage = cardTrigger.value?.closest('.tool-stage-focus.is-focused')

        if (stage) {
            console.info('[ToolStageFocus] Token card toggled', {
                triggerId: cardTrigger.value?.id,
                opening: !tokenBudgetCardOpen.value,
                expanded: stage.classList.contains('is-chat-expanded'),
            })
        }

        if (tokenBudgetCardOpen.value) {
            closePopover(tokenBudgetPopoverKey)

            return
        }

        openPopover(tokenBudgetPopoverKey)
    }

    /** 上下文圆环:用量/预算 conic-gradient(对齐原版 renderTokenBudgetUi) */
    const tokenRing = computed(() => {
        const limit = contextWindow.value
        const used = ctxUsed.value

        if (limit <= 0) {
            return {
                angle: 0,
                color: '#64748b',
                text: used > 0 ? `CTX ${used.toLocaleString()}/未配置` : 'CTX --/未配置',
            }
        }

        const ratio = Math.max(0, Math.min(1, used / limit))
        let color = '#22c55e'

        if (ratio >= 0.8) {
            color = '#ef4444'
        } else if (ratio >= 0.6) {
            color = '#f59e0b'
        }

        return {
            angle: Math.round(ratio * 360),
            color,
            text: `CTX ${used.toLocaleString()}/${limit.toLocaleString()}`,
        }
    })

    /** 附件大小展示(对齐原版 formatFileSize) */
    function formatSize(size?: number): string {
        const bytes = Number(size || 0)

        if (!Number.isFinite(bytes) || bytes <= 0) {
            return ''
        }

        if (bytes >= 1024 * 1024) {
            return `${(bytes / 1024 / 1024).toFixed(1)}MB`
        }

        if (bytes >= 1024) {
            return `${(bytes / 1024).toFixed(1)}KB`
        }

        return `${bytes}B`
    }

    /** 附件显示名(对齐原版 getUploadPreviewDisplayName:取路径末段) */
    function attachmentDisplayName(att: AttachmentInput): string {
        const raw = String(att.name || att.original_name || att.sandbox_path || '').trim()

        if (!raw) {
            return '未命名'
        }

        const parts = raw.split(/[\\/]/).filter(Boolean)

        return String(parts[parts.length - 1] || raw).trim() || '未命名'
    }

    /** 附件类型(对齐原版 getUploadPreviewMeta:扩展名 + 大小) */
    function attachmentMeta(att: AttachmentInput): string {
        const name = attachmentDisplayName(att).toLowerCase()
        const ext = name.includes('.') ? name.split('.').pop() || '' : ''
        const size = formatSize(att.size)

        return [ext || 'file', size].filter(Boolean).join(' · ')
    }

    /** 是否图片附件(原版 type=image 显缩略图;本端按扩展名推断) */
    function isImageAttachment(att: AttachmentInput): boolean {
        const name = String(att.name || att.original_name || att.sandbox_path || att.local_path || '').toLowerCase()

        return /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name)
    }

    /**
     * 图片附件预览 URL。
     *
     * 本地文件只有磁盘路径，没有可访问 URL，走本地服务 /nc/api/local-image 读出字节；
     * 云端沙箱文件仍走文件中心 inline 下载。
     */
    function attachmentPreviewUrl(att: AttachmentInput): string {
        const localPath = String(att.local_path || '').trim()

        if (localPath) {
            return `/nc/api/local-image?path=${encodeURIComponent(localPath)}`
        }

        const fileRef = String(att.sandbox_path || att.stored_path || '').trim()

        if (!fileRef) {
            return ''
        }

        return `/api/files/download?file_ref=${encodeURIComponent(fileRef)}&inline=1`
    }

    /** 文件附件图标(对齐原版 getUploadPreviewIconClass) */
    function attachmentIconClass(att: AttachmentInput): string {
        const name = attachmentDisplayName(att).toLowerCase()

        if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.csv')) return 'fa-regular fa-file-lines'
        if (name.endsWith('.pdf')) return 'fa-regular fa-file-pdf'
        if (name.endsWith('.doc') || name.endsWith('.docx')) return 'fa-regular fa-file-word'
        if (name.endsWith('.xls') || name.endsWith('.xlsx')) return 'fa-regular fa-file-excel'
        if (name.endsWith('.ppt') || name.endsWith('.pptx')) return 'fa-regular fa-file-powerpoint'
        if (name.endsWith('.zip') || name.endsWith('.rar') || name.endsWith('.7z') || name.endsWith('.tar') || name.endsWith('.gz')) return 'fa-regular fa-file-zipper'
        if (name.endsWith('.json') || name.endsWith('.yaml') || name.endsWith('.yml') || name.endsWith('.xml')) return 'fa-regular fa-file-code'

        return 'fa-regular fa-file'
    }

    /** TK mini 输入/输出展示(当前会话累计基数 + 流式增量,数据源 conversation store) */
    const tokenMiniInput = computed(() => conversationStore.tokenMiniText.input)
    const tokenMiniOutput = computed(() => conversationStore.tokenMiniText.output)

    function handleInput(event: Event): void {
        draft.value = (event.target as HTMLTextAreaElement).value

        autoResize()
    }

    /** 直选上传进行中(防重入,按钮置灰) */
    const uploadingFiles = ref(false)

    /** 拖拽悬停高亮(对齐原版 input-container.file-drop-active) */
    const isDragOver = ref(false)

    function handleDragOver(): void {
        if (!isCloud.value) {
            return
        }

        isDragOver.value = true
    }

    function handleDragLeave(event: DragEvent): void {
        if (!isCloud.value) {
            return
        }

        // 仅当离开容器本身时清除，避免子元素间移动触发闪烁
        const related = event.relatedTarget as HTMLElement | null

        if (!related || !(event.currentTarget as HTMLElement).contains(related)) {
            isDragOver.value = false
        }
    }

    /**
     * 附件条滚轮横向滚动。
     *
     * 浏览器滚轮只产生纵向 deltaY，横向滚动容器默认不响应；
     * 这里把纵向增量转成 scrollLeft，让滚轮能直接翻看被裁掉的附件卡片。
     * 已经滚到两端时不再拦截，把事件交还给页面纵向滚动。
     */
    function handleAttachmentsWheel(event: WheelEvent): void {
        const container = event.currentTarget as HTMLElement
        const maxScrollLeft = container.scrollWidth - container.clientWidth

        if (maxScrollLeft <= 0) {
            return
        }

        const delta = event.deltaY || event.deltaX

        if (!delta) {
            return
        }

        const atStart = container.scrollLeft <= 0
        const atEnd = container.scrollLeft >= maxScrollLeft - 1

        if ((delta < 0 && atStart) || (delta > 0 && atEnd)) {
            return
        }

        event.preventDefault()

        container.scrollLeft += delta
    }

    async function handleDrop(event: DragEvent): Promise<void> {
        isDragOver.value = false

        // 本地形态的路径获取由顶层接收器负责：这里不能阻止默认行为，
        // 否则 drop 在 iframe 内被吃掉，顶层拿不到真实路径。
        if (!isCloud.value) {
            return
        }

        event.preventDefault()

        const files = Array.from(event.dataTransfer?.files || [])

        if (!files.length || uploadingFiles.value) {
            return
        }

        uploadingFiles.value = true

        try {
            const uploaded: AttachmentInput[] = []

            for (const file of files) {
                const result = await uploadFile(file)
                const sandboxPath = String(result.sandbox_path || '').trim()

                if (!sandboxPath) {
                    throw new Error(`${file.name} 上传结果缺少文件路径`)
                }

                const displayName = String(result.original_name || file.name)

                uploaded.push({
                    type: 'sandbox_file',
                    name: displayName,
                    original_name: displayName,
                    sandbox_path: sandboxPath,
                    stored_path: String(result.stored_path || sandboxPath),
                    size: Number(result.size || file.size || 0),
                })
            }

            emit('files-uploaded', uploaded)

            showToast(`已附加 ${uploaded.length} 个文件`, 'success')
        } catch (error) {
            showToast(error instanceof Error ? error.message : '上传失败', 'error')
        } finally {
            uploadingFiles.value = false
        }
    }

    /**
     * 输入区直选文件上传(对齐原版 fileInput → uploadSingleFileWithProgress):
     * 逐个走 /api/upload 任务链,成功后转为 sandbox_file 附件交父级并入待发送列表。
     */
    async function handleFileSelection(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement
        const files = Array.from(input.files || [])

        input.value = ''

        if (!isCloud.value) {
            return
        }

        if (!files.length || uploadingFiles.value) {
            return
        }

        uploadingFiles.value = true

        try {
            const uploaded: AttachmentInput[] = []

            for (const file of files) {
                const result = await uploadFile(file)
                const sandboxPath = String(result.sandbox_path || '').trim()

                if (!sandboxPath) {
                    throw new Error(`${file.name} 上传结果缺少文件路径`)
                }

                const displayName = String(result.original_name || file.name)

                uploaded.push({
                    type: 'sandbox_file',
                    name: displayName,
                    original_name: displayName,
                    sandbox_path: sandboxPath,
                    stored_path: String(result.stored_path || sandboxPath),
                    size: Number(result.size || file.size || 0),
                })
            }

            emit('files-uploaded', uploaded)

            showToast(`已附加 ${uploaded.length} 个文件`, 'success')
        } catch (error) {
            showToast(error instanceof Error ? error.message : '上传失败', 'error')
        } finally {
            uploadingFiles.value = false
        }
    }

    /**
     * 粘贴图片：Ctrl+V 剪贴板里的图片是内存 Blob，没有磁盘路径。
     *
     * 先落盘到本地服务 data/paste/，再按 local_file 附件并入待发送列表，
     * 与拖入文件走同一套渲染与读取链路。非图片内容不拦截，交给浏览器默认行为。
     */
    async function handlePaste(event: ClipboardEvent): Promise<void> {
        if (!isNexoraCode.value) {
            return
        }

        const images = readClipboardImages(event)

        if (!images.length) {
            return
        }

        event.preventDefault()

        try {
            const uploaded: AttachmentInput[] = []

            for (const image of images) {
                uploaded.push(await uploadClipboardImage(image))
            }

            emit('files-uploaded', uploaded)

            showToast(`已附加 ${uploaded.length} 张图片`, 'success')
        } catch (error) {
            showToast(error instanceof Error ? error.message : '粘贴图片失败', 'error')
        }
    }

    /** 与原版一致:输入时自动调整高度,超高后内部滚动 */
    function autoResize(): void {
        const el = inputRef.value

        if (!el) {
            return
        }

        el.style.height = 'auto'

        // 超过 200px 后定高并开启内部滚动,避免 overflow:hidden 裁掉超长文本
        const overLimit = el.scrollHeight > 200

        el.style.height = `${Math.min(el.scrollHeight, 200)}px`
        el.style.overflowY = overLimit ? 'auto' : 'hidden'

        // 超过单行(约 1 行高 22px + 上下留白)即判定为多行,切换容器底对齐
        isMultiline.value = el.scrollHeight > 34
    }

    /** 折叠/展开:容器与 wrapper 同步切换,两条 max-width 过渡同进同退,
     *  按钮始终锚定卡片右缘(右对齐 margin),随收缩平滑滑入右下角,dock 保持自然高度不裁按钮;
     *  消息区底部 margin 同步过渡为负值,延伸到底部消除白色条带(见 chat-input.css)。 */
    function toggleCollapsed(): void {
        if (!collapsed.value) {
            collapsed.value = true
            inputContainerCollapsed.value = true
            inputWrapperCollapsed.value = true
            inputDockCollapsed.value = true

            return
        }

        collapsed.value = false
        inputContainerCollapsed.value = false
        inputWrapperCollapsed.value = false
        inputDockCollapsed.value = false
    }

    /** Enter 发送(Shift 换行),中文输入法组合时不触发 */
    function handleKeydown(event: KeyboardEvent): void {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault()

            handleSend()
        }
    }

    function handleSendOrStop(): void {
        if (stopMode.value) {
            emit('stop')

            return
        }

        handleSend()
    }

    function handleSend(): void {
        if (props.sendDisabled || props.queueBusy) {
            return
        }

        // NexoraCode 与 RemoteControl 生成中允许回车排队，其余形态沿用现有发送入口。
        if (streaming.value && !isNexoraCode.value && !isRemote.value) {
            return
        }

        const content = draft.value.trim()

        // 纯附件(单图/单文件)允许空文本发送,附件随消息持久化展示(对齐原版 uploadedFileIds 语义)
        if (!content && attachmentList.value.length === 0) {
            return
        }

        const submittedDraft = draft.value
        const submittedNamespace = draftNamespace.value

        // 入队确认后才清草稿，请求失败和期间新输入的文字都保留。
        if ((isNexoraCode.value || isRemote.value) && streaming.value) {
            emit('queue-send', content, enableThinking.value, (accepted) => {
                if (accepted) {
                    clearSubmittedDraft(submittedNamespace, submittedDraft)
                }
            })

            return
        }

        emit('send', content, {
            enableThinking: enableThinking.value,
            enableWebSearch: !isNexoraCode.value && enableWebSearch.value,
            enableTools: isNexoraCode.value || toolsMode.value !== 'off',
            toolsMode: isNexoraCode.value ? 'force' : toolsMode.value,
        })

        clearSubmittedDraft(submittedNamespace, submittedDraft)
    }

    /** 只清除已提交的草稿，不覆盖等待确认期间新写的内容。 */
    function clearSubmittedDraft(namespace: string, submitted: string): void {
        if (loadDraft(namespace) === submitted) {
            clearDraft(namespace)
        }

        if (draftNamespace.value !== namespace || draft.value !== submitted) {
            return
        }

        draft.value = ''

        const el = inputRef.value

        if (el) {
            el.value = ''
            el.style.height = 'auto'
            isMultiline.value = false
        }
    }

    /** 偏好变更即写回本地缓存(对齐原版 saveComposerPrefsToStorage) */
    watch([enableThinking, enableWebSearch, toolsMode], () => {
        writeComposerPrefs({
            thinking: enableThinking.value,
            search: enableWebSearch.value,
            toolsMode: toolsMode.value,
        })
    })

    /** 外部填充输入内容(解释指令等,对齐原版 fillMessageInputWithExplainText) */
    function fillDraft(text: string): void {
        draft.value = text

        const el = inputRef.value

        if (el) {
            el.value = text

            autoResize()

            el.focus()
            el.setSelectionRange(text.length, text.length)
        }
    }

    defineExpose({
        focus() {
            inputRef.value?.focus()
        },
        fillDraft,
        /** 供父级在重答/编辑重发等路径读取当前 Tools 模式(对齐原版重答沿用 toolsMode) */
        getToolsMode(): string {
            return toolsMode.value
        },
    })
</script>

<style scoped>
    /* 消息队列徽标(新功能元素,样式贴近原版 token 显示;单行布局下压缩右距) */
    .queue-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: var(--color-bg-hover);
        color: var(--color-accent-text);
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 600;
        margin-right: 2px;
        user-select: none;
        line-height: 1;
    }

    /* 待发送附件条(复用全局 upload-preview-card 卡片式样式,对齐原版 filePreviewArea)
       宽度与 #inputWrapper .input-container 同轴同宽,卡片左对齐、单行横向排列;
       超出宽度走横向滚动,不再换行堆叠(换行会把输入坞顶高,挤压消息区)。
       不能用 fit-content + margin-left:auto —— 卡片数增加时容器变宽再被右推,会形成错位阶梯 */
    .input-attachments {
        display: flex;
        width: min(100%, var(--input-container-max-width, 800px));
        max-width: var(--input-container-max-width, 800px);
        margin: 0 auto;
        box-sizing: border-box;
        flex-wrap: nowrap;
        align-items: stretch;
        justify-content: flex-start;
        gap: 10px;
        padding: 8px 0;
        overflow-x: auto;
        overflow-y: hidden;
        overscroll-behavior-x: contain;
        background: transparent;
        border: 0;
    }

    /* 卡片在横向滚动条内不收缩,宽度由自身 min(340px, 100%) 决定 */
    .input-attachments .upload-preview-card {
        flex: 0 0 auto;
    }

    @media (max-width: 980px) {
        .input-attachments {
            width: 100%;
            max-width: 100%;
        }
    }

    /* ============ 行内工具芯片(上传/Thinking/Search) ============
       图标芯片:未激活灰显、hover 反显;激活态着色(思考靛蓝 / 搜索天蓝)。
       高度与发送按钮同簇,单行不额外占高,折叠/多行时随容器联动。 */
    .composer-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        flex: 0 0 auto;
        border: 1px solid transparent;
        border-radius: 8px;
        background: transparent;
        color: var(--color-text-secondary);
        cursor: pointer;
        font-size: 13px;
        line-height: 1;
        padding: 0;
        box-sizing: border-box;
        transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
    }

    .composer-chip:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
    }

    .composer-chip:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 1px;
    }

    .composer-chip-thinking.is-active {
        background: var(--color-accent-surface);
        border-color: var(--color-accent-border);
        color: var(--color-accent-text);
    }

    .composer-chip-search.is-active {
        background: rgba(2, 132, 199, 0.14);
        border-color: rgba(2, 132, 199, 0.42);
        color: #0284c7;
    }

    /* 上传进行中:图标半透明提示 */
    .is-uploading {
        opacity: 0.45;
        pointer-events: none;
    }

    /* 折叠按钮与发送同簇:清除 legacy 的 margin-left:auto 推挤,垂直居中即可 */
    .input-collapse-btn {
        margin: 0;
        flex: 0 0 auto;
    }

    /* Token 点击区改为按钮后去默认样式，保留原版等宽字体与尺寸 */
    .token-budget-mini,
    .token-budget-usage,
    .token-mini {
        appearance: none;
        -webkit-appearance: none;
        background: transparent;
        border: none;
        padding: 0;
        margin: 0;
        cursor: pointer;
    }

    .token-budget-mini {
        width: 18px;
        height: 18px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }

    .token-budget-usage {
        display: inline-flex;
        align-items: center;
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 400;
        white-space: nowrap;
        line-height: 1;
    }

    .token-mini {
        display: inline-flex;
        align-items: center;
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 400;
        color: var(--color-text-secondary);
        line-height: 1;
    }

    .token-budget-mini:focus-visible,
    .token-budget-usage:focus-visible,
    .token-mini:focus-visible {
        outline: 2px solid #93c5fd;
        outline-offset: 2px;
        border-radius: 4px;
    }

    /* Tools 模式下拉:收敛为紧凑幽灵触发器(wrench 前缀图标 + 当前模式),
       未激活样式对齐相邻芯片(透明底无边框),hover/展开反显 */
    .chat-tools-select :deep(.setting-select-trigger) {
        height: 30px;
        min-width: 0;
        padding: 0 6px 0 8px;
        gap: 6px;
        font-size: 12px;
        border-radius: 8px;
        background: transparent;
        border-color: transparent;
        color: var(--color-text-secondary);
        transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }

    .chat-tools-select :deep(.setting-select-trigger:hover),
    .chat-tools-select :deep(.setting-select-trigger.open) {
        background: var(--color-bg-hover);
        border-color: var(--color-border);
        color: var(--color-text-primary);
    }

    .chat-tools-select :deep(.setting-select-prefix) {
        display: inline-flex;
        align-items: center;
        font-size: 13px;
        color: inherit;
    }

    .chat-tools-select :deep(.setting-select-trigger > i:last-child) {
        font-size: 10px;
    }

    .chat-tools-select :deep(.setting-select-label) {
        font-size: 12px;
        white-space: nowrap;
    }

    /* 窄屏:先收掉 CTX/TK 文字(圆环仍可点开卡片),再收掉队列徽标与 Tools 文字 →
        Tools 退化为仅 wrench 图标的圆芯片,保证 320px 宽度内不溢出 */
    @media (max-width: 760px) {
        .token-budget-usage,
        .token-mini {
            display: none;
        }
    }

    @media (max-width: 560px) {
        /* 工具 chip 收窄到 26px:工具行明显矮于输入行,拉开主次层次 */
        .composer-chip {
            width: 26px;
            height: 26px;
        }

        .chat-tools-select :deep(.setting-select-trigger) {
            width: 26px;
            height: 26px;
            padding: 0;
            justify-content: center;
        }

        .chat-tools-select :deep(.setting-select-label),
        .chat-tools-select :deep(.setting-select-trigger > i:last-child) {
            display: none;
        }

        /* Grid 行1右端有充裕空间:恢复 CTX 用量文字(被 ≤760 规则隐藏),
           与 CTX 环构成工具行右侧锚点,平衡整行 */
        .token-budget-usage {
            display: inline-flex;
        }
    }
</style>
