import http from '@ohos.net.http';
import util from '@ohos.util';
import { BotEvent } from './BotTypes';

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

// Decode UTF-8 across network chunks and resolve only after a terminal stream event or user abort.
export function readBotStream(
    url: string,
    options: http.HttpRequestOptions,
    onEvent: (event: BotEvent) => void,
    onHandle?: (handle: BotStreamHandle) => void
): Promise<void> {
    const request = http.createHttp();
    const decoder = util.TextDecoder.create('utf-8');
    const handle = new BotStreamHandle(request);

    if (onHandle !== undefined) {
        onHandle(handle);
    }

    return new Promise<void>((resolve, reject) => {
        let buffer = '';
        let finished = false;
        let responseError = '';

        request.on('dataReceive', (data: ArrayBuffer) => {
            if (finished || responseError.length > 0 || handle.isAborted()) {
                return;
            }

            buffer += decoder.decodeToString(new Uint8Array(data), { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() as string;

            for (const frame of frames) {
                if (!frame.startsWith('data: ')) {
                    continue;
                }

                try {
                    const event = JSON.parse(frame.slice(6)) as BotEvent;

                    if (event.type === 'error') {
                        responseError = event.message ?? '回复失败。';
                        break;
                    }

                    onEvent(event);

                    if (event.type === 'done') {
                        finished = true;
                        break;
                    }
                } catch (error) {
                    responseError = '无法解析服务器回复。';
                    break;
                }
            }
        });

        request.requestInStream(url, options, (error, status) => {
            request.off('dataReceive');
            request.destroy();

            if (handle.isAborted() || finished) {
                resolve();
            } else if (responseError.length > 0) {
                reject(new Error(responseError));
            } else if (error) {
                reject(new Error(`连接中断（${error.code}）。`));
            } else if (status !== 200) {
                reject(new Error(status === 401 ? '会话已过期，请重新登录。' : `发送失败（HTTP ${status}）。`));
            } else {
                reject(new Error('回复提前结束，请查看聊天记录。'));
            }
        });
    });
}
