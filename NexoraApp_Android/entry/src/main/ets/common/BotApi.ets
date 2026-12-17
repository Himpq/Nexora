// BotApi.ets - Bot 域 HTTP 接口
// 基于 HttpUtil 全局会话（baseUrl/cookie 由 AppState 登录后注入），不自行管理连接状态
// SSE 流式发送由 BotStream 承载，本文件只覆盖普通 REST 请求

import { HttpUtil, HttpResult } from './HttpUtil';
import { Json } from './JsonUtil';
import { BotThread, BotTurn, BotMemory, StructuredMemory, ReminderItem, WatchlistItem } from './BotTypes';

interface ThreadsResponse {
    threads: BotThread[];
}

interface TurnsResponse {
    turns: BotTurn[];
}

interface MemoriesResponse {
    memories: BotMemory[];
}

interface RenameRequest {
    title: string;
}

interface CheckInRegistration {
    enabled: boolean;
}

interface DndRequest {
    until: string;
}

export class BotApi {
    static async registerCheckIns(): Promise<void> {
        const body: CheckInRegistration = { enabled: true };
        const result: HttpResult = await HttpUtil.post('/api/bot/proactive', body);

        if (!result.ok) {
            throw new Error('主动消息注册失败');
        }
    }

    // 获取全部对话线程
    static async threads(): Promise<BotThread[]> {
        const result: HttpResult = await HttpUtil.get('/api/bot/threads');

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取对话列表失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'threads') as BotThread[];
    }

    // 重命名对话线程
    static async renameThread(threadId: string, title: string): Promise<void> {
        const body: RenameRequest = { title: title };
        const result: HttpResult = await HttpUtil.post(
            '/api/bot/threads/' + encodeURIComponent(threadId) + '/rename', body);

        if (!result.ok) {
            throw new Error('重命名失败');
        }
    }

    // 删除对话线程
    static async deleteThread(threadId: string): Promise<void> {
        const result: HttpResult = await HttpUtil.delete(
            '/api/bot/threads/' + encodeURIComponent(threadId));

        if (!result.ok) {
            throw new Error('删除对话失败');
        }
    }

    // 获取某线程的对话轮次（支持增量拉取）
    static async turns(threadId: string, sinceSeq: number = 0): Promise<BotTurn[]> {
        const path: string = sinceSeq > 0
            ? '/api/bot/threads/' + encodeURIComponent(threadId) + '/turns?since=' + sinceSeq
            : '/api/bot/threads/' + encodeURIComponent(threadId) + '/turns';

        const result: HttpResult = await HttpUtil.get(path);

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取对话记录失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'turns') as BotTurn[];
    }

    // 搜索记忆
    static async memories(query: string): Promise<BotMemory[]> {
        const path: string = query.length > 0
            ? '/api/bot/memories?q=' + encodeURIComponent(query)
            : '/api/bot/memories';

        const result: HttpResult = await HttpUtil.get(path);

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取记忆失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'memories') as BotMemory[];
    }

    // 删除记忆
    static async deleteMemory(id: string): Promise<void> {
        const result: HttpResult = await HttpUtil.delete(
            '/api/bot/memories/' + encodeURIComponent(id));

        if (!result.ok) {
            throw new Error('删除记忆失败');
        }
    }

    // 获取结构化记忆列表
    static async structuredMemories(type?: string): Promise<StructuredMemory[]> {
        const path: string = type !== undefined && type.length > 0
            ? '/api/bot/memories/structured?type=' + encodeURIComponent(type)
            : '/api/bot/memories/structured';

        const result: HttpResult = await HttpUtil.get(path);

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取记忆失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'memories') as StructuredMemory[];
    }

    // 删除结构化记忆
    static async deleteStructuredMemory(id: string): Promise<void> {
        const result: HttpResult = await HttpUtil.delete(
            '/api/bot/memories/structured/' + encodeURIComponent(id));

        if (!result.ok) {
            throw new Error('删除记忆失败');
        }
    }

    // 获取提醒列表
    static async reminders(): Promise<ReminderItem[]> {
        const result: HttpResult = await HttpUtil.get('/api/bot/reminders');

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取提醒失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'reminders') as ReminderItem[];
    }

    // 取消提醒
    static async cancelReminder(id: string): Promise<void> {
        const result: HttpResult = await HttpUtil.delete(
            '/api/bot/reminders/' + encodeURIComponent(id));

        if (!result.ok) {
            throw new Error('取消提醒失败');
        }
    }

    // 获取关注列表
    static async watchlist(): Promise<WatchlistItem[]> {
        const result: HttpResult = await HttpUtil.get('/api/bot/watchlist');

        if (!result.ok) {
            throw new Error(result.code === 401 ? '会话已过期，请重新登录' : '获取关注列表失败');
        }

        const payload: Record<string, Object> | null = Json.parseObject(result.body);

        if (payload === null) {
            return [];
        }

        return Json.array(payload, 'watchlist') as WatchlistItem[];
    }

    // 取消关注
    static async cancelWatchlist(id: string): Promise<void> {
        const result: HttpResult = await HttpUtil.delete(
            '/api/bot/watchlist/' + encodeURIComponent(id));

        if (!result.ok) {
            throw new Error('取消关注失败');
        }
    }

    // 设置免打扰
    static async setDnd(until: string): Promise<void> {
        const body: DndRequest = { until: until };
        const result: HttpResult = await HttpUtil.post('/api/bot/dnd', body);

        if (!result.ok) {
            throw new Error('设置免打扰失败');
        }
    }

    // 清除免打扰
    static async clearDnd(): Promise<void> {
        const result: HttpResult = await HttpUtil.delete('/api/bot/dnd');

        if (!result.ok) {
            throw new Error('清除免打扰失败');
        }
    }
}