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
}

export interface BotMemory {
    id: string;
    thread_id: string;
    turn_id: string;
    summary: string;
    created_at?: string;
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