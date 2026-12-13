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

export interface ActiveTask {
    id: string;
    kind: string;
    message: string;
    reply: string;
    statusText: string;
    stage: string;
}
