/** 同时观察展示宽度与内容高度，动态示例更新时保持外框尺寸同步。 */
export class SampleWindowLayout {
    private readonly observer: ResizeObserver;

    constructor(
        private readonly frame: HTMLDivElement,
        private readonly canvas: HTMLDivElement,
        private readonly width: number,
    ) {
        this.observer = new ResizeObserver(() => this.resize());
    }

    mount(): void {
        this.resize();
        this.observer.observe(this.frame);
        this.observer.observe(this.canvas);
    }

    destroy(): void {
        this.observer.disconnect();
    }

    private resize(): void {
        const scale = Math.min(1, this.frame.clientWidth / this.width);
        this.canvas.style.transform = `scale(${scale})`;
        this.frame.style.height = `${this.canvas.offsetHeight * scale}px`;
    }
}
