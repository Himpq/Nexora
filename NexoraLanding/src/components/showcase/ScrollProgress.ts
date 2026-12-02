/**
 * 把元素在视口中的位置换算成 0~1 的进度并写入 CSS 变量 --progress。
 * 直接写 style 而不走 React state，避免滚动时每帧重渲染。
 */
export class ScrollProgress {
    private frame = 0;

    constructor(private readonly element: HTMLElement) {}

    mount(): void {
        this.update();
        window.addEventListener("scroll", this.schedule, { passive: true });
        window.addEventListener("resize", this.schedule);
    }

    destroy(): void {
        cancelAnimationFrame(this.frame);
        window.removeEventListener("scroll", this.schedule);
        window.removeEventListener("resize", this.schedule);
    }

    private readonly schedule = (): void => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => this.update());
    };

    /** 元素顶部从视口底部进入时为 0，抵达视口 35% 高度处为 1。 */
    private update(): void {
        const rect = this.element.getBoundingClientRect();
        const viewport = window.innerHeight;
        const start = viewport;
        const end = viewport * 0.35;
        const progress = Math.min(1, Math.max(0, (start - rect.top) / (start - end)));

        this.element.style.setProperty("--progress", progress.toFixed(3));
    }
}
