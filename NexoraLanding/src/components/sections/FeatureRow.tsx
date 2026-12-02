import type { ReactNode } from "react";
import { cn } from "../../utils/cn";
import { Reveal } from "../ui";
import "./feature-row.css";

/**
 * 功能介绍行：
 * 左右交替的图文结构，去除生硬数字标签，
 * 凸显高对比度主标题与舒展的文字行距，突出真实产品体验。
 */
export function FeatureRow({
    title,
    desc,
    visual,
    reverse,
}: {
    title: string;
    desc: string;
    visual: ReactNode;
    reverse?: boolean;
}) {
    return (
        <div className={cn("feature-row", reverse && "feature-row--reverse")}>
            <div className="feature-row__text">
                <Reveal>
                    <h3 className="feature-row__title">{title}</h3>
                </Reveal>

                <Reveal delay={60}>
                    <p className="feature-row__desc">{desc}</p>
                </Reveal>
            </div>

            <Reveal delay={100} className="feature-row__visual">
                {visual}
            </Reveal>
        </div>
    );
}

/** 功能行列表容器，统一纵向节奏。 */
export function FeatureList({ children }: { children: ReactNode }) {
    return <section className="feature-list">{children}</section>;
}
