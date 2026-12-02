import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SampleWindowLayout } from "./sampleWindowLayout";
import "./sample-window.css";

/** 保留完整应用窗口的内部尺寸，只等比缩放外部展示。 */
export function SampleWindow({ children, width = 840 }: { children: ReactNode; width?: number }) {
    const frame = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const layout = new SampleWindowLayout(frame.current!, canvas.current!, width);
        layout.mount();

        return () => layout.destroy();
    }, [width]);

    return (
        <div ref={frame} className="sample-window" style={{ maxWidth: width }} data-sample-window={width}>
            <div ref={canvas} className="sample-window-canvas" style={{ width }}>
                {children}
            </div>
        </div>
    );
}
