// 每个并行请求单独计时。网络批量到达时，屏幕仍然逐条显示。
export class BotDelivery {
    private raw: string = '';
    private shown: number = 0;
    private timer: number = -1;
    private nextAt: number = 0;
    private closed: boolean = false;
    private finished: boolean = false;
    private resolve: () => void = () => {};
    private publish: (reply: string) => void;

    constructor(publish: (reply: string) => void) {
        this.publish = publish;
    }

    // 分隔符可能跨数据包。末尾未完成的气泡留到下一段或 done。
    append(chunk: string): void {
        this.raw += chunk;

        if (chunk.indexOf('|') >= 0) {
            this.advance();
        }
    }

    finish(reply: string): Promise<void> {
        this.raw = reply;
        this.finished = true;

        return new Promise<void>((resolve) => {
            this.resolve = resolve;
            this.advance();
        });
    }

    cancel(): void {
        this.closed = true;
        clearTimeout(this.timer);
        this.resolve();
    }

    private advance(): void {

        if (this.closed || this.timer !== -1) {
            return;
        }

        const parts: string[] = this.raw.split('|||');

        if (!this.finished) {
            parts.pop();
        }

        const ready: string[] = parts.map((part: string): string => part.trim())
            .filter((part: string): boolean => part.length > 0);

        if (this.shown >= ready.length) {

            if (this.finished) {
                this.resolve();
            }

            return;
        }

        const wait: number = this.nextAt - Date.now();

        if (wait > 0) {
            this.timer = setTimeout((): void => {
                this.timer = -1;
                this.advance();
            }, wait);
            return;
        }

        const current: string = ready[this.shown];
        this.shown += 1;
        this.nextAt = Date.now() + Math.min(2000, 720 + current.length * 32);
        this.publish(ready.slice(0, this.shown).join('|||'));
        this.advance();
    }
}
