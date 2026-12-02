/**
 * subagentPanel.ts — 子代理只读面板状态
 *
 * 职责:
 *   - 管理面板的两级视图:列表(该会话所有子代理) / 详情(单个子代理对话)
 *   - 记录面板宽度(可拖拽分界线调整,偏好持久化)
 *   - 缓存已加载的子代理快照,避免重复请求
 *
 * 面板是纯观察视图:不提供任何操作入口(不能发消息、不能批准权限)。
 *
 * 会话归属:
 *   面板始终绑定一个父会话 id。切换会话时若新会话没有记录过展开的子代理,
 *   面板自动收起,避免把上一个会话的子代理显示到别的对话里。
 */

import { reactive } from 'vue'

import { fetchSubagentSnapshot, type SubagentSnapshot } from '@/api/subagent'
import { listConversations } from '@/api/conversations'
import {
    clampSubagentPanelWidth,
    fetchSubagentPanelWidth,
    saveSubagentPanelWidth,
} from '@/composables/useSubagentPanelWidth'

/** 面板视图:list = 子代理列表,detail = 单个子代理对话 */
export type SubagentPanelView = 'list' | 'detail'

/** 列表项:一个子代理的概要 */
export interface SubagentListItem {
    conversationId: string
    name: string
    role: string
    updatedAt: number
    /** 是否仍在执行(父会话仍在跑且该子代理没有终态消息) */
    running: boolean
}

interface SubagentPanelState {
    /** 面板是否展开(常驻挤压布局,不参与浮层协调器) */
    open: boolean
    /** 面板绑定的父会话 id */
    parentConversationId: string
    /** 当前视图 */
    view: SubagentPanelView
    /** 详情视图查看的子代理会话 id */
    conversationId: string
    /** 详情视图展示用名称(点击工具行时带入,避免标题闪烁) */
    name: string
    /** 列表视图的子代理条目 */
    items: SubagentListItem[]
    /** 面板宽度(px) */
    width: number
    loading: boolean
    error: string
    snapshot: SubagentSnapshot | null
}

export const subagentPanel = reactive<SubagentPanelState>({
    open: false,
    parentConversationId: '',
    view: 'list',
    conversationId: '',
    name: '',
    items: [],
    width: 460,
    loading: false,
    error: '',
    snapshot: null,
})

/** 每个父会话记住上次查看的子代理,切回该会话时自动恢复 */
const openedByParent = new Map<string, string>()

/** 加载序号:切换子代理时丢弃过期响应 */
let loadSeq = 0

/**
 * 把面板宽度写到根节点 CSS 变量，供面板自身与展开动画使用。
 *
 * 注意：主内容区右侧的固定定位元素（轮次指示器及其预览弹层）不需要额外偏移。
 * .main-content 带 transform，本身就是 fixed 的包含块，主区被挤压时它们自动跟随。
 */
export function applySubagentPanelWidth(width: number): void {
    document.documentElement.style.setProperty('--subagent-panel-width', `${width}px`)
}

/** 初始化宽度偏好(应用启动时调用一次) */
export async function initSubagentPanelWidth(): Promise<void> {
    subagentPanel.width = clampSubagentPanelWidth(await fetchSubagentPanelWidth())
    applySubagentPanelWidth(subagentPanel.width)
}

/** 拖拽结束后提交宽度:更新响应式状态并持久化(缓存与后端写入由 saveSubagentPanelWidth 统一负责) */
export function commitSubagentPanelWidth(width: number): void {
    subagentPanel.width = clampSubagentPanelWidth(width)
    saveSubagentPanelWidth(subagentPanel.width)
}

/**
 * 点击工具行上的子代理名称:直接进入该子代理的详情视图。
 * 父会话 id 由调用方带入(工具行所属消息的会话)。
 */
export async function openSubagentDetail(
    parentConversationId: string,
    conversationId: string,
    name = '',
): Promise<void> {
    const cid = String(conversationId || '').trim()

    if (!cid) {
        return
    }

    subagentPanel.parentConversationId = String(parentConversationId || '').trim()
    subagentPanel.conversationId = cid
    subagentPanel.name = String(name || '').trim()
    subagentPanel.view = 'detail'
    subagentPanel.open = true
    openedByParent.set(subagentPanel.parentConversationId, cid)

    await Promise.all([reloadSubagentDetail(), reloadSubagentList()])
}

