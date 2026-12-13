// BotStream.ets - Bot SSE 流式接收
// 走 /api/bot/chat 的 text/event-stream，解析 start/status/delta/done/error 事件
// 传输层用 @ohos.net.http 的 requestInStream + dataReceive，与 ChatStreamClient 同机制
// 注意：Bot 后端无 status/content 轮询端点，ArkUI-X 整包聚合时只能等流结束一次性渲染

import http from '@ohos.net.http';
import util from '@ohos.util';
import { HttpUtil } from './HttpUtil';
import { BotEvent } from './BotTypes';

// 流句柄：供调用方在中途 abort 当前流
export class BotStreamHandle {
    private request: http.HttpRequest;
    private aborted: boolean = false;

    constructor(request: http.HttpRequest) {
        this.request = request;
    }

    abort(): void {
        if (this.aborted) {
            return;
        }

        this.aborted = true;
        this.request.off('dataReceive');
        this.request.destroy();
    }

    isAborted(): boolean {
        return this.aborted;
    }
}

interface BotChatRequest {
    message: string;
    thread_id?: string;
    kind: string;
    style: string;
    status_events: boolean;
}

// 发送消息并流式接收回复
export function readBotStream(
    threadId: string,
    text: string,
    kind: string,
    style: string,
    onEvent: (event: BotEvent) => void,
    onHandle?: (handle: BotStreamHandle) => void
): Promise<void> {
    const request: http.HttpRequest = http.createHttp();
    const decoder: util.TextDecoder = util.TextDecoder.create('utf-8');
    const handle: BotStreamHandle = new BotStreamHandle(request);

    if (onHandle !== undefined) {
        onHandle(handle);
    }

    const body: BotChatRequest = {
        message: text,
        kind: kind,
        style: style,
        status_events: true
    };

    if (threadId.length > 0) {
        body.thread_id = threadId;
    }

    const url: string = HttpUtil.getBackendUrl() + '/api/bot/chat';
    const headers: Record<string, string> = {
        'Accept': 'text/event-stream',
        'Content-Type': 'application/json',
        'Cookie': HttpUtil.getSessionCookie()
    };

    return new Promise<void>((resolve, reject) => {
        let buffer: string = '';
        let finished: boolean = false;
        let responseError: string = '';

        request.on('dataReceive', (data: ArrayBuffer) => {
            if (finished || responseError.length > 0 || handle.isAborted()) {
                return;
            }

            buffer += decoder.decodeToString(new Uint8Array(data), { stream: true });
            const frames: string[] = buffer.split('\n\n');
            buffer = frames.pop() as string;

            for (const frame of frames) {
                if (!frame.startsWith('data: ')) {
                    continue;
                }

                try {
                    const event: BotEvent = JSON.parse(frame.slice(6)) as BotEvent;

                    if (event.type === 'error') {
                        responseError = event.message ?? '回复失败';
                        break;
                    }

                    onEvent(event);

                    if (event.type === 'done') {
                        finished = true;
                        break;
                    }
                } catch (error) {
                    responseError = '无法解析服务器回复';
                    break;
                }
            }
        });

        request.requestInStream(url, {
            method: http.RequestMethod.POST,
            header: headers,
            extraData: JSON.stringify(body),
            usingCache: false,
            connectTimeout: 10000,
            readTimeout: 180000,
            remoteValidation: 'skip'
        }, (error, status) => {
            request.off('dataReceive');
            request.destroy();

            if (handle.isAborted() || finished) {
                resolve();
            } else if (responseError.length > 0) {
                reject(new Error(responseError));
            } else if (error) {
                reject(new Error('连接中断'));
            } else if (status !== 200) {
                reject(new Error(status === 401 ? '会话已过期，请重新登录' : '发送失败'));
            } else {
                reject(new Error('回复提前结束，请查看聊天记录'));
            }
        });
    });
}