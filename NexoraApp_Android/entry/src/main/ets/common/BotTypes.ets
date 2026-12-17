// BotTypes.ets - Bot 域数据模型
// 与后端 /api/bot/* 接口对齐的纯类型定义，无运行时依赖

export interface BotThread {
    id: string;
    title: string;
    created_at?: string;
}

export interface BotTurn {
    id: string;
    message: string;
    reply: string;
    status: string;
    memory_status: string;
    kind?: string;
    created_at?: string;
    sequence?: number;
}

export interface BotMemory {
    id: string;
    thread_id: string;
    turn_id: string;
    summary: string;
    created_at?: string;
}

export interface StructuredMemory {
    id: string;
    type: string;
    topic: string;
    value: string;
    source_thread?: string;
    source_turn?: string;
    created_at?: string;
    modified_at?: string;
    expires_at?: string;
    version: number;
}

export interface ReminderItem {
    id: string;
    topic: string;
    due_at: string;
    source_thread?: string;
    source_turn?: string;
    created_at?: string;
    status: string;
}

export interface WatchlistItem {
    id: string;
    topic: string;
    keywords: string;
    source_filter?: string;
    exclude_filter?: string;
    check_interval: number;
    timezone?: string;
    expires_at?: string;
    created_at?: string;
    status: string;
    last_checked_at?: string;
    last_notified_content?: string;
}

export interface BotEvent {
    type: string;
    thread_id?: string;
    turn_id?: string;
    kind?: string;
    stage?: string;
    text?: string;
    reply?: string;
    message?: string;
    sources?: BotMemory[];
}

// 活动任务：发送中的消息在 UI 上的临时表示，完成后转为 BotTurn
export interface BotActiveTask {
    id: string;
    kind: string;
    message: string;
    reply: string;
    statusText: string;
    stage: string;
}

// 记忆面板标签页类型
export type MemoryTab = 'memories' | 'watchlist' | 'reminders';