import type { ReactNode } from "react";
import { ParticleField } from "../particles/ParticleField";
import { Reveal } from "../ui";
import "./hero.css";

/**
 * Nexora 首屏结构：
 * 大字号呼吸标题 + 向量引力场 + 下方主视觉展示台。
 * 标题去除多余的 Eyebrow 标签，通过字阶排版与轻量级微光渐变呈现纯粹的工程美感。
 */
export function ProductHero({
    title,
    desc,
    actions,
    visual,
}: {
    title: ReactNode;
    desc: ReactNode;
    actions: ReactNode;
    visual: ReactNode;
}) {
    return (
        <section className="product-hero">
            <ParticleField />

            <div className="product-hero__intro">
                <Reveal>
                    <h1 className="product-hero__title">{title}</h1>
                </Reveal>

                <Reveal delay={70}>
                    <p className="product-hero__desc">{desc}</p>
                </Reveal>

                <Reveal delay={140} className="product-hero__actions">
                    {actions}
                </Reveal>
            </div>

            <Reveal delay={200} className="product-hero__visual">
                {visual}
            </Reveal>
        </section>
    );
}