/** 返回列表视图(列出该父会话的全部子代理,含已完成的) */
export async function backToSubagentList(): Promise<void> {
    subagentPanel.view = 'list'
    await reloadSubagentList()
}

/** 收起面板(保留绑定与记录,下次切回该会话可恢复) */
export function closeSubagentPanel(): void {
    loadSeq += 1
    subagentPanel.open = false
    subagentPanel.loading = false
    subagentPanel.error = ''
}

/**
 * 顶栏入口的展开/收起。
 *
 * 展开时若当前没有绑定子代理，落到列表视图并拉一次列表 ——
 * 用户点入口是想看「有哪些子代理」，不是某个具体子代理的详情。
 */
export async function toggleSubagentPanel(parentConversationId: string): Promise<void> {
    if (subagentPanel.open) {
        closeSubagentPanel()

        return
    }

    const parentId = String(parentConversationId || '').trim()

    subagentPanel.parentConversationId = parentId
    subagentPanel.open = true

    if (subagentPanel.view === 'detail' && subagentPanel.conversationId) {
        await Promise.all([reloadSubagentDetail(), reloadSubagentList()])

        return
    }

    subagentPanel.view = 'list'
    await reloadSubagentList()
}

/**
 * 切换会话时的面板同步:
 *   - 新会话曾打开过子代理 → 恢复该子代理的详情视图
 *   - 新会话没有记录 → 收起面板,避免跨对话显示别的会话的子代理
 */
export async function syncSubagentPanelToConversation(conversationId: string): Promise<void> {
    const cid = String(conversationId || '').trim()

    if (subagentPanel.parentConversationId === cid) {
        return
    }

    subagentPanel.parentConversationId = cid

    const remembered = openedByParent.get(cid)

    if (!cid || !remembered) {
        closeSubagentPanel()
        subagentPanel.view = 'list'
        subagentPanel.conversationId = ''
        subagentPanel.name = ''
        subagentPanel.items = []
        subagentPanel.snapshot = null

        return
    }

    subagentPanel.conversationId = remembered
    subagentPanel.name = ''
    subagentPanel.view = 'detail'
    subagentPanel.open = true

    await Promise.all([reloadSubagentDetail(), reloadSubagentList()])
}

/** 重新拉取当前子代理详情(子代理仍在执行时用于自动刷新) */
export async function reloadSubagentDetail(): Promise<void> {
    const cid = subagentPanel.conversationId

    if (!cid) {
        return
    }

    const seq = ++loadSeq
    subagentPanel.loading = true
    subagentPanel.error = ''

    try {
        const snapshot = await fetchSubagentSnapshot(cid)

        if (seq !== loadSeq) {
            return
        }

        if (!snapshot) {
            subagentPanel.snapshot = null
            subagentPanel.error = '子代理会话不存在或已被删除'

            return
        }

        subagentPanel.snapshot = snapshot

        if (!subagentPanel.name) {
            subagentPanel.name = snapshot.meta?.name || snapshot.title
        }
    } catch (error) {
        if (seq !== loadSeq) {
            return
        }

        subagentPanel.snapshot = null
        subagentPanel.error = error instanceof Error ? error.message : '加载子代理会话失败'
    } finally {
        if (seq === loadSeq) {
            subagentPanel.loading = false
        }
    }
}

/** 重新拉取该父会话下的子代理列表(含已完成的) */
export async function reloadSubagentList(): Promise<void> {
    const parentId = subagentPanel.parentConversationId

    if (!parentId) {
        subagentPanel.items = []

        return
    }

    try {
        const conversations = await listConversations()

        subagentPanel.items = conversations
            .map((conversation) => toListItem(conversation, parentId))
            .filter((item): item is SubagentListItem => item !== null)
            .sort((a, b) => b.updatedAt - a.updatedAt)
    } catch {
        subagentPanel.items = []
    }
}

/** 会话概要 → 子代理列表项;不属于该父会话时返回 null */
function toListItem(
    conversation: { id: string; title: string; metadata?: Record<string, unknown>; updated_at?: number },
    parentId: string,
): SubagentListItem | null {
    const raw = conversation.metadata?.subagent

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null
    }

    const record = raw as Record<string, unknown>

    if (String(record.parent_conversation_id || '').trim() !== parentId) {
        return null
    }

    return {
        conversationId: conversation.id,
        name: String(record.name || '').trim() || conversation.title,
        role: String(record.role || '').trim(),
        updatedAt: Number(conversation.updated_at || 0),
        running: record.finished !== true,
    }
}
