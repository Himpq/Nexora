/**
 * subagent.ts — 子代理会话 API
 *
 * 职责:
 *   - 读取子代理会话的元信息与消息(只读,供右侧面板展示进度)
 *   - 子代理会话不出现在侧边栏,归属由父会话 metadata.subagent 持久化
 *
 * 数据契约(与本地后端约定):
 *   父会话 metadata.subagent = {
 *     parent_conversation_id: string,   // 父会话 id
 *     name: string,                     // 父代理设置的子代理名称
 *     role: string,                     // 子代理任务摘要
 *     created_at: string,
 *   }
 *   工具调用参数中携带 subagent_conversation_id,用于把工具行与子代理会话绑定。
 */

import { apiFetch } from './client'
import type { ChatMessage } from './conversations'
import { rebuildSegmentsForMessage } from '@/stream/messageSegments'

/** 子代理归属信息(来自会话 metadata.subagent) */
export interface SubagentMeta {
    parent_conversation_id: string
    name: string
    role: string
    created_at: string
}

/** 读取会话 metadata 中的子代理归属;非子代理会话返回 null */
export function readSubagentMeta(metadata: unknown): SubagentMeta | null {
    const source = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata as Record<string, unknown>
        : {}
    const raw = source.subagent

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null
    }

    const record = raw as Record<string, unknown>
    const parentConversationId = String(record.parent_conversation_id || '').trim()

    if (!parentConversationId) {
        return null
    }

    return {
        parent_conversation_id: parentConversationId,
        name: String(record.name || '').trim(),
        role: String(record.role || '').trim(),
        created_at: String(record.created_at || '').trim(),
    }
}

/** 解析工具结果 JSON，取出 result 对象(后端返回 {success, result: {...}}) */
function readResultPayload(rawResult: unknown): Record<string, unknown> | null {
    const text = String(rawResult || '').trim()

    if (!text) {
        return null
    }

    let payload: unknown

    try {
        payload = JSON.parse(text)
    } catch {
        return null
    }

    if (!payload || typeof payload !== 'object') {
        return null
    }

    const record = payload as Record<string, unknown>

    return record.result && typeof record.result === 'object'
        ? record.result as Record<string, unknown>
        : record
}

/**
 * 从工具结果中读取子代理会话 id(工具行与子代理面板的绑定键)。
 *
 * 为什么读结果而不是读参数:
 *   父代理派发子代理时只传自己起的 name,会话 id 由后端创建后才产生,
 *   因此 id 只存在于工具结果里(见 SubagentTool 的 result.conversation_id)。
 *   让模型记 id 既浪费 token 又容易抄错。
 */
export function readSubagentConversationIdFromResult(rawResult: unknown): string {
    const result = readResultPayload(rawResult)

    return result ? String(result.conversation_id || '').trim() : ''
}

/** 从工具结果中读取子代理名称(父代理派发时自己起的名字) */
export function readSubagentNameFromResult(rawResult: unknown): string {
    const result = readResultPayload(rawResult)

    return result ? String(result.name || '').trim() : ''
}

/** 子代理会话快照:面板只读展示所需的最小集合 */
export interface SubagentSnapshot {
    conversation_id: string
    title: string
    meta: SubagentMeta | null
    messages: ChatMessage[]
    updated_at: number
}

interface RawSubagentConversation {
    conversation_id?: string
    title?: string
    metadata?: Record<string, unknown>
    messages?: unknown[]
    updated_at?: number
}

/**
 * 读取子代理会话快照。
 * 后端返回的 messages 已是前端渲染格式(与 /api/conversations/<id> 同源),
 * 这里只做字段归一,不重建分段(面板用简化渲染,不参与主消息流)。
 */
export async function fetchSubagentSnapshot(conversationId: string): Promise<SubagentSnapshot | null> {
    const cid = String(conversationId || '').trim()

    if (!cid) {
        return null
    }

    const data = await apiFetch<{ success: boolean; conversation?: RawSubagentConversation }>(
        `/api/conversations/${encodeURIComponent(cid)}`
    )
    const conversation = data.conversation

    if (!data.success || !conversation) {
        return null
    }

    const rawMessages = Array.isArray(conversation.messages) ? conversation.messages : []

    return {
        conversation_id: String(conversation.conversation_id || cid),
        title: String(conversation.title || ''),
        meta: readSubagentMeta(conversation.metadata),
        messages: rawMessages
            .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
            .map((item, index) => toSubagentMessage(item, index)),
        updated_at: Number(conversation.updated_at || 0),
    }
}

/** 原始消息 → 面板展示消息(补齐索引并重建分段,与主聊天渲染同一套数据) */
function toSubagentMessage(raw: Record<string, unknown>, index: number): ChatMessage {
    const role = String(raw.role || 'assistant')
    const message = {
        ...raw,
        index,
        role: role === 'user' || role === 'system' ? role : 'assistant',
        content: String(raw.content || ''),
    } as ChatMessage

    rebuildSegmentsForMessage(message)

    return message
}
