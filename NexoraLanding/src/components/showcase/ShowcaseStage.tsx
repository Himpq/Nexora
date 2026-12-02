import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../../utils/cn";
import { SampleWindow } from "../SampleWindow";
import { ScrollProgress } from "./ScrollProgress";
import "./showcase.css";

export type StageTone = "sky" | "violet" | "mint" | "sand" | "ink";

/**
 * 示例窗口的展示台：大圆角渐变底板 + 等比缩放的应用窗口。
 * tilt 开启时窗口随滚动从倾斜状态"落地"，用于首屏主视觉。
 */
export function ShowcaseStage({
    children,
    width = 840,
    tone = "sky",
    tilt = false,
    className,
}: {
    children: ReactNode;
    width?: number;
    tone?: StageTone;
    tilt?: boolean;
    className?: string;
}) {
    const stage = useRef<HTMLDivElement>(null);

    useEffect(() => {

        if (!tilt) {
            return;
        }

        const progress = new ScrollProgress(stage.current!);
        progress.mount();

        return () => progress.destroy();
    }, [tilt]);

    return (
        <div ref={stage} className={cn("showcase-stage", `showcase-stage--${tone}`, tilt && "showcase-stage--tilt", className)}>
            <div className="showcase-stage__window">
                <SampleWindow width={width}>{children}</SampleWindow>
            </div>
        </div>
    );
}
