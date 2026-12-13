import http from '@ohos.net.http';
import { BotEvent, BotMemory, BotThread, BotTurn } from './BotTypes';
import { BotStreamHandle, readBotStream } from './BotStream';

interface LoginResponse {
    success: boolean;
    message: string;
}

interface ThreadsResponse {
    threads: BotThread[];
}

interface TurnsResponse {
    turns: BotTurn[];
}

interface MemoriesResponse {
    memories: BotMemory[];
}

interface ChatRequest {
    message: string;
    thread_id?: string;
    kind: string;
    style: string;
    status_events: boolean;
}

export class BotApi {
    private baseUrl: string = '';
    private cookie: string = '';

    private headers(accept: string): Record<string, string> {
        return { 'Accept': accept, 'Content-Type': 'application/json', 'Cookie': this.cookie };
    }

    private async request(path: string, method: http.RequestMethod, body?: string): Promise<http.HttpResponse> {
        const connection = http.createHttp();

        try {
            return await connection.request(this.baseUrl + path, {
                method: method, header: this.headers('application/json'), extraData: body,
                expectDataType: http.HttpDataType.STRING, usingCache: false, connectTimeout: 10000, readTimeout: 20000
            });
        } finally {
            connection.destroy();
        }
    }

    restore(server: string, cookie: string): void {
        this.baseUrl = server.trim().replace(/\/+$/, '');
        this.cookie = cookie;
    }

    getCookie(): string {
        return this.cookie;
    }

    getBaseUrl(): string {
        return this.baseUrl;
    }

    async login(server: string, username: string, password: string): Promise<void> {
        const baseUrl = server.trim().replace(/\/+$/, '');

        if (!/^https:\/\/[A-Za-z0-9.-]+(:[0-9]+)?$/.test(baseUrl)) {
            throw new Error('请输入 HTTPS 服务器地址。');
        }

        this.baseUrl = baseUrl;
        this.cookie = '';
        const body: Record<string, string> = { 'username': username, 'password': password };
        const response = await this.request('/login', http.RequestMethod.POST, JSON.stringify(body));

        if (response.responseCode !== 200) {
            throw new Error(`登录失败（HTTP ${response.responseCode}）。`);
        }

        const result = JSON.parse(response.result as string) as LoginResponse;

        if (!result.success) {
            throw new Error(result.message);
        }

        const headers = response.header as Record<string, Object>;

        for (const name of Object.keys(headers)) {
            if (name.toLowerCase() === 'set-cookie') {
                const value = headers[name];
                const cookies = Array.isArray(value) ? value as string[] : [value as string];
                const session = cookies.find((cookie: string): boolean => cookie.trim().startsWith('session='));

                if (session !== undefined) {
                    this.cookie = session.split(';')[0].trim();
                }
            }
        }

        if (this.cookie.length === 0) {
            throw new Error('服务器没有返回登录会话。');
        }
    }

    logout(): void {
        this.cookie = '';
    }

    private async json(path: string, method: http.RequestMethod = http.RequestMethod.GET, body?: string): Promise<string> {
        const response = await this.request('/api/bot' + path, method, body);

        if (response.responseCode !== 200) {
            throw new Error(response.responseCode === 401 ? '会话已过期，请重新登录。' :
                `Bot 服务请求失败（HTTP ${response.responseCode}）。`);
        }

        return response.result as string;
    }

    async threads(): Promise<BotThread[]> {
        return (JSON.parse(await this.json('/threads')) as ThreadsResponse).threads;
    }

    async renameThread(threadId: string, title: string): Promise<void> {
        const body: Record<string, string> = { 'title': title };
        await this.json('/threads/' + encodeURIComponent(threadId) + '/rename',
            http.RequestMethod.POST, JSON.stringify(body));
    }

    async deleteThread(threadId: string): Promise<void> {
        await this.json('/threads/' + encodeURIComponent(threadId), http.RequestMethod.DELETE);
    }

    async turns(threadId: string): Promise<BotTurn[]> {
        return (JSON.parse(await this.json('/threads/' + encodeURIComponent(threadId) + '/turns')) as TurnsResponse).turns;
    }

    async memories(query: string): Promise<BotMemory[]> {
        return (JSON.parse(await this.json('/memories?q=' + encodeURIComponent(query))) as MemoriesResponse).memories;
    }

    async deleteMemory(id: string): Promise<void> {
        await this.json('/memories/' + encodeURIComponent(id), http.RequestMethod.DELETE);
    }

    async send(
        threadId: string,
        text: string,
        kind: string,
        style: string,
        onEvent: (event: BotEvent) => void,
        onHandle?: (handle: BotStreamHandle) => void
    ): Promise<void> {
        const body: ChatRequest = {
            message: text,
            kind: kind,
            style: style,
            status_events: true
        };

        if (threadId.length > 0) {
            body.thread_id = threadId;
        }

        await readBotStream(this.baseUrl + '/api/bot/chat', {
            method: http.RequestMethod.POST,
            header: this.headers('text/event-stream'),
            extraData: JSON.stringify(body),
            usingCache: false,
            connectTimeout: 10000,
            readTimeout: 180000
        }, onEvent, onHandle);
    }
}
